// LifeOS · 免费模型额度目录与排班器（纯数据 + 纯函数 + 一个只读 D1 汇总）
//
// 原则：
//   1. 额度、刷新时间、限流只在能从官方文档确认时写具体数字；读不到就写“待核实”，不编。
//   2. 所有免费模型都按 2026-11-10 所有者决定，允许直接处理原始档案，不做脱敏。
//      这是明确授权，不是默认行业规则；以后要收回，改 ARCHIVE_POLICY 即可。
//   3. 这里只读 lifeos_ai_usage 的调用元数据，不存提示词、回答原文或档案内容。

const BJ_MS = 8 * 3600 * 1000;

export const FREE_MODEL_QUOTAS = [
  {
    key: "workbuddy-flash",
    provider: "workbuddy",
    model: "hy4flash",
    display: "WorkBuddy · hy4flash",
    channel: "本机网关（免费池第一）",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "rate_only",
    roles: ["general", "code", "json", "extract", "archive_qa"],
    quality: { general: 5, code: 4, json: 4, archive: 4, classify: 4 },
    latency_ms: 2600,
    source_url: "",
    verified_at: "2026-11-17",
    confidence: "partial",
    note: "本机 WorkBuddy 网关每日免费优先档，默认 300K 上下文；额度与登录态由 BuddySwitch 管理，网关无法读取精确余额。Owner 指定为免费池第一。"
  },
  {
    key: "workbuddy-free",
    provider: "workbuddy",
    model: "hy4flash-free",
    display: "WorkBuddy · hy4flash-free",
    channel: "本机网关（日常第三）",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "rate_only",
    roles: ["general", "code", "json", "extract", "archive_qa"],
    quality: { general: 4, code: 4, json: 4, archive: 4, classify: 4 },
    latency_ms: 3900,
    source_url: "",
    verified_at: "2026-11-18",
    note: "WorkBuddy 的永久免费档（倍率 0、不扣积分），2026-11-18 实测 57891 直连 200 / 3.9s。" +
      "额度与限流由 WorkBuddy 客户端管理，读不到数字；排在 hy4flash 与 qwork-auto 之后——先吃当天会过期的会员额度，再轮到这档。"
  },
  {
    key: "qwen-gw-auto",
    provider: "qwen_gw",
    model: "qwork-auto",
    display: "千问办公 · qwork-auto",
    channel: "本机网关（免费池第二）",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "rate_only",
    roles: ["general", "code", "extract"],
    quality: { general: 4, code: 4, json: 3, archive: 3, classify: 3 },
    latency_ms: 4400,
    source_url: "",
    verified_at: "2026-11-17",
    confidence: "partial",
    note: "本机千问办公网关会员免费档；服务端强制思考、关不掉，3.3–7.4 秒。Owner 指定为免费池第二。"
  },
  {
    key: "zhipu-free",
    provider: "zhipu",
    model: "glm-4-flash-250414",
    display: "智谱 GLM-4-Flash",
    channel: "手机免费链",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "concurrency",
    roles: ["classify", "rewrite", "extract_short", "title"],
    quality: { general: 3, code: 3, json: 4, archive: 2, classify: 5 },
    latency_ms: 2000,
    source_url: "https://docs.bigmodel.cn/cn/api/rate-limit",
    verified_at: "2026-11-18",
    confidence: "official",
    note: "免费模型；官方速率限制页只讲并发（按用户权益等级 × 模型），不给公开的固定数值，" +
      "本账户实际并发要看控制台「速率限制」页。触发时报错误码 1302（账户限速）/1305（平台过载）。" +
      "本条用的是 glm-4-flash-250414；官方 2026-01-19 起用 GLM-4.7-Flash 接替 GLM-4.5-Flash，要升级得先探针验一次。"
  },
  {
    key: "siliconflow-free",
    provider: "siliconflow",
    model: "Qwen/Qwen3-8B",
    display: "硅基流动 Qwen3-8B",
    channel: "手机免费链",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "rate_only",
    roles: ["batch_summary", "translate", "low_priority"],
    quality: { general: 3, code: 3, json: 3, archive: 3, classify: 3 },
    latency_ms: 10000,
    source_url: "https://docs.siliconflow.com/en/userguide/rate-limits/rate-limit-and-upgradation",
    verified_at: "2026-11-10",
    confidence: "partial",
    note: "免费模型固定限流；官方文档正文未给具体数值，无公开日额度；实测 8.8–11.4 秒，只适合慢批处理。"
  },
  {
    key: "modelscope-free",
    provider: "modelscope",
    model: "Qwen/Qwen3.8-Flash-Next",
    display: "魔搭 Qwen3.8-Flash-Next",
    channel: "手机免费链",
    archive: true,
    quota_kind: "calls",
    // 2026-11-18 官网复核：官方"使用限制"页已不再写「每日 2000 次」。
    // 现行口径是魔粒兑换：注册并登录 200 魔粒/日 + 绑定阿里云 50 魔粒/日（均为当日有效的短期魔粒），
    // Qwen/Qwen3.8-Flash-Next 模型页标注「调用消耗 1 魔粒/次」→ 折算约 250 次/天。
    // 余额若因社区任务攒下长期魔粒（90 天）可以更多，所以下限按 250 计是保守值。
    daily_limit: 250,
    // 单位仍写"次"：额度池分组按单位归类（次 / neurons / USD 等值），魔粒是 1:1 兑换调用次数的，
    // 折算口径放在 note 里说清，不去动分组。
    daily_unit: "次",
    rpm: null,
    tpm: null,
    reset: "rolling24",
    roles: ["general", "extract", "batch_rewrite"],
    quality: { general: 4, code: 4, json: 4, archive: 3, classify: 4 },
    latency_ms: 3000,
    source_url: "https://www.modelscope.cn/docs/model-service/API-Inference/limits",
    verified_at: "2026-11-18",
    confidence: "official",
    note: "官方已改为魔粒制：每日登录发 200 魔粒，绑定阿里云再 +50，短期魔粒自发放起 24 小时有效、不结转；本模型 1 魔粒/次" +
      "（2026-11-18 实测：连发 3 次探针，官方余额精确 -3）。" +
      "官方口径里没有「签到按钮」这回事——200 是「登录」这个动作的副作用，所以不存在可自动化的签到动作，" +
      "硬要做只能重放网页登录态（那要把账号 Cookie 交出去，平台条款写明会冻结权益）。" +
      "官方 OpenAPI 64 个端点里与魔粒相关的只有 /magicubes/balance 一个 GET，没有可编程的签到入口。" +
      "2026-11-18 起这一行右侧的剩余量直接读官方余额接口（用现成的 API Token），不再靠 250 猜；" +
      "注意「今日已用」按北京 0 点切、「剩余」按官方那个发放起 24 小时滚动的池子，两个数不是一套账，别拿 250-已用 去校验剩余。" +
      "并发按平台动态调整，官方只承诺「保障单并发正常使用」，所以批量要串行、别压并发。" +
      "早期模型会陆续从 API-Inference 下架，模型名要跟着页面核对。"
  },
  {
    key: "openrouter-free",
    provider: "openrouter",
    model: "openrouter/free",
    display: "OpenRouter free",
    channel: "手机免费链",
    archive: true,
    quota_kind: "calls",
    daily_limit: 50,
    daily_unit: "次",
    rpm: 20,
    tpm: null,
    reset: "utc",
    roles: ["general", "code", "fallback"],
    quality: { general: 4, code: 4, json: 4, archive: 3, classify: 4 },
    latency_ms: 4000,
    source_url: "https://openrouter.ai/docs/api_reference/limits",
    verified_at: "2026-11-10",
    confidence: "official",
    note: "当前 0 credits：20 RPM、50 次/天；买到 10 credits 后升到 1000 次/天。每日 00:00 UTC 重置。"
  },
  {
    key: "tencent-mimo-free",
    provider: "tencent",
    model: "mimo-v2.6-flash",
    display: "腾讯 MiMo v2.6 Flash",
    channel: "手机免费链",
    archive: true,
    quota_kind: "rate_only",
    daily_limit: null,
    daily_unit: "次",
    rpm: 100,
    tpm: 10000000,
    reset: "rate_only",
    roles: ["code", "json_short"],
    quality: { general: 2, code: 4, json: 4, archive: 2, classify: 3 },
    latency_ms: 6000,
    source_url: "https://cloud.tencent.com/document/product/1823/130053",
    verified_at: "2026-11-18",
    confidence: "partial",
    note: "走腾讯 TokenHub：官方「新人免费体验包」（更新于 2026-11-16）写所有语言模型各 100 万 Tokens、" +
      "有效期 1 年、主账号维度且同账号所有模型共享、每账号每模型只领一次，本期活动截至 2026-12-31。" +
      "所以这是一次性额度，不是每天刷新——榨完就没了。MiMo 官方页另写 100 RPM / 10M TPM，" +
      "TokenHub 实际以 429 为准。闲聊会加戏，代码/JSON 还可以。"
  },
  {
    key: "radeon-deepseek",
    provider: "radeon",
    model: "DeepSeek-V4-Flash",
    display: "Radeon DeepSeek-V4-Flash",
    channel: "手机免费链末位",
    archive: true,
    quota_kind: "usage",
    daily_limit: 10,
    daily_unit: "USD 等值",
    rpm: null,
    tpm: null,
    reset: "unknown",
    shared_group: "radeon",
    points: { input: 0.14, output: 0.28, cache: 0.0028 },
    roles: ["archive_qa", "archive_synthesis"],
    quality: { general: 1, code: 1, json: 1, archive: 5, archive_qa: 5, archive_synthesis: 5, archive_summary: 2, archive_extract: 1, archive_classify: 1, classify: 1 },
    latency_ms: 3000,
    source_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    verified_at: "2026-11-10",
    confidence: "partial",
    note: "官方卡片输入 0.14 / 输出 0.28 / 缓存读 0.0028 points per 1M；每日 $10 等值、午夜重置（时区以 AMD Usage 页为准）。档案问答实测可答对，但本轮出现连续 25 秒超时，先交互后后台。"
  },
  {
    key: "radeon-qwen",
    provider: "radeon_qwen",
    model: "Qwen3.8-27B",
    display: "Radeon Qwen3.8-27B",
    channel: "手机手动选择",
    archive: true,
    quota_kind: "usage",
    daily_limit: 10,
    daily_unit: "USD 等值",
    rpm: null,
    tpm: null,
    reset: "unknown",
    shared_group: "radeon",
    points: { input: 0.14, output: 0.28, cache: 0.0028 },
    roles: ["general", "code", "json", "extract"],
    quality: { general: 5, code: 5, json: 5, archive: 2, archive_qa: 1, archive_summary: 2, archive_extract: 2, archive_classify: 2, classify: 4 },
    latency_ms: 4500,
    source_url: "https://developer.amd.com.cn/radeon/tokenfactory",
    verified_at: "2026-11-10",
    confidence: "partial",
    note: "与 DeepSeek 共用 AMD Key 与每日点数；实测通用/代码/数学正确，3.9–4.9 秒；档案问答慢，不进 auto。"
  },
  {
    key: "workersai-glm",
    provider: "workersai",
    model: "@cf/zai-org/glm-4.7-flash",
    display: "Workers AI GLM-4.7-Flash",
    channel: "助理网关",
    archive: true,
    quota_kind: "neurons",
    daily_limit: 10000,
    daily_unit: "neurons",
    rpm: null,
    tpm: null,
    reset: "utc",
    shared_group: "workersai",
    rates: { input: 5500, output: 36400 },
    roles: ["archive_reasoning"],
    quality: { general: 3, code: 3, json: 2, archive: 4, archive_reasoning: 5, archive_qa: 3, archive_summary: 3, archive_extract: 3, archive_classify: 3, classify: 3 },
    latency_ms: 6000,
    source_url: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    verified_at: "2026-11-10",
    confidence: "official",
    note: "10,000 neurons/天由全部 Workers AI 模型共享；输出常带 reasoning，结构化任务不可靠。"
  },
  {
    key: "workersai-qwen",
    provider: "workersai",
    model: "@cf/qwen/qwen3-30b-a3b-fp8",
    display: "Workers AI Qwen3-30B-A3B",
    channel: "助理网关",
    archive: true,
    quota_kind: "neurons",
    daily_limit: 10000,
    daily_unit: "neurons",
    rpm: null,
    tpm: null,
    reset: "utc",
    shared_group: "workersai",
    rates: { input: 4625, output: 30475 },
    roles: ["archive_summary", "archive_classify"],
    quality: { general: 4, code: 2, json: 2, archive: 4, archive_summary: 5, archive_classify: 4, archive_qa: 3, archive_extract: 3, classify: 4 },
    latency_ms: 2000,
    source_url: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    verified_at: "2026-11-10",
    confidence: "official",
    note: "共享 10,000 neurons/天；短摘要快，长 JSON 容易截断。"
  },
  {
    key: "workersai-llama",
    provider: "workersai",
    model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    // 换过模型名：2026-11-18 起打 -fast 变体。两个名字同属这一个通道、同一个共享池，
    // 用 model_prefix 认领历史行，费率按 rate_variants 逐行取（见 rateFor）。
    model_prefix: "@cf/meta/llama-3.1-8b-instruct-fp8",
    display: "Workers AI Llama-3.1-8B-fast",
    channel: "助理网关",
    archive: true,
    quota_kind: "neurons",
    daily_limit: 10000,
    daily_unit: "neurons",
    rpm: null,
    tpm: null,
    reset: "utc",
    shared_group: "workersai",
    rates: { input: 4119, output: 34868 },
    rate_variants: {
      "@cf/meta/llama-3.1-8b-instruct-fp8-fast": { input: 4119, output: 34868 },
      "@cf/meta/llama-3.1-8b-instruct-fp8": { input: 13778, output: 26128 }
    },
    roles: ["archive_extract", "archive_classify", "title", "json"],
    quality: { general: 3, code: 3, json: 5, archive: 4, archive_extract: 5, archive_classify: 5, archive_summary: 3, archive_qa: 2, classify: 4 },
    latency_ms: 1500,
    source_url: "https://developers.cloudflare.com/workers-ai/platform/pricing/",
    verified_at: "2026-11-18",
    confidence: "official",
    note: "共享 10,000 neurons/天；实测 1.3–2.0 秒，JSON 最干净，适合高频抽取/分类。" +
      "2026-11-18 换 -fast 变体：输入 4,119（原 13,778）、输出 34,868（原 26,128）neurons/1M，" +
      "按我们的批量 token 结构（输出只占输入约 7%）每次省约 58%，同样额度能多跑约 2.4 倍。"
  }
];

