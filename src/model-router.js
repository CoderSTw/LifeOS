// ============================================================
// 模型调度器（model-router）
//
// 职责：把「用哪个模型」这件事从业务代码里抽出来，统一按优先级降级。
// 与 ai-gateway.js 的分工：
//   ai-gateway 是给「AI 助理」用的完整网关（预算、健康度、额度、工具调用）；
//   本文件是给 /api/ai-chat 用的**轻量固定优先级链**，不碰预算、不碰档案闸门。
//   两者共用同一批 Secret，但互不影响：改这里不会动助理的路由。
//
// 优先级（从高到低）：
//   1. 免费池：智谱 GLM-4-Flash → 硅基流动 Qwen3-8B → Groq Llama-3.1-8B
//   2. GLM-5.3-Flash（付费主力，资源包覆盖）
//   3. GLM-5.3-FlashX（付费，仅在前两者失败时）
//   4. DeepSeek（最终兜底，闲时计费）
//
// 任一环节失败（超时 / 429 / 5xx / 空内容）自动降级到下一个。
// ============================================================

import { buildFreeQuotaPlan } from "./free-quota.js";

const DEFAULT_TIMEOUT_MS = 25000;

// ---------------- 每日付费预算护栏 ----------------
// 目的：免费池全挂时自动降级到付费是必要的，但不能无限花钱。
// 规则：当天累计达到上限就**跳过所有付费模型**，只走免费池；
//       免费池也全挂时，直接告诉用户"今日预算已用完"。
// 计费：按次固定估算 0.01 元（比按 token 算保守，且不需要解析 usage）。
// 上限来源：Owner 2026-11-05 明确「每天付费模型可以花五毛，不要吝啬也不要超标」，
// 所以默认 0.5 元，可用环境变量 MODEL_DAILY_BUDGET_RMB 覆盖（成本面板同一口径）。
const DAILY_BUDGET_RMB_DEFAULT = 0.5;
const PAID_COST_PER_CALL_RMB = 0.01;

function dailyBudgetRmb(env) {
  const v = Number(env && env.MODEL_DAILY_BUDGET_RMB);
  return Number.isFinite(v) && v > 0 ? v : DAILY_BUDGET_RMB_DEFAULT;
}

// 读当天已花。读失败时按"已用完"处理（fail-closed）：
// 宁可这一次降级到免费池，也不要在数据库异常时放开付费。
async function readTodayCost(env) {
  try {
    const row = await env.DB
      // 日界按北京时间：UTC 零点是他早上 8 点，会让"今日额度"在早晨莫名清零
      .prepare("SELECT cost_rmb FROM daily_cost WHERE date = date('now', '+8 hours')")
      .first();
    const n = row ? Number(row.cost_rmb) : 0;
    return { ok: true, spent: Number.isFinite(n) ? n : 0 };
  } catch (e) {
    return { ok: false, spent: 0, error: String(e).slice(0, 120) };
  }
}

// 记一笔当天花费（INSERT ... ON CONFLICT DO UPDATE = 原子 upsert）
async function addTodayCost(env, cny) {
  try {
    await env.DB
      .prepare(
        "INSERT INTO daily_cost (date, cost_rmb) VALUES (date('now', '+8 hours'), ?) " +
        "ON CONFLICT(date) DO UPDATE SET cost_rmb = cost_rmb + excluded.cost_rmb"
      )
      .bind(cny)
      .run();
    return true;
  } catch {
    return false;
  }
}

// 用量台账：ai-gateway 早就在写 lifeos_ai_usage，但 /api/ai-chat 走的这条轻量链
// 一次都不写——结果成本面板的「今天调用 N 次」永远是 0，等于面板在说谎。
// 现在每次真实调用（含失败）补一行；拿不到的 token 一律留 NULL，不估算冒充。
async function logUsage(env, row) {
  if (!env || !env.DB) return;
  try {
    const id = "U" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await env.DB.prepare(
      "INSERT INTO lifeos_ai_usage (id, ts, provider, model, task, ok, http_status, error_code, " +
      "free, cost_usd, cost_cny, cost_basis, fell_back, attempts, latency_ms) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15)"
    ).bind(
      id, new Date().toISOString(), String(row.provider || "unknown").slice(0, 40),
      String(row.model || "unknown").slice(0, 60), String(row.task || "chat").slice(0, 20),
      row.ok ? 1 : 0, row.http_status || null, row.error_code ? String(row.error_code).slice(0, 40) : null,
      row.free ? 1 : 0, 0, Number(row.cost_cny || 0),
      row.free ? "free" : (row.ok ? "estimated" : "not_called"),
      row.fell_back ? 1 : 0, Number(row.attempts || 1), Number(row.latency_ms || 0)
    ).run();
  } catch { /* 台账失败绝不能影响回答 */ }
}

// 供 /api/ai/router 展示
export async function budgetStatus(env) {  const limit = dailyBudgetRmb(env);
  const r = await readTodayCost(env);
  return {
    limit_rmb: limit,
    spent_today_rmb: Math.round(r.spent * 10000) / 10000,
    remaining_rmb: Math.max(0, Math.round((limit - r.spent) * 10000) / 10000),
    paid_allowed: r.ok && r.spent < limit,
    cost_per_call_rmb: PAID_COST_PER_CALL_RMB,
    ...(r.ok ? {} : { error: "daily_cost 读取失败，已按预算用完处理", detail: r.error })
  };
}

// 推理模型（GLM-5.3 系列）会先输出 reasoning_content 再给 content。
// max_tokens 太小会把额度全花在思考上、content 为空，所以要单独给足。
const REASONING_MIN_TOKENS = 1400;

