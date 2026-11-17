// LifeOS V5 · 统一 AI Gateway
//
// 职责：任务分级 → 模型路由（免费优先）→ 隐私闸门 → 超时/重试/限流/健康度
//       → 付费预算保护 → 统一结果 → 用量与成本记录。
//
// 不做的事：不保存提示词或档案原文；不记录任何密钥；不把档案发给
// archiveAllowed=false 的提供商；不虚构 Token 或费用（拿不到就标估算/未知）。

import { AI_PROVIDERS, AI_MODEL_POOL, modelsForTask, providerOf } from "./ai-providers.js";
import { resolveModel, costFromUsage, estimateCallCost, AI_PRICING_META, isPeak } from "./ai-pricing.js";

const DEFAULT_TIMEOUT_MS = 25000;
const FREE_MAX_ATTEMPTS = 4;
const PAID_MAX_ATTEMPTS = 2;
const HEALTH_COOLDOWN_MS = 5 * 60 * 1000;
const HEALTH_FAIL_THRESHOLD = 2;

// 付费预算（CNY）。默认值刻意保守：宁可停住也不静默花钱。
export const AI_BUDGET_DEFAULTS = {
  daily_cny: 0.50,
  monthly_cny: 5.00
};

function budgetLimits(env) {
  const d = Number(env.AI_DAILY_BUDGET_CNY);
  const m = Number(env.AI_MONTHLY_BUDGET_CNY);
  const def = AI_BUDGET_DEFAULTS;
  return {
    daily: Number.isFinite(d) && d > 0 ? d : def.daily_cny,
    monthly: Number.isFinite(m) && m > 0 ? m : def.monthly_cny
  };
}

function utcDay(ts) { return new Date(ts).toISOString().slice(0, 10); }
function utcMonth(ts) { return new Date(ts).toISOString().slice(0, 7); }

async function kvGetNum(env, key) {
  if (!env.KV) return 0;
  try { const v = await env.KV.get(key); const n = Number(v); return Number.isFinite(n) ? n : 0; } catch { return 0; }
}
// 预算闸门专用：KV 读失败必须能被感知，不能当成"没花过钱"放行付费。
// 对照 model-router.js 的 readTodayCost：那里读失败按"已用完"fail-closed。
async function kvGetNumForGate(env, key) {
  if (!env.KV) return { ok: false, value: 0, error: "no_kv" };
  try {
    const v = await env.KV.get(key);
    const n = v == null ? 0 : Number(v);
    if (!Number.isFinite(n)) return { ok: false, value: 0, error: "bad_value" };
    return { ok: true, value: n };
  } catch (e) { return { ok: false, value: 0, error: String(e && e.message || e).slice(0, 80) }; }
}
async function kvPut(env, key, val, ttl) {
  if (!env.KV) return;
  try { await env.KV.put(key, String(val), ttl ? { expirationTtl: ttl } : undefined); } catch { /* 统计失败不影响调用 */ }
}

// 付费支出计数：KV 累计，按 UTC 日/月分键。
export async function paidSpend(env) {
  const day = utcDay(Date.now());
  const month = utcMonth(Date.now());
  const [daily, monthly, calls] = await Promise.all([
    kvGetNumForGate(env, "ai:spend:day:" + day),
    kvGetNumForGate(env, "ai:spend:month:" + month),
    kvGetNumForGate(env, "ai:calls:day:" + day)
  ]);
  const ok = daily.ok && monthly.ok;
  return {
    ok,
    daily_cny: daily.value, monthly_cny: monthly.value, calls_today: calls.value, day, month,
    ...(ok ? {} : { error: "付费预算读取失败，已按额度用完处理", detail: [daily, monthly].filter((x) => !x.ok).map((x) => x.error).join("; ") })
  };
}

export async function budgetState(env) {
  const limits = budgetLimits(env);
  const spend = await paidSpend(env);
  return {
    limits,
    spend,
    daily_remaining_cny: Math.max(0, Math.round((limits.daily - spend.daily_cny) * 10000) / 10000),
    monthly_remaining_cny: Math.max(0, Math.round((limits.monthly - spend.monthly_cny) * 10000) / 10000),
    daily_exhausted: spend.daily_cny >= limits.daily,
    monthly_exhausted: spend.monthly_cny >= limits.monthly,
    paid_allowed: spend.ok && spend.daily_cny < limits.daily && spend.monthly_cny < limits.monthly
  };
}