const ROLE_LABELS = {
  classify: "分类/意图", rewrite: "查询改写", extract_short: "短抽取", title: "标题",
  batch_summary: "批量摘要", translate: "翻译", low_priority: "低优先级批处理",
  general: "通用问答", extract: "结构化抽取", batch_rewrite: "批量改写",
  code: "代码", json_short: "短 JSON", fallback: "兜底",
  archive_qa: "档案问答", archive_synthesis: "档案综合",
  archive_reasoning: "档案难题推理", archive_summary: "档案摘要",
  archive_classify: "档案分类", archive_extract: "档案抽取", json: "JSON"
};

function bjParts(ms) {
  const d = new Date(ms + BJ_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
}
function pad(n) { return (n < 10 ? "0" : "") + n; }
function fmtBj(ms) {
  if (!Number.isFinite(ms)) return null;
  const p = bjParts(ms);
  return p.y + "-" + pad(p.m + 1) + "-" + pad(p.d) + " " + pad(p.h) + ":" + pad(p.min);
}
function startOfBeijingDay(ms) {
  const p = bjParts(ms);
  return Date.UTC(p.y, p.m, p.d) - BJ_MS;
}
function startOfUtcDay(ms) {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function periodStart(now, quota) {
  if (quota.reset === "beijing") return startOfBeijingDay(now);
  if (quota.reset === "utc") return startOfUtcDay(now);
  return startOfBeijingDay(now);   // rate_only / unknown：按北京自然日展示
}

export function nextResetAt(now, quota) {
  if (quota.reset === "beijing") return startOfBeijingDay(now) + 24 * 3600 * 1000;
  if (quota.reset === "utc") return startOfUtcDay(now) + 24 * 3600 * 1000;
  return null;
}

export function resetText(quota) {
  if (quota.reset === "beijing") return "每日 00:00 北京";
  if (quota.reset === "utc") return "每日 00:00 UTC（北京 08:00）";
  if (quota.reset === "unknown") return "每日午夜（时区以 AMD 账户为准）";
  if (quota.reset === "concurrency") return "无日额度，上限看账户「速率限制」页";
  if (quota.reset === "rolling24") return "每日登录发放，当日有效（发放起 24 小时）";
  if (isLocalGateway(quota)) return "不按天计，额度看客户端";
  return "无日额度，按分钟限流";
}

function matchRows(quota, rows) {
  // 同一通道换过模型名（如 Workers AI 从 -fp8 换到 -fp8-fast）：历史行仍属同一个共享池，
  // 不能因为改名就让"今日已用"归零。按 model_prefix 一次认领新旧两种名字，
  // 费率另按 rate_variants 逐行取（见 rateFor）——注意必须先于 exact 判断，
  // 否则只要新名字有行，老名字的历史就会被漏掉。
  if (quota.model_prefix) {
    const pref = rows.filter((r) => r.provider === quota.provider && String(r.model || "").startsWith(quota.model_prefix));
    if (pref.length) return pref;
  }
  const exact = rows.filter((r) => r.provider === quota.provider && r.model === quota.model);
  if (exact.length) return exact;
  // 模型 id 可能被 Secret 覆盖；Radeon 两家各自只有一个免费模型，按 provider 汇总不会混入付费模型。
  if (quota.provider === "radeon" || quota.provider === "radeon_qwen") {
    return rows.filter((r) => r.provider === quota.provider);
  }
  return [];
}

// 台账行 → 池子用量。两条口径（2026-11-17 P0 一起定下）：
//   · 只有成功行才算"消耗了一次额度"。失败/被跳过的请求上游没干活，把 429、timeout 也计进
//     「魔搭 2000 次/天」会让进度条虚高，看起来像额度被吃光，其实一次都没成。
//     老数据没有 ok 列值（undefined）时按成功处理，别把历史用量抹成 0。
//   · token 有两个来源：供应商回的 usage（token_source='api'）和系统按字符估的（'estimated'）。
//     估算照旧计入 neurons/points（不然那两个池子永远显示 0），但必须留个计数，
//     面板要能写出"这个数里含 N 次估算"。
// 同一通道换过模型名之后，新旧两种模型名各自有费率（Workers AI 的 -fp8 与 -fp8-fast 单价不同），
// 所以 neuron 用量必须逐行按"这行当时的模型"取费率，不能拿一个聚合后的 token 总数套新费率——
// 那会把换模型之前的历史用量按新单价重算，数字看着合理、其实是假的。
function rateFor(quota, model) {
  const variants = quota.rate_variants || {};
  const hit = variants[model];
  if (hit) return hit;
  const pref = quota.model_prefix && String(model || "").startsWith(quota.model_prefix);
  if (pref && quota.rates) return quota.rates;   // 前缀命中但没有专属费率的，按当前费率算
  return quota.rates || { input: 0, output: 0 };
}

function sumRows(rows, quota) {
  let calls = 0, pin = 0, pout = 0, est = 0, failed = 0, neurons = 0, points = 0;
  const q = quota || {};
  const isNeurons = q.quota_kind === "neurons";
  const isUsage = q.quota_kind === "usage";
  for (const r of rows) {
    if (r.ok === 0 || r.ok === false) { failed++; continue; }
    calls += 1;
    const i = Number(r.prompt_tokens) || 0;
    const o = Number(r.completion_tokens) || 0;
    pin += i;
    pout += o;
    if (isNeurons) {
      const rt = rateFor(q, r.model);
      neurons += (i * (rt.input || 0) + o * (rt.output || 0)) / 1e6;
    }
    if (isUsage) {
      const pt = q.points || { input: 0, output: 0 };
      points += (i * (pt.input || 0) + o * (pt.output || 0)) / 1e6;
    }
    if (String(r.token_source || "") === "estimated") est += 1;
  }
  return { calls, pin, pout, est, failed, neurons: Math.round(neurons), points: Math.round(points * 1000) / 1000 };
}

function usedValue(quota, sums) {
  if (quota.quota_kind === "calls") return sums.calls;
  if (quota.quota_kind === "neurons") return sums.neurons;
  if (quota.quota_kind === "usage") return sums.points;
  return sums.calls;
}

// 额度口径统一：进度条只能按「同一种单位 + 同一个池子」加总。
// Workers AI 三个模型共享 10000 neurons、Radeon 两个模型共享 10 USD 等值——
// 上限只算一次，用量取成员之和；「次」「neurons」「USD 等值」绝不互相混加。
export function groupQuotaPools(models) {
  const rows = (models || []).filter((m) => m && m.limit);
  const map = new Map();
  for (const m of rows) {
    const unit = m.limit_unit || m.used_unit || "次";
    const gid = m.shared_group ? (unit + "#" + m.shared_group) : (unit + "#" + m.key);
    const b = map.get(gid) || { group_id: gid, unit, shared: !!m.shared_group, used: 0, limit: 0, calls: 0, pools: [] };
    b.limit = Math.max(b.limit, Number(m.limit) || 0);
    b.used += Number(m.used) || 0;
    // U-058：池子窗口内的调用次数。前端用它算「平均每次烧多少 neurons」，
    // 把剩余从 neurons 换算成用户看得懂的「约 N 次」。
    b.calls += Number(m.window_calls) || 0;
    b.pools.push({
      key: m.key,
      display: m.display,
      used: m.used,
      limit: m.limit,
      // 剩余：通道自己给了权威数（OpenRouter 官方用量、魔搭官方魔粒余额）就用它，
      // 否则才按 limit - used 推算——推算值在"上限本身是估的"池子里会误导。
      remaining: Number.isFinite(Number(m.remaining))
        ? Number(m.remaining)
        : Math.max(0, (Number(m.limit) || 0) - (Number(m.used) || 0)),
      used_source: m.used_source || "ledger",
      reset: m.reset_text || ""
    });
    map.set(gid, b);
  }
  const out = Array.from(map.values()).map((b) => {
    const used = Math.round(b.used * 100) / 100;
    return {
      ...b,
      used,
      remaining: Math.max(0, b.limit - used),
      pct: b.limit > 0 ? Math.min(100, Math.round((used / b.limit) * 100)) : 0
    };
  });
  out.sort((a, x) => x.pct - a.pct);
  return out;
}

// 本机网关（WorkBuddy / 千问办公）的额度在桌面客户端里，网关读不到精确数字，
// 也不按分钟限流。这两个通道在设置页与看板共用同一句口径，别再写成"按分钟限流"。
function isLocalGateway(quota) {
  return quota && (quota.provider === "workbuddy" || quota.provider === "qwen_gw");
}

function stateOf(quota, used, limit) {
  if (isLocalGateway(quota)) return "client_managed";
  // 智谱这类不给 RPM、只给并发的：写"按分钟限流"就是不诚实。
  if (quota.reset === "concurrency") return "concurrency";
  if (quota.quota_kind === "rate_only") return "rate_ok";
  if (quota.quota_kind === "usage") return "unknown";
  if (!limit) return "unknown";
  const ratio = used / limit;
  if (ratio >= 1) return "exhausted";
  if (ratio >= 0.8) return "low";
  return "ok";
}

function stateText(state) {
  return ({ ok: "可用", low: "余量低", exhausted: "今日用完", rate_ok: "按分钟限流", concurrency: "按并发限流", client_managed: "额度由电脑客户端管理", unknown: "以账户页为准" })[state] || "未知";
}

function roleLabel(r) { return ROLE_LABELS[r] || r; }

function qualityFor(item, role) {
  const q = item.quality || {};
  if (q[role] !== undefined) return q[role];
  if (String(role).indexOf("archive_") === 0) return q.archive || 0;
  return 0;
}

function scoreFor(quota, role, usedRatio) {
  const q = qualityFor(quota, role);
  const latency = quota.latency_ms || 8000;
  return q * 100 - latency / 100 - Math.min(1, usedRatio || 0) * 50;
}

function pick(models, role, filter) {
  const list = models
    .filter((m) => m.state !== "exhausted")
    .filter((m) => (filter ? filter(m) : true))
    .filter((m) => qualityFor(m, role) >= 2)
    .sort((a, b) => scoreFor(b, role, b.used_ratio) - scoreFor(a, role, a.used_ratio));
  return list[0] || null;
}

export function computeQuotaPlan(nowMs, usageRows) {
  const now = Number(nowMs) || Date.now();
  const rows = Array.isArray(usageRows) ? usageRows : [];
  const groupTotals = {};
  const groupEstTotals = {};
  const usageCache = new Map();

  function usageFor(q) {
    if (usageCache.has(q.key)) return usageCache.get(q.key);
    const start = periodStart(now, q);
    const selected = matchRows(q, rows).filter((r) => {
      const ts = Date.parse(r.ts);
      return !Number.isFinite(ts) || ts >= start;
    });
    const sums = sumRows(selected, q);
    const used = usedValue(q, sums);
    const out = { used, sums };
    usageCache.set(q.key, out);
    if (q.shared_group) {
      groupTotals[q.shared_group] = (groupTotals[q.shared_group] || 0) + used;
      groupEstTotals[q.shared_group] = (groupEstTotals[q.shared_group] || 0) + (sums.est || 0);
    }
    return out;
  }
  // 先算共享池总量，避免第一、第二个 Workers AI 模型只看到部分用量。
  for (const q of FREE_MODEL_QUOTAS) usageFor(q);

  const models = [];
  for (const q of FREE_MODEL_QUOTAS) {
    const { used, sums } = usageFor(q);
    let limit = q.daily_limit;
    let usedForState = used;
    if (q.shared_group) {
      limit = q.shared_group === "workersai" ? 10000 : q.daily_limit;
      usedForState = groupTotals[q.shared_group] || used;
    }
    const ratio = (q.quota_kind === "usage" || q.quota_kind === "rate_only" || !limit)
      ? 0
      : Math.min(2, usedForState / limit);
    const state = stateOf(q, usedForState, limit);
    const next = nextResetAt(now, q);
    models.push({
      key: q.key,
      display: q.display,
      provider: q.provider,
      model: q.model,
      // U-056：历史台账里 Llama 用的是长模型名，逐模型「已调用」要靠前缀认领，
      // 这个字段以前只在目录里、没带进 plan.models，前端永远匹配不到。
      model_prefix: q.model_prefix || null,
      channel: q.channel,
      archive: q.archive,
      roles: q.roles.map(roleLabel),
      quota_kind: q.quota_kind,
      shared_group: q.shared_group || null,
      used: Math.round(used * 100) / 100,
      // U-058：本通道在「池子重置窗口」内的成功调用次数（不是北京日口径）。
      // neurons / points 池的剩余要换算成「约 N 次」时用它做分母。
      window_calls: sums.calls,
      used_unit: q.quota_kind === "calls" ? "次" : (q.quota_kind === "neurons" ? "neurons" : (q.quota_kind === "usage" ? "points" : "次")),
      // 「这个已用数里有多少是估的」：按 token 计的池子（neurons / points）必须能说清这一点。
      // 失败行不算消耗，单独给个数，面板上"没用几次却红了"就能一眼看出是失败撑起来的。
      used_estimated_calls: q.shared_group ? (groupEstTotals[q.shared_group] || 0) : (sums.est || 0),
      failed_calls_not_counted: sums.failed || 0,
      limit: limit,
      limit_unit: q.daily_unit,
      used_ratio: Math.round(ratio * 1000) / 1000,
      state,
      state_text: stateText(state),
      reset_text: resetText(q),
      next_reset_at: next,
      next_reset_text: next ? fmtBj(next) : null,
      rpm: q.rpm,
      tpm: q.tpm,
      source_url: q.source_url,
      verified_at: q.verified_at,
      confidence: q.confidence,
      note: q.note
    });
  }

  const byKey = {};
  models.forEach((m) => { byKey[m.key] = m; });
  const qualityByKey = {};
  FREE_MODEL_QUOTAS.forEach((q) => { qualityByKey[q.key] = q.quality || {}; });
  models.forEach((m) => { m.quality = qualityByKey[m.key] || {}; });

  const recs = [];
  const archiveExtract = pick(models, "archive_extract", (m) => m.archive);
  const archiveSummary = pick(models, "archive_summary", (m) => m.archive);
  const archiveQa = pick(models, "archive_qa", (m) => m.archive);
  const general = pick(models, "general");
  const code = pick(models, "code");
  const json = pick(models, "json");
  const classify = pick(models, "classify");
  const batch = pick(models, "batch_rewrite");

  if (archiveExtract) recs.push({ task: "档案抽取/分类", model: archiveExtract.display, reason: "档案允许 + 高频低难度，优先用它消耗免费额度" });
  if (archiveSummary) recs.push({ task: "档案短摘要", model: archiveSummary.display, reason: "短输出稳；长 JSON 不要交给它" });
  if (archiveQa) recs.push({ task: "档案问答", model: archiveQa.display, reason: "实测能答对；注意超时，先交互后后台" });
  if (general) recs.push({ task: "通用问答", model: general.display, reason: "质量/速度综合最好的免费通用通道" });
  if (code) recs.push({ task: "代码/测试", model: code.display, reason: "代码题实测正确，适合非档案后台任务" });
  if (json) recs.push({ task: "结构化 JSON", model: json.display, reason: "JSON 输出干净，适合抽取和标签" });
  if (classify) recs.push({ task: "意图分类/查询改写", model: classify.display, reason: "高频小任务，延迟最低" });
  if (batch) recs.push({ task: "非档案批量改写", model: batch.display, reason: "魔粒当天不用就作废，先用掉，不要留到重置" });

  const ms = byKey["modelscope-free"];
  const summary = "档案优先 Workers AI（共享 10k neurons）；通用/代码优先 Radeon Qwen；魔搭约 250 魔粒/天（1 魔粒≈1 次）" +
    (ms ? "，今天已用 " + ms.used + " 次" : "") + "。";

  return {
    generated_at: new Date(now).toISOString(),
    beijing_time: fmtBj(now),
    utc_time: new Date(now).toISOString(),
    archive_policy: "2026-11-10 所有者决定：所有免费模型可直接处理原始档案，不做脱敏；付费通道仍按原规则。",
    summary,
    models,
    recommendations: recs,
    time_slots: [
      { time: "每日首次登录后", action: "魔搭发当日魔粒（约 250 次）：跑非档案批量、结构化抽取；当日有效，别留到次日" },
      { time: "08:00 北京", action: "Workers AI 10k neurons 与 OpenRouter 50 次刷新：跑档案抽取/分类，OpenRouter 兜底" },
      { time: "每日午夜（AMD）", action: "AMD 点数刷新：跑档案问答与通用代码；时区以 AMD Usage 页为准" },
      { time: "其余时段", action: "智谱/硅基/腾讯按分钟限流，随时跑小任务；给交互问答留 20–30% 余量" }
    ],
    role_labels: ROLE_LABELS
  };
}

export async function buildFreeQuotaPlan(env, nowMs) {
  const now = Number(nowMs) || Date.now();
  let rows = [];
  if (env && env.DB) {
    try {
      const since = new Date(now - 48 * 3600 * 1000).toISOString();
      const r = await env.DB.prepare(
        "SELECT provider, model, ts, ok, token_source, COALESCE(prompt_tokens,0) AS prompt_tokens, " +
        "COALESCE(completion_tokens,0) AS completion_tokens " +
        "FROM lifeos_ai_usage WHERE ts >= ?1 ORDER BY ts DESC LIMIT 5000"
      ).bind(since).all();
      rows = (r && r.results) || [];
    } catch { rows = []; }
  }
  const plan = computeQuotaPlan(now, rows);
  // OpenRouter 的"今日已用"改读官方接口（Owner 2026-11-18 决定）：官方按"发出过多少次免费请求"计数，
  // 而我们台账只记成功的调用——两边口径本来就不同，官方那个才是限流的真实依据。
  // 读不到（没配 Key / 网络失败 / 字段缺失）就保留台账口径，并把来源如实标出来，绝不假装是官方的。
  const or = plan.models.find((m) => m.key === "openrouter-free");
  if (or && env) {
    try {
      const live = await fetchOpenRouterDaily(env);
      if (live) {
        or.used = live.used;
        if (Number.isFinite(live.limit) && live.limit > 0) or.limit = live.limit;
        or.remaining = Math.max(0, (Number(or.limit) || 0) - live.used);
        or.used_ratio = or.limit ? Math.round(Math.min(2, live.used / or.limit) * 1000) / 1000 : 0;
        or.state = stateOf({ quota_kind: "calls" }, live.used, or.limit);
        or.state_text = stateText(or.state);
        or.used_source = "official";
        or.used_source_text = "官方 /api/v1/key 实时";
      } else {
        or.used_source = "ledger";
        or.used_source_text = "本地台账（官方接口没读到）";
      }
    } catch {
      or.used_source = "ledger";
      or.used_source_text = "本地台账（官方接口没读到）";
    }
  }
  // 魔搭：官方 OpenAPI 的魔粒余额端点用的就是这把 API Token，能读到真数就不必按"250/天"猜。
  // 注意口径：余额是"当前还能兑换多少次"，里面可能含 90 天有效的长期魔粒，
  // 所以只拿来覆盖「剩余」，「已用」仍按我们的成功台账算——两个数各说各的事，不混。
  const msq = plan.models.find((m) => m.key === "modelscope-free");
  if (msq && env) {
    try {
      const bal = await fetchMagicubeBalance(env);
      if (bal && Number.isFinite(Number(bal.available))) {
        const avail = Number(bal.available);
        msq.official_remaining = avail;
        msq.remaining = avail;
        msq.used_source = "official_remaining";
        msq.used_source_text = "剩余读官方魔粒余额，已用按本地台账";
        msq.state = avail <= 0 ? "exhausted" : (Number(msq.limit) > 0 && avail <= Number(msq.limit) * 0.2 ? "low" : msq.state);
        msq.state_text = stateText(msq.state);
        // 官方余额里可能混着 90 天有效的长期魔粒（信息完善、邀请、影响力奖励），
        // 所以「余额 > 今日该发的 250」不代表当天没发放。把三个数都带出去，
        // 让人能自己把账算平，而不是靠猜。
        if (Number.isFinite(Number(bal.total))) msq.official_total = Number(bal.total);
        if (Number.isFinite(Number(bal.frozen))) msq.official_frozen = Number(bal.frozen);
        const trend = balanceTrend(bal.history, msq.limit);
        if (trend) {
          msq.balance_history = trend.points;
          msq.balance_trend_text = trend.text;
        }
      }
    } catch {}
  }
  return plan;
}

// 每日「高水位」序列：官方写的是"每日登录即可领取 200（绑定阿里云 +50）"，
// 而 LifeOS 只带 API Token 发请求、从来不走网页登录——所以到底有没有每天补进 250，
// 光看公告说不准，得看数据。留这条序列后，两三天就能用事实回答"要不要做签到"：
// 高水位天天往上抬 = 发放照旧到账，签到工具没价值；连续几天只降不升 = 发放确实没触发，
// 那时再讨论补登录也不迟。写在这里是因为批量 cron 每轮都会算一次额度计划，等于白捡一个每日采样点。
const MS_HIST_KEY = "dq:ms:balhist";

function beijingDayOf(ms) {
  return new Date(Number(ms) + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// 返回合并后的序列（最多留 7 天）。peak 取当天见过的最大值：
// 一天里余额只会因调用而下降，抬高只可能是新发放。
export async function recordBalancePeak(env, avail, nowMs = Date.now()) {
  const value = Number(avail);
  if (!env || !env.KV || !Number.isFinite(value)) return null;
  let hist = null;
  try { hist = await env.KV.get(MS_HIST_KEY, "json"); } catch {}
  if (!hist || typeof hist !== "object") hist = {};
  const day = beijingDayOf(nowMs);
  const prev = Number(hist[day] && hist[day].peak);
  if (Number.isFinite(prev) && prev >= value) return hist;   // 没新高水位就不写，省一次子请求
  hist[day] = { peak: value };
  const slim = {};
  Object.keys(hist).sort().slice(-7).forEach((d) => { slim[d] = { peak: Number(hist[d].peak) }; });
  try {
    await env.KV.put(MS_HIST_KEY, JSON.stringify(slim), { expirationTtl: 60 * 60 * 24 * 30 });
  } catch {}
  return slim;
}

// 把序列翻成一句人话。少于两天不给结论，别拿一个点编故事。
// 判据用"当天最高余额有没有回到满额线"，不是"有没有涨"：
// 涨可能只是混进来的长期魔粒，只有回到 250 才证明每日发放真的到账了。
export function balanceTrend(history, dailyLimit) {
  if (!history || typeof history !== "object") return null;
  const days = Object.keys(history).filter((d) => Number.isFinite(Number(history[d] && history[d].peak))).sort();
  if (days.length < 2) return null;
  const points = days.slice(-4).map((d) => ({ day: d, peak: Number(history[d].peak) }));
  const limit = Number(dailyLimit);
  const line = Number.isFinite(limit) && limit > 0 ? limit : 250;
  const refilled = points.filter((p) => p.peak >= line * 0.9);
  const rose = refilled.length >= 2;
  const series = points.map((p) => p.day.slice(5) + " " + p.peak).join(" → ");
  const text = rose
    ? "近 " + points.length + " 天魔粒高水位（" + series + "）有 " + refilled.length + " 天回到过 " + line + " 附近：" +
      "只带 API Token、不打开网页，每日发放也照样到账，所以「签到」没有可做的动作——1 魔粒/次已实测，用多少扣多少。"
    : "近 " + points.length + " 天魔粒高水位（" + series + "）没有回到过 " + line + "：每日发放可能真要靠网页登录才触发。" +
      "先手动打开一次 modelscope.cn 看余额有没有跳回 " + line + "，再决定要不要为它做点什么。";
  return { points, text, rose, line, refilled_days: refilled.length };
}

// GET https://modelscope.cn/openapi/v1/magicubes/balance → data.available_balance
// 官方 OpenAPI 规范（modelscope.cn/.well-known/openapi.json）里 Magicube 下唯一的端点，
// 鉴权就是 ModelScope API Token。同样缓存 2 分钟，别为了看数字把接口打爆。
const MS_CACHE_KEY = "dq:ms:balance";
const MS_CACHE_TTL_S = 120;

// 返回 { available, history } 或 null。history 直接塞进 2 分钟缓存里带出来，
// 免得为了看趋势每轮多打一次 KV。
async function fetchMagicubeBalance(env) {
  const key = env && env.MODELSCOPE_API_KEY ? String(env.MODELSCOPE_API_KEY).trim() : "";
  if (!key) return null;
  try {
    if (env.KV) {
      const hit = await env.KV.get(MS_CACHE_KEY, "json");
      if (hit && Number.isFinite(Number(hit.available))) {
        return { available: Number(hit.available), history: hit.history || null };
      }
    }
  } catch {}
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch("https://modelscope.cn/openapi/v1/magicubes/balance", {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    const j = await res.json().catch(() => null);
    const d = (j && j.data) || {};
    const avail = Number(d.available_balance);
    if (!Number.isFinite(avail)) return null;
    const out = { available: avail, total: Number(d.total_balance), frozen: Number(d.frozen_amount) };
    let history = null;
    try { history = await recordBalancePeak(env, avail); } catch {}
    try {
      if (env.KV) {
        await env.KV.put(MS_CACHE_KEY, JSON.stringify({ ...out, history }), { expirationTtl: MS_CACHE_TTL_S });
      }
    } catch {}
    return { ...out, history };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// GET /api/v1/key → data.free_model_daily_requests.{used,limit,remaining}
// 只读一个数字，不写库、不进台账（否则会把"查询额度"本身记成一次调用）。
//
// 为什么要 KV 缓存 2 分钟：官方文档把 `GET /api/v1/key` 列在"按 IP 的突发限流"端点里，
// 而「每日额度」面板是会被反复刷的——不缓存的话，多刷几次面板就会把这把 Key 打到 429，
// 为了看一个数字把通道打死，得不偿失。缓存过期后下一次读顺带刷新。
const OR_CACHE_KEY = "dq:or:usage";
const OR_CACHE_TTL_S = 120;

async function fetchOpenRouterDaily(env) {
  const key = env && env.OPENROUTER_API_KEY ? String(env.OPENROUTER_API_KEY).trim() : "";
  if (!key) return null;
  try {
    if (env.KV) {
      const hit = await env.KV.get(OR_CACHE_KEY, "json");
      if (hit && Number.isFinite(Number(hit.used))) return hit;
    }
  } catch {}
  const base = String(env.OPENROUTER_API_BASE || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(base + "/key", {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      signal: ctrl.signal
    });
    if (!res.ok) return null;
    const j = await res.json().catch(() => null);
    const f = j && j.data && j.data.free_model_daily_requests;
    if (!f || !Number.isFinite(Number(f.used))) return null;
    const out = { used: Number(f.used), limit: Number(f.limit), remaining: Number(f.remaining) };
    try { if (env.KV) await env.KV.put(OR_CACHE_KEY, JSON.stringify(out), { expirationTtl: OR_CACHE_TTL_S }); } catch {}
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
