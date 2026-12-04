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

// P1-6（2026-11-24）：网关预算闸门用的只读版本。
// 与 readTodayCost 同一条 SQL、同一北京时间日界，只是走 .all() —— 单测里的
// 桩 DB 只提供 all()/run()，付费链的闸门在测试里也必须真的被走到（不能因为
// 取数形状不同被静默旁路）。读失败一律 fail-closed，口径和 readTodayCost 一致。
export async function readTodayCostAll(env) {
  try {
    const r = await env.DB
      .prepare("SELECT cost_rmb FROM daily_cost WHERE date = date('now', '+8 hours')")
      .all();
    const row = (r && r.results && r.results[0]) || null;
    const n = row ? Number(row.cost_rmb) : 0;
    return { ok: true, spent: Number.isFinite(n) ? n : 0 };
  } catch (e) {
    return { ok: false, spent: 0, error: String(e).slice(0, 120) };
  }
}

// 用量台账：ai-gateway 早就在写 lifeos_ai_usage，但 /api/ai-chat 走的这条轻量链
// 一次都不写——结果成本面板的「今天调用 N 次」永远是 0，等于面板在说谎。
//
// token 口径（2026-11-17 所有者定的 P0）：
//   · 上游回了 usage → 写真值，token_source='api'；
//   · 上游没回 usage → 按字符估算也写进库，但 token_source='estimated'，
//     面板和额度计划据此把"供应商实际数据"和"系统估算"分开说，估算绝不冒充实数；
//   · 失败行 token 两列留 NULL、token_source='unavailable'——没发生的事不能编数字。
// 为什么非写不可：Workers AI 按 neurons、Radeon 按 token 点数计额度，
// 这两列以前永远是 NULL，"今日已用"就永远算成 0，等于那两个池子的进度条是假的。
async function logUsage(env, row) {
  if (!env || !env.DB) return;
  try {
    const id = "U" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const pin = row.ok && Number(row.prompt_tokens) > 0 ? Math.round(Number(row.prompt_tokens)) : null;
    const pout = row.ok && Number(row.completion_tokens) > 0 ? Math.round(Number(row.completion_tokens)) : null;
    await env.DB.prepare(
      "INSERT INTO lifeos_ai_usage (id, ts, provider, model, task, ok, http_status, error_code, " +
      "free, cost_usd, cost_cny, cost_basis, fell_back, attempts, latency_ms, " +
      "prompt_tokens, completion_tokens, token_source) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18)"
    ).bind(
      id, new Date().toISOString(), String(row.provider || "unknown").slice(0, 40),
      String(row.model || "unknown").slice(0, 60), String(row.task || "chat").slice(0, 20),
      row.ok ? 1 : 0, row.http_status || null, row.error_code ? String(row.error_code).slice(0, 40) : null,
      row.free ? 1 : 0, 0, Number(row.cost_cny || 0),
      row.free ? "free" : (row.ok ? "estimated" : "not_called"),
      row.fell_back ? 1 : 0, Number(row.attempts || 1), Number(row.latency_ms || 0),
      pin, pout, !row.ok ? "unavailable" : (row.tokens_estimated ? "estimated" : "api")
    ).run();
  } catch { /* 台账失败绝不能影响回答 */ }
}