async function addPaidSpend(env, cny) {
  const n = Number(cny) || 0;
  if (n <= 0) return;
  const day = "ai:spend:day:" + utcDay(Date.now());
  const month = "ai:spend:month:" + utcMonth(Date.now());
  await Promise.all([
    kvPut(env, day, (await kvGetNum(env, day)) + n, 60 * 60 * 48),
    kvPut(env, month, (await kvGetNum(env, month)) + n, 60 * 60 * 24 * 40)
  ]);
}

async function bumpCalls(env) {
  const k = "ai:calls:day:" + utcDay(Date.now());
  await kvPut(env, k, (await kvGetNum(env, k)) + 1, 60 * 60 * 48);
}

// 供应商健康：连续失败达到阈值就冷却，避免每次请求都撞墙。
async function healthOf(env, key) {
  if (!env.KV) return { fails: 0, cooling: false };
  try {
    const raw = await env.KV.get("ai:health:" + key);
    if (!raw) return { fails: 0, cooling: false };
    const h = JSON.parse(raw);
    return { fails: Number(h.fails) || 0, cooling: Number(h.until) > Date.now() };
  } catch { return { fails: 0, cooling: false }; }
}
async function recordHealth(env, key, ok) {
  if (!env.KV) return;
  let h = { fails: 0, until: 0 };
  try { h = JSON.parse(await env.KV.get("ai:health:" + key) || '{"fails":0,"until":0}'); } catch { /* 新键 */ }
  if (ok) {
    if (h.fails) await kvPut(env, "ai:health:" + key, JSON.stringify({ fails: 0, until: 0 }), 3600);
    return;
  }
  const fails = (Number(h.fails) || 0) + 1;
  const next = { fails, until: fails >= HEALTH_FAIL_THRESHOLD ? Date.now() + HEALTH_COOLDOWN_MS : 0 };
  await kvPut(env, "ai:health:" + key, JSON.stringify(next), 3600);
}

// 用量落库。只记录元数据，不记录 prompt / 档案内容。
async function logUsage(env, row) {
  if (!env.DB) return;
  try {
    await env.DB.prepare(
      "INSERT INTO lifeos_ai_usage (id, ts, provider, model, task, ok, http_status, error_code, " +
      "prompt_tokens, completion_tokens, cache_hit_tokens, cache_miss_tokens, token_source, " +
      "free, cost_usd, cost_cny, cost_basis, fell_back, attempts, latency_ms) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)"
    ).bind(
      row.id, row.ts, row.provider, row.model, row.task, row.ok ? 1 : 0, row.http_status ?? null,
      row.error_code ?? null, row.prompt_tokens ?? null, row.completion_tokens ?? null,
      row.cache_hit_tokens ?? null, row.cache_miss_tokens ?? null, row.token_source,
      row.free ? 1 : 0, row.cost_usd ?? 0, row.cost_cny ?? 0, row.cost_basis,
      row.fell_back ? 1 : 0, row.attempts ?? 1, row.latency_ms ?? null
    ).run();
  } catch { /* 表缺失或写入失败不影响主流程 */ }
}

function usageId() {
  const b = crypto.getRandomValues(new Uint8Array(5));
  return "AIU-" + Date.now().toString(36) + "-" + Array.from(b).map((x) => x.toString(16).padStart(2, "0")).join("");
}

