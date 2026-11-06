// 2026-11-06 待确认板块重设计：分组逻辑 + 页面文案回归。
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupConfirmCards, cardGroupLabel } from "../src/card-groups.js";
import { MOBILE_HTML } from "../src/mobile-page.js";

const make = (id, kind, path, at) => ({ id, kind, doc_path: path, created_at: at });

test("同批同来源收成一组，纠错卡单独一组", () => {
  const cards = [
    make(89, 'fact_slice', 'C:/x/回忆录/王磊口述回忆录原话.md', '2026-11-05 03:57:51'),
    make(88, 'fact_slice', 'C:/x/回忆录/王磊口述回忆录原话.md', '2026-11-05 03:57:50'),
    make(94, 'user_report', null, '2026-11-05 04:48:54')
  ];
  const g = groupConfirmCards(cards);
  assert.equal(g.length, 2);
  assert.equal(g[0].label, '我的原话');
  assert.equal(g[0].cards.length, 2);
  assert.equal(g[0].src, '王磊口述回忆录原话');
  assert.equal(g[1].label, '我标记了不对');
  assert.equal(g[1].cards.length, 1);
});

test("不同来源或不同天不混在一组", () => {
  const g = groupConfirmCards([
    make(1, 'fact_slice', 'C:/x/a.md', '2026-11-05 03:00:00'),
    make(2, 'fact_slice', 'C:/x/b.md', '2026-11-05 03:00:00'),
    make(3, 'fact_slice', 'C:/x/a.md', '2026-11-06 03:00:00')
  ]);
  assert.equal(g.length, 3);
});

test("分组标签是人话，不是技术分类", () => {
  assert.equal(cardGroupLabel('fact_slice'), '我的原话');
  assert.equal(cardGroupLabel('user_report'), '我标记了不对');
  assert.equal(cardGroupLabel('other'), '待确认');
});

test("页面上不再出现工程黑话，换成你的动作", () => {
  assert.ok(!MOBILE_HTML.includes('确认后只写入结构化索引'));
  assert.ok(!MOBILE_HTML.includes('不写一页小抄'));
  assert.match(MOBILE_HTML, /记下正确答案/);
  assert.match(MOBILE_HTML, /记下这句/);
  assert.match(MOBILE_HTML, /你的原话一个字都不改/);
  assert.match(MOBILE_HTML, /展开其余/);
});

test("分组函数源码注入了内联脚本", () => {
  assert.match(MOBILE_HTML, /var groupConfirmCards = function/);
  assert.equal((MOBILE_HTML.match(/\$\{/g) || []).length, 0, "还有没被替换的模板插值");
});

test("内联脚本语法完整（注入函数没把页面打白）", () => {
  const blocks = MOBILE_HTML.match(/<script>[\s\S]*?<\/script>/g) || [];
  assert.ok(blocks.length >= 1, "找不到主内联脚本");
  for (const b of blocks) {
    const code = b.replace(/^<script>/, '').replace(/<\/script>$/, '');
    assert.doesNotThrow(() => new Function(code), "内联脚本有语法错误");
  }
});
