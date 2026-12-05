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



t("B：三模式按钮（记录/问答/回忆）存在且浅色，互斥单选（2026-12-05 换设计）", () => {

  assert.ok(page.includes('id="recordToggle"') && page.includes('id="aiToggle"') && page.includes('id="memoToggle"'), "三枚按钮都在");

  assert.ok(page.includes(".record-toggle[aria-pressed=\"true\"]{background:var(--st-ok-bg)"), "记录浅绿激活态");

  assert.ok(page.includes(".ai-toggle[aria-pressed=\"true\"]{background:var(--st-ask-bg)"), "问答浅蓝激活态");

  assert.ok(page.includes(".memo-toggle[aria-pressed=\"true\"]{background:var(--st-wait-bg)"), "回忆浅黄激活态");

  assert.ok(page.includes("inputMode = mode;") && page.includes("aiMode = mode === 'ask';") && page.includes("memoMode = mode === 'memo';"), "三选一互斥由 setInputMode 统一派生");

  assert.ok(page.includes("var inputMode = 'record';"), "冷启动默认记录");

});



t("B：回忆发送走 memoir/say，回执报段数与累计字数", () => {

  assert.ok(kit.includes('action === "memoir/say"'), "服务端路由注册");

  assert.ok(kit.includes('action === "memoir/original"'), "原版读取路由");

  assert.ok(page.includes("kit('memoir/say'"), "前端独立通道（不进 ai-chat）");

  assert.ok(page.includes("已存入原版回忆录"), "回执条文案");

});



