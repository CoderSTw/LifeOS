// LifeOS V5 第 2 步 · AI 资源目录（纯数据 + 纯函数，不访问网络与存储）
//
// 收录原则：
//   1. 额度与限流只在能引用官方页面时才写具体数字，并记 verified 日期与来源 URL；
//      官方页取不到、条款读不懂、只有博客转述的，一律 status='unverified'，
//      quota_* 留 NULL —— 宁可未知，不制造准确假象。
//   2. 分类：A 官方免费 API；B 官方签到/积分/赠送；C 第三方中转；D 社区资源情报；
//      P 官方付费（DeepSeek 这类兜底通道，不属于免费资源，但要在目录里可见可管）。
//   3. 隐私：C 类与未核实来源一律 archive_allowed=0、kv_context_allowed=0，
//      永远拿不到个人档案。A 类也只有同平台/已确认条款的才允许档案上下文。
//   4. 签到：只有服务商明确允许自动化、且不需要共享账号凭据时 auto_claim_allowed 才为 1。
//      本目录当前没有任何一条满足该条件，因此全部为 0（只提供提醒与官方入口）。

// 2026-11-10 所有者决定：所有免费模型可直接处理原始档案，不做脱敏。
// 这是明确授权，不是行业默认；要收回时只改这一处，路由与状态会跟着变。
export const ARCHIVE_POLICY = {
  allow_all_free: true,
  decided_at: "2026-11-10",
  decided_by: "owner",
  note: "所有免费模型可直接处理原始档案，不做脱敏；付费/未配置通道仍按原规则。"
};