// 供 /api/ai/router 展示
export async function budgetStatus(env) {
  const limit = dailyBudgetRmb(env);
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
  // NVIDIA NIM 与 MiniMax 官方两条已于 2026-11-18 删除（Owner 拍板"不要了"）：
  // 代码当年是就绪的，但 NVIDIA_API_KEY / MINIMAX_API_KEY 从来没配过 Secret，
  // 生产密钥列表里至今只有腾讯那把 TENCENT_MINIMAX_API_KEY。留着只会让面板多两行"跑不通"。
  // 腾讯 TokenHub 的第二个 key：只授权 minimax-m3.1-flash，和全模型 key 分开
  tencent_mm: {
    id: "tencent_mm",
    name: "腾讯 TokenHub（MiniMax 专用 key）",
    keyEnv: "TENCENT_MINIMAX_API_KEY",
    baseEnv: "TENCENT_MINIMAX_API_BASE",
    defaultBase: "https://tokenhub.tencentmaas.com/v1"
  },
  // Workers AI 不是 HTTP 通道，而是 Worker 绑定（wrangler 里的 "ai": { "binding": "AI" }），
  // 所以它没有 Key/BaseUrl，只有 binding 字段；providerConfig 按"绑定在不在"判断可用性。
  workersai: {
    id: "workersai",
    name: "Cloudflare Workers AI（绑定 env.AI）",
    binding: "AI"
  },
  deepseek: {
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
// 2026-11-18：Owner 改定智谱 GLM-4-Flash 第一（实测 6s、答案最干净、永久免费每日限额）。
// 原先第一、二位是 WorkBuddy hy4flash 与千问 qwork-auto 本机会员额度，现挪到智谱之后。
export const FREE_CHAIN = [
  {
    key: "zhipu-free",
    provider: "zhipu",
    model: "glm-4-flash-250414",
    label: "智谱 GLM-4-Flash（免费）",
    tier: "free"
  },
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
    key: "workbuddy-free",
    provider: "workbuddy",
    model: "hy4flash-free",
    modelPin: true,                       // 不能被 WORKBUDDY_MODEL（hy4flash）带跑，见 resolveModel
    label: "WorkBuddy · hy4flash-free（永久免费档，倍率 0）",
    tier: "free",
    // 2026-11-18 实测：本机 WorkBuddy 网关 57891 上另有这一档（倍率 x0、不扣积分），
    // 和 hy4flash（每日免费额度、倍率 x0.03）是两回事：额度耗尽时 hy4flash 回 429 而不是悄悄扣积分。
    // 日常顺序现为智谱 → 本机三档 → 其他免费池（Owner 2026-11-18 改定）。
    // 批量（榨额度）时它和另外两条本机网关一起垫底（见 DRAIN_TAIL_KEYS）。
    reasoning: true,
    timeoutMs: 25000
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
    model: "hy4-flash",
    modelPin: true,                       // 钉住 hy4-flash，不被 TENCENT_MIMO_MODEL 覆盖（2026-11-18 新 key 只接这一款）
    label: "腾讯混元 hy4-flash（TokenHub 免费额度）",
    tier: "free",
    // 2026-11-18 实测：新 key 下 hy4-flash 是思考型（返回 reasoning_content，30 token 思考），
    // 必须按 reasoning 给足 token，否则正文会被思考吃空。带长上下文时先给 20s，超时交给下一个。
    reasoning: true,
    timeoutMs: 20000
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
  },
  {
    key: "workersai-llama",
    provider: "workersai",
    // 2026-11-17 起进批量链：以前只有助理网关（ai-gateway）用 env.AI，
    // 每日批处理完全不碰它，10,000 neurons/天 天天空转。
    // 实测 1.3–2.0 秒、JSON 最干净，适合抽取/分类；中文闲聊质量一般，所以日常交互留在末位。
    // 2026-11-18 换成 -fast 变体（Owner 拍板）：官方费率输入 4,119 vs 13,778 neurons/1M（便宜 3.3 倍），
    // 输出 34,868 vs 26,128（贵 1.3 倍）。按昨晚真实 token 结构（每次约 381 入 / 26 出）算，
    // 每次 2.5 vs 5.9 neurons——同样 10k 额度能多跑约 2.4 倍。
    // 盈亏点在"输出 > 输入的 1.1 倍"，我们的批量输出只有输入的 6.7%，离得很远。
    model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    label: "Workers AI · Llama-3.1-8B-FP8-fast（共享 10k neurons/天）",
    tier: "free",
    timeoutMs: 20000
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
    // 2026-11-21 实测：短任务（20–100 token）全部 empty_content——它是思考型模型，
    // 正文被 reasoning 吃光。它不该做小任务；但基准台要测出这个事实，就得给它思考预算。
    thinkPad: true,
    timeoutMs: 30000
  }
];

// 小任务链（意图判断 / 关键词扩写 / 安全灰度）：只走轻量快速模型，失败再落到免费池。
// 为什么单列：绝不能让「判一句话是记录还是查询」占用长文回答的模型配额。
//
// 2026-11-21 按实测矩阵重排（model_matrix_final.json，7 任务 × 11 模型）：
//   旧版只有 zhipu-small 一条，而生产实测 glm-4-flash-250414 频繁 http_429:1305
//   （官方定义"平台过载"，不是账号额度耗尽），冷却一开就是 10 分钟，
//   结果「判一句话」经常直接掉进 FREE_CHAIN 甚至卡住。
//   实测 8/11 通道能满分完成 classify，其中 Workers AI 606–1171ms 最快，
//   WorkBuddy hy4flash-free 1911ms 次之且稳定，腾讯 4.5s 兜底。
//   新顺序 = 快且稳优先，智谱降到兜底（不是删除：1305 是平台波动，恢复后仍可用）。
export const SMALL_CHAIN = [
  { key: "workersai-llama", provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast", label: "Workers AI Llama-3.1-8B-fast（小任务首选，实测 0.4–1.2s）", tier: "free", small: true, timeoutMs: 8000 },
  { key: "workbuddy-free", provider: "workbuddy", model: "hy4flash-free", modelPin: true, label: "WorkBuddy hy4flash-free（永久免费档，实测 1.9s）", tier: "free", small: true, reasoning: true, timeoutMs: 12000 },
  { key: "tencent-mimo-free", provider: "tencent", model: "hy4-flash", modelPin: true, label: "腾讯 hy4-flash（实测 3–4s，稳）", tier: "free", small: true, reasoning: true, timeoutMs: 15000 },
  { key: "zhipu-small", provider: "zhipu", model: "glm-4-flash-250414", label: "GLM-4-Flash（实测 1305 平台过载频繁，降兜底）", tier: "free", small: true, timeoutMs: 8000 }
];

// ============================================================
// 任务路由表（2026-11-21）
//
// 来源不是拍脑袋，是生产实测矩阵 model_matrix_final.json：
//   7 类任务 × 11 条通道，每条用同一提示词、同一判分规则跑三遍。
// 规则：
//   1. 每张表只写"允许的通道"，顺序即优先级；失败照旧降级到整条免费链，
//      所以这张表是"谁先上"，不是"谁独享"。
//   2. 不把本机会员额度放进前台高频任务的首位——那是你白天打字用的。
//   3. 当天过期额度（魔搭魔粒、Workers AI neurons）放在后台任务前面。
// ============================================================
export const TASK_ROUTES = {
  // 意图分类 / 查询改写：要快、要短、要稳。Workers AI 0.4–1.2s 满分。
  classify: ["workersai-llama", "workbuddy-free", "tencent-mimo-free", "zhipu-small"],
  rewrite: ["workersai-llama", "workbuddy-free", "tencent-mimo-free", "zhipu-free"],
  // 关键词 / 短抽取：腾讯与 WorkBuddy 满分；硅基质量满分但慢，排后。
  keywords: ["workbuddy-free", "tencent-mimo-free", "workersai-llama", "siliconflow-free"],
  extract_short: ["workersai-llama", "workbuddy-free", "tencent-mimo-free", "siliconflow-free"],
  // 档案问答：本机会员网关最稳（2/2），交互场景可接受；后台批量走 DRAIN_ORDER 不吃它们。
  qa: ["workbuddy-free", "tencent-mimo-free", "siliconflow-free", "workersai-llama"],
  // 结构化 JSON / 档案抽取：模型级差别最大，WorkBuddy 3/3 且 2.5s，OpenRouter 3/3 1.6s。
  json: ["workbuddy-free", "openrouter-free", "tencent-mimo-free", "workersai-llama"],
  extract: ["workbuddy-free", "siliconflow-free", "radeon-deepseek", "workersai-llama"],
  // 中文润色：WorkBuddy / 千问 / 腾讯 / 硅基都是 3/3；Workers AI 只有 1/3，明确排除。
  polish: ["workbuddy-free", "tencent-mimo-free", "qwen-gw-auto", "siliconflow-free"],
  rewrite_long: ["workbuddy-flash", "qwen-gw-auto", "siliconflow-free", "radeon-deepseek"],
  // 短摘要 / 批量改写：魔搭魔粒当天过期，短活满分，优先消耗。
  digest: ["modelscope-free", "workersai-llama", "tencent-mimo-free", "workbuddy-free"],
  batch_rewrite: ["modelscope-free", "openrouter-free", "tencent-mimo-free", "siliconflow-free"],
  // 长文 / 难题：Radeon DeepSeek 质量好但慢且偶发超时；Qwen 只适合长输出。
  long_form: ["radeon-deepseek", "siliconflow-free", "tencent-mimo-free", "workbuddy-flash"],
  reasoning: ["workersai-llama", "workbuddy-free", "siliconflow-free", "radeon-deepseek"],
  // 不再使用的通道（实测证据）：openrouter-free 恒定 empty_content，
  // 但它在 JSON 任务上 3/3，所以只在 json / batch_rewrite 里保留，别的任务不派它。
};

// 按任务取专用链；未登记的任务返回空数组，调用方自然退回原链。
export function taskChain(task) {
  const keys = TASK_ROUTES[String(task || "")] || [];
  return keys.slice();
}

// 反查一个模型在岗位表里的分工：TASK_ROUTES 是"任务→模型"，面板要的是"模型→任务"。
// 首选（第一位）和兜底分开列——用户问"这个模型准备干什么"，答案必须区分它扛哪摊、给谁补位。
export function tasksForModel(key) {
  const primary = [];
  const backup = [];
  for (const [task, list] of Object.entries(TASK_ROUTES)) {
    const i = list.indexOf(key);
    if (i === 0) primary.push(task);
    else if (i > 0) backup.push(task);
  }
  return { primary, backup };
}
// 2026-11-19 起 callModel / callModelStream 都是默认拒绝付费：普通问答、档案问答、
// 升级重答、任务出方案、批量榨额度一律不碰这里（历史上漏传 freeOnly 曾悄悄扣过 22 笔）。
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
  // 绑定型通道（Workers AI）：没有 Key 可查，看 env.AI 在不在。
  // 不这么处理的话它会因为没有 keyEnv 而永远被 buildChain 过滤掉——
  // 这正是 10,000 neurons/天 那份额度从来没被批量链用上的原因。
  if (p.binding) {
    return env && env[p.binding] ? { ...p, key: "", base: "" } : null;
  }
  const key = String(env[p.keyEnv] || "").trim();
  // 短于 16 字符基本不可能是真 Key。实测有人在 cmd 里用 Ctrl+V 粘贴，
  // 存进去的是单个控制字符 \x16 —— 这类垃圾值必须当成"未配置"，
  // 否则界面显示 ✅ 但每次调用都 400。
  if (key.length < 16) return null;
  const base = String(env[p.baseEnv] || "").trim().replace(/\/+$/, "") || p.defaultBase;
  return { ...p, key, base };
}

// P0-2：家庭模型网关的 Cloudflare Access 凭据注入（惰性 + 精确域名白名单）。
//   为什么现在就能部署：Access 应用尚未创建（wrangler OAuth token 无 access:manage 权限，
//   见实施阻塞记录）。本函数在两个 Secret（CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET）
//   不存在时直接返回 null，调用点用 Object.assign 合并空值 → fetch 请求头与今天一字不差，
//   生产行为零变化。Owner 在 Dashboard 建好 Access 应用 + Service Token 并 wrangler secret put 后，
//   只有命中 ACCESS_PROTECTED_HOSTS 白名单（默认两条 Tunnel 网关域名）的请求才自动附加双头。
//   主站 lifeos.wangleidejia.asia 不在白名单（它是 Worker 自身入口，绝不加 Access）；
//   手机端 / 其它 provider（智谱、硅基、DeepSeek…）的 fetch 完全不受影响。
function accessHeaders(env, base) {
  if (!env || !env.CF_ACCESS_CLIENT_ID || !env.CF_ACCESS_CLIENT_SECRET) return null;
  let host = "";
  try { host = new URL(base).hostname.toLowerCase(); } catch { return null; }
  const hosts = String(env.ACCESS_PROTECTED_HOSTS || "gw-wb.wangleidejia.asia,gw-qw.wangleidejia.asia")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!hosts.includes(host)) return null;
  return {
    "CF-Access-Client-Id": String(env.CF_ACCESS_CLIENT_ID),
    "CF-Access-Client-Secret": String(env.CF_ACCESS_CLIENT_SECRET)
  };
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
  // 通道自己钉住模型（modelPin）时，不读 provider 级的 MODEL_ENV 覆盖。
  // 为什么要这条：同一个网关端口上可以挂多个档位——WorkBuddy 的 hy4flash（每日免费额度）
  // 与 hy4flash-free（永久免费、倍率 0）就是这种情况，它们共用一个网关端口。
  // env 覆盖是按 provider 生效的，不钉住的话，第二条通道会打着第一条的名字发请求，
  // 探针、台账、面板说的都不是实话（2026-11-18 部署后线上回读才发现）。
  if (!cand.modelPin) {
    const envName = MODEL_ENV[cand.provider];
    if (envName) {
      const m = String(env[envName] || "").trim();
      if (m) return m;
    }
  }
  return cand.model;
}

