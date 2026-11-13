// 离线体检：方案 B 的"每篇只存前 N 个高权重词"（IR 里叫 DRR / 文档展开）到底丢多少召回，
// 以及"全库一个 avgdl"会不会把短文档（回忆录/画像）压死。
// 为什么在桌面跑：线上每一次试错都要读 D1（2026-11-05 读额度已打满），离线是 0 额度、0 风险。
// 本脚本只读桌面原始数据，不写它一个字。
import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Users/13071/Desktop/原始数据";
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const K1 = 1.2, B = 0.75;

function listFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out); else out.push(p);
  }
  return out;
}

function tokenize(text) {
  const out = [];
  const clean = text.replace(/\s+/g, "");
  let ascii = "", prev = null;
  const flush = () => { if (ascii.length >= 2) out.push(ascii.toLowerCase()); ascii = ""; };
  for (const ch of clean) {
    if (CJK.test(ch)) { flush(); if (prev) out.push(prev + ch); prev = ch; }
    else if (/[A-Za-z0-9]/.test(ch)) { prev = null; ascii += ch; }
    else { flush(); prev = null; }
  }
  flush();
  return out;
}

// 语料分两层，模拟真实库：提炼层=回忆录正本/派生（小文档），原始层=微信 txt（大文档）
function load(maxChars) {
  const docs = [];
  const groups = [
    { dir: "回忆录正本", layer: "提炼" },
    { dir: "回忆录派生", layer: "提炼" },
    { dir: "微信导出", layer: "原始" }
  ];
  for (const g of groups) {
    const abs = path.join(ROOT, g.dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of listFiles(abs)) {
      if (!/\.(md|txt)$/i.test(f)) continue;
      let text;
      try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
      if (text.length < 300) continue;
      if (maxChars && text.length > maxChars) text = text.slice(0, maxChars);  // 截断只为本机跑得快
      const tf = new Map();
      for (const t of tokenize(text)) tf.set(t, (tf.get(t) || 0) + 1);
      docs.push({ id: path.basename(f), layer: g.layer, len: text.length, tf });
    }
  }
  return docs;
}

const idfFormula = (n, N) => Math.log(1 + (N - n + 0.5) / (n + 0.5));
const tfSat = (tf, dl, avgdl) => (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * dl / avgdl));

function buildIndex(docs, statsScope) {
  // statsScope: 'global' 全库一套 df/avgdl；'layer' 每层各算各的（分层局部统计）
  const scope = (d) => (statsScope === "layer" ? d.layer : "all");
  const buckets = new Map();
  for (const d of docs) {
    const k = scope(d);
    if (!buckets.has(k)) buckets.set(k, { n: 0, chars: 0, df: new Map() });
    const b = buckets.get(k);
    b.n++; b.chars += d.len;
    for (const t of d.tf.keys()) b.df.set(t, (b.df.get(t) || 0) + 1);
  }
  for (const [k, b] of buckets) b.avgdl = b.chars / b.n;
  return {
    score(d, qterms) {
      const b = buckets.get(scope(d));
      let s = 0;
      for (const t of qterms) {
        const tf = d.tf.get(t); if (!tf) continue;
        s += idfFormula(b.df.get(t) || 1, b.n) * tfSat(tf, d.len, b.avgdl);
      }
      return s;
    },
    buckets,
    inCorpus(t) { for (const b of buckets.values()) if (b.df.has(t)) return true; return false; }
  };
}

function profileOf(d, idx, topN) {
  const arr = [...d.tf.entries()]
    .map(([t, tf]) => ({ t, tf, c: idx.score(d, [t]) }))
    .sort((a, b) => b.c - a.c)
    .slice(0, topN);
  return new Map(arr.map((e) => [e.t, e.tf]));
}

const QUERIES = [
  ["我的母亲叫什么", /回忆录clean|口述/],
  ["父亲", /回忆录|口述/],
  ["庄谨瑜", /庄/],
  ["金色港湾", null],
  ["竹笛十级", /回忆录clean|口述/],
  ["江汉大学", /回忆录|初三/],
  ["农业银行", null],
  ["支付宝", null],
  ["主唱", /男声|回忆录clean|原话/],
  ["考公", null],
  ["武汉", /回忆录|初三|原话/],
  ["小号", null]
];

