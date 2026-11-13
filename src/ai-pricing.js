// DeepSeek official pricing snapshot for LifeOS AI Assistant V1.
// Prices are USD per 1,000,000 tokens, from the official models & pricing page.
// This file is configuration only; no keys or personal data.

export const AI_PRICING_META = {
  source: "https://api-docs.deepseek.com/quick_start/pricing",
  source_label: "DeepSeek API Docs · Models & Pricing",
  accessed: "2026-11-01",
  currency: "USD",
  unit: "per 1M tokens",
  peak: {
    timezone: "UTC",
    weekdays: [1, 2, 3, 4, 5],
    windows: [[1, 4], [6, 10]],
    note: "周一至周五 01:00–04:00、06:00–10:00 UTC 为高峰；其余时段为非高峰"
  },
  fx: {
    usd_cny: 6.670992,
    source: "https://open.er-api.com/v6/latest/USD",
    provider: "exchangerate-api.com",
    updated: "2026-11-01T00:02:31Z",
    note: "非实时汇率；仅用于人民币估算，明确标注来源与更新时间"
  },
  official_model_ids: ["deepseek-flash", "deepseek-v4-pro"],
  note: "官方价格页当前列出 deepseek-flash 与 deepseek-v4-pro；旧 ID 仅做价格映射，不保证仍可调用。"
};

export const AI_MODELS = {
  "deepseek-flash": {
    display: "DeepSeek-V4.1-Flash-1017",
    context: "1M",
    off: { hit: 0.003, miss: 0.15, out: 0.6 },
    peak: { hit: 0.006, miss: 0.3, out: 1.2 }
  },
  "deepseek-v4-pro": {
    display: "DeepSeek-V4-Pro",
    context: "1M",
    off: { hit: 0.022, miss: 0.66, out: 1.98 },
    peak: { hit: 0.044, miss: 1.32, out: 3.96 }
  }
};

export const AI_MODEL_ALIASES = {
  "deepseek-flash": "deepseek-flash",
  "deepseek-v4-pro": "deepseek-v4-pro",
  "deepseek-pro": "deepseek-v4-pro",
  "deepseek-chat": "deepseek-flash",
  "deepseek-reasoner": "deepseek-flash",
  "DeepSeek-V4.1-Flash-1017": "deepseek-flash",
  "DeepSeek-V4-Pro": "deepseek-v4-pro"
};

export function resolveModel(model) {
  const requested = String(model || "").trim();
  const canonical = AI_MODEL_ALIASES[requested] || "deepseek-flash";
  const known = Object.prototype.hasOwnProperty.call(AI_MODEL_ALIASES, requested);
  const entry = AI_MODELS[canonical];
  return {
    requested: requested || "(unset)",
    canonical,
    display: entry.display,
    context: entry.context,
    known,
    alias_note: known
      ? (requested === canonical ? "当前官方模型 ID" : "旧/别名 ID，仅用于价格映射；不保证仍可调用")
      : "未识别的模型 ID；保守按 Flash 估算，实际以 API 返回与官方账单为准"
  };
}

export function isPeak(date = new Date()) {
  const day = date.getUTCDay();
  const hour = date.getUTCHours();
  return AI_PRICING_META.peak.weekdays.includes(day)
    && AI_PRICING_META.peak.windows.some(([a, b]) => hour >= a && hour < b);
}

export function priceFor(model, peak) {
  const r = resolveModel(model);
  const p = AI_MODELS[r.canonical];
  return peak ? p.peak : p.off;
}

export function usdToCny(usd) {
  return Math.round(Number(usd || 0) * AI_PRICING_META.fx.usd_cny * 10000) / 10000;
}

export function estimateCallCost(inputTokens, outputTokens, model, peak, hitRatio = 0) {
  const p = priceFor(model, peak);
  const hit = Math.max(0, Math.min(1, Number(hitRatio) || 0));
  const hitTokens = inputTokens * hit;
  const missTokens = inputTokens - hitTokens;
  const inputUsd = (hitTokens * p.hit + missTokens * p.miss) / 1e6;
  const outputUsd = outputTokens * p.out / 1e6;
  const usd = inputUsd + outputUsd;
  return {
    hit_tokens: Math.round(hitTokens),
    miss_tokens: Math.round(missTokens),
    input_usd: round6(inputUsd),
    output_usd: round6(outputUsd),
    usd: round6(usd),
    cny: usdToCny(usd)
  };
}

export function costFromUsage(usage, model, peak) {
  const u = usage || {};
  const prompt = Number(u.prompt_tokens || 0);
  const completion = Number(u.completion_tokens || 0);
  let hit = Number(u.prompt_cache_hit_tokens || 0);
  let miss = Number(u.prompt_cache_miss_tokens || 0);
  if (!hit && !miss && prompt) miss = prompt;
  if (prompt && hit + miss === 0) miss = prompt;
  const p = priceFor(model, peak);
  const inputUsd = (hit * p.hit + miss * p.miss) / 1e6;
  const outputUsd = completion * p.out / 1e6;
  const usd = inputUsd + outputUsd;
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: Number(u.total_tokens || prompt + completion),
    cache_hit_tokens: hit,
    cache_miss_tokens: miss,
    input_usd: round6(inputUsd),
    output_usd: round6(outputUsd),
    usd: round6(usd),
    cny: usdToCny(usd),
    pricing_source: AI_PRICING_META.source,
    fx_source: AI_PRICING_META.fx.source,
    fx_updated: AI_PRICING_META.fx.updated
  };
}

function round6(n) {
  return Math.round(Number(n || 0) * 1e6) / 1e6;
}