function classifyError(status, text) {
  if (status === 429) return "rate_limited";
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "model_unavailable";
  if (status >= 500) return "provider_error";
  return "bad_response";
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, Object.assign({}, init, { signal: ctrl.signal }));
    return { ok: true, res: r };
  } catch (e) {
    return { ok: false, error: String(e && e.name === "AbortError" ? "timeout" : e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

function deepSeekConfig(env) {
  const base = String(env.AI_API_BASE || "").trim().replace(/\/+$/, "");
  const key = String(env.AI_API_KEY || "").trim();
  const model = String(env.AI_MODEL || "").trim();
  if (!base || !key || !model) return null;
  return { base, key, model };
}

function openaiCompatConfig(env, provider) {
  const key = String(env[provider.keyEnv] || "").trim();
  if (!key) return null;
  const base = String(env[provider.baseEnv] || "").trim().replace(/\/+$/, "") || defaultBase(provider);
  return { base, key };
}
function defaultBase(p) {
  if (p.id === "groq") return "https://api.groq.com/openai/v1";
  if (p.id === "openrouter") return "https://openrouter.ai/api/v1";
  if (p.id === "radeon" || p.id === "radeon_qwen") return "https://developer.amd.com.cn/radeon/api/v1";
  if (p.id === "workbuddy") return "http://127.0.0.1:57891/v1";
  if (p.id === "qwen_gw") return "http://127.0.0.1:8787/v1";
  return "";
}

function extractOpenAi(data) {
  const text = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
  return { text, usage: (data && data.usage) || null, modelId: (data && data.model) || null };
}
// Workers AI 的 Text Generation 现在返回 OpenAI 风格对象
// （{id, object:"chat.completion", choices:[{message:{content}}], usage}），
// 历史形状还有 {response:{content}} / {response:"…"} / {result:"…"}。
// 全部兼容，否则解析不到内容会把实际可用的免费模型误判为不可用。
function extractWorkersAi(res) {
  if (!res) return { text: "", usage: null };
  if (typeof res === "string") return { text: res, usage: null };
  let text = "";
  const c0 = res.choices && Array.isArray(res.choices) ? res.choices[0] : null;
  if (c0) {
    const msg = c0.message || c0.delta || {};
    if (typeof msg.content === "string") text = msg.content;
    else if (typeof c0.text === "string") text = c0.text;
    else if (Array.isArray(msg.content)) text = msg.content.map((x) => (typeof x === "string" ? x : (x && x.text) || "")).join("");
    if (!text && typeof msg.reasoning_content === "string") text = msg.reasoning_content;
  }
  if (!text) {
    const r = res.response;
    if (typeof r === "string") text = r;
    else if (r && typeof r.content === "string") text = r.content;
    else if (r && Array.isArray(r.content)) text = r.content.map((x) => (typeof x === "string" ? x : (x && x.text) || "")).join("");
    else if (typeof res.result === "string") text = res.result;
  }
  return { text, usage: res.usage || null, modelId: res.model || null };
}

function normalizeUsage(u) {
  if (!u) return null;
  const prompt = Number(u.prompt_tokens ?? u.input_tokens ?? u.prompt ?? 0) || 0;
  const completion = Number(u.completion_tokens ?? u.output_tokens ?? u.completion ?? 0) || 0;
  if (!prompt && !completion) return null;
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: Number(u.total_tokens ?? prompt + completion) || prompt + completion,
    cache_hit_tokens: Number(u.prompt_cache_hit_tokens ?? 0) || 0,
    cache_miss_tokens: Number(u.prompt_cache_miss_tokens ?? 0) || (prompt ? prompt - (Number(u.prompt_cache_hit_tokens) || 0) : 0)
  };
}

function parseJson(text) {
  const raw = String(text || "").trim();
  try { return JSON.parse(raw); } catch { /* 继续尝试 */ }
  // 模型常把 JSON 包在 ```json 围栏里；剥掉围栏再试一次，而不是当成纯文本。
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1].trim()); } catch { /* 继续 */ } }
  const braced = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}"));
  if (braced && braced.indexOf("{") >= 0) { try { return JSON.parse(braced + "}"); } catch { /* 放弃 */ } }
  return null;
}

