// 单元测试：第三方 OpenAI 兼容提供商的配置路径与单提供商探针。
// 全部用桩 fetch，不发真实网络请求、不产生费用。
// 覆盖一个真实缺陷：openaiCompatConfig 曾把参数 provider 写成未定义的 p，
// 导致智谱等通道一配置好就 500；这里锁住 key/base/model 的读取。
import assert from "node:assert/strict";
import { probeProvider } from "../src/ai-gateway.js";

let n = 0;
const t = async (name, fn) => { try { await fn(); n++; console.log("  ok - " + name); } catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; } };

const realFetch = globalThis.fetch;
let seen = null;
globalThis.fetch = async (url, init) => {
  seen = { url: String(url), headers: init && init.headers, body: JSON.parse((init && init.body) || "{}") };
  return new Response(JSON.stringify({
    model: "glm-5.3-flash",
    choices: [{ message: { content: "连接正常" } }],
    usage: { prompt_tokens: 8, completion_tokens: 4, total_tokens: 12 }
  }), { status: 200, headers: { "content-type": "application/json" } });
};

try {
  await t("智谱配置可从 env 读取，不被未定义变量打断", async () => {
    const env = {
      ZHIPU_API_KEY: "test-key-not-real",
      ZHIPU_MODEL: "glm-5.3-flash",
      ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4"
    };
    const r = await probeProvider(env, "zhipu");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(seen.url, "https://open.bigmodel.cn/api/paas/v4/chat/completions");
    assert.equal(seen.headers.authorization, "Bearer test-key-not-real");
    assert.equal(seen.body.model, "glm-5.3-flash");
    assert.equal(r.provider, "zhipu");
    assert.equal(r.tier, "free");
  });

  await t("缺少 Key 时明确返回 key_not_configured，而不是抛 500", async () => {
    const r = await probeProvider({ ZHIPU_MODEL: "glm-5.3-flash" }, "zhipu");
    assert.equal(r.ok, false);
    assert.equal(r.code, "key_not_configured");
  });

  await t("缺少模型名时明确返回 model_not_configured", async () => {
    const r = await probeProvider({ ZHIPU_API_KEY: "k", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4" }, "zhipu");
    assert.equal(r.ok, false);
    assert.equal(r.code, "model_not_configured");
  });

  await t("不存在的提供商不被猜测", async () => {
    const r = await probeProvider({}, "not-a-provider");
    assert.equal(r.ok, false);
    assert.equal(r.code, "unknown_provider");
  });
} finally {
  globalThis.fetch = realFetch;
}

console.log("ai-provider: " + n + " tests passed");
