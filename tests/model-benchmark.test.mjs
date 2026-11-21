// 免费模型实测台验收（2026-11-21）
// 守护三件真实踩过的坑：
//   1. GENERAL_CHAIN 里的 radeon-qwen 也必须能被 pinProvider 钉住，不能误报 pinned_unavailable；
//   2. qa / json 的判分规则不许向模型要材料里没有的信息（年份、多余的"辞职"二字）；
//   3. 矩阵要自己限流，不能一次请求把 Cloudflare subrequest 额度打爆。
import assert from "node:assert/strict";
import fs from "node:fs";
import { BENCH_KEYS, BENCH_TASKS, benchmarkTaskRules, benchmarkMatrix } from "../src/model-benchmark.js";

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

console.log("model-benchmark: 3 项通过");
