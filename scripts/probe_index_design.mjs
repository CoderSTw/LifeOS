// 方案 B 定型的最后一轮离线测量：编码方式 × 分片数 × 索引范围，把"体积/读键数/CPU"三个数落定。
// 结论直接写进 docs/CORE_INDEX_PLAN.md 的参数表，明天线上只做"构建 + 一次验收"，不再试错。
import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Users/13071/Desktop/原始数据";
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const K1 = 1.2, B = 0.75;
const HOT_RATIO = 0.3, HOT_KEEP = 30;

function listFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(p, out); else out.push(p);
  }
  return out;
}
function tokenize(text) {
  const out = []; const clean = text.replace(/\s+/g, "");
  let ascii = "", prev = null;
  const flush = () => { if (ascii.length >= 2) out.push(ascii.toLowerCase()); ascii = ""; };
  for (const ch of clean) {
    if (CJK.test(ch)) { flush(); if (prev) out.push(prev + ch); prev = ch; }
    else if (/[A-Za-z0-9]/.test(ch)) { prev = null; ascii += ch; }
    else { flush(); prev = null; }
  }
  flush(); return out;
}

const docs = [];
for (const g of [{ d: "回忆录正本", layer: "提炼" }, { d: "回忆录派生", layer: "提炼" }, { d: "微信导出", layer: "原始" }]) {
  const abs = path.join(ROOT, g.d);
  if (!fs.existsSync(abs)) continue;
  for (const f of listFiles(abs)) {
    if (!/\.(md|txt)$/i.test(f)) continue;
    let text; try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    if (text.length < 300) continue;
    if (text.length > 400000) text = text.slice(0, 400000);
    const tf = new Map(); for (const t of tokenize(text)) tf.set(t, (tf.get(t) || 0) + 1);
    docs.push({ id: path.basename(f), layer: g.layer, len: text.length, tf, head: text.slice(0, 200).replace(/\s+/g, " ") });
  }
}
const idfF = (n, N) => Math.log(1 + (N - n + 0.5) / (n + 0.5));
const tfSat = (tf, dl, avg) => (tf * (K1 + 1)) / (tf + K1 * (1 - B + B * dl / avg));
const TITLE_BOOST = 2.0, HEAD_BOOST = 1.5, LAYER_W = { 提炼: 1.4, 原始: 1.0 };
const QUERIES = ["我的母亲叫什么", "父亲", "庄谨瑜", "金色港湾", "竹笛十级", "江汉大学", "农业银行",
  "支付宝", "主唱", "考公", "武汉", "小号", "团团", "青岛买房", "网球", "锤子便签"];

// ---- 紧凑编码：doc 号做 delta、base36；形如 "a3.1k"（Δdoc:tf），分号连接 ----
function encodePostings(list) {
  let out = "", prev = 0;
  // 下标循环而非 for...of：省掉迭代器分配，这正好是 Worker 里那点 CPU 预算该省的地方
  for (let z = 0; z < list.length; z++) {
    const di = list[z][0], tf = list[z][1];
    out += (di - prev).toString(36) + "." + tf.toString(36) + ";";
    prev = di;
  }
  return out;
}
function decodePostings(s) {
  const out = []; let prev = 0;
  const parts = s.split(";");
  for (let z = 0; z < parts.length; z++) {
    const part = parts[z];
    if (!part) continue;
    const i = part.indexOf(".");
    prev += parseInt(part.slice(0, i), 36);
    out.push(prev, parseInt(part.slice(i + 1), 36));   // 平铺存 [i0,tf0,i1,tf1,...]，少一层数组分配
  }
  return out;
}
function h32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