const PROVIDERS = {
  zhipu: {
    id: "zhipu",
    name: "智谱 BigModel",
    keyEnv: "ZHIPU_API_KEY",
    baseEnv: "ZHIPU_API_BASE",
    defaultBase: "https://open.bigmodel.cn/api/paas/v4"
  },
  siliconflow: {
    id: "siliconflow",
    name: "硅基流动",
    keyEnv: "SILICONFLOW_API_KEY",
    baseEnv: "SILICONFLOW_API_BASE",
    defaultBase: "https://api.siliconflow.cn/v1"
  },
  groq: {
    id: "groq",
    name: "Groq",
    keyEnv: "GROQ_API_KEY",
    baseEnv: "GROQ_API_BASE",
    defaultBase: "https://api.groq.com/openai/v1"
  },
  modelscope: {
    id: "modelscope",
    name: "魔搭 ModelScope",
    keyEnv: "MODELSCOPE_API_KEY",
    baseEnv: "MODELSCOPE_API_BASE",
    defaultBase: "https://api-inference.modelscope.cn/v1"
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    keyEnv: "OPENROUTER_API_KEY",
    baseEnv: "OPENROUTER_API_BASE",
    defaultBase: "https://openrouter.ai/api/v1"
  },
  tencent: {
    id: "tencent",
    name: "腾讯 MiMo",
    keyEnv: "TENCENT_MIMO_API_KEY",
    baseEnv: "TENCENT_MIMO_API_BASE",
    // 官方给的 curl 用的是 tokenhub，不是 lkeap
    defaultBase: "https://tokenhub.tencentmaas.com/v1"
  },
  radeon: {
    id: "radeon",
    name: "AMD Radeon Cloud",
    keyEnv: "RADEON_API_KEY",
    baseEnv: "RADEON_API_BASE",
    defaultBase: "https://developer.amd.com.cn/radeon/api/v1"
  },
  radeon_qwen: {
    id: "radeon_qwen",
    name: "AMD Radeon Cloud · Qwen",
    keyEnv: "RADEON_API_KEY",
    baseEnv: "RADEON_API_BASE",
    defaultBase: "https://developer.amd.com.cn/radeon/api/v1"
  },
  // 本机 OpenAI 兼容网关：WorkBuddy / 千问办公的会员/免费额度，经 Cloudflare Tunnel 暴露为公网 HTTPS。
  workbuddy: {
    id: "workbuddy",
    name: "WorkBuddy 网关（hy4flash）",
    keyEnv: "WORKBUDDY_API_KEY",
    baseEnv: "WORKBUDDY_API_BASE",
    defaultBase: "http://127.0.0.1:57891/v1"
  },
  qwen_gw: {
    id: "qwen_gw",
    name: "千问办公网关（qwork-auto）",
    keyEnv: "QWEN_GW_API_KEY",
    baseEnv: "QWEN_GW_API_BASE",
    defaultBase: "http://127.0.0.1:8787/v1"
  },
  deepseek: {
  // NVIDIA NIM：官方免费端点，MiniMax M3.1 Flash 免费、40 RPM，不按 token 计费
  nvidia: {
    id: "nvidia",
    name: "NVIDIA NIM",
    keyEnv: "NVIDIA_API_KEY",
    baseEnv: "NVIDIA_API_BASE",
    defaultBase: "https://integrate.api.nvidia.com/v1"
  },
  // MiniMax 官方：付费兜底，缓存读最便宜（$0.015/M）
  // 腾讯 TokenHub 的第二个 key：只授权 minimax-m3.1-flash，和全模型 key 分开
  tencent_mm: {
    id: "tencent_mm",
    name: "腾讯 TokenHub（MiniMax 专用 key）",
    keyEnv: "TENCENT_MINIMAX_API_KEY",
    baseEnv: "TENCENT_MINIMAX_API_BASE",
    defaultBase: "https://tokenhub.tencentmaas.com/v1"
  },
  minimax: {
    id: "minimax",
    name: "MiniMax 官方",
    keyEnv: "MINIMAX_API_KEY",
    baseEnv: "MINIMAX_API_BASE",
    defaultBase: "https://api.minimax.chat/v1"
  },
    id: "deepseek",
    name: "DeepSeek",
    // 复用现有付费通道的 Secret 命名（AI_API_*），不新造变量
    keyEnv: "AI_API_KEY",
    baseEnv: "AI_API_BASE",
    modelEnv: "AI_MODEL",
    defaultBase: "https://api.deepseek.com/v1"
  }
};

// 免费池：按顺序尝试，任一成功即返回。
// 2026-11-17：Owner 指定 WorkBuddy hy4flash 第一、千问 qwork-auto 第二——两条本机会员/免费额度优先消耗。
export const FREE_CHAIN = [
  {
    key: "workbuddy-flash",
    provider: "workbuddy",
    model: "hy4flash",
    label: "WorkBuddy · hy4flash（免费额度）",
    tier: "free",
    // 实测仅回 "hi" 也会先输出 reasoning_content，64 token 会被思考吃光导致 content 为空，
    // 必须按推理模型给足 token（callOnce 的 REASONING_MIN_TOKENS 分支）。默认 300K 上下文。
    reasoning: true,
    timeoutMs: 25000
  },
  {
    key: "qwen-gw-auto",
    provider: "qwen_gw",
    model: "qwork-auto",
    label: "千问办公 · qwork-auto（会员免费，强制思考）",
    tier: "free",
    // 服务端强制思考、关不掉；实测 64 token 会被思考吃光导致 content 为空，按推理模型给足 token。
    reasoning: true,
    timeoutMs: 40000
  },
  {
    key: "zhipu-free",
    provider: "zhipu",
    model: "glm-4-flash-250414",
    label: "智谱 GLM-4-Flash（免费）",
    tier: "free"
  },
  {
    key: "siliconflow-free",
    provider: "siliconflow",
    model: "Qwen/Qwen3-8B",
    label: "硅基流动 Qwen3-8B（免费）",
    tier: "free"
  },
  {
    key: "modelscope-free",
    provider: "modelscope",
    // 账号里没有 Qwen2.5-7B-Instruct（400 no provider supported），改用可用的 Qwen3.8-Flash-Next
    model: "Qwen/Qwen3.8-Flash-Next",
    label: "魔搭 Qwen3.8-Flash-Next（免费）",
    tier: "free"
  },
  {
    key: "openrouter-free",
    provider: "openrouter",
    model: "openrouter/free",
    label: "OpenRouter 免费路由（兜底）",
    tier: "free",
    // 2026-11-17 官方 API 实测：openrouter/free pricing=0/0（只路由 $0 模型，不产生费用）；
    // 千万别改回 openrouter/auto——它 pricing=-1/-1，按实际路由模型计费。
    warning: "免费路由器只路由 $0 模型，不产生费用；但可能排队或 429，只作最后兜底"
  },
  {
    key: "tencent-mimo-free",
    provider: "tencent",
    model: "mimo-v2.6-flash",
    label: "腾讯 MiMo v2.6 Flash（免费额度）",
    tier: "free",
    // 实测：短 prompt 4.8s 能通，但带 1 万字档案上下文时 30s 仍未返回。
    // 它在链尾，与其让用户干等 30 秒，不如 15 秒就放弃、交给下一个。
    timeoutMs: 15000
  },
  {
    key: "radeon-deepseek",
    provider: "radeon",
    // 官方卡片上的 Model 字段就是 DeepSeek-V4-Flash（0731 是版本标签，不是 id）
    model: "DeepSeek-V4-Flash",
    label: "AMD Radeon Cloud · DeepSeek-V4-Flash（免费）",
    tier: "free",
    // 定位：免费长文/档案问答的兜底。点数参考 输入 0.14 / 输出 0.28 / 缓存读 0.0028 pts per 1M tokens，
    // points 只表示相对用量、不是扣费；每日上限未公布，所以放在免费池末位，等稳定性有证据后再考虑前置。
    timeoutMs: 25000
  }
];

