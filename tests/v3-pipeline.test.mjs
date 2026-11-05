// 单元测试：v3 理解层与分段索引（纯函数，不访问 D1/KV/模型）。
// 运行：node tests/v3-pipeline.test.mjs
// 夹具全部是合成句子，不含任何真实档案内容。
import assert from "node:assert/strict";
import {
  normalizeUtterance, ruleClassify, fallbackKeywords, understandingLine, classifyIntent
} from "../src/intent.js";
import {
  bigramTokens, queryTokensOf, buildMatchExpr, splitChunks
} from "../src/chunk-index.js";

let n = 0;
const cases = [];
const t = (name, fn) => cases.push([name, fn]);
const run = async () => {
  for (const [name, fn] of cases) {
    await fn();
    n++;
    console.log("  ok - " + name);
  }
};

console.log("v3 intent + chunk-index");

t("规范化：全角空格、连续空白、外层引号都清掉", () => {
  assert.equal(normalizeUtterance("  今天　很好  \n\n\n  "), "今天 很好");
  assert.equal(normalizeUtterance("「记一条」"), "记一条");
});

t("四类意图：任务优先于查询，问句优先于日记", () => {
  assert.equal(ruleClassify("把 2026 年账单按类别汇总成一张表").intent, "task");
  assert.equal(ruleClassify("我母亲叫什么名字").intent, "query");
  assert.equal(ruleClassify("今天下午在排练厅过了两遍词").intent, "record");
  assert.equal(ruleClassify("你觉得我该不该回去读书").intent, "ask");
});

t("硬问句不许被降成日记：含疑问词时至少判到 query", () => {
  for (const q of ["我老婆叫什么", "我妈妈今年多大", "我哪一年考的编", "团团是谁"]) {
    assert.equal(ruleClassify(q).intent, "query", q);
  }
});

t("关键词兜底给整词，不给整句", () => {
  const kws = fallbackKeywords("我老婆叫什么名字");
  assert.ok(kws.includes("老婆"), JSON.stringify(kws));
  assert.ok(!kws.some((k) => k.length > 8), JSON.stringify(kws));
});

t("理解条文案是中文口径，不是英文标签", () => {
  const line = understandingLine({ intent: "query", keywords: ["母亲", "张莉"] }, "x");
  assert.match(line, /^查档案/);
  assert.match(line, /母亲/);
});

t("低置信才叫模型；高置信 0 token", async () => {
  let calls = 0;
  const env = { KV: null };
  const stub = { callModel: async () => { calls++; return { ok: false, code: "no_model" }; } };
  const hi = await classifyIntent(env, "我母亲叫什么名字", stub);
  assert.equal(hi.source, "rule");
  assert.equal(calls, 0);
  const lo = await classifyIntent(env, "我记得我考过几次来着", { ...stub, callModel: async () => { calls++; return { ok: false }; } });
  assert.equal(lo.source, "rule_fallback_after_model_fail");
  assert.equal(calls, 1);
});

t("模型判成 record 也不许吃掉硬问句", async () => {
  const r = await classifyIntent({ KV: null }, "我老婆叫什么名字", {
    force: true,
    callModel: async () => ({
      ok: true, text: '{"intent":"record","keywords":["老婆"]}', model: "glm", provider: "zhipu"
    })
  });
  assert.equal(r.intent, "query");
  assert.equal(r.source, "rule_override_model");
});

// ---------------- 分段索引的纯函数部分 ----------------

t("bigram：连续中文切成二字组，短词整词也留一份", () => {
  const toks = bigramTokens("我们在文化宫").split(" ");
  assert.ok(toks.includes("文化") && toks.includes("化宫"), toks.join(","));
  assert.ok(toks.includes("我们"), toks.join(","));
});

t("bigram：英文与数字转小写整词，长度不够的不进索引", () => {
  const toks = bigramTokens("Mac mini M4 与 a 的应用").split(" ");
  assert.ok(toks.includes("mac") && toks.includes("mini") && toks.includes("m4"), toks.join(","));
  assert.ok(!toks.includes("a"), toks.join(","));
});

t("查询词切法与入库一致：三字词能靠二字组命中", () => {
  assert.deepEqual(queryTokensOf("文化"), ["文化"]);
  assert.deepEqual(queryTokensOf("文化宫"), ["文化", "化宫"]);
  const doc = bigramTokens("青岛市工人文化宫的排练");
  const expr = buildMatchExpr(["文化宫"]);
  assert.match(expr, /^"文化" OR "化宫"$/);
  // 手工核对：文档 token 里同时有「文化」和「化宫」，OR 检索必然召回
  assert.ok(doc.includes("文化") && doc.includes("化宫"));
});

t("空查询不拼出非法 MATCH 表达式", () => {
  assert.equal(buildMatchExpr([]), "");
  assert.equal(buildMatchExpr(["!", "？"]), "");
});

t("分段：段落边界优先，偏移连续无缝", () => {
  const text = "第一段。".repeat(60) + "\n\n" + "第二段。".repeat(60);
  const parts = splitChunks(text, 200);
  assert.ok(parts.length >= 4, "parts=" + parts.length);
  assert.equal(parts[0].start, 0);
  for (let i = 1; i < parts.length; i++) assert.equal(parts[i].start, parts[i - 1].end);
  assert.equal(parts[parts.length - 1].end, text.length);
  // 拼回去必须与原文一字不差：引用「第 N—M 字」的前提就是偏移可信
  assert.equal(parts.map((p) => p.body).join(""), text);
});

run().then(() => console.log("v3-pipeline: " + n + " 项通过"))
  .catch((e) => { console.error(e); process.exit(1); });

