// 回归测试：非流式 callModel 的付费门禁（2026-11-19 补）。
// 背景：11-05～11-18 生产台账里有 22 笔付费（task=chat、attempts=1、fell_back=0、共 ¥0.18），
//       全部来自「查档案答不上来就自动升级 DeepSeek」与「任务出方案」——它们 prefer:"deepseek"
//       指向付费档又没传 freeOnly，于是付费模型被排到链首，免费链根本没失败就扣了钱。
// 规则（Owner 2026-11-18）：只有用户主动开的「AI 详答」那一句允许付费兜底，且受日预算护栏约束。
// 这里用桩 fetch + 内存 KV/DB 验证：默认拒绝、显式指定付费模型也拒绝、只有 allowPaid 才放行。
// 不发真实请求、不产生真实费用。
import assert from "node:assert/strict";
import { callModel } from "../src/model-router.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const realFetch = globalThis.fetch;

function envWith({ spentCny = 0 } = {}) {
  const kvStore = new Map();
  const usage = [];
  return {
    KV: {
      get: async (k, type) => { if (!kvStore.has(k)) return null; const v = kvStore.get(k); return type === "json" ? JSON.parse(v) : v; },
      put: async (k, v) => { kvStore.set(k, typeof v === "string" ? v : JSON.stringify(v)); },
      delete: async (k) => { kvStore.delete(k); }
    },
    DB: {
      prepare(sql) {
        return {
          async first() { return { cost_rmb: spentCny }; },
          async run() { usage.push(sql); return { success: true }; },
          async all() { return { results: [] }; },
          bind() { return this; }
        };
      }
    },
    usage,
    // 一个免费候选（智谱）+ 一个付费候选（DeepSeek），便于精确控制链
    ZHIPU_API_KEY: "z".repeat(20), ZHIPU_API_BASE: "https://free.test/v1",
    AI_API_KEY: "p".repeat(20), AI_API_BASE: "https://paid.test/v1",
    AI_MODEL: "deepseek-chat"
  };
}

// 全部 500：免费链必然失败，链会一路走到尽头——正好检验"尽头是不是付费"
function spyFetch(calls) {
  return async (url) => { calls.push(String(url)); return new Response("upstream error", { status: 500 }); };
}
const hitPaid = (calls) => calls.some((u) => u.includes("paid.test"));

try {
  await t("默认（不传 allowPaid / freeOnly）：免费全失败也不请求付费", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModel(envWith(), { messages: [{ role: "user", content: "hi" }], maxTokens: 32 });
    assert.equal(r.ok, false);
    assert.ok(calls.some((u) => u.includes("free.test")), "免费候选应该被试过");
    assert.ok(!hitPaid(calls), "不该请求付费 base：" + calls.join(","));
  });

  await t("prefer 显式指定付费模型 deepseek：仍然不付费（11-18 那笔钱的形态）", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModel(envWith(), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32, prefer: "deepseek"
    });
    assert.equal(r.ok, false);
    assert.ok(!hitPaid(calls), "指定付费模型也不该扣钱：" + calls.join(","));
    assert.ok(!r.attempts.some((a) => a.tier === "paid"), "付费档不该留下尝试记录");
  });

  await t("freeOnly=true（批量硬口径）：付费候选被滤掉", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModel(envWith(), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32, prefer: "deepseek", freeOnly: true
    });
    assert.equal(r.ok, false);
    assert.ok(!hitPaid(calls));
  });

  await t("allowPaid=true 且预算内：免费全失败后才请求付费", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModel(envWith({ spentCny: 0 }), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32, allowPaid: true
    });
    assert.equal(r.ok, false); // 桩全 500，最终仍失败
    assert.ok(hitPaid(calls), "应请求付费 base：" + calls.join(","));
    const paidAt = calls.findIndex((u) => u.includes("paid.test"));
    assert.ok(calls.slice(0, paidAt).every((u) => u.includes("free.test")), "付费必须排在免费之后");
  });

  await t("allowPaid=true 但今日预算已满：付费被跳过，不误报成功", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModel(envWith({ spentCny: 999 }), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32, allowPaid: true
    });
    assert.equal(r.ok, false);
    assert.ok(!hitPaid(calls), "超预算不该请求付费：" + calls.join(","));
    assert.equal(r.code, "budget_exhausted");
  });

  await t("没开 allowPaid 时不读付费预算（批量每轮省一次子请求）", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    let costReads = 0;
    const env = envWith();
    const orig = env.DB.prepare;
    env.DB.prepare = (sql) => {
      if (/cost_cny/i.test(sql) && /SELECT/i.test(sql)) costReads++;
      return orig(sql);
    };
    await callModel(env, { messages: [{ role: "user", content: "hi" }], maxTokens: 32 });
    assert.equal(costReads, 0, "不该为用不到的付费档白打一次 D1");
  });

  console.log("paid-guard: " + n + " 项通过");
} finally {
  globalThis.fetch = realFetch;
}