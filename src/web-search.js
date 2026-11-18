// ================================================================
// 联网检索（AI 详答模式专用）
//
// 为什么单列一个模块：档案检索（retrieveForChat）查的是他自己的库，这里查的是外部世界，
// 两者的证据等级完全不同——外部资料必须带 URL 回查，且不进小抄/事实账本。
//
// 通道顺序 = 质量优先、零密钥兜底：
//   1) tavily    配了 TAVILY_API_KEY 才走。官方免费档 1000 credits/月、无需信用卡，
//                basic 深度 1 credit/次，返回正文片段（不只是标题），最适合喂模型。
//   2) ddg-ia    DuckDuckGo Instant Answer，零 key。只有百科摘要 + 相关条目，
//                清单类问题（"有哪些"）覆盖很弱，只当兜底。
//   3) wikipedia 零 key，中文站优先、无结果再英文站。同样只覆盖百科条目。
//
// 2026-11-18 本机实测废掉的通道，刻意不写进代码（免得以后有人以为能用）：
//   html.duckduckgo.com / lite.duckduckgo.com → HTTP 202 anomaly challenge，0 条结果
//   www.bing.com/search 抓 HTML              → HTTP 200 但结果与查询无关
//                                              （问 Switch 移植 iOS，返回東莞跨境巴士）
//   s.jina.ai 匿名                            → 401 "bad IP reputation"，必须带 key
// 本机 IP 与 Cloudflare 出口 IP 行为不同，所以每条通道都要用 /api/ai/search-probe
// 在生产再取一次证，不能拿本机结果当线上结论。
//
// 硬约束：只用免费通道；任何一条失败都如实返回 code，绝不静默编造结果。
// ================================================================

const TAVILY_BASE = "https://api.tavily.com";
const DDG_IA_BASE = "https://api.duckduckgo.com/";
const WIKI_UA = "LifeOS-Search/1.0 (personal archive assistant; +https://lifeos-mvp.wanglei-lifeos.workers.dev)";

export const SEARCH_TIMEOUT_MS = 9000;
export const SEARCH_CACHE_TTL = 6 * 3600;      // 同一问句 6 小时内复用，省 credit 也省子请求
export const SEARCH_MAX_RESULTS = 6;
const SNIPPET_MAX = 700;                        // 每条资料正文上限：6 条 × 700 字 ≈ 4200 字上下文
// Tavily 免费档 1000 credits/月 ≈ 33/天。这里自守 30/天：超了就自动退回零密钥通道，
// 而不是把额度烧穿后等他月底发现搜不动了（他不用翻控制台，系统自己让路）。
export const SEARCH_DAILY_CREDITS = 30;

function budgetDay() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);   // Asia/Shanghai 日界
}

export function normQuery(q) {
  return String(q || "").replace(/\s+/g, " ").trim().slice(0, 200);
}

