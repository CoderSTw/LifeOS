// S7 检索 A/B 对照：同一 43 问冻结集，A=线上现有链顺序，B=bigram 影子重排。
// 只读 /api/rank-probe（不调模型、不花 DeepSeek 预算），用它返回的
// title/snippet/parts 在客户端做 bigramSim 重排，测 MRR@5 是否改善。
// C（Vectorize）不在这里跑——按 Owner 指令，只有 B 明显不够才建索引。
//
// 用法：node scripts/eval_retrieval_ab.mjs [--base URL]
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const spec = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "retrieval_eval.json"), "utf8"));
const cases = spec.cases || [];
const token = fs.readFileSync(path.join(ROOT, "scripts", ".lifeos_token"), "utf8").trim();
const ai = process.argv.indexOf("--base");
const BASE = (ai >= 0 ? String(process.argv[ai + 1]) : "https://lifeos.wangleidejia.asia").replace(/\/+$/, "");
const OUT = path.join(ROOT, "scripts", ".s7", "ab-result.json");

// 与 rank-fusion.js#bigramSim 同一口径：相邻二字组 Jaccard。
function bigrams(s) {
  const t = String(s || "").replace(/[\s\p{P}\p{S}]/gu, "").toLowerCase();
  const out = new Set();
  for (let i = 0; i + 1 < t.length; i++) out.add(t.slice(i, i + 2));
  return out;
}
function bigramSim(a, b) {
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((x) => { if (B.has(x)) inter++; });
  return inter / (A.size + B.size - inter);
}
function hit(text, want) {
  const t = String(text || "");
  return (want || []).some((w) => t.includes(w));
}
const textOf = (h) => String(h.title || "") + " " + String(h.snippet || "");

async function probe(q) {
  const url = BASE + "/api/rank-probe?q=" + encodeURIComponent(q);
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { authorization: "Bearer " + token }, signal: AbortSignal.timeout(30000) });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
      return j;
    } catch (e) {
      if (i === 3) throw e;
      await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
    }
  }
}

function metrics(ordered, want) {
  const at3 = ordered.slice(0, 3).some((h) => hit(textOf(h), want));
  let mrr = 0;
  for (let i = 0; i < Math.min(5, ordered.length); i++) {
    if (hit(textOf(ordered[i]), want)) { mrr = 1 / (i + 1); break; }
  }
  return { at3, mrr };
}

const rows = [];
for (const c of cases) {
  let j;
  try { j = await probe(c.q); }
  catch (e) { rows.push({ id: c.id, error: String(e).slice(0, 120) }); continue; }
  const hits = j.hits || [];
  // A：线上原顺序。
  const a = metrics(hits, c.want);
  // B：bigram 影子重排——只重排，不增删候选（保持公平：两者候选集相同）。
  const scored = hits.map((h, i) => ({ h, i, s: bigramSim(c.q, textOf(h)) }));
  scored.sort((x, y) => (y.s - x.s) || (x.i - y.i));
  const b = metrics(scored.map((x) => x.h), c.want);
  rows.push({ id: c.id, category: c.category, q: c.q, A: a, B: b, n: hits.length });
  await new Promise((res) => setTimeout(res, 120));
}

const good = rows.filter((r) => !r.error);
const avg = (key, field) => good.reduce((s, r) => s + r[key][field], 0) / Math.max(1, good.length);
const summary = {
  base: BASE, n: good.length, errors: rows.length - good.length,
  A: { recall_at_3: avg("A", "at3"), mrr_at_5: avg("A", "mrr") },
  B: { recall_at_3: avg("B", "at3"), mrr_at_5: avg("B", "mrr") }
};
summary.mrr_delta = summary.B.mrr_at_5 - summary.A.mrr_at_5;
summary.recall_delta = summary.B.recall_at_3 - summary.A.recall_at_3;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ version: spec.version, summary, rows }, null, 2));
console.log(JSON.stringify(summary, null, 2));
