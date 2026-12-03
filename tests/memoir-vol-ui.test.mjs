// 2026-11-25 回忆录分册：前端契约回归。
// 三条红线：
//   1) 查看弹窗必须有分册切换条，且按 ?vol=N 取指定册（否则第二册起看不到）；
//   2) 回忆发送失败必须撤回"已发送"气泡并把原话放回输入框（不能假成功，否则重复存）；
//   3) 不再写 lifeos_memoir_stats 这种只写不读的死数据。
import { test } from "node:test";
import assert from "node:assert/strict";
import { MOBILE_HTML } from "../src/mobile-page.js";

const html = MOBILE_HTML;

test("查看弹窗有分册切换条", () => {
  assert.match(html, /id="memoVols"/, "缺分册切换容器");
  assert.match(html, /class="memo-vols"/, "缺分册切换样式类");
  assert.match(html, /\.memo-vol\.on\{/, "缺选中态样式");
});

test("切册按 vol 参数取，不再只读第一册", () => {
  assert.match(html, /memoir\/original' \+ \(vol \? '\?vol=' \+ encodeURIComponent\(vol\) : ''\)/,
    "读取必须带 vol 参数");
  assert.match(html, /function loadMemoVol\(vol\)/, "缺按册加载函数");
  assert.match(html, /memoVolList\.forEach/, "缺册列表渲染");
});

test("回忆发送失败会撤回气泡并把原话放回输入框", () => {
  // 先显示但不写历史（noSave），失败再移除节点
  assert.match(html, /var pendingRow = addUser\(text, true\)/, "应先显示为待落库状态");
  assert.match(html, /pendingRow\.parentNode\.removeChild\(pendingRow\)/, "失败必须撤回气泡");
  assert.match(html, /input\.value = text; syncSend\(\);/, "失败必须把原话放回输入框");
  // 只有成功才进本地对话历史
  assert.match(html, /remember\(\{ r: 'u', t: text \}\)/, "只有落库成功才写历史");
});

test("错误按码分流，不把 memoir_full 当成网络问题", () => {
  assert.match(html, /code === 'segment_too_long'/);
  assert.match(html, /code === 'memoir_full'/);
  assert.match(html, /code === 'cas_conflict'/);
});

test("死数据 lifeos_memoir_stats 已清除", () => {
  assert.doesNotMatch(html, /lifeos_memoir_stats/, "只写不读的本地统计应删除");
});

test("回执带上册号，用户知道存进了第几册", () => {
  assert.match(html, /第 ' \+ d\.volume \+ ' 册 第 ' \+ d\.seg_n \+ ' 段/);
});