// —— 单个候选模型的调用 ——
async function callCandidate(env, cand, args) {
  const p = providerOf(cand);
  const t0 = Date.now();
  const timeoutMs = args.timeoutMs || DEFAULT_TIMEOUT_MS;
  const messages = [{ role: "system", content: args.system }, { role: "user", content: args.user }];

  if (cand.provider === "workersai") {
    if (!env.AI) return { ok: false, code: "binding_missing", detail: "worker 未绑定 ai", latency_ms: Date.now() - t0 };
    try {
      // Workers AI 各模型对 response_format 支持不一致：不支持的模型会直接返回空 content，
      // 反而把可用的免费模型判成不可用。因此 JSON 只靠提示词约束，不发送该参数。
      const body = { messages, max_tokens: args.maxTokens, temperature: args.temperature ?? 0.2 };
      const res = await Promise.race([
        env.AI.run(cand.model, body),
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), timeoutMs))
      ]);
      const ex = extractWorkersAi(res);
      if (!ex.text) {
        // 空响应时把原始结构片段带出来，便于确认字段形状；只截 160 字，不落库。
        let preview = "";
        try { preview = JSON.stringify(res).slice(0, 600); } catch { preview = String(res).slice(0, 600); }
        return { ok: false, code: "empty_response", detail: preview, latency_ms: Date.now() - t0 };
      }
      return { ok: true, text: ex.text, json: cand.jsonMode !== false ? parseJson(ex.text) : null, usage: normalizeUsage(ex.usage), latency_ms: Date.now() - t0 };
    } catch (e) {
      const msg = String(e && e.message || e);
      return { ok: false, code: /timeout/.test(msg) ? "timeout" : /exceed|limit|quota|capacity/i.test(msg) ? "rate_limited" : "provider_error", detail: msg.slice(0, 160), latency_ms: Date.now() - t0 };
    }
  }

  // OpenAI 兼容通道（DeepSeek 与已配置的第三方）
  let base = "", key = "", model = cand.model;
  if (cand.provider === "deepseek") {
    const cfg = deepSeekConfig(env);
    if (!cfg) return { ok: false, code: "ai_not_configured", detail: "缺少 AI_API_BASE/AI_API_KEY/AI_MODEL" };
    base = cfg.base; key = cfg.key;
    if (cand.model === "env:AI_MODEL") model = cfg.model;
  } else {
    const cfg = openaiCompatConfig(env, p);
    if (!cfg) return { ok: false, code: "key_not_configured", detail: "缺少 " + p.keyEnv };
    base = cfg.base; key = cfg.key;
    // 第三方通道的模型 id 由 Secret 决定（cand.model 形如 "env:GROQ_MODEL"）。
    if (String(cand.model).indexOf("env:") === 0) {
      const varName = String(cand.model).slice(4);
      const v = String(env[varName] || "").trim();
      if (!v) return { ok: false, code: "model_not_configured", detail: "缺少 " + varName };
      model = v;
    }
    if (!base) return { ok: false, code: "base_not_configured", detail: "缺少 " + (p.baseEnv || "接入地址") };
  }
  if (!base) return { ok: false, code: "base_not_configured", detail: "" };

  const payload = { model, messages, temperature: args.temperature ?? 0.2, max_tokens: args.maxTokens };
  if (cand.jsonMode !== false && cand.provider === "deepseek") payload.response_format = { type: "json_object" };
  const f = await fetchWithTimeout(base + "/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + key },
    body: JSON.stringify(payload)
  }, timeoutMs);
  if (!f.ok) return { ok: false, code: f.error === "timeout" ? "timeout" : "network_error", detail: f.error, latency_ms: Date.now() - t0 };
  const status = f.res.status;
  if (status !== 200) {
    const t = (await f.res.text().catch(() => "")).slice(0, 160);
    return { ok: false, code: classifyError(status, t), http_status: status, detail: t, latency_ms: Date.now() - t0 };
  }
  const data = await f.res.json().catch(() => null);
  const ex = extractOpenAi(data);
  if (!ex.text) return { ok: false, code: "empty_response", http_status: 200, detail: "", latency_ms: Date.now() - t0 };
  return {
    ok: true, text: ex.text, json: cand.jsonMode !== false ? parseJson(ex.text) : null,
    usage: normalizeUsage(ex.usage), model_id: ex.modelId, latency_ms: Date.now() - t0
  };
}

function paidCost(env, usage, modelId, peak) {
  const canonical = resolveModel(modelId || env.AI_MODEL).canonical;
  if (usage) {
    const c = costFromUsage(usage, canonical, peak);
    return { cost_usd: c.usd, cost_cny: c.cny, basis: "api_usage", canonical };
  }
  return { cost_usd: 0, cost_cny: 0, basis: "unknown", canonical };
}

// —— 路由表 ——
function candidateConfigured(env, m) {
  const p = AI_PROVIDERS[m.provider];
  if (!p) return false;
  if (m.provider === "workersai") return !!env.AI;
  if (m.provider === "deepseek") return !!deepSeekConfig(env);
  if (!String(env[p.keyEnv] || "").trim()) return false;
  const base = defaultBase(p) || String(env[p.baseEnv] || "").trim();
  if (!base) return false;
  if (m.needsModelEnv && !String(env[m.needsModelEnv] || "").trim()) return false;
  return true;
}