export const AI_RESOURCE_CATALOG = [
  {
    resource_key: "workersai",
    provider: "workersai",
    name: "Cloudflare Workers AI",
    cls: "A", official: 1, has_api: 1, needs_key: 0, free: 1, status: "available",
    quota_source: "provider_api",
    quota_total: 10000, quota_unit: "Neurons", quota_period: "day",
    verified_source: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    last_verified_at: "2026-11-01",
    checkin_supported: "no", checkin_cycle: "n/a", checkin_method: "n/a", auto_claim_allowed: 0,
    claim_url: "",
    archive_allowed: 1, kv_context_allowed: 1, privacy_risk: "low",
    source_url: "https://developers.cloudflare.com/workers-ai/",
    notes: "与 D1/KV 同属 Cloudflare 平台，经 Worker 的 ai 绑定调用，不需要额外密钥。" +
      "额度按 neuron 计且随模型与长度变化，LifeOS 本地只统计 Token 与调用次数，neuron 余量需在控制台查看。"
  },
  {
    resource_key: "deepseek",
    provider: "deepseek",
    name: "DeepSeek（付费兜底，唯一付费模型）",
    cls: "P", official: 1, has_api: 1, needs_key: 1, free: 0, status: "available",
    quota_source: "local_usage",
    quota_total: null, quota_unit: "CNY", quota_period: "month",
    verified_source: "https://api-docs.deepseek.com/quick_start/pricing/",
    last_verified_at: "2026-11-01",
    checkin_supported: "no", checkin_cycle: "n/a", checkin_method: "n/a", auto_claim_allowed: 0,
    claim_url: "",
    archive_allowed: 1, kv_context_allowed: 1, privacy_risk: "medium",
    source_url: "https://api-docs.deepseek.com/",
    notes: "不是免费资源，列入目录是为了让付费兜底通道同样受预算与用量约束。" +
      "不存在 DeepSeek Pro 的可用付费通道，不得路由到 Pro。"
  },
  {
    resource_key: "openrouter",
    provider: "openrouter",
    name: "OpenRouter（:free 模型）",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "unverified",
    quota_source: "provider_api",
    quota_total: 50, quota_unit: "Requests", quota_period: "day",
    verified_source: "https://openrouter.ai/docs/api-reference/limits",
    last_verified_at: "2026-11-01",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "https://openrouter.ai/credits",
    archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://openrouter.ai/docs",
    notes: "官方限流页可读到的部分：余额 <10 credits 时 20 次/分钟、50 次/天；≥10 credits 时 1000 次/天。" +
      "但 :free 模型的数据再利用条款逐模型不同，官方页未确认，故按高风险第三方处理：不得发送个人档案。" +
      "status 标 unverified 的原因：额度依赖账号余额档位，且免费模型清单随供应商变动。"
  },
  {
    resource_key: "groq",
    provider: "groq",
    name: "GroqCloud",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "unverified",
    quota_source: "unknown",
    quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "",
    last_verified_at: "2026-11-01",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "https://console.groq.com/keys",
    archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://console.groq.com/docs",
    notes: "官方文档页在本次核实中返回 403，无法取得可靠数字；额度与限流全部留空，不引用第三方博客。"
  },
  {
    resource_key: "siliconflow",
    provider: "siliconflow",
    name: "SiliconFlow 硅基流动",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "unverified",
    quota_source: "unknown", quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "", last_verified_at: "2026-11-01",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "", archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://docs.siliconflow.cn/",
    notes: "注册赠送额度的规则、有效期与是否可签到未获官方确认，不写入具体数字。"
  },
  {
    resource_key: "zhipu",
    provider: "zhipu",
    name: "智谱 BigModel",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "available",
    quota_source: "account_gift", quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash", last_verified_at: "2026-11-02",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys", archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://open.bigmodel.cn/pricing/",
    expires_at: "2026-12-02T12:31:44+08:00",
    expires_note: "主额度（20 次调用 / GLM-5.3-Flash 15M / FlashX 3M）2026-12-02 到期；搜索 100 次与基础 tokens 2M 于 2027-02-02 到期。",
    notes: "2026-11-02 账户内确认有多项赠送额度（基础调用 / GLM-5.3-Flash / FlashX / 搜索 / 基础 tokens），具体余额与到期日以智谱控制台为准；已完成一次无档案连通测试。"
  },
  {
    resource_key: "radeon",
    provider: "radeon",
    name: "AMD Radeon Cloud Token Factory",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "available",
    quota_source: "unknown",
    quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "https://developer.amd.com.cn/radeon/tokenfactory",
    last_verified_at: "2026-11-10",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    archive_allowed: 1, kv_context_allowed: 1, privacy_risk: "high",
    source_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    notes: "OpenAI 兼容的公共免费通道，接入地址 https://developer.amd.com.cn/radeon/api/v1。" +
      "官方用量参考：输入 0.14 pts / 1M tokens，输出 0.28 pts / 1M tokens，缓存读 0.0028 pts / 1M tokens；" +
      "页面明确写着 Free to use、points 只表示相对用量而非扣费。每日点数上限未公布，目录不写具体数字。" +
      "2026-11-10 实测：带检索片段的档案问答可用；通用知识与代码任务出现答非所问/答错，不建议当通用主力。" +
      "2026-11-10 按所有者明确授权允许档案上下文；这是逐批豁免，不改变其它第三方通道的默认隔离。"
  },
  {
    resource_key: "radeon_qwen",
    provider: "radeon_qwen",
    name: "AMD Radeon Cloud · Qwen3.8-27B",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "available",
    quota_source: "unknown",
    quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "https://developer.amd.com.cn/radeon/tokenfactory",
    last_verified_at: "2026-11-10",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    notes: "与 radeon 共用同一把 RADEON_API_KEY 与接入地址；2026-11-10 实测通用/代码/数学正确，档案问答慢且易超时，因此不读档案。"
  },
  {
    resource_key: "alibaba_bailian",
    provider: "alibaba",
    name: "阿里云百炼",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "unverified",
    quota_source: "unknown", quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "", last_verified_at: "2026-11-01",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "", archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://help.aliyun.com/zh/model-studio/",
    notes: "新用户 token 包的额度、有效期与领取条件未核实。"
  },
  {
    resource_key: "cerebras",
    provider: "cerebras",
    name: "Cerebras Inference",
    cls: "A", official: 1, has_api: 1, needs_key: 1, free: 1, status: "unverified",
    quota_source: "unknown", quota_total: null, quota_unit: null, quota_period: null,
    verified_source: "", last_verified_at: "2026-11-01",
    checkin_supported: "待核实", checkin_cycle: "待核实", checkin_method: "manual", auto_claim_allowed: 0,
    claim_url: "", archive_allowed: 0, kv_context_allowed: 0, privacy_risk: "high",
    source_url: "https://inference.cerebras.ai/",
    notes: "官方页在本次核实中重定向到聊天入口，未取得免费档限额依据。"
  },
  // 本机网关：客户端会员/每日免费额度经 Cloudflare Tunnel 暴露为公网 HTTPS 后供云端 Workers 调用。
  // 档案权限按 2026-11-10 所有者「所有免费模型可读原始档案」政策由 canTouchArchive 统一放行。
  {
    resource_key: "workbuddy_gateway",
    provider: "workbuddy",
    name: "WorkBuddy 网关（hy4flash）",
    cls: "A", official: 0, has_api: 0, needs_key: 1, free: 1, status: "available",
    quota_source: "unknown", quota_total: null, quota_unit: null, quota_period: "day",
    verified_source: "", last_verified_at: "2026-11-17",
    checkin_supported: "yes", checkin_cycle: "daily", checkin_method: "BuddySwitch 内置", auto_claim_allowed: 0,
    claim_url: "", archive_allowed: 1, kv_context_allowed: 1, privacy_risk: "high",
    source_url: "",
    notes: "本机 BuddySwitch 网关 http://127.0.0.1:57891/v1，hy4flash 每日免费额度优先档；经 Cloudflare Tunnel 供云端使用。额度与登录态由桌面客户端管理，网关无法精确读取余额。"
  },
  {
    resource_key: "qwen_work_gateway",
    provider: "qwen_gw",
    name: "千问办公网关（qwork-auto）",
    cls: "A", official: 0, has_api: 0, needs_key: 1, free: 1, status: "available",
    quota_source: "unknown", quota_total: null, quota_unit: null, quota_period: "day",
    verified_source: "", last_verified_at: "2026-11-17",
    checkin_supported: "待核实", checkin_cycle: "daily", checkin_method: "客户端会话发放", auto_claim_allowed: 0,
    claim_url: "", archive_allowed: 1, kv_context_allowed: 1, privacy_risk: "high",
    source_url: "",
    notes: "本机 Buddy2api 网关 http://127.0.0.1:8787/v1，qwork-auto 会员免费档；经 Tunnel 供云端。服务端强制思考、慢，只进手动通用链。额度随客户端登录会话发放。"
  }
];

