// 2026-11-06 回归：设置抽屉的四个分组必须和界面编排的分组定义同步。
// 旧版 applyPanels 只搬 fold、不搬 .set-group 标题，结果标题三连堆在前面、
// 条目全平铺在后面；costFold 还因为不在 PANEL_DEFS 里完全没被处理。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_HTML } from "../src/mobile-page.js";

function drawerHtml() {
  const a = MOBILE_HTML.indexOf('id="setDrawer"');
  const b = MOBILE_HTML.indexOf("</aside>", a);
  assert.ok(a > 0 && b > a, "模板里找不到设置抽屉");
  return MOBILE_HTML.slice(a, b);
}

function parsedGroups() {
  const out = [];
  let cur = null;
  const re = /<div class="set-group">([^<]+)<\/div>|<div class="fold" id="([^"]+)">/g;
  let m;
  const html = drawerHtml();
  while ((m = re.exec(html))) {
    if (m[1]) { cur = { title: m[1].trim(), ids: [] }; out.push(cur); }
    else if (m[2] && cur) cur.ids.push(m[2]);
  }
  return out;
}

function declaredGroups() {
  const m = MOBILE_HTML.match(/var PANEL_GROUPS = (\[[\s\S]*?\]);/);
  assert.ok(m, "模板里找不到 PANEL_GROUPS 定义");
  return new Function("return " + m[1])();
}

test("四个分组：编排定义与 HTML 模板逐项一致", () => {
  const declared = declaredGroups().map(([title, ids]) => ({ title, ids }));
  assert.equal(declared.length, 4);
  assert.deepEqual(declared, parsedGroups());
});

test("每个折叠面板恰好归属一个分组，额度/成本/升级记录已合并", () => {
  const declared = declaredGroups();
  const ids = declared.flatMap((g) => g[1]);
  assert.equal(new Set(ids).size, ids.length, "有 fold 被重复分组");
  const htmlIds = parsedGroups().flatMap((g) => g.ids);
  assert.deepEqual(ids.slice().sort(), htmlIds.slice().sort(), "有 fold 没被编进任何分组");
  assert.ok(htmlIds.includes("quotaFold"));
  assert.ok(!htmlIds.includes("costFold"), "今日成本已并入模型额度");
  assert.ok(!htmlIds.includes("freeQuotaFold"), "免费额度已并入模型额度");
  assert.ok(!htmlIds.includes("logFold"), "升级记录已移入使用说明");
  const html = drawerHtml();
  assert.match(html, /id="costBox"/);
  assert.match(html, /id="quotaList"/);
  assert.doesNotMatch(html, /id="freeQuotaBox"/);
});

test("applyPanels 连分组标题一起重排，不是只 appendChild fold", () => {
  assert.match(MOBILE_HTML, /GROUP_NODES\[gi\]/);
  assert.match(MOBILE_HTML, /body\.appendChild\(title\)/);
  assert.match(MOBILE_HTML, /body\.querySelectorAll\('\.fold'\)/);
});