function candidates(env, args) {
  const task = args.task || "light";
  // 2026-11-10 档案政策：默认按“可能含档案内容”处理，免费模型都可以参与。
  // archiveContext=false 表示明确的通用问题；这条路径仍尊重 AI_ALLOW_THIRD_PARTY_GENERAL：
  // 开关关着就只走 Workers AI / DeepSeek，避免“配置了 Key 就等于放开通用外发”。
  const thirdPartyGeneral = String(env.AI_ALLOW_THIRD_PARTY_GENERAL || "") === "1";
  const archiveContext = args.archiveContext !== false;
  let pool = modelsForTask(task, { archiveContext, needJson: args.json !== false })
    .filter((m) => candidateConfigured(env, m));
  if (!archiveContext && !thirdPartyGeneral) {
    pool = pool.filter((m) => m.provider === "workersai" || m.provider === "deepseek");
  }
  const byPriority = (x, y) => ((x.lastResort ? 1 : 0) - (y.lastResort ? 1 : 0)) || ((x.priority ?? 100) - (y.priority ?? 100));
  const free = pool.filter((m) => m.tier === "free").sort(byPriority);
  const paid = pool.filter((m) => m.tier === "paid").sort(byPriority);
  // 深度任务：DeepSeek 优先；轻量任务：免费优先，付费兜底。
  return task === "deep" ? paid.concat(free) : free.concat(paid);
}

/**
 * 统一入口。
 * args: { task:'light'|'deep'|'classify', system, user, maxTokens,
 *         archiveContext:boolean, json:boolean, timeoutMs }
 */