// 资源类别的中文说明，供接口与管理入口直接展示。
export const RESOURCE_CLASS = {
  A: { label: "官方免费 API", usable: true, may_touch_archive: true },
  B: { label: "官方签到/赠送额度", usable: true, may_touch_archive: false },
  C: { label: "第三方中转", usable: false, may_touch_archive: false },
  D: { label: "社区资源情报", usable: false, may_touch_archive: false },
  P: { label: "官方付费（兜底）", usable: true, may_touch_archive: true }
};

const DAY_MS = 86400000;

function parseTs(v) { const d = Date.parse(v); return Number.isFinite(d) ? d : null; }

// 额度来源的展示标签：让"供应商实际数据 / 本地统计 / 人工录入 / 估算 / 未知"一眼可分。
export function quotaSourceLabel(src) {
  return ({
    provider_api: "供应商实际数据",
    local_usage: "LifeOS 本地统计",
    manual: "人工录入",
    estimated: "系统估算",
    unknown: "未知/待核实"
  })[src] || "未知/待核实";
}

export function quotaIsExact(src) {
  return src === "provider_api";
}

// 把本地用量套到资源上：只能代表经过 LifeOS Gateway 的调用，不代表账号总消耗。
export function withLocalUsage(resource, usage) {
  const u = usage || {};
  const calls = Number(u.calls) || 0;
  const tokens = (Number(u.prompt_tokens) || 0) + (Number(u.completion_tokens) || 0);
  return {
    local_calls: calls,
    local_tokens: tokens,
    local_cost_cny: Number(u.cost_cny) || 0,
    local_scope_note: "仅统计经过 LifeOS Gateway 的调用，不含账号在其他工具中的消耗"
  };
}

