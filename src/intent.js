// ============================================================
// LifeOS v3 · 理解层（intent）
//
// 一句话进来，先弄清「他到底要我干什么」，再决定走哪条链路。
// 四类：
//   query  —— 查我自己的档案（要检索、要有出处）
//   record —— 记一笔（原话落库，不打断、不追问）
//   ask    —— 要观点/陪伴/建议（不检索档案，直接对话）
//   task   —— 要电脑干的活儿（生成方案 → 进悬赏池，不在手机里硬答）
//
// 成熟方案对照（2026-11-05 查证）：
//   · RouteLLM / FrugalGPT：先便宜后贵，本层用「规则优先、免费模型兜底」实现同一目标。
//   · Semantic Router：能用确定性判据解决的，不要花钱问模型。
//   · LlamaIndex / LangChain 的 router 节点：分类与检索词扩写合并成一次调用，
//     省一次往返（这里也合并：一次调用同时返回 intent + keywords + rewritten）。
//   · 自建 KV 结果缓存：同一句话短期内重复问不重复计费。
// 不采用：向量路由（要嵌入模型 + 训练集，当前样本量不足以调阈值）。
// ============================================================

import { maskForRouter } from "./redact.js";
import { parseReminder } from "./reminders.js";
import { beijingDate } from "./health.js";

export const INTENTS = ["query", "record", "ask", "task", "remind"];

export const INTENT_LABELS = {
  query: "查询",
  record: "记录",
  ask: "问答",
  task: "问答 · 执行",
  remind: "记录 · 待办"
};

const IDEA_RE = /(我突然想到|我想到|想到|我觉得|我认为|我感觉|我意识到|我发现|原来|也许|或许|如果|是不是|应该|可能|我有个想法|一个想法|点子|复盘|反思)/;
const PAST_RE = /(昨天|前天|上周|上个月|去年|前年|大学时|小时候|当时|后来|那年|20\d{2}年|20\d{2}[-/])/;
const STATE_RE = /(很累|累|困|疲惫|没劲|烦|焦虑|难受|心情|状态|压力|失眠|睡不好|身体不舒服|不舒服)/;
const RECORD_LABELS = { past: "往事", now: "当下", idea: "妙想", todo: "待办" };

export function detectRecordKind(text, nowMs = Date.now()) {
  const s = String(text || "");
  const today = beijingDate(nowMs);
  const state = STATE_RE.test(s);
  if (IDEA_RE.test(s)) return { kind: "idea", date: today, state };
  if (PAST_RE.test(s)) return { kind: "past", date: today, state };
  return { kind: "now", date: today, state };
}

