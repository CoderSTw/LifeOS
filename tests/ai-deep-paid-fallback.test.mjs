// 单元测试：AI 详答的付费兜底边界（Owner 2026-11-18 拍板）。
// 规则：只有 allowPaid=true 时，免费链全失败才可能走到付费候选；
//       且付费候选受日预算护栏约束（超预算跳过）；默认（普通问答/批量）绝不碰付费。
// 全部用桩 fetch + 内存 KV/DB，不发真实请求、不产生真实费用。
import assert from "node:assert/strict";
import { callModelStream } from "../src/model-router.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const realFetch = globalThis.fetch;

function envWith({ spentCny = 0, hashMode = "hashed" } = {}) {
  const kvStore = new Map();
  return {
    KV: {
      get: async (k, type) => {
        if (!kvStore.has(k)) return null;
        const v = kvStore.get(k);
        return type === "json" ? JSON.parse(v) : v;
      },
      put: async (k, v, opts) => { kvStore.set(k, v); },
      delete: async (k) => { kvStore.delete(k); }
    },
    DB: {
      prepare(sql) {
        return {
          async first() { return { cost_rmb: spentCny }; },
          async run() { return { success: true }; },
          bind() { return this; }
        };
      }
    },
    // 只配一个免费候选（zhipu）与一个付费候选（deepseek），便于精确控制链
    ZHIPU_API_KEY: "z".repeat(20), ZHIPU_API_BASE: "https://free.test/v1",
    AI_API_KEY: "p".repeat(20), AI_API_BASE: "https://paid.test/v1",
    AI_MODEL: "deepseek-chat"
  };
}

// 记录被打到的 URL，全部返回 500 让链路走到尽头
function spyFetch(calls) {
  return async (url) => {
    calls.push(String(url));
    return new Response("upstream error", { status: 500 });
  };
}

try {
  await t("默认（不传 allowPaid）：免费全失败后不请求付费候选", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModelStream(envWith(), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32, includeGeneral: true
    });
    assert.equal(r.ok, false);
    assert.ok(!calls.some((u) => u.includes("paid.test")), "不该请求付费 base：" + calls.join(","));
  });

  await t("allowPaid=true 且预算内：免费全失败后会请求付费候选", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModelStream(envWith({ spentCny: 0 }), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32,
      includeGeneral: true, allowPaid: true
    });
    assert.equal(r.ok, false); // 桩全 500，最终仍失败
    assert.ok(calls.some((u) => u.includes("paid.test")), "应请求付费 base：" + calls.join(","));
  });

  await t("allowPaid=true 但预算已满：付费候选被跳过", async () => {
    const calls = [];
    globalThis.fetch = spyFetch(calls);
    const r = await callModelStream(envWith({ spentCny: 999 }), {
      messages: [{ role: "user", content: "hi" }], maxTokens: 32,
      includeGeneral: true, allowPaid: true
    });
    assert.equal(r.ok, false);
    assert.ok(!calls.some((u) => u.includes("paid.test")), "超预算不该请求付费：" + calls.join(","));
  });

  console.log("ai-deep-paid-fallback: " + n + " 项通过");
} finally {
  globalThis.fetch = realFetch;
}
