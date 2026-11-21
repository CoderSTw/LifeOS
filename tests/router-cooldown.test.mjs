// 单元测试：通道健康度记忆（冷却）。
// 来源：2026-11-18 把本机「统一智能网关」的降级思路搬进 LifeOS 路由。
// 只借思路、不借最后一档——智能网关兜底是 WorkBuddy 积分档（扣积分），
// LifeOS 的硬规则是"免费失败就暂缓，绝不回落付费"，所以这里只做"失败记住、下一轮跳过"。
// 全部用桩 fetch 与内存 KV，不发真实请求、不产生费用。
import assert from "node:assert/strict";
import {
  callModel, routerStatus, cooldownMsFrom, orderWithCooldown,
  readCooldowns, saveCooldowns, invalidateCooldowns, COOLDOWN_KEY, FREE_ORDER_KEY,
  getFreeOrder, invalidateFreeOrder
} from "../src/model-router.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const realFetch = globalThis.fetch;

function memKv() {
  const store = new Map();
  return {
    store,
    KV: {
      get: async (k, type) => {
        if (!store.has(k)) return null;
        const v = store.get(k);
        return type === "json" ? JSON.parse(v) : v;
      },
      put: async (k, v) => { store.set(k, v); },
      delete: async (k) => { store.delete(k); }
    }
  };
}

