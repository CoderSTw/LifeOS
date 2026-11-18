// LifeOS V5 · AI 模型注册表（纯数据 + 判定，不访问网络/存储）
//
// 核实说明：以下"免费额度/限流"只在能从官方文档或官方目录直接确认时才填写；
// 无法确认的一律标 "待核实"，不编造数字。核实日期见 verified 字段。
//
// 隐私闸门 archiveAllowed 的含义：该提供商是否允许接收 LifeOS 的个人档案正文。
// 判定依据是平台归属与官方数据条款，而不是"它免费"。
// 个人档案（事件/文档/财务/健康/关系）默认只走 archiveAllowed=true 的提供商。

// 档案权限的唯一真相来源是资源目录（第 2 步）。
// 模型池里每个提供商的 archiveAllowed 由目录推导，避免两处配置漂移：
// 目录说不行，这里就不行。
import { AI_RESOURCE_CATALOG, canTouchArchive, ARCHIVE_POLICY } from "./ai-resources.js";

const _archiveByProvider = {};
for (const r of AI_RESOURCE_CATALOG) {
  _archiveByProvider[r.provider] = canTouchArchive(sanitizeForGate(r));
}
function sanitizeForGate(r) {
  // 目录条目已是清洗后的形状；这里只做防御性取值。
  // free 必须带上：2026-11-10 的档案政策按“是否免费”放行。
  return { free: r.free, archive_allowed: r.archive_allowed, status: r.status, cls: r.cls };
}

