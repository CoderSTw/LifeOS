// 体检指标抽取队列任务：注册、进度镜像、幂等写入。零真 D1、零真模型。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { TASK_HANDLERS } from "../src/queue.js";

const qsrc = fs.readFileSync(new URL("../src/queue.js", import.meta.url), "utf8");
const ksrc = fs.readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");

test("metric_extract handler 已注册，走 Queue 秒级消费而非夜间批处理", () => {
  assert.ok(TASK_HANDLERS.metric_extract, "metric_extract handler 必须注册");
  assert.match(qsrc, /async function handleMetricExtract/);
  // 立即调用：handler 里直接调 extractMetricsFromReport，不读 night/daily/scenario:drain
  const fn = qsrc.match(/async function handleMetricExtract\([\s\S]*?\n\}/);
  assert.ok(fn, "handler 函数存在");
  assert.match(fn[0], /extractMetricsFromReport\(/);
  assert.doesNotMatch(fn[0], /scenario\s*:\s*["']drain["']/, "不能用夜间 drain，有活就立即用额度");
});

test("进度镜像写 agent_tasks（第 N/M 步）", () => {
  const fn = qsrc.match(/async function handleMetricExtract\([\s\S]*?\n\}/)[0];
  assert.match(fn, /agentEnsureTask\(/);
  assert.match(fn, /agentBumpDone\(/);
  assert.match(fn, /agentFinishTask\(/);
});

test("上传命中体检即挂抽取任务，不等夜间；自动归类默认生效", () => {
  const fn = ksrc.match(/export async function uploadIntake\([\s\S]*?\n\}/)[0];
  assert.match(fn, /task_type:\s*["']metric_extract["']/, "上传即挂指标抽取");
  assert.match(fn, /autoCategory\(/, "默认自动归类");
  assert.match(fn, /\/体检\/\.test\(category\)/, "体检类才挂抽取");
});