// 通用链：只在用户手动选择时启用，不进 auto。
// 实测 Qwen3.8-27B 的通用/代码/数学正确，但单次 6–8 秒；放进 auto 会把普通问答拖慢。
// 档案问答慢且易超时，所以它也不进查询链；档案由 radeon-deepseek 负责。
export const GENERAL_CHAIN = [
  {
    key: "radeon-qwen",
    provider: "radeon_qwen",
    model: "Qwen3.8-27B",
    label: "AMD Radeon Cloud · Qwen3.8-27B（免费）",
    tier: "free",
    timeoutMs: 30000
  }
];

// 小任务链（意图判断 / 关键词扩写 / 安全灰度）：只走轻量快速模型，失败再落到免费池。
// 为什么单列：M3.1 Flash 的推理 token 按输出计费，写长答案不划算，但做分类很合适；
// 而且绝不能让「判一句话是记录还是查询」占用长文回答的模型配额。
export const SMALL_CHAIN = [
  // 实测（2026-11-06）：MiniMax 平均 2,904ms、GLM 1,725ms —— 路由要的是快，GLM 放回第一位；MiniMax 留作次选
  { key: "zhipu-small", provider: "zhipu", model: "glm-4-flash-250414", label: "GLM-4-Flash（小任务首选，实测 1.7s）", tier: "free", small: true, timeoutMs: 8000 },
  { key: "tencent-mm-flash", provider: "tencent_mm", model: "minimax-m3.1-flash", label: "MiniMax M3.1 Flash @ TokenHub（专用 key）", tier: "free", small: true, timeoutMs: 8000 },
  { key: "tencent-tokenhub-minimax", provider: "tencent", model: "minimax-m3.1-flash", label: "MiniMax M3.1 Flash @ 腾讯 TokenHub（新人 100 万 tokens）", tier: "free", small: true, thinkPad: true, timeoutMs: 12000 },
  { key: "modelscope-minimax-m3", provider: "modelscope", model: "MiniMax/MiniMax-M3", label: "MiniMax M3 @ 魔搭（免费额度）", tier: "free", small: true, timeoutMs: 8000 },
  {
    key: "nvidia-minimax",
    provider: "nvidia",
    model: "minimaxai/minimax-m3.1-flash",
    label: "MiniMax M3.1 Flash @ NVIDIA NIM（免费）",
    tier: "free",
    small: true,
    timeoutMs: 8000
  },
  {
    key: "minimax-official",
    provider: "minimax",
    model: "MiniMax-M3.1-Flash",
    label: "MiniMax M3.1 Flash（官方）",
    tier: "paid",
    small: true,
    timeoutMs: 8000
  }
];

// 付费链：仅在免费池全挂、或用户显式指定时才会走到
// 低频高质量池：每天额度极小，只允许“终稿润色/疑难裁决”这类单次任务，绝不进批量队列
export const QUALITY_CHAIN = [];   // SambaNova 免费层实测 429（全部模型 high demand），2026-11-06 移除

export const PAID_CHAIN = [
  {
    key: "glm-5.3-flash",
    provider: "zhipu",
    model: "glm-5.3-flash",
    label: "GLM-5.3-Flash（付费主力）",
    tier: "paid",
    reasoning: true
  },
  {
    key: "glm-5.3-flashx",
    provider: "zhipu",
    model: "glm-5.3-flashx",
    label: "GLM-5.3-FlashX（付费）",
    tier: "paid",
    reasoning: true
  },
  {
    key: "deepseek",
    provider: "deepseek",
    model: "deepseek-chat",
    label: "DeepSeek（兜底）",
    tier: "paid"
  }
];

function providerConfig(env, id) {
  const p = PROVIDERS[id];
  if (!p) return null;
  const key = String(env[p.keyEnv] || "").trim();
  // 短于 16 字符基本不可能是真 Key。实测有人在 cmd 里用 Ctrl+V 粘贴，
  // 存进去的是单个控制字符 \x16 —— 这类垃圾值必须当成"未配置"，
  // 否则界面显示 ✅ 但每次调用都 400。
  if (key.length < 16) return null;
  const base = String(env[p.baseEnv] || "").trim().replace(/\/+$/, "") || p.defaultBase;
  return { ...p, key, base };
}

