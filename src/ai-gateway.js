// LifeOS V5 · 统一 AI Gateway
//
// 职责：任务分级 → 模型路由（免费优先）→ 隐私闸门 → 超时/重试/限流/健康度
//       → 付费预算保护 → 统一结果 → 用量与成本记录。
//
// 不做的事：不保存提示词或档案原文；不记录任何密钥；不把档案发给
// archiveAllowed=false 的提供商；不虚构 Token 或费用（拿不到就标估算/未知）。
//
// ============================================================
// P1-6（2026-11-24）双路由合并说明
//
// 合并前这里和第二份路由 model-router.js 各有一套：PROVIDERS 表、候选链、付费预算
// （这里 KV ai:spend:*，那边 D1 daily_cost）、健康度（这里 ai:health:*，那边 dq:cool:v1）、
// 以及两份几乎一样的 fetch/解析/降级实现。同一句「今天还能不能付费」有两个答案、
// 「这条通道健康吗」有两份记录——这是真实的账目风险，不只是代码重复。
//
// 合并后分工（唯一真相各归一处）：
//   · model-router.js  = 唯一路由核心：候选顺序、降级、冷却（dq:cool:v1）、
//                        付费门禁（D1 daily_cost，北京日界）、调用与重试。
//   · ai-providers.js  = 唯一模型注册表：提供商元数据、AI_MODEL_POOL、档案闸门
//                        （archiveAllowed 由 ai-resources 推导）。
//   · 本文件           = 只有"网关"这一层：任务分级（light/deep/classify）、
//                        档案隐私闸门、每任务候选池派生、以及对外契约
//                        （aiChat / aiStatus / probeProvider / budgetState）。
//                       执行一律委托 callModel，不再自己发请求。
//
// 对外契约一字未改：index.js 的 12 处 aiChatJson、模型面板、/m/api/ai/status、
// 成本面板读到的字段形状与错误码都与合并前相同（tests/ai-gateway.test.mjs 锁住）。
// ============================================================

import { AI_PROVIDERS, AI_MODEL_POOL, modelsForTask, providerOf } from "./ai-providers.js";
import { resolveModel, costFromUsage, estimateCallCost, AI_PRICING_META, isPeak } from "./ai-pricing.js";
import {
  callModel, readCooldowns, addTodayCost,
  PAID_COST_PER_CALL_RMB, DAILY_BUDGET_RMB_DEFAULT
} from "./model-router.js";

const DEFAULT_TIMEOUT_MS = 25000;
// 尝试次数上限：避免一次请求把整池模型全撞一遍，拖长响应时间。
const FREE_MAX_ATTEMPTS = 4;
const PAID_MAX_ATTEMPTS = 2;

// 付费预算（CNY）。默认值刻意保守：宁可停住也不静默花钱。
// 单一真相：日上限用 model-router 的 MODEL_DAILY_BUDGET_RMB（0.5，成本面板同一口径），
// 月上限是本层独有的第二道闸（Owner 未改过，保持 5.00）。
export const AI_BUDGET_DEFAULTS = {
  daily_cny: 0.50,
  monthly_cny: 5.00
};