export const AI_PROVIDERS = {
  workersai: {
    id: "workersai",
    name: "Cloudflare Workers AI",
    kind: "binding",                       // 通过 Worker 的 ai 绑定调用，无需 API Key
    free: true,
    paid: false,
    archiveAllowed: true,                  // 与 D1/KV 同属 Cloudflare 平台，不新增数据出境
    needsKey: false,
    limits: { free_quota: "10,000 neurons/天（官方 Free plan）", rpm: "待核实", rpd: "待核实" },
    docs: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    verified: "2026-11-01",
    note: "免费额度按 neuron 计，不是按请求数；不同模型每次消耗不同。"
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek（付费，唯一付费模型）",
    kind: "openai",
    free: false,
    paid: true,
    archiveAllowed: true,
    needsKey: true,
    keyEnv: "AI_API_KEY",
    baseEnv: "AI_API_BASE",
    limits: { free_quota: "无免费额度", rpm: "官方按账号动态", rpd: "待核实" },
    docs: "https://api-docs.deepseek.com/quick_start/pricing/",
    verified: "2026-11-01",
    note: "当前只有 Flash 档；不存在 DeepSeek Pro 的可用付费通道，不得路由到 Pro。"
  },
  groq: {
    id: "groq",
    name: "GroqCloud",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: false,                 // 第三方平台，个人档案默认不发
    needsKey: true,
    keyEnv: "GROQ_API_KEY",
    baseEnv: "GROQ_API_BASE",
    limits: { free_quota: "有免费档，具体额度待核实", rpm: "待核实", rpd: "待核实" },
    docs: "https://console.groq.com/docs/rates",
    verified: "2026-11-01",
    note: "未配置 GROQ_API_KEY 时不参与路由。"
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter（含 :free 模型）",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: false,                 // 免费模型常带数据再利用条款，档案内容不发
    needsKey: true,
    keyEnv: "OPENROUTER_API_KEY",
    baseEnv: "OPENROUTER_API_BASE",
    limits: { free_quota: ":free 模型按模型限额，逐模型待核实", rpm: "待核实", rpd: "待核实" },
    docs: "https://openrouter.ai/docs",
    verified: "2026-11-01",
    note: "需要账号与 Key；未配置时不参与路由。"
  },
  siliconflow: { id: "siliconflow", name: "SiliconFlow", kind: "openai", free: true, archiveAllowed: false, needsKey: true, keyEnv: "SILICONFLOW_API_KEY", baseEnv: "SILICONFLOW_API_BASE", limits: { free_quota: "注册赠送额度，规则待核实" }, docs: "https://docs.siliconflow.cn/", verified: "2026-11-01", note: "暂不启用：额度与数据条款未核实。" },
  zhipu: { id: "zhipu", name: "智谱 BigModel", kind: "openai", free: true, archiveAllowed: false, needsKey: true, keyEnv: "ZHIPU_API_KEY", baseEnv: "ZHIPU_API_BASE", limits: { free_quota: "有免费体验额度，规则待核实" }, docs: "https://open.bigmodel.cn/pricing/", verified: "2026-11-01", note: "暂不启用：需实名与额度规则未核实。" },
  alibaba: { id: "alibaba", name: "阿里云百炼", kind: "openai", free: true, archiveAllowed: false, needsKey: true, keyEnv: "DASHSCOPE_API_KEY", baseEnv: "DASHSCOPE_API_BASE", limits: { free_quota: "新用户 token 包，规则待核实" }, docs: "https://help.aliyun.com/zh/model-studio/", verified: "2026-11-01", note: "暂不启用：额度规则与有效期未逐项核实。" },
  cerebras: { id: "cerebras", name: "Cerebras Inference", kind: "openai", free: true, archiveAllowed: false, needsKey: true, keyEnv: "CEREBRAS_API_KEY", baseEnv: "CEREBRAS_API_BASE", limits: { free_quota: "有免费档，限额待核实" }, docs: "https://inference.cerebras.ai/", verified: "2026-11-01", note: "暂不启用：限额与数据条款未核实。" },
  radeon: {
    id: "radeon",
    name: "AMD Radeon Cloud（免费公共通道）",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: true,                  // 2026-11-10 所有者明确授权；由资源目录的统一登记项推导
    needsKey: true,
    keyEnv: "RADEON_API_KEY",
    baseEnv: "RADEON_API_BASE",
    limits: { free_quota: "官方页面未给稳定数字，以 Token Factory 为准", rpm: "待核实", rpd: "待核实" },
    docs: "https://developer.amd.com.cn/radeon/tokenfactory",
    verified: "2026-11-10",
    note: "OpenAI 兼容，公共免费模型共享额度；Dedicated Model APIs 需要自己的 credits，LifeOS 不使用。"
  },
  radeon_qwen: {
    id: "radeon_qwen",
    name: "AMD Radeon Cloud · Qwen",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: false,                 // 通用/代码通道；档案问答慢且易超时，不授权读档案
    needsKey: true,
    keyEnv: "RADEON_API_KEY",              // 与 radeon 共用同一把 Key
    baseEnv: "RADEON_API_BASE",
    limits: { free_quota: "与 radeon 共用公共免费点数", rpm: "待核实", rpd: "待核实" },
    docs: "https://developer.amd.com.cn/radeon/tokenfactory",
    verified: "2026-11-10",
    note: "同一把 AMD Key 的第二个免费模型；手动可选的通用/代码通道，不读档案。"
  },
  workbuddy: {
    id: "workbuddy",
    name: "WorkBuddy 网关（hy4flash）",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: false,                 // 静态保留；运行时由 ARCHIVE_POLICY.allow_all_free 放行
    needsKey: true,
    keyEnv: "WORKBUDDY_API_KEY",
    baseEnv: "WORKBUDDY_API_BASE",
    limits: { free_quota: "WorkBuddy 会员/每日免费额度，具体数字以客户端为准", rpm: "待核实", rpd: "待核实" },
    docs: "",
    verified: "2026-11-17",
    note: "本机 WorkBuddy 网关 hy4flash 每日免费优先档，经 Cloudflare Tunnel 暴露为公网 HTTPS；默认 300K 上下文。"
  },
  qwen_gw: {
    id: "qwen_gw",
    name: "千问办公网关（qwork-auto）",
    kind: "openai",
    free: true,
    paid: false,
    archiveAllowed: false,                 // 静态保留；运行时由 ARCHIVE_POLICY.allow_all_free 放行
    needsKey: true,
    keyEnv: "QWEN_GW_API_KEY",
    baseEnv: "QWEN_GW_API_BASE",
    limits: { free_quota: "千问办公会员免费额度，具体数字以客户端为准", rpm: "待核实", rpd: "待核实" },
    docs: "",
    verified: "2026-11-17",
    note: "本机千问办公网关 qwork-auto 会员免费档，经 Tunnel 暴露；服务端强制思考、慢。Owner 2026-11-17 指定为免费池第二。"
  }
};

// 2026-11-10 所有者授权：免费模型直接开放档案上下文。
// 只改运行时的 provider 标记；资源目录里历史存下的 archive_allowed 仍保留原值，方便审计。
for (const p of Object.values(AI_PROVIDERS)) {
  if (p.free && ARCHIVE_POLICY.allow_all_free) p.archiveAllowed = true;
}

