// v3 一次性验收：Phase 0（分类）/ Phase 1（写入幂等）/ Phase 2（分段召回）/ Phase 3（会话·成本）
// 用法：node scripts/v3_acceptance.mjs
// 只读为主，会写的三处都用 TEST- 前缀，跑完给出清理语句。
import { readToken, authHeaders } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());

async function j(method, path, body) {
  const t0 = Date.now();
  const res = await fetch(BASE + path, {
    method, headers: H, body: body ? JSON.stringify(body) : undefined
  });
  const ms = Date.now() - t0;
  let obj = null, text = "";
  try { text = await res.text(); obj = JSON.parse(text); } catch {}
  return { status: res.status, ms, obj, text: text.slice(0, 300) };
}

const CASES = [
  ["我老婆叫什么名字", "query"],
  ["今天把文化宫的排练搞完了，累死了", "record"],
  ["我 2019 年买房花了多少钱", "query"],
  ["明天想去海边，你觉得去哪比较好", "ask"],
  ["把 2026 年支付宝账单按类别汇总成一张表", "task"],
  ["团团是谁", "query"],
  ["我记得我考公考过几次来着", "query"],
  ["记一下：2011 年我在花园村中学读初二", "record"],
  ["我父亲是做什么的", "query"],
  ["帮我写一份 2026 年秋季开学通知的稿子", "task"]
];

let hit = 0, modelUsed = 0, totalMs = 0;
console.log("=== Phase 0：意图分类（线上 10 句）===");
for (const [text, want] of CASES) {
  const r = await j("POST", "/api/intent", { content: text });
  const got = r.obj && r.obj.final;
  const ok = got === want;
  if (ok) hit++;
  if (r.obj && r.obj.model && r.obj.model.source === "model") modelUsed++;
  totalMs += r.ms;
  console.log(` ${ok ? "✓" : "✗"} ${text.slice(0, 20).padEnd(22)} 期望=${want} 判成=${got} ` +
    `来源=${r.obj && r.obj.model && r.obj.model.source} ${r.ms}ms`);
}
console.log(`命中 ${hit}/10（验收线 ≥8）· 叫了模型 ${modelUsed} 次 · 平均 ${Math.round(totalMs / CASES.length)}ms\n`);

console.log("=== Phase 1：写入幂等 ===");
const op = "TEST-op-" + Date.now().toString(36);
const a1 = await j("POST", "/api/record", {
  content: "TEST 幂等验证：" + Date.now(), source: "acceptance", operation_id: op
});
const a2 = await j("POST", "/api/record", {
  content: "TEST 幂等验证：" + Date.now(), source: "acceptance", operation_id: op
});
console.log(` 首次 ${a1.status} duplicate=${a1.obj && a1.obj.duplicate} · ` +
  `重发 ${a2.status} duplicate=${a2.obj && a2.obj.duplicate} · inbox=${a1.obj && a1.obj.inbox_id}`);

console.log("\n=== Phase 2：分段索引与召回 ===");
const st0 = await j("GET", "/api/kit/index/status");
console.log(" 建索引前：" + JSON.stringify(st0.obj));
const b1 = Date.now();
const build = await j("POST", "/api/kit/index/build", { max_chunks: 400 });
console.log(` 建一批：写入 ${(build.obj && build.obj.chunks_written) || 0} 段 · ${Date.now() - b1}ms`);
const st1 = await j("GET", "/api/kit/index/status");
console.log(" 建索引后：" + JSON.stringify(st1.obj));
for (const t of ["文化宫", "庄谨瑜", "板胡", "金色港湾"]) {
  const p = await j("GET", "/api/kit/index/probe?t=" + encodeURIComponent(t));
  const rows = (p.obj && p.obj.rows) || [];
  console.log(` MATCH「${t}」→ ${rows.length} 段 · ${p.ms}ms` +
    (rows.length ? ` · ${String(rows[0].title).slice(0, 24)} @${rows[0].char_start}-${rows[0].char_end}` : ""));
}

console.log("\n=== Phase 3：会话 / 成本 / 冲突 / 回滚 ===");
const sid = "TEST-session-" + Date.now().toString(36);
const s1 = await j("POST", "/api/session/save", {
  session_id: sid,
  messages: [{ r: "u", t: "TEST 会话第一条", k: "k1" }, { r: "a", t: "TEST 回答", k: "k2" }]
});
const s2 = await j("POST", "/api/session/save", {
  session_id: sid,
  messages: [{ r: "u", t: "TEST 会话第一条", k: "k1" }, { r: "a", t: "TEST 回答", k: "k2" }]
});
const s3 = await j("GET", "/api/session/load?session_id=" + encodeURIComponent(sid));
console.log(` 推送 ${s1.obj && s1.obj.saved} 条 · 再推 ${s2.obj && s2.obj.saved} 条（应为 0，幂等）` +
  ` · 拉回 ${s3.obj && s3.obj.count} 条（应为 2）`);
const cost = await j("GET", "/api/cost");
console.log(" 成本面板：" + JSON.stringify({
  budget: cost.obj && cost.obj.budget_rmb, spent: cost.obj && cost.obj.spent_today_rmb,
  calls: cost.obj && cost.obj.calls_today, trend7: (cost.obj && cost.obj.trend7 || []).length
}));
const cf = await j("GET", "/api/kit/facts/conflicts");
console.log(" 事实冲突组数：" + (cf.obj && cf.obj.count));
const rb = await j("POST", "/api/kit/facts/rollback", { fact_key: "TEST-不存在的键", version_id: 999999 });
console.log(" 回滚保护（应 404/参数错）：" + rb.status + " " + (rb.obj && rb.obj.error));
console.log("\n清理测试数据：");
console.log("  DELETE FROM lifeos_inbox WHERE source_platform='acceptance';");
console.log("  DELETE FROM chat_logs WHERE session_id LIKE 'TEST-session-%';");
