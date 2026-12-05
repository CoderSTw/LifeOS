// 输入模式三按钮（2026-12-05 Owner 拍板）：记录（绿，默认）/ 问答（蓝）/ 回忆（黄）。
// 断言直接读源码字符串，不渲染 DOM——和仓库其余 UI 测试同口径。

import assert from "node:assert/strict";
import fs from "node:fs";

const page = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
const idx = fs.readFileSync(new URL("../src/index.js", import.meta.url), "utf8");

let n = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

t("1：三按钮顺序固定 记录→问答→回忆，＋在后", () => {
  const block = page.match(/<span class="composer-toggles">[\s\S]*?<\/span>/);
  assert.ok(block, "composer-toggles 存在");
  const ids = [...block[0].matchAll(/<button id="([\w]+)"/g)].map(m => m[1]);
  assert.deepEqual(ids, ["recordToggle", "aiToggle", "memoToggle", "btnPlus"], "顺序=记录/问答/回忆/＋");
});

t("2：默认点亮记录，文字与浅底色令牌齐全", () => {
  assert.ok(/<button id="recordToggle"[^>]*aria-pressed="true"[^>]*>记录<\/button>/.test(page), "记录默认 true 且文案「记录」");
  assert.ok(/<button id="aiToggle"[^>]*aria-pressed="false"[^>]*>问答<\/button>/.test(page), "问答默认 false 且文案「问答」");
  assert.ok(/<button id="memoToggle"[^>]*aria-pressed="false"[^>]*>回忆<\/button>/.test(page), "回忆默认 false 且文案「回忆」");
  assert.ok(page.includes(".record-toggle[aria-pressed=\"true\"]{background:var(--st-ok-bg)"), "记录浅绿");
  assert.ok(page.includes(".ai-toggle[aria-pressed=\"true\"]{background:var(--st-ask-bg)"), "问答浅蓝");
  assert.ok(page.includes(".memo-toggle[aria-pressed=\"true\"]{background:var(--st-wait-bg)"), "回忆浅黄");
  assert.ok(page.includes(".composer.record-on{border-color:var(--st-ok-line)"), "记录态输入框淡绿边");
});

t("3：冷启动恒记录，不恢复上次模式", () => {
  assert.ok(page.includes("var inputMode = 'record';"), "单一事实源默认 record");
  assert.ok(!/try \{ aiMode = localStorage\.getItem\(AI_MODE_STORE\)/.test(page), "不再读老问答键");
  assert.ok(!/try \{ memoMode = localStorage\.getItem\(MEMO_MODE_STORE\)/.test(page), "不再读老回忆键");
  assert.ok(!/if \(memoMode\) aiMode = false;/.test(page), "旧的二态互斥已移除");
});

t("4：三选一由 setInputMode 统一派生", () => {
  const block = page.slice(page.indexOf("function setInputMode(mode)"), page.indexOf("renderInputMode();", page.indexOf("function setInputMode(mode)")));
  assert.ok(block.includes("inputMode = mode;"), "写单一事实源");
  assert.ok(block.includes("aiMode = mode === 'ask';"), "问答派生");
  assert.ok(block.includes("memoMode = mode === 'memo';"), "回忆派生");
  assert.ok(page.includes("recordToggleBtn.addEventListener('click', function () { setInputMode('record'); });"), "记录按钮绑定");
  assert.ok(page.includes("setInputMode(inputMode === 'ask' ? 'record' : 'ask')"), "问答再点回记录");
  assert.ok(page.includes("setInputMode(inputMode === 'memo' ? 'record' : 'memo')"), "回忆再点回记录");
});

t("5：三种模式的发送语义各自确定", () => {
  assert.ok(page.includes("kit('memoir/say'"), "回忆走原版回忆录独立通道");
  assert.ok(page.includes("if (memoMode) {"), "回忆分支在模型链之前 return");
  assert.ok(page.includes("force_intent: opts.forceIntent || (aiMode ? '' : (inputMode === 'record' ? 'record' : ''))"), "记录强制 record，问答空，手动改判优先（I-010）");
  assert.ok(page.includes("confirm_no: opts.confirmNo ? true : false"), "问句确认卡选「否」不再弹第二次（I-009）");
  assert.ok(page.includes("mode: opts.forceIntent ? 'normal' : (aiMode ? 'ai' : 'normal')"), "问答走 AI 详答链，手动改判走 normal（I-010）");
  assert.ok(idx.includes("function resolveForcedIntent(cls, content, forced, aiMode, gateSaysQuestion, confirmNo)"), "服务端有统一强制意图闸");
  assert.ok(idx.includes('parseReminder(content)') && idx.includes('"record_remind_gate"'), "记录模式识别提醒（I-001）");
  assert.ok(idx.includes("needsModeConfirm") && idx.includes("mode_confirm"), "记录模式问句弹确认卡（I-009）");
});

t("6：构建号已 bump（UI 改动必须刷新 iOS 缓存）", () => {
  assert.ok(page.includes('export const MOBILE_BUILD = "2026-12-05T08:52:00Z"'), "构建号为本次横幅删除 bug 修复版本");
});

console.log(`\ninput-mode: ${n - bad}/${n} passed`);