// 模型池。tier: free | paid；tasks: light | deep | classify
// Workers AI 模型 id 取自 2026-11-01 的官方目录（wrangler ai models list）。
export const AI_MODEL_POOL = [
  {
    provider: "zhipu", model: "env:ZHIPU_MODEL",
    priority: 10, display: "智谱 BigModel · GLM-5.3-Flash（配置决定）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "ZHIPU_MODEL", needsBaseEnv: "ZHIPU_API_BASE",
    note: "优先使用的免费通道；不读档案；服务端拒绝（额度/限流/错误）时自动改用 FlashX。"
  },
  {
    provider: "zhipu", model: "env:ZHIPU_MODEL_FALLBACK",
    priority: 11, display: "智谱 BigModel · FlashX（配置决定）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "ZHIPU_MODEL_FALLBACK", needsBaseEnv: "ZHIPU_API_BASE",
    note: "Flash 额度用尽/被限流时的备用；不读档案。"
  },
  {
    provider: "workersai", model: "@cf/zai-org/glm-4.7-flash",
    priority: 30, display: "GLM-4.7-Flash (Workers AI)",
    tier: "free", tasks: ["light", "classify"], archiveAllowed: true,
    contextChars: 120000, jsonMode: true,
    note: "官方目录描述为 fast and efficient multilingual；中文可用，优先用于轻量任务。",
    verified: "2026-11-01"
  },
  {
    provider: "workersai", model: "@cf/qwen/qwen3-30b-a3b-fp8",
    priority: 31, display: "Qwen3-30B-A3B (Workers AI)",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: true,
    contextChars: 120000, jsonMode: true,
    note: "中文能力强；neuron 消耗高于 8B 档，作为免费池的次选。",
    verified: "2026-11-01"
  },
  {
    provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    priority: 32, display: "Llama-3.1-8B-fast (Workers AI)",
    tier: "free", tasks: ["light", "classify"], archiveAllowed: true,
    contextChars: 120000, jsonMode: false,
    note: "便宜、快；中文与 JSON 稳定性不如上面两个，仅兜底用。2026-11-18 换 -fast 变体：输入费率 4,119 vs 13,778 neurons/1M。",
    verified: "2026-11-18"
  },
  {
    provider: "deepseek", model: "env:AI_MODEL",
    priority: 0, display: "DeepSeek Flash（配置决定）",
    tier: "paid", tasks: ["deep", "light"], archiveAllowed: true,
    contextChars: 64000, jsonMode: true,
    note: "唯一付费模型；深度任务与免费池失败时的兜底。",
    verified: "2026-11-01"
  },
  // ---- 第三方免费通道（V5.2 配置向导）----
  // model 写成 "env:<变量名>"：模型 id 由用户配置的 Secret 决定，代码里不硬编码别人的模型名。
  // 未配置 Key 或模型变量时，callCandidate 直接返回 not_configured 并跳过，不参与实际调用。
  // archiveAllowed 一律 false：第三方平台拿不到个人档案正文，只处理通用问题与非档案内容。
  {
    provider: "groq", model: "env:GROQ_MODEL",
    priority: 50, display: "Groq（配置的模型，需 GROQ_API_KEY + GROQ_MODEL）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "GROQ_MODEL",
    note: "通用问题可用；不允许读档案。"
  },
  {
    provider: "openrouter", model: "env:OPENROUTER_MODEL",
    priority: 90, lastResort: true, display: "OpenRouter（配置的模型，需 OPENROUTER_API_KEY + OPENROUTER_MODEL）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "OPENROUTER_MODEL",
    note: "最后兜底的免费通道；免费模型可能排队/限流；不允许读档案。"
  },
  {
    provider: "siliconflow", model: "env:SILICONFLOW_MODEL",
    priority: 51, display: "SiliconFlow（配置的模型，需 SILICONFLOW_API_KEY + SILICONFLOW_MODEL + SILICONFLOW_API_BASE）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "SILICONFLOW_MODEL", needsBaseEnv: "SILICONFLOW_API_BASE",
    note: "通用问题可用；额度规则与数据条款待核实，不允许读档案。"
  },
  {
    provider: "alibaba", model: "env:DASHSCOPE_MODEL",
    priority: 52, display: "阿里云百炼（配置的模型，需 DASHSCOPE_API_KEY + DASHSCOPE_MODEL + DASHSCOPE_API_BASE）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "DASHSCOPE_MODEL", needsBaseEnv: "DASHSCOPE_API_BASE",
    note: "需实名认证；按地域区分接入域名；不允许读档案。"
  },
  {
    provider: "cerebras", model: "env:CEREBRAS_MODEL",
    priority: 53, display: "Cerebras（配置的模型，需 CEREBRAS_API_KEY + CEREBRAS_MODEL + CEREBRAS_API_BASE）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 40000, jsonMode: true, needsModelEnv: "CEREBRAS_MODEL", needsBaseEnv: "CEREBRAS_API_BASE",
    note: "免费政策与限额待核实；不允许读档案。"
  },
  {
    provider: "radeon", model: "env:RADEON_MODEL",
    priority: 60, display: "AMD Radeon Cloud · DeepSeek-V4-Flash（配置决定）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: true,
    contextChars: 200000, jsonMode: true, needsModelEnv: "RADEON_MODEL",
    note: "公共免费通道，排在普通免费池末位。官方用量参考：输入 0.14 pts / 1M tokens、输出 0.28 pts / 1M、缓存读 0.0028 pts / 1M；points 是相对用量，不是扣费。2026-11-10 实测：带检索片段的档案问答可用（3.7 秒答对并附 5 条来源）；通用知识与代码任务不稳，别当通用主力。"
  },
  {
    provider: "radeon_qwen", model: "env:RADEON_QWEN_MODEL",
    priority: 59, display: "AMD Radeon Cloud · Qwen3.8-27B（配置决定）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false, archiveManualOnly: true,
    contextChars: 200000, jsonMode: true, needsModelEnv: "RADEON_QWEN_MODEL",
    note: "AMD 公共免费通用通道；实测通用/代码/数学正确，档案问答慢且易超时，因此自动档案路由不选它；手动选中仍可处理档案。"
  },
  {
    provider: "workbuddy", model: "env:WORKBUDDY_MODEL",
    priority: 5, display: "WorkBuddy · hy4flash（免费额度，首选）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 300000, jsonMode: true, needsModelEnv: "WORKBUDDY_MODEL",
    note: "本机 WorkBuddy 网关每日免费优先档，默认 300K 上下文；经 Cloudflare Tunnel 供云端使用。Owner 2026-11-17 指定为免费池第一，实测通用/代码/数学全对。"
  },
  {
    provider: "qwen_gw", model: "env:QWEN_GW_MODEL",
    priority: 6, display: "千问办公 · qwork-auto（会员免费，强制思考，第二）",
    tier: "free", tasks: ["light", "deep"], archiveAllowed: false,
    contextChars: 300000, jsonMode: true, needsModelEnv: "QWEN_GW_MODEL",
    note: "本机千问办公网关会员免费档；服务端强制思考、3.3–7.4 秒。Owner 2026-11-17 指定为免费池第二，已去掉 manual-only 标记使其进入自动链。"
  }
];