export async function aiChat(env, args) {
  const started = Date.now();
  const ts = new Date(started).toISOString();
  const task = args.task || "light";
  const list = candidates(env, args);
  const peak = isPeak();
  const attempts = [];
  let fellBack = false;

  if (!list.length) {
    return { ok: false, code: "no_route", task, attempts: [], detail: "没有符合任务与隐私约束的模型", user_message: "服务端还没有配置可用的模型通道；请先在「我的 → 模型与服务」查看配置。" };
  }

  const limits = budgetLimits(env);
  const bud = await budgetState(env);
  // 尝试次数上限：避免一次请求把整池模型全撞一遍，拖长响应时间。
  let freeTries = 0, paidTries = 0, lastResortTried = false;

  for (let i = 0; i < list.length; i++) {
    const cand = list[i];
    const p = AI_PROVIDERS[cand.provider];
    const healthKey = cand.provider + ":" + cand.model;

    const isLastResort = !!cand.lastResort;
    if (isLastResort && lastResortTried) {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "last_resort_used" });
      continue;
    }
    if (cand.tier === "free" && !isLastResort && freeTries >= FREE_MAX_ATTEMPTS) {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "attempt_cap" });
      continue;
    }
    if (cand.tier === "paid" && paidTries >= PAID_MAX_ATTEMPTS) {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "attempt_cap" });
      continue;
    }
    if (cand.tier === "paid" && !bud.paid_allowed) {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "budget_exhausted" });
      continue;
    }
    const h = await healthOf(env, healthKey);
    if (h.cooling) {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "cooling_down" });
      continue;
    }
    if (cand.tier === "free" && !env.AI && cand.provider === "workersai") {
      attempts.push({ provider: cand.provider, model: cand.model, skipped: "binding_missing" });
      continue;
    }
    if (fellBack) attempts.push({ note: "fallback" });

    if (isLastResort) lastResortTried = true;
    if (cand.tier === "free") freeTries++; else paidTries++;
    const res = await callCandidate(env, cand, args);
    await recordHealth(env, healthKey, res.ok);
    await bumpCalls(env);

    if (res.ok) {
      // 兜底判定：免费池出现过真实错误或本轮被跳过（冷却/未绑定），最终由付费模型完成，都算兜底。
      if (cand.tier === "paid" && attempts.some((a) => a.code || a.skipped)) fellBack = true;
      let cost = { cost_usd: 0, cost_cny: 0, basis: "free", canonical: null };
      if (cand.tier === "paid") {
        cost = paidCost(env, res.usage, res.model_id || cand.model, peak);
        if (res.usage === null) {
          const est = estimateCallCost(Math.ceil((String(args.user || "").length + String(args.system || "").length) / 1.6), Math.ceil((res.text || "").length / 1.6), cost.canonical, peak, 0);
          cost = { cost_usd: est.usd, cost_cny: est.cny, basis: "estimated", canonical: cost.canonical };
        }
        await addPaidSpend(env, cost.cost_cny);
      }
      const tokenSource = res.usage ? "api" : "unavailable";
      await logUsage(env, {
        id: usageId(), ts, provider: cand.provider, model: res.model_id || cand.model, task,
        ok: true, http_status: 200, error_code: null,
        prompt_tokens: res.usage ? res.usage.prompt_tokens : null,
        completion_tokens: res.usage ? res.usage.completion_tokens : null,
        cache_hit_tokens: res.usage ? res.usage.cache_hit_tokens : null,
        cache_miss_tokens: res.usage ? res.usage.cache_miss_tokens : null,
        token_source: tokenSource, free: cand.tier === "free",
        cost_usd: cost.cost_usd, cost_cny: cost.cost_cny, cost_basis: cost.basis,
        fell_back: fellBack, attempts: i + 1, latency_ms: res.latency_ms ?? (Date.now() - started)
      });
      return {
        ok: true, text: res.text, json: res.json, usage: res.usage,
        model: res.model_id || cand.model, model_display: cand.display,
        provider: cand.provider, provider_name: p ? p.name : cand.provider,
        tier: cand.tier, free: cand.tier === "free", task,
        cost: { usd: cost.cost_usd, cny: cost.cost_cny, basis: cost.basis, paid_model: cand.tier === "paid" },
        token_source: tokenSource,
        fell_back: fellBack, attempts: i + 1, attempt_log: attempts,
        latency_ms: res.latency_ms ?? (Date.now() - started),
        budget: { daily_limit_cny: limits.daily, monthly_limit_cny: limits.monthly }
      };
    }

    attempts.push({
      provider: cand.provider, model: cand.model, code: res.code,
      http_status: res.http_status || null, detail: (res.detail || "").slice(0, 120)
    });
    await logUsage(env, {
      id: usageId(), ts, provider: cand.provider, model: cand.model, task,
      ok: false, http_status: res.http_status || null, error_code: res.code,
      prompt_tokens: null, completion_tokens: null, cache_hit_tokens: null, cache_miss_tokens: null,
      token_source: "unavailable", free: cand.tier === "free",
      cost_usd: 0, cost_cny: 0, cost_basis: res.code === "key_not_configured" || res.code === "ai_not_configured" ? "not_called" : "unknown",
      fell_back: fellBack, attempts: i + 1, latency_ms: res.latency_ms ?? (Date.now() - started)
    });
    // 认证/配置类错误换下一个候选即可，不必重试当前模型
  }

  // 选择最有信息量的错误：真实的供应商故障优先于"某通道未配置"，
  // 否则用户看到的永远是末尾那条 not_configured，掩盖了真正失败原因。
  const NOT_CONFIGURED = ["ai_not_configured", "key_not_configured", "binding_missing", "base_not_configured"];
  const realErrors = attempts.filter((a) => a.code && !NOT_CONFIGURED.includes(a.code));
  const last = realErrors.pop() || attempts.filter((a) => a.code).pop() || {};
  return {
    ok: false, code: last.code || "all_providers_failed", task,
    detail: (last.detail || "").slice(0, 160),
    attempts, fell_back: fellBack,
    user_message: friendlyMessage(last.code, bud)
  };
}

function friendlyMessage(code, bud) {
  if (code === "rate_limited") return "模型暂时限流，稍后再问一次；你的输入内容没有被丢弃。";
  if (code === "timeout") return "模型响应超时。可以再问一次，或把问题拆小一点。";
  if (code === "budget_exhausted" || (bud && !bud.paid_allowed && !code)) return "本月/今日付费额度已用完，已自动停止付费调用。";
  if (code === "ai_not_configured" || code === "key_not_configured") return "服务端还没有配置可用模型。";
  if (code === "binding_missing") return "Worker 未绑定 Workers AI，免费模型池不可用。";
  return "模型暂时不可用，稍后再试；已保留你的输入。";
}

