// 本轮（2026-11-22 深夜）三项产品改动的 UI/路由断言：直接读源码字符串，不渲染 DOM。
// A 启动即空白新会话；B 回忆模式按钮与原版弹窗；C 电脑版根路由 + 姿态锁。
import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
const kit = fs.readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");
const idx = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

t("A：冷启动不再读回上次对话（localStorage 恢复已停用）", () => {
  assert.ok(!/chatHistory = JSON.parse\(localStorage.getItem\(CHAT_STORE\)/.test(page),
    "启动读取 lifeos_chat_v1 恢复对话的代码必须移除");
  assert.ok(!/setTimeout\(pullSession/.test(page), "启动不拉云端会话");
  assert.ok(page.includes("function renderConversation"), "从历史会话点开的渲染路径保留");
});

t("B：回忆开关存在且浅黄，与详答互斥", () => {
  assert.ok(page.includes('id="memoToggle"'), "按钮存在");
  assert.ok(page.includes(".memo-toggle[aria-pressed=\"true\"]{background:var(--yellow)"), "浅黄激活态");
  assert.ok(page.includes("if (memoMode) aiMode = false;"), "互斥1");
  assert.ok(page.includes("if (aiMode) memoMode = false;"), "互斥2");
});

t("B：回忆发送走 memoir/say，回执报段数与累计字数", () => {
  assert.ok(kit.includes('action === "memoir/say"'), "服务端路由注册");
  assert.ok(kit.includes('action === "memoir/original"'), "原版读取路由");
  assert.ok(page.includes("kit('memoir/say'"), "前端独立通道（不进 ai-chat）");
  assert.ok(page.includes("已存入原版回忆录"), "回执条文案");
});

t("B：原版入口（＋菜单/弹窗/导出）齐备", () => {
  assert.ok(page.includes("openMemoModal"), "弹窗函数");
  assert.ok(page.includes("sheetRow('回忆录原版'"), "菜单入口");
  assert.ok(page.includes("'lifeos 口述回忆录.md'"), "导出文件名");
});

t("C：根路径与 /m 返回同一份页面（不复制代码）", () => {
  const mRoute = /path === "\/m" \|\| path === "\/m\/" \|\| path === "\/m\/index\.html"[\s\S]{0,120}?return mobilePage\(\)/.test(idx);
  const rootRoute = /path === "\/" \|\| path === "\/index\.html"[\s\S]{0,120}?return mobilePage\(\)/.test(idx);
  assert.ok(mRoute, "/m 走 mobilePage");
  assert.ok(rootRoute, "根路径走同一个 mobilePage");
});

t("C：桌面进入时姿态锁 wide（URL 判定，不改手机行为）", () => {
  assert.ok(
    page.includes("location.pathname==='/'||location.pathname==='/index.html'){document.body.classList.add('posture-wide')"),
    "首帧脚本：根路径直接 posture-wide");
  // posture() 函数本身也要认 URL，否则 resize 一触发就被几何判定打回 cover。
  assert.ok(/function posture\(\)[\s\S]{0,260}?pn === '\/' \|\| pn === '\/index\.html'\) return 'wide'/.test(page),
    "posture() 认根路径锁 wide（电脑版窗口拉小不塌）");
});

t("D：横屏「今天」已换成运动入口，右下放射弧复用同一套 exPanel", () => {
  // 今天列已常驻，顶部不再需要「今天」入口；改为运动钮触发竖屏同款训练弧。
  assert.ok(!page.includes('id="wideToday"'), "wideToday 按钮已移除");
  assert.ok(page.includes('id="wideExercise"'), "横屏运动入口按钮存在");
  assert.ok(page.includes("$('wideExercise').addEventListener"), "运动入口已绑定点击");
  assert.ok(page.includes("arcToggleFn($('wideExercise'))"), "运动入口复用弧开合逻辑");
  assert.ok(page.includes('id="wideSess"'), "横屏对话记录入口保留");
  // 同一 exPanel 按姿态换圆心/角度：wide 用负角右下放射，cover 仍是左上弧。
  assert.ok(page.includes("ARC_WIDE_ANG = [-28, -55, -82]"), "右下放射角度（负角 dy 向下）");
  assert.ok(page.includes("ARC_COVER_ANG = [155, 110, 65]"), "竖屏左上弧角度不变");
  assert.ok(/return document\.body\.classList\.contains\('posture-wide'\) \? wideEx : btnEx/.test(page),
    "弧圆心按姿态：wide=左上运动钮 / cover=右下训练钮");
  assert.ok(/body\.posture-cover #exPanel,body\.posture-wide #exPanel\{/.test(page),
    "wide 下 exPanel 不再被 display:none 隐藏");
  // 设置抽屉在 wide 下仍右侧滑入，不盖住常驻今天列。
  assert.ok(/body\.posture-wide \.drawer\.left\{[\s\S]{0,160}?right:0;transform:translateX\(102%\)/.test(page),
    "wide 设置抽屉右入（translateX(102%)）");
  assert.ok(/return -1;\s+\/\/ 设置：右缘左滑/.test(page), "signFor 设置恒右入");
});

t("E：输入框两层结构全局统一（上文字 + 左下两胶囊 + 右下发送），去掉小字", () => {
  // HTML：两层容器 + 两枚胶囊 + 独立发送钮，textarea 起步两行。
  assert.ok(/<div class="composer-foot">[\s\S]{0,400}?<button id="send"/.test(page),
    "composer-foot 两层结构存在且含发送钮");
  assert.ok(/<textarea id="input" rows="2"/.test(page), "输入框起步两行");
  assert.ok(page.includes('id="aiToggle"') && page.includes('id="memoToggle"'), "AI 详答/回忆两枚胶囊");
  // 两处 .composer CSS（基础 + 覆盖档）都要是纵向两层，不能留单行 flex。
  var composers = page.match(/\.composer\{[\s\S]*?\}/g) || [];
  var colCount = composers.filter(function (c) { return /flex-direction:column/.test(c); }).length;
  assert.ok(colCount >= 2, "两处 composer 均为纵向两层（实得 " + colCount + "）");
  // 小字提示已彻底移除：HTML span 与 CSS 规则都不留。
  assert.ok(!page.includes('id="aiHint"') && !page.includes('id="memoHint"'), "小字 span 已删");
  assert.ok(!/\.ai-hint\{/.test(page) && !/\.memo-hint\{/.test(page), "小字 CSS 规则已删");
  assert.ok(!page.includes("'AI 详答 · 开'"), "胶囊文案恒定，不拼「· 开」");
});

// 全部 t() 的微任务排空后再汇总（否则 n 还没加就打印）。
setTimeout(() => {
  console.log(`\n${n - bad}/${n} passed`);
  if (bad) process.exit(1);
}, 50);