// 提醒：签到到期、额度过期、待核实、额度将尽。
export function computeReminders(rows, nowMs) {
  const now = nowMs || Date.now();
  const out = [];
  for (const r of rows || []) {
    const nextClaim = r.next_claim_at ? parseTs(r.next_claim_at) : null;
    if (r.checkin_supported === "yes" && nextClaim !== null && nextClaim <= now) {
      out.push({ key: r.resource_key, type: "checkin_due", level: "action", at: r.next_claim_at,
        text: (r.name || r.resource_key) + " 可到领取时间，需人工在官方入口领取", url: r.claim_url || "" });
    }
    if (r.expires_at) {
      const ex = parseTs(r.expires_at);
      if (ex !== null && ex - now <= 7 * DAY_MS) {
        out.push({ key: r.resource_key, type: "expiring", level: ex < now ? "urgent" : "warn", at: r.expires_at,
          text: (r.name || r.resource_key) + (ex < now ? " 已过期" : " 将在 7 天内过期") });
      }
    }
    if (r.status === "unverified") {
      out.push({ key: r.resource_key, type: "unverified", level: "info",
        text: (r.name || r.resource_key) + " 的额度或条款尚未官方核实，暂不可用于档案调用" });
    }
    if (r.quota_remaining !== null && r.quota_remaining !== undefined && r.quota_source === "provider_api"
      && r.quota_total && r.quota_remaining / r.quota_total < 0.2) {
      out.push({ key: r.resource_key, type: "quota_low", level: "warn",
        text: (r.name || r.resource_key) + " 剩余额度不足 20%（供应商实际数据）" });
    }
  }
  const order = { urgent: 0, action: 1, warn: 2, info: 3 };
  return out.sort((a, b) => (order[a.level] ?? 9) - (order[b.level] ?? 9));
}

// 归档校验：写入前把不合法组合挡掉，避免"标免费却拿到档案权限"。
export function sanitizeResource(input) {
  const r = Object.assign({}, input);
  const cls = RESOURCE_CLASS[r.cls] ? r.cls : "D";
  r.cls = cls;
  const meta = RESOURCE_CLASS[cls];
  // C/D 类强制隔离；A 类也只有白名单内才允许档案上下文。
  if (!meta.may_touch_archive) { r.archive_allowed = 0; r.kv_context_allowed = 0; }
  if (r.status === "unverified") { r.archive_allowed = 0; }
  // 没有任何一家满足自动化条件前，自动化领取一律关闭。
  r.auto_claim_allowed = 0;
  if (!["provider_api", "local_usage", "manual", "estimated", "unknown"].includes(r.quota_source)) {
    r.quota_source = "unknown";
  }
  if (r.quota_source !== "provider_api") {
    // 非供应商来源不得填 quota_remaining 冒充精确值
    r.quota_remaining = r.quota_source === "manual" ? r.quota_remaining : null;
  }
  if (!["low", "medium", "high"].includes(r.privacy_risk)) r.privacy_risk = "high";
  return r;
}

export function canTouchArchive(resource) {
  if (!resource) return false;
  // 所有者 2026-11-10 的明确授权：免费模型一律可处理原始档案；C/D 类中转/情报仍隔离。
  if (ARCHIVE_POLICY.allow_all_free && Number(resource.free) === 1 && !["C", "D"].includes(resource.cls)) return true;
  return Number(resource.archive_allowed) === 1 && resource.status !== "unverified";
}
