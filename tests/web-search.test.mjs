// 单元测试：联网检索模块 web-search.js。
// 全部用桩 fetch，不发真实网络请求、不花 Tavily credit。
// 覆盖：三通道成功/超时/降级、dedupe 去 hash 与末尾斜杠、searchContext/webCites、
//       KV 缓存命中、日额度 30 封顶、searchProbe 结构。
import assert from "node:assert/strict";
import {
  normQuery, hostOf, dedupeResults, webSearch, searchContext, webCites,
  searchProbe, SEARCH_DAILY_CREDITS
} from "../src/web-search.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const realFetch = globalThis.fetch;
const jr = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const abortErr = () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; };
function makeKV(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    store,
    async get(k, type) {
      let v = store.has(k) ? store.get(k) : null;
      if (type === "json" && typeof v === "string") { try { return JSON.parse(v); } catch { return null; } }
      return v;
    },
    async put(k, v) { store.set(k, v); }
  };
}
const dayKey = "ws:credit:" + new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const withFetch = async (handler, fn) => {
  globalThis.fetch = handler;
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
};

try {
  await t("normQuery 合并空白、去两端、截 200 字", () => {
    assert.equal(normQuery("  Nintendo   Switch\t iOS  "), "Nintendo Switch iOS");
    assert.equal(normQuery(""), "");
    assert.equal(normQuery("x".repeat(300)).length, 200);
  });

  await t("hostOf 去 www 前缀", () => {
    assert.equal(hostOf("https://www.example.com/a"), "example.com");
    assert.equal(hostOf("not a url"), "");
  });

  await t("dedupeResults 去 hash 与末尾斜杠、丢无效 URL", () => {
    const r = dedupeResults([
      { title: "A", url: "https://a.com/x#one", snippet: "a" },
      { title: "B", url: "https://a.com/x/", snippet: "b" },
      { title: "C", url: "https://b.com/y", snippet: "<b>c</b>&amp;d" },
      { title: "bad", url: "not a url", snippet: "x" }
    ]);
    assert.equal(r.length, 2, JSON.stringify(r));
    assert.equal(r[0].url, "https://a.com/x");
    assert.equal(r[1].url, "https://b.com/y");
    assert.equal(r[1].snippet, "c&d");
  });

  await t("searchContext 带编号与 URL，webCites 带 host", () => {
    const ctx = searchContext([{ title: "T", url: "https://x.com/a", snippet: "S" }]);
    assert.ok(ctx.includes("【外部资料1｜T｜https://x.com/a】"), ctx);
    assert.ok(ctx.includes("S"), ctx);
    assert.equal(searchContext([]), "");
    const cites = webCites([{ title: "T", url: "https://www.x.com/a" }]);
    assert.deepEqual(cites, [{ title: "T", where: "x.com", url: "https://www.x.com/a" }]);
  });

  await t("Tavily 有 key 时走 Tavily、记 credit、结果去 hash", async () => {
    let tavilyCalls = 0;
    await withFetch(async (url) => {
      if (String(url).includes("api.tavily.com")) {
        tavilyCalls++;
        return jr({ results: [{ title: "Fit", url: "https://fit.com/game#frag", content: "移植片段" }], usage: { credits: 1 } });
      }
      throw new Error("unexpected channel");
    }, async () => {
      const kv = makeKV();
      const r = await webSearch({ TAVILY_API_KEY: "k", KV: kv }, "switch ios 移植");
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.provider, "tavily");
      assert.equal(r.results[0].url, "https://fit.com/game");
      assert.equal(r.credits, 1);
      assert.equal(Number(kv.store.get(dayKey)), 1);
    });
    assert.equal(tavilyCalls, 1);
  });

  await t("无 key 时降级到 ddg-ia + wikipedia 并发", async () => {
    await withFetch(async (url) => {
      const u = String(url);
      if (u.includes("api.duckduckgo.com")) {
        return jr({ Heading: "Switch", AbstractText: "摘要文字", AbstractURL: "https://en.wikipedia.org/wiki/Switch" });
      }
      if (u.includes("wikipedia.org")) {
        return jr({ query: { pages: { "12": { title: "iOS", extract: "苹果移动系统" } } } });
      }
      throw new Error("unexpected channel: " + u);
    }, async () => {
      const r = await webSearch({}, "switch ios");
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.equal(r.provider, "ddg-ia+wikipedia");
      assert.equal(r.tried.length, 3, JSON.stringify(r.tried));
      assert.ok(r.results.length >= 2);
    });
  });

  await t("三通道全失败返回 all_channels_failed，不编造结果", async () => {
    await withFetch(async () => jr({}, 500), async () => {
      const r = await webSearch({}, "none");
      assert.equal(r.ok, false);
      assert.equal(r.code, "all_channels_failed");
      assert.equal(r.results.length, 0);
    });
  });

  await t("超时通道如实记 code=timeout", async () => {
    await withFetch(async () => abortErr(), async () => {
      const r = await webSearch({}, "timeout query");
      assert.equal(r.ok, false);
      const codes = r.tried.map((x) => x.code);
      assert.ok(codes.includes("timeout"), JSON.stringify(codes));
    });
  });

  await t("KV 缓存命中直接返回、不发请求、credits=0", async () => {
    let calls = 0;
    const cached = { provider: "tavily", results: [{ title: "C", url: "https://c.com/a", snippet: "cached" }] };
    const kv = makeKV();
    // 先算出 cacheKey：同 webSearch 内部一致（sha256 前 32 位）
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cached q"));
    const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
    kv.store.set("ws:" + hex.slice(0, 32), JSON.stringify(cached));
    await withFetch(async () => { calls++; throw new Error("should not fetch"); }, async () => {
      const r = await webSearch({ KV: kv }, "cached q");
      assert.equal(r.ok, true);
      assert.equal(r.cached, true);
      assert.equal(r.credits, 0);
    });
    assert.equal(calls, 0);
  });

  await t("日额度 30 封顶后不再走 Tavily（返回 daily_budget）", async () => {
    let tavilyCalls = 0;
    await withFetch(async (url) => {
      const u = String(url);
      if (u.includes("api.tavily.com")) { tavilyCalls++; return jr({ results: [] }); }
      if (u.includes("api.duckduckgo.com")) return jr({ Heading: "S", AbstractText: "fallback", AbstractURL: "https://en.wikipedia.org/wiki/S" });
      if (u.includes("wikipedia.org")) return jr({ query: { pages: {} } });
      throw new Error("unexpected");
    }, async () => {
      const kv = makeKV({ [dayKey]: String(SEARCH_DAILY_CREDITS) });
      const r = await webSearch({ TAVILY_API_KEY: "k", KV: kv }, "over budget");
      assert.equal(r.tried[0].provider, "tavily");
      assert.equal(r.tried[0].code, "daily_budget", JSON.stringify(r.tried));
      assert.equal(r.credits_today, SEARCH_DAILY_CREDITS);
    });
    assert.equal(tavilyCalls, 0);
  });

  await t("searchProbe 三通道各打一次、返回完整结构与 note", async () => {
    const providers = [];
    await withFetch(async (url) => {
      const u = String(url);
      let p = "unknown";
      if (u.includes("api.tavily.com")) { p = "tavily"; return jr({ results: [{ title: "T", url: "https://t.com/a", content: "s" }], usage: { credits: 1 } }); }
      if (u.includes("api.duckduckgo.com")) { p = "ddg-ia"; return jr({ AbstractText: "a", AbstractURL: "https://d.com/a" }); }
      if (u.includes("wikipedia.org")) { p = "wikipedia"; return jr({ query: { pages: { "1": { title: "W", extract: "w" } } } }); }
      providers.push(p);
      throw new Error("unexpected");
    }, async () => {
      const r = await searchProbe({ TAVILY_API_KEY: "k" }, "probe q");
      assert.equal(r.ok, true);
      assert.equal(r.query, "probe q");
      assert.equal(r.channels.length, 3);
      assert.deepEqual(r.channels.map((c) => c.provider), ["tavily", "ddg-ia", "wikipedia"]);
      assert.equal(r.channels[0].n, 1);
      assert.equal(r.tavily_key_configured, true);
      assert.equal(r.credits_cap, SEARCH_DAILY_CREDITS);
      assert.ok(typeof r.note === "string" && r.note.length > 0);
    });
  });

  console.log("web-search: " + n + " 项通过");
} finally {
  globalThis.fetch = realFetch;
}
