// 检索评测：40 问冻结集，跑线上 /api/rank-probe（只读 D1/KV，不调模型）。
// 指标：Recall@3、MRR@5、按类别拆分；--gate 时低于阈值直接 exit 1。
//
// 用法：
//   node scripts/eval_retrieval.mjs              # 打印明细
//   node scripts/eval_retrieval.mjs --gate       # 部署门禁（不达标 exit 1）
//   node scripts/eval_retrieval.mjs --json       # 机器可读
//   node scripts/eval_retrieval.mjs --base http://127.0.0.1:8787
//   node scripts/eval_retrieval.mjs --local          # 打本地 dev 服务器，验本地改动（不打线上）
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const FIXTURE = path.join(ROOT, "tests", "fixtures", "retrieval_eval.json");
const TOKEN_FILE = path.join(ROOT, "scripts", ".lifeos_token");
const BASE = process.env.LIFEOS_BASE || "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const argv = process.argv.slice(2);
const GATE = argv.includes("--gate");
const JSON_OUT = argv.includes("--json");
const baseArg = argv.indexOf("--base");
// --local：验本地改动用，固定打 127.0.0.1:8787，避免误把本地代码评测打到线上旧版本。
// 2026-11-21 补：检索链改造 +175 行曾因门禁默认打线上而零自动化证据。
const LOCAL = argv.includes("--local");
const BASE_URL = LOCAL ? "http://127.0.0.1:8787"
  : (baseArg >= 0 ? String(argv[baseArg + 1] || BASE) : BASE);

const DAILY_FIXTURE = path.join(ROOT, "tests", "fixtures", "retrieval_daily.json");
const spec = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
const cases = spec.cases || [];
const categories = spec.categories || {};
const thresholds = spec.thresholds || {};
const dailySpec = JSON.parse(fs.readFileSync(DAILY_FIXTURE, "utf8"));
const dailyCases = dailySpec.cases || [];
const dailyThresholds = dailySpec.thresholds || {};

// 冻结集自检：不少于 40 问、5 类各不少于 8 题。防止有人随手删题把门禁放水。
// 2026-11-19 由「正好」改为「下界」：Owner 有独立证据的真实问句（竹笛/大二/赵鑫）要加进基线，
// 加题不是放水，写死 40 反而会把补题动作逼成改数字。删题照样挡。
if (cases.length < 40) {
  console.error(`评测集不得少于 40 问（只许加不许减），实际 ${cases.length}`);
  process.exit(2);
}
const countsByCat = {};
for (const c of cases) countsByCat[c.category] = (countsByCat[c.category] || 0) + 1;
for (const [cat, n] of Object.entries(countsByCat)) {
  if (n < 8) {
    console.error(`类别 ${cat} 不得少于 8 问，实际 ${n}`);
    process.exit(2);
  }
}
for (const cat of Object.keys(categories)) {
  if (!countsByCat[cat]) {
    console.error(`缺少类别 ${cat}`);
    process.exit(2);
  }
}

let token = "";
try { token = fs.readFileSync(TOKEN_FILE, "utf8").trim(); }
catch { console.error("缺少 scripts/.lifeos_token；评测需要 Bearer token（只读）"); process.exit(2); }

function hit(text, want) {
  const t = String(text || "");
  return (want || []).some((w) => t.includes(w));
}

async function probe(q) {
  const url = BASE_URL.replace(/\/+$/, "") + "/api/rank-probe?q=" + encodeURIComponent(q);
  let lastErr = null;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, {
        headers: { authorization: "Bearer " + token },
        signal: AbortSignal.timeout(30000)
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || ("HTTP " + r.status));
      return j;
    } catch (e) {
      lastErr = e;
      await new Promise((res) => setTimeout(res, 1200 * (i + 1)));
    }
  }
  throw lastErr || new Error("probe_failed");
}

async function runCase(c) {
  const t0 = Date.now();
  let j;
  try { j = await probe(c.q); }
  catch (e) {
    return { id: c.id, category: c.category, q: c.q, at3: false, mrr: 0, n: 0, error: String(e).slice(0, 160), top3: [] };
  }
  const hits = j.hits || [];
  const textOf = (h) => String(h.title || "") + " " + String(h.snippet || "");
  const at3 = hits.slice(0, 3).some((h) => hit(textOf(h), c.want));
  let mrr = 0;
  for (let i = 0; i < Math.min(5, hits.length); i++) {
    if (hit(textOf(hits[i]), c.want)) { mrr = 1 / (i + 1); break; }
  }
  return {
    id: c.id, category: c.category, q: c.q, at3, mrr, n: hits.length,
    tier: j.tier, stage: j.stage, paths: j.trace ? j.trace.paths : [],
    ms: Date.now() - t0,
    top3: hits.slice(0, 3).map((h) => String(h.title || "").slice(0, 28))
  };
}