// ---------------- 规范化 ----------------
// 去掉首尾空白、全角空格、连续空行、中文引号外壳。
// 幂等键必须建立在规范化后的文本上，否则「多打一个空格」就会存成两条。
export function normalizeUtterance(text) {
  let s = String(text == null ? "" : text);
  s = s.replace(/\r\n?/g, "\n");
  s = s.replace(/[\u00a0\u3000\u200b]/g, " ");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n").trim();
  // 整条被引号包住时剥掉外壳
  const q = s.match(/^[「“"'](.*)[」”"']$/s);
  if (q && q[1].trim()) s = q[1].trim();
  return s;
}

// ---------------- 确定性判据 ----------------
const TASK_RE = [
  /帮我?(整理|汇总|统计|归纳|导出|生成|做成|制作|列(一)?(份|张)?|建)/,
  /把.{0,24}(表|报告|清单|汇总|csv|xlsx|excel|pdf|md|markdown)/i,
  /(导出|下载|打包|压缩|转成|转换).{0,10}(文件|表|格式|excel|csv|pdf)/i,
  /任务/,
  /(每周|每天|每月).{0,6}(自动|提醒|跑)/,
  /写(一)?(个|份|篇).{0,8}(程序|脚本|工具|页面|app)/i,
  /写(一)?(份|篇).{0,8}(报告|方案|总结|文档|材料|清单)/i
];
// 短写作/翻译/润色是聊天能力，不是交给电脑的交付物。
const WRITE_RE = /(写|改|润色|翻译|总结|续写|起个|想个).{0,16}(文案|句子|一段|短文|标题|祝福|邮件|话术|名字|开头|结尾|朋友圈|这段话|这段|这句|这段文字|这段内容|以下|下面)/;

const QUERY_RE = [
  /(什么|啥|哪|多少|多大|多高|几岁|几个|几位|多久|多钱|几|谁|是否|有没有|是不是|怎么|为什么|咋)/,
  /(叫(什么)?名?|名字|姓名|多少钱|哪年|哪一天|什么时候|几点)/,
  /(查(一下|查)?|找(一下|找)?|看看|翻一下|搜|检索|回忆一下|想起来|记不记得)/,
  /(档案|小抄|记录|流水|账单|便签|足迹)(里|中|上)/
];

const ASK_RE = [
  /(怎么办|该不该|要不要|值不值|你觉得|你认为|给(我)?(点|些)?建议|帮(我)?分析|怎么破|如何)/,
  /(好累|烦|难受|焦虑|开心|爽|无聊|压力|失眠| emo|郁闷|委屈|生气|上火)/,
  /(谢谢|晚安|早安|在吗|陪我|聊聊|吐槽)/
];

// 「档案里的既有事实」特征：所有格 + 具体客体
const POSSESSIVE_RE = /(我|俺|咱)(的|老婆|媳妇|妻子|爸|妈|父亲|母亲|哥|姐|弟|妹|儿子|女儿)/;
// 带“我”的个人指向：用于把普通知识问题留在聊天，不误判成查档案。
const PERSONAL_REF = /(我的|我今年|我去|我过去|我曾经|我这|我这段|我家|我在|我那次|我和|我跟|我同|我妈|我爸|我老婆|我媳妇|我母亲|我父亲|我姐|我妹|我哥|我弟|我儿子|我女儿)/;

// 陈述句里的事件标记（记一笔的强信号）
const RECORD_MARK_RE = [
  /^(今天|昨天|前天|刚才|刚刚|上周|这周|本周|上个月|最近|今晚|早上|中午|下午|晚上|周末)/,
  /(了|过|完)(。|！|$)/,
  /^(我|俺|咱)/,
  /(打算|准备|计划|决定|以后|下次)/
];

export function ruleClassify(text) {
  const rawText = String(text || "");
  const rk = detectRecordKind(rawText);
  // 明确说“提醒我/别忘了/记得要”的，先走待办；不要让“的事/那段”把它抢成查询。
  const rem = parseReminder(rawText);
  if (rem.matched) {
    return { intent: "remind", confidence: 0.92, reminder: rem, record_kind: "todo", record_date: rem.today, is_state: false, why: { remind: true } };
  }
  // 纯应答/笑声：不该落库、也不该叫模型（实测「哈哈哈」曾花 8 秒还存了一条）
  const noise = /^[\s，。！？、~～]*(哈+|嗯+|哦+|噢+|啊+|好的?|行|可以|收到|知道了|在吗|在干嘛|晚安|早安|早|辛苦了?|OK|ok)[\s！!。~～，、]*$/.test(rawText.trim());
  // 信息披露请求：不是"记一笔"，而是"要不要把某人的信息交出去"，要先确认
  // 「…的事 / …的经历 / 那段」是名词化的问句：他是在要我讲这段，不是要记一笔。
  const nounQuery = /(的事|的经历|的故事|的情况|的过程|的时候|那段|那次|那次经历)/.test(String(text||"")) && String(text||"").length >= 6;

  const disclose = /(发给|转给|告诉|导出|截图|打印)/.test(String(text||"")) && /(电话|号码|身份证|银行卡|地址|住址|照片|聊天记录|体检报告|病历)/.test(String(text||""));
  if (noise) return { intent: "record", confidence: 0.99, noise: true, record_kind: rk.kind, record_date: rk.date, is_state: rk.state, why: { noise: true } };
  if (nounQuery) return { intent: "query", confidence: 0.86, why: { nounQuery: true } };
  if (disclose) return { intent: "query", confidence: 0.9, needs_confirm: true, why: { disclose: true } };
  const s = String(text || "");
  // 「我想知道 / 想了解 / 帮我看看」是祈使式查询，不是日记。但它必须带个人指向，
  // 否则「我想知道怎么做饭」会被误判成查档案（那是 ask，不是 query）。
  // 2026-11-09 实测：「我想知道我今年的运势」旧规则给 0.85 直接判 record，
  // 连小模型都不问，问题被当成日记存进起居注，用户什么答案也没拿到。
  const personalQuery = /(我想知道|想了解|帮我看看|帮我查|查查我的|看一下我的|看看我的)/.test(s) &&
    /(我的|我今年|我去|我过去|我那次|我曾经|我这|我这些年|我这段|我家|我在)/.test(s);
  // 通用知识类「怎么做饭 / 如何做表格」不是查档案。只有带个人指向时才可能是查询。
  const howTo = /(怎么做|如何做|怎么才能|怎样才|怎么弄)/.test(s) &&
    !/(我的|我今年|我去|我过去|我那次|我曾经|我这|我家)/.test(s);
  const writeChat = WRITE_RE.test(s);
  const hits = [];
  if (TASK_RE.some((re) => re.test(s))) hits.push("task");
  const isQuestion = QUERY_RE.some((re) => re.test(s)) || personalQuery;
  const isAsk = ASK_RE.some((re) => re.test(s));
  const possess = POSSESSIVE_RE.test(s);
  const personalRef = PERSONAL_REF.test(s);
  const recordMark = RECORD_MARK_RE.filter((re) => re.test(s)).length;
  const long = s.length >= 45;

  // 判定顺序刻意是「任务 > 查询 > 聊观点 > 记一笔」：
  // 任务词最硬（"帮我整理成表"），问句式其次，情绪词再次，剩下的默认记录。
  let intent = "record";
  if (hits[0] === "task") intent = "task";
  else if (writeChat) intent = "ask";
  else if (howTo) intent = "ask";
  else if (isQuestion && (possess || personalRef || long || /档案|哪年|哪一年|哪一天|什么时候|多少|多大|几岁|多久|名字|谁/.test(s))) intent = "query";
  else if (isQuestion && isAsk) intent = "ask";
  else if (isAsk && !recordMark) intent = "ask";
  else if (isQuestion) intent = "ask";

  // 置信度：多条判据一致才高。低置信才值得花钱问免费模型。
  let confidence = 0.55;
  if (intent === "task") confidence = 0.9;
  else if (intent === "query" && isQuestion && possess) confidence = 0.88;
  else if (intent === "query" && personalQuery) confidence = 0.82;
  else if (intent === "query" && personalRef) confidence = 0.82;
  else if (intent === "ask" && writeChat) confidence = 0.82;
  else if (intent === "ask" && howTo) confidence = 0.8;
  else if (intent === "ask" && isAsk && !isQuestion) confidence = 0.8;
  else if (intent === "record" && recordMark >= 1 && !isQuestion && !isAsk) confidence = 0.85;
  else if (intent === "query" || intent === "ask") confidence = 0.72;

  return { intent, confidence, record_kind: intent === "record" ? rk.kind : undefined, record_date: intent === "record" ? rk.date : undefined, is_state: intent === "record" ? rk.state : undefined, why: { isQuestion, isAsk, possess, personalRef, recordMark, long, writeChat, task: hits[0] === "task" } };
}

// ---------------- 免费模型的分类提示词 ----------------
const CLASSIFY_SYSTEM = [
  "你要做两件事：判断这句话的意图，并给出更好的检索词。",
  "只输出一个 JSON 对象，不要 markdown 代码块，不要解释。",
  '格式：{"intent":"query|record|ask|task|remind","keywords":["词1","词2"],"rewritten":"更完整的一句指令"}',
  "",
  "intent 定义：",
  "query=用户要我从他的个人档案里找出既有事实（人名/时间/金额/地点/关系/经历）。",
  "record=用户在陈述自己的一天、想法、计划，不需要我查任何东西。",
  "ask=用户要我的看法、建议、情绪陪伴或通用知识，答案不在他的档案里。",
  "task=用户要我产出一个交付物（表格/报告/汇总/导出/脚本），需要电脑慢慢做。",
  "写一段文案/翻译/润色/起标题属于 ask，不是 task；只有要文件、表格、报告、脚本才算 task。",
  "remind=用户明确说“提醒我/别忘了/记得要”，要记一条带日期的一次性待办。",
  "",
  "keywords：3~5 个「档案原文里可能真的出现」的词，含同义词与人名书面写法。",
  "例：母亲叫什么 → 母亲 妈妈 张莉；哪年考公 → 考公 考编 省考 上岸",
  "record / ask 时 keywords 给 1~3 个主题词即可。",
  "拿不准 query 还是 record 时选 record（多存一条无损，误判成查询会白跑检索）。",
  "普通知识/通用问题（什么是…、为什么…、怎么理解…）且没有“我的/我今年/我的档案”等个人指向时选 ask，不要选 query。",
  "拿不准 ask 还是 task 时：这句话要的是「一段回答」还是「一个文件/表格/成型的产出」？后者才是 task。"
].join("\n");

// ---------------- 关键词抽取（不依赖模型，永远有一份兜底）----------------
// 做法抄 index.js 的 extractEntities：先删虚词（不留空格，"买的房"能粘回"买房"），
// 再用疑问短语当切分边界。整句当关键词去 LIKE 等于查不到。
const KW_DROP = ["的", "了", "是", "在", "有", "吗", "呢", "吧", "啊", "呀", "哦", "嗯",
  "把", "被", "我", "你", "他", "她", "它", "咱", "们", "叫", "做", "请", "帮", "给",
  "和", "与", "跟", "就", "都", "也", "还", "很", "太", "会", "能", "要", "去", "来", "过"];

const KW_SPLIT = ["什么时候", "什么时间", "哪一年", "哪年", "几几年", "多大", "多少",
  "几个", "几岁", "什么", "怎么样", "怎么", "为什么", "哪些", "哪个", "哪里", "是否",
  "有没有", "是不是", "能不能", "请问", "帮我", "我想知道", "我想", "告诉我", "查一下",
  "查查", "找一下", "看看", "关于", "一下", "以及", "还有", "名字", "姓名", "情况",
  "信息", "记一下", "记得", "想起来"];

export function fallbackKeywords(text) {
  let s = String(text || "");
  const drop = KW_DROP.slice().sort((a, b) => b.length - a.length);
  for (const w of drop) s = s.split(w).join("");
  const split = KW_SPLIT.slice().sort((a, b) => b.length - a.length);
  for (const w of split) s = s.split(w).join(" ");
  s = s.replace(/[^一-龥A-Za-z0-9]+/g, " ").trim();
  const parts = s.split(/\s+/).filter((x) => x.length >= 2);
  const out = [];
  for (const p of parts) {
    out.push(p);
    // 长块补 2 字词组：单查「年支付宝账单按类别汇总」这种长串必输
    if (p.length > 4) {
      for (let i = 0; i + 2 <= p.length && out.length < 14; i++) out.push(p.slice(i, i + 2));
    }
  }
  return Array.from(new Set(out)).slice(0, 5);
}

function safeJson(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/s, "").trim();
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}

// ---------------- 主入口 ----------------
// opts.model / opts.kv 由调用方传入，保持本模块无副作用、可单测。
// 计费策略：规则置信 ≥0.8 直接采纳（0 token）；只有拿不准时才调免费模型。
//           这就是 RouteLLM 的「便宜优先」，但比它更省——能不问就不问。
export async function classifyIntent(env, text, opts = {}) {
  const normalized = normalizeUtterance(text);
  const rule = ruleClassify(normalized);
  const base = {
    intent: rule.intent,
    keywords: fallbackKeywords(normalized),
    rewritten: "",
    source: "rule",
    confidence: rule.confidence,
    record_kind: rule.record_kind,
    record_date: rule.record_date,
    is_state: rule.is_state,
    model: null,
    ms: 0
  };
  if (!normalized) return { ...base, intent: "record", confidence: 1, source: "empty" };

  // 高置信规则直接采纳：省一次模型往返（实测一次免费分类 300~900ms）
  if (rule.confidence >= 0.8 && !opts.force) return base;

  // v2：分类口径改过一次（硬问句不被模型降级成 record），键必须换版本，
  // 否则旧缓存会把错判一直供下去——实测「我记得我考公考过几次来着」就是这么连续判错的。
  // v6：键必须带原文哈希。2026-11-06 曾把 `+ simpleHash(normalized)` 误写进行尾注释，
  // 使 cacheKey 退化成常量，一小时内全站共用第一次的理解结果（问 2023 年经历却答「团团是谁」）。
  // 回归测试：tests/v3-pipeline.test.mjs「不同提问必须落在不同 KV 键」。
  const cacheKey = "intent:v6:" + simpleHash(normalized);
  if (env && env.KV) {
    try {
      const hit = await env.KV.get(cacheKey, "json");
      if (hit) {
        const parsed = typeof hit === "string" ? JSON.parse(hit) : hit;
        if (parsed && INTENTS.includes(parsed.intent)) {
          return { ...parsed, source: "cache", confidence: parsed.confidence || rule.confidence };
        }
      }
    } catch { /* 缓存坏了就重新判，不影响主链路 */ }
  }

  if (!opts.callModel) return base;
  const started = Date.now();
  // 发给外部小模型前先脱敏：分类只需要句式，不需要人名/金额/证件号
  const routed = await maskForRouter(env, normalized);
  const r = await opts.callModel(env, {
    messages: [
      { role: "system", content: CLASSIFY_SYSTEM },
      { role: "user", content: String((routed && routed.masked) || normalized).slice(0, 600) }
    ],
    maxTokens: 120,
    temperature: 0,
    timeoutMs: 9000,
    freeOnly: true,
    task: "classify",
    role: "small"
  });
  const ms = Date.now() - started;
  if (!r || !r.ok) return { ...base, ms, source: "rule_fallback_after_model_fail" };
  const j = safeJson(r.text);
  if (!j || !INTENTS.includes(String(j.intent))) return { ...base, ms };

  const kws = Array.isArray(j.keywords)
    ? j.keywords.map((x) => String(x).trim()).filter((x) => x.length >= 2 && x.length <= 14).slice(0, 6)
    : [];
  // 硬问句不被模型降级成 record：
  // 「我记得我考公考过几次来着」线上实测被 glm 判成 record，问题就被吞掉了。
  // 含疑问词 + 规则已判 query 时，以规则为准（与 aiChatStream 里同一处门禁同一口径）。
  if (rule.why.isQuestion && rule.intent === "query" && j.intent === "record") {
    return { ...base, source: "rule_override_model", confidence: 0.8,
      keywords: Array.from(new Set(fallbackKeywords(normalized).concat(kws))).slice(0, 6),
      model: r.model || null, provider: r.provider || null, ms };
  }
  const out = {
    intent: String(j.intent),
    record_kind: j.intent === "remind" ? "todo" : (rule.record_kind || (j.intent === "record" ? "now" : undefined)),
    record_date: rule.record_date || ((j.intent === "record" || j.intent === "remind") ? beijingDate(Date.now()) : undefined),
    is_state: j.intent === "record" ? !!rule.is_state : false,
    keywords: Array.from(new Set(kws.concat(fallbackKeywords(normalized)))).slice(0, 6),
    rewritten: String(j.rewritten || "").slice(0, 400),
    source: "model",
    confidence: 0.75,
    model: r.model || null,
    provider: r.provider || null,
    ms
  };
  if (env && env.KV) {
    try { await env.KV.put(cacheKey, JSON.stringify(out), { expirationTtl: 3600 }); } catch {}
  }
  return out;
}

// 「我理解成…」这条理解文案：给用户一眼看得懂的复述，而不是英文标签。
export function understandingLine(c, text) {
  const kw = (c.keywords || []).slice(0, 4).join("、");
  if (c.intent === "remind") {
    const r = c.reminder || {};
    const topic = r.whenLabel || r.title || r.ask || "";
    return topic ? "记录 · 待办 · " + topic : "记录 · 待办";
  }
  if (c.intent === "record") {
    return "记录 · " + (RECORD_LABELS[c.record_kind] || "当下");
  }
  const topic = c.rewritten || (kw ? "关键词：" + kw : "");
  const head = c.intent === "query" ? "查询"
    : c.intent === "ask" ? "问答"
    : c.intent === "remind" ? "记录 · 待办"
    : "问答 · 执行";
  return topic ? head + " · " + topic : head;
}

// 32 位 FNV-1a：只做缓存键，不用于安全场景（安全场景一律 sha256Hex）。
export function simpleHash(s) {
  let h = 0x811c9dc5;
  const str = String(s || "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
