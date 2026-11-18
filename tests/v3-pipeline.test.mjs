// 单元测试：v3 理解层与分段索引（纯函数，不访问 D1/KV/模型）。
// 运行：node tests/v3-pipeline.test.mjs
// 夹具全部是合成句子，不含任何真实档案内容。
import assert from "node:assert/strict";
import {
  normalizeUtterance, ruleClassify, fallbackKeywords, understandingLine, classifyIntent,
  archivePointerSignal, selfContainedAsk
} from "../src/intent.js";
import { indexBuildStep, indexStatusCached, chunkSearch, locateHit, purgeChunks } from "../src/chunk-index.js";
import { quotaState, takeBulkWriteBudget } from "../src/quota.js";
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

t("记录四类：往事/当下/妙想/待办", () => {
  const a = ruleClassify("今天在排练厅过了两遍词");
  assert.equal(a.intent, "record"); assert.equal(a.record_kind, "now");
  const b = ruleClassify("昨天去了海底捞");
  assert.equal(b.intent, "record"); assert.equal(b.record_kind, "past");
  const c = ruleClassify("今天很累");
  assert.equal(c.intent, "record"); assert.equal(c.record_kind, "now"); assert.equal(c.is_state, true);
  const d = ruleClassify("今天想到一个点子");
  assert.equal(d.intent, "record"); assert.equal(d.record_kind, "idea");
  const e = ruleClassify("提醒我明天洗衣服");
  assert.equal(e.intent, "remind"); assert.equal(e.record_kind, "todo");
  assert.match(understandingLine(a, "今天在排练厅过了两遍词"), /记录 · 当下/);
});