// 各提供商的模型名允许用环境变量覆盖——模型会下线改名，不该每次都改代码。
// 注意：zhipu 刻意不接 ZHIPU_MODEL，那是 ai-gateway 给助理用的槽位，共用会互相牵连。
const MODEL_ENV = {
  deepseek: "AI_MODEL",
  openrouter: "OPENROUTER_MODEL",
  modelscope: "MODELSCOPE_MODEL",
  siliconflow: "SILICONFLOW_MODEL",
  tencent: "TENCENT_MIMO_MODEL",
  radeon: "RADEON_MODEL",
  radeon_qwen: "RADEON_QWEN_MODEL",
  workbuddy: "WORKBUDDY_MODEL",
  qwen_gw: "QWEN_GW_MODEL"
};

function resolveModel(env, cand) {
  const envName = MODEL_ENV[cand.provider];
  if (envName) {
    const m = String(env[envName] || "").trim();
    if (m) return m;
  }
  return cand.model;
}

// 前端偏好 → 候选。找不到就退回 auto，不报错。
export function resolvePreference(prefer) {
  const p = String(prefer || "auto").trim().toLowerCase();
  if (!p || p === "auto") return null;
  const all = FREE_CHAIN.concat(GENERAL_CHAIN).concat(PAID_CHAIN).concat(QUALITY_CHAIN);
  return all.find((c) => c.key.toLowerCase() === p || c.model.toLowerCase() === p) || null;
}

// 组装尝试顺序：
//   auto      → 免费池 → 付费链
//   指定模型  → 该模型 → 免费池 → 其余付费（失败时降级到 auto 链）
export function buildChain(env, opts) {
  const o = opts || {};
  let pool = o.freeOnly ? FREE_CHAIN : FREE_CHAIN.concat(PAID_CHAIN);
  // 小任务：先用轻量链，再落免费池；付费链只在预算允许时由 callModel 决定是否走到
  if (o.role === "small") pool = SMALL_CHAIN.concat(FREE_CHAIN);
  const preferred = resolvePreference(o.prefer);
  const chain = preferred ? [preferred].concat(pool.filter((c) => c.key !== preferred.key)) : pool.slice();
  return chain.filter((c) => !!providerConfig(env, c.provider));
}

// ============================================================
// 免费池顺序覆盖（设置面板 ↑↓ 用）
//
// 口径：代码里的 FREE_CHAIN 顺序是默认值，也是唯一兜底；KV 只存一份 key 列表。
// 三条硬约束：
//   1. 覆盖只作用于 FREE_CHAIN 成员，且不跨层挪位置 —— 小任务链、付费链的位置不受影响；
//   2. KV 里没有、写坏了、读失败，一律回落代码顺序，绝不因为一个覆盖把链打断；
//   3. 未知 key 直接丢弃，面板改出来的顺序不会因为一次改名而卡死。
// ============================================================

export const FREE_ORDER_KEY = "dq:model_order_v1";
const FREE_KEY_SET = new Set(FREE_CHAIN.map((c) => c.key));
let orderMemo = { ts: 0, keys: null };

export function invalidateFreeOrder() { orderMemo = { ts: 0, keys: null }; }

export async function getFreeOrder(env, ttlMs) {
  const ttl = ttlMs || 60000;
  if (!env || !env.KV) return [];
  if (orderMemo.keys && Date.now() - orderMemo.ts < ttl) return orderMemo.keys;
  let keys = [];
  try {
    const v = await env.KV.get(FREE_ORDER_KEY, "json");
    if (Array.isArray(v)) keys = v.filter((x) => typeof x === "string" && FREE_KEY_SET.has(x));
  } catch { keys = []; }
  orderMemo = { ts: Date.now(), keys };
  return keys;
}

// 只重排"属于免费池的那些槽位"：槽位本身的位置不变，SMALL/PAID 的原位次保持不动。
export function applyFreeOrder(list, orderKeys) {
  const out = Array.isArray(list) ? list.slice() : [];
  if (!Array.isArray(orderKeys) || !orderKeys.length) return out;
  const slots = [];
  const items = [];
  out.forEach((c, i) => { if (c && FREE_KEY_SET.has(c.key)) { slots.push(i); items.push(c); } });
  if (items.length < 2) return out;
  const rank = new Map(orderKeys.filter((k) => FREE_KEY_SET.has(k)).map((k, i) => [k, i]));
  const big = Number.MAX_SAFE_INTEGER;
  items.sort((a, b) => (rank.has(a.key) ? rank.get(a.key) : big) - (rank.has(b.key) ? rank.get(b.key) : big));
  slots.forEach((pos, i) => { out[pos] = items[i]; });
  return out;
}

// 当前生效的免费池顺序（含覆盖），面板与调试都用这一份。
export function effectiveFreeOrder(orderKeys) {
  return applyFreeOrder(FREE_CHAIN, orderKeys || []).map((c) => c.key);
}

// 移动一个模型：dir=-1 上移、dir=+1 下移、dir=0 恢复默认。返回新顺序。
// 写 KV 失败要如实报错，不能假装改好了（他改完立刻要点下一条验证）。
export async function moveFreeModel(env, key, dir) {
  if (!env || !env.KV) return { ok: false, code: "kv_not_bound" };
  const stored = await getFreeOrder(env);
  const cur = effectiveFreeOrder(stored);
  if (Number(dir) === 0) {
    try { await env.KV.delete(FREE_ORDER_KEY); } catch (e) { return { ok: false, code: "kv_write_failed" }; }
    invalidateFreeOrder();
    return { ok: true, order: effectiveFreeOrder([]), reset: true };
  }
  if (!FREE_KEY_SET.has(key)) return { ok: false, code: "unknown_model_key" };
  const step = Number(dir) < 0 ? -1 : 1;
  const from = cur.indexOf(key);
  const to = Math.min(cur.length - 1, Math.max(0, from + step));
  if (from < 0) return { ok: false, code: "unknown_model_key" };
  if (to === from) return { ok: true, order: cur, from: from + 1, to: from + 1, unchanged: true };
  cur.splice(to, 0, cur.splice(from, 1)[0]);
  try { await env.KV.put(FREE_ORDER_KEY, JSON.stringify(cur)); } catch (e) { return { ok: false, code: "kv_write_failed" }; }
  invalidateFreeOrder();
  return { ok: true, order: cur, from: from + 1, to: to + 1, moved: key };
}

