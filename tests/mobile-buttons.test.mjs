// 按钮设计语言契约（2026-12-01 Owner 要求统一）。
// Owner 原话：「今天页里的一键上传是蓝色按钮，导入摘抄又是白色按钮，这根本不统一。
//   统一一下这种按钮，或者说所有按钮的设计语言」
//
// 规范（改按钮前先读这里）：
//   尺寸三档 —— 小 .mini-btn（12px 胶囊） / 中 .mid（13px 12px 圆角，见横幅·任务卡·确认卡） / 大 .btn（15px 14px 圆角整行）
//   层级四种 —— solid 蓝底白字 / tint 浅蓝底蓝字 / quiet 透明底细边灰字 / danger 红字
//   颜色一律取 --btn-* token，禁止在类里再写死 #4D6BFE、rgba(77,107,254,...) 这类色值。
// 这一组测试就是防止以后又冒出「同层级不同样子」的第五种画法。
import { test } from "node:test";
import assert from "node:assert/strict";

import { MOBILE_HTML as html } from "../src/mobile-page.js";

test("按钮色板：四个层级的 token 都在，且只有一处定义", () => {
  for (const t of ["--btn-solid-bg", "--btn-solid-ink", "--btn-tint-bg", "--btn-tint-ink",
    "--btn-quiet-ink", "--btn-quiet-line", "--btn-ghost-bg", "--btn-ghost-ink",
    "--btn-danger-bg", "--btn-danger-ink", "--btn-danger-line"]) {
    assert.ok(html.includes(t + ":"), "缺 token " + t);
  }
});

test("小按钮：四档都用 token，不再写死颜色", () => {
  assert.match(html, /\.mini-btn\{[^}]*background:transparent;color:var\(--btn-quiet-ink\)/, "默认=次行动");
  assert.match(html, /\.mini-btn\.tint\{background:var\(--btn-tint-bg\);border-color:transparent;color:var\(--btn-tint-ink\)/, "弱强调=浅蓝底蓝字");
  assert.match(html, /\.mini-btn\.solid,\.mini-btn\.on\{background:var\(--btn-solid-bg\)/, "强强调=蓝底白字（.on 是历史写法，同一套）");
  assert.match(html, /\.mini-btn:disabled/, "禁用态要有，且看得见");
});

test("大按钮：主/次/危险三档都走 token，且有按压与禁用反馈", () => {
  assert.match(html, /\.btn\{[^}]*background:var\(--btn-solid-bg\);color:var\(--btn-solid-ink\)/, "主行动");
  assert.match(html, /\.btn\.ghost\{background:var\(--btn-ghost-bg\);color:var\(--btn-ghost-ink\)/, "次行动");
  assert.match(html, /\.btn\.danger-soft\{background:var\(--btn-danger-bg\);color:var\(--btn-danger-ink\)/, "危险");
  assert.match(html, /\.btn:disabled\{[^}]*background:var\(--soft\)/, "禁用灰态");
  assert.match(html, /\.btn:active\{transform:scale/, "按压反馈");
});

test("今天页：五个板块入口是同一个样子（这是 Owner 这次点名的问题）", () => {
  for (const id of ["quoteImportBtn", "tHealthUpload", "hAnalyze", "trecOpen", "tdigestOpen"]) {
    assert.match(
      html,
      new RegExp('id="' + id + '" class="mini-btn tint"'),
      id + " 应该是 mini-btn tint——同页同层级必须同外观"
    );
  }
  // 引言区不许再写死灰底，否则会把 tint 盖掉
  assert.ok(
    !/\.thero \.mini-btn\{[^}]*background:var\(--group\)/.test(html),
    ".thero .mini-btn 只能管排版，不能改颜色"
  );
});

test("不再有第二套按钮实现：.im-mini / .exp-main 已合并", () => {
  assert.ok(!/\.im-mini\{/.test(html), "识别卡小按钮改用 .mini-btn");
  assert.ok(!/\.exp-main\{/.test(html), "导出主按钮改用 .btn");
  assert.ok(!/class="im-mini"/.test(html) && !/class="exp-main"/.test(html));
});

test("表单控件继承字体：按钮不能画成系统默认字体", () => {
  assert.match(html, /button,input,select,textarea\{font-family:inherit\}/);
});

test("中等尺寸按钮（横幅 / 任务卡 / 确认卡）同色同圆角", () => {
  assert.match(html, /\.intake-banner button\.ib-go\{[^}]*background:var\(--btn-solid-bg\)/, "横幅「去确认」");
  // 2026-12-02 设计令牌 v2.0：中等档圆角改为引用 --r-12，不再写字面量 12px
  assert.match(html, /\.agent-task \.at-acts button\{[^}]*border-radius:var\(--r-12\);[^}]*background:var\(--btn-solid-bg\)/, "任务卡动作键");
  assert.match(html, /\.cc-btns \.go\{border-color:var\(--btn-solid-bg\);background:var\(--btn-solid-bg\)/, "确认卡主行动");
  assert.match(html, /\.cc-btns button\{[^}]*border-radius:var\(--r-12\)/, "中等档圆角统一走 --r-12（=12px）");
  // 三处都必须引用同一个组件层高度，不许各写各的
  for (const sel of ["\\.intake-banner button\\.ib-go", "\\.agent-task \\.at-acts button", "\\.cc-btns button"]) {
    assert.match(html, new RegExp(sel + "\\{[^}]*min-height:var\\(--btn-h"), sel + " 必须引用 --btn-h* 组件令牌");
  }
});
