// 回忆录查漏补缺 UI 改版守卫（2026-12-02）。
// Owner：①空白应是白色块+灰细框，不要刺眼红块；②问题区在 300px 抽屉里憋屈，改弹窗；
// ③矩阵列头别砍成两个字；④颜色要有带文字的图例。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_HTML as html } from "../src/mobile-page.js";

test("U-044：查漏入口搬进今天页「几件事」，设置里不再有", () => {
  const a = html.indexOf('id="tgapSec"');
  const list = html.indexOf('id="tgapList"');
  const entry = html.indexOf('id="recallEntry"');
  assert.ok(a > 0 && entry > a && entry < list, "recallEntry 必须在 tgapSec 内且在列表前");
  assert.doesNotMatch(html, /id="recallFold"/, "旧折叠块必须删掉");
  assert.match(html, /id="recallEntryN"/, "未读问题数徽标");
  assert.doesNotMatch(html, /var SET_ORDER = \[[^\]]*'recallEntry'/, "设置顺序里不再有 recallEntry");
  assert.match(html, /板块里常驻「回忆录查漏补缺」入口/);
});

test("独立弹窗存在，问题区排在矩阵前面", () => {
  assert.match(html, /id="recallModal"/);
  assert.match(html, /id="recallClose"/);
  const q = html.indexOf('class="recall-q-h"');
  const grid = html.indexOf('id="recallGrid"');
  const gaps = html.indexOf('id="recallGaps"');
  assert.ok(q > 0 && gaps > q && grid > gaps, "顺序应是：小标题 → 待答问题 → 覆盖矩阵");
  assert.match(html, /recall-modal \.modal-card\{max-width:560px/, "弹窗比 300px 抽屉宽");
});

test("空白格是白底+灰细框，四档走语义令牌，不再有刺眼红块", () => {
  assert.match(html, /\.recall-td\.blank\{background:var\(--bg\);border:0\.5px solid var\(--line\)\}/);
  assert.match(html, /\.recall-td\.thin\{background:var\(--st-wait-bg\);border:0\.5px solid var\(--st-wait-line\)\}/);
  assert.match(html, /\.recall-td\.ok\{background:var\(--st-ok-bg\);border:0\.5px solid var\(--st-ok-line\)\}/);
  assert.match(html, /\.recall-td\.rich\{background:var\(--st-ok-ink\)/);
  // 渲染侧不再写内联色，全部改成 class
  assert.match(html, /var td = el\('span', 'recall-td ' \+ level\)/);
  assert.doesNotMatch(html, /td\.style\.background = lv\.c/, "不许回潮到内联色");
});

test("图例带文字，列头显示完整维度名", () => {
  assert.match(html, /空白 · 一条都没有/);
  assert.match(html, /很少 · 只有孤证/);
  assert.match(html, /有记录 · 两处以上/);
  assert.match(html, /较全 · 三处以上/);
  assert.match(html, /el\('span', 'recall-th col', n\)/, "列头不再 slice(0,2)");
  assert.doesNotMatch(html, /n\.slice\(0, 2\)/, "不许再把列头砍成两个字");
});

test("统计行是人话，不写工程黑话", () => {
  assert.match(html, /个格子里，还有 ' \+ blanks \+ ' 个空白/);
  assert.doesNotMatch(html, /原文邻近命中/, "title 提示不许再出现工程术语");
  assert.match(html, /事件 ' \+ cell\.dim_events \+ ' 条 · 原文 ' \+ cell\.memoir_near \+ ' 份/);
});
