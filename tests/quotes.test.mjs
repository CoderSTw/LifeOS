// 单元测试：摘抄分句（不依赖数据库）
import assert from "node:assert/strict";
import { splitQuoteText } from "../src/quotes.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok - " + name); };

console.log("quotes（摘抄分句）");

t("按句末标点和换行分句，去掉编号/列表符/标题", () => {
  const r = splitQuoteText("# 摘抄\n1. 少抽一根，也是赢。今天少喝一杯！\n- 第三句，要有四个字。");
  assert.deepEqual(r.quotes, ["少抽一根，也是赢。", "今天少喝一杯！", "第三句，要有四个字。"]);
});

t("太短的跳过，重复的只留一次", () => {
  const r = splitQuoteText("好。\n重复一句。\n重复一句。");
  assert.equal(r.tooShort, 1);
  assert.equal(r.duplicate, 1);
  assert.deepEqual(r.quotes, ["重复一句。"]);
});

t("超过 200 字的句子不硬拆，报太长", () => {
  const r = splitQuoteText("这".repeat(201) + "。");
  assert.equal(r.tooLong, 1);
  assert.equal(r.quotes.length, 0);
});

t("去掉外层引号和引用符号", () => {
  const r = splitQuoteText("> “少抽一根，也是赢。”");
  assert.deepEqual(r.quotes, ["少抽一根，也是赢。"]);
});

console.log("quotes: " + n + " 项通过");
