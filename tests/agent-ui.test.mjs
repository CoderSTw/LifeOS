// P2-4 Agent 任务可视化契约测试（纯静态检查，不连生产、不跑浏览器）。
// 验收点：普通用户看到进度与结果；技术日志在可展开区；确认卡必须带
// task_id + step_id + operation(tool/args) + target 四项，不允许模糊总确认。
// 运行：node tests/agent-ui.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.message)); process.exitCode = 1; });

const src = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");

console.log("agent-ui (P2-4)");

await t("任务抽屉有独立的 Agent 页签，不与旧队列混在一起", () => {
  assert.match(src, /id="tabAgent"[^>]*>Agent 任务</);
  assert.match(src, /\['tabAgent', 'agent'\]/);
  assert.match(src, /\$\('tabAgent'\)\.addEventListener/);
});

await t("展示人话进度：目标/步数/状态徽标/原因，不直接铺技术日志", () => {
  assert.match(src, /at-goal/);
  assert.match(src, /第 . \+ \(t\.step_done \|\| 0\) \+ '\/'/);
  assert.match(src, /AGENT_STATE/);
  assert.match(src, /agentStepText\(s\)/);
  assert.match(src, /s\.reason \|\| s\.tool/);
});

await t("详细日志进入可展开区，默认折叠", () => {
  assert.match(src, /el\('details'\)/);
  assert.match(src, /el\('summary', '', '查看具体步骤与日志'\)/);
  assert.match(src, /el\('pre', '', '加载中…'\)/);
  assert.match(src, /错误：/);
});

await t("确认卡关联具体任务/操作/目标：四项参数齐全且拒绝模糊总确认", () => {
  assert.match(src, /task_id: t\.id, step_id: step\.id, decision: decision/);
  assert.match(src, /operation: \{ tool: step\.tool, args: step\.args \|\| \{\} \}, target: step\.target/);
  assert.ok(src.includes("'确认执行' : '拒绝') + '「' + (step.target || step.tool) + '」这一步？'"),
    "确认文案必须点名具体对象，不能是模糊总确认");
  assert.match(src, /status === 'awaiting_confirm'/);
});

await t("Agent 页签独立取数，不误触旧任务队列 API", () => {
  assert.match(src, /if \(tab === 'agent'\) \{ agentData = null; renderTasks\(\); return; \}/);
  assert.match(src, /api\('\/m\/api\/agent\/list'\)/);
  assert.match(src, /api\('\/m\/api\/agent\/detail\?task_id=' \+ encodeURIComponent\(t\.id\)\)/);
});

console.log("agent-ui: " + n + " tests passed");
