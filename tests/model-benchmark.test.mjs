// 免费模型实测台验收（2026-11-21）
// 守护三件真实踩过的坑：
//   1. GENERAL_CHAIN 里的 radeon-qwen 也必须能被 pinProvider 钉住，不能误报 pinned_unavailable；
//   2. qa / json 的判分规则不许向模型要材料里没有的信息（年份、多余的"辞职"二字）；
//   3. 矩阵要自己限流，不能一次请求把 Cloudflare subrequest 额度打爆。
import assert from "node:assert/strict";
import fs from "node:fs";
import { BENCH_KEYS, BENCH_TASKS, benchmarkTaskRules, benchmarkMatrix } from "../src/model-benchmark.js";
import { buildChain, SMALL_CHAIN, DRAIN_ORDER, DRAIN_TAIL_KEYS, TASK_ROUTES, taskChain } from "../src/model-router.js";

const router = fs.readFileSync(new URL("../src/model-router.js", import.meta.url), "utf8");
const bench = fs.readFileSync(new URL("../src/model-benchmark.js", import.meta.url), "utf8");

console.log("model-benchmark 开始");

// 1. 钉住范围覆盖 GENERAL_CHAIN
assert.match(router, /buildChain\(env, \{ freeOnly: true, scenario: "drain", includeGeneral: true \}\)/,
  "pinProvider 必须能钉住 GENERAL_CHAIN 的 radeon-qwen");
assert.ok(BENCH_KEYS.includes("radeon-qwen"), "实测台应覆盖 radeon-qwen，不许它躺在池里没证据");
assert.ok(BENCH_KEYS.includes("workbuddy-free"), "永久免费档也必须进实测台");

// 2. 判分规则自洽
const rules = benchmarkTaskRules();
const qa = rules.find((x) => x.id === "qa");
assert.deepEqual(qa.expects, ["2018", "1月"], "qa 不该要求材料没强调的'辞职'二字");
const json = rules.find((x) => x.id === "json");
assert.deepEqual(json.expects, ["events", "11-07", "戒酒"], "json 不该要求模型猜年份");
assert.ok(BENCH_TASKS.length >= 9, "任务矩阵至少覆盖九类任务");

// 3. 矩阵上限：env 里所有通道都不配置，仍然只发前 2 次调用就停。
let calls = 0;
const fakeEnv = {
  KV: null, DB: null, AI: null,
  ZHIPU_API_KEY: "x".repeat(20)
};
const out = await benchmarkMatrix(fakeEnv, ["classify", "rewrite"], ["zhipu-free"], { perInvocationCap: 1 });
assert.equal(out.results.classify.results.length, 1);
assert.equal(out.results.rewrite.code, "matrix_cap_reached", "第二个任务应被上限挡住，而不是把 subrequest 打爆");
assert.match(bench, /perInvocationCap/, "矩阵必须有显式上限");

// 4. 生产路由表按实测落地（不是写在文档里的空建议）
const env = {
  ZHIPU_API_KEY: "z".repeat(20),
  SILICONFLOW_API_KEY: "s".repeat(20),
  MODELSCOPE_API_KEY: "m".repeat(20),
  OPENROUTER_API_KEY: "o".repeat(20),
  TENCENT_MIMO_API_KEY: "t".repeat(20),
  RADEON_API_KEY: "r".repeat(20),
  WORKBUDDY_API_KEY: "w".repeat(20),
  QWEN_GW_API_KEY: "q".repeat(20),
  AI: { run: async () => ({ response: "ok" }) }
};
assert.equal(SMALL_CHAIN[0].key, "workersai-llama", "小任务首选必须是实测最快的 Workers AI，不是频繁 1305 的智谱");
assert.equal(SMALL_CHAIN[SMALL_CHAIN.length - 1].key, "zhipu-small", "智谱降兜底但不删除");
assert.equal(DRAIN_ORDER[0], "modelscope-free", "当天过期的魔粒必须先消耗");
for (const k of DRAIN_TAIL_KEYS) assert.ok(DRAIN_ORDER.indexOf(k) < 0, "本机会员额度不许进批量顺序：" + k);

// 任务路由真的改变 buildChain 的顺序（不是只在 TASK_ROUTES 里写着好看）
const polishKeys = buildChain(env, { task: "polish", freeOnly: true }).map((c) => c.key);
assert.equal(polishKeys[0], "workbuddy-free", "中文润色 WORKERS AI 只有 1/3，必须让 WorkBuddy 打头");
const classifyKeys = buildChain(env, { task: "classify", role: "small", freeOnly: true }).map((c) => c.key);
assert.equal(classifyKeys[0], "workersai-llama", "role=small 不能覆盖任务路由");
assert.ok(TASK_ROUTES.polish.indexOf("workersai-llama") < 0, "润色任务不该派给实测 1/3 的 Workers AI");
assert.equal(taskChain("not_registered").length, 0, "未登记任务不该乱插队");

console.log("model-benchmark: 4 项通过");
