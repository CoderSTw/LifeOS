// KV 倒排检索核心：同一份打分逻辑，线上读 KV、离线读文件夹（离线用来验收，先验再发）。
// 设计要点：
//   · 只读查询词命中的分片（平均 2–3 片），复杂度 O(命中)，不是 O(全库)；
//   · 分片解析结果按 manifest 版本缓存在 isolate 里，第二次起 0 解析成本；
//   · BM25 用 k1=1.2 / b=0.75，idf 用 Lucene 变体（df>N/2 也不会为负）。
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const K1 = 1.2, B = 0.75, ALPHA = 0;   // ALPHA>0 时按绝对出现次数加一点权重（区分"提过 7 次"与"提过 1 次"）
const TITLE_BOOST = 2.0, HEAD_BOOST = 1.5;
// 问句里的脚手架词：命中它们不代表回答了问题（实测「我哪一年考公的」会被「一年/我哪」带偏）。
const SCAFFOLD = new Set(["我的","我叫","什么","是谁","在哪","哪一","一年","怎么","多少","哪些","一下","帮我","请问","记得","是不是","哪个","为什么"]);

export function hash32(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// 查询切词：中文 bigram + 英文数字整词（≥2）。与建索引时同一套。
export function queryTokens(text) {
  const out = [];
  const s = String(text || "").replace(/\s+/g, "");
  let ascii = "", prev = null;
  const flush = () => { if (ascii.length >= 2) out.push(ascii.toLowerCase()); ascii = ""; };
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (CJK.test(ch)) { flush(); if (prev) out.push(prev + ch); prev = ch; }
    else if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) { prev = null; ascii += ch; }
    else { flush(); prev = null; }
  }
  flush();
  return out;
}

function decode(postingsStr) {
  const out = [];   // 平铺 [docIdx, tf, ...]，少一层数组分配
  let prev = 0;
  const parts = postingsStr.split(";");
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    const dot = p.indexOf(".");
    if (dot < 0) continue;
    prev += parseInt(p.slice(0, dot), 36);
    out.push(prev, parseInt(p.slice(dot + 1), 36));
  }
  return out;
}

// shardOf(i) 返回该分片的对象（term -> "df|postings"）；读不到返回 null
export async function deckRank(manifest, query, shardOf, opts = {}) {
  const qTokens = Array.from(new Set(queryTokens(query))).slice(0, 24);
  if (!qTokens.length) return { hits: [], shards: 0, tokens: 0 };
  const shardIds = Array.from(new Set(qTokens.map((t) => hash32(t) % manifest.shards)));
  // 分片并行读：串行 5–7 次 KV 往返会白白多花 100–200 ms
  const loaded = await Promise.all(shardIds.map((id) => shardOf(id)));
  const shards = loaded.filter(Boolean);
  const k1 = Number(opts.k1 || manifest.k1 || K1), bb = Number(opts.b || manifest.b || B), alpha = Number(opts.alpha || 0);
  const N = manifest.n || 1;
  const avgdl = manifest.avgdl || 1;
  const acc = new Map();
  let matchedTerms = 0;
  // 第一遍：拿齐每个词的条目与 idf
  const found = [];
  for (const t of qTokens) {
    if (SCAFFOLD.has(t)) continue;
    let entry = null;
    for (const s of shards) { if (s[t]) { entry = s[t]; break; } }
    if (!entry) continue;
    const bar = entry.indexOf("|");
    const df = Number(entry.slice(0, bar)) || 1;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    found.push({ t, df, idf, list: decode(entry.slice(bar + 1)) });
  }
  // 第二遍：只保留"够稀有"的词（相对最强词的一半），避免一堆常用词把答案稀释掉
  const maxIdf = found.reduce((m, f) => Math.max(m, f.idf), 0);
  const keep = found.filter((f) => f.idf >= Math.max(0.8, maxIdf * 0.45));
  for (const { t, idf, list } of keep) {
    matchedTerms++;
    for (let i = 0; i < list.length; i += 2) {
      const di = list[i], tf = list[i + 1];
      const doc = manifest.docs[di];
      if (!doc) continue;
      let s = idf * (tf * (k1 + 1)) / (tf + k1 * (1 - bb + bb * doc.len / avgdl));
      if (alpha) s *= (1 + alpha * Math.log(1 + tf));
      s *= Number(doc.w || 1);
      if (String(doc.title).includes(t) || String(doc.path).includes(t)) s *= TITLE_BOOST;
      else if (String(doc.head).includes(t)) s *= HEAD_BOOST;
      acc.set(di, (acc.get(di) || 0) + s);
    }
  }
  const topK = opts.topK || 5;
  const hits = [...acc.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([di, score]) => {
      const d = manifest.docs[di];
      return { doc_id: d.id, title: d.title, path: d.path, category: d.cat, len: d.len, score };
    });
  return { hits, shards: shards.length, tokens: matchedTerms };
}

// ---------- 线上入口：manifest + 分片都走 KV，按版本缓存在 isolate 里 ----------
let MANIFEST_CACHE = null;
const SHARD_CACHE = new Map();

export function resetDeckCache() { MANIFEST_CACHE = null; SHARD_CACHE.clear(); }

export async function deckSearch(env, query, opts = {}) {
  if (!env || !env.KV) return { hits: [], shards: 0, tokens: 0, ver: null };
  if (!MANIFEST_CACHE) {
    const m = await env.KV.get("pidx:manifest", "json");
    if (!m || !m.v) return { hits: [], shards: 0, tokens: 0, ver: null };
    MANIFEST_CACHE = m;
  }
  const m = MANIFEST_CACHE;
  const shardOf = async (i) => {
    const k = m.v + ":" + i;
    if (SHARD_CACHE.has(k)) return SHARD_CACHE.get(k);
    const val = await env.KV.get("pidx:" + m.v + ":b" + String(i).padStart(3, "0"), "json");
    SHARD_CACHE.set(k, val);
    return val;
  };
  const r = await deckRank(m, query, shardOf, opts);
  return { hits: r.hits, shards: r.shards, tokens: r.tokens, ver: m.v };
}
