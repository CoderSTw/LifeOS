// 设计令牌契约（2026-12-02 Owner 要求「全局统一一个设计语言」后立的守卫）。
//
// Owner 原话：「颜色，统一颜色的深浅对比色，字体大小颜色等等，统一一个设计语言和规范，
//   做到全局统一……包括圆角，设置界面和今天页的按钮等等等等，我很多想不到，但我想统一一个设计语言」
//
// 这不是「某几个值对不对」的测试，而是「不许回潮」的测试。它守四件事：
//   1. 只能有一套 :root（颜色/字号/圆角/间距全部在里面），不许再出现第二套互相覆盖；
//   2. 页面层不许写裸 px 字号、裸 px 圆角——必须引用 --fs-* / --r-* 令牌；
//   3. 输入类控件一律 16px（iOS 会放大 <16px 的输入框），这条高于档位规矩；
//   4. 状态四色（淡红/淡黄/淡蓝/淡绿）必须是令牌，横幅、按钮、徽章都引用同一套。
//
// 允许的例外只有两处，且都在文件里写明了原因：
//   · #diagBox 调试浮层（深色独立皮肤，只开发者可见）
//   · 输入框 16px（iOS 硬性要求）
import { test } from "node:test";
import assert from "node:assert/strict";

import { MOBILE_HTML as html } from "../src/mobile-page.js";

// 去掉三样东西后再检查「页面层」：:root 定义块、diagBox 片段、SVG 里的 fill
const cssOnly = html
  .replace(/<script>[\s\S]*?<\/script>/g, "")
  .replace(/:root\{[^}]*\}/g, "")
  .replace(/\+'#diagBox[\s\S]*?'\)/g, "");

