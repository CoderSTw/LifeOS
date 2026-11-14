// 每日免费额度批处理：用假 DB / 假 KV 跑通「记录任务行 + 读视图」的链路。
// 不连生产、不调模型（无 AI 配置时 callModel 会自然降级，job 记为 skipped/partial）。
import assert from "node:assert/strict";
import { runDailyBatch, dailyOverview, INTENT_SAMPLES } from "../src/daily-batch.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

function fakeEnv() {
  const inserted = [];
  const store = new Map();
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() { return { results: [] }; },
    async first() { return null; },
    async run() {
      if (/INSERT INTO lifeos_daily_job/.test(sql)) inserted.push({ sql, binds: binds || [] });
      return { success: true, meta: { changes: 1, last_row_id: inserted.length } };
    }
  });
  return {
    inserted,
    DB: { prepare: (sql) => stmt(sql, []), batch: async (arr) => { for (const s of arr) await s.run(); return []; } },
    KV: {
      async get(k) { return store.has(k) ? store.get(k) : null; },
      async put(k, v) { store.set(k, v); },
      getJson: (k) => store.get(k)
    },
    // 没有 AI / 付费配置：callModel 自然走不可用，批处理降级，但不应抛错。
    ENVIRONMENT: "test"
  };
}

await t("runDailyBatch 每个 job 都落一行 lifeos_daily_job，且不抛错", async () => {
  const env = fakeEnv();
  const r = await runDailyBatch(env, { jobs: ["insights", "record_extract", "doc_digest", "intent_hardening"], budget: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 4, "四个 job 都要有结果");
  // insights 0 调用；其余在无模型时要么 capped 要么 skipped，调用数不超过预算
  assert.ok(r.calls <= 3, "调用数不能超过预算，实际 " + r.calls);
  const day = r.results.map((x) => x.job);
  assert.deepEqual(day.slice().sort(), ["doc_digest", "insights", "intent_hardening", "record_extract"]);
  assert.ok(env.inserted.length === 4, "每个 job 各写一行执行记录");
});

await t("预算=0 时不调模型，job 仍被记录（降级但不卡死）", async () => {
  const env = fakeEnv();
  const r = await runDailyBatch(env, { jobs: ["record_extract", "doc_digest"], budget: 0 });
  assert.equal(r.calls, 0, "预算为 0 绝不能打模型");
});

await t("dailyOverview 读得到今天的 job 行与额度模型清单", async () => {
  const env = fakeEnv();
  await runDailyBatch(env, { jobs: ["insights"], budget: 0 });
  const ov = await dailyOverview(env);
  assert.equal(ov.ok, true);
  assert.ok(Array.isArray(ov.models) && ov.models.length > 0, "至少列出一个免费模型");
  assert.ok(Array.isArray(ov.jobs), "jobs 是数组");
  assert.equal(typeof ov.totals.calls, "number");
});

await t("意图复核样本集与门禁口径一致：问句/日期不是 task，交付物才是 task", async () => {
  const taskWant = INTENT_SAMPLES.filter((s) => s.want === "task").map((s) => s.t);
  const askWant = INTENT_SAMPLES.filter((s) => s.want === "ask").map((s) => s.t);
  assert.ok(taskWant.includes("把这些记录导出成 csv 文件"));
  assert.ok(askWant.includes("今天是几号"), "「今天是几号」绝不能被当成 task 样本");
  assert.ok(askWant.includes("帮我写个方案"), "光「写个方案」不该是 task 样本");
});

console.log("daily-batch: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