const rows = [];
for (const c of cases) {
  rows.push(await runCase(c));
  // 顺序跑 40 问，给边缘侧留一点间隔；否则连续 D1/KV 查询偶发空响应会被算成失败。
  await new Promise((res) => setTimeout(res, 250));
}

// 边缘侧偶发空响应不应把整次门禁判死：隔 3 秒对失败题再跑一遍，
// 仍然失败才计入 errors（真实坏掉 vs 网络抖动要分开）。
for (let i = 0; i < rows.length; i++) {
  if (!rows[i].error) continue;
  await new Promise((res) => setTimeout(res, 3000));
  rows[i] = await runCase(cases[i]);
}

// 日常记录单独跑一组：刚记的必须能马上问回来。不能和旧档案混在一起看。
const dailyRows = [];
for (const c of dailyCases) {
  dailyRows.push(await runCase(c));
  await new Promise((res) => setTimeout(res, 250));
}
for (let i = 0; i < dailyRows.length; i++) {
  if (!dailyRows[i].error) continue;
  await new Promise((res) => setTimeout(res, 3000));
  dailyRows[i] = await runCase(dailyCases[i]);
}

const total = rows.length;
const recall = rows.filter((r) => r.at3).length / total;
const mrr = rows.reduce((s, r) => s + r.mrr, 0) / total;
const dailyTotal = dailyRows.length;
const dailyRecall = dailyTotal ? dailyRows.filter((r) => r.at3).length / dailyTotal : 0;
const dailyMrr = dailyTotal ? dailyRows.reduce((s, r) => s + r.mrr, 0) / dailyTotal : 0;
const dailyErrors = dailyRows.filter((r) => r.error).length;
const byCat = {};
for (const cat of Object.keys(categories)) {
  const rs = rows.filter((r) => r.category === cat);
  byCat[cat] = {
    n: rs.length,
    recall_at_3: rs.filter((r) => r.at3).length / Math.max(1, rs.length),
    mrr_at_5: rs.reduce((s, r) => s + r.mrr, 0) / Math.max(1, rs.length)
  };
}
const errors = rows.filter((r) => r.error).length;
const archivePass = errors === 0 &&
  recall >= Number(thresholds.recall_at_3 ?? 0.9) &&
  mrr >= Number(thresholds.mrr_at_5 ?? 0.8);
const dailyPass = dailyErrors === 0 &&
  dailyRecall >= Number(dailyThresholds.recall_at_3 ?? 0.8) &&
  dailyMrr >= Number(dailyThresholds.mrr_at_5 ?? 0.6);
const pass = archivePass && dailyPass;

if (JSON_OUT) {
  console.log(JSON.stringify({
    ok: pass, version: spec.version, base: BASE_URL,
    thresholds, recall_at_3: recall, mrr_at_5: mrr, errors, by_category: byCat,
    daily: {
      ok: dailyPass, thresholds: dailyThresholds,
      recall_at_3: dailyRecall, mrr_at_5: dailyMrr, errors: dailyErrors, rows: dailyRows
    },
    rows
  }, null, 2));
} else {
  for (const r of rows) {
    console.log(
      (r.at3 ? "✓" : "✗") + " " + r.id.padEnd(4) + " " + r.q.padEnd(24, " ") +
      " R@3 " + (r.at3 ? "1" : "0") +
      " MRR " + r.mrr.toFixed(2) +
      " [" + (r.tier || "-") + "/" + (r.stage || "-") + "]" +
      (r.error ? " ERROR " + r.error : "") +
      " → " + r.top3.join(" / ")
    );
  }
  console.log("\nRecall@3 " + (recall * 100).toFixed(1) + "% (" + rows.filter((r) => r.at3).length + "/" + total + ")" +
    " ｜ MRR@5 " + mrr.toFixed(3) + " ｜ 错误 " + errors);
  for (const [cat, m] of Object.entries(byCat)) {
    console.log("  " + (categories[cat] || cat) + ": R@3 " + (m.recall_at_3 * 100).toFixed(1) + "% / MRR " + m.mrr_at_5.toFixed(3));
  }
  console.log("日常记录: R@3 " + (dailyRecall * 100).toFixed(1) + "% (" +
    dailyRows.filter((r) => r.at3).length + "/" + dailyTotal + ")" +
    " ｜ MRR@5 " + dailyMrr.toFixed(3) + " ｜ 错误 " + dailyErrors);
  console.log("门禁 " + (pass ? "通过" : "未通过") +
    "（档案 R@3 ≥ " + (thresholds.recall_at_3 * 100).toFixed(0) + "% / MRR ≥ " + thresholds.mrr_at_5 +
    "；日常 R@3 ≥ " + (dailyThresholds.recall_at_3 * 100).toFixed(0) + "% / MRR ≥ " + dailyThresholds.mrr_at_5 + "）");
}

if (GATE && !pass) process.exitCode = 1;