// 单次调用。返回 { ok, text, model, provider, label, tier, code, detail, ms }
async function callOnce(env, cand, args) {
  const cfg = providerConfig(env, cand.provider);
  if (!cfg) return { ok: false, code: "not_configured", label: cand.label };

  const model = resolveModel(env, cand);
  const started = Date.now();
  // 小任务只允许很短输出：这类调用一旦放任思考，1–2 个字的结论也会烧掉上千 token
  const smallCap = cand.small ? (cand.thinkPad ? 900 : (args.maxTokens || 150)) : 0;   // 会思考的模型：150 会被思考吃光，content 为空
  const maxTokens = smallCap || (cand.reasoning ? Math.max(args.maxTokens || 0, REASONING_MIN_TOKENS) : (args.maxTokens || 700));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cand.timeoutMs || args.timeoutMs || DEFAULT_TIMEOUT_MS);

  try {
    const res = await fetch(cfg.base + "/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + cfg.key,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model,
        messages: args.messages,
        max_tokens: maxTokens,
        temperature: args.temperature === undefined ? 0.3 : args.temperature
      }),
      signal: ctrl.signal
    });

    // 先取文本再解析：错误响应未必是 JSON，直接 .json() 会把有用的报错信息吞掉
    const raw = await res.text().catch(() => "");
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }
    const ms = Date.now() - started;

    if (!res.ok) {
      const inner = (data && data.error && (data.error.code || data.error.type || data.error.message)) || "";
      return {
        ok: false,
        code: "http_" + res.status + (inner ? ":" + inner : ""),
        detail: raw.slice(0, 200),
        label: cand.label,
        ms
      };
    }

    const msg = (data && data.choices && data.choices[0] && data.choices[0].message) || {};
    const text = String(msg.content || "").trim();

    if (!text) {
      // 推理模型把额度全用在 reasoning 上时会走到这里：当作失败，降级
      const reasonLen = String(msg.reasoning_content || "").length;
      return {
        ok: false,
        code: reasonLen ? "empty_content_reasoning_only" : "empty_content",
        label: cand.label,
        ms
      };
    }

    return {
      ok: true,
      text,
      model,
      provider: cand.provider,
      provider_name: cfg.name,
      label: cand.label,
      tier: cand.tier,
      ms
    };
  } catch (e) {
    return {
      ok: false,
      code: e && e.name === "AbortError" ? "timeout" : ("network:" + String(e).slice(0, 80)),
      label: cand.label,
      ms: Date.now() - started
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 统一调用层。
 * @param {object} env Worker 环境
 * @param {object} args { messages, maxTokens, temperature, timeoutMs, prefer, freeOnly }
 * @returns {{ok:boolean,text?:string,model?:string,label?:string,tier?:string,
 *            ms:number, attempts:Array, degraded:boolean}}
 */
// 流式调用：把上游 SSE 原样交给调用方逐块转发。
// 不引入 Durable Objects —— Worker 等待上游网络 I/O 时不消耗 CPU 时间，
// 所以 10ms CPU 预算不构成问题；少一个组件、少一份配置、少一类故障。
export async function callModelStream(env, args) {
  const a = args || {};
  const chain = applyFreeOrder(
    buildChain(env, { prefer: a.prefer, role: a.role, freeOnly: a.freeOnly !== false }),
    await getFreeOrder(env)
  );
  for (const cand of chain) {
    const cfg = providerConfig(env, cand.provider);
    if (!cfg) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    try {
      const res = await fetch(cfg.base + "/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + cfg.key,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: resolveModel(env, cand),
          messages: a.messages,
          max_tokens: cand.small ? (a.maxTokens || 150) : (cand.reasoning ? Math.max(a.maxTokens || 0, REASONING_MIN_TOKENS) : (a.maxTokens || 700)),
          temperature: a.temperature === undefined ? 0 : a.temperature,
          stream: true
        }),
        signal: ctrl.signal
      });
      if (!res.ok || !res.body) { clearTimeout(timer); continue; }
      return {
        ok: true, body: res.body, model: resolveModel(env, cand),
        label: cand.label, provider: cand.provider, tier: cand.tier, timer, ctrl
      };
    } catch { clearTimeout(timer); continue; }
  }
  return { ok: false, code: "stream_all_failed" };
}