// P1-6 委托/探针形态的模型解析：候选模型写成 "env:VAR" 时实际模型名由该 Secret 决定
// （AI_MODEL_POOL 的老约定，合并前的 callCandidate 同款）；缺变量返回 {code,detail} 哨兵，
// callOnce 据此给 model_not_configured，面板能指出该补哪个变量。
function resolveCandidateModel(env, cand) {
  const m = String(cand.model || "").trim();
  if (m.indexOf("env:") === 0) {
    const varName = m.slice(4);
    const v = String(env[varName] || "").trim();
    if (!v) return { code: "model_not_configured", detail: "缺少 " + varName };
    return v;
  }
  return m || resolveModel(env, cand);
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
// P1-6（2026-11-24）新增两个口径，都由调用方显式开启，默认行为与合并前一字不差：
//   o.task    → 按 TASK_ROUTES 实测顺序把"谁先上"提到链首（2026-11-21 定表时就想接、
//               一直没接到 callModel 参数上的那条线；批量 drain 链随后仍被 DRAIN_ORDER 重排，不受影响）。
//   o.allowProviders → 隐私闸门白名单（provider id 数组）。档案上下文时 ai-gateway 用它
//               把"未授权读档案"的通道整条滤掉；名单来自 ai-providers/ai-resources（唯一真相），
//               路由核自己不判定档案权限，只执行过滤。
export function buildChain(env, opts) {
  const o = opts || {};
  // P1-6（2026-11-24）：allowPaid 显式开门时付费档才进候选池。
  // 背景：2026-11-19 的"默认拒绝"把付费从池子里整个拿掉了（callModel 循环里再兜一层），
  // 结果 allowPaid=true 的链上根本没有付费候选——「AI 详答」的付费兜底实际上从没被执行过
  // （callModelStream 没这个问题，它一直让付费进池、由循环判断）。合并后网关要的是
  // "免费优先、预算内 DeepSeek 兜底"，付费必须在池里。日常调用不传 allowPaid，行为与合并前一致。
  let pool = o.freeOnly ? FREE_CHAIN.slice() : (o.allowPaid === true ? FREE_CHAIN.concat(PAID_CHAIN) : FREE_CHAIN.slice());
  // 小任务：先用轻量链，再落免费池；付费链只在预算允许时由 callModel 决定是否走到
  if (o.role === "small") pool = SMALL_CHAIN.concat(FREE_CHAIN);
  // 任务专用链：按实测把"谁先上"写进代码，其余通道仍留在后面兜底。
  // 2026-11-21：必须放在 role=small 之后——否则 small 分支会把池子重置掉，
  // 任务路由对"意图判断/查询改写"这些最该按任务选模型的场景反而不生效。
  const taskKeys = taskChain(o.task);
  if (taskKeys.length) {
    const byKey = new Map(pool.map((c) => [c.key, c]));
    const head = taskKeys.map((k) => byKey.get(k)).filter(Boolean);
    const seen = new Set(head.map((c) => c.key));
    pool = head.concat(pool.filter((c) => !seen.has(c.key)));
  }
  // freeOnly 是硬口径：批量/榨额度链里任何时候都不许出现付费候选。
  // 小任务链历史上混着一档付费 MiniMax，一次"判是记录还是查询"也可能被记成付费调用。
  if (o.freeOnly) pool = pool.filter((c) => c.tier !== "paid");
  // AI 详答模式：把通用链（Radeon Qwen3.8-27B）补进候选，但**追加在末尾**，
  // 不插队——Owner 2026-11-18 明确"按现在的最新顺序"，日常顺序仍由设置面板 ↑↓ 决定。
  if (o.includeGeneral) {
    const have = new Set(pool.map((c) => c.key));
    pool = pool.concat(GENERAL_CHAIN.filter((c) => !have.has(c.key) && (!o.freeOnly || c.tier !== "paid")));
  }
  if (o.scenario === "drain") pool = applyDrainOrder(pool);
  const preferred = resolvePreference(o.prefer);
  const chain = preferred ? [preferred].concat(pool.filter((c) => c.key !== preferred.key)) : pool.slice();
  return chain
    .filter((c) => !!providerConfig(env, c.provider))
    // P1-6 隐私闸门：allowProviders 由 ai-gateway 按 ai-providers/ai-resources 的
    // 档案授权推导（唯一真相不在路由核里）；不传则不过滤，既有调用行为不变。
    .filter((c) => !Array.isArray(o.allowProviders) || o.allowProviders.includes(c.provider));
}

// ============================================================
// 批量（榨干额度）专用顺序
//
// Owner 准则（2026-11-17）：WorkBuddy hy4flash 与千问办公 qwork-auto
//   · 日常使用 → 排最前（他打字问的那一句优先用会员/本机免费额度，响应最快）；
//   · 榨干额度 → 排最后（后台批量不许把本机网关的额度吃空，导致他白天问话没得用）。
// 批量优先吃"有日额度、不用就作废"的池子：Workers AI 10k neurons/天、魔搭约 250 魔粒/天（1 魔粒≈1 次）、
// OpenRouter 50 次/天；再是不设日额度的智谱/硅基/腾讯/Radeon。
// 设置面板 ↑↓ 改的是日常顺序，不影响这份批量顺序——两条链各自的口径，面板上会写明。
// ============================================================
export const DRAIN_ORDER = [
  // 2026-11-21 按实测矩阵重排：先吃"当天过期"且能稳定干活的池子，
  // 再吃永久免费池；本机会员额度由 DRAIN_TAIL_KEYS 垫底，不喂后台。
  "modelscope-free",        // 269 魔粒当天有效不结转；实测短摘要/短 JSON 满分（7.8s），长抽取不稳定
  "workersai-llama",        // 10k neurons/天 UTC 归零；实测最快、短任务满分，但 JSON 连续调用会限流
  "zhipu-free",             // 免费但 1305 平台过载频繁；冷却机制会兜住，不删
  "openrouter-free",        // 50 次/天；实测短 JSON 3/3、润色空输出，作轻量补充
  "siliconflow-free",       // 质量高但 3–31s，批量慢，排在不急的档位
  "radeon-deepseek",        // 长文/问答好，但 15–25s 且偶发超时；批量链只给它轻任务
  "tencent-mimo-free",      // 7/7 稳定、2–4s，批量保底
  "radeon-qwen"             // 思考型短任务空正文，只适合长输出；批量链末位
];
// 本机网关：批量场景永远垫底（未登记的新通道排在它们之前，不会因为一次改名插到后面去）
// 2026-11-21 实测这三家 7/7 任务满分且 1.5–21s，是质量最好的；
// 但用的是你电脑上的会员/免费额度，白天你打字问话要靠它们——后台批量绝不许吃空。
export const DRAIN_TAIL_KEYS = ["workbuddy-flash", "workbuddy-free", "qwen-gw-auto"];

export function applyDrainOrder(list) {
  const arr = Array.isArray(list) ? list.slice() : [];
  const tail = new Set(DRAIN_TAIL_KEYS);
  const rank = (c, i) => {
    if (tail.has(c.key)) return 1000 + i;
    const at = DRAIN_ORDER.indexOf(c.key);
    return at >= 0 ? at : 500 + i;
  };
  return arr
    .map((c, i) => ({ c, r: rank(c, i) }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.c);
}

// ============================================================
// 通道健康度记忆（冷却）
//
// 2026-11-18 把本机「统一智能网关」那套健康度记忆搬进 LifeOS 自己的路由。
// 为什么要搬：智能网关的降级链最后一档是 WorkBuddy 积分档（deepseek-v4.1-flash-sg），
// 那是扣积分的——LifeOS 的硬规则是"只用免费额度、免费失败就暂缓，绝不回落付费"，
// 所以 LifeOS 不能把命运交给它，只借它的思路：失败的通道记进 KV，下一轮自动跳过。
//
// 三条硬约束：
//   1. 冷却只把候选挪到链尾，不删候选。全部在冷却里时自动退化成原顺序——
//      "没有可用通道"必须是真没配置，不能是一份冷却记录把整池判死。
//   2. 冷却时长来自证据：报错里写了官方给的重置时刻（WorkBuddy 形如
//      `reset at 2026-11-18 10:17:06 UTC+8`）就用那个时刻，其次 Retry-After 头，
//      都没有才按档默认（429 → 10 分钟；5xx / 超时 / 连不上 → 5 分钟）。
//      上限 6 小时：一个写错的重置时间不能把通道锁一整天。
//   3. 成功即销账：冷却中的通道被试成功了（说明上游恢复），立刻抹掉它的冷却。
//
// 4xx 里只冷却 429 与 5xx：400/401/403/404 是请求或配置的问题，冷却治不了它。
// ============================================================
export const COOLDOWN_KEY = "dq:cool:v1";
export const COOLDOWN_429_MS = 10 * 60 * 1000;
export const COOLDOWN_FAIL_MS = 5 * 60 * 1000;
export const COOLDOWN_MAX_MS = 6 * 60 * 60 * 1000;
const RESET_AT_RE = /reset at (\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?\s*UTC\+8/i;

// 由一次失败算该冷却多久（毫秒）。0 = 不冷却。
export function cooldownMsFrom(code, detail, retryAfterS, nowMs) {
  const now = nowMs || Date.now();
  const c = String(code || "");
  const is429 = c.indexOf("http_429") === 0 || c === "rate_limited";
  const is5xx = /^http_5\d\d/.test(c) || c === "provider_error";
  // 2026-11-21：本机预算错误不是通道故障，绝不能冷却。
  // 实测台一次跑 7 任务 × 11 通道时撞过 "Too many subrequests by single Worker invocation"，
  // 被统一归到 network: 后把 8 条通道冷却 5 分钟——后面所有任务全变 pinned_cooling，
  // 测量工具自己把自己结果作废了。上游没被请求过，谈不上"不健康"。
  const localBudgetError = /Too many subrequests|subrequest limit|CPU time limit|exceeded the limit/i.test(String(detail || ""));
  const isDown = (c === "timeout" || c.indexOf("network:") === 0) && !localBudgetError;
  if (!is429 && !is5xx && !isDown) return 0;

  const m = RESET_AT_RE.exec(String(detail || ""));
  if (m) {
    const until = Date.parse(m[1] + "T" + m[2] + ":" + m[3] + ":" + (m[4] || "00") + "+08:00");
    if (!Number.isNaN(until)) {
      const ms = until - now;
      // 官方说的重置时刻已经过去（或就在眼前）：不冷却，下一轮立刻重试。
      return ms > 0 ? Math.min(ms, COOLDOWN_MAX_MS) : 0;
    }
  }
  const ra = Number(retryAfterS);
  if (Number.isFinite(ra) && ra > 0) return Math.min(Math.round(ra * 1000), COOLDOWN_MAX_MS);
  if (is429) return COOLDOWN_429_MS;
  return COOLDOWN_FAIL_MS;   // 5xx / 超时 / 连不上
}

// 把冷却中的候选挪到链尾，其余保持原顺序（日常链、批量链、覆盖顺序都不受影响）。
export function orderWithCooldown(list, cool, nowMs) {
  const arr = Array.isArray(list) ? list.slice() : [];
  const now = nowMs || Date.now();
  const live = [], cooled = [];
  for (const c of arr) {
    const until = Number(cool && cool[c.key]) || 0;
    if (until > now) cooled.push(c); else live.push(c);
  }
  return { chain: live.concat(cooled), cooled_keys: cooled.map((c) => c.key) };
}

const COOLDOWN_MEMO_MS = 45000;
let coolMemo = { ts: 0, map: null };
export function invalidateCooldowns() { coolMemo = { ts: 0, map: null }; }

// 记账用：本次调用读冷却会不会真的打一次 KV（命中同实例的记忆就不打）。
// Workers 一个实例里并发请求共享这份记忆，所以不能拿模块级计数器算，只能问"现在新不新"。
export function cooldownReadWillHitKv() { return !!coolMemo.map && Date.now() - coolMemo.ts < COOLDOWN_MEMO_MS ? 0 : 1; }

export async function readCooldowns(env, ttlMs) {
  if (!env || !env.KV) return {};
  if (coolMemo.map && Date.now() - coolMemo.ts < (ttlMs || COOLDOWN_MEMO_MS)) return coolMemo.map;
  let map = {};
  try {
    const v = await env.KV.get(COOLDOWN_KEY, "json");
    const raw = typeof v === "string" ? JSON.parse(v) : v;
    const now = Date.now();
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      for (const k of Object.keys(raw)) {
        const until = Number(raw[k]);
        if (until > now) map[k] = until;
      }
    }
  } catch { map = {}; }
  coolMemo = { ts: Date.now(), map };
  return map;
}

// 整份覆盖写入：只留在未来的冷却；空了就删键，不留一条脏 KV。
export async function saveCooldowns(env, map) {
  const now = Date.now();
  const keep = {};
  let maxUntil = 0;
  for (const k of Object.keys(map || {})) {
    const until = Number(map[k]);
    if (until > now) { keep[k] = until; if (until > maxUntil) maxUntil = until; }
  }
  if (env && env.KV) {
    try {
      if (Object.keys(keep).length) {
        const ttl = Math.min(86400, Math.max(60, Math.ceil((maxUntil - now) / 1000)));
        await env.KV.put(COOLDOWN_KEY, JSON.stringify(keep), { expirationTtl: ttl });
      } else if (env.KV.delete) {
        await env.KV.delete(COOLDOWN_KEY);
      }
    } catch { /* 冷却写不进去只影响下一次排序，不动主链路 */ }
  }
  coolMemo = { ts: Date.now(), map: keep };
  return keep;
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

// token 估算：中日韩文字按 1 字 ≈ 1 token，其余按 4 字符 ≈ 1 token。
// 只在上游没回 usage 时兜底，并且台账必须写 token_source='estimated'，
// 让额度面板能说清"这个数是估的"——估算不能冒充供应商实际数据（口径规则）。
export function estimateTokens(text) {
  const s = String(text || "");
  let cjk = 0;
  let other = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0x4e00 && c <= 0x9fff) ||
        (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff66 && c <= 0xff9f)) cjk++;
    else other++;
  }
  return Math.max(1, cjk + Math.ceil(other / 4));
}