// 供 /m/api/ai/status 等只读接口使用
export async function aiStatus(env) {
  const bud = await budgetState(env);
  const providers = [];
  for (const id of Object.keys(AI_PROVIDERS)) {
    const p = AI_PROVIDERS[id];
    const models = AI_MODEL_POOL.filter((m) => m.provider === id);
    let configured;
    let missing = [];
    if (id === "workersai") {
      configured = !!env.AI;
      if (!configured) missing.push("ai 绑定");
    } else if (id === "deepseek") {
      configured = !!deepSeekConfig(env);
      if (!env.AI_API_BASE) missing.push("AI_API_BASE");
      if (!env.AI_API_KEY) missing.push("AI_API_KEY");
      if (!env.AI_MODEL) missing.push("AI_MODEL");
    } else {
      const hasKey = !!(env[p.keyEnv] && String(env[p.keyEnv]).trim());
      const pool = models[0] || {};
      const modelVar = pool.needsModelEnv || null;
      const baseVar = p.baseEnv || null;
      const hasBase = !!defaultBase(p) || !!(baseVar && String(env[baseVar] || "").trim());
      const hasModel = !modelVar || !!(env[modelVar] && String(env[modelVar]).trim());
      configured = hasKey && hasBase && hasModel;
      if (!hasKey) missing.push(p.keyEnv);
      if (!hasBase) missing.push(baseVar);
      if (!hasModel) missing.push(modelVar);
    }
    const health = [];
    for (const m of models) {
      const h = await healthOf(env, id + ":" + m.model);
      health.push({ model: m.model, display: m.display, cooling: h.cooling, fails: h.fails });
    }
    providers.push({
      id, name: p.name, free: !!p.free, paid: !!p.paid,
      archive_allowed: !!p.archiveAllowed, needs_key: !!p.needsKey,
      key_env: p.keyEnv || null, base_env: p.baseEnv || null,
      base_default: defaultBase(p) || null,
      model_env: (models[0] && models[0].needsModelEnv) || (id === "deepseek" ? "AI_MODEL" : null),
      configured, missing,
      limits: p.limits || null, docs: p.docs || null, verified: p.verified,
      note: p.note || "", models: health
    });
  }
  return {
    generated_at: new Date().toISOString(),
    pricing: { source: AI_PRICING_META.source, accessed: AI_PRICING_META.accessed, fx: AI_PRICING_META.fx },
    peak_now: isPeak(),
    budget: bud,
    providers,
    registry: AI_MODEL_POOL.map((m) => ({
      provider: m.provider, model: m.model, tier: m.tier, tasks: m.tasks, archive_allowed: m.archiveAllowed
    }))
  };
}

// 只测试一个已配置的提供商，不参与任务路由、不读取档案。
// 用途：模型与服务页的「测试连接」；合成提示词，成功与否都返回真实错误。
export async function probeProvider(env, providerId, modelKey) {
  const wanted = String(modelKey || "").trim();
  const cand = AI_MODEL_POOL.find((m) => m.provider === providerId && (!wanted || m.model === wanted));
  if (!cand) return { ok: false, code: wanted ? "unknown_model" : "unknown_provider", provider: providerId };
  const res = await callCandidate(env, cand, {
    task: "light",
    system: "你是连通性探针。只输出一句不超过 10 个字的中文，不要解释。",
    user: "合成测试文本（不含任何个人档案）：请回复「连接正常」。",
    maxTokens: 256,
    json: false,
    timeoutMs: 20000
  });
  const u = res.usage || null;
  await logUsage(env, {
    id: usageId(), ts: new Date().toISOString(), provider: providerId, model: res.model_id || cand.model,
    task: "probe", ok: !!res.ok, http_status: res.http_status || (res.ok ? 200 : null),
    error_code: res.code || null,
    prompt_tokens: u && u.prompt_tokens, completion_tokens: u && u.completion_tokens,
    cache_hit_tokens: u && u.cache_hit_tokens, cache_miss_tokens: u && u.cache_miss_tokens,
    // token_source 只有一个说法：供应商回了 usage 记 'api'，拿不到记 'unavailable'。
    // 这里以前写 'api_usage'，和主链路的 'api' 是两个词，面板按值过滤时永远漏掉探针行。
    token_source: u ? "api" : "unavailable",
    free: cand.tier === "free", cost_usd: 0, cost_cny: 0, cost_basis: cand.tier === "free" ? "free" : "estimated",
    fell_back: false, attempts: 1, latency_ms: res.latency_ms || null
  });
  return {
    ok: !!res.ok, provider: providerId, model: res.model_id || cand.model,
    tier: cand.tier, code: res.code || null, detail: res.detail || null,
    latency_ms: res.latency_ms || null, usage: u
  };
}
