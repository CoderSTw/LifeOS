// 2026-11-14 设置抽屉「写死结构」回归：历史遗留面板已下线，「模型额度」升级成「每日额度」。
// 云端「界面编排 / 模块开关」停用后，面板顺序写死在 HTML 里，不再有 applyPanels 重排、
// 也不再产 ui_change 待确认卡。这里校验：旧入口真的没了，新「每日额度」容器齐全，废面板已隐藏。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_HTML } from "../src/mobile-page.js";

function drawerHtml() {
  const a = MOBILE_HTML.indexOf('id="setDrawer"');
  const b = MOBILE_HTML.indexOf("</aside>", a);
  assert.ok(a > 0 && b > a, "模板里找不到设置抽屉");
  return MOBILE_HTML.slice(a, b);
}

test("旧的任务/模型手动入口整块不在页面里（任务只在对话+一处设置，模型不再手动选）", () => {
  assert.doesNotMatch(MOBILE_HTML, /id="modeSheet"/, "模式选择面板必须删除");
  assert.doesNotMatch(MOBILE_HTML, /id="btnMode"/, "手动模型/角色胶囊必须删除");
  assert.doesNotMatch(MOBILE_HTML, /id="taskChatModal"/, "任务对话弹窗必须删除");
  assert.doesNotMatch(MOBILE_HTML, /id="btnTasks"/, "顶栏任务队列按钮必须删除");
  // 付费模型不应再出现在手机端可选项里
  assert.doesNotMatch(MOBILE_HTML, /GLM-5\.3-FlashX/, "付费模型项必须删除");
});

test("「模型额度」已升级为「每日额度」，四个可观测容器齐全", () => {
  const html = drawerHtml();
  assert.match(html, /id="quotaFold"/, "每日额度复用原 quotaFold 位置");
  assert.match(html, /<span>每日额度<\/span>/, "标题改成每日额度");
  ["dailyJobs", "dailyModels", "dailyIntent", "dailyInsights", "dailyRun", "dailySummary"]
    .forEach((id) => assert.ok(html.includes('id="' + id + '"'), "缺少容器 " + id));
  // 旧的成本/额度列表 DOM 不应再保留
  assert.doesNotMatch(html, /id="costBox"/);
  assert.doesNotMatch(html, /id="quotaList"/);
});

test("洞察/时间线/模块开关/界面编排四个面板已隐藏", () => {
  const html = drawerHtml();
  ["insightFold", "timelineFold", "moduleFold", "uiFold"].forEach((id) => {
    const re = new RegExp('id="' + id + '"[^>]*style="display:none"');
    assert.match(html, re, id + " 应被隐藏");
  });
});

test("后台任务面板改名为「电脑任务」（任务执行唯一的 UI 入口）", () => {
  const html = drawerHtml();
  assert.match(html, /id="bigFold"/);
  assert.match(html, /<span>电脑任务<\/span>/);
  assert.doesNotMatch(html, /<span>后台任务<\/span>/);
});

test("设置分组标题仍在（常用/档案与数据/事实与洞察/界面与接入/高级·实验室）", () => {
  const html = drawerHtml();
  ["常用", "档案与数据", "事实与洞察", "界面与接入", "高级 · 实验室"].forEach((t) => {
    assert.match(html, new RegExp('<div class="set-group">' + t + '</div>'));
  });
  // 1-5 拆分：开发者工具（每日额度/界面编排）归到实验室组，不再和常用混在一起。
  const lab = html.indexOf("高级 · 实验室");
  assert.ok(lab > 0, "必须有独立的实验室分组");
  assert.match(html, /id="quotaFold"/);
  assert.match(html, /id="uiFold"/);
});
