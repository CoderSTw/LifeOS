// 2026-11-19 · 结构化索引（fact_index）直答回归测试
// 起因：Owner 2026-11-12 问「我今天是戒烟第几天？」被答「第 3 天」，他标记不对并亲手更正。
// 数据没丢（在 fact_index），丢在切词：旧实现贪心 {2,4} 把「戒烟」切成「戒烟第几」，实测 0 命中。
// 全部用生产 fact_index 的真实行做夹具，纯函数、不连库、不调模型。
import assert from "node:assert/strict";
import { zhBigrams, durationPhrase, answerFromFactIndex } from "../src/lifeos-kit.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const TODAY = "2026-11-19";
// 生产 fact_index 全 5 行（值按原文，已去掉与本题无关的列）
const FI = [
  { id: 9, subject: "我", value: "截止到今天还没有喝", occurred_at: "2026-11-16" },
  { id: 8, subject: "我", value: "从 11 月 7 日后就没再喝过酒", occurred_at: "2026-11-16" },
  { id: 7, subject: "我", value: "我从 11 月 7 日后就没再抽过烟", occurred_at: null },
  { id: 5, subject: "我", value: "今天把三员培育的市总报销材料提交到财务了", occurred_at: null },
  { id: 4, subject: "11 月 7 日王齐铭演唱会，喝多了，难受的要死",
    value: "11 月 7 日王齐铭演唱会，喝多了，难受的要死。再也不喝那么多酒了，那天抽了最后一支烟，到今天也没抽，准备戒烟了。",
    occurred_at: null }
];

try {
  await t("滑窗切片：「我今天是戒烟第几天」必须切出「戒烟」这个片段", () => {
    const g = zhBigrams("我今天是戒烟第几天？");
    assert.ok(g.has("戒烟"), "旧实现的贪心切法只有「戒烟第几」，匹配不上任何正文");
    assert.ok(g.has("今天"));
    assert.ok(!g.has("戒烟第几"), "2 字滑窗不该再产出 4 字贪心块");
  });

  await t("直答命中：戒烟第几天 → 命中含「戒烟」的那条，而不是随便一条", () => {
    const r = answerFromFactIndex(FI, "我今天是戒烟第几天？", TODAY);
    assert.ok(r, "不能还是 null——那就是 11-12 那次答错的根因");
    assert.equal(r.model_used, "none", "0 token 直答，不许调模型");
    assert.equal(r.retrieval, "fact_index_duration");
    assert.equal(r.anchor_date, "2026-11-07", "锚点必须从他原话里的「11 月 7 日」确定性取出");
  });

  await t("天数算法：11-07 起算到 11-19 是第 13 天、满 12 天", () => {
    const p = durationPhrase("2026-11-07", TODAY);
    assert.ok(p.startsWith("第 13 天"), p);
    assert.ok(p.includes("满 12 天"), p);
    assert.ok(!p.includes("个月"), "不满 2 个月不该硬凑月份：" + p);
  });

  await t("复现他 11-12 那天问的：答案不能再是「第 3 天」", () => {
    const r = answerFromFactIndex(FI, "我今天是戒烟第几天？", "2026-11-12");
    assert.ok(r.answer.startsWith("第 6 天"), "11-07 当天算第 1 天 → 11-12 是第 6 天，实得：" + r.answer.slice(0, 24));
    assert.ok(!/第 3 天/.test(r.answer));
  });

  await t("问句换个说法也要命中：我戒烟多少天了", () => {
    const r = answerFromFactIndex(FI, "我戒烟多少天了", TODAY);
    assert.ok(r && r.retrieval === "fact_index_duration", JSON.stringify(r));
    assert.equal(r.anchor_date, "2026-11-07");
  });

  await t("戒酒同理：原话只写「没再喝过酒」也要命中并算出第几天", () => {
    const r = answerFromFactIndex(FI, "我戒酒第几天了", TODAY);
    assert.ok(r && r.retrieval === "fact_index_duration", JSON.stringify(r));
    assert.equal(r.anchor_date, "2026-11-07");
    assert.ok(r.answer.startsWith("第 13 天"), r.answer.slice(0, 30));
  });

  await t("原话没写日期才用 occurred_at 兜底", () => {
    const rows = [{ id: 1, subject: "我", value: "那天开始禁外卖", occurred_at: "2026-11-01" }];
    const r = answerFromFactIndex(rows, "我禁外卖第几天了", TODAY);
    assert.equal(r.anchor_date, "2026-11-01");
    assert.ok(r.answer.startsWith("第 19 天"), r.answer);
  });

  await t("锚点优先级：原话里的日期 > occurred_at（说这话的当天不是起点）", () => {
    // 生产真实数据：id8 occurred_at=2026-11-16，正文写「从 11 月 7 日后」
    const rows = [{ id: 8, subject: "我", value: "从 11 月 7 日后就没再喝过酒", occurred_at: "2026-11-16" }];
    const r = answerFromFactIndex(rows, "我戒酒第几天了", TODAY);
    assert.equal(r.anchor_date, "2026-11-07", "用了 11-16 就会答成第 4 天，又是一次自信答错");
    assert.ok(r.answer.startsWith("第 13 天"), r.answer.slice(0, 30));
  });

  await t("原话里没有日期就绝不硬算，退回原句", () => {
    const rows = [{ id: 1, subject: "我", value: "我再也不熬夜了", occurred_at: null }];
    const r = answerFromFactIndex(rows, "我承诺不熬夜第几天了", TODAY);
    assert.ok(r, "命中条目还是要回原句");
    assert.equal(r.retrieval, "fact_index");
    assert.equal(r.anchor_date, undefined, "没有锚点就不能编一个出来");
  });

  await t("光靠停用词重合不算命中：问天气不许答成「截止到今天还没有喝」", () => {
    for (const q of ["今天天气怎么样", "明天有什么安排", "最近有什么好吃的"]) {
      const r = answerFromFactIndex(FI, q, TODAY);
      assert.equal(r, null, q + " 实得：" + (r && r.answer));
    }
  });

  await t("档案里没有的关键词不硬答：竹笛／赵鑫 交给下游检索", () => {
    assert.equal(answerFromFactIndex(FI, "聊聊我学竹笛那段时间", TODAY), null);
    assert.equal(answerFromFactIndex(FI, "我和赵鑫在一起几年了", TODAY), null);
  });

  await t("跨年锚点：2026-11-19 问「去年11月20日开始的事第几天」要算到 2025", () => {
    // dateFromText 的既有规则：月日晚于今天就归到去年，不新造一套推断
    const rows = [{ id: 1, subject: "我", value: "去年 11 月 20 日开始上写作课，一天没落", occurred_at: null }];
    const r = answerFromFactIndex(rows, "我上写作课第几天了", TODAY);
    assert.ok(r && r.anchor_date, "命中不了说明片段太碎");
    assert.equal(r.anchor_date, "2025-11-20", r.anchor_date);
  });

  await t("年数类问句要同时给天和年", () => {
    const p = durationPhrase("2018-06-01", TODAY);
    assert.ok(/第 \d+ 天/.test(p), p);
    assert.ok(p.includes("约 8 年"), p);
  });

  console.log("fact-index-answer: " + n + " 项通过");
} finally {}