export async function callModel(env, args) {
  const a = args || {};
  const chain = applyFreeOrder(
    buildChain(env, { prefer: a.prefer, role: a.role, freeOnly: a.freeOnly }),
    await getFreeOrder(env)
  );

  if (!chain.length) {
    return {
      ok: false,
      code: "no_route",
      ms: 0,
      attempts: [],
      degraded: false,
      detail: "没有任何已配置的模型通道（检查 ZHIPU_API_KEY / SILICONFLOW_API_KEY / GROQ_API_KEY / AI_API_KEY）"
    };
  }

  const attempts = [];
  const started = Date.now();

  // 只有在链里真的有付费候选时才读预算，避免白白打一次 D1
  const hasPaid = chain.some((c) => c.tier === "paid");
  let budget = { allowed: true, spent: 0, readable: true };
  if (hasPaid) {
    const r = await readTodayCost(env);
    budget = {
      allowed: r.ok && r.spent < dailyBudgetRmb(env),
      spent: r.spent,
      readable: r.ok,
      error: r.error
    };
  }

  let budgetBlocked = false;
  let charged = 0;

  for (const cand of chain) {
    // 超预算：付费档位一律跳过，只走免费池
    if (cand.tier === "paid" && !budget.allowed) {
      budgetBlocked = true;
      attempts.push({
        key: cand.key, label: cand.label, tier: cand.tier,
        ok: false, code: "skipped_budget_exhausted", ms: 0
      });
      continue;
    }

    const r = await callOnce(env, cand, a);
    attempts.push({
      key: cand.key,
      label: cand.label,
      tier: cand.tier,
      ok: !!r.ok,
      code: r.code || null,
      detail: r.detail || null,
      ms: r.ms || 0
    });

    if (r.ok) {
      // 付费成功才记账，免费的不记
      if (cand.tier === "paid") {
        const saved = await addTodayCost(env, PAID_COST_PER_CALL_RMB);
        charged = saved ? PAID_COST_PER_CALL_RMB : 0;
      }
      await logUsage(env, {
        provider: r.provider || cand.key, model: r.model || cand.label,
        task: a.task || "chat", ok: true, free: cand.tier !== "paid", cost_cny: charged,
        fell_back: attempts.length > 1, attempts: attempts.length, latency_ms: Date.now() - started
      });
      return {
        ok: true,
        text: r.text,
        model: r.model,
        provider: r.provider,
        provider_name: r.provider_name,
        label: r.label,
        tier: r.tier,
        ms: Date.now() - started,
        attempts,
        degraded: attempts.length > 1,
        cost_rmb: charged,
        budget: {
          limit_rmb: dailyBudgetRmb(env),
          spent_before_rmb: Math.round(budget.spent * 10000) / 10000,
          paid_allowed: budget.allowed
        }
      };
    }
  }

  // 全链失败也要留一行台账，否则「今天失败了 N 次」在面板上是隐形的。
  const last = attempts[attempts.length - 1] || {};
  await logUsage(env, {
    provider: last.key || "none", model: last.label || "none", task: a.task || "chat",
    ok: false, free: true, error_code: budgetBlocked ? "budget_exhausted" : (last.code || "all_failed"),
    fell_back: true, attempts: attempts.length, latency_ms: Date.now() - started
  });

  return {
    ok: false,
    code: budgetBlocked ? "budget_exhausted" : "all_failed",
    ms: Date.now() - started,
    attempts,
    degraded: true,
    detail: attempts.map((x) => x.label + "=" + (x.code || "fail")).join("; ").slice(0, 300),
    budget: {
      limit_rmb: dailyBudgetRmb(env),
      spent_today_rmb: Math.round(budget.spent * 10000) / 10000,
      paid_allowed: budget.allowed
    },
    user_message: budgetBlocked
      ? "今日付费预算已用完，请明天再试"
      : "所有模型通道都不可用，请检查免费池与付费通道配置"
  };
}

// 诊断用：列出各提供商当前账号可用的模型 id。
// 用途：模型名写错（下线/改名/无权限）时，直接看真实清单，不靠猜。
// 只打配置里写死的 baseUrl，不接受外部传入的 URL。
export async function listProviderModels(env) {
  const ids = Object.keys(PROVIDERS);
  const out = [];
  for (const id of ids) {
    const cfg = providerConfig(env, id);
    if (!cfg) {
      out.push({ provider: id, configured: false });
      continue;
    }
    const url = cfg.base + "/models";
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: { "Authorization": "Bearer " + cfg.key }
      });
      const raw = await res.text().catch(() => "");
      let models = [];
      try {
        const j = JSON.parse(raw);
        const arr = (j && (j.data || j.models)) || [];
        models = arr.map((m) => (typeof m === "string" ? m : (m.id || m.name))).filter(Boolean);
      } catch { /* 非 JSON，保留原文 */ }
      out.push({
        provider: id,
        configured: true,
        url,
        status: res.status,
        count: models.length,
        // 只给前 40 个，避免响应过大
        models: models.slice(0, 40),
        ...(models.length ? {} : { body: raw.slice(0, 300) })
      });
    } catch (e) {
      out.push({ provider: id, configured: true, url, error: String(e).slice(0, 160) });
    }
  }
  return out;
}

// 诊断用：对每个已配置通道发一次最小请求，把原始状态/头/体带回来。
// 只打配置里写死的 baseUrl，不接受外部传入的 URL（避免变成 SSRF 跳板）。
// scope（第 2 个参数，取自 ?scope=）三种用法：
//   缺省 / "free" → 只打免费链，绝不给付费通道发请求（对齐"免费失败即暂缓"的硬规则）
//   "all"        → 明确要把付费链一起打，只有排查付费时才用
//   "provider:x" 或 "key:x" → 只打匹配的那一条，换 tunnel、改 base 后点对点验收用
export async function probeProviders(env, scope) {
  const s = String(scope || "free");
  let all = s === "all"
    ? FREE_CHAIN.concat(GENERAL_CHAIN).concat(PAID_CHAIN)
    : FREE_CHAIN.concat(GENERAL_CHAIN);
  const one = /^(?:provider|key):(.+)$/.exec(s);
  if (one) all = all.filter((c) => c.provider === one[1] || c.key === one[1]);
  const out = [];
  for (const cand of all) {
    const cfg = providerConfig(env, cand.provider);
    if (!cfg) {
      out.push({ key: cand.key, configured: false });
      continue;
    }
    const url = cfg.base + "/chat/completions";
    const started = Date.now();
    // 诊断 Key 形态（不泄露完整值）：长度、是否含空白、前 4 位
    const keyMeta = {
      key_shape: /\s/.test(cfg.key) ? "has_whitespace"
        : (cfg.key.length < 16 ? "too_short" : "ok")
    };
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Authorization": "Bearer " + cfg.key, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: resolveModel(env, cand),
          messages: [{ role: "user", content: "hi" }],
          max_tokens: 8
        })
      });
      const raw = await res.text().catch(() => "");
      out.push({
        key: cand.key,
        configured: true,
        url,
        model: resolveModel(env, cand),
        ...keyMeta,
        status: res.status,
        ms: Date.now() - started,
        content_type: res.headers.get("content-type"),
        server: res.headers.get("server"),
        cf_ray: res.headers.get("cf-ray") ? "yes" : null,
        body_len: raw.length,
        body: raw.slice(0, 300)
      });
    } catch (e) {
      out.push({
        key: cand.key,
        configured: true,
        url,
        ...keyMeta,
        error: (e && e.name) + ": " + String(e).slice(0, 160),
        ms: Date.now() - started
      });
    }
  }
  return out;
}