function budgetLimits(env) {
  const d = Number(env.AI_DAILY_BUDGET_CNY);
  const m = Number(env.AI_MONTHLY_BUDGET_CNY);
  const def = AI_BUDGET_DEFAULTS;
  return {
    // 日上限两个变量都认：老部署只设了 AI_DAILY_BUDGET_CNY，新口径是 MODEL_DAILY_BUDGET_RMB。
    daily: Number.isFinite(d) && d > 0 ? d
      : Number(Number(env.MODEL_DAILY_BUDGET_RMB)) > 0 ? Number(env.MODEL_DAILY_BUDGET_RMB)
        : def.daily_cny || DAILY_BUDGET_RMB_DEFAULT,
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

// 月账仍在 KV（model-router 只有日账）。日账已合并到 D1 daily_cost —— 见 paidSpend。
export async function paidSpend(env) {
  const day = utcDay(Date.now());
  const month = utcMonth(Date.now());
  const [monthly, calls] = await Promise.all([
    kvGetNumForGate(env, "ai:spend:month:" + month),
    kvGetNumForGate(env, "ai:calls:day:" + day)
  ]);
  // 日花费读 D1（与 model-router 的护栏同一张表、同一个北京日界）。
  // 这样"今天花了多少"只有一个答案，不会出现 D1 说 0.4、KV 说 0.1 而两边都放行的情况。
  let daily = { ok: false, value: 0, error: "no_db" };
  if (env.DB) {
    try {
      const r = await env.DB
        .prepare("SELECT cost_rmb FROM daily_cost WHERE date = date('now', '+8 hours')")
        .all();
      const row = (r && r.results && r.results[0]) || null;
      const n = row ? Number(row.cost_rmb) : 0;
      daily = Number.isFinite(n) ? { ok: true, value: n } : { ok: false, value: 0, error: "bad_value" };
    } catch (e) {
      daily = { ok: false, value: 0, error: String(e && e.message || e).slice(0, 80) };
    }
  }
  const ok = daily.ok && monthly.ok;
  return {
    ok,
    daily_cny: Math.round(daily.value * 1e6) / 1e6,
    monthly_cny: Math.round(monthly.value * 1e6) / 1e6,
    calls_today: calls.value, day, month,
    ...(ok ? {} : {
      error: "付费预算读取失败，已按额度用完处理",
      detail: [daily, monthly].filter((x) => !x.ok).map((x) => x.error).join("; ")
    })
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

// 月账累计仍写 KV（日账由 model-router 的 addTodayCost 写 D1，委托调用时它已经记过）。
async function addPaidSpend(env, cny) {
  const n = Number(cny) || 0;
  if (n <= 0) return;
  const month = "ai:spend:month:" + utcMonth(Date.now());
  await kvPut(env, month, (await kvGetNum(env, month)) + n, 60 * 60 * 24 * 40);
}

async function bumpCalls(env) {
  const k = "ai:calls:day:" + utcDay(Date.now());
  await kvPut(env, k, (await kvGetNum(env, k)) + 1, 60 * 60 * 48);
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

function deepSeekConfig(env) {
  const base = String(env.AI_API_BASE || "").trim().replace(/\/+$/, "");
  const key = String(env.AI_API_KEY || "").trim();
  const model = String(env.AI_MODEL || "").trim();
  if (!base || !key || !model) return null;
  return { base, key, model };
}

// 默认接入地址（网关自用的兜底；router 的 PROVIDERS 表是主来源）。
// 只用于判断"这条通道配没配全"，不用于发请求（发请求由 router 统一负责）。
function defaultBase(p) {
  if (p.id === "groq") return "https://api.groq.com/openai/v1";
  if (p.id === "openrouter") return "https://openrouter.ai/api/v1";
  if (p.id === "radeon" || p.id === "radeon_qwen") return "https://developer.amd.com.cn/radeon/api/v1";
  if (p.id === "workbuddy") return "http://127.0.0.1:57891/v1";
  if (p.id === "qwen_gw") return "http://127.0.0.1:8787/v1";
  return "";
}

// ---- 候选池：AI_MODEL_POOL 按任务/优先级派生，交给路由核执行 ----
// 两道隐私闸门都已在这一步完成（与合并前同一顺序、同一判定来源）：
//   1. modelsForTask 的档案闸门——archiveContext=true 时按 ai-resources 目录
//      过滤掉未授权读档案的提供商（radeon 等已授权第三方仍保留，这是 2026-11-10 政策）；
//   2. archiveContext=false（明确通用问题）且未开 AI_ALLOW_THIRD_PARTY_GENERAL 时，
//      只留 Workers AI / DeepSeek——"配置了 Key 不等于放开通用外发"。
// 路由核不再二次过滤（allowProviders 留作委托方的通用能力，本入口不需要）。
function candidates(env, args) {
  const task = args.task || "light";
  // archiveContext=false 表示明确的通用问题；这条路径仍尊重 AI_ALLOW_THIRD_PARTY_GENERAL，
  // 开关关着就只走 Workers AI / DeepSeek，避免"配置了 Key 就等于放开通用外发"。
  const archiveContext = args.archiveContext !== false;
  let pool = modelsForTask(task, { archiveContext, needJson: args.json !== false });
  const thirdPartyGeneral = String(env.AI_ALLOW_THIRD_PARTY_GENERAL || "") === "1";
  if (!archiveContext && !thirdPartyGeneral) {
    pool = pool.filter((m) => m.provider === "workersai" || m.provider === "deepseek");
  }
  const byPriority = (x, y) => ((x.lastResort ? 1 : 0) - (y.lastResort ? 1 : 0)) || ((x.priority ?? 100) - (y.priority ?? 100));
  const free = pool.filter((m) => m.tier === "free").sort(byPriority);
  const paid = pool.filter((m) => m.tier === "paid").sort(byPriority);
  // 深度任务：DeepSeek 优先；轻量任务：免费优先，付费兜底。
  const ordered = task === "deep" ? paid.concat(free) : free.concat(paid);
  // 转成路由核的候选形状：key/label/tier/model/provider + cooldown_key。
  // cooldown_key 用 provider:model，与 router 日常链的通道 key 是两个键空间，
  // 各自冷却互不干扰——但同一份 dq:cool:v1 存储，读一次就够。
  return ordered.map((m) => ({
    key: m.provider + ":" + m.model,
    cooldown_key: m.provider + ":" + m.model,
    provider: m.provider,
    model: m.model,
    label: m.display || (m.provider + " " + m.model),
    tier: m.tier,
    lastResort: !!m.lastResort
  }));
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

  if (!list.length) {
    return {
      ok: false, code: "no_route", task, attempts: [],
      detail: "没有符合任务与隐私约束的模型",
      user_message: "服务端还没有配置可用的模型通道；请先在「我的 → 模型与服务」查看配置。"
    };
  }

  const limits = budgetLimits(env);
  const bud = await budgetState(env);

  const r = await callModel(env, {
    messages: [
      { role: "system", content: String(args.system || "") },
      { role: "user", content: String(args.user || "") }
    ],
    maxTokens: args.maxTokens,
    temperature: args.temperature,
    timeoutMs: args.timeoutMs || DEFAULT_TIMEOUT_MS,
    task,
    // P1-6 付费口径（Owner 指令原文：「免费优先 + DeepSeek 付费预算 + 降级」）：
    // 付费候选始终留在池里，deep 排前、light 排后，能不能真的发由 paidGate 决定
    // ——这是网关预算闸（D1 日账 + KV 月账，读失败 fail-closed）合并成一个布尔传给路由核。
    // 注意与 /api/ai-chat 的"只有 AI 详答能付费"是两条链各自的口径：那条链直接调路由核；
    // 本入口（助理/整理/归纳等）历史上就是"免费优先、预算内付费兜底"，合并保持语义不变。
    allowPaid: true,
    paidGate: bud.paid_allowed,
    maxAttempts: FREE_MAX_ATTEMPTS + PAID_MAX_ATTEMPTS,
    orderedCandidates: list,
    // JSON 任务给 DeepSeek 传 response_format:{type:"json_object"}（路由核按 provider 判断）。
    responseFormatJson: args.json !== false,
    skipUsageLog: true,   // 台账由本层写（含 ai-pricing 真值成本），路由核不重复记
    probe: false
  });

  const attemptLog = (r.attempts || []).map((a) => ({
    provider: a.provider, model: a.model, label: a.label, tier: a.tier,
    ok: !!a.ok,
    ...(a.skipped ? { skipped: a.skipped } : {}),
    ...(a.ok || a.skipped ? {} : { code: a.code, http_status: null, detail: String(a.detail || "").slice(0, 120) }),
    ms: a.ms || 0
  }));

  if (r.ok) {
    const tier = r.tier || (attemptLog.find((a) => a.ok) || {}).tier || "free";
    const isFree = tier !== "paid";
    // 成本：付费成功按 ai-pricing 真值算（上游回 usage 就按真值，没回就标 estimated），
    // 并把真值记进两道账：D1 daily_cost（护栏，与 route 同一张表）+ KV 月账。
    let cost = { cost_usd: 0, cost_cny: 0, basis: "free", canonical: null };
    if (!isFree) {
      const canonical = resolveModel(r.model || env.AI_MODEL).canonical;
      if (r.usage) {
        const c = costFromUsage(r.usage, canonical, peak);
        cost = { cost_usd: c.usd, cost_cny: c.cny, basis: "api_usage", canonical };
      } else {
        const est = estimateCallCost(
          Math.ceil((String(args.user || "").length + String(args.system || "").length) / 1.6),
          Math.ceil((r.text || "").length / 1.6), canonical, peak, 0);
        cost = { cost_usd: est.usd, cost_cny: est.cny, basis: "estimated", canonical };
      }
      if (cost.cost_cny > 0) {
        // 路由核在委托形态下不记护栏账（skipUsageLog），这里补上：D1 日账 + KV 月账。
        await addTodayCost(env, Math.max(cost.cost_cny, PAID_COST_PER_CALL_RMB));
        await addPaidSpend(env, cost.cost_cny);
      }
    }
    await bumpCalls(env);
    const tokenSource = r.usage ? "api"
      : (Number(r.prompt_tokens) > 0 && r.tokens_estimated === 0 ? "api" : "unavailable");
    await logUsage(env, {
      id: usageId(), ts, provider: r.provider, model: r.model, task,
      ok: true, http_status: 200, error_code: null,
      prompt_tokens: r.usage ? r.usage.prompt_tokens : null,
      completion_tokens: r.usage ? r.usage.completion_tokens : null,
      cache_hit_tokens: r.usage ? r.usage.cache_hit_tokens : null,
      cache_miss_tokens: r.usage ? r.usage.cache_miss_tokens : null,
      token_source: tokenSource, free: isFree,
      cost_usd: cost.cost_usd, cost_cny: cost.cost_cny, cost_basis: cost.basis,
      fell_back: attemptLog.length > 1, attempts: attemptLog.length,
      latency_ms: r.ms ?? (Date.now() - started)
    });
    return {
      ok: true, text: r.text, json: args.json === false ? null : parseJson(r.text),
      usage: r.usage, model: r.model, model_display: r.label,
      provider: r.provider, provider_name: r.provider_name || r.provider,
      tier, free: isFree, task,
      cost: { usd: cost.cost_usd, cny: cost.cost_cny, basis: cost.basis, paid_model: !isFree },
      token_source: tokenSource,
      fell_back: attemptLog.length > 1, attempts: attemptLog.length, attempt_log: attemptLog,
      latency_ms: r.ms ?? (Date.now() - started),
      budget: { daily_limit_cny: limits.daily, monthly_limit_cny: limits.monthly }
    };
  }

  // 失败：把路由核的失败原因翻译回本层的错误码词表（index.js 有按码分支的判断）。
  const NOT_CONFIGURED = ["ai_not_configured", "key_not_configured", "binding_missing", "base_not_configured", "not_configured", "model_not_configured"];
  const real = attemptLog.filter((a) => a.code && !NOT_CONFIGURED.includes(a.code));
  const last = real.pop() || attemptLog.filter((a) => a.code).pop() || {};
  const code = r.code === "no_route"
    ? (list.some((c) => c.provider === "groq" || c.provider === "zhipu") ? "key_not_configured" : "ai_not_configured")
    : (last.code || r.code || "all_providers_failed");

  await logUsage(env, {
    id: usageId(), ts, provider: last.provider || "none", model: last.model || "none", task,
    ok: false, http_status: null, error_code: code,
    prompt_tokens: null, completion_tokens: null, cache_hit_tokens: null, cache_miss_tokens: null,
    token_source: "unavailable", free: true,
    cost_usd: 0, cost_cny: 0, cost_basis: NOT_CONFIGURED.includes(code) ? "not_called" : "unknown",
    fell_back: true, attempts: attemptLog.length, latency_ms: r.ms ?? (Date.now() - started)
  });

  return {
    ok: false, code, task,
    detail: String(r.detail || "").slice(0, 160),
    attempts: attemptLog, fell_back: attemptLog.length > 1,
    degraded: true,
    user_message: friendlyMessage(code, bud)
  };
}

function friendlyMessage(code, bud) {
  if (code === "rate_limited" || code === "http_429") return "模型暂时限流，稍后再问一次；你的输入内容没有被丢弃。";
  if (code === "timeout") return "模型响应超时。可以再问一次，或把问题拆小一点。";
  if (code === "budget_exhausted" || (bud && !bud.paid_allowed && !code)) return "本月/今日付费额度已用完，已自动停止付费调用。";
  if (code === "ai_not_configured" || code === "key_not_configured") return "服务端还没有配置可用模型。";
  if (code === "binding_missing") return "Worker 未绑定 Workers AI，免费模型池不可用。";
  return "模型暂时不可用，稍后再试；已保留你的输入。";
}

// 供 /m/api/ai/status 等只读接口使用。
// 健康度改读 model-router 的 dq:cool:v1（合并后的唯一真相），不再维护第二份 ai:health:*。
export async function aiStatus(env) {
  const bud = await budgetState(env);
  const cool = await readCooldowns(env).catch(() => ({}));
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
      const pool0 = models[0] || {};
      const modelVar = pool0.needsModelEnv || null;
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
      const until = Number(cool[id + ":" + m.model]) || 0;
      health.push({
        model: m.model, display: m.display,
        cooling: until > Date.now(),
        fails: until > Date.now() ? 1 : 0
      });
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
// P1-6：执行交给路由核的探针形态（单候选、无降级、不冷却、不落台账），
// 台账只在本层写一行 task='probe'。
export async function probeProvider(env, providerId, modelKey) {
  const wanted = String(modelKey || "").trim();
  const cand = AI_MODEL_POOL.find((m) => m.provider === providerId && (!wanted || m.model === wanted));
  if (!cand) return { ok: false, code: wanted ? "unknown_model" : "unknown_provider", provider: providerId };
  const started = Date.now();
  const r = await callModel(env, {
    messages: [
      { role: "system", content: "你是连通性探针。只输出一句不超过 10 个字的中文，不要解释。" },
      { role: "user", content: "合成测试文本（不含任何个人档案）：请回复「连接正常」。" }
    ],
    maxTokens: 256,
    temperature: 0,
    timeoutMs: 20000,
    task: "probe",
    allowPaid: cand.tier === "paid",
    maxAttempts: 1,
    orderedCandidates: [{
      key: cand.provider + ":" + cand.model,
      cooldown_key: cand.provider + ":" + cand.model,
      provider: cand.provider, model: cand.model,
      label: cand.display || cand.model, tier: cand.tier
    }],
    skipUsageLog: true,
    probe: true
  });
  const u = r.ok ? (r.usage || null) : null;
  const code = r.ok ? null : (r.code === "no_route" ? "key_not_configured" : r.code);
  await logUsage(env, {
    id: usageId(), ts: new Date().toISOString(), provider: providerId, model: r.model || cand.model,
    task: "probe", ok: !!r.ok, http_status: r.ok ? 200 : null,
    error_code: code,
    prompt_tokens: u && u.prompt_tokens, completion_tokens: u && u.completion_tokens,
    cache_hit_tokens: u && u.cache_hit_tokens, cache_miss_tokens: u && u.cache_miss_tokens,
    // token_source 只有一个说法：供应商回了 usage 记 'api'，拿不到记 'unavailable'。
    token_source: u ? "api" : "unavailable",
    free: cand.tier === "free", cost_usd: 0, cost_cny: 0,
    cost_basis: cand.tier === "free" ? "free" : "estimated",
    fell_back: false, attempts: 1, latency_ms: r.ms || (Date.now() - started)
  });
  return {
    ok: !!r.ok, provider: providerId, model: r.model || cand.model,
    tier: cand.tier, code,
    detail: r.detail ? String(r.detail).slice(0, 200) : null,
    latency_ms: r.ms || (Date.now() - started), usage: u
  };
}