export function messagesText(messages) {
  return (messages || []).map((m) => String((m && m.content) || "")).join("\n");
}

// Workers AI 响应形状在各模型间不一致（OpenAI 风格 choices、老的 {response:{content}}、
// {response:"…"}、{result:"…"}）；全部兼容，否则解析不到内容会把实际可用的免费模型判成不可用。
function workersAiResult(res) {
  if (!res) return { text: "", usage: null };
  if (typeof res === "string") return { text: res, usage: null };
  let text = "";
  const c0 = Array.isArray(res.choices) ? res.choices[0] : null;
  if (c0) {
    const msg = c0.message || c0.delta || {};
    if (typeof msg.content === "string") text = msg.content;
    else if (typeof c0.text === "string") text = c0.text;
    else if (Array.isArray(msg.content)) text = msg.content.map((x) => (typeof x === "string" ? x : (x && x.text) || "")).join("");
  }
  if (!text) {
    const r = res.response;
    if (typeof r === "string") text = r;
    else if (r && typeof r.content === "string") text = r.content;
    else if (r && Array.isArray(r.content)) text = r.content.map((x) => (typeof x === "string" ? x : (x && x.text) || "")).join("");
    else if (typeof res.result === "string") text = res.result;
  }
  return { text, usage: res.usage || null };
}

// 绑定型通道：没有 baseUrl，不能拼 /chat/completions，只能 env.AI.run(model, body)。
// 超时靠 Promise.race——绑定调用拿不到 AbortController signal。
async function callWorkersAi(env, cand, model, args, maxTokens, started) {
  if (!env.AI) return { ok: false, code: "binding_missing", label: cand.label, ms: Date.now() - started };
  const timeoutMs = args.longForm
    ? (Math.max(Number(cand.timeoutMs) || 0, Number(args.timeoutMs) || 0) || DEFAULT_TIMEOUT_MS)
    : (Number(cand.timeoutMs) || Number(args.timeoutMs) || DEFAULT_TIMEOUT_MS);
  let timer = null;
  const run = Promise.resolve().then(() => env.AI.run(model, {
    messages: args.messages,
    max_tokens: maxTokens,
    temperature: args.temperature === undefined ? 0.3 : args.temperature
  }));
  try {
    const res = await Promise.race([
      run,
      new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timeout")), timeoutMs); })
    ]);
    const ms = Date.now() - started;
    const ex = workersAiResult(res);
    const text = String(ex.text || "").trim();
    if (!text) {
      let preview = "";
      try { preview = JSON.stringify(res).slice(0, 160); } catch { preview = String(res).slice(0, 160); }
      return { ok: false, code: "empty_content", label: cand.label, detail: preview, ms };
    }
    const u = ex.usage || {};
    const rawPin = Number(u.prompt_tokens ?? u.input_tokens) || 0;
    const rawPout = Number(u.completion_tokens ?? u.output_tokens) || 0;
    return {
      ok: true,
      text,
      model,
      provider: cand.provider,
      provider_name: "Workers AI",
      label: cand.label,
      tier: cand.tier,
      prompt_tokens: rawPin || estimateTokens(messagesText(args.messages)),
      completion_tokens: rawPout || estimateTokens(text),
      tokens_estimated: rawPin || rawPout ? 0 : 1,
      // P1-6：同 callOnce，原始 usage 透传给委托方；没有则为 null。
      usage: rawPin || rawPout ? { prompt_tokens: rawPin, completion_tokens: rawPout } : null,
      transport: "env.AI",
      ms
    };
  } catch (e) {
    const msg = String((e && e.message) || e);
    run.catch(() => { /* 超时后上游再失败不需要处理 */ });
    return {
      ok: false,
      code: /timeout/i.test(msg) ? "timeout" : (/exceed|limit|quota|capacity/i.test(msg) ? "rate_limited" : "provider_error"),
      detail: msg.slice(0, 160),
      label: cand.label,
      transport: "env.AI",
      ms: Date.now() - started
    };
  } finally {
    clearTimeout(timer);
  }
}