// ============================================================
// 额度监控（GET /api/quota）
//
// 能查的自动查，查不到的老实说"手动查看"，绝不编一个数字出来。
// 已确认存在的余额端点（2026-11-04 实测，假 Key 返回 401 说明路径正确）：
//   OpenRouter  GET https://openrouter.ai/api/v1/credits
//               GET https://openrouter.ai/api/v1/key
//   ModelScope  GET https://modelscope.cn/openapi/v1/magicubes/balance
//   DeepSeek    GET https://api.deepseek.com/user/balance
// 智谱 / 硅基流动 / 腾讯：官方没有余额查询 API，只能给控制台链接。
// ============================================================

const MANUAL = {
  zhipu: { provider: "智谱 BigModel", url: "https://open.bigmodel.cn/usercenter/resourcepack" },
  siliconflow: { provider: "硅基流动", url: "https://cloud.siliconflow.cn/account/charge" },
  tencent: { provider: "腾讯 MiMo", url: "https://console.cloud.tencent.com/lkeap" },
  radeon: { provider: "AMD Radeon Cloud", url: "https://developer.amd.com.cn/radeon/tokenfactory" }
};

function grade(v, greenAt, yellowAt) {
  if (v === null || v === undefined || !Number.isFinite(v)) return "unknown";
  if (v >= greenAt) return "green";
  if (v >= yellowAt) return "yellow";
  return "red";
}

