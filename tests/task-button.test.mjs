// 常驻任务按钮契约测试（纯静态检查，不连生产、不跑浏览器）。
// 验收点：竖屏刷新旁的 #btnTasks、横屏运动右侧的 #wideTasks 都存在，
// 规格分别与 .rail-btn / .wide-today 一致，且都打开同一个任务抽屉。
// 运行：node tests/task-button.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.message)); process.exitCode = 1; });

const src = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");

console.log("task-button (常驻任务入口)");

await t("竖屏刷新旁有 #btnTasks，规格与 .rail-btn 一致", () => {
  assert.match(src, /id="btnTasks" class="rail-btn"[^>]*aria-label="任务队列"/);
  assert.match(src, /body\.posture-cover #btnTasks\{order:4\}/);
  assert.match(src, /#btnRefresh,body:not\(\.posture-cover\) #btnTasks\{display:none\}/);
});

await t("没有旧的全局隐藏规则把 #btnTasks 永久藏掉（浏览器实测曾踩此坑）", () => {
  const globalHide = [...src.matchAll(/^\s*#btnTasks\s*\{\s*display\s*:\s*none/gm)];
  assert.equal(globalHide.length, 0, "独立 ID 级 display:none 会压过 rail-btn，导致竖屏按钮不显示");
});

await t("横屏运动右侧有 #wideTasks，规格与 .wide-today 一致", () => {
  assert.match(src, /id="wideTasks" class="wide-today" style="left:168px"[^>]*aria-label="任务队列"/);
  assert.match(src, /id="wideExercise" class="wide-today wide-ex" style="left:92px"/);
});

await t("两个按钮都绑定打开同一个任务抽屉", () => {
  assert.match(src, /\$\('btnTasks'\)\.addEventListener\('click', openTasksDrawer\)/);
  assert.match(src, /\$\('wideTasks'\)\.addEventListener\('click', openTasksDrawer\)/);
  assert.match(src, /function openTasksDrawer\(\)[\s\S]{0,120}openDrawer\(taskDrawer\)/);
  assert.match(src, /function openTasksDrawer\(\)[\s\S]{0,160}loadTasks\(\)/);
});

await t("模糊/淡出态把任务按钮纳入，保持与刷新/运动一致", () => {
  assert.match(src, /body\.posture-cover\.ex-open #btnRefresh,body\.posture-cover\.ex-open #btnToday,body\.posture-cover\.ex-open #btnTasks/);
  assert.match(src, /body\.posture-cover\.today-open #btnRefresh,body\.posture-cover\.today-open #btnExercise,body\.posture-cover\.today-open #btnTasks/);
});

console.log("task-button: " + n + " tests passed" + (bad ? " (" + bad + " FAIL)" : ""));