t("普通知识/短写作留在聊天；只有交付物硬信号才算任务", () => {
  assert.equal(ruleClassify("什么是量子力学").intent, "ask");
  assert.equal(ruleClassify("为什么天是蓝的").intent, "ask");
  assert.equal(ruleClassify("帮我写一段文案").intent, "ask");
  assert.equal(ruleClassify("帮我翻译这段话").intent, "ask");
  // 光「写份报告/写个方案」没有文件/表格信号 → 先在聊天里问清楚，不误建任务（#14/#15 的教训）
  assert.equal(ruleClassify("写一份报告").intent, "ask");
  assert.equal(ruleClassify("帮我写个方案").intent, "ask");
  assert.equal(ruleClassify("今天是几号").intent, "ask");
  assert.equal(ruleClassify("我多少岁了").intent, "query");
  // 明确的交付物才算 task
  assert.equal(ruleClassify("把 2026 年账单按类别整理成一张 Excel 表").intent, "task");
  assert.equal(ruleClassify("把这些记录导出成 csv 文件").intent, "task");
  assert.equal(ruleClassify("帮我写个统计脚本").intent, "task");
  assert.equal(ruleClassify("我今年运势怎么样").intent, "query");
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
  assert.match(line, /^查询/);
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

t("模型判成 task 但没有交付物硬信号，必须降级为 ask（#14/#15 教训）", async () => {
  const bad = await classifyIntent({ KV: null }, "今天是几号", {
    force: true,
    callModel: async () => ({ ok: true, text: '{"intent":"task","keywords":["今天"]}', model: "glm", provider: "zhipu" })
  });
  assert.equal(bad.intent, "ask", "无硬信号的 task 不能保留");
  assert.equal(bad.source, "task_gate");
  const good = await classifyIntent({ KV: null }, "把这些记录导出成 csv 文件", {
    force: true,
    callModel: async () => ({ ok: true, text: '{"intent":"task","keywords":["导出","csv"]}', model: "glm", provider: "zhipu" })
  });
  assert.equal(good.intent, "task", "有硬信号的 task 必须保留");
  assert.equal(good.source, "model");
});

// 2026-11-18 线上意图复核抓到两例：「帮我写个方案」「今天是几号」被模型升级成 query，
// 白跑一趟档案检索，答案还变成"没查到"。门禁条件：规则判聊天 + 整句无档案指向
// + 属于"答案不可能在他档案里"的句子（时间本身 / 要现写内容 / 通用做法）。
t("模型把写作类与时间类问句升级成 query，必须降回 ask（不得白跑检索）", async () => {
  for (const text of ["帮我写个方案", "今天是几号", "现在几点了", "翻译这段话", "怎么做表格"]) {
    const r = await classifyIntent({ KV: null }, text, {
      force: true,
      callModel: async () => ({ ok: true, text: '{"intent":"query","keywords":["方案"]}', model: "glm", provider: "zhipu" })
    });
    assert.equal(r.intent, "ask", "「" + text + "」要的是内容或时间，不是档案里的既有事实");
    assert.equal(r.source, "ask_gate", "「" + text + "」必须由门禁收手，不能顺着模型去跑检索");
  }
  assert.equal(archivePointerSignal("帮我写个方案"), false);
  assert.equal(selfContainedAsk("帮我写个方案"), true);
  assert.equal(selfContainedAsk("今天是几号"), true);
});

t("query 门禁不许把真正的查档案问句挡在检索外面", async () => {
  const cases = [
    "我母亲哪年退的休",
    "查一下团团的工作单位",
    "档案里怎么写我家房子的",
    // 规则层判 ask（句中没有"我的"这类字面指向），但确实是查他档案的经历
    "我记得我考公考过几次来着"
  ];
  for (const text of cases) {
    const r = await classifyIntent({ KV: null }, text, {
      force: true,
      callModel: async () => ({ ok: true, text: '{"intent":"query","keywords":["x"]}', model: "glm", provider: "zhipu" })
    });
    assert.equal(r.intent, "query", text + " 模型判 query 必须保留，不能降回 ask");
    assert.equal(r.source, "model");
  }
  assert.equal(selfContainedAsk("我记得我考公考过几次来着"), false, "这不是时间/写作类问句，门禁不该碰");
  // 规则本身就判 query 的句子（没有"我的"但确实是查档案）也不受门禁影响
  assert.equal(ruleClassify("团团是谁").intent, "query", "「团团是谁」规则就该判查档案，门禁不参与");
});

// 同一类病的反方向（2026-11-18 复核抓到）：规则笃定是查档案，模型却降成 ask，
// 于是根本不跑检索，答案变成"没记录"——而这句的答案确实在他自己档案里。
t("规则高置信的查档案问句，模型降成 ask 也必须保住 query", async () => {
  for (const text of ["我今年运势怎么样", "我老婆在哪个学校教的书", "我妈哪年做的手术"]) {
    const rule = ruleClassify(text);
    assert.equal(rule.intent, "query", "「" + text + "」规则层就该判查档案");
    assert.ok(rule.confidence >= 0.8, "「" + text + "」规则置信要够高，门禁才有依据");
    const r = await classifyIntent({ KV: null }, text, {
      force: true,
      callModel: async () => ({ ok: true, text: '{"intent":"ask","keywords":["x"]}', model: "glm", provider: "zhipu" })
    });
    assert.equal(r.intent, "query", "「" + text + "」不许被模型降回不检索的 ask");
    assert.equal(r.source, "query_kept");
  }
  // 反过来：规则低置信的模糊句仍然听模型的，不硬拦
  const loose = await classifyIntent({ KV: null }, "运势这东西怎么看", {
    force: true,
    callModel: async () => ({ ok: true, text: '{"intent":"ask","keywords":["运势"]}', model: "glm", provider: "zhipu" })
  });
  assert.equal(loose.intent, "ask", "没有个人指向的泛问句，模型说 ask 就听模型的");
});

// 2026-11-06 事故回归：cacheKey 一度是常量 "intent:v5:"（`+ simpleHash(normalized)`
// 被写进行尾注释），一小时内所有提问共用第一次的理解结果。这句测试专门钉住它。
t("不同提问必须落在不同 KV 键（缓存键不许退化成常量）", async () => {
  const store = new Map();
  const KV = {
    get: async (k) => (store.has(k) ? store.get(k) : null),
    put: async (k, v) => { store.set(k, v); }
  };
  let calls = 0;
  const stub = {
    force: true,
    callModel: async () => ({
      ok: true,
      text: '{"intent":"query","keywords":["档案"],"rewritten":"第' + (++calls) + '次理解"}',
      model: "glm", provider: "zhipu"
    })
  };
  const a = await classifyIntent({ KV }, "甲某是谁", stub);
  const b = await classifyIntent({ KV }, "乙年主要经历了什么", stub);
  assert.equal(calls, 2, "第二句必须真的重新分类，不能命中第一句的缓存");
  assert.notEqual(a.rewritten, b.rewritten, "两句的理解文案不能是同一条");
  assert.equal(store.size, 2, "两句必须写进两个不同的 KV 键");

  const c = await classifyIntent({ KV }, "甲某是谁", stub);
  assert.equal(c.source, "cache", "同一句重问才该命中缓存");
  assert.equal(c.rewritten, a.rewritten);
  assert.equal(calls, 2, "命中缓存不该再调模型");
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


// ---------------- D1 额度护栏：默认不跑重活 ----------------

t("分段索引默认关闭，且关闭时根本不碰数据库", async () => {
  let touched = 0;
  const boomDb = { prepare() { touched++; throw new Error("D1 不该被访问"); } };
  const env = { DB: boomDb, KV: null };
  const st = await indexBuildStep(env, {});
  assert.equal(st.disabled, true);
  assert.equal(st.chunks_written, 0);
  const cs = await chunkSearch(env, ["团团"], 5);
  assert.equal(cs.disabled, true);
  assert.equal(touched, 0, "关闭状态下不允许出现任何 D1 调用");
});

t("状态查询在关闭时不扫表", async () => {
  const boomDb = { prepare() { throw new Error("D1 不该被访问"); } };
  const st = await indexStatusCached({ DB: boomDb, KV: null });
  assert.equal(st.enabled, false);
  assert.match(st.note, /未启用/);
});

t("引用定位在内存里算：不查库也能给出「第 N—M 字」", () => {
  const body = "开头介绍。".repeat(300) + "团团是微信联系人，本名刘家亦，职场称谓小刘经理。" + "。".repeat(2000);
  const hit = locateHit(body, ["团团", "刘家亦", "小刘经理"]);
  assert.ok(hit, "应该命中");
  assert.equal(hit.hits, 3, "同一格里应同时含 3 个查询词");
  assert.match(hit.label, /^第 \d+—\d+ 字$/);
  assert.equal(hit.total, Math.ceil(body.length / 1600));
  assert.equal(locateHit("完全无关的一段话", ["团团"]), null);
});

t("额度台账：预算用完就拒绝，不再偷偷跑", async () => {
  const store = {};
  const KV = {
    async get(k) { return store[k] === undefined ? null : store[k]; },
    async put(k, v) { store[k] = v; }
  };
  const env = { KV, BULK_WRITE_ROWS_PER_DAY: 100 };
  const first = await takeBulkWriteBudget(env, 60);
  assert.equal(first.ok, true);
  const second = await takeBulkWriteBudget(env, 60);
  assert.equal(second.ok, false);
  assert.match(second.reason, /明天 00:00/);
  const st = await quotaState(env);
  assert.equal(st.bulk_rows_written, 60);
  assert.equal(st.bulk_rows_left, 40);
});


t("回收索引也要先申请预算：没预算就一条语句都不发", async () => {
  const store = {};
  const KV = {
    async get(k) { return store[k] === undefined ? null : store[k]; },
    async put(k, v) { store[k] = v; },
    async delete(k) { delete store[k]; }
  };
  let batches = 0;
  const DB = {
    prepare() { return { bind() { return this; }, async first() { return { n: 0 }; } }; },
    async batch() { batches++; return [{}, {}, {}, {}, { meta: { changes: 400 } }]; }
  };
  const env = { DB, KV, BULK_WRITE_ROWS_PER_DAY: 100 };
  const first = await purgeChunks(env, { limit: 40 });     // 需要 80 行预算，够
  assert.equal(first.ok, true);
  assert.equal(first.deleted, 400);
  assert.equal(batches, 1);
  const second = await purgeChunks(env, { limit: 40 });   // 预算只剩 20，必须拒绝
  assert.equal(second.ok, false);
  assert.equal(batches, 1, "被拒绝时不该再发任何 D1 批次");
  assert.match(second.reason, /预算/);
});

run().then(() => console.log("v3-pipeline: " + n + " 项通过"))
  .catch((e) => { console.error(e); process.exit(1); });