function stripTags(s) {
  return String(s || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
}

export function hostOf(url) {
  try { return new URL(String(url)).hostname.replace(/^www\./, ""); } catch { return ""; }
}

function cleanUrl(url) {
  const s = String(url || "").trim();
  if (!/^https?:\/\//i.test(s)) return "";
  return s.split("#")[0].replace(/\/$/, "");
}

// 去重按 URL（忽略 hash 与末尾斜杠）：两个通道经常给同一篇维基/同一篇百科。
export function dedupeResults(list) {
  const seen = new Set();
  const out = [];
  for (const r of list || []) {
    const url = cleanUrl(r && r.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      title: stripTags(r.title).slice(0, 160) || hostOf(url),
      url,
      snippet: stripTags(r.snippet).slice(0, SNIPPET_MAX)
    });
  }
  return out;
}

async function getJson(url, init, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || SEARCH_TIMEOUT_MS);
  const t0 = Date.now();
  try {
    const res = await fetch(url, Object.assign({ signal: ctrl.signal }, init || {}));
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { data = null; }
    return { status: res.status, ok: res.ok, data, text, ms: Date.now() - t0 };
  } catch (e) {
    const aborted = String((e && e.name) || "") === "AbortError";
    return { status: 0, ok: false, data: null, text: "", ms: Date.now() - t0, code: aborted ? "timeout" : "network_error", detail: String(e).slice(0, 120) };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- 通道 1：Tavily（有 key 才走） ----------
// 请求/响应字段按官方 OpenAPI（docs.tavily.com/documentation/api-reference/endpoint/search）：
// POST /search，Bearer 鉴权，basic=1 credit、advanced=2；错误码 401/429/432/434 各有含义。
async function tavily(env, q) {
  const key = String((env && env.TAVILY_API_KEY) || "").trim();
  if (!key) return { provider: "tavily", ok: false, code: "no_key", ms: 0, results: [] };
  const r = await getJson(TAVILY_BASE + "/search", {
    method: "POST",
    headers: { "authorization": "Bearer " + key, "content-type": "application/json" },
    body: JSON.stringify({
      query: q, search_depth: "basic", max_results: 5, chunks_per_source: 2,
      include_answer: false, include_raw_content: false, include_usage: true
    })
  }, SEARCH_TIMEOUT_MS);
  if (r.code) return { provider: "tavily", ok: false, code: r.code, ms: r.ms, results: [], detail: r.detail };
  if (!r.ok) {
    const code = r.status === 401 ? "bad_key"
      : r.status === 429 ? "rate_limited"
      : r.status === 432 || r.status === 433 ? "plan_limit"
      : r.status === 434 ? "capacity"
      : "http_" + r.status;
    return { provider: "tavily", ok: false, code, ms: r.ms, results: [], detail: String(r.text || "").slice(0, 160) };
  }
  const rows = (r.data && Array.isArray(r.data.results)) ? r.data.results : [];
  const results = dedupeResults(rows.map((x) => ({ title: x.title, url: x.url, snippet: x.content })));
  return {
    provider: "tavily", ok: results.length > 0, code: results.length ? null : "empty",
    ms: r.ms, results, credits: Number((r.data && r.data.usage && r.data.usage.credits) || 0) || 0
  };
}

// ---------- 通道 2：DuckDuckGo Instant Answer（零 key） ----------
// 实测：HTTP 202 但 body 是有效 JSON（Abstract 888 字 + 9 条 RelatedTopics），
// 所以这里按"能不能解析出内容"判定，不按状态码一刀切。
async function ddgIA(env, q) {
  const url = DDG_IA_BASE + "?q=" + encodeURIComponent(q) + "&format=json&no_html=1&skip_disambig=1";
  const r = await getJson(url, { headers: { "accept": "application/json" } }, SEARCH_TIMEOUT_MS);
  if (r.code) return { provider: "ddg-ia", ok: false, code: r.code, ms: r.ms, results: [], detail: r.detail };
  const d = r.data;
  if (!d) return { provider: "ddg-ia", ok: false, code: r.ok ? "not_json" : "http_" + r.status, ms: r.ms, results: [] };
  const rows = [];
  const abstract = String(d.AbstractText || d.Abstract || "").trim();
  if (abstract && d.AbstractURL) rows.push({ title: d.Heading || q, url: d.AbstractURL, snippet: abstract });
  const answer = String(d.Answer || "").trim();
  if (answer) rows.push({ title: (d.Heading || q) + " · 直接答案", url: d.AbstractURL || d.DefinitionURL || "https://duckduckgo.com/?q=" + encodeURIComponent(q), snippet: answer });
  for (const t of (Array.isArray(d.RelatedTopics) ? d.RelatedTopics : [])) {
    if (rows.length >= 5) break;
    if (t && t.Text && t.FirstURL) rows.push({ title: String(t.Text).split(" - ")[0].slice(0, 120), url: t.FirstURL, snippet: t.Text });
    // 分组条目（Topics 嵌套）只取第一层，避免把子请求和上下文撑爆
    if (t && Array.isArray(t.Topics)) {
      for (const s of t.Topics) {
        if (rows.length >= 5) break;
        if (s && s.Text && s.FirstURL) rows.push({ title: String(s.Text).split(" - ")[0].slice(0, 120), url: s.FirstURL, snippet: s.Text });
      }
    }
  }
  const results = dedupeResults(rows);
  return { provider: "ddg-ia", ok: results.length > 0, code: results.length ? null : "empty", ms: r.ms, results };
}

// ---------- 通道 3：Wikipedia（零 key，中文站优先） ----------
// 一次请求同时拿搜索命中与正文导言（generator=search + prop=extracts），
// 不为了 3 条结果发 4 个子请求——免费档单请求子请求上限约 50，要省着用。
async function wikiOnce(lang, q) {
  const url = "https://" + lang + ".wikipedia.org/w/api.php?action=query&generator=search&gsrsearch="
    + encodeURIComponent(q) + "&gsrlimit=3&prop=extracts&exintro=1&explaintext=1&exlimit=3&format=json";
  const r = await getJson(url, { headers: { "accept": "application/json", "user-agent": WIKI_UA } }, SEARCH_TIMEOUT_MS);
  if (r.code) return { ok: false, code: r.code, ms: r.ms, results: [], detail: r.detail };
  const pages = r.data && r.data.query && r.data.query.pages;
  if (!pages) return { ok: false, code: r.ok ? "empty" : "http_" + r.status, ms: r.ms, results: [] };
  const rows = Object.keys(pages).map((k) => {
    const p = pages[k] || {};
    return {
      title: p.title || "",
      url: "https://" + lang + ".wikipedia.org/wiki/" + encodeURIComponent(String(p.title || "").replace(/ /g, "_")),
      snippet: p.extract || ""
    };
  }).filter((x) => x.title && x.snippet);
  return { ok: rows.length > 0, code: rows.length ? null : "empty", ms: r.ms, results: dedupeResults(rows) };
}

async function wikipedia(env, q) {
  const zh = await wikiOnce("zh", q);
  if (zh.ok) return Object.assign({ provider: "wikipedia" }, zh);
  const en = await wikiOnce("en", q);
  return {
    provider: "wikipedia", ok: en.ok, code: en.ok ? null : (zh.code || en.code),
    ms: zh.ms + en.ms, results: en.results || [], detail: en.detail || zh.detail
  };
}

async function cacheKey(q) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(q));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return "ws:" + hex.slice(0, 32);
}