try {
  await t("冷却时长来自证据：官方 reset at UTC+8 > Retry-After > 档位默认", () => {
    const now = Date.parse("2026-11-18T02:00:00Z");   // 北京 10:00
    // WorkBuddy 的 429 会把确切重置时刻写在报错里（2026-11-18 线上抓到的那条）
    const ms1 = cooldownMsFrom("http_429:6004", "quota exhausted, reset at 2026-11-18 10:17:06 UTC+8", 0, now);
    assert.equal(ms1, 17 * 60 * 1000 + 6000, "要精确到官方给的那一刻，不是拍脑袋 10 分钟");
    // 报错里的重置时刻已经过去 → 不冷却，下一轮立刻重试
    assert.equal(cooldownMsFrom("http_429:6004", "reset at 2026-11-18 09:00:00 UTC+8", 0, now), 0);
    // 没有 reset at 但有 Retry-After
    assert.equal(cooldownMsFrom("http_429", "slow down", 90, now), 90000);
    // 都没有 → 429 十分钟、5xx / 超时五分钟
    assert.equal(cooldownMsFrom("http_429", "", 0, now), 10 * 60 * 1000);
    assert.equal(cooldownMsFrom("http_502:channel_unavailable", "", 0, now), 5 * 60 * 1000);
    assert.equal(cooldownMsFrom("timeout", "", 0, now), 5 * 60 * 1000);
    // 4xx 是请求/配置问题，冷却治不了；空输出是模型质量问题，也不算通道故障
    assert.equal(cooldownMsFrom("http_400", "", 0, now), 0);
    assert.equal(cooldownMsFrom("http_401", "", 0, now), 0);
    assert.equal(cooldownMsFrom("empty_content", "", 0, now), 0);
    // 2026-11-21：本机 subrequest / CPU 预算错误不是上游故障，绝不冷却任何通道。
    // 实测台曾因此把 8 条好通道冷却 5 分钟，后续测量全作废。
    assert.equal(cooldownMsFrom("network:Error: Too many subrequests by single Worker invocation", "Too many subrequests by single Worker invocation", 0, now), 0);
    assert.equal(cooldownMsFrom("network:Error: CPU time limit exceeded", "CPU time limit exceeded", 0, now), 0);
    // 一个写错的重置时间不许把通道锁一整天
    assert.equal(cooldownMsFrom("http_429", "reset at 2026-11-25 10:00:00 UTC+8", 0, now), 6 * 60 * 60 * 1000);
  });

  await t("冷却只挪到链尾不删候选；全部冷却时退回原顺序，不许把整池判死", () => {
    const now = Date.parse("2026-11-18T02:00:00Z");
    const list = [{ key: "a" }, { key: "b" }, { key: "c" }];
    const one = orderWithCooldown(list, { a: now + 60000 }, now);
    assert.deepEqual(one.chain.map((x) => x.key), ["b", "c", "a"]);
    assert.deepEqual(one.cooled_keys, ["a"]);
    const all = orderWithCooldown(list, { a: now + 60000, b: now + 60000, c: now + 60000 }, now);
    assert.deepEqual(all.chain.map((x) => x.key), ["a", "b", "c"], "全冷却时仍是这三条，按原顺序兜底");
    const stale = orderWithCooldown(list, { a: now - 1000 }, now);
    assert.deepEqual(stale.chain.map((x) => x.key), ["a", "b", "c"]);
    assert.deepEqual(stale.cooled_keys, []);
  });

  await t("冷却写进 KV、过期自动清；清空后删键，不留脏记录", async () => {
    const { KV, store } = memKv();
    invalidateCooldowns();
    const now = Date.now();
    await saveCooldowns({ KV }, { "zhipu-free": now + 60000, "openrouter-free": now - 1000 });
    const back = await readCooldowns({ KV }, 0);
    assert.deepEqual(Object.keys(back), ["zhipu-free"], "只留还在未来的那一条");
    assert.ok(JSON.parse(store.get(COOLDOWN_KEY))["zhipu-free"] > now);
    await saveCooldowns({ KV }, {});
    assert.equal(store.has(COOLDOWN_KEY), false, "冷却清空后键必须删掉，否则面板会一直显示冷却");
    invalidateCooldowns();
  });

  await t("线上同款场景：hy4 429 之后，下一轮真的不再先打它", async () => {
    const { KV } = memKv();
    const env = {
      KV,
      WORKBUDDY_API_KEY: "wb-test-key-0123456789",
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890"
    };
    // 2026-11-18 起默认第一位是智谱；这里用面板自定义顺序把 workbuddy-flash 放回首位，
    // 保留本测试原意（验证"429 后下一轮不再先打它"），不受默认顺序调整影响。
    await KV.put(FREE_ORDER_KEY, JSON.stringify(["workbuddy-flash", "zhipu-free", "qwen-gw-auto", "workbuddy-free"]));
    invalidateFreeOrder();
    invalidateCooldowns();
    const hits = [];
    globalThis.fetch = async (url) => {
      const u = String(url);
      hits.push(u);
      if (u.includes("57891") || u.includes("gw-wb")) {
        // 模拟 WorkBuddy 429：报错里带着确切重置时刻（未来 5 分钟）
        const t0 = new Date(Date.now() + 5 * 60 * 1000);
        const bj = new Date(t0.getTime() + 8 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
        return new Response(
          JSON.stringify({ error: { code: "6004", message: "quota exhausted, reset at " + bj + " UTC+8" } }),
          { status: 429, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const r1 = await callModel(env, { messages: [{ role: "user", content: "hi" }], maxAttempts: 3, task: "chat" });
    assert.equal(r1.ok, true, "hy4 429 之后应降级成功：" + JSON.stringify(r1.attempts));
    assert.equal(r1.attempts[0].key, "workbuddy-flash", "第一轮它还是第一个被试的");
    assert.ok(String(r1.attempts[0].code).startsWith("http_429"));
    // cooled 是"本轮开始时已在冷却"的名单，第一轮当然还是空的；要看的是它有没有被记进 KV。
    const after1 = await readCooldowns(env, 0);
    assert.ok(after1["workbuddy-flash"] > Date.now(), "429 之后它必须被写进冷却，实际 " + JSON.stringify(after1));

    const before = hits.length;
    const r2 = await callModel(env, { messages: [{ role: "user", content: "hi" }], maxAttempts: 3, task: "chat" });
    assert.equal(r2.ok, true);
    assert.notEqual(r2.attempts[0].key, "workbuddy-flash", "第二轮不许再从冷却中的 hy4 开始");
    assert.ok(!hits.slice(before).some((u) => u.includes("57891") || u.includes("gw-wb")), "冷却期内一次都不该再打它");
    invalidateFreeOrder();
    invalidateCooldowns();
  });

  await t("冷却中的通道一旦被试成功，立刻销账（上游恢复不必等冷却到点）", async () => {
    const { KV } = memKv();
    const env = { KV, ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890" };
    invalidateFreeOrder();
    invalidateCooldowns();
    // 先把 zhipu-free 放进冷却，再让上游一切正常：它排在链尾但依然会被试到
    await saveCooldowns(env, { "zhipu-free": Date.now() + 30 * 60 * 1000 });
    globalThis.fetch = async () => new Response(
      JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], maxAttempts: 3, prefer: "zhipu-free" });
    assert.equal(r.ok, true);
    const left = await readCooldowns(env, 0);
    assert.equal(left["zhipu-free"], undefined, "成功一次就该销账");
    invalidateFreeOrder();
    invalidateCooldowns();
  });

  await t("pinProvider：钉死魔搭时一条都不许落到别的池子（夜间榨干的硬约束）", async () => {
    const { KV } = memKv();
    const env = {
      KV,
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
      MODELSCOPE_API_KEY: "ms-test-key-0123456789012345678901234567890",
      AI: { run: async () => { throw new Error("钉死模式下绝不该碰 Workers AI"); } }
    };
    invalidateFreeOrder();
    invalidateCooldowns();
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    const r = await callModel(env, {
      messages: [{ role: "user", content: "hi" }], pinProvider: "modelscope",
      freeOnly: true, task: "ms_quota_drain"
    });
    assert.equal(r.ok, true);
    assert.equal(r.attempts.length, 1, "钉死时链上只该有一条：" + JSON.stringify(r.attempts));
    assert.equal(r.attempts[0].key, "modelscope-free");
    assert.equal(r.provider, "modelscope");
    assert.ok(urls.every((u) => /modelscope/i.test(u)), "不该出现别的域名：" + urls.join(","));
    invalidateFreeOrder();
    invalidateCooldowns();
  });

  await t("pinProvider：没配这个 provider 就如实回 pinned_unavailable，一次请求都不发", async () => {
    const { KV } = memKv();
    const env = { KV, ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890" };
    invalidateFreeOrder(); invalidateCooldowns();
    let hits = 0;
    globalThis.fetch = async () => { hits++; return new Response("{}", { status: 200 }); };
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], pinProvider: "modelscope", freeOnly: true });
    assert.equal(r.ok, false);
    assert.equal(r.code, "pinned_unavailable");
    assert.equal(hits, 0, "钉不到目标就不该退回去烧别的池子");
    invalidateFreeOrder(); invalidateCooldowns();
  });

  await t("pinProvider：目标在冷却中就不回请求，如实回 pinned_cooling（不再空等 40 秒）", async () => {
    const { KV } = memKv();
    const env = {
      KV,
      ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
      MODELSCOPE_API_KEY: "ms-test-key-0123456789012345678901234567890"
    };
    invalidateFreeOrder(); invalidateCooldowns();
    await saveCooldowns(env, { "modelscope-free": Date.now() + 10 * 60 * 1000 });
    let msHits = 0, otherHits = 0;
    globalThis.fetch = async (url) => {
      if (/modelscope/i.test(String(url))) msHits++; else otherHits++;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], pinProvider: "modelscope", freeOnly: true });
    assert.equal(r.ok, false);
    assert.equal(r.code, "pinned_cooling", "钉死模式下冷却必须被尊重：以前越过去照试，上游不回就是每轮空等 40 秒");
    assert.equal(msHits, 0, "冷却中一次都不该发上游请求");
    assert.equal(otherHits, 0, "目标之外一条都不许试");
    assert.ok(r.cooling_until, "要告诉他什么时候会再探一次");
    invalidateFreeOrder(); invalidateCooldowns();
  });

  await t("pinProvider：冷却一过就必须又真打出去，不能永久判死一个池子", async () => {
    const { KV } = memKv();
    const env = {
      KV,
      MODELSCOPE_API_KEY: "ms-test-key-0123456789012345678901234567890"
    };
    invalidateFreeOrder(); invalidateCooldowns();
    let hits = 0;
    globalThis.fetch = async () => {
      hits++;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };
    // 已经过期的冷却记录不该继续挡住探测
    await saveCooldowns(env, { "modelscope-free": Date.now() - 1000 });
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], pinProvider: "modelscope", freeOnly: true });
    assert.equal(r.ok, true, "过期的冷却不该继续拦：" + JSON.stringify(r));
    assert.equal(hits, 1);
    invalidateFreeOrder(); invalidateCooldowns();
  });

  await t("批量链也吃冷却：榨额度时不会反复撞同一个 429", async () => {
    const { KV } = memKv();
    const env = { KV, ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890", AI: { run: async () => ({ response: "好" }) } };
    invalidateFreeOrder();
    invalidateCooldowns();
    // 手动把批量第一位的 Workers AI 标记为冷却：它应该被挪到链尾
    await saveCooldowns(env, { "workersai-llama": Date.now() + 10 * 60 * 1000 });
    let aiCalls = 0;
    env.AI = { run: async () => { aiCalls++; return { response: "好" }; } };
    globalThis.fetch = async () => new Response(
      JSON.stringify({ choices: [{ message: { content: "好" } }], usage: { prompt_tokens: 2, completion_tokens: 1 } }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
    const r = await callModel(env, { messages: [{ role: "user", content: "hi" }], scenario: "drain", maxAttempts: 2, task: "extract" });
    assert.equal(r.ok, true);
    assert.notEqual(r.attempts[0].key, "workersai-llama", "冷却中的批量首位要先让开");
    assert.equal(aiCalls, 0, "冷却期内一次都不该再打 Workers AI");
    invalidateFreeOrder();
    invalidateCooldowns();
  });

  await t("路由自检把冷却名单与截止时刻如实回给面板", async () => {
    const until = Date.now() + 20 * 60 * 1000;
    const st = routerStatus({ ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890" }, [],
      { "zhipu-free": until, "stale-key": Date.now() - 1000 });
    assert.ok(st.cooling["zhipu-free"], "冷却中的通道必须出现在 cooling 里");
    assert.equal(st.cooling["stale-key"], undefined, "过期记录不许出现在名单里");
    const row = st.order.find((x) => x.key === "zhipu-free");
    assert.equal(row.cooling_until, until, "顺序表每行也要带截止时刻，面板才能写清为什么不是它先答");
    assert.equal(st.order.find((x) => x.key === "modelscope-free").cooling_until, null);
  });
} finally {
  globalThis.fetch = realFetch;
  invalidateCooldowns();
  invalidateFreeOrder();
}

console.log("router-cooldown: " + n + " tests passed");