function buildDeck(LEN_MAX, BUCKETS, encode) {
  const scope = docs.filter((d) => d.len <= LEN_MAX);
  const stats = new Map();
  for (const d of scope) {
    if (!stats.has(d.layer)) stats.set(d.layer, { n: 0, chars: 0, df: new Map() });
    const s = stats.get(d.layer); s.n++; s.chars += d.len;
    for (const t of d.tf.keys()) s.df.set(t, (s.df.get(t) || 0) + 1);
  }
  for (const s of stats.values()) s.avgdl = s.chars / s.n;
  const byTerm = new Map();
  scope.forEach((d, i) => {
    for (const [t, tf] of d.tf) {
      const k = d.layer + "|" + t;
      let p = byTerm.get(k); if (!p) byTerm.set(k, p = []);
      p.push([i, tf]);
    }
  });
  let truncated = 0;
  for (const [k, p] of byTerm) {
    const nLayer = stats.get(k.split("|")[0]).n;
    const cap = Math.max(3, Math.floor(nLayer * HOT_RATIO));
    // 只在"确实超长"时截断，并且截到 HOT_KEEP；写 p.length = HOT_KEEP 会把短表补成空洞（JSON 变 null，线上必崩）
    if (p.length > cap) {
      p.sort((a, b) => b[1] - a[1]);
      if (p.length > HOT_KEEP) { p.length = HOT_KEEP; truncated++; }
    }
    p.sort((a, b) => a[0] - b[0]);
  }
  const buckets = Array.from({ length: BUCKETS }, () => ({}));
  for (const [k, p] of byTerm) {
    const term = k.split("|")[1];
    try { buckets[h32(term) % BUCKETS][k] = encode ? encodePostings(p) : p; }
    catch (e) {
      let hole = -1;
      for (let z = 0; z < p.length; z++) if (p[z] === undefined) { hole = z; break; }
      console.log("SITE", k.slice(0, 30), "len", p.length, "hole@", hole, JSON.stringify(p).slice(0, 200), "|", e.message);
      throw e;
    }
  }
  const json = buckets.map((b) => JSON.stringify(b));
  const manifest = JSON.stringify(scope.map((d) => [d.id, d.layer, d.len, d.head.slice(0, 60)]));
  return { scope, stats, byTerm, buckets, json, manifest, truncated, bytes: json.reduce((s, j) => s + j.length, 0) };
}

function search(deck, q, wantTop = 3) {
  const { scope, stats, buckets, json } = deck;
  const terms = [...new Set(tokenize(q))];
  const bset = new Set(terms.map((t) => h32(t) % buckets.length));
  const t0 = process.hrtime.bigint();
  const merged = {};
  for (const bi of bset) Object.assign(merged, JSON.parse(json[bi]));
  const t1 = process.hrtime.bigint();
  const acc = new Map();
  const layers = [...stats.entries()];
  for (const t of terms) {
    for (let L = 0; L < layers.length; L++) {
      const layer = layers[L][0], st = layers[L][1];
      const raw = merged[layer + "|" + t];
      if (!raw) continue;
      const w = idfF(st.df.get(t) || 1, st.n) * (LAYER_W[layer] || 1);
      if (typeof raw === "string") {
        const f = decodePostings(raw);           // 平铺 [i,tf,i,tf,...]
        for (let z = 0; z < f.length; z += 2) {
          const doc = scope[f[z]];
          let sc = w * tfSat(f[z + 1], doc.len, st.avgdl);
          if (doc.id.includes(t)) sc *= TITLE_BOOST;
          if (doc.head.includes(t)) sc *= HEAD_BOOST;
          acc.set(f[z], (acc.get(f[z]) || 0) + sc);
        }
      } else {
        for (let z = 0; z < raw.length; z++) {
          const i = raw[z][0], tf = raw[z][1];
          const doc = scope[i];
          let sc = w * tfSat(tf, doc.len, st.avgdl);
          if (doc.id.includes(t)) sc *= TITLE_BOOST;
          if (doc.head.includes(t)) sc *= HEAD_BOOST;
          acc.set(i, (acc.get(i) || 0) + sc);
        }
      }
    }
  }
  const t2 = process.hrtime.bigint();
  const ranked = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, wantTop).map((e) => scope[e[0]].id);
  return { ranked, parseMs: Number(t1 - t0) / 1e6, scoreMs: Number(t2 - t1) / 1e6, buckets: bset.size };
}

