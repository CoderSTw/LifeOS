// 单元测试：第三方 OpenAI 兼容提供商的配置路径与单提供商探针。
// 全部用桩 fetch，不发真实网络请求、不产生费用。
// 覆盖一个真实缺陷：openaiCompatConfig 曾把参数 provider 写成未定义的 p，
// 导致智谱等通道一配置好就 500；这里锁住 key/base/model 的读取。
import assert from "node:assert/strict";
import { probeProvider, aiChat } from "../src/ai-gateway.js";
import { AI_MODEL_POOL, modelsForTask } from "../src/ai-providers.js";
import { buildChain, callModel, probeProviders, PAID_CHAIN, FREE_CHAIN, SMALL_CHAIN, applyFreeOrder, applyDrainOrder, DRAIN_TAIL_KEYS, effectiveFreeOrder, moveFreeModel, getFreeOrder, invalidateFreeOrder, routerStatus } from "../src/model-router.js";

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
    // P1-6：执行交给路由核，请求头用标准大小写 "Authorization"（HTTP 头不区分大小写，
    // 桩里按实现原样记录，断言两种写法都认）。
    assert.equal(seen.headers.Authorization || (seen.headers.Authorization || seen.headers.authorization), "Bearer test-key-not-real");
    assert.equal(seen.body.model, "glm-5.3-flash");
    assert.equal(r.provider, "zhipu");
    assert.equal(r.tier, "free");
  });

  await t("轻量免费池把智谱 Flash 排第一、FlashX 排第二", async () => {
    assert.equal(AI_MODEL_POOL[0].provider, "zhipu");
    assert.equal(AI_MODEL_POOL[0].model, "env:ZHIPU_MODEL");
    assert.equal(AI_MODEL_POOL[1].provider, "zhipu");
    assert.equal(AI_MODEL_POOL[1].model, "env:ZHIPU_MODEL_FALLBACK");
    const list = modelsForTask("light", { archiveContext: false });
    assert.equal(list[0].model, "env:ZHIPU_MODEL");
    assert.equal(list[1].model, "env:ZHIPU_MODEL_FALLBACK");
  });

  await t("带档案上下文时免费模型按 2026-11-10 政策可进入候选，Qwen 仍不自动进入", async () => {
    const list = modelsForTask("light", { archiveContext: true });
    assert.ok(list.some((m) => m.provider === "zhipu"), "政策允许免费模型读档案");
    assert.ok(list.some((m) => m.provider === "radeon"), "Radeon 档案通道");
    assert.ok(!list.some((m) => m.provider === "radeon_qwen"), "Qwen 手动专用，不进自动档案链");
  });

  await t("探针可以指定 FlashX，而不是永远测 Flash", async () => {
    const env = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_MODEL: "glm-5.3-flash", ZHIPU_MODEL_FALLBACK: "glm-5.3-flashx", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4" };
    seen = null;
    const r = await probeProvider(env, "zhipu", "env:ZHIPU_MODEL_FALLBACK");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(seen.body.model, "glm-5.3-flashx");
  });

  await t("Flash 被服务端拒绝时同一请求自动改用 FlashX", async () => {
    const old = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body || "{}");
      calls.push(body.model);
      if (body.model === "glm-5.3-flash") {
        return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 429, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ model: "glm-5.3-flashx", choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const env = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_MODEL: "glm-5.3-flash", ZHIPU_MODEL_FALLBACK: "glm-5.3-flashx", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4", ENVIRONMENT: "test", AI_ALLOW_THIRD_PARTY_GENERAL: "1" };
      const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 10, archiveContext: false, json: false });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.provider, "zhipu");
      assert.equal(r.model, "glm-5.3-flashx");
      assert.deepEqual(calls.slice(0, 2), ["glm-5.3-flash", "glm-5.3-flashx"]);
    } finally {
      globalThis.fetch = old;
    }
  });

  await t("智谱两条都失败时，第三个尝试是已配置的 OpenRouter", async () => {
    const old = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body || "{}");
      calls.push({ url: String(url), model: body.model });
      if (String(url).indexOf("open.bigmodel.cn") >= 0) {
        return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 429, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ model: "google/gemma-4-31b-it:free", choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
    };
    try {
      const env = {
        ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_MODEL: "glm-5.3-flash", ZHIPU_MODEL_FALLBACK: "glm-5.3-flashx", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4",
        OPENROUTER_API_KEY: "or-key-0123456789012", OPENROUTER_MODEL: "google/gemma-4-31b-it:free",
        AI_ALLOW_THIRD_PARTY_GENERAL: "1"
      };
      const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 10, archiveContext: false, json: false });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.provider, "openrouter");
      assert.deepEqual(calls.map((c) => c.model), ["glm-5.3-flash", "glm-5.3-flashx", "google/gemma-4-31b-it:free"]);
    } finally {
      globalThis.fetch = old;
    }
  });

  await t("常规免费通道试满后，OpenRouter 仍作为最后兜底被尝试一次", async () => {
    const old = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push(String(url));
      if (String(url).indexOf("openrouter.ai") >= 0) {
        return new Response(JSON.stringify({ model: "openrouter/free", choices: [{ message: { content: "OK" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ error: { message: "quota" } }), { status: 429, headers: { "content-type": "application/json" } });
    };
    try {
      const env = {
        ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_MODEL: "glm-5.3-flash", ZHIPU_MODEL_FALLBACK: "glm-5.3-flashx", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4",
        GROQ_API_KEY: "groq-test-key-0123456789", GROQ_MODEL: "groq-test",
        SILICONFLOW_API_KEY: "silicon-test-key-012345678901234567890", SILICONFLOW_MODEL: "sf-test", SILICONFLOW_API_BASE: "https://api.siliconflow.cn/v1",
        OPENROUTER_API_KEY: "or-test-key-01234567890", OPENROUTER_MODEL: "openrouter/free",
        AI_ALLOW_THIRD_PARTY_GENERAL: "1"
      };
      const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 10, archiveContext: false, json: false });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.provider, "openrouter");
      assert.equal(calls.some((u) => u.indexOf("openrouter.ai") >= 0), true);
      assert.equal(calls.length >= 5, true);
    } finally {
      globalThis.fetch = old;
    }
  });

  await t("未开启第三方通用开关时，智谱不会参与路由", async () => {
    const env = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_MODEL: "glm-5.3-flash", ZHIPU_MODEL_FALLBACK: "glm-5.3-flashx", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4" };
    const r = await aiChat(env, { task: "light", system: "s", user: "u", maxTokens: 10, archiveContext: false, json: false });
    assert.equal(r.ok, false);
    assert.equal((r.attempts || []).some((a) => a.provider === "zhipu"), false);
  });

  await t("缺少 Key 时明确返回 key_not_configured，而不是抛 500", async () => {
    const r = await probeProvider({ ZHIPU_MODEL: "glm-5.3-flash" }, "zhipu");
    assert.equal(r.ok, false);
    assert.equal(r.code, "key_not_configured");
  });

  await t("缺少模型名时明确返回 model_not_configured", async () => {
    const r = await probeProvider({ ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", ZHIPU_API_BASE: "https://open.bigmodel.cn/api/paas/v4" }, "zhipu");
    assert.equal(r.ok, false);
    assert.equal(r.code, "model_not_configured");
  });

  await t("不存在的提供商不被猜测", async () => {
    const r = await probeProvider({}, "not-a-provider");
    assert.equal(r.ok, false);
    assert.equal(r.code, "unknown_provider");
  });
  await t("Radeon 用官方 base 与 RADEON_MODEL，并排在普通免费池末位", async () => {
    const env = { RADEON_API_KEY: "radeon-key-1234567890", RADEON_MODEL: "DeepSeek-V4-Flash" };
    seen = null;
    const r = await probeProvider(env, "radeon");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(seen.url, "https://developer.amd.com.cn/radeon/api/v1/chat/completions");
    assert.equal((seen.headers.Authorization || seen.headers.authorization), "Bearer radeon-key-1234567890");
    assert.equal(seen.body.model, "DeepSeek-V4-Flash");
    const radeon = AI_MODEL_POOL.find((m) => m.provider === "radeon");
    assert.ok(radeon, "radeon 必须进入模型池");
    assert.equal(radeon.priority, 60, "排在普通免费通道末位，但在 OpenRouter 最后兜底之前");
    assert.equal(radeon.archiveAllowed, true, "按所有者授权允许档案上下文");
  });

  await t("缺少 Radeon 模型名时明确返回 model_not_configured", async () => {
    const r = await probeProvider({ RADEON_API_KEY: "radeon-key-1234567890" }, "radeon");
    assert.equal(r.ok, false);
    assert.equal(r.code, "model_not_configured");
  });

  await t("Radeon Qwen 共用 Key、使用自己的模型变量且不读档案", async () => {
    const env = { RADEON_API_KEY: "radeon-key-1234567890", RADEON_QWEN_MODEL: "Qwen3.8-27B" };
    seen = null;
    const r = await probeProvider(env, "radeon_qwen");
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(seen.url, "https://developer.amd.com.cn/radeon/api/v1/chat/completions");
    assert.equal(seen.body.model, "Qwen3.8-27B");
    const q = AI_MODEL_POOL.find((m) => m.provider === "radeon_qwen");
    assert.ok(q, "radeon_qwen 必须进入模型池");
    assert.equal(q.priority, 59, "通用免费通道排在档案通道之前，但仍在免费段");
    assert.equal(q.archiveAllowed, false, "Qwen 不读档案");
  });

  await t("Qwen 只在手动选择时进入链，auto 不包含它", async () => {
    const env = { RADEON_API_KEY: "radeon-key-1234567890", RADEON_MODEL: "DeepSeek-V4-Flash", RADEON_QWEN_MODEL: "Qwen3.8-27B" };
    const auto = buildChain(env, {});
    assert.ok(!auto.some((c) => c.key === "radeon-qwen"), "auto 不应把 Qwen 拉进普通问答");
    const manual = buildChain(env, { prefer: "radeon-qwen" });
    assert.equal(manual[0].key, "radeon-qwen", "手动选择时 Qwen 必须排第一");
  });

  // 探针作用域：换 tunnel / 改 base 后要验收单条通道，但不能顺手把付费通道也发一次请求。
  const probeEnv = {
    WORKBUDDY_API_KEY: "workbuddy-test-key-0123456789",
    WORKBUDDY_API_BASE: "https://gw-wb.wangleidejia.asia/v1",
    QWEN_GW_API_KEY: "qwen-gw-test-key-01234567890",
    QWEN_GW_API_BASE: "https://gw-qw.wangleidejia.asia/v1",
    ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890"
  };
  const paidModels = new Set(PAID_CHAIN.map((c) => c.model));

  await t("探针默认只打免费链，绝不给付费通道发请求", async () => {
    const hits = [];
    globalThis.fetch = async (url, init) => {
      hits.push({ url: String(url), model: JSON.parse(init.body).model });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    await probeProviders(probeEnv);
    const paid = hits.filter((h) => paidModels.has(h.model));
    assert.equal(paid.length, 0, "默认探针打到了付费模型：" + paid.map((p) => p.model).join(","));
    assert.ok(hits.some((h) => h.model === "hy4flash"), "免费链第一位 hy4flash 必须被探到");
  });

  await t("探针 scope=provider:x 只打那一条，并用 secret 里的 base", async () => {
    const hits = [];
    globalThis.fetch = async (url, init) => {
      hits.push({ url: String(url), model: JSON.parse(init.body).model });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    await probeProviders(probeEnv, "provider:qwen_gw");
    assert.equal(hits.length, 1, "点对点探针应该只发一次请求，实际 " + hits.length);
    assert.equal(hits[0].url, "https://gw-qw.wangleidejia.asia/v1/chat/completions");
    assert.equal(hits[0].model, "qwork-auto");
  });

  await t("只有显式 scope=all 才把付费链一起打", async () => {
    const hits = [];
    globalThis.fetch = async (url, init) => {
      hits.push({ url: String(url), model: JSON.parse(init.body).model });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    await probeProviders(probeEnv, "all");
    assert.ok(hits.some((h) => paidModels.has(h.model)), "scope=all 应该覆盖付费链");
  });

  await t("OpenRouter 兜底默认必须是 $0 的 openrouter/free，不能是计费的 auto", async () => {
    const c = FREE_CHAIN.find((x) => x.key === "openrouter-free");
    assert.ok(c, "OpenRouter 兜底通道必须在免费链里");
    assert.equal(c.model, "openrouter/free", "openrouter/auto 的 pricing=-1，按实际路由模型计费");
    assert.ok(!/auto/.test(c.model), "默认值里不能出现 auto");
    assert.ok(/免费路由/.test(c.warning || ""), "warning 要说明只路由 $0 模型、可能排队");
  });

  // 免费池顺序覆盖（设置面板 ↑↓）：代码顺序是默认与兜底，覆盖只动免费池成员。
  await t("顺序覆盖只重排免费池成员，小任务链和付费链的位次不动", async () => {
    const base = FREE_CHAIN.map((c) => c.key);
    assert.deepEqual(effectiveFreeOrder([]), base, "没有覆盖时必须等于代码顺序");
    const swapped = effectiveFreeOrder([base[1], base[0]]);
    assert.deepEqual(swapped.slice(0, 2), [base[1], base[0]], "覆盖里在前的必须排前面");
    const junk = effectiveFreeOrder(["不存在的key", base[3]]);
    assert.equal(junk[0], base[3], "未知 key 应被丢弃而不是插队");
    assert.deepEqual(junk.slice(1).sort(), base.filter((k) => k !== base[3]).sort(), "其余成员仍要在池子里");

    const mixed = [{ key: "small-x" }].concat(FREE_CHAIN.map((c) => ({ key: c.key })), [{ key: "paid-y" }]);
    const movedSlots = applyFreeOrder(mixed, [base[2]]);
    assert.equal(movedSlots[0].key, "small-x", "小任务链不能被免费覆盖挪位");
    assert.equal(movedSlots[movedSlots.length - 1].key, "paid-y", "付费链不能被免费覆盖挪位");
    assert.equal(movedSlots[1].key, base[2], "免费池内部按覆盖顺序重排");
  });

  await t("moveFreeModel：↑↓ 落 KV、dir=0 恢复默认、KV 故障如实报错", async () => {
    const store = {};
    const env = { KV: {
      get: async (k) => (k in store ? JSON.parse(store[k]) : null),
      put: async (k, v) => { store[k] = typeof v === "string" ? v : JSON.stringify(v); },
      delete: async (k) => { delete store[k]; }
    } };
    const base = FREE_CHAIN.map((c) => c.key);

    invalidateFreeOrder();
    const up = await moveFreeModel(env, base[1], -1);
    assert.equal(up.ok, true, JSON.stringify(up));
    assert.equal(up.order[0], base[1], "第二位上移后必须成为第一位");
    assert.equal(up.from, 2); assert.equal(up.to, 1);

    invalidateFreeOrder();
    const again = await moveFreeModel(env, base[1], 1);
    assert.equal(again.ok, true);
    assert.deepEqual(again.order, base, "移上去再移回来应回到代码顺序");

    invalidateFreeOrder();
    const atTop = await moveFreeModel(env, base[0], -1);
    assert.equal(atTop.ok, true);
    assert.equal(atTop.unchanged, true, "已经在第一位还点上移，不该写 KV 也不该报错");

    invalidateFreeOrder();
    const bad = await moveFreeModel(env, "不存在", -1);
    assert.equal(bad.ok, false);
    assert.equal(bad.code, "unknown_model_key");

    invalidateFreeOrder();
    const reset = await moveFreeModel(env, "", 0);
    assert.equal(reset.ok, true);
    assert.equal(reset.reset, true);
    assert.deepEqual(reset.order, base, "恢复默认必须等于代码顺序");
    assert.ok(!("dq:model_order_v1" in store), "恢复默认要把覆盖键删掉");

    const broken = { KV: { get: async () => { throw new Error("boom"); }, put: async () => { throw new Error("boom"); }, delete: async () => { throw new Error("boom"); } } };
    invalidateFreeOrder();
    const failed = await moveFreeModel(broken, base[0], 1);
    assert.equal(failed.ok, false, "KV 写不进去必须明确失败，不能假装改好了");
    assert.equal(failed.code, "kv_write_failed");

    invalidateFreeOrder();
    const noKv = await moveFreeModel({}, base[0], 1);
    assert.equal(noKv.ok, false);
    assert.equal(noKv.code, "kv_not_bound");
    invalidateFreeOrder();
  });

  await t("顺序覆盖进链：callModel 用的链第一位跟随 KV", async () => {
    const store = { "dq:model_order_v1": JSON.stringify(["modelscope-free", "workbuddy-flash"]) };
    const env = { KV: { get: async (k) => (k in store ? JSON.parse(store[k]) : null) } };
    invalidateFreeOrder();
    const chain = applyFreeOrder(buildChain({ WORKBUDDY_API_KEY: "k-0123456789abcdef", MODELSCOPE_API_KEY: "m-0123456789abcdef" }, { freeOnly: true }), await getFreeOrder(env));
    assert.equal(chain[0].key, "modelscope-free", "覆盖里排第一的必须真的排第一");
    assert.equal(chain[1].key, "workbuddy-flash");
    invalidateFreeOrder();
  });

  // ============================================================
  // 批量（榨干额度）链：Owner 准则 2026-11-17
  //   日常使用 hy4flash / qwork-auto 排最前；榨干额度排最后。
  //   批量先吃"有日额度、不用就作废"的池子（Workers AI neurons / 魔搭 2000 次 / OpenRouter 50 次）。
  // ============================================================
  await t("批量顺序：有日额度的池子在前，本机网关永远垫底，未登记通道不许插队", async () => {
    const keys = ["workbuddy-flash", "workbuddy-free", "qwen-gw-auto", "zhipu-free", "modelscope-free", "workersai-llama", "radeon-deepseek"];
    const sorted = applyDrainOrder(keys.map((k) => ({ key: k }))).map((c) => c.key);
    // 2026-11-21 实测重排：魔搭（当天过期魔粒）→ Workers AI（UTC 过期 neurons）→ 其他 → 本机网关。
    // zhipu 从第三降到靠后：生产压测频繁 http_429:1305（官方"平台过载"），不该占保高位。
    assert.deepEqual(sorted, ["modelscope-free", "workersai-llama", "zhipu-free", "radeon-deepseek", "workbuddy-flash", "workbuddy-free", "qwen-gw-auto"],
      "批量顺序必须是：当天过期额度池 → 无日额度池 → 本机网关");
    const unlisted = applyDrainOrder([{ key: "workbuddy-flash" }, { key: "future-new-model" }, { key: "workbuddy-free" }, { key: "qwen-gw-auto" }]).map((c) => c.key);
    assert.deepEqual(unlisted, ["future-new-model", "workbuddy-flash", "workbuddy-free", "qwen-gw-auto"],
      "没登记的新通道排在已登记批量位之后、本机网关之前——改名加名都不会插到本机网关前面");
    assert.equal(FREE_CHAIN[0].key, "zhipu-free", "Owner 2026-11-18 改定日常链第一位是智谱 GLM-4-Flash");
    assert.deepEqual(DRAIN_TAIL_KEYS, ["workbuddy-flash", "workbuddy-free", "qwen-gw-auto"], "准则落点：三条本机网关都在批量尾部");
  });

  await t("批量链强制 freeOnly，且已删的 NVIDIA / MiniMax 官方两档不许复活", async () => {
    // 2026-11-18 Owner 拍板删掉这两条：NVIDIA 的 Secret 从没配过，MiniMax 官方是付费档也没配 Key。
    // 这条测试留两个作用：① 真删干净了（防止只删档位不删 provider 又被人加回来）
    // ② freeOnly 仍是硬口径——将来谁再往小任务链塞付费档，这里就会红。
    assert.equal(SMALL_CHAIN.some((c) => c.key === "nvidia-minimax" || c.key === "minimax-official"), false,
      "NVIDIA NIM / MiniMax 官方两档已删，不该回到小任务链");
    assert.equal(applyDrainOrder(SMALL_CHAIN.concat(FREE_CHAIN)).some((c) => c.key === "nvidia-minimax"), false,
      "批量排班表里也不该再有它");
    const env = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", TENCENT_MINIMAX_API_KEY: "tencent-mm-test-key-01234567890" };
    const chain = buildChain(env, { role: "small", freeOnly: true, scenario: "drain" });
    assert.equal(chain.some((c) => c.tier === "paid"), false, "freeOnly 是硬口径，付费候选必须被滤掉");
    // 2026-11-21：批量场景按 DRAIN_ORDER 排（本机网关垫底），不是按小任务速度排。
    // 所以这里首个可用通道是 zhipu-free，而不是日常小任务链的 workersai-llama。
    assert.equal(chain[0].key, "zhipu-free", "没绑 AI 时批量链首个可用通道按额度顺序应是 zhipu-free");
    assert.equal(chain.some((c) => DRAIN_TAIL_KEYS.indexOf(c.key) >= 0 && chain.indexOf(c) < 3), false,
      "本机网关在批量链里必须垫底，不能排前三");
  });

  await t("Workers AI 走 env.AI 绑定：没绑定就过滤掉，绑定了就进批量链且排第一", async () => {
    const envNoAi = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890" };
    assert.equal(buildChain(envNoAi, { scenario: "drain" }).some((c) => c.key === "workersai-llama"), false,
      "没绑 AI 时 workersai-llama 必须被过滤，不能拼出 /chat/completions 这种残废 URL");
    const envAi = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", AI: { run: async () => ({}) } };
    const chain = buildChain(envAi, { scenario: "drain" });
    assert.equal(chain[0].key, "workersai-llama", "绑定了 AI，批量链第一就该是 10k neurons 那个池子");
  });

  await t("批量链调用真的会用 env.AI.run 并拿到 token（usage 优先，缺失才估算）", async () => {
    const runs = [];
    const env = {
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
      AI: { run: async (model, body) => { runs.push({ model, body }); return { choices: [{ message: { content: "好的" } }], usage: { prompt_tokens: 100, completion_tokens: 10 } }; } }
    };
    invalidateFreeOrder();
    const r = await callModel(env, { messages: [{ role: "user", content: "你好" }], scenario: "drain", task: "extract" });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.provider, "workersai");
    assert.equal(r.transport, "env.AI");
    assert.equal(r.prompt_tokens, 100);
    assert.equal(r.completion_tokens, 10);
    assert.equal(r.tokens_estimated, 0, "上游回了 usage 就必须用真值，不许估算");
    assert.equal(runs[0].model, "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
      "批量主力是 -fast 变体：输入 4,119 vs 13,778 neurons/1M，同样 10k 额度能多跑约 2.4 倍");
    assert.equal(runs[0].body.max_tokens, 700);
  });

  // 2026-11-18 部署后线上回读抓到的真问题：MODEL_ENV 是按 provider 生效的，
  // 同一端口挂两个档位时，第二条通道会打着第一条的模型名发请求（workbuddy-free 显示成 hy4flash）。
  // 这条测试把"钉住模型的通道不许被 provider 级 env 带跑"锁死。
  await t("同 provider 多档位：钉住模型的通道必须打自己的模型名", async () => {
    const env = {
      WORKBUDDY_API_KEY: "wb-test-key-0123456789",
      WORKBUDDY_MODEL: "hy4flash",
      MODELSCOPE_API_KEY: "ms-test-key-0123456789",
      MODELSCOPE_MODEL: "Qwen/Qwen3.8-Flash-Next"
    };
    const st = routerStatus(env, [], {});
    const byKey = (k) => st.order.find((x) => x.key === k);
    assert.equal(byKey("workbuddy-flash").model, "hy4flash", "日常第一档还是跟 WORKBUDDY_MODEL 走");
    assert.equal(byKey("workbuddy-free").model, "hy4flash-free", "永久免费档不许被 WORKBUDDY_MODEL 带跑");

    // 真发请求这一路也必须打自己的模型名：以前 provider 级 env 会把第二条带跑。
    invalidateFreeOrder();
    const sent = [];
    globalThis.fetch = async (url, init) => {
      sent.push(JSON.parse(init.body).model);
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } });
    };
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], prefer: "workbuddy-free", maxAttempts: 1 });
    assert.equal(r.attempts[0].key, "workbuddy-free");
    assert.equal(sent[0], "hy4flash-free", "实际发出去的模型名必须是永久免费档，实际发了 " + sent[0]);
    assert.equal(r.attempts[0].model, "hy4flash-free", "台账归属必须与真实发出的模型一致");

    // 魔搭平台的 MiniMax-M3 官方确认不可用（探针实测 400 "Model id : MiniMax/MiniMax-M3 , has no provider supported"），
    // 该档位已从小任务链删除：留着它，每次意图分类兜底都会白撞一个 400。
    assert.ok(!SMALL_CHAIN.some((c) => c.key === "modelscope-minimax-m3"), "死档不该再留在小任务链里");
    invalidateFreeOrder();
  });

  await t("上游没回 usage 时按字符估算，并标 tokens_estimated=1", async () => {
    const env = { ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890" };
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: "档案答案" } }] }), { status: 200, headers: { "content-type": "application/json" } });
    invalidateFreeOrder();
    const r = await callModel(env, { messages: [{ role: "user", content: "我的母亲叫什么名字" }], scenario: "drain", prefer: "zhipu-free" });
    assert.equal(r.ok, true);
    assert.equal(r.tokens_estimated, 1, "没回 usage 必须标估算，不能冒充供应商实际数据");
    assert.ok(r.prompt_tokens >= 8 && r.completion_tokens >= 4, "中文按 1 字 ≈ 1 token 估算，实际 " + r.prompt_tokens + "/" + r.completion_tokens);
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: "x" } }], usage: { prompt_tokens: 5, completion_tokens: 2 } }), { status: 200 });
    const r2 = await callModel(env, { messages: [{ role: "user", content: "hi" }], scenario: "drain", prefer: "zhipu-free" });
    assert.equal(r2.prompt_tokens, 5);
    assert.equal(r2.tokens_estimated, 0);
  });

  await t("maxAttempts 压链长：只试 2 个通道就停，并如实报 capped 与未试数量", async () => {
    const env = {
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
      SILICONFLOW_API_KEY: "silicon-test-key-012345678901234567890",
      MODELSCOPE_API_KEY: "modelscope-test-key-012345678901234567890"
    };
    let fetches = 0;
    globalThis.fetch = async () => { fetches++; throw new Error("boom"); };
    invalidateFreeOrder();
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], scenario: "drain", maxAttempts: 2 });
    assert.equal(r.ok, false);
    assert.equal(r.attempts.length, 2, "必须恰好试 2 个通道就停，实际 " + r.attempts.length);
    assert.equal(fetches, 2, "上游 fetch 也只能有 2 次");
    assert.equal(r.capped, true, "被截断必须如实上报");
    assert.equal(r.channels_untried, 1, "没试过的通道要留数");
    globalThis.fetch = async () => { throw new Error("boom"); };
    const full = await callModel(env, { messages: [{ role: "user", content: "hi" }], scenario: "drain" });
    assert.equal(full.attempts.length, 3, "不限 attempts 时全链跑满");
    assert.equal(full.capped, false);
  });

  await t("点对点探针能打到小任务链专属通道，默认体检不去打", async () => {
    const env = {
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
      TENCENT_MIMO_API_KEY: "tencent-test-key-0123456789012345"
    };
    const hits = [];
    globalThis.fetch = async (url, init) => {
      hits.push({ url: String(url), model: JSON.parse(init.body).model });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    };
    // 2026-11-18：小任务链只留智谱一条；腾讯 hy4-flash 因太慢（28.9s）已从小任务链移除。
    const one = await probeProviders(env, "key:zhipu-small");
    assert.equal(one.length, 1, "点对点应该只命中智谱小任务这一条，实际 " + one.length);
    assert.equal(one[0].configured, true, "配了 ZHIPU_API_KEY 就该探到小任务链的 zhipu-small");
    assert.equal(hits.length, 1);
    // 腾讯小任务档、NVIDIA / MiniMax 官方两档都要探不到——不能留僵尸配置让人以为能用
    assert.equal((await probeProviders(env, "key:tencent-hy4-flash-small")).length, 0, "腾讯 hy4-flash 小任务档已删，不该探到");
    assert.equal((await probeProviders(env, "provider:tencent_mm")).length, 0, "tencent_mm 专属通道已删，不该探到");
    assert.equal((await probeProviders(env, "provider:nvidia")).length, 0, "NVIDIA 这条应该已经从代码里消失");
    assert.equal((await probeProviders(env, "key:minimax-official")).length, 0, "MiniMax 官方这条应该已经从代码里消失");
    // 默认体检（scope=free）只打 FREE_CHAIN + GENERAL_CHAIN，不打 SMALL_CHAIN、更不打付费档。
    hits.length = 0;
    const def = await probeProviders(env);
    assert.ok(!def.some((r) => r.key === "zhipu-small"), "默认体检不该探小任务链的 zhipu-small");
    assert.ok(def.some((r) => r.key === "tencent-mimo-free"), "默认体检该探 FREE_CHAIN 里的 tencent-mimo-free");
    assert.equal(def.filter((r) => r.model && paidModels.has(r.model)).length, 0);
  });

} finally {
  globalThis.fetch = realFetch;
}

console.log("ai-provider: " + n + " tests passed");
