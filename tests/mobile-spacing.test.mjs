// 手机端留白与滚动契约（2026-12-01 Owner 第三轮整改）。
// Owner 原话：「白色的输入框上下为什么要留那么大的空间？不留空间不就好了？还有，为什么可以滑动？
//   按理说只有输入框就不要滑动了。你看类似的问题全局还有哪里有，一并更改，尤其是刚才删除了注释的地方，
//   是否空间上大面积空白了，不够紧凑，去整改」
//
// 这一组测试锁死四件事，防止以后又被改回去：
//  1. .modal-body 默认 white-space 必须是 normal —— pre-wrap 会把 HTML 源码里标签之间的换行缩进
//     渲染成真实空行，弹窗里凭空多出一截空白（导入摘抄最明显）；
//  2. 逐字保留换行的区域（任务详情 <pre>、纯文本原文）各自单带 pre-wrap，不受第 1 条影响；
//  3. hidden 属性必须真的隐藏 —— 类选择器的 display 会盖掉浏览器默认的 [hidden]{display:none}，
//     元素照旧占位就是一条看不见的缝；
//  4. 空的状态行、空的折叠体不占位。
import { test } from "node:test";
import assert from "node:assert/strict";

import { MOBILE_HTML as html } from "../src/mobile-page.js";

test("弹窗正文默认不保留源码换行：.modal-body 是 normal", () => {
  assert.match(html, /\.modal-body\{[^}]*white-space:normal/, "默认必须 normal，否则源码缩进变空行");
  // 反证：不能有任何一条把 .modal-body 整体又设回 pre-wrap 的规则
  assert.ok(
    !/\.modal-body\{[^}]*white-space:pre-wrap/.test(html),
    ".modal-body 不允许整体 pre-wrap——要 pre-wrap 的区域自己单带"
  );
});

test("逐字保留换行的区域各自单带 pre-wrap，不受全局 normal 影响", () => {
  assert.match(html, /pre\.modal-body,#resBody\{white-space:pre-wrap\}/, "任务详情是 <pre>，必须逐字保留");
  assert.match(html, /\.docbody\{white-space:pre-wrap/, "纯文本原文模式");
  assert.match(html, /#docRender\{white-space:normal\}/, "渲染后的原文是块级结构，不能 pre-wrap");
  assert.match(html, /\.memo-doc\{white-space:pre-wrap/, "口述回忆录原版");
});

test("hidden 属性真的隐藏：类里的 display 不许盖掉它", () => {
  assert.match(html, /\[hidden\]\{display:none!important\}/, "兜底规则必须在");
  // 候选列表自带 display:flex，正是它让 hidden 失效、输入框下多出 10px 缝
  assert.match(html, /\.qs-list\{margin-top:10px;display:flex/);
});

test("空的状态行与空折叠体不占位", () => {
  assert.match(html, /\.tempty:empty\{display:none\}/, "空状态行不该留 margin-top 的缝");
  assert.match(html, /\.subtle:empty,\.quiet:empty\{display:none\}/, "空灰字行/占位行也不许占位");
  // 「一页小抄」是点开即弹窗的入口，不该再留一个永远空着的折叠体
  assert.match(html, /<div class="fold" id="factFold">\s*<button class="fold-h"[^>]*><span>一页小抄<\/span>/);
  assert.ok(
    !/id="factFold"[\s\S]{0,400}<div class="fold-inner"><\/div>/.test(html),
    "factFold 里不许再有空的 fold-inner"
  );
});

test("导入摘抄：输入框高度贴合内容，不再撑出一屏", () => {
  assert.match(html, /<textarea id="quoteImportText" rows="5"/, "rows 从 10 收到 5");
  assert.ok(!/id="quoteImportText"[^>]*rows="(?:[6-9]|1\d)"/.test(html), "不能再是大 rows");
  assert.match(html, /id="quoteImportStatus" class="tempty"/, "状态行用空态样式，空的时候不占位");
});

test("确认归档是真按钮：不再用没有样式定义的 primary 类名", () => {
  assert.match(html, /id="intakeConfirmBtn" class="btn"/);
  assert.match(html, /\.btn\{[^}]*background:var\(--btn-solid-bg\)/, "主动作用实心 token");
  assert.match(html, /\.btn\.ghost\{background:var\(--btn-ghost-bg\)/, "次要动作用灰底 token");
});