// 单次调用。返回 { ok, text, model, provider, label, tier, code, detail, ms }
// probe=true（P1-6 起）：连通性探针形态——合成请求不带个人内容，
// 按候选自身配置发一次，不冷却、不落台账（台账由调用方自己写，口径见 probeProvider）。
async function callOnce(env, cand, args) {
  const cfg = providerConfig(env, cand.provider);
  // 探针形态（P1-6）：providerConfig 可能为 null（缺 Key / Key 太短），但调用方要的是
  // 可执行的缺项说明（key_not_configured + 缺哪个变量），不是笼统的 not_configured。
  if (!cfg) {
    const p = PROVIDERS[cand.provider];
    if (!p) return { ok: false, code: "unknown_provider", label: cand.label };
    if (p.binding) return { ok: false, code: "binding_missing", label: cand.label };
    if (args.probe) {
      // P1-6：探针与日常路由共用同一个"配没配"判定（含 <16 字符防呆）。
      // 说清楚是"没存"还是"存了但像垃圾值"，Owner 才知道该 put 还是该重 put。
      const raw = p.keyEnv ? String(env[p.keyEnv] || "").trim() : "";
      return {
        ok: false, code: "key_not_configured",
        detail: raw ? (p.keyEnv + " 长度异常（短于 16 字符，疑似粘贴了控制字符），请重新 secret put")
          : ("缺少 " + (p.keyEnv || "API Key")),
        label: cand.label
      };
    }
    return { ok: false, code: "not_configured", label: cand.label };
  }

  const model = args && args._fixedModel ? resolveCandidateModel(env, cand) : resolveModel(env, cand);
  if (typeof model !== "string") return { ok: false, code: "model_not_configured", detail: model.detail, label: cand.label };
  const started = Date.now();
  // 小任务只允许很短输出：这类调用一旦放任思考，1–2 个字的结论也会烧掉上千 token
  const smallCap = cand.small ? (cand.thinkPad ? 900 : (args.maxTokens || 150)) : 0;   // 会思考的模型：150 会被思考吃光，content 为空
  // reasoningPad 只加在思考型模型上：普通免费模型（GLM-4-Flash 等）输出上限就在 4095 附近，
  // 一律抬高会 400。AI 详答模式用它给思考留预算，正文额度仍是 maxTokens。
  const maxTokens = smallCap || (cand.reasoning ? Math.max(args.maxTokens || 0, REASONING_MIN_TOKENS) + (Number(args.reasoningPad) || 0) : (args.maxTokens || 700));

  if (cfg.binding) return callWorkersAi(env, cand, model, args, maxTokens, started);

  const ctrl = new AbortController();
  // longForm（AI 详答）显式放宽：候选自带的 15–40s 是为短答定的，写 3000 字会被截断。
  // 普通调用保持原语义——候选优先，tencent-mimo 那条"15s 就放弃"的实测结论不动。
  const timeoutMs = args.longForm
    ? (Math.max(Number(cand.timeoutMs) || 0, Number(args.timeoutMs) || 0) || DEFAULT_TIMEOUT_MS)
    : (cand.timeoutMs || args.timeoutMs || DEFAULT_TIMEOUT_MS);
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const res = await fetch(cfg.base + "/chat/completions", {
      method: "POST",
      headers: Object.assign({
        "Authorization": "Bearer " + cfg.key,
        "Content-Type": "application/json"
      }, accessHeaders(env, cfg.base)),
      body: JSON.stringify(Object.assign({
        model,
        messages: args.messages,
        max_tokens: maxTokens,
        temperature: args.temperature === undefined ? 0.3 : args.temperature
      },
      // P1-6：委托形态保留旧网关对 DeepSeek 的 JSON 输出约束（jsonMode 通道才发）。
      // 其它 provider 不发：Workers AI 对 response_format 支持不一致，发了反而空正文。
      (args.responseFormatJson && cand.provider === "deepseek")
        ? { response_format: { type: "json_object" } } : {})),
      signal: ctrl.signal
    });

    // 先取文本再解析：错误响应未必是 JSON，直接 .json() 会把有用的报错信息吞掉
    const raw = await res.text().catch(() => "");
    let data = null;
    try { data = JSON.parse(raw); } catch { data = null; }
    const ms = Date.now() - started;

    if (!res.ok) {
      const inner = (data && data.error && (data.error.code || data.error.type || data.error.message)) || "";
      // detail 放宽到 400 字：WorkBuddy 的 429 把"reset at ... UTC+8"写在 message 里，
      // 截到 200 字有几率把重置时刻切掉，冷却就只能按默认 10 分钟算，白等。
      const raRaw = Number(res.headers && res.headers.get ? res.headers.get("retry-after") : 0);
      return {
        ok: false,
        code: "http_" + res.status + (inner ? ":" + inner : ""),
        detail: raw.slice(0, 400),
        retry_after_s: Number.isFinite(raRaw) && raRaw > 0 ? raRaw : 0,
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

    // 用量台账：上游给了 usage 就用真值；没给就按字符估并标 tokens_estimated=1。
    // 以前这条链从来不写 token 列，导致 neurons/USD 池的"已用"永远算成 0。
    const u = (data && data.usage) || {};
    const rawPin = Number(u.prompt_tokens ?? u.input_tokens) || 0;
    const rawPout = Number(u.completion_tokens ?? u.output_tokens) || 0;
    const estimated = rawPin || rawPout ? 0 : 1;

    return {
      ok: true,
      text,
      model,
      provider: cand.provider,
      provider_name: cfg.name,
      label: cand.label,
      tier: cand.tier,
      prompt_tokens: rawPin || estimateTokens(messagesText(args.messages)),
      completion_tokens: rawPout || estimateTokens(text),
      tokens_estimated: estimated,
      // P1-6：原始 usage 透传给委托方（ai-gateway 按 ai-pricing 记真值成本）。
      // 上游没回 usage 时为 null——估算值在 prompt_tokens/completion_tokens 里。
      usage: rawPin || rawPout
        ? {
            prompt_tokens: rawPin, completion_tokens: rawPout,
            cache_hit_tokens: Number(u.prompt_cache_hit_tokens ?? 0) || 0,
            cache_miss_tokens: Number(u.prompt_cache_miss_tokens ?? 0)
              || (rawPin ? rawPin - (Number(u.prompt_cache_hit_tokens) || 0) : 0)
          }
        : null,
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
 * @param {object} args { messages, maxTokens, temperature, timeoutMs, prefer, freeOnly, allowPaid }
 *                      allowPaid=true（仅 AI 详答）：免费链全失败后允许付费兜底，受日预算护栏约束。
 * @returns {{ok:boolean,text?:string,model?:string,label?:string,tier?:string,
 *            ms:number, attempts:Array, degraded:boolean}}
 */
// 流式调用：把上游 SSE 原样交给调用方逐块转发。
// 不引入 Durable Objects —— Worker 等待上游网络 I/O 时不消耗 CPU 时间，
// 所以 10ms CPU 预算不构成问题；少一个组件、少一份配置、少一类故障。
export async function callModelStream(env, args) {
  const a = args || {};
  // allowPaid（Owner 2026-11-18 拍板，仅 AI 详答使用）：免费链全部失败后，允许最后回落到付费档。
  // 默认 false——普通问答/档案问答/批量仍严格免费，不受影响。
  const allowPaid = a.allowPaid === true;
  const guarded = orderWithCooldown(
    applyFreeOrder(
      buildChain(env, {
        prefer: a.prefer, role: a.role,
        freeOnly: allowPaid ? false : (a.freeOnly !== false),
        // P1-6：buildChain 改成"付费链必须显式开启"，这里必须把 allowPaid 接上，
        // 否则 AI 详答的付费兜底候选根本进不了池（11-18 拍板的语义会悄悄失效）。
        allowPaid,
        includeGeneral: a.includeGeneral
      }),
      await getFreeOrder(env)
    ),
    await readCooldowns(env)
  );
  const chain = guarded.chain;
  // 付费兜底同样受每日预算护栏约束：预算用完就只用免费池，免费全挂就暂缓，绝超支。
  let paidBudget = { allowed: true, checked: false };
  // AI 详答模式要写 3000 字长文，思考型模型还得先吐 reasoning，60s 会截断。
  // 默认仍是 60s（普通问答/档案问答不变），只有调用方显式放宽才延长。
  const streamTimeout = Number(a.timeoutMs) > 0 ? Number(a.timeoutMs) : 60000;
  for (const cand of chain) {
    // 走到付费候选时才读一次预算（避免白白打 D1）；超预算就跳过付费档。
    if (cand.tier === "paid" && allowPaid && !paidBudget.checked) {
      const r = await readTodayCost(env);
      paidBudget = { allowed: r.ok && r.spent < dailyBudgetRmb(env), checked: true };
    }
    if (cand.tier === "paid" && !allowPaid) continue;
    if (cand.tier === "paid" && allowPaid && !paidBudget.allowed) continue;
    const cfg = providerConfig(env, cand.provider);
    if (!cfg) continue;
    // 流式只走 OpenAI 兼容 HTTP 通道：env.AI.run 的返回不是可透传的 SSE 体，
    // 硬拼 cfg.base 会变成 "/chat/completions" 这种相对地址。日常交互不依赖 Workers AI 流式。
    if (cfg.binding) continue;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), streamTimeout);
    try {
      const res = await fetch(cfg.base + "/chat/completions", {
        method: "POST",
        headers: Object.assign({
          "Authorization": "Bearer " + cfg.key,
          "Content-Type": "application/json"
        }, accessHeaders(env, cfg.base)),
        body: JSON.stringify({
          model: resolveModel(env, cand),
          messages: a.messages,
          // reasoningPad：只给思考型模型加思考预算，不动普通模型的 max_tokens——
          // 普通免费模型（如 GLM-4-Flash）输出上限就在 4095 附近，一律抬高会 400。
          max_tokens: cand.small ? (a.maxTokens || 150)
            : (cand.reasoning ? Math.max(a.maxTokens || 0, REASONING_MIN_TOKENS) + (Number(a.reasoningPad) || 0)
              : (a.maxTokens || 700)),
          temperature: a.temperature === undefined ? 0 : a.temperature,
          stream: true
        }),
        signal: ctrl.signal
      });
      if (!res.ok || !res.body) { clearTimeout(timer); continue; }
      // 付费兜底成功要立刻记账，否则预算护栏永远读 0、形同虚设。
      // 固定按次估算 0.01 元（与 callModel / 成本面板同一口径）。
      if (cand.tier === "paid") await addTodayCost(env, PAID_COST_PER_CALL_RMB);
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
  // allowPaid（Owner 2026-11-18 硬规则，2026-11-19 补齐到非流式链）：
  // 只有「AI 详答」显式传 allowPaid:true 才可能走到付费候选，其余路径一律免费。
  // 为什么补：以前这里只看 freeOnly，调用方漏传就等于放开付费档。
  // 「查档案答不上来就自动升级 DeepSeek」正是这样在 11-05～11-18 悄悄花了 22 笔 ¥0.18
  // （台账 task=chat、attempts=1、fell_back=0——付费模型被 prefer 排在第一位，
  //   看起来像"首选就成功"，完全绕过了"免费链全失败才兜底"的前提）。
  // 现在改成默认拒绝：漏传 freeOnly 也不会付费，付费只有显式开启这一条门。
  const allowPaid = a.allowPaid === true;
  // scenario:"drain" = 后台批量（榨干额度）。四点差别：
  //   1. 强制 freeOnly——批量绝不碰付费通道（硬规则）；
  //   2. 顺序用 DRAIN_ORDER，不读 KV 的日常顺序（设置面板 ↑↓ 只影响日常）；
  //   3. 配合 maxAttempts 把一次调用的链长压到 2–3 个通道，
  //      避免批量任务里一个问句连着试 9 个通道、把 subrequest 预算吃光后整批失败。
  //   4. 健康度记忆（冷却）两条链都生效：近一轮 429/5xx/超时的通道自动挪到链尾。
  const drain = a.scenario === "drain";
  const delegate = Array.isArray(a.orderedCandidates); // P1-6 网关委托 / 探针形态
  const skipUsageLog = a.skipUsageLog === true || a.probe === true;
  const probe = a.probe === true;
  const coolReadOps = env && env.KV ? cooldownReadWillHitKv() : 0;
  const cool = await readCooldowns(env);
  // 委托形态不组日常链（候选自备），省掉 KV 顺序读的这一次子请求。
  const guarded = delegate ? { chain: [], cooled_keys: [] } : orderWithCooldown(
    drain
      ? buildChain(env, { prefer: a.prefer, role: a.role, task: a.task, freeOnly: true, scenario: "drain", allowProviders: a.allowProviders })
      : applyFreeOrder(
        buildChain(env, { prefer: a.prefer, role: a.role, task: a.task, freeOnly: a.freeOnly, allowPaid, includeGeneral: a.includeGeneral, allowProviders: a.allowProviders }),
        await getFreeOrder(env)
      ),
    cool
  );
  let chain;
  let cooledKeys;
  if (delegate) {
    // P1-6 网关委托执行：候选链由 ai-gateway 自备（AI_MODEL_POOL 派生，含档案隐私闸门
    // 与未配置过滤），路由核负责「执行 + 冷却降级 + 付费门禁 + 台账口径」。
    // 冷却键空间：网关候选自带 cooldown_key（= provider:model），与日常链的通道 key
    // 同存一份 dq:cool:v1——同一个上游故障在两条链里都会被躲开，只记一次。
    // 探针形态不过 providerConfig 预筛：缺 Key / 缺模型变量的候选必须活到 callOnce，
    // 由它给出可执行的 key_not_configured / model_not_configured，而不是笼统 no_route。
    const list = probe
      ? a.orderedCandidates.filter((c) => allowPaid || c.tier !== "paid")
      : a.orderedCandidates.filter((c) => !!providerConfig(env, c.provider)
        && (!Array.isArray(a.allowProviders) || a.allowProviders.includes(c.provider))
        && (allowPaid || c.tier !== "paid"));
    const gated = orderWithCooldown(list, cool);
    chain = gated.chain;
    cooledKeys = gated.cooled_keys;
  } else {
    chain = guarded.chain;
    cooledKeys = guarded.cooled_keys;
  }
  let coolDirty = false;
  const maxAttempts = Number(a.maxAttempts) > 0 ? Number(a.maxAttempts) : 0;

  // 夜间魔粒专用硬钉：这一次调用只准花魔搭的魔粒，一条都不许落到别的池子。
  // 为什么不能用 prefer：prefer 失败后会自动降级到整条免费链。2026-11-20 实测整晚
  // ms_quota_drain 全落在 workersai(1–2 次/轮) 和 radeon(4 次/轮)，魔搭一次都没被试到，
  // 300 粒原地不动，还顺手烧了别人的免费额度——"降级"这件事对榨某个指定池子本身就是错的。
  // 定位过程：白天批量链（daily-batch 的 makeFreeCaller）一直有传 scenario:"drain"，
  // 唯独夜间 spendRemainder 的 doCall 没传——所以它整晚按面板日常 ↑↓ 序跑，
  // workersai/radeon 排在前面就永远轮不到魔搭。故这里不依赖 drain：谁钉就听谁的，
  // 顺序、冷却、降级都不得越过这个目标。
  // 冷却在这里要尊重：钉死模式下没有"被别的通道埋掉"这回事，目标就是唯一目标。
  // 前一版故意越过冷却（"照试一次"），理由是怕魔搭被挪到链尾永远轮不到——那是 prefer 时代的顾虑。
  // 2026-11-20 生产实测：上游 40 秒不响应，越过冷却就等于每轮空等 40 秒 × 54 轮，
  // 除了把台账刷成一排 timeout，什么也换不来。现在冷却中直接不回请求、如实回一个原因码，
  // 冷却到点的下一轮自然又去探一次。
  const pin = String(a.pinProvider || "").trim().toLowerCase();
  if (pin) {
    // 2026-11-21：钉住范围要包含 GENERAL_CHAIN。
    // radeon-qwen 只在通用链里，之前只搜 DRAIN 链 → 实测台永远报 pinned_unavailable，
    // 把它误判成"没配置"，真实探针却是 200/1.7s。钉住是显式指定，不该被链的归属挡住。
    const full = buildChain(env, { freeOnly: true, scenario: "drain", includeGeneral: true });
    const hit = full.find((c) => String(c.provider || "").toLowerCase() === pin
      || String(c.key || "").toLowerCase() === pin);
    if (!hit) {
      return {
        ok: false, code: "pinned_unavailable", ms: 0, attempts: [], degraded: false, pin,
        detail: "钉定的通道不在已配置通道里（检查该 provider 的 API Key 与 MODEL 变量）"
      };
    }
    const coolingUntil = Number(cool[hit.key]) || 0;
    if (coolingUntil > Date.now()) {
      return {
        ok: false, code: "pinned_cooling", ms: 0, attempts: [], degraded: false, pin,
        cooling_until: new Date(coolingUntil).toISOString(),
        detail: "钉定的通道 " + hit.key + " 正在冷却，还剩 " +
          Math.max(1, Math.round((coolingUntil - Date.now()) / 1000)) + " 秒；本轮不回请求"
      };
    }
    chain = [hit];
    cooledKeys = [];
  }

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

  // 只有在链里真的有付费候选时才读预算，避免白白打一次 D1。
  // 没开 allowPaid 时付费档根本不会被试，预算也就不必读（批量每轮省下一次子请求）。
  // P1-6：paidGate 由委托方（ai-gateway）传入——它把 KV 月账与 D1 日账合并成一个
  // 布尔闸（读失败 fail-closed 的规则在网关 paidSpend 里）。给了 paidGate 就不再
  // 重复读 D1（省一次子请求），也没了"两条链各自判预算、结论不一致"的可能。
  const hasPaid = allowPaid && chain.some((c) => c.tier === "paid");
  let budget = { allowed: true, spent: 0, readable: true };
  if (hasPaid) {
    if (typeof a.paidGate === "boolean") {
      budget = { allowed: a.paidGate, spent: 0, readable: true };
    } else {
      const r = delegate ? await readTodayCostAll(env) : await readTodayCost(env);
      budget = {
        allowed: r.ok && r.spent < dailyBudgetRmb(env),
        spent: r.spent,
        readable: r.ok,
        error: r.error
      };
    }
  }

  let budgetBlocked = false;
  let charged = 0;
  let tried = 0;
  let capReached = false;

  const callArgs = Object.assign({}, a,
    // 网关/探针候选直接带模型名（"env:VAR" 或字面量）；router 通道走 resolveModel
    // （MODEL_ENV 覆盖 + modelPin）。委托形态必须钉住候选自己的模型，
    // 否则 provider 级 env 覆盖会把两条不同档位的通道带成同一个模型名（2026-11-18 的教训）。
    Array.isArray(a.orderedCandidates) ? { _fixedModel: true } : {});

  for (const cand of chain) {
    // 批量压链长：只数真正发出去的请求，被预算跳过的付费档不算一次尝试
    if (maxAttempts && tried >= maxAttempts) { capReached = true; break; }

    // 付费档默认一律不试：只有 AI 详答显式 allowPaid 才可能付费（Owner 硬规则）。
    // 放在预算判断之前——没开门就不该留下"预算不足"这种误导性 attempt。
    if (cand.tier === "paid" && !allowPaid) continue;

    // 超预算：付费档位一律跳过，只走免费池
    if (cand.tier === "paid" && !budget.allowed) {
      budgetBlocked = true;
      attempts.push({
        key: cand.key, label: cand.label, tier: cand.tier,
        ok: false, code: "skipped_budget_exhausted", ms: 0,
        ...(a.skipUsageLog ? { provider: cand.provider, model: cand.model, skipped: "budget_exhausted" } : {})
      });
      continue;
    }

    tried++;
    // _fixedModel（P1-6 委托形态）：候选模型若写成 "env:VAR"，实际模型名由该 Secret 决定；
    // 缺变量直接 model_not_configured，绝不拿字面量去撞上游。
    const sentModel = callArgs._fixedModel ? resolveCandidateModel(env, cand) : resolveModel(env, cand);
    if (callArgs._fixedModel && typeof sentModel === "object") {
      attempts.push({
        key: cand.key, provider: cand.provider, model: String(cand.model), label: cand.label,
        tier: cand.tier, ok: false, code: sentModel.code, detail: sentModel.detail || "", ms: 0
      });
      continue;
    }
    const r = await callOnce(env, Object.assign({}, cand,
      callArgs._fixedModel ? { model: sentModel, modelPin: true } : {}), callArgs);
    const ckey = cand.cooldown_key || cand.key;
    attempts.push({
      key: cand.key,
      provider: cand.provider,
      model: r.model || sentModel,
      label: cand.label,
      tier: cand.tier,
      ok: !!r.ok,
      code: r.code || null,
      detail: r.detail || null,
      ms: r.ms || 0
    });

    // 健康度记忆：429/5xx/超时/连不上记进冷却，下一轮（含 10 分钟后的批量）自动跳过它。
    // 只看真实失败原因，不看 empty_content 这类内容问题——那是模型的输出质量，不是通道健康。
    // P1-6 探针形态不冷却：「手动测一条通道」不该把别的请求拖进冷却惩罚。
    if (!r.ok && !probe) {
      const coolMs = cooldownMsFrom(r.code, r.detail, r.retry_after_s);
      if (coolMs > 0) { cool[ckey] = Date.now() + coolMs; coolDirty = true; }
    }

    if (r.ok) {
      // 冷却中的通道被试成功 = 上游恢复了，立刻销账，别让它白白躺到点。
      if (!probe && cool[ckey]) { delete cool[ckey]; coolDirty = true; }
      // 付费成功才记账，免费的不记。
      // P1-6：skipUsageLog（网关委托形态）时护栏账也不在这里记——路由核按次固定估 0.01，
      // 网关按 ai-pricing 真值记，两边都记会双计。委托方拿到 usage 后自己 addTodayCost。
      if (cand.tier === "paid" && !skipUsageLog) {
        const saved = await addTodayCost(env, PAID_COST_PER_CALL_RMB);
        charged = saved ? PAID_COST_PER_CALL_RMB : 0;
      } else if (cand.tier === "paid" && skipUsageLog) {
        charged = 0; // 真值成本由网关记；这里返回 0 表示"本函数没记护栏账"
      }
      // provider/model 必须写真实 id：以前这里会写成候选 key 或展示标签，
      // 失败行尤其离谱（provider 列出现 "radeon-deepseek" 这种 key）。
      if (!skipUsageLog && !probe) await logUsage(env, {
        provider: cand.provider || "unknown", model: r.model || resolveModel(env, cand),
        prompt_tokens: r.prompt_tokens, completion_tokens: r.completion_tokens, tokens_estimated: r.tokens_estimated,
        task: a.task || "chat", ok: true, free: cand.tier !== "paid", cost_cny: charged,
        fell_back: attempts.length > 1, attempts: attempts.length, latency_ms: Date.now() - started
      });
      if (coolDirty) await saveCooldowns(env, cool);
      return {
        ok: true,
        kv_ops_health: coolReadOps + (coolDirty ? 1 : 0),
        text: r.text,
        model: r.model,
        provider: r.provider,
        provider_name: r.provider_name,
        label: r.label,
        tier: r.tier,
        transport: r.transport || "http",
        // P1-6：透传上游 usage（委托方按 ai-pricing 记真值）；没回则 null。
        usage: r.usage || null,
        prompt_tokens: r.prompt_tokens,
        completion_tokens: r.completion_tokens,
        tokens_estimated: r.tokens_estimated,
        ms: Date.now() - started,
        attempts,
        cooled: cooledKeys,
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
  // 被 maxAttempts 截断时把 _capped 拼进 error_code：台账没有单独的列，
  // 但面板/排查必须能看出"不是所有通道都试过"，否则会把截断当成全池不可用。
  // P1-6：skipUsageLog / probe 形态不写——委托方（网关）自己记台账，探针不进成本面板。
  const last = attempts[attempts.length - 1] || {};
  const failCode = budgetBlocked ? "budget_exhausted" : (last.code || "all_failed");
  if (!skipUsageLog && !probe) await logUsage(env, {
    provider: last.provider || "none", model: last.model || "none", task: a.task || "chat",
    ok: false, free: true, error_code: capReached ? failCode + "_capped" : failCode,
    fell_back: true, attempts: attempts.length, latency_ms: Date.now() - started
  });
  if (coolDirty) await saveCooldowns(env, cool);

  return {
    ok: false,
    kv_ops_health: coolReadOps + (coolDirty ? 1 : 0),
    code: failCode,
    ms: Date.now() - started,
    attempts,
    cooled: cooledKeys,
    degraded: true,
    capped: capReached,
    attempt_cap: maxAttempts || null,
    channels_untried: capReached ? chain.length - attempts.length : 0,
    detail: attempts.map((x) => x.label + "=" + (x.code || "fail")).join("; ").slice(0, 300)
      + (cooledKeys.length ? " ｜本轮跳过冷却中的 " + cooledKeys.join("、") : ""),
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

// P1-6（2026-11-24）双路由合并：ai-gateway 的 aiChat/probeProvider 改为委托本文件执行，
// 以下导出是网关需要的护栏与账本接口（addTodayCost=付费护栏账，readCooldowns=健康度唯一真相）。
export { addTodayCost, providerConfig, PAID_COST_PER_CALL_RMB, DAILY_BUDGET_RMB_DEFAULT };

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
    // 绑定型通道（Workers AI）没有 /models 可查，能查的只有绑定本身。
    if (cfg.binding) {
      out.push({ provider: id, configured: true, transport: "binding:" + cfg.binding, models: [] });
      continue;
    }
    const url = cfg.base + "/models";
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: Object.assign({ "Authorization": "Bearer " + cfg.key }, accessHeaders(env, cfg.base))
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
  // 默认体检仍只打长文链（FREE+GENERAL），成本不变；
  // 但点对点探针（scope=provider:x / key:x）要能打到小任务链的通道：
  // tencent_mm 这类只出现在 SMALL_CHAIN 里，以前按 FREE+GENERAL 过滤永远探不到，
  // 排查"这条通道到底通不通"只能靠猜。付费档仍然只有 scope=all 才发请求（硬规则）。
  const one = /^(?:provider|key):(.+)$/.exec(s);
  let all = s === "all"
    ? FREE_CHAIN.concat(GENERAL_CHAIN).concat(SMALL_CHAIN).concat(PAID_CHAIN)
    : FREE_CHAIN.concat(GENERAL_CHAIN).concat(one ? SMALL_CHAIN.filter((c) => c.tier !== "paid") : []);
  if (one) all = all.filter((c) => c.provider === one[1] || c.key === one[1]);
  const out = [];
  for (const cand of all) {
    const cfg = providerConfig(env, cand.provider);
    if (!cfg) {
      out.push({ key: cand.key, configured: false });
      continue;
    }
    // 绑定型通道没有 baseUrl，探针直接走 env.AI.run（复用 callOnce，口径和真实调用一致）
    if (cfg.binding) {
      const r0 = await callOnce(env, cand, { messages: [{ role: "user", content: "hi" }], maxTokens: 8, temperature: 0 });
      out.push({
        key: cand.key,
        configured: true,
        transport: "env.AI",
        model: resolveModel(env, cand),
        ok: !!r0.ok,
        code: r0.code || null,
        ms: r0.ms || 0,
        content_len: r0.ok ? String(r0.text || "").length : 0,
        body: (r0.ok ? String(r0.text || "") : String(r0.detail || "")).slice(0, 300)
      });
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
        headers: Object.assign({ "Authorization": "Bearer " + cfg.key, "Content-Type": "application/json" }, accessHeaders(env, cfg.base)),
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

async function getJson(url, key, timeoutMs = 8000, extraHeaders = null) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: Object.assign({ "Authorization": "Bearer " + key, "Accept": "application/json" }, extraHeaders || null),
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

  // 2026-11-18 官网复核：「API-Inference 使用限制」页已不再写"每日 2000 次"，
  // 改为用魔粒兑换调用（注册登录 200 魔粒/日 + 绑定阿里云 50 魔粒/日，发放起 24 小时有效），
  // Qwen/Qwen3.8-Flash-Next 模型页写着「调用消耗 1 魔粒/次」。
  // 官方 OpenAPI 规范（modelscope.cn/.well-known/openapi.json）里 Magicube 标签下有正式余额端点，
  // 用的就是这把 API Token（bearerAuth 的说明写的就是 ModelScope API Token）——
  // 所以不必为了"今天魔粒到没到"去自动化登录：直接读余额，读不到再退回静态口径。
  const bal = await getJson("https://modelscope.cn/openapi/v1/magicubes/balance", cfg.key, 8000);
  const b = (bal.data && bal.data.data) || {};
  const avail = Number(b.available_balance);
  const total = Number(b.total_balance);
  const hasBalance = bal.ok && Number.isFinite(avail);
  const reachable = hasBalance || await probeReachable(env, "modelscope");
  return {
    provider: "魔搭 ModelScope",
    available: hasBalance ? avail : null,
    unit: "魔粒（1 魔粒 ≈ 1 次本模型调用）",
    status: hasBalance ? "ok" : (reachable ? "ok" : "unavailable"),
    reachable,
    balance_source: hasBalance ? "official_api" : "none",
    frozen: Number.isFinite(Number(b.frozen_amount)) ? Number(b.frozen_amount) : null,
    total_balance: Number.isFinite(total) ? total : null,
    url: "https://www.modelscope.cn/docs/model-service/API-Inference/limits",
    detail: (hasBalance
      ? ("官方余额接口读到当前可用 " + avail + " 魔粒（≈" + avail + " 次调用）。")
      : "余额接口没读到（" + (bal.status ? "HTTP " + bal.status : "不可达") + "），只能给静态口径。") +
      (reachable
        ? " 发放口径：每日登录 200 魔粒 + 绑定阿里云 50，短期魔粒自发放起 24 小时有效、不结转；本模型 1 魔粒/次。" +
          "并发按平台压力动态调整，官方只承诺保障单并发——批量要串行。"
        : " 无法连接（Key 失效或端点不可达）")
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
  const r = await getJson(cfg.base + "/models", cfg.key, timeoutMs || 6000, accessHeaders(env, cfg.base));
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
// 2026-12-03 U-064：TTL 从 90 秒提到 30 分钟。Owner 明确「额度不需要实时，
// 上午/下午/晚上各更新一次就够」；90 秒等于每次打开都重算，D1 读额度就是这么烧穿的。
// 注意：探测走 GET /models，不生成 token，**不消耗任何模型额度**。
const QUOTA_CACHE_KEY = "quota:report:v1";
const QUOTA_CACHE_TTL_S = 1800;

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
export function routerStatus(env, orderKeys, cool) {
  const ov = Array.isArray(orderKeys) && orderKeys.length ? orderKeys : [];
  const coolMap = cool && typeof cool === "object" ? cool : {};
  const now = Date.now();
  const all = FREE_CHAIN.concat(GENERAL_CHAIN).concat(PAID_CHAIN);
  const warnings = [];
  for (const c of all) {
    if (c.warning) warnings.push({ key: c.key, warning: c.warning });
    if (!providerConfig(env, c.provider)) {
      const p = PROVIDERS[c.provider];
      warnings.push({
        key: c.key,
        warning: p && p.binding
          ? ("未绑定 " + p.binding + "（wrangler 的 ai.binding），该通道会被自动跳过")
          : ("缺少 Secret " + (p ? p.keyEnv : "?") + "，该通道会被自动跳过")
      });
    }
  }
  const cooledAt = (k) => {
    const until = Number(coolMap[k]) || 0;
    return until > now ? until : 0;
  };
  return {
    order: applyFreeOrder(all, ov).map((c) => ({
      key: c.key,
      label: c.label,
      tier: c.tier,
      model: resolveModel(env, c),
      provider: c.provider,
      configured: !!providerConfig(env, c.provider),
      key_env: PROVIDERS[c.provider] ? (PROVIDERS[c.provider].keyEnv || null) : null,
      transport: PROVIDERS[c.provider] && PROVIDERS[c.provider].binding ? "binding" : "http",
      // 冷却中的通道照实标出来（含截止时刻）：面板要能说清"现在为什么不是它先答"。
      cooling_until: cooledAt(c.key) || null
    })),
    order_source: ov.length ? "kv" : "code",
    // 批量（榨额度）顺序单列一份：它由代码里的 DRAIN_ORDER 决定，不受面板 ↑↓ 影响，
    // 面板要能如实写出"日常按你排的，批量按额度排的"两条不同的顺序。
    drain_order: applyDrainOrder(FREE_CHAIN).map((c) => c.key),
    // 当前冷却名单（只含还在未来的）。空对象 = 没有通道在冷却。
    cooling: Object.keys(coolMap).filter((k) => cooledAt(k)).reduce((o, k) => {
      o[k] = new Date(cooledAt(k)).toISOString();
      return o;
    }, {}),
    warnings
  };
}