async function getJson(url, key, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { "Authorization": "Bearer " + key, "Accept": "application/json" },
      signal: ctrl.signal
    });
    const raw = await res.text().catch(() => "");
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }
    return { ok: res.ok, status: res.status, data, raw: raw.slice(0, 300) };
  } catch (e) {
    return { ok: false, status: 0, data: null, raw: String(e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

async function quotaOpenRouter(env) {
  const cfg = providerConfig(env, "openrouter");
  if (!cfg) return { provider: "OpenRouter", status: "not_configured", unit: "credits", available: null };

  // 注意：cfg.base 本身已经是 https://openrouter.ai/api/v1，
  // 之前在这里再拼一次 /api/v1 就变成了 /api/api/v1/credits（404）。
  const root = cfg.base.replace(/\/+$/, "");
  const [credits, keyInfo] = await Promise.all([
    getJson(root + "/credits", cfg.key),
    getJson(root + "/key", cfg.key)
  ]);

  const c = (credits.data && credits.data.data) || {};
  const k = (keyInfo.data && keyInfo.data.data) || {};

  // /credits 给账户总额，/key 给这把 Key 的剩余额度与今日用量
  let available = null;
  if (typeof k.limit_remaining === "number") available = k.limit_remaining;
  else if (typeof c.total_credits === "number" && typeof c.total_usage === "number") {
    available = c.total_credits - c.total_usage;
  }

  if (available === null) {
    return {
      provider: "OpenRouter", unit: "credits", available: null, status: "manual_check",
      url: "https://openrouter.ai/settings/credits",
      detail: credits.ok || keyInfo.ok ? "接口有响应但没解析到余额字段" : ("查询失败 HTTP " + credits.status),
      raw: (credits.raw || keyInfo.raw || "").slice(0, 160)
    };
  }

  // 当前用的是 openrouter/free 这类免费模型，不消耗 credits。
  // 这时候余额 0 不该标红——那会让人误以为通道坏了。
  const usedModel = String(resolveModel(env, { provider: "openrouter", model: "openrouter/free" }) || "");
  const isFreeModel = /free/i.test(usedModel);

  return {
    provider: "OpenRouter",
    available: Math.round(available * 10000) / 10000,
    unit: "credits",
    status: isFreeModel ? "green" : grade(available, 5, 1),
    reachable: true,
    ...(isFreeModel ? { note: "当前模型 " + usedModel + " 为免费模型，不消耗 credits" } : {}),
    usage_daily: typeof k.usage_daily === "number" ? k.usage_daily : null,
    total_credits: typeof c.total_credits === "number" ? c.total_credits : null,
    total_usage: typeof c.total_usage === "number" ? c.total_usage : null
  };
}

async function quotaModelScope(env) {
  const cfg = providerConfig(env, "modelscope");
  if (!cfg) return { provider: "魔搭 ModelScope", status: "not_configured", unit: "次/天", available: null };

  // 2026-11-10 修正：API-Inference 的免费额度是“每日 2000 次（所有模型合计）”，
  // 不是魔粒余额。旧实现查 magicubes/balance，把算力余额当成调用额度，页面会误报“50 魔粒、将尽”。
  const reachable = await probeReachable(env, "modelscope");
  return {
    provider: "魔搭 ModelScope",
    available: null,
    unit: "次/天",
    status: reachable ? "ok" : "unavailable",
    reachable,
    url: "https://modelscope.cn/docs/model-service/API-Inference/intro",
    detail: reachable
      ? "API-Inference 每日 2000 次（所有模型合计），北京时间 0 点重置；单模型另有日限。魔粒是算力额度，不是调用额度。"
      : "无法连接（Key 失效或端点不可达）"
  };
}

async function quotaDeepSeek(env) {
  const cfg = providerConfig(env, "deepseek");
  if (!cfg) return { provider: "DeepSeek", status: "not_configured", unit: "CNY", available: null };

  const root = cfg.base.replace(/\/v1\/?$/, "");
  const r = await getJson(root + "/user/balance", cfg.key);
  const infos = (r.data && r.data.balance_infos) || [];
  const cny = infos.find((x) => x && x.currency === "CNY") || infos[0];

  const dsBal = cny ? Number(cny.total_balance) : NaN;
  if (!cny || !Number.isFinite(dsBal)) {
    return {
      provider: "DeepSeek", unit: "CNY", available: null, status: "manual_check",
      url: "https://platform.deepseek.com/top_up",
      detail: r.ok ? "接口有响应但没有 balance_infos" : ("查询失败 HTTP " + r.status),
      raw: r.raw.slice(0, 160)
    };
  }
  return {
    provider: "DeepSeek",
    available: Math.round(dsBal * 10000) / 10000,
    unit: "CNY",
    status: grade(dsBal, 10, 3),
    reachable: true,
    is_available: !!(r.data && r.data.is_available)
  };
}

// 连通性探测：GET /models 能 200 就说明 Key 有效、端点可达。
// 用于那些没有余额接口的提供商（智谱 / 硅基流动 / 腾讯），
// 让前端的绿点反映真实状态，而不是写死的装饰。
async function probeReachable(env, providerId, timeoutMs) {
  const cfg = providerConfig(env, providerId);
  if (!cfg) return false;
  const r = await getJson(cfg.base + "/models", cfg.key, timeoutMs || 6000);
  return r.ok;
}

async function quotaManual(env, providerId) {
  // 未知提供商也要给出可读结果，不能因为少了目录项就 500
  const m = MANUAL[providerId] || { provider: providerId, url: "" };
  const reachable = await probeReachable(env, providerId);
  return {
    provider: m.provider,
    available: null,
    unit: null,
    // 没有余额接口，但连通性是真的：连不上就是 unavailable
    status: reachable ? "ok" : "unavailable",
    reachable,
    url: m.url,
    detail: reachable
      ? "官方未提供余额接口，连通正常"
      : "无法连接（Key 失效或端点不可达）"
  };
}

async function buildQuota(env) {
  const results = await Promise.all([
    quotaOpenRouter(env),
    quotaModelScope(env),
    quotaDeepSeek(env),
    quotaManual(env, "zhipu"),
    quotaManual(env, "siliconflow"),
    quotaManual(env, "tencent"),
    quotaManual(env, "radeon")
  ]);
  return results;
}

// 额度报告（带 KV 缓存）
// 缓存的意义：点开设置面板时不该让用户等 6 次网络往返。
// 90 秒内的重复打开直接返回缓存，秒开；超过 TTL 才重新探测。
// 注意：探测走 GET /models，不生成 token，**不消耗任何模型额度**。
const QUOTA_CACHE_KEY = "quota:report:v1";
const QUOTA_CACHE_TTL_S = 90;

export async function quotaReportCached(env, force) {
  if (!force && env.KV) {
    try {
      const hit = await env.KV.get(QUOTA_CACHE_KEY, "json");
      if (hit && Array.isArray(hit.quotas) && hit.at) {
        const age = Math.floor((Date.now() - hit.at) / 1000);
        if (age <= QUOTA_CACHE_TTL_S) {
          const free_quota = hit.free_quota || await buildFreeQuotaPlan(env);
          return { quotas: hit.quotas, free_quota, cached: true, age_s: age };
        }
      }
    } catch { /* 缓存异常就当没有，继续实时探测 */ }
  }

  const quotas = await buildQuota(env);
  const free_quota = await buildFreeQuotaPlan(env);

  if (env.KV) {
    try {
      await env.KV.put(
        QUOTA_CACHE_KEY,
        JSON.stringify({ at: Date.now(), quotas, free_quota }),
        { expirationTtl: 600 }
      );
    } catch { /* 写缓存失败不影响返回 */ }
  }
  return { quotas, free_quota, cached: false, age_s: 0 };
}

// 单家查询：前端逐个请求、逐个刷新，避免"全等最慢那一家"。
// 每家有独立 KV 缓存键，互不影响。
export async function quotaOne(env, providerId, force) {
  const cacheKey = "quota:p:v1:" + providerId;

  if (!force && env.KV) {
    try {
      const hit = await env.KV.get(cacheKey, "json");
      if (hit && hit.item && hit.at && (Date.now() - hit.at) <= QUOTA_CACHE_TTL_S * 1000) {
        return { ...hit.item, cached: true, age_s: Math.floor((Date.now() - hit.at) / 1000) };
      }
    } catch { /* 缓存异常就实时查 */ }
  }

  let item;
  if (providerId === "openrouter") item = await quotaOpenRouter(env);
  else if (providerId === "modelscope") item = await quotaModelScope(env);
  else if (providerId === "deepseek") item = await quotaDeepSeek(env);
  else item = await quotaManual(env, providerId);

  item.key = providerId;

  if (env.KV) {
    try {
      await env.KV.put(cacheKey, JSON.stringify({ at: Date.now(), item }), { expirationTtl: 600 });
    } catch { /* 写缓存失败不影响返回 */ }
  }
  return { ...item, cached: false, age_s: 0 };
}

// 供 /api/ai-chat 与调试页展示：哪些通道配好了（只报状态，不泄露密钥）
export function routerStatus(env, orderKeys) {
  const ov = Array.isArray(orderKeys) && orderKeys.length ? orderKeys : [];
  const all = FREE_CHAIN.concat(GENERAL_CHAIN).concat(PAID_CHAIN);
  const warnings = [];
  for (const c of all) {
    if (c.warning) warnings.push({ key: c.key, warning: c.warning });
    if (!providerConfig(env, c.provider)) {
      const p = PROVIDERS[c.provider];
      warnings.push({
        key: c.key,
        warning: "缺少 Secret " + (p ? p.keyEnv : "?") + "，该通道会被自动跳过"
      });
    }
  }
  return {
    order: applyFreeOrder(all, ov).map((c) => ({
      key: c.key,
      label: c.label,
      tier: c.tier,
      model: resolveModel(env, c),
      provider: c.provider,
      configured: !!providerConfig(env, c.provider),
      key_env: PROVIDERS[c.provider] ? PROVIDERS[c.provider].keyEnv : null
    })),
    order_source: ov.length ? "kv" : "code",
    warnings
  };
}