function fullRank(deck, q, top = 3) {
  const { scope, stats } = deck;
  const terms = [...new Set(tokenize(q))];
  const s = new Map();
  scope.forEach((d, i) => {
    const st = stats.get(d.layer);
    let sc = 0;
    for (const t of terms) { const tf = d.tf.get(t); if (!tf) continue; sc += idfF(st.df.get(t) || 1, st.n) * tfSat(tf, d.len, st.avgdl); }
    if (terms.some((t) => d.id.includes(t))) sc *= TITLE_BOOST;
    if (terms.some((t) => d.head.includes(t))) sc *= HEAD_BOOST;
    sc *= (LAYER_W[d.layer] || 1);
    if (sc > 0) s.set(i, sc);
  });
  return [...s.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map((e) => scope[e[0]].id);
}

const COMBOS = process.env.ONE ? [[60000, 256, true]]
  : (() => { const c = []; for (const L of [20000, 40000, 60000, 120000]) for (const K of [128, 256, 512]) for (const e of [false, true]) c.push([L, K, e]); return c; })();
const rows = [];
for (const [LEN_MAX, BUCKETS, encode] of COMBOS) {
    {
      const deck = buildDeck(LEN_MAX, BUCKETS, encode);
      let agree = 0, parse = 0, score = 0, nb = 0;
      for (const q of QUERIES) {
        const r = search(deck, q);
        const truth = fullRank(deck, q);
        if (truth.length && truth.some((x) => r.ranked.includes(x))) agree++;
        parse += r.parseMs; score += r.scoreMs; nb += r.buckets;
      }
      const n = QUERIES.length;
      rows.push({ dbg: (() => { const o = []; for (const q of QUERIES) { const r = search(deck, q); const t = fullRank(deck, q); o.push(`${q} | 索引 ${r.ranked.join(",")} | 全正文 ${t.join(",")} | ${t.length === 0 ? "N/A" : (t.some((x) => r.ranked.includes(x)) ? "OK" : "MISS")}`); } return o; })(),
        scopeChars: deck.scope.reduce((s, d) => s + d.len, 0),
        LEN_MAX, BUCKETS, encode, scopeN: deck.scope.length,
        terms: deck.byTerm.size, mb: (deck.bytes / 1048576).toFixed(2),
        maxBucketKB: (Math.max(...deck.json.map((j) => j.length)) / 1024).toFixed(1),
        cardKB: (deck.manifest.length / 1024).toFixed(1),
        agree: `${agree}/${n}`, parseMs: (parse / n).toFixed(2), scoreMs: (score / n).toFixed(2),
        buckets: (nb / n).toFixed(1), trunc: deck.truncated
      });
    }
}
console.log("LEN_MAX 桶数 编码 | 范围内部数 词项数 总体积MB 最大桶KB 卡片KB | 一致率 平均读桶 parse_ms score_ms 截断");
for (const r of rows) {
  if (process.env.VERBOSE) for (const d of (r.dbg || [])) console.log(d);
  console.log(`每万字索引成本 ${r.mb}MB/${(r.scopeChars / 10000).toFixed(0)}万字 = ${r.mb / (r.scopeChars / 10000)}.MB/万字`);
  console.log(`${String(r.LEN_MAX).padStart(7)} ${String(r.BUCKETS).padStart(4)} ${r.encode ? "紧凑" : "JSON"} | ` +
    `${String(r.scopeN).padStart(4)} ${String(r.terms).padStart(7)} ${r.mb.padStart(7)} ${r.maxBucketKB.padStart(8)} ${r.cardKB.padStart(7)} | ` +
    `${r.agree.padStart(5)} ${r.buckets.padStart(6)} ${r.parseMs.padStart(9)} ${r.scoreMs.padStart(9)} ${String(r.trunc).padStart(6)}`);
}
