// LifeOS V5.2 · 模型配置向导（纯数据 + 纯函数，不访问网络）
//
// 收录原则（沿用第 1、2 步的核实纪律）：
//   1. 只给官方入口，不用博客/论坛链接当依据；
//   2. 免费额度、限流、资格、支付方式：官方页读不到确切结论的一律写 "待核实"，不编数字；
//   3. Secret 名称必须与 src/ai-providers.js 的 keyEnv/baseEnv 与
//      src/ai-providers.js 模型池的 needsModelEnv 完全一致——向导里写的名字
//      就是代码真正读取的名字，不能写一个不存在的变量。
//   4. 不引导绕过实名、年龄、地区或平台资格限制。
//   5. 第三方平台一律 archive_allowed=false：配好 Key 也不会拿到个人档案正文，
//      权限不因"配置成功"而自动改变。

import { AI_PROVIDERS, AI_MODEL_POOL } from "./ai-providers.js";

const WORKER_CONFIG = "wrangler.production.jsonc";   // 生产 Worker：lifeos-mvp

function poolFor(provider) {
  return AI_MODEL_POOL.filter((m) => m.provider === provider);
}

export const MODEL_GUIDE = {
  workersai: {
    title: "Cloudflare Workers AI",
    what: "Cloudflare 自带的模型推理，GLM-4.7-Flash / Qwen3-30B-A3B / Llama-3.1-8B 都在这里。",
    use_in_lifeos: "轻量模式的默认通道，也是允许读取个人档案的两条通道之一（同平台，不新增数据出境）。",
    archive_allowed: true,
    conditions: {
      signup: "需要 Cloudflare 账号（LifeOS 已在用）",
      free: "Free plan 每天 10,000 Neurons（官方 pricing 页，2026-11-01 核实）",
      paid: "超出免费量按 neuron 计费；LifeOS 不自动升级套餐",
      limits: "按 neuron 计，不按请求数；不同模型每次消耗不同",
      eligibility: "沿用当前账号，无需额外注册",
      card: "待核实（Free plan 本身不要求，启用付费用量时需要支付方式）"
    },
    official: {
      home: "https://developers.cloudflare.com/workers-ai/",
      docs: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
      key: "不需要 API Key（使用 Worker 的 ai 绑定）",
      console: "https://dash.cloudflare.com/?to=/:account/workers-ai"
    },
    secrets: [],
    steps: [
      "打开 Cloudflare 控制台 → 你的账号 → Workers AI，确认已同意服务条款。",
      "确认 " + WORKER_CONFIG + " 里存在 `ai` 绑定（LifeOS 已配置，无需改动）。",
      "在 LifeOS「我的 → 系统与服务 → 模型与服务」看状态是否显示「已配置」。",
      "如果显示未配置，说明 Worker 的 ai 绑定丢失，需要恢复绑定后重新部署。"
    ],
    verify: "「我的 → 系统与服务 → 模型与服务」显示已配置；或 GET /m/api/ai/status 中 providers[workersai].configured=true。"
  },
  deepseek: {
    title: "DeepSeek Flash（当前唯一付费通道）",
    what: "深度分析与长档案归纳的兜底模型，按 Token 计费。",
    use_in_lifeos: "深度模式在需要长推理或免费池不可用时使用；允许读取档案（archive_allowed=true）。",
    archive_allowed: true,
    conditions: {
      signup: "需要 DeepSeek 开放平台账号",
      free: "无免费额度",
      paid: "按 Token 计费；LifeOS 侧另有日/月预算硬停",
      limits: "官方按账号动态限流；具体 RPM/RPD 以官方页为准",
      eligibility: "需充值后才能调用",
      card: "需要充值（支付方式按官方页面）"
    },
    official: {
      home: "https://platform.deepseek.com/",
      docs: "https://api-docs.deepseek.com/",
      key: "https://platform.deepseek.com/api_keys",
      pricing: "https://api-docs.deepseek.com/quick_start/pricing/"
    },
    secrets: ["AI_API_BASE", "AI_API_KEY", "AI_MODEL"],
    steps: [
      "打开 https://platform.deepseek.com/api_keys 创建一个 API Key（只显示一次，别贴进聊天框）。",
      "在项目目录执行：npx wrangler secret put AI_API_KEY --config " + WORKER_CONFIG,
      "再执行：npx wrangler secret put AI_MODEL --config " + WORKER_CONFIG + "，值填官方模型名（当前用 flash 档；不存在 DeepSeek Pro，不要填 Pro）。",
      "AI_API_BASE 是明文变量，已在 " + WORKER_CONFIG + " 的 vars 里；只有官方改接入地址时才需要更新。",
      "回到「我的 → 系统与服务 → 模型与服务」确认显示「已配置」。"
    ],
    verify: "发一条深度消息，回答下方会显示实际使用的模型与本次费用；/m/api/ai/usage 有用量记录。",
    note: "LifeOS 不会自动发起付费调用：超过预算或免费池可用时优先免费。"
  },
  groq: {
    title: "GroqCloud",
    what: "速度很快的开源模型推理（Llama / Qwen 等）。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    archive_note: "2026-11-10 所有者授权：免费模型可直接处理原始档案；这是你的明确决定，不是平台默认。",
    conditions: {
      signup: "需要注册 GroqCloud 账号",
      free: "有免费档；具体额度与是否仍开放注册 —— 待核实（以官方限流页为准）",
      paid: "也提供付费档，LifeOS 只用你免费的那部分",
      limits: "按模型分档限流，官方限流页为准",
      eligibility: "地区可用性以官方为准，不做绕过",
      card: "待核实"
    },
    official: {
      home: "https://console.groq.com/",
      docs: "https://console.groq.com/docs",
      key: "https://console.groq.com/keys",
      models: "https://console.groq.com/docs/models",
      pricing: "https://console.groq.com/docs/pricing"
    },
    secrets: ["GROQ_API_KEY", "GROQ_MODEL"],
    base_default: "https://api.groq.com/openai/v1",
    steps: [
      "打开 https://console.groq.com/keys 创建 API Key。",
      "执行：npx wrangler secret put GROQ_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put GROQ_MODEL --config " + WORKER_CONFIG + "，值填官方模型列表里的一个对话模型 id。",
      "接入地址已内置默认值 https://api.groq.com/openai/v1，一般不需要再配 GROQ_API_BASE。",
      "回「我的 → 系统与服务 → 模型与服务」确认状态。"
    ],
    verify: "轻量模式提一个与档案无关的问题；若这次走了 Groq，回答下方会显示实际模型名。"
  },
  openrouter: {
    title: "OpenRouter（含 :free 模型）",
    what: "聚合多家模型的统一接口，带一批免费模型。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    archive_note: "2026-11-10 所有者授权：免费模型可直接处理原始档案；:free 模型的数据再利用条款仍建议自行抽查。",
    conditions: {
      signup: "需要注册并创建 Key",
      free: "官方 FAQ：余额不足 10 credits 时免费模型 50 次/天，≥10 credits 时 1000 次/天（2026-11-01 核实）",
      paid: "购买 credits 后限流更高；不购买也能用免费档",
      limits: "免费模型按模型限流，可能排队",
      eligibility: "地区可用性以官方为准",
      card: "免费档不需要；购买 credits 才需要支付方式"
    },
    official: {
      home: "https://openrouter.ai/",
      docs: "https://openrouter.ai/docs",
      key: "https://openrouter.ai/settings/keys",
      limits: "https://openrouter.ai/docs/api_reference/limits",
      models: "https://openrouter.ai/models?max_price=0"
    },
    secrets: ["OPENROUTER_API_KEY", "OPENROUTER_MODEL"],
    base_default: "https://openrouter.ai/api/v1",
    steps: [
      "打开 https://openrouter.ai/settings/keys 创建 Key（可给 Key 设消费上限，建议设为 0 以保持纯免费）。",
      "执行：npx wrangler secret put OPENROUTER_API_KEY --config " + WORKER_CONFIG + "（Windows PowerShell 若禁止 npx.ps1，改用 node .\\node_modules\\wrangler\\bin\\wrangler.js secret put ...）。",
      "执行：npx wrangler secret put OPENROUTER_MODEL --config " + WORKER_CONFIG + "，值填一个免费模型 id；建议 openrouter/free（自动选择当前可用的免费模型，可能排队）；固定 id（如 google/gemma-4-31b-it:free）也可，但可能被上游限流。名单以官方 models?max_price=0 为准。",
      "接入地址已内置默认值 https://openrouter.ai/api/v1。",
      "回「我的 → 系统与服务 → 模型与服务」确认状态。"
    ],
    verify: "OpenRouter 官方提供 GET /api/v1/key 查询额度；LifeOS 目前不调用它，额度显示为「以官方页面为准」。"
  },
  siliconflow: {
    title: "SiliconFlow 硅基流动",
    what: "国产开源模型推理平台，注册常送体验额度。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    conditions: {
      signup: "需要注册（统一登录 cloud.siliconflow.cn）",
      free: "官方快速上手文档说明注册后可获取 API Key 并调用；赠送额度数量与有效期 —— 待核实",
      paid: "超出部分按 Token 计费",
      limits: "按模型与账号限流，以官方文档为准",
      eligibility: "可能需要实名，按官方要求办理",
      card: "待核实"
    },
    official: {
      home: "https://www.siliconflow.cn/",
      docs: "https://api-docs.siliconflow.cn/docs/userguide/quickstart",
      key: "https://cloud.siliconflow.cn/account/ak",
      pricing: "https://www.siliconflow.cn/pricing"
    },
    secrets: ["SILICONFLOW_API_KEY", "SILICONFLOW_MODEL", "SILICONFLOW_API_BASE"],
    steps: [
      "登录 https://cloud.siliconflow.cn/ ，在 API Keys 页面创建 Key。",
      "执行：npx wrangler secret put SILICONFLOW_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put SILICONFLOW_MODEL --config " + WORKER_CONFIG + "，值填官方模型广场里的模型 id。",
      "执行：npx wrangler secret put SILICONFLOW_API_BASE --config " + WORKER_CONFIG +
        "。注意：接入地址要以官方文档给出的 OpenAI 兼容端点为准，LifeOS 没有内置默认值，不填就显示「已配置但缺接入地址」。"
    ],
    verify: "「我的 → 系统与服务 → 模型与服务」里该项从未配置变为「已配置」，且不再有缺失项。"
  },
  zhipu: {
    title: "智谱 BigModel",
    what: "GLM 系列官方 API。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    conditions: {
      signup: "需要注册并完成实名认证（官方文档要求）",
      free: "官方提供体验/赠送额度；具体余额与有效期以智谱控制台为准（2026-11-02 账户内可见多项赠送）",
      paid: "按 Token 或套餐计费",
      limits: "按套餐与模型限流，以官方文档为准",
      eligibility: "实名认证是前置条件，不做绕过",
      card: "开通付费时需要；纯体验额度是否需支付方式 —— 待核实"
    },
    official: {
      home: "https://bigmodel.cn/",
      docs: "https://docs.bigmodel.cn/cn/guide/start/quick-start",
      key: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
      pricing: "https://open.bigmodel.cn/pricing/"
    },
    secrets: ["ZHIPU_API_KEY", "ZHIPU_MODEL", "ZHIPU_API_BASE"],
    steps: [
      "按官方快速开始完成注册与实名认证，在 API Keys 页面创建 Key。",
      "执行：npx wrangler secret put ZHIPU_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put ZHIPU_MODEL --config " + WORKER_CONFIG + "，值填官方模型列表中的模型名。",
      "执行：npx wrangler secret put ZHIPU_API_BASE --config " + WORKER_CONFIG + "，值填官方 HTTP API 文档给出的兼容端点。"
    ],
    verify: "「我的 → 系统与服务 → 模型与服务」显示已配置；用轻量模式问一个与档案无关的问题验证连通。"
  },
  radeon: {
    title: "AMD Radeon Cloud Token Factory",
    what: "AMD 在自家 GPU 上提供的 OpenAI 兼容推理，公共免费模型里有 DeepSeek-V4-Flash。",
    use_in_lifeos: "手动可选；auto 时排在免费池末位兜底。按你的明确授权，它可以接收档案片段。2026-11-10 实测：带检索片段的档案问答可用；通用知识与代码任务不稳，不建议当通用主力。",
    archive_allowed: true,
    conditions: {
      signup: "需要 AMD AI 开发者账号（developer.amd.com.cn）",
      free: "Public Free Model APIs 标为 Free to use；官方只给相对点数（输入 0.14 / 输出 0.28 / 缓存读 0.0028 pts per 1M tokens），不是扣费",
      paid: "Dedicated Model APIs 需要自己的 credits；LifeOS 不使用",
      limits: "每日点数上限与并发限制未在页面给出稳定数字 —— 待核实",
      eligibility: "按官方页面要求，不做绕过",
      card: "公共免费模型不需要充值；Dedicated 需要 credits"
    },
    official: {
      home: "https://developer.amd.com.cn/radeon/tokenfactory",
      docs: "https://developer.amd.com.cn/radeon/tokenfactory",
      key: "https://developer.amd.com.cn/radeon/tokenfactory"
    },
    secrets: ["RADEON_API_KEY", "RADEON_MODEL"],
    base_default: "https://developer.amd.com.cn/radeon/api/v1",
    steps: [
      "打开 https://developer.amd.com.cn/radeon/tokenfactory ，登录后打开 DeepSeek-V4-Flash 卡片，复制 API Key（不要贴进聊天框）。",
      "执行：npx wrangler secret put RADEON_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put RADEON_MODEL --config " + WORKER_CONFIG + "，值填卡片上的 Model 字段：DeepSeek-V4-Flash。若官方改名，以 /api/ai/models 返回为准。",
      "接入地址已内置默认值 https://developer.amd.com.cn/radeon/api/v1，一般不需要再配 RADEON_API_BASE。",
      "回「设置 → 常用 → 模型额度」确认出现 AMD Radeon Cloud，再用 AI 模式选它问一句验证。"
    ],
    verify: "「设置 → 常用 → 模型额度」出现 AMD Radeon Cloud 且显示免费可用；或 GET /api/ai/models 看 radeon 的真实模型清单。"
  },
  radeon_qwen: {
    title: "AMD Radeon Cloud · Qwen3.8-27B",
    what: "同一把 AMD Key 上的第二个公共免费模型，偏向通用对话、代码与数学。",
    use_in_lifeos: "手动可选的免费通用/代码通道；不进 auto，避免把普通问答拖慢。实测通用/代码/数学正确，档案问答慢且易超时。",
    archive_allowed: false,
    archive_note: "自动路由不会把档案交给它；请也不要在手动选中它时问档案问题，档案问答用 Radeon DeepSeek-V4 或其它允许读档案的通道。",
    conditions: {
      signup: "沿用 AMD AI 开发者账号与 Radeon 的同一把 Key，不需要再申请第二把",
      free: "Public Free Model APIs 标为 Free to use；与 Radeon 共用同一份免费点数",
      paid: "Dedicated Model APIs 需要自己的 credits；LifeOS 不使用",
      limits: "每日点数上限与并发限制未在页面给出稳定数字 —— 待核实",
      eligibility: "按官方页面要求，不做绕过",
      card: "公共免费模型不需要充值；Dedicated 需要 credits"
    },
    official: {
      home: "https://developer.amd.com.cn/radeon/tokenfactory",
      docs: "https://developer.amd.com.cn/radeon/tokenfactory",
      key: "https://developer.amd.com.cn/radeon/tokenfactory"
    },
    secrets: ["RADEON_API_KEY", "RADEON_QWEN_MODEL"],
    base_default: "https://developer.amd.com.cn/radeon/api/v1",
    steps: [
      "沿用 Radeon 的同一把 API Key；不需要再申请第二把。",
      "执行：npx wrangler secret put RADEON_QWEN_MODEL --config " + WORKER_CONFIG + "，值填 Qwen3.8-27B。",
      "接入地址已内置默认值 https://developer.amd.com.cn/radeon/api/v1，不需要单独配置。",
      "回「设置 → 常用 → 模型额度」确认 Radeon Cloud 行；在 AI 模式里选 Radeon Qwen3.8 验证。"
    ],
    verify: "AI 模式选 Radeon Qwen3.8 问一个通用或代码问题；回答下方应显示 AMD Radeon Cloud · Qwen3.8-27B · 免费。"
  },
  alibaba: {
    title: "阿里云百炼（DashScope）",
    what: "通义千问系列官方 API。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    conditions: {
      signup: "需要阿里云账号并完成实名认证（官方文档明确）",
      free: "官方「新人免费额度」页说明免费额度需先实名；OAuth 认证通道每天 2000 次调用与控制台 Key 额度相互独立（2026-11-01 核实）",
      paid: "超出免费额度按 Token 计费",
      limits: "各地域独立接入域名、独立 Key 与模型列表，不能跨地域混用（官方强调）",
      eligibility: "实名认证前置",
      card: "使用付费额度时需要支付方式"
    },
    official: {
      home: "https://www.aliyun.com/product/bailian",
      docs: "https://help.aliyun.com/zh/model-studio/get-api-key",
      key: "https://help.aliyun.com/zh/model-studio/get-api-key",
      free_quota: "https://help.aliyun.com/zh/model-studio/new-free-quota"
    },
    secrets: ["DASHSCOPE_API_KEY", "DASHSCOPE_MODEL", "DASHSCOPE_API_BASE"],
    steps: [
      "按官方「获取与配置 API Key」文档创建 Key，注意先选对地域。",
      "执行：npx wrangler secret put DASHSCOPE_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put DASHSCOPE_MODEL --config " + WORKER_CONFIG + "，值填官方模型列表里的模型 id。",
      "执行：npx wrangler secret put DASHSCOPE_API_BASE --config " + WORKER_CONFIG +
        "，值填官方文档中该地域对应的 OpenAI 兼容接入地址（地域不同地址不同）。"
    ],
    verify: "「我的 → 系统与服务 → 模型与服务」显示已配置；跨地域混用会直接报错，此时检查接入地址与 Key 是否同地域。"
  },
  cerebras: {
    title: "Cerebras Inference",
    what: "主打超低延迟的开源模型推理。",
    use_in_lifeos: "可选的免费通用/档案通道；2026-11-10 起按你的明确授权可接收档案。",
    archive_allowed: true,
    conditions: {
      signup: "需要注册 Cloud Console 账号",
      free: "免费政策在 2026 年有过调整；当前是否仍有长期免费档与具体限额 —— 待核实，以官方 pricing 与 rate-limits 页为准",
      paid: "提供按 Token 付费档",
      limits: "官方限流页为准",
      eligibility: "地区可用性以官方为准",
      card: "待核实"
    },
    official: {
      home: "https://inference.cerebras.ai/",
      docs: "https://inference-docs.cerebras.ai/",
      key: "https://inference-docs.cerebras.ai/console/api-keys",
      limits: "https://inference-docs.cerebras.ai/support/rate-limits",
      pricing: "https://www.cerebras.ai/pricing"
    },
    secrets: ["CEREBRAS_API_KEY", "CEREBRAS_MODEL", "CEREBRAS_API_BASE"],
    steps: [
      "在 Cerebras Cloud Console 创建 API Key（官方文档：console/api-keys）。",
      "执行：npx wrangler secret put CEREBRAS_API_KEY --config " + WORKER_CONFIG,
      "执行：npx wrangler secret put CEREBRAS_MODEL --config " + WORKER_CONFIG + "，值填官方模型列表中的模型 id。",
      "执行：npx wrangler secret put CEREBRAS_API_BASE --config " + WORKER_CONFIG + "，值填官方文档给出的兼容端点。"
    ],
    verify: "「我的 → 系统与服务 → 模型与服务」显示已配置。"
  }
};