t("B：原版弹窗与导出保留，但＋菜单入口已退役（回看走档案库）", () => {

  assert.ok(page.includes("openMemoModal"), "弹窗函数保留");

  assert.ok(!page.includes("sheetRow('回忆录原版'"), "＋菜单入口已退役");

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

  assert.ok(page.includes("ARC_WIDE_ANG = [-27, -62, -97]"), "右下放射角度顺时针旋转，高抬腿 dx 为负与运动钮左对齐");

  assert.ok(page.includes("var R = wide ? 122 : 94"), "横屏弧半径 122，间距充足");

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



t("E：输入框两层结构全局统一（上文字 + 左下三胶囊 + 右下发送），去掉小字", () => {

  // HTML：两层容器 + 三枚胶囊（记录/问答/回忆）+ 独立发送钮，textarea 起步两行。

  assert.ok(/<div class="composer-foot">[\s\S]{0,700}?<button id="send"/.test(page),

    "composer-foot 两层结构存在且含发送钮");

  assert.ok(/<textarea id="input" rows="2"/.test(page), "输入框起步两行");

  assert.ok(page.includes('id="recordToggle"') && page.includes('id="aiToggle"') && page.includes('id="memoToggle"'), "记录/问答/回忆三枚胶囊");

  assert.ok(/<button id="recordToggle"[\s\S]{0,120}?aria-pressed="true"/.test(page), "记录默认点亮");

  // 两处 .composer CSS（基础 + 覆盖档）都要是纵向两层，不能留单行 flex。

  var composers = page.match(/\.composer\{[\s\S]*?\}/g) || [];

  var colCount = composers.filter(function (c) { return /flex-direction:column/.test(c); }).length;

  assert.ok(colCount >= 2, "两处 composer 均为纵向两层（实得 " + colCount + "）");

  // 小字提示已彻底移除：HTML span 与 CSS 规则都不留。

  assert.ok(!page.includes('id="aiHint"') && !page.includes('id="memoHint"'), "小字 span 已删");

  assert.ok(!/\.ai-hint\{/.test(page) && !/\.memo-hint\{/.test(page), "小字 CSS 规则已删");

  assert.ok(!page.includes("'AI 详答 · 开'"), "胶囊文案恒定，不拼「· 开」");

});



t("F：横屏运动弧不被 rail 隐藏（真机不展开根因）+ rAF 双保险", () => {

  // 真机根因：exPanel 在 .rail 内，wide 下整条 rail display:none 会把弧面板一起藏掉。

  assert.ok(/body\.posture-wide \.rail\{display:block;position:static/.test(page),

    "wide 下 rail 不再整条 display:none");

  assert.ok(/body\.posture-wide \.rail > \.rail-btn\{display:none\}/.test(page),

    "改为只隐藏三个 rail 圆钮");

  assert.ok(/body\.posture-cover #exPanel,body\.posture-wide #exPanel\{/.test(page),

    "exPanel 两姿态都保留 fixed 定位");

  // iOS 26：点击当帧 rAF 可能被推迟，加 setTimeout 兜底展开。

  assert.ok(page.includes("setTimeout(function () { if (arcOpen) reveal(); }, 24)"),

    "弧展开有 setTimeout 兜底");

});



t("G：切模式不自动弹键盘（记录/问答/回忆统一）", () => {

  // 2026-12-05：三按钮统一走 setInputMode，整块不含 input.focus()。

  var modeBlock = page.slice(page.indexOf("function renderInputMode()"), page.indexOf("// ---------- 底部面板"));

  assert.ok(modeBlock.includes("function setInputMode(mode)"), "统一切换函数存在");

  assert.ok(!/input\.focus\(\)/.test(modeBlock), "切模式不自动聚焦输入框");

});



t("F：键盘回退白条——JS 接管 body 高度(--app-h)破 iOS 26/27 dvh 卡住", () => {

  assert.ok(/height:var\(--app-h,100dvh\)/.test(page), "body 高度优先用 JS 锁定的 --app-h");

  assert.ok(page.includes("setProperty('--app-h'"), "JS 动态设置 --app-h");

  // 2026-12-05 半屏 bug：基准高度改为「只抬不降」，且不再采信 localStorage 里的旧值
  // （旧实现把键盘收缩值当基准存起来，冷启动无条件读回 → body 半个屏）。
  // 同日第二轮：主屏 App 里取「布局视口 / 可视区」较大值，防止只剩 3/4 屏。

  assert.ok(page.includes("baseH = baseNow() || 0;"), "冷启动基准高度取实时视口");

  assert.ok(page.includes("if (l && v) return Math.max(l, v);"), "主屏 App 取布局视口与可视区较大值");

  assert.ok(page.includes("if (rotated || !baseH || h > baseH + 24) {"), "基准只抬不降（除旋转），防键盘收缩值污染");

  assert.ok(!page.includes("localStorage.getItem('lifeos_viewport_base_h')"), "不再采信持久化的旧基准");

  assert.ok(page.includes("var stages = [0, 80, 300]"), "失焦后多档延时兜底恢复");

  assert.ok(page.includes("void document.body.offsetHeight"), "强制重排破卡住的 dvh");

  assert.ok(page.includes("--safe-b:env(safe-area-inset-bottom,0px)"), "safe-b 带 0px 兜底");

});



t("F：横屏设置抽屉关闭态去投影——照搬外屏竖屏去竖影做法", () => {

  assert.ok(page.includes("body.posture-wide .drawer.left:not(.on){box-shadow:none}"),

    "wide 抽屉关闭态去投影，右侧不留竖影");

  assert.ok(page.includes(".drawer:not(.on){box-shadow:none}"), "外屏通用去投影规则仍在");

});



t("F：抽屉关闭灰闪修复——scrim 背景恒定近透明", () => {

  assert.ok(/\.scrim\{\s*position:fixed;inset:0;background:rgba\(20,22,28,0\.008\)/.test(page),

    "scrim 默认近透明，关时不跳深");

});



t("F：输入区极简白底+细灰边+淡影，模式联动配色", () => {

  assert.ok(/--composer-bg:#FFFFFF; --composer-line:#E4E7EC/.test(page), "亮色变量：白底细灰边");

  assert.ok(/--composer-shadow:0 1px 3px rgba\(20,22,28,\.04\)/.test(page), "极淡阴影");

  assert.ok(page.includes("background:var(--composer-bg);border:1px solid var(--composer-line)"),

    "composer 用变量而非灰底");

  assert.ok(/\.composer\.ai-on\{border-color:rgba\(77,107,254/.test(page), "AI 详答蓝边蓝影");

  assert.ok(/\.composer\.memo-on\{border-color:rgba\(216,150,20/.test(page), "回忆黄边黄影");

  assert.ok(/--composer-bg:#161920; --composer-line/.test(page), "暗色档也有对应变量");

});



t("H：横屏按钮互换 + 三处左对齐 + 竖屏三按钮上移", () => {

  // 运动/记录互换：运动钮改为 left:92px（原记录位），记录钮去掉 inline left 回默认 12px。

  assert.ok(/id="wideExercise"[^>]*style="left:92px"/.test(page), "运动钮移到右位");

  assert.ok(!/id="wideSess"[^>]*style="left:92px"/.test(page), "记录钮回左位");

  // 今天页标题/名言/板块统一左缘 16px。

  assert.ok(page.includes("body.posture-wide .tpage-h{padding-left:16px}"), "今天标题左对齐到 16");

  assert.ok(page.includes("body.posture-wide .thero{padding-left:0}"), "名言去掉额外 4px 左偏");

  // 对话记录标题与搜索框左对齐 16px。

  assert.ok(page.includes("body.posture-wide .sess-tools{padding-left:16px}"), "记录抽屉搜索框左对齐");

  // 竖屏三按钮上移：bottom 从 52 提到 118，底部落在输入框上方。

  assert.ok(/body\.posture-cover \.rail\{[\s\S]{0,260}?bottom:calc\(118px \+ var\(--safe-b\)\)/.test(page),

    "竖屏 rail bottom 提到 118px");

});



t("I：标题字号 22px（圆角屏遮挡）+ 全局无滚动条 + 空态首页禁滑", () => {

  assert.ok(/\.tpage-t\{font-size:var\(--fs-22\)/.test(page), "今天标题 22px");

  assert.ok(/\.drawer-h\{[\s\S]{0,260}?font-size:var\(--fs-22\)/.test(page), "抽屉标题 22px（令牌 --fs-22）");

  // 全局滚动条取消：WebKit + Firefox 两套

  assert.ok(/\*::-webkit-scrollbar\{display:none;width:0;height:0\}/.test(page), "全局隐藏 WebKit 滚动条");

  assert.ok(/\*\{scrollbar-width:none;-ms-overflow-style:none\}/.test(page), "Firefox/Edge 滚动条也隐藏");

  assert.ok(!/\.chat::-webkit-scrollbar\{width:4px\}/.test(page), "旧的 4px 灰滚动条已删");

  // 空态首页禁滑，有对话恢复

  assert.ok(/<main id="chat" class="chat empty-state">/.test(page), "chat 初始空态 class");

  assert.ok(/\.chat\.empty-state\{overflow:hidden\}/.test(page), "空态禁止滚动");

  assert.ok(/if \(chat\) chat\.classList\.remove\('empty-state'\)/.test(page), "hideEmpty 恢复滚动");

});



// 全部 t() 的微任务排空后再汇总（否则 n 还没加就打印）。

setTimeout(() => {

  console.log(`\n${n - bad}/${n} passed`);

  if (bad) process.exit(1);

}, 50);