function evaluate(docs, statsScope, topN) {
  const idx = buildIndex(docs, statsScope);
  const profiles = topN === null ? null : docs.map((d) => profileOf(d, idx, topN));
  const rank = (q, useProfile) => {
    const qt = tokenize(q);
    const scored = docs.map((d, i) => {
      if (!useProfile) return [d, idx.score(d, qt)];
      const p = profiles[i];
      const fake = { ...d, tf: p };
      return [d, idx.score(fake, qt)];
    });
    return scored.filter((e) => e[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map((e) => e[0].id);
  };

  let agree = 0, judged = 0;
  const lostTerms = new Set();
  const allTerms = [];
  for (const [q] of QUERIES) for (const t of tokenize(q)) if (idx.inCorpus(t)) { allTerms.push(t); }
  if (profiles) {
    const kept = new Set();
    for (const p of profiles) for (const t of p.keys()) kept.add(t);
    for (const t of allTerms) if (!kept.has(t)) lostTerms.add(t);
  }
  for (const [q] of QUERIES) {
    const truth = rank(q, false), got = profiles ? rank(q, true) : truth;
    if (!truth.length) continue;
    judged++;
    if (got.length && truth.some((x) => got.includes(x))) agree++;
  }
  return { agree, judged, lost: lostTerms.size, probeTerms: new Set(allTerms).size, idx, rank, profiles };
}

function report(label, docs, statsScope, topN) {
  const r = evaluate(docs, statsScope, topN);
  const bytes = r.profiles
    ? JSON.stringify(docs.map((d, i) => [d.id, d.len, [...r.profiles[i].entries()]])).length
    : 0;
  console.log(`${label.padEnd(34)} 一致 ${r.agree}/${r.judged}` +
    (r.profiles ? `  探针词彻底丢失 ${r.lost}/${r.probeTerms}  盒 ${(bytes / 1024).toFixed(1)} KB` : ""));
  return r;
}

const all = load(400000);
const memoir = all.filter((d) => d.layer === "提炼");
const mixed = all;
console.log(`语料：共 ${all.length} 篇（提炼层 ${memoir.length} 篇，原始层 ${mixed.length - memoir.length} 篇）`);
console.log(`提炼层字数 ${(memoir.reduce((s, d) => s + d.len, 0) / 10000).toFixed(1)} 万；` +
  `原始层单篇最大 ${(Math.max(...all.map((d) => d.len)) / 10000).toFixed(1)} 万字\n`);

console.log("=== 提炼层单独（真实的小索引场景）===");
report("全局统计 topN=∞(=完整正文)", memoir, "global", null);
for (const n of [60, 120, 300, 800]) report(`全局统计 topN=${n}`, memoir, "global", n);

console.log("\n=== 混合层（大文档在场，看长度归一化会不会压死短文档）===");
report("全局 avgdl topN=∞", mixed, "global", null);
report("分层 avgdl topN=∞", mixed, "layer", null);
report("全局 avgdl topN=300", mixed, "global", 300);
report("分层 avgdl topN=300", mixed, "layer", 300);

// 全局 top-3 里各层占比：短文档被压死的直接证据
for (const scope of ["global", "layer"]) {
  const idx = buildIndex(mixed, scope);
  let topLayer = { 提炼: 0, 原始: 0 };
  for (const [q] of QUERIES) {
    const top3 = mixed.map((d) => [d, idx.score(d, tokenize(q))]).filter((e) => e[1] > 0)
      .sort((a, b) => b[1] - a[1]).slice(0, 3);
    for (const d of top3) topLayer[d.layer]++;
  }
  console.log(`${scope} 统计下 top-3 的层分布：提炼 ${topLayer["提炼"]} / 原始 ${topLayer["原始"]}`);
}

// 体积：完整倒排分片存 KV 的成本
const idx = buildIndex(memoir, "layer");
const pairs = memoir.reduce((s, d) => s + d.tf.size, 0);
const vocab = [...idx.buckets.values()].reduce((s, b) => s + b.df.size, 0);
console.log(`\n提炼层：词表 ${vocab}，(词,篇) 对 ${pairs} → 完整倒排约 ${(pairs * 5 / 1024 / 1024).toFixed(2)} MB`);
const hot = [...idx.buckets.values()].flatMap((b) => [...b.df.entries()].filter((e) => e[1] > memoir.length * 0.25));
console.log(`df>25% 篇数的热点词 ${hot.length} 个（长 posting，必须截断或只留 idf 高的）`);