// 与代码对齐：把 providers 里的 keyEnv/baseEnv/modelEnv 直接读出来，
// 向导显示的变量名就是网关真正读取的变量名。
export function guideFor(providerId, providerState) {
  const g = MODEL_GUIDE[providerId];
  const p = AI_PROVIDERS[providerId];
  if (!g || !p) return null;
  const pool = poolFor(providerId);
  return Object.assign({}, g, {
    provider: providerId,
    provider_name: p.name,
    key_env: p.keyEnv || null,
    base_env: p.baseEnv || null,
    base_default: g.base_default || null,
    model_env: (pool[0] && pool[0].needsModelEnv) || (providerId === "deepseek" ? "AI_MODEL" : null),
    pool_models: pool.map((m) => ({ model: m.model, display: m.display, tier: m.tier, tasks: m.tasks })),
    configured: !!(providerState && providerState.configured),
    missing: (providerState && providerState.missing) || [],
    // 隐私闸门只从 providers 读，不在这里二次判定，避免两处漂移。
    archive_allowed: !!p.archiveAllowed
  });
}

export function guideSummary(providerStates) {
  const byId = {};
  (providerStates || []).forEach((s) => { byId[s.id] = s; });
  return Object.keys(MODEL_GUIDE).map((id) => guideFor(id, byId[id])).filter(Boolean);
}