// 主入口：返回统一结构，失败也返回 tried 明细，便于线上取证与 UI 如实标注。
export async function webSearch(env, query, opts) {
  const o = opts || {};
  const q = normQuery(query);
  if (!q) return { ok: false, code: "empty_query", provider: "", results: [], tried: [], ms: 0 };
  const t0 = Date.now();
  const key = await cacheKey(q);
  if (!o.noCache && env && env.KV) {
    try {
      const hit = await env.KV.get(key, "json");
      if (hit && Array.isArray(hit.results) && hit.results.length) {
        return { ok: true, provider: hit.provider || "", results: hit.results, credits: 0, cached: true, ms: Date.now() - t0, tried: [] };
      }
    } catch { /* 缓存读不到就当没有，不影响回答 */ }
  }

  const tried = [];
  let results = [], provider = "", credits = 0;
  const dayKey = "ws:credit:" + budgetDay();
  let spent = 0;
  if (env && env.KV) {
    try { spent = Number(await env.KV.get(dayKey)) || 0; } catch { /* 读不到额度就当没花过 */ }
  }
  const tv = spent >= SEARCH_DAILY_CREDITS
    ? { provider: "tavily", ok: false, code: "daily_budget", ms: 0, results: [] }
    : await tavily(env, q);
  tried.push({ provider: tv.provider, ok: tv.ok, code: tv.code || null, ms: tv.ms, n: tv.results.length, credits: tv.credits || 0 });
  if (tv.ok) {
    results = tv.results; provider = "tavily"; credits = tv.credits || 0;
    if (credits > 0 && env && env.KV) {
      try { await env.KV.put(dayKey, String(spent + credits), { expirationTtl: 2 * 86400 }); } catch { /* 记不上账不影响本次回答 */ }
    }
  } else {
    // 零密钥两条并发跑：最坏 9s，而不是串行 18s
    const [dd, wk] = await Promise.all([ddgIA(env, q), wikipedia(env, q)]);
    tried.push({ provider: dd.provider, ok: dd.ok, code: dd.code || null, ms: dd.ms, n: dd.results.length });
    tried.push({ provider: wk.provider, ok: wk.ok, code: wk.code || null, ms: wk.ms, n: wk.results.length });
    results = dedupeResults(dd.results.concat(wk.results));
    provider = dd.ok && wk.ok ? "ddg-ia+wikipedia" : (dd.ok ? "ddg-ia" : (wk.ok ? "wikipedia" : ""));
  }
  results = results.slice(0, SEARCH_MAX_RESULTS);
  const out = {
    ok: results.length > 0, provider, results, credits,
    code: results.length ? null : "all_channels_failed",
    ms: Date.now() - t0, tried,
    credits_today: spent + credits, credits_cap: SEARCH_DAILY_CREDITS
  };
  if (out.ok && !o.noCache && env && env.KV) {
    try { await env.KV.put(key, JSON.stringify({ provider, results, at: Date.now() }), { expirationTtl: SEARCH_CACHE_TTL }); } catch { /* 写不进缓存不影响本次回答 */ }
  }
  return out;
}

// 喂给模型的外部资料块：编号 + 标题 + URL + 正文，要求模型按编号引用。
export function searchContext(results) {
  if (!Array.isArray(results) || !results.length) return "";
  return results.map((r, i) => "【外部资料" + (i + 1) + "｜" + r.title + "｜" + r.url + "】\n" + r.snippet).join("\n\n");
}

// 前端出处行：复用档案出处的渲染，但带 url 的点击是开外链，不是开档案文档。
export function webCites(results) {
  return (results || []).map((r) => ({ title: r.title, where: hostOf(r.url), url: r.url }));
}

// 生产探针：三条通道各打一次真实请求，逐条报状态/耗时/条数/样本。
// 本机实测不算数——CF 出口 IP 常被目标站区别对待，必须在这里取证。
export async function searchProbe(env, query) {
  const q = normQuery(query) || "Nintendo Switch games officially released on iOS";
  const channels = [];
  for (const fn of [tavily, ddgIA, wikipedia]) {
    const r = await fn(env, q);
    channels.push({
      provider: r.provider, ok: !!r.ok, code: r.code || null, ms: r.ms,
      n: (r.results || []).length, credits: r.credits || 0, detail: r.detail || null,
      sample: (r.results || []).slice(0, 2).map((x) => ({ title: x.title, url: x.url, snippet: String(x.snippet || "").slice(0, 140) }))
    });
  }
  let spent = 0;
  if (env && env.KV) {
    try { spent = Number(await env.KV.get("ws:credit:" + budgetDay())) || 0; } catch {}
  }
  return {
    ok: channels.some((c) => c.ok), query: q, channels,
    tavily_key_configured: !!String((env && env.TAVILY_API_KEY) || "").trim(),
    credits_today: spent, credits_cap: SEARCH_DAILY_CREDITS,
    note: "tavily 未配 key 时 code=no_key 属预期；零密钥两条只覆盖百科类问题，清单题需要 tavily。"
  };
}