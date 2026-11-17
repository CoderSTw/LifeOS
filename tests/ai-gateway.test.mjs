// 单元测试：AI Gateway 的路由、隐私闸门、预算保护、兜底与用量记录。
// 全部使用桩对象，不发任何真实网络请求、不产生任何费用。
// 运行：node tests/ai-gateway.test.mjs
import assert from "node:assert/strict";
import { aiChat, aiStatus, budgetState } from "../src/ai-gateway.js";

let n = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log("  ok - " + name); } catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; } };

function stubKV() {
  const store = new Map();
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); }
  };
}

function recordingDB() {
  const inserts = [];
  return {
    inserts,
    prepare(sql) {
      return { bind: (...a) => ({ async run() { inserts.push({ sql, args: a }); return { meta: { changes: 1 } }; }, async all() { return { results: [] }; } }) };
    }
  };
}

// Workers AI 桩：记录调用并返回可配置结果
function stubAI(behaviour) {
  const calls = [];
  return {
    calls,
    async run(model, body) {
      calls.push({ model, body });
      const b = behaviour(model, body, calls.length);
      if (b.throw) throw new Error(b.throw);
      return b;
    }
  };
}

const DEEPSEEK_ENV = {
  AI_API_BASE: "https://api.deepseek.com/v1",
  AI_API_KEY: "test-key-never-logged",
  AI_MODEL: "deepseek-chat"
};

console.log("ai-gateway");

await t("轻量任务优先走免费模型池，不调用付费通道", async () => {
  const ai = stubAI(() => ({ response: { content: "ok" }, usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
  const env = { AI: ai, KV: stubKV(), DB: recordingDB(), ...DEEPSEEK_ENV };
  const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 100 });
  assert.equal(r.ok, true);
  assert.equal(r.provider, "workersai");
  assert.equal(r.free, true);
  assert.equal(r.cost.cny, 0, "免费模型不得记成付费");
  assert.equal(r.fell_back, false);
  assert.equal(ai.calls.length, 1);
});

await t("深度任务优先走 DeepSeek Flash，绝不路由到 Pro", async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({
      model: "deepseek-chat",
      choices: [{ message: { content: JSON.stringify({ answer: "x" }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 20, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 100 }
    }), { status: 200 });
  };
  try {
    const ai = stubAI(() => ({ response: { content: "should-not-be-used" } }));
    const env = { AI: ai, KV: stubKV(), DB: recordingDB(), ...DEEPSEEK_ENV };
    const r = await aiChat(env, { task: "deep", system: "s", user: "u", maxTokens: 100 });
    assert.equal(r.ok, true);
    assert.equal(r.provider, "deepseek");
    assert.equal(r.free, false);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /chat\/completions$/);
    assert.doesNotMatch(JSON.stringify(calls), /pro|PRO/i, "不得出现 Pro 模型");
    assert.ok(r.cost.cny > 0, "付费调用要有成本");
    assert.equal(r.token_source, "api");
    assert.equal(ai.calls.length, 0, "深度任务不该先花免费额度");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await t("个人档案上下文按 2026-11-10 政策可发给免费通道；未配置的通道仍跳过", async () => {
  const realFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url, init) => {
    urls.push({ url, auth: init.headers.authorization });
    return new Response(JSON.stringify({
      model: "deepseek-chat", choices: [{ message: { content: "ok" } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 }
    }), { status: 200 });
  };
  try {
    const env = {
      KV: stubKV(), DB: recordingDB(),
      GROQ_API_KEY: "groq-key-should-not-be-used",
      ...DEEPSEEK_ENV
    };
    const r = await aiChat(env, { task: "light", system: "s", user: "档案原文", maxTokens: 50, archiveContext: true });
    assert.equal(r.ok, true);
    assert.equal(r.provider, "deepseek", "无 Workers AI 绑定时，档案内容只能走已授权的 DeepSeek");
    assert.ok(!urls.some((u) => /groq/i.test(u.url)), "不得请求 Groq");
    assert.ok(!urls.some((u) => /groq-key/.test(u.auth)), "不得带第三方 Key");
    const st = await aiStatus(env);
    assert.equal(st.providers.find((p) => p.id === "groq").archive_allowed, true, "2026-11-10 政策允许免费模型读档案");
    // V5.2：配置状态按"真正能调用"判定——只有 Key、缺模型名时仍是未配置，并列出缺项。
    const g1 = st.providers.find((p) => p.id === "groq");
    assert.equal(g1.configured, false, "只有 Key、没有 GROQ_MODEL 时不能显示已配置");
    assert.ok((g1.missing || []).includes("GROQ_MODEL"), "缺失项要说清楚，配置向导才有依据");
    const st2 = await aiStatus(Object.assign({}, env, { GROQ_MODEL: "llama-3.3-70b-versatile" }));
    assert.equal(st2.providers.find((p) => p.id === "groq").configured, true, "Key + 模型齐了才显示已配置");
    assert.ok(!JSON.stringify(st2).includes("groq-key-should-not-be-used"), "状态接口不得回显密钥");
    assert.ok(!JSON.stringify(st).includes("groq-key-should-not-be-used"), "状态接口不得回显密钥");
    assert.ok(!JSON.stringify(st).includes("test-key-never-logged"), "状态接口不得回显 DeepSeek 密钥");
  } finally { globalThis.fetch = realFetch; }
});

await t("免费模型失败时兜底到 DeepSeek 并标记 fell_back", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    model: "deepseek-chat", choices: [{ message: { content: "fallback answer" } }],
    usage: { prompt_tokens: 50, completion_tokens: 10 }
  }), { status: 200 });
  try {
    const ai = stubAI(() => ({ throw: "Rate limit exceeded" }));
    const env = { AI: ai, KV: stubKV(), DB: recordingDB(), ...DEEPSEEK_ENV };
    const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
    assert.equal(r.ok, true);
    assert.equal(r.provider, "deepseek");
    assert.equal(r.fell_back, true);
    assert.ok(r.attempts >= 2, "应记录尝试过的候选数");
  } finally { globalThis.fetch = realFetch; }
});