export function modelsForTask(task, opts) {
  const o = opts || {};
  return AI_MODEL_POOL.filter((m) => {
    if (!m.tasks.includes(task)) return false;
    // 档案上下文必须同时通过模型声明与资源目录两道闸门；目录缺项时一律拒绝（fail closed）。
    // 2026-11-10 所有者授权：免费模型忽略单条 archiveAllowed=false，但仍要求资源目录放行。
    const gateAllowed = _archiveByProvider[m.provider] === true
      && (m.archiveAllowed !== false || (ARCHIVE_POLICY.allow_all_free && !m.archiveManualOnly));
    if (o.archiveContext && !gateAllowed) return false;
    if (o.needJson && m.jsonMode === false) return false;
    return true;
  });
}

// 供第 2 步的隔离自检使用：返回某提供商当前是否可接触档案。
export function providerArchiveGate(provider) {
  return _archiveByProvider[provider] === true;
}

export function providerOf(model) {
  return AI_PROVIDERS[model.provider] || null;
}

export function registrySummary() {
  return AI_MODEL_POOL.map((m) => ({
    provider: m.provider,
    provider_name: (AI_PROVIDERS[m.provider] || {}).name || m.provider,
    model: m.model,
    display: m.display,
    tier: m.tier,
    free: m.tier === "free",
    tasks: m.tasks,
    archive_allowed: m.archiveAllowed,
    context_chars: m.contextChars,
    json_mode: m.jsonMode !== false,
    note: m.note,
    verified: m.verified,
    needs_key: !!(AI_PROVIDERS[m.provider] || {}).needsKey
  }));
}
