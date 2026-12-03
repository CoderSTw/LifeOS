// 2026-11-21 · 每日额度板块大改（Task #31）的守护测试
// Owner 原话：「那我就要看看每个模型都干了些什么，准备干些什么，以及剩余的额度情况」
// 三件事对应三个数据源，缺一不可：
//   干了什么 → dailyOverview.model_activity（lifeos_ai_usage 真实台账聚合）
//   准备干什么 → model_order[].tasks_planned / model_activity[].planned_*（TASK_ROUTES 反查）
//   剩余额度 → model_order / drain.pools（原有，必须保留）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tasksForModel, TASK_ROUTES, FREE_CHAIN, GENERAL_CHAIN, SMALL_CHAIN } from "../src/model-router.js";

test("tasksForModel 反查：主岗与兜底分离且与 TASK_ROUTES 一致", () => {
  const wb = tasksForModel("workbuddy-free");
  assert.ok(Array.isArray(wb.primary) && Array.isArray(wb.backup));
  assert.ok(wb.primary.includes("qa"), "workbuddy-free 在 qa 链第一位，主岗必须含 qa");
  assert.ok(!wb.primary.includes("classify"), "classify 首位是 workersai，不算 wb 的主岗");
  assert.ok(wb.backup.includes("classify"), "classify 里 wb 是第二位，算兜底");
  const wai = tasksForModel("workersai-llama");
  assert.ok(wai.primary.includes("classify"), "Workers AI 分类主岗");
  // 每个链内模型至少能被反查到一次（防止 TASK_ROUTES 里写了不存在的 key）
  for (const t of Object.keys(TASK_ROUTES)) {
    for (const k of TASK_ROUTES[t]) {
      const r = tasksForModel(k);
      assert.ok(r.primary.length + r.backup.length > 0, "TASK_ROUTES 里登记的 key 必须能被反查：" + k);
    }
  }
});

test("dailyOverview 必须返回 model_activity 且聚合自真实台账", async () => {
  const src = fs.readFileSync(new URL("../src/daily-batch.js", import.meta.url), "utf8");
  assert.match(src, /model_activity/, "dailyOverview 返回体必须含 model_activity");
  assert.match(src, /FROM lifeos_ai_usage WHERE ts >= \?1 GROUP BY provider, model, task/, "聚合必须来自 lifeos_ai_usage 真实台账");
  assert.match(src, /tasksForModel/, "岗位反查必须被 dailyOverview 使用");
});

test("U-054 / U-056：岗位牌已并入逐模型额度页，逐模型调用次数可认领历史模型名", () => {
  const src = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  // 岗位牌原块已删——同题材由「额度」页的逐模型列表承担，避免同一份数据说两遍
  assert.doesNotMatch(src, /id="dailyDuty"/, "岗位牌主块应删除，别复活");
  assert.doesNotMatch(src, /d\.model_activity/, "岗位牌渲染代码应一并清掉");
  assert.match(src, /id="dqCappedList"/, "逐模型额度页必须存在");
  assert.match(src, /today_calls_by_model/, "逐模型调用次数来自北京日的真实台账");
  // U-056：Llama 历史模型名必须能被前缀认领，否则 Workers AI 的 Llama 行永远显示 0
  const quota = fs.readFileSync(new URL("../src/free-quota.js", import.meta.url), "utf8");
  assert.match(quota, /model_prefix: q\.model_prefix \|\| null/, "plan.models 要带出 model_prefix");
  assert.match(src, /m\.model_prefix && String\(r\.model\)\.indexOf\(m\.model_prefix\) === 0/, "前端要用前缀认领历史行");
  // 修复检查：同一 id 不允许出现两次（曾导致夜间体检建议永远渲染不出来）
  const ids = [...src.matchAll(/id="(daily[A-Za-z]+)"/g)].map((m) => m[1]);
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
  assert.deepEqual(dup, [], "daily* 相关 id 不允许重复：" + dup.join(","));
  // 夜间体检建议换了新 id 后渲染代码要同步
  assert.match(src, /\$\('dailyFindings'\)/, "夜间体检建议必须渲染到新 id dailyFindings");
  assert.doesNotMatch(src, /\$\('dailyDrain'\)[^;]*drain_findings/, "不允许再把夜间建议写进额度进度块");
});

test("同模型多链归一：zhipu-small 与 zhipu-free 台账合并显示", () => {
  // GENERAL/SMALL 在前、FREE 最后 → 同 provider|model 的 FREE key 覆盖旧值
  const seen = new Map();
  for (const c of GENERAL_CHAIN.concat(SMALL_CHAIN, FREE_CHAIN)) seen.set(c.provider + "|" + c.model, c.key);
  assert.equal(seen.get("zhipu|glm-4-flash-250414"), "zhipu-free", "智谱同一模型必须归到 zhipu-free，否则岗位牌出现两行智谱");
});
