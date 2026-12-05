// 输入三按钮第二轮语义（2026-12-05 Owner 拍板）：
// I-001 记录识别提醒 / I-002 记录只存一份 / I-004 问答优先档案 /
// I-009 问句确认卡 / I-010 改判兜底 / task 意图整套退役。
// 直接读源码字符串断言，与仓库其余 UI 测试同口径。

import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const idx = read("../src/index.js");
const page = read("../src/mobile-page.js");
const intent = read("../src/intent.js");
const pipe = read("../src/v3-pipeline.js");
const daily = read("../src/daily-batch.js");
const queue = read("../src/queue.js");
const v3t = read("../tests/v3-pipeline.test.mjs");

let n = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

t("task 意图整套退役：主链路/意图表/派任务函数全清", () => {
  assert.ok(!idx.includes("intent === \"task\""), "index 无 task 分支");
  assert.ok(!idx.includes("taskIntake"), "index 无 taskIntake");
  assert.ok(!idx.includes("/m/api/tasks/plan"), "tasksPlan 端点已删");
  assert.ok(!pipe.includes("taskIntake"), "v3-pipeline 无 taskIntake");
  assert.ok(!intent.includes('"task"'), "INTENTS 无 task");
  assert.ok(!intent.includes('task: "问答 · 执行"'), "标签无 task");
  assert.ok(!intent.includes("taskHardSignal("), "硬门禁函数已删");
});

t("task 退役不误伤：任务抽屉/agent-tasks 工作流仍在", () => {
  assert.ok(page.includes("id=\"tabOpen\""), "任务抽屉页签仍在");
  assert.ok(idx.includes("/m/api/agent/detail"), "agent 任务详情路由仍在");
  assert.ok(idx.includes("/api/tasks/list"), "通用任务引擎仍在");
  assert.ok(queue.includes("metric_extract"), "系统任务（体检指标抽取）仍在");
  assert.ok(!v3t.includes('"task_gate"'), "测试不再钉 task_gate");
});

t("I-001：记录模式识别提醒，硬信号优先于强制 record", () => {
  const block = idx.slice(idx.indexOf("function resolveForcedIntent"), idx.indexOf("// 档案库接口的依赖装配"));
  assert.ok(block.includes("parseReminder(content)"), "用现成提醒规则");
  assert.ok(block.includes('"record_remind_gate"'), "命中后改判 remind");
  assert.ok(!block.includes("taskHardSignal"), "不接 task（已退役）");
});

t("I-002：记录模式跳过随手记双写", () => {
  assert.ok(page.includes("inputMode !== 'record' && looksLikeNote(text)"), "记录模式不写随手记");
  assert.ok(page.includes("kit('note/save'"), "note/save 端点保留给别的入口");
});

t("I-004：问答先查小抄/档案，答不了才 AI 详答", () => {
  const hits = [...idx.matchAll(/if \(aiMode && gateSaysQuestion\)/g)].length;
  assert.ok(hits >= 2, `stream + JSON 两条链都优先档案（实得 ${hits}）`);
  const factHits = [...idx.matchAll(/tryFactAnswer\(env, content\)/g)].length;
  assert.ok(factHits >= 3, `事实快答被调用（实得 ${factHits}）`);
});

t("I-009：记录遇问句不落库，弹是/否确认卡", () => {
  assert.ok(idx.includes("needsModeConfirm") && idx.includes('type: "mode_confirm"'), "后端返回待确认");
  assert.ok(idx.includes('"判断为问答，是否切换？"'), "提示文案正确");
  assert.ok(page.includes("info.modeConfirm"), "前端接收确认卡");
  assert.ok(page.includes("是，切到问答") && page.includes("否，仍按记录"), "两个按钮");
  assert.ok(page.includes("confirm_no: opts.confirmNo"), "选否后不重复弹");
  assert.ok(idx.includes("user_confirmed_record"), "后端认选否信号");
});

t("I-009：确认卡点是/否都用新 operation_id，防幂等误判", () => {
  const block = page.slice(page.indexOf("if (info.modeConfirm"), page.indexOf("row.appendChild(b);", page.indexOf("if (info.modeConfirm")));
  const resets = [...block.matchAll(/pendingOp = '';/g)].length;
  assert.ok(resets >= 2, `是/否都重置 op（实得 ${resets}）`);
});

t("I-010：改判保留为兜底，优先三按钮，问答模式也认", () => {
  assert.ok(page.includes("var INTENT_RETRY = { query: '查询', record: '记录', ask: '问答' };"), "改判菜单无 task");
  assert.ok(page.includes("mode: opts.forceIntent ? 'normal' : (aiMode ? 'ai' : 'normal')"), "改判走 normal 链");
  assert.ok(idx.includes('aiMode && !f) return { cls, needsConfirm: false }'), "问答无改判时保持 AI 模式");
  assert.ok(idx.includes('cls.source = "user_forced"'), "改判生效");
});

console.log(`\ninput-mode-v2: ${n - bad}/${n} passed`);