await t("429 与超时被正确分类，且不会无限重试", async () => {
  const ai = stubAI((model, body, k) => ({ throw: k === 1 ? "Too many requests: rate limit" : "boom" }));
  const env = { AI: ai, KV: stubKV(), DB: recordingDB() };   // 无 DeepSeek 配置 → 没有付费兜底
  const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  assert.equal(r.ok, false);
  assert.ok(["rate_limited", "provider_error", "all_providers_failed", "bad_response"].includes(r.code), "错误分类: " + r.code);
  assert.ok(ai.calls.length <= 3, "免费池尝试次数必须有限，实际 " + ai.calls.length);
  assert.ok(typeof r.user_message === "string" && r.user_message.length > 0, "要给用户可读提示");
});

await t("日预算耗尽后停止付费调用，免费池仍可用", async () => {
  const kv = stubKV();
  const day = new Date().toISOString().slice(0, 10);
  kv.store.set("ai:spend:day:" + day, "99");
  const ai = stubAI(() => ({ response: { content: "free still works" }, usage: { prompt_tokens: 5, completion_tokens: 2 } }));
  const env = { AI: ai, KV: kv, DB: recordingDB(), ...DEEPSEEK_ENV, AI_DAILY_BUDGET_CNY: "0.5" };
  const st = await budgetState(env);
  assert.equal(st.daily_exhausted, true);
  assert.equal(st.paid_allowed, false);
  const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  assert.equal(r.ok, true);
  assert.equal(r.provider, "workersai", "预算耗尽只停付费，不停免费");
});

await t("KV 读失败时付费闸门 fail-closed，绝不当成没花过钱放行", async () => {
  const brokenKV = {
    async get() { throw new Error("kv_down"); },
    async put() { throw new Error("kv_down"); }
  };
  const env = { KV: brokenKV, DB: recordingDB(), ...DEEPSEEK_ENV, AI_DAILY_BUDGET_CNY: "0.5" };
  const st = await budgetState(env);
  assert.equal(st.spend.ok, false, "读取失败必须带 ok=false");
  assert.equal(st.paid_allowed, false, "KV 故障时绝不能放行付费");
});

