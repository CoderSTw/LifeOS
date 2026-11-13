// 单元测试：提醒解析（北京时间、一次性、只认明确说法）
// 运行：node tests/reminders.test.mjs
import assert from "node:assert/strict";
import { parseReminder, formatReminderWhen, parseCancelCandidate } from "../src/reminders.js";
import { ruleClassify, understandingLine } from "../src/intent.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok - " + name); };

// 2026-11-10 是周二；用它做固定基准，避免测试随当天漂移。
const NOW = Date.parse("2026-11-10T10:00:00+08:00");

console.log("reminders（今日待办解析）");

t("明天 + 动作", () => {
  const r = parseReminder("提醒我明天洗衣服", NOW);
  assert.equal(r.matched, true);
  assert.equal(r.dueDate, "2026-11-11");
  assert.equal(r.title, "洗衣服");
  assert.equal(r.dueTime, null);
});

t("周五 = 最近的周五，不跨周", () => {
  const r = parseReminder("提醒我周五汇报周工作", NOW);
  assert.equal(r.dueDate, "2026-11-13");
  assert.equal(r.title, "汇报周工作");
});

t("下周五 = 下一周", () => {
  const r = parseReminder("提醒我下周五交材料", NOW);
  assert.equal(r.dueDate, "2026-11-20");
});

t("没有日期时只问一句，不硬记", () => {
  const r = parseReminder("提醒我洗衣服", NOW);
  assert.equal(r.matched, true);
  assert.equal(r.needsDate, true);
  assert.match(r.ask, /哪天/);
});

t("晚上八点 = 20:00，标题不带时间", () => {
  const r = parseReminder("提醒我明天晚上八点吃药", NOW);
  assert.equal(r.dueTime, "20:00");
  assert.equal(r.title, "吃药");
});

t("11月20日 也能解析", () => {
  const r = parseReminder("提醒我11月20日交材料", NOW);
  assert.equal(r.dueDate, "2026-11-20");
  assert.equal(r.title, "交材料");
});

t("没有明确提醒词时不抢普通陈述", () => {
  assert.equal(parseReminder("明天要下雨", NOW).matched, false);
  assert.equal(parseReminder("今天去洗衣服", NOW).matched, false);
});

t("意图分类把提醒单独分出来", () => {
  assert.equal(ruleClassify("提醒我明天洗衣服").intent, "remind");
  assert.equal(ruleClassify("明天要下雨").intent, "record");
  assert.match(understandingLine({ intent: "remind", reminder: { whenLabel: "明天 11-11" } }), /记录 · 待办/);
});

t("取消候选能取到标题", () => {
  assert.deepEqual(parseCancelCandidate("取消提醒：洗衣服"), { title: "洗衣服" });
  assert.deepEqual(parseCancelCandidate("取消洗衣服提醒"), { title: "洗衣服" });
  // “取消这个任务”也会被当作候选；调用方查不到对应提醒时会继续走普通对话，不吞消息。
  assert.deepEqual(parseCancelCandidate("取消这个任务"), { title: "这个任务" });
});

t("显示标签", () => {
  assert.equal(formatReminderWhen("2026-11-10", "14:00", "2026-11-10"), "今天 14:00");
  assert.equal(formatReminderWhen("2026-11-11", null, "2026-11-10"), "明天 11-11");
});

console.log("reminders: " + n + " 项通过");
