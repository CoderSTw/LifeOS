// 单元测试：摘抄分句 + AI 提取（不依赖数据库、不碰真模型）
import assert from "node:assert/strict";
import { splitQuoteText, chunkQuoteText, parseQuoteJson, extractQuotes, importQuotes, normalizeQuotes } from "../src/quotes.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok - " + name); };
const ta = async (name, fn) => { await fn(); n++; console.log("  ok - " + name); };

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

t("AI 候选清洗：4~300 字、去重、剔空", () => {
  const r = normalizeQuotes(["沉肩坠肘，嘴角微翘。", "沉肩坠肘，嘴角微翘。", "好。", "", 999, "略".repeat(250) + "。"], { maxLen: 300 });
  assert.equal(r.quotes.length, 2);
  assert.equal(r.duplicate, 1);
  assert.equal(r.dropped, 2);      // 空串 + 非字符串
  assert.equal(r.tooShort, 1);     // 「好。」
});

t("超长文本按段落切块，不整段硬塞", () => {
  const big = ("段落内容。".repeat(30) + "\n\n").repeat(20); // ~1800 字 × 20 段
  const c = chunkQuoteText(big);
  assert.ok(c.chunks.length >= 2, "应切成多块");
  assert.ok(c.chunks.every((x) => x.length <= 3000 * 1.4));
});

t("模型回复解析：裸数组、围栏、废话包裹都能抠出数组", () => {
  assert.deepEqual(parseQuoteJson('["a。","b。"]'), ["a。", "b。"]);
  assert.deepEqual(parseQuoteJson('```json\n["a。"]\n```'), ["a。"]);
  assert.deepEqual(parseQuoteJson('好的：["沉肩坠肘，嘴角微翘。"] 以上'), ["沉肩坠肘，嘴角微翘。"]);
  assert.equal(parseQuoteJson("没有数组"), null);
});

await ta("AI 提取主路径：Owner 那段「沉肩坠肘」原样进候选", async () => {
  const input = [
    "你对于维持心理健康有什么极简建议?",
    "沉肩坠肘，嘴角微翘。",
    "就这八个字。",
    "-开始可能是装出来的，慢慢体会，装着装着就成真的了。",
    "身体会给脑子发出信号，毕竟脑子也是身体的一部分，在一定程度上脑子时刻都在被身体影响着。",
    "沉肩坠肘是用身体发射放下压力的信号，",
    "嘴角微翘是用身体发射保持乐观的信号。"
  ].join("\n");
  let seenPrompt = "";
  const r = await extractQuotes({}, input, {
    call: async (env, a) => {
      seenPrompt = a.messages[1].content;
      return { text: '["沉肩坠肘，嘴角微翘。","开始可能是装出来的，慢慢体会，装着装着就成真的了。","沉肩坠肘是用身体发射放下压力的信号，嘴角微翘是用身体发射保持乐观的信号。"]' };
    }
  });
  assert.equal(r.mode, "ai");
  assert.equal(r.quotes.length, 3);
  // 断句合并：逗号结尾的两行由模型接成一句，规则层做不到
  assert.match(r.quotes[2], /信号，嘴角微翘/);
  // 原文确实传给了模型
  assert.match(seenPrompt, /沉肩坠肘/);
});

await ta("AI 全挂：自动退标点切分，mode=rule 且有提示", async () => {
  const r = await extractQuotes({}, "第一句。第二句。", { call: async () => { throw new Error("no route"); } });
  assert.equal(r.mode, "rule");
  assert.equal(r.ai_failed, true);
  assert.deepEqual(r.quotes, ["第一句。", "第二句。"]);
  assert.ok(r.note);
});

await ta("AI 返回空数组：不算失败，如实回 0 句", async () => {
  const r = await extractQuotes({}, "今天天气不错", { call: async () => ({ text: "[]" }) });
  assert.equal(r.mode, "ai");
  assert.equal(r.quotes.length, 0);
});

// fake D1：只有 lifeos_quote，验证入库参数
await ta("勾选后的数组走 importQuotes：逐句 INSERT OR IGNORE", async () => {
  const calls = [];
  const env = {
    DB: {
      prepare(sql) {
        let vals = [];
        const st = { bind(...xs) { vals = xs; return st; }, async run() { calls.push({ sql, vals }); return { meta: { changes: 1 } }; } };
        return st;
      },
      async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; }
    }
  };
  const r = await importQuotes(env, null, { quotes: ["沉肩坠肘，嘴角微翘。", "身体会给脑子发出信号。"] });
  assert.equal(r.ok, true);
  assert.equal(r.added, 2);
  assert.match(calls[0].sql, /INSERT OR IGNORE INTO lifeos_quote/);
  assert.equal(calls[0].vals[0], "沉肩坠肘，嘴角微翘。");
  assert.equal(calls[0].vals[1], "摘抄");
});

console.log("quotes: " + n + " 项通过");