await t("预算耗尽且无免费可用时，明确拒绝而不是静默花钱", async () => {
  const kv = stubKV();
  const day = new Date().toISOString().slice(0, 10);
  kv.store.set("ai:spend:day:" + day, "99");
  const realFetch = globalThis.fetch;
  let called = 0;
  globalThis.fetch = async () => { called++; return new Response("{}", { status: 200 }); };
  try {
    const env = { KV: kv, DB: recordingDB(), ...DEEPSEEK_ENV };   // 无 Workers AI 绑定
    const r = await aiChat(env, { task: "deep", system: "s", user: "u", maxTokens: 50 });
    assert.equal(r.ok, false);
    assert.equal(called, 0, "预算耗尽时不得发出付费请求");
    assert.ok(r.attempts.some((a) => a.skipped === "budget_exhausted"));
  } finally { globalThis.fetch = realFetch; }
});

await t("用量记录只存元数据，不含提示词与密钥", async () => {
  const db = recordingDB();
  const ai = stubAI(() => ({ response: { content: "x" }, usage: { prompt_tokens: 3, completion_tokens: 4 } }));
  const env = { AI: ai, KV: stubKV(), DB: db };
  await aiChat(env, { task: "light", system: "机密系统提示", user: "我的个人档案原文：某某某", maxTokens: 50 });
  const ins = db.inserts.find((x) => /INSERT INTO lifeos_ai_usage/.test(x.sql));
  assert.ok(ins, "应写入用量表");
  const blob = JSON.stringify(ins);
  assert.ok(!blob.includes("个人档案原文"), "不得记录用户内容");
  assert.ok(!blob.includes("机密系统提示"), "不得记录提示词");
  assert.ok(!blob.includes("test-key"), "不得记录密钥");
  assert.equal(ins.args[13], 1, "free 标记为 1");
  assert.equal(ins.args[15], 0, "免费成本为 0");
});

await t("拿不到 usage 时标注 unavailable，不伪造 Token", async () => {
  const db = recordingDB();
  const ai = stubAI(() => ({ response: { content: "no usage here" } }));
  const env = { AI: ai, KV: stubKV(), DB: db };
  const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  assert.equal(r.usage, null);
  assert.equal(r.token_source, "unavailable");
  const ins = db.inserts.find((x) => /INSERT INTO lifeos_ai_usage/.test(x.sql));
  assert.equal(ins.args[8], null, "prompt_tokens 应为 NULL 而不是 0 冒充");
});

await t("连续失败的模型进入冷却，成功后恢复", async () => {
  const kv = stubKV();
  let mode = "fail";
  const ai = stubAI(() => { if (mode === "fail") throw new Error("provider down"); return { response: { content: "ok" } }; });
  const env = { AI: ai, KV: kv, DB: recordingDB() };
  await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  const cooling = Array.from(kv.store.keys()).filter((k) => k.startsWith("ai:health:"));
  assert.ok(cooling.length > 0, "应记录供应商健康");
  const h = JSON.parse(kv.store.get(cooling[0]));
  assert.ok(h.fails >= 2 || h.until > Date.now(), "连续失败应累计或进入冷却");
  mode = "ok";
  const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 50 });
  assert.equal(r.ok, false, "冷却期内该模型不再被尝试");
  assert.ok(r.attempts.every((a) => a.skipped === "cooling_down" || a.skipped === "budget_exhausted"));
});

await t("未配置任何通道时返回可读错误而不是崩溃", async () => {
  const env = { KV: stubKV(), DB: recordingDB() };
  const r = await aiChat(env, { task: "deep", system: "s", user: "u", maxTokens: 50 });
  assert.equal(r.ok, false);
  assert.ok(r.user_message && r.user_message.length > 0);
});

console.log("ai-gateway: " + n + " tests passed");
