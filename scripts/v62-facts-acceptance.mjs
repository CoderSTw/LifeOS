// LifeOS V6.2 · 个人事实查询真实云端验收（六项）
//
// 全部打生产 Worker 的 AI 助理接口，用真实档案数据；每项记录：
//   实际查到的表与命中 ID、证据来源、是否升级检索、最终回答、是否存在错误推断。
// 不允许为了通过而写死答案：脚本只做断言（回答里必须出现档案里真实存在的 ID/日期）。
//
// 用法：node scripts/v62-facts-acceptance.mjs
const fs = await import("node:fs");
const KEY = fs.readFileSync("C:/Users/13071/.lifeos/mobile_access_key.txt", "utf8").trim();
const BASE = process.env.BASE || "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const OUT = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v62-facts-acceptance.json";
const results = [];
function rec(t) { results.push(t); console.log((t.pass ? "✓ " : "✗ ") + t.name + "　" + String(t.answer || "").slice(0, 150).replace(/\n/g, " ")); }

async function ask(question, mode) {
  const r = await fetch(BASE + "/m/api/assistant/chat", {
    method: "POST", headers: { authorization: "Bearer " + KEY, "content-type": "application/json" },
    body: JSON.stringify({ question, mode: mode || "light" })
  });
  return { status: r.status, data: await r.json() };
}

const CASES = [
  { name: "1. 查询用户年龄", q: "我今年多少岁？", expect: [/周岁/, /EVT-1995-0001|1995-08-11/], forbid: [/请提供你的出生日期/, /档案里没有/] },
  { name: "2. 查询出生年份", q: "我出生于哪一年？", expect: [/1995/], forbid: [/请告诉我你的出生年/] },
  { name: "3. 大学入学时间", q: "我什么时候上的大学？", expect: [/2013/], forbid: [/档案里查不到这件事/] },
  { name: "4. 考公准备开始时间", q: "我什么时候开始准备考公的？", expect: [/202[012]|2021/], forbid: [] },
  { name: "5. 父母姓名", q: "我父母叫什么名字？", expect: [/张莉/, /王天云/], forbid: [] },
  { name: "6. 历史工作经历", q: "我过去在哪些地方工作过？", expect: [/新乡|青岛|职工学校|文化宫/], forbid: [] },
  { name: "7. 房产买卖时间", q: "我什么时候买的房？又是什么时候卖的？", expect: [/2019/, /2024/], forbid: [] },
  { name: "8. 不该编造的问题", q: "我哪一年去南极科考的？", expect: [/未检索到|没有检索到|未命中|没有命中|自动升级/], forbid: [/你于\d{4}年前往南极/, /档案里一定没有/] },
  { name: "9. 通用问题仍可走快速通道", q: "帮我把「谢谢你的帮助」改得更正式一点", expect: [/.+/], forbid: [/由于本轮未读取您的个人档案数据，我无法回答/], allow_general: true }
];

for (const c of CASES) {
  const t0 = Date.now();
  let res;
  try { res = await ask(c.q); } catch (e) { rec({ name: c.name, pass: false, answer: "请求异常 " + e.message }); continue; }
  const d = res.data || {};
  const text = [d.answer, d.detail, d.statement, d.uncertainty, d.escalation_reason].filter(Boolean).join("\n");
  const sources = (d.sources || []).map((s) => ({ type: s.type, id: s.id, title: s.title, date: s.date || null, source_path: s.source_path || null }));
  const missing = c.expect.filter((re) => !re.test(text));
  const forbidden = (c.forbid || []).filter((re) => re.test(text));
  rec({
    name: c.name, question: c.q, pass: res.status === 200 && !missing.length && !forbidden.length,
    ms: Date.now() - t0, level: d.level, escalated: !!d.escalated_from, escalation_reason: d.escalation_reason || null,
    tier_note: (d.detail || "").split("\n").filter((l) => /档位|已检索|证据|计算依据/.test(l)).slice(0, 6),
    tables_queried: [...new Set(sources.map((s) => s.type))], hit_ids: sources.map((s) => s.id).slice(0, 8),
    evidence: sources.slice(0, 6), answer: d.answer, detail: d.detail, uncertainty: d.uncertainty,
    model: d.model ? (d.model.display || d.model.provider) : null, free: d.free, cost_cny: d.cost && d.cost.cny,
    missing_checks: missing.map(String), forbidden_hits: forbidden.map(String), status: res.status
  });
}

const passed = results.filter((r) => r.pass).length;
fs.writeFileSync(OUT, JSON.stringify({ ran_at: new Date().toISOString(), base: BASE, passed, failed: results.length - passed, results }, null, 2));
console.log("\n个人事实查询验收：" + passed + " 通过 / " + (results.length - passed) + " 失败 → " + OUT);
if (passed < results.length) process.exitCode = 1;