test("只有一套 :root 定义颜色与尺寸，不许再有互相覆盖的第二套", () => {
  // 允许的 :root 只有两个：主令牌块 + --set-w 布局宽度（后者不参与设计语言）
  const all = [...html.matchAll(/:root\{/g)].map((m) => m.index);
  // 主块特征：紧跟着 --c-blue-500
  const mainIdx = html.indexOf(":root{");
  assert.ok(html.slice(mainIdx, mainIdx + 200).includes("--c-blue-500:"), "第一处 :root 必须是主令牌块");
  const others = all.filter((i) => i !== mainIdx);
  for (const i of others) {
    const seg = html.slice(i, i + 900);
    assert.ok(/--set-w|--st-err-bg/.test(seg), "多余的 :root 在偏移 " + i + "：" + seg.slice(0, 70));
  }
  // 主块必须一次性给齐四层
  for (const g of ["--fs-11:", "--fs-28:", "--r-6:", "--r-pill:", "--sp-4:", "--sh-1:",
    "--st-err-bg:", "--st-wait-bg:", "--st-ask-bg:", "--st-ok-bg:", "--btn-h:", "--card-r:"]) {
    assert.ok(html.includes(g), "令牌缺 " + g);
  }
  // 旧的三套 :root 里的值不许再作为独立 :root 出现
  assert.doesNotMatch(html, /:root\{--btn-face:/, "按钮面色 :root 必须已并入主块");
  assert.doesNotMatch(html, /:root\{--safe-t:/, "安全区 :root 必须已并入主块");
  assert.doesNotMatch(html, /:root\{\s*\n\s*--glass:/, "玻璃 :root 必须已并入主块");
  assert.ok(all.length <= 3, "最多三处 :root（主令牌 + 布局宽度 + 暗色映射），实际 " + all.length);
});

test("字号：页面层不许写裸 px，只能用 7+2 档令牌", () => {
  const bad = [...cssOnly.matchAll(/font-size:(\d+(?:\.\d+)?px)/g)]
    .map((m) => m[1])
    .filter((v) => v !== "16px" && v !== "10px"); // 16px=输入框豁免；10px 只出现在 SVG 标尺
  assert.deepEqual(bad, [], "这些裸字号必须换成 --fs-* 令牌: " + bad.join(", "));
  // 档位本身不许膨胀
  const sizes = [...html.matchAll(/--fs-(\d+):/g)].map((m) => Number(m[1]));
  assert.deepEqual(sizes, [11, 12, 13, 14, 15, 18, 22, 28], "字号档位固定 8 档，新增档位要先讨论");
});

test("圆角：页面层只用 --r-* / --card-r / --field-r，档位固定 6 档", () => {
  const bad = [...cssOnly.matchAll(/border-radius:(\d+(?:\.\d+)?px)/g)].map((m) => m[1])
    .filter((v) => v !== "50%");
  assert.deepEqual(bad, [], "这些裸圆角必须换成 --r-* 令牌: " + bad.join(", "));
  const radii = [...html.matchAll(/--r-(6|8|10|12|14|pill):/g)].map((m) => m[1]).sort();
  assert.deepEqual([...new Set(radii)], ["10", "12", "14", "6", "8", "pill"], "圆角档位固定 6 档");
  // 组件层别名必须存在且指向档位
  assert.match(html, /--card-r:var\(--r-14\)/, "卡片圆角走组件层别名");
  assert.match(html, /--field-r:var\(--r-12\)/, "输入框圆角走组件层别名");
});

test("输入类控件一律 16px：低于 16 iOS 会把整页放大", () => {
  // 所有 input/textarea 规则的 font-size 都必须是 16px
  const rules = [...html.matchAll(/([^\n{}]*(?:input|textarea)[^\n{}]*)\{([^}]*)\}/g)];
  const bad = [];
  for (const r of rules) {
    const sel = r[1].trim();
    const fs = /font-size:([^;}]+)/.exec(r[2]);
    if (!fs) continue;
    if (fs[1] !== "16px") bad.push(sel + " → " + fs[1]);
  }
  assert.deepEqual(bad, [], "这些输入控件字号必须 16px: " + bad.join(" | "));
  assert.match(html, /\.im-edit\{[^}]*font-size:16px/, "识别修正框也必须 16px");
});

test("状态四色必须是语义令牌，横幅/按钮/徽章共用同一套", () => {
  for (const g of ["--st-err-bg", "--st-err-ink", "--st-err-line",
    "--st-wait-bg", "--st-wait-ink", "--st-wait-line",
    "--st-ask-bg", "--st-ask-ink", "--st-ask-line",
    "--st-ok-bg", "--st-ok-ink", "--st-ok-line"]) {
    assert.ok(html.includes(g + ":"), "状态令牌缺 " + g);
  }
  // 按钮四层级要引用状态色，不能自己再写一遍淡红淡蓝
  assert.match(html, /--btn-tint-bg:var\(--st-ask-bg\)/, "浅蓝按钮 = 需回答蓝，同一色");
  assert.match(html, /--btn-danger-bg:var\(--st-err-bg\)/, "淡红按钮 = 失败红，同一色");
  assert.match(html, /--btn-danger-ink:var\(--st-err-ink\)/);
  // 三档横幅
  assert.match(html, /\.intake-banner\.lv-err\{background:var\(--btn-danger-bg\)/);
  assert.match(html, /\.intake-banner\.lv-wait\{background:var\(--st-wait-bg\);border-color:var\(--st-wait-line\)\}/);
  assert.match(html, /\.intake-banner\.lv-ask\{background:var\(--btn-tint-bg\)/);
});

test("按钮尺寸走组件层令牌，三档高度由一处定义", () => {
  for (const g of ["--btn-h:44px", "--btn-h-mid:36px", "--btn-h-mini:26px", "--hit:44px"]) {
    assert.ok(html.includes(g), "组件层尺寸缺 " + g);
  }
  assert.match(html, /\.btn\{[^}]*min-height:var\(--btn-h\)/, "大按钮引用 --btn-h");
  assert.match(html, /\.mini-btn\{[^}]*min-height:var\(--btn-h-mini\)/, "小按钮引用 --btn-h-mini");
  assert.match(html, /\.cc-btns button\{[^}]*min-height:var\(--btn-h-mid\)/, "中按钮引用 --btn-h-mid");
});

test("暗色与高对比度只覆盖第 1、2 层，不碰组件与页面", () => {
  const dark = /@media \(prefers-color-scheme:dark\)\{([\s\S]*?)\n\}/.exec(html);
  assert.ok(dark, "暗色档必须在");
  const blk = dark[1];
  // 暗色里必须重映射状态色，否则淡底在深底上看不见
  for (const g of ["--st-err-bg", "--st-wait-bg", "--st-ask-bg", "--st-ok-bg", "--btn-solid-bg"]) {
    assert.ok(blk.includes(g), "暗色档漏了 " + g);
  }
  assert.match(html, /@media \(prefers-contrast:more\)/, "高对比度档必须在");
});

test("没有引用未定义的令牌（悬空 var 会静默失效，是全站最容易漏的 bug）", () => {
  const css = html.slice(0, html.indexOf("</style>"));
  const defined = new Set([...css.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((m) => m[1]));
  // 这几个由 JS 运行时写在元素行内样式上，不在 CSS 里定义，属正常
  const runtime = new Set(["--app-h", "--rr", "--rx", "--ry", "--set-w", "--wide-left", "--pct"]);
  const used = new Set([...css.matchAll(/var\((--[a-zA-Z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((t) => !defined.has(t) && !runtime.has(t)).sort();
  assert.deepEqual(missing, [], "这些令牌被引用但没定义: " + missing.join(", "));
});
