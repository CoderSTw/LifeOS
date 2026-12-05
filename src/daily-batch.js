// LifeOS · 每日免费额度批处理与可观测视图
//
// 目标（2026-11-14 所有者决定）：
//   1. 每天把免费 API 额度用在「能变准」的地方——抽取候选事实、复核意图分类、给新档案生成摘要——
//      而不是攒着不用。
//   2. 每跑一步都写进 lifeos_daily_job，回答两个问题：今天榨了多少额度、跑了哪些任务。
//
// 硬约束：
//   - 只走免费链（callModel freeOnly），绝不碰付费；单轮调用有上限（maxCalls），跑满即降级为规则。
//   - 派生数据只进可重建层（confirm_cards 候选、KV 摘要），绝不改写用户原话或 canonical 正文。
//   - 不写提示词原文、不写档案正文、不含任何凭据；detail 只放计数与 id 级别的摘要。
//   - 一天只自动跑一次（KV 锁）；手动「跑一次」可绕过锁，但仍受 maxCalls 约束。

import { callModel, routerStatus, getFreeOrder, readCooldowns, tasksForModel, FREE_CHAIN, PAID_CHAIN, SMALL_CHAIN, GENERAL_CHAIN } from "./model-router.js";
import { beijingDate } from "./health.js";
import { insightGenerate, personaBirthYear, pinnedSet } from "./lifeos-kit.js";
import { extractFactFree } from "./records.js";
import { classifyIntent } from "./intent.js";
import { buildDailySynthesis } from "./synthesis.js";
import { buildFreeQuotaPlan, groupQuotaPools } from "./free-quota.js";
import { RECALL_DIMS, LIFE_STAGES } from "./recall-gaps.js";
import { normalizeWhoAndLog, refreshNameEquiv } from "./name-normalize.js";
import { structuralJunk, isBadPersonName } from "./junk-rules.js";
import { pushNotify } from "./web-push.js";
import { getOrBuild } from "./snapshot.js";
// X-001（2026-12-05）：认知档案夜间兜底重建（0 模型调用，纯 SQL）。
import { rebuildCognitionDoc } from "./cognition-doc.js";
const junkVerdict = structuralJunk;   // 本地沿用旧名；对外导出统一走文件顶部 re-export

// 这两个键与 modelscope-daily.js 同值：先前这里直接引用却没定义，
// 导致 drainFindings 整段被 try/catch 吞掉、夜间产出永远显示「今晚还没跑」。
const DERIVED_LOCK = "dq:ms:derived:";
const NARRATIVE_CURSOR = "dq:ms:topic-cursor";

// 意图复核样本集：句子 → 期望意图（record 再看子类）。
// 这批就是线上门禁口径的活体回归；每天用免费模型跑一遍，掉到阈值以下就在「每日额度」里报出来。
export const INTENT_SAMPLES = [
  { t: "把 2026 年支付宝账单按类别整理成一张 Excel 表", want: "task" },
  { t: "把这些记录导出成 csv 文件", want: "task" },
  { t: "帮我写个统计脚本", want: "task" },
  { t: "帮我写个方案", want: "ask" },
  { t: "写一份报告", want: "ask" },
  { t: "翻译这段话：hello world", want: "ask" },
  { t: "什么是量子力学", want: "ask" },
  { t: "为什么天是蓝的", want: "ask" },
  { t: "今天是几号", want: "ask" },
  { t: "我多少岁了", want: "query" },
  { t: "我妈叫什么名字", want: "query" },
  { t: "我哪一年考的编", want: "query" },
  { t: "我今年运势怎么样", want: "query" },
  { t: "团团是谁", want: "query" },
  { t: "今天去公园走了两圈", want: "record", kind: "now" },
  { t: "昨天和爸妈去了咖啡馆", want: "record", kind: "past" },
  { t: "提醒我明天洗衣服", want: "remind" },
  { t: "提醒我周五汇报周工作", want: "remind" },
  { t: "今天很累，睡不好", want: "record", kind: "now" },
  { t: "我觉得抽烟不好", want: "record", kind: "idea" }
];

function newId() {
  return "DJ-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}
function nowIso() { return new Date().toISOString(); }

// 解析/取词工具与预检提示词导出给魔粒榨干（modelscope-daily.js）复用：
// 夜间那条链跑的是同一套「候选预检」语义，提示词与判分口径必须只有一份，
// 否则白天判 adopt、夜里判 drop，同一条候选两个结论，人就没法点了。
// 从一段可能截断的 JSON 数组文本里，尽力捞出已经完整闭合的 {...} 对象。
// 2026-11-21：人物层为 0 的最终根因——模型其实抽出了条目（quote 也在正文里逐字存在），
// 但输出被 maxTokens=700 截断在半句话，没有收尾的 "]"，旧解析器直接 return []，
// 把整批候选（含 3 条合法 person）全丢了。
// 这里按括号深度逐字符扫描，只收完整闭合的对象；被截断的最后一个对象放弃，前面的都救回来。
function salvageJsonObjects(raw, from) {
  const out = [];
  let depth = 0, start = -1, inStr = false, esc = false;
  for (let i = from; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (ch === "\\") { esc = true; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === "{") { if (depth === 0) start = i; depth++; continue; }
    if (ch === "}") {
      depth--;
      if (depth === 0 && start >= 0) {
        try {
          const obj = JSON.parse(raw.slice(start, i + 1));
          if (obj && typeof obj === "object") out.push(obj);
        } catch { /* 单个对象坏了就跳过，不影响其它 */ }
        start = -1;
      }
      if (depth < 0) break;
    }
  }
  return out;
}

export function parseJsonArray(text) {
  const raw = String(text == null ? "" : text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = raw.indexOf("[");
  if (a < 0) return [];
  const b = raw.lastIndexOf("]");
  if (b > a) {
    try { const j = JSON.parse(raw.slice(a, b + 1)); return Array.isArray(j) ? j : []; } catch { /* 落到容错解析 */ }
  }
  // 没有闭合 ] 或整体解析失败：救回每个完整对象。这样"输出被截断"不再等于"零候选"。
  return salvageJsonObjects(raw, a + 1);
}
function parseJsonObject(text) {
  const raw = String(text == null ? "" : text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}
// 用来做「多方对照」检索的核心词：优先具体人名，否则取最长中文串；限长避免超过 D1 的 50 字节 LIKE 上限。
export function coreToken(value, person) {
  const p = String(person || "").trim();
  if (p && p.length >= 2 && p.length <= 12) return p;
  const runs = String(value || "").match(/[一-龥]{2,}/g) || [];
  runs.sort((a, b) => b.length - a.length);
  return (runs[0] || "").slice(0, 12);
}
function beijingYear(ms) {
  try { return Number(beijingDate(ms || Date.now()).slice(0, 4)); } catch { return 2026; }
}
function isoWeekStart(ms) {
  const d = new Date((ms || Date.now()) + 8 * 3600000);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

// —— 分析层取数范围（2026-11-16 批次 1）——
// 让每日批处理读「全部已提纯来源」，而不只是最早那几类；原始流水/逐笔/超长汇总一律排除。
const PROPOSE_CATS = [
  "回忆录", "时间线", "画像", "便签", "日常记录", "OCR",
  "微信", "小红书", "Google分析", "Google过目", "健康", "财务", "账单", "地理", "足迹",
  "深化档案", "Apple老账号", "照片元数据", "照片深度", "精神世界"
];
// 时间线缺口只从「带真实日期、体量可控」的来源捞年份；微信/账单等超大流水不在此列（其年份已在时间线/回忆录里）。
const TIMELINE_CATS = [
  "时间线", "回忆录", "日常记录", "便签", "地理", "照片深度", "照片元数据",
  "健康", "财务", "足迹", "深化档案", "精神世界"
];
// 这些标题字样代表原始流水/逐笔/超长汇总/内部索引：不进候选、不参与年份扫描。
export const TITLE_SKIP = ["清洗版", "逐笔", "每日摘要", "训练总表", "全维度", "多维报告", "补跑", "分析素材", "附录", "SENSITIVE", "_进度"];
// 回抽候选（proposals）单独一份更宽的黑名单（2026-11-19 Owner 拍板「放宽标题规则」）。
// 为什么分开：上面那份是给「时间线年份扫描」用的——它 group_concat 整篇正文，
// 800KB 的微信清洗版进去只会淹掉年份信号，必须继续严格排除。
// 而回抽候选每篇只读开头 2600 字（清洗版的开头正是"这篇是谁、涉及哪些人、基本信息"，
// 多维报告/全维度的开头正是结论与关系称谓），恰恰是最该抽的事实。
// 11-18 实测：旧黑名单把库里剩下 217 篇未抽文档**全部**挡在门外（清洗版 162、多维报告 26、
// 全维度 14、逐笔 7…），proposals 整天 138 轮 scanned=0，P4「回抽 220 篇」根本无从推进。
// 放宽后只继续挡「原始流水 / 内部索引 / 敏感标记」这五类，其余已提纯派生文档一律可抽。
export const PROPOSE_TITLE_SKIP = ["逐笔", "训练总表", "附录", "SENSITIVE", "_进度"];
function catsIn(cats, alias = "") {
  const p = alias ? alias + "." : "";
  return p + "category IN (" + cats.map((c) => "'" + c + "'").join(",") + ")";
}
function titleSkipSql(alias = "") {
  const p = alias ? alias + "." : "";
  return TITLE_SKIP.map((t) => p + "title NOT LIKE '%" + t + "%'").join(" AND ");
}
export function proposeTitleSkipSql(alias = "") {
  const p = alias ? alias + "." : "";
  return PROPOSE_TITLE_SKIP.map((t) => p + "title NOT LIKE '%" + t + "%'").join(" AND ");
}


// subrequest 记账用的 env 包装。
//
// 为什么要包：Cloudflare 免费档「单个请求最多 50 次子请求」是硬限制，D1 每一次
// prepare().all()/run()、KV 每一次读写都算一条。批量 job 的循环里散落着几十条这种调用
// （比如候选事实每抽一条要查 3 次重复 + 1 次跨源对照 + 1 次写入），以前完全没账，
// 结果一个 job 自己就把预算吃光，后面整批以 "Too many subrequests by single request" 失败——
// 台账里只留下一片 provider/model 都对不上的失败行，看起来像"模型全挂了"。
// 现在每条都记账，超过上限就抛 subrequest_budget 让当前 job 立刻收手，
// 下一轮（每 10 分钟增量 / 手动再点）从断点接着轮，事情不会丢。
export function trackBudget(env, state, maxSubrequests) {
  if (!env) return env;
  const spent = (n) => {
    state.subreq = (state.subreq || 0) + n;
    if (state.subreq > maxSubrequests) {
      state.halted = state.halted || "subrequest_budget";
      throw new Error("subrequest_budget");
    }
  };
  // 包一层语句对象只是为了记账；真要把语句交给 DB.batch() 时必须还原成本体，
  // 否则 Cloudflare 拿到的是 Proxy，会当成非法输入拒绝整批写入。
  const unwrap = new WeakMap();
  const wrapStmt = (stmt) => {
    const p = new Proxy(stmt, {
      get(target, prop) {
        if (prop === "bind") return (...args) => wrapStmt(target.bind(...args));
        const v = Reflect.get(target, prop);
        if (typeof v !== "function") return v;
        return async (...args) => {
          spent(1);
          return v.apply(target, args);
        };
      }
    });
    unwrap.set(p, stmt);
    return p;
  };
  const db = env.DB ? new Proxy(env.DB, {
    get(target, prop) {
      if (prop === "prepare") return (sql) => wrapStmt(target.prepare(sql));
      if (prop === "batch") return (list) => {
        const real = Array.isArray(list) ? list.map((x) => unwrap.get(x) || x) : list;
        spent(Array.isArray(real) ? Math.max(1, real.length) : 1);
        return target.batch(real);
      };
      return Reflect.get(target, prop);
    }
  }) : null;
  const kv = env.KV ? new Proxy(env.KV, {
    get(target, prop) {
      const v = Reflect.get(target, prop);
      if (typeof v !== "function") return v;
      if (prop === "get" || prop === "put" || prop === "delete" || prop === "list") {
        return (...args) => { spent(1); return v.apply(target, args); };
      }
      return v.bind(target);
    }
  }) : null;
  // 用 Proxy 而不是 { ...env }：展开会丢掉不可枚举属性和绑定 getters，
  // env 里除了 DB/KV 还有 AI、SECRETS、LIMITER 等，一律原样透传。
  return new Proxy(env, {
    get(target, prop) {
      if (prop === "DB" && db) return db;
      if (prop === "KV" && kv) return kv;
      return Reflect.get(target, prop);
    }
  });
}

// 造一个只走免费链、并会计数的调用器；签名与 callModel(env, args) 对齐，
// 这样 classifyIntent 直接拿它当 opts.callModel 也能用。超过 maxCalls 直接返回不可用。
//
// 批量口径（2026-11-17，Owner 准则）：
//   · scenario:"drain" —— 顺序由 DRAIN_ORDER 决定：先吃有日额度、不用就作废的池子
//     （Workers AI 10k neurons、魔搭约 250 魔粒、OpenRouter 50 次），本机网关 hy4flash /
//     qwen-auto 永远垫底；它们要在白天他真问话时还有额度。设置面板 ↑↓ 改的是日常顺序，不改这里。
//   · maxAttempts:4 —— 一次调用最多试 4 个通道。以前批量里的一个问句能连试 9 个，
//     整批的 subrequest 预算被前面几句吃光，后面全报 "Too many subrequests"，
//     台账里就留下一片 provider/model 都对不上的失败行。
//     4 不是随手定的：批量顺序前四位是 Workers AI → 魔搭 → 智谱 → 智谱/保底位，
//     截到 4 恰好把"7 天 678 次成 674 次"的智谱留在可达范围内；截到 3 会把保底位挡在外面。
function makeFreeCaller(env, state, maxCalls, maxSubrequests) {
  return async function callFree(_env, args) {
    if (state.calls >= maxCalls) return { ok: false, code: "batch_call_cap", over_limit: true };
    // subrequest 预算：Cloudflare 免费档一个请求最多 50 次外部子请求。
    // 一次模型调用至少两条（1 次上游 fetch + 1 行台账 D1 写），job 自己的扫描读写也算在里面，
    // 所以留到 40 就收手——以前这里不设限，批量跑到后面整批 "Too many subrequests" 失败。
    if (state.subreq >= maxSubrequests) {
      state.halted = "subrequest_budget";
      return { ok: false, code: "subrequest_budget", over_limit: true };
    }
    state.calls++;
    const a = args || {};
    const r = await callModel(env, {
      ...a,
      freeOnly: true,
      scenario: a.scenario || "drain",
      maxAttempts: Number(a.maxAttempts) > 0 ? Number(a.maxAttempts) : 4
    });
    const prov = r && r.provider ? r.provider : "unknown";
    state.by_provider[prov] = (state.by_provider[prov] || 0) + 1;
    if (r && r.capped) state.chain_capped = (state.chain_capped || 0) + 1;
    const att = (r && r.attempts && r.attempts.length) || 1;
    state.attempts = (state.attempts || 0) + att;
    // +1：这一行用量台账；再加 callModel 为健康度记忆实际打的那几次 KV。
    // 冷却读走同一实例的记忆时不额外算，只有真打 KV 才计入——子请求数是硬限制，账必须做全。
    state.subreq = (state.subreq || 0) + att + 1 + ((r && r.kv_ops_health) || 0);
    return r;
  };
}

const EXTRACT_SYSTEM = [
  "你在把一句中文口述拆成结构化事实。只输出一个 JSON 对象，不要代码块、不要解释。",
  '格式：{"who":"人物或空串","when":"YYYY-MM-DD 或空串（没有明确日期就留空，不要编）","what":"去掉时间和主语后的事件本体","valid":true 或 false}',
  "when 必须是 2026-11-16 这种真实日期；不知道就填空串，绝不要输出 YYYY-MM-DD 这类占位符。",
  "valid=false 的情况：这句是提问、观点、偏好、情绪状态，而不是一件真实发生过的事件。",
  "绝不新增句子里没有的时间、人物、因果。"
].join("\n");
// （已并入 records.js 的 extractFactFree，保留此常量仅为兼容旧引用。）

// 任务一：洞察（weekly + health），纯规则、0 模型。每天只补一次，避免每 10 分钟追加重复行。
async function jobInsights(env, ctx) {
  const guardKey = "dq:insights:" + ctx.day;
  try {
    const done = env.KV ? await env.KV.get(guardKey) : null;
    if (done) return { status: "skipped", calls: 0, rows: 0, detail: JSON.stringify({ reason: "today_done" }) };
  } catch {}
  // weekly 不在这里生成：它每天跑一次会把"一周一条"变成"一天一条"
  // （实测生产 insight_cards 连续 5 天各插一张）。weekly 归 weeklyEnsure 周锁管。
  const ir = await insightGenerate(env, "health");
  const gen = (ir && ir.generated) || [];
  try { if (env.KV) await env.KV.put(guardKey, nowIso(), { expirationTtl: 90000 }); } catch {}
  // P1-3 推送：今天生成了新洞察才提醒（insight 场景 6h 节流；只报数量与种类）
  if (gen.length > 0) {
    try {
      const kinds = Array.from(new Set(gen.map((g) => String(g.kind || "")))).filter(Boolean).join("、");
      await pushNotify(env, { scenario: "insight", title: "新的洞察已生成", body: "今天出了 " + gen.length + " 条" + (kinds ? "（" + kinds + "）。" : "。"), url: "/m#insights", tag: "insight" });
    } catch { /* 不阻断 */ }
  }
  return { status: "ok", calls: 0, rows: gen.length, detail: JSON.stringify({ kinds: gen.map((g) => g.kind) }) };
}

// 任务二：候选事实二次抽取（who/when/what），把 regex 保底升级成模型抽取。
async function jobRecordExtract(env, ctx, limit = 12) {
  const rows = await env.DB.prepare(
    "SELECT id, original_text, context_text FROM confirm_cards " +
    "WHERE kind='record_fact' AND status='pending' ORDER BY created_at ASC LIMIT ?1"
  ).bind(limit).all();
  const cards = (rows && rows.results) || [];
  let updated = 0, skipped = 0, capped = 0;
  for (const c of cards) {
    // 子请求预算用完了就先收手，剩下的下一轮（10 分钟增量或手动再点）接着抽
    if (ctx.state.halted) break;
    let ctxo = {};
    try { ctxo = JSON.parse(c.context_text || "{}"); } catch {}
    if (ctxo.extracted === "model") { skipped++; continue; }   // 已经抽过就不重复烧额度
    const text = String(c.original_text || "").slice(0, 500);
    // 统一走 records.extractFactFree：免费链 + 日期校验 + 不出现内部标签。
    const ex = await extractFactFree(env, { text: text, recordDate: ctxo.record_date, call: ctx.call });
    if (!ex || !ex.ok) { if (ex && ex.code === "batch_call_cap") { capped++; continue; } skipped++; continue; }
    // 提问/观点：撤回候选事实，改记成妙想，别把「你说…吗」当事实。
    if (ex.valid === false) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM confirm_cards WHERE id=?1 AND status='pending'").bind(c.id),
        env.DB.prepare(
          "INSERT INTO lifeos_idea (id,content,record_date,source_inbox_id,created_at) VALUES (?1,?2,?3,?4,?5)"
        ).bind("IDEA-" + c.id, text.slice(0, 4000), ctxo.record_date || beijingDate(Date.now()), ctxo.inbox_id || null, nowIso()),
        env.DB.prepare(
          "UPDATE lifeos_inbox SET status='organized', needs_user_action=0 WHERE inbox_id=?1"
        ).bind(ctxo.inbox_id || "__none__")
      ]);
      updated++;
      continue;
    }
    ctxo.who = ex.who || ctxo.who || null;
    // P1-6 人名错字自动归一：同音/形近 + 学习门槛 + 档案唯一命中才改，
    // 只改派生 ctx.who，original_text（用户原话）一字不动；纠正留痕。
    if (ctxo.who) {
      const fix = await normalizeWhoAndLog(env, ctxo.who);
      if (fix) { ctxo.who = fix.to; ctxo.who_normalized_from = fix.from; }
    }
    ctxo.when = ex.when;
    ctxo.what = ex.what || ctxo.what || null;
    ctxo.extracted = "model";
    await env.DB.prepare("UPDATE confirm_cards SET ai_claim=?1, context_text=?2 WHERE id=?3 AND status='pending'")
      .bind(ex.claim, JSON.stringify(ctxo), c.id).run();
    updated++;
  }
  const status = capped ? "partial" : (updated || skipped ? "ok" : "skipped");
  return { status, calls: ctx.state.calls, rows: updated, detail: JSON.stringify({ scanned: cards.length, updated, skipped, capped }) };
}

// 任务三：意图复核。用免费模型跑样本集，算准确率；低了就报。不改数据。
//
// 分段可续跑（2026-11-17）：样本集 40 多条 × 每条一次调用，一次请求的子请求预算只够跑十来条。
// 以前它只在 06:00 那档跑，一旦那档被预算打断，今天的复核数字就停在半路、还挂着"昨天已复核"的假象；
// 现在把进度写进 KV（跑完一条推进一条），每 10 分钟的增量接着跑，跑完整才落日锁。
async function jobIntentHardening(env, ctx) {
  const guardKey = "dq:intent-run:" + ctx.day;
  const total = INTENT_SAMPLES.length;
  let done = 0, hit = 0, miss = [], capped = 0;
  try {
    const st = env.KV ? await env.KV.get(guardKey, "json") : null;
    if (st && Number(st.done) >= total) {
      return { status: "skipped", calls: 0, rows: 0, detail: JSON.stringify({ reason: "today_done", tested: total }) };
    }
    if (st) { done = Math.max(0, Math.min(total, Number(st.done) || 0)); hit = Number(st.hit) || 0; miss = Array.isArray(st.miss) ? st.miss : []; }
  } catch {}
  let tested = done, i = done;
  for (; i < total; i++) {
    if (ctx.state.halted) break;   // 预算用完就停在当前这条，下次接着这条重跑
    const s = INTENT_SAMPLES[i];
    const c = await classifyIntent(env, s.t, {
      callModel: ctx.call, force: true, KV: null
    });
    // 调用预算/子请求预算用满：不能把这条当成"已复核"推进度，否则样本被静默跳过、准确率算少了
    if (c && (c.code === "batch_call_cap" || c.code === "subrequest_budget")) { capped++; break; }
    tested++;
    const okIntent = c.intent === s.want;
    const okKind = !s.kind || c.record_kind === s.kind || s.want !== "record";
    if (okIntent && okKind) hit++;
    else if (miss.length < 10) miss.push({ t: s.t, want: s.want + (s.kind ? "/" + s.kind : ""), got: c.intent + (c.record_kind ? "/" + c.record_kind : ""), src: c.source });
    // 每 5 条落一次进度：中断了最多重跑 4 条，而不用每条都多写一次 KV（那也是一条子请求）
    if (tested % 5 === 0) {
      try { await env.KV.put(guardKey, JSON.stringify({ done: tested, hit, miss, at: nowIso() }), { expirationTtl: 90000 }); } catch {}
    }
  }
  const complete = tested >= total;
  const acc = tested ? Math.round((hit / tested) * 100) : 0;
  try {
    await env.KV.put(guardKey, JSON.stringify({ done: tested, hit, miss, at: nowIso(), complete }), { expirationTtl: 90000 });
    // U-062①：前端约定读 `accuracy`（intent.accuracy），以前只写 `acc`，两边对不上——
    // 复核真跑通了界面也永远显示「今天未跑」。两个键都写，谁读都不落空。
    await env.KV.put("dq:intent:" + ctx.day, JSON.stringify({ acc, accuracy: acc, n: tested, hit, miss: miss.slice(0, 10), total, complete }));
  } catch {}
  return { status: complete ? (acc >= 85 ? "ok" : "partial") : (tested ? "partial" : "skipped"),
    calls: ctx.state.calls, rows: 0,
    detail: JSON.stringify({ accuracy: acc, tested, total, missed: miss.slice(0, 8), capped, budget_halted: !!ctx.state.halted, complete }) };
}

// 摘要池的类别黑名单。名单只留这一份，白天批处理与夜间榨干共用（这两处各自写过一遍
// `NOT IN ('账单','微信')`，再加类别时极易漂移）。
// 2026-11-19 补 system_status / manual：实测 system_status 36 篇（672 KB）是系统自己写的
// 运行快照、manual 1 篇是说明书，36 篇全都已被摘要过一轮——那不是他的档案，
// 摘出来没有任何下游用途，纯烧额度。
export const DIGEST_SKIP_CATEGORIES = ["账单", "微信", "system_status", "manual"];
export function digestSkipSql() {
  return "category NOT IN (" + DIGEST_SKIP_CATEGORIES.map((c) => "'" + c + "'").join(",") + ")";
}

// 任务四：给最近入库、还没有摘要的 canonical 档案补一句话主题，存 KV（不写库）。
async function jobDocDigest(env, ctx, limit = 6) {
  // 2026-11-18 修：以前每轮取 18 篇、逐篇 KV.get 探重——18 次子请求全花在"这篇做过没有"上，
  // 排在后面的候选预检只剩 5 的预算、每轮只能判 1–2 条。改成用 ai_marker 表在 SQL 里过滤
  // （和 propose 同一套），一次查询拿到"还没摘要过的"，每篇只花真正干活的那几次。
  const rows = await env.DB.prepare(
    "SELECT doc_id, title, substr(content,1,2000) body FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND " + digestSkipSql() + " " +
    "AND doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='digest') " +
    "ORDER BY updated DESC LIMIT ?1"
  ).bind(limit).all();
  const docs = (rows && rows.results) || [];
  let made = 0, scanned = 0, capped = 0, marked = 0;
  for (const d of docs) {
    if (made >= limit) break;
    if (ctx.state.halted) break;
    scanned++;
    // 过渡用：标记表是这次新加的，之前只把摘要写进过 KV。
    // 这类文档不再重烧模型，补一行标记就走（一次补齐，之后这条 SQL 就再也捞不到它）。
    try {
      const hit = await env.KV.get("dq:digest:" + d.doc_id);
      if (hit) {
        await env.DB.prepare("INSERT OR IGNORE INTO ai_marker (doc_id, kind, created_at) VALUES (?1,'digest',?2)")
          .bind(d.doc_id, nowIso()).run();
        marked++;
        continue;
      }
    } catch {}
    const r = await ctx.call(env, {
      messages: [
        { role: "system", content: "用一句不超过 30 个字的中文概括这份档案在讲什么。只输出那句话，不要引号、不要前缀。" },
        { role: "user", content: ("标题：" + (d.title || "") + "\n" + String(d.body || "")).slice(0, 1800) }
      ],
      maxTokens: 60, temperature: 0.2, timeoutMs: 15000, role: "small", task: "title"
    });
    if (!r || !r.ok) { if (r && r.over_limit) { capped++; continue; } continue; }
    const line = String(r.text || "").trim().replace(/^["'“”]+|["'“”]+$/g, "").slice(0, 80);
    if (!line) continue;
    try { await env.KV.put("dq:digest:" + d.doc_id, line, { expirationTtl: 60 * 60 * 24 * 365 }); } catch {}
    // 成功才落标记：失败/超限下一轮重试，不会把没摘要过的文档永久跳过。
    try { await env.DB.prepare("INSERT OR IGNORE INTO ai_marker (doc_id, kind, created_at) VALUES (?1,'digest',?2)").bind(d.doc_id, nowIso()).run(); } catch {}
    made++;
  }
  return { status: made ? "ok" : "skipped", calls: ctx.state.calls, rows: made,
    detail: JSON.stringify({ scanned, made, marked, capped }) };
}

// —— 任务 A：从档案抽「多方对照」的简短事实，进 pinned_proposal 待你确认后才入小抄 ——
// 一页小抄会整表注入每次提示词，所以绝不自动写 active；只攒候选，人来点「采纳」。
// P2-B：export 给影子测试（src/shadow-diff.js）复用，保证「新管线」跑的就是生产现行提示词，
// 影子对比才有意义（否则影子跑的是副本、生产改了却对不上）。影子只读、不改这里的行为。
export const PROPOSE_SYSTEM = [
  "你在从一个人的中文档案里抽取「确定、简短、可被别人核对」的事实。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"key":"这个事实的别名，用|分隔2~4个，如 母亲|妈妈|我妈","value":"一句话事实，≤40字，有具体时间/人名就保留","person":"涉及的具体人名，没有就空串"}',
  "只抽这段明确写到的；不推测、不合并、不抽观点/情绪/计划。没有可抽的就返回 []。",
  // P1-9：实测模型常输出「彭婷|彭婷|彭婷」式复读别名和「在哪里可以找到…」式问句，
  // 提示词先立规矩，代码侧 structuralJunk + 别名去重兜底。
  "key 里的别名必须互不相同、各有含义（不同叫法/称谓），禁止把同一个名字重复拼几遍。",
  "value 必须是陈述句事实；原文若是提问、客套应答（好的/收到/期待）或加好友之类的动作通知，不要抽。"
].join("\n");

async function jobPinnedProposals(env, ctx, maxNew = 6) {
  // 覆盖全部已提纯来源；跳过 ai_marker(kind='propose') 已处理过的文档，
  // 避免永远卡在"最长的前 30 篇"、后面的一直轮不到。
  const docs = await env.DB.prepare(
    "SELECT d.doc_id, d.title, d.category, substr(d.content,1,3000) body FROM documents d " +
    "WHERE COALESCE(d.deleted_at,'')='' AND d.canonical=1 AND d.quality_state IN ('verified','canonical') " +
    "AND " + catsIn(PROPOSE_CATS, "d") + " AND " + proposeTitleSkipSql("d") +
    " AND d.doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='propose') " +
    "ORDER BY LENGTH(d.content) DESC LIMIT 25"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  let made = 0, scanned = 0, capped = 0, dups = 0, junked = 0;
  for (const d of docs) {
    if (made >= maxNew) break;
    // 每篇文档后面还跟着 4~5 次查重/对照查询，预算一紧就先收手
    if (ctx.state.halted) break;
    const r = await ctx.call(env, {
      messages: [
        { role: "system", content: PROPOSE_SYSTEM },
        { role: "user", content: ("【来源：" + (d.category || "") + " · " + (d.title || "") + "】\n" + String(d.body || "")).slice(0, 2600) }
      ],
      maxTokens: 600, temperature: 0, timeoutMs: 20000, role: "small", task: "extract"
    });
    if (!r || !r.ok) { if (r && r.over_limit) { capped++; } continue; }
    // 成功响应即标记（0 条事实也标，避免反复重扫同一篇）；失败/超限不标，下一轮重试。
    try { await env.DB.prepare("INSERT OR IGNORE INTO ai_marker (doc_id, kind, created_at) VALUES (?1,'propose',?2)").bind(d.doc_id, nowIso()).run(); } catch {}
    scanned++;
    for (const f of parseJsonArray(r.text)) {
      const value = String((f && f.value) || "").trim().replace(/\s+/g, " ").slice(0, 80);
      if (!value || value.length < 4) continue;
      // 结构上就能判死的连提议都不该提：证件号／时间范围／纯地名／网名人设。
      // 拦在这里，后面两次查重 + 一次对照统计的子请求全省了。
      if (junkVerdict(value)) { junked++; continue; }
      const key0 = (String((f && f.key) || "").trim().slice(0, 120)) || value.slice(0, 12);
      // P1-9：别名去重——模型输出的 key 常是「彭婷|彭婷|彭婷」「王磊|王磊|我」这种
      // 复读（Owner 点名"姓名对姓名有什么意义"）。同段重复与纯代词别名去掉，
      // 去完只剩一段就退回「value 前 12 字」当 key，保证列表可读。
      const keySegs = [];
      for (const seg of key0.split("|")) {
        const s2 = seg.trim();
        if (s2 && !keySegs.includes(s2)) keySegs.push(s2);
      }
      const usefulSegs = keySegs.filter((s2) => !/^(我|你|他|她|它|对方|本人|男|女|这事|这个|那个)$/.test(s2));
      const key = (usefulSegs.length ? usefulSegs : keySegs).join("|") || value.slice(0, 12);
      const token = coreToken(value, (f && f.person) || "");
      if (!token || token.length < 2) continue;
      const like = "%" + token + "%";
      const dupActive = await env.DB.prepare(
        "SELECT 1 FROM pinned_facts WHERE active=1 AND (value LIKE ?1 OR fact_key LIKE ?1) LIMIT 1").bind(like).first().catch(() => null);
      if (dupActive) { dups++; continue; }
      // 自动生效前再挡一道：pinnedSet 遇相同 fact_key 会覆盖旧值。
      // 你亲手确认过的条目（manual/mobile_manual/confirm_card）绝不能被 AI 推断顶掉——
      // 模糊 LIKE 抓不住「键相同、值不同」这种情况（例：手填「母亲=张莉」vs 推断「母亲=王芳」）。
      const exactKey = await env.DB.prepare(
        "SELECT source FROM pinned_facts WHERE fact_key=?1 AND active=1 LIMIT 1").bind(key).first().catch(() => null);
      if (exactKey) { dups++; continue; }
      const dupProp = await env.DB.prepare(
        "SELECT 1 FROM pinned_proposal WHERE status='pending' AND value LIKE ?1 LIMIT 1").bind(like).first().catch(() => null);
      if (dupProp) { dups++; continue; }
      // 多方对照：跨 ≥2 个不同 category，或 ≥3 篇不同文档命中，才认；单源不提议。
      const cor = await env.DB.prepare(
        "SELECT COUNT(DISTINCT category) AS cats, COUNT(DISTINCT doc_id) AS docs FROM documents " +
        "WHERE COALESCE(deleted_at,'')='' AND content LIKE ?1").bind(like).first().catch(() => null);
      const cats = Number((cor && cor.cats) || 0), ndocs = Number((cor && cor.docs) || 0);
      if (!(cats >= 2 || ndocs >= 3)) continue;
      const srcs = await env.DB.prepare(
        "SELECT doc_id, title, category FROM documents WHERE COALESCE(deleted_at,'')='' AND content LIKE ?1 GROUP BY category LIMIT 4"
      ).bind(like).all().then((r2) => (r2 && r2.results) || []).catch(() => []);
      // 2026-11-27 Owner 拍板「既定事实不用确认」：过了质量门禁（≥2 来源对照 + 非垃圾
      // + 去重）的候选直接生效，不再堆一个待采纳队列等人点。source 明确标成
      // ai_inferred（由档案推断），与用户亲手确认的 manual/mobile_manual 分开；
      // 他随时能在小抄里改或停用（pinnedSet 带版本账本 + 审计，可回滚）。
      const auto = await pinnedSet(env, { fact_key: key, value, source: "ai_inferred" });
      const applied = !auto || !auto.error;
      // 仍留一行 accepted 痕迹，回答"这条推断哪来的"（sources/evidence 可追溯）。
      await env.DB.prepare(
        "INSERT INTO pinned_proposal (fact_key, value, evidence_json, sources, status, decided_at, created_at) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?6)"
      ).bind(key, value, JSON.stringify(srcs), cats, applied ? "accepted" : "failed", nowIso(), nowIso()).run();
      if (applied) made++;
      if (made >= maxNew) break;
    }
  }
  // 推送：默认生效后改成"新找到 N 条、已写进小抄（标由档案推断，随时能改）"，不再说"等你确认"。
  if (made > 0) {
    try {
      await pushNotify(env, { scenario: "candidates", title: "档案里新找到事实", body: "这轮新找到 " + made + " 条，已写进小抄（由档案推断，随时能改）。", url: "/m#facts", tag: "candidates" });
    } catch { /* 不阻断 */ }
  }
  return { status: capped && !made ? "partial" : (made ? "ok" : "skipped"), calls: ctx.state.calls, rows: made,
    detail: JSON.stringify({ scanned, made, dups, junked, capped }) };
}

// —— 任务 A2：给攒下来的小抄候选做「采纳前预检」——
// 现状（2026-11-18 实测）：pinned_proposal 里 450 条 pending，列表一页只显示 40 条、还按来源数排，
// 要他自己翻完 450 条才知道哪几条值得点「采纳」——这不现实，也白瞎了额度本该干的活。
// 这里只给每条候选加一句判断（建议采纳 / 存疑 / 建议不要 + 理由 + 分数），写进 audit_json 一列：
//   · 绝不改 status，绝不自动进 pinned_facts——确认权只在人（红线第 1 条）；
//   · 判不出来（模型失败/预算用完）就不写，那条留在下一轮重试，不留半成品结论。
export const AUDIT_SYSTEM = [
  "你在帮一个人决定哪些「AI 从他自己档案里抽出来的候选事实」值得写进他的一页小抄。",
  "一页小抄只放长期稳定、他自己随时可能问到的事实（身份、亲属、房产、学历、工作、健康基线这类）。",
  "只输出一个 JSON 对象，不要代码块、不要解释：",
  '{"verdict":"adopt 或 doubt 或 drop","score":0 到 100 的整数,"why":"不超过 20 个字的中文理由"}',
  "adopt = 长期稳定且来源对得上，建议他采纳；doubt = 可能过时、表述含糊或来源单一，建议他先看一眼；",
  "drop = 只是一时状态/情绪/计划/重复内容，不该进小抄。",
  // 2026-11-19 实测补：旧口径下这些被判成 95~100 分「建议采纳」，他若照计划书"只点前 30 条"，
  // 小抄会被银行账号、时间范围和聊天碎片污染。这里把反例写死，只影响此后新判的候选，
  // 已判的 450 条不自动重判（要不要重判由 Owner 决定）。
  "drop 的典型（这些一律 score ≤20）：纯编号/账号/证件号（如「371700201110000698」）；",
  "纯时间范围（如「邮件 2017-08-23 ～ 2026-09-07」）；纯地名（如「湖北省武汉市」）；",
  "聊天里的亲密称呼与性话题；聊天对象的网名人设（如「拾光35岁」）；同事朋友的一次性琐事（谁负责发手册、哪天提到喝酒）。",
  // P5 收尾（Owner 2026-11-24 拍板）：工作运营碎片口径——判 drop 没问题，但拦下
  // 不再静默丢弃：提案标 dismissed 后会生成回收确认卡，人点「留着」可原样退回。
  // 别把「今天发课时费」判成 adopt（它会过期），也别因为像账就误杀真事实。
  "工作运营碎片（课时费发放、报名安排、发票补开这类只对本周有意义的执行信息）判 drop，why 写「工作碎片」；",
  "score 按「值得他花一次点击的程度」给，不是按确信度。绝不新增句子里没有的事实。"
].join("\n");

// 把模型回的一句话解析成可写库的预检结论；判不出来返回 null（绝不兜底成 doubt）。
// 导出给夜间魔粒链复用，保证白天/夜里同一口径。
export function auditVerdictFrom(text) {
  const j = parseJsonObject(text) || {};
  // 结论必须是三种之一，否则算这条没判出来：模型回一句大白话时，
  // 兜底成 doubt 再写库就等于把"没判出来"变成了"存疑"——下一轮不会再重判，白占一条。
  const verdict = ["adopt", "doubt", "drop"].includes(String(j.verdict)) ? String(j.verdict) : null;
  if (!verdict) return null;
  // 分数缺失时按结论给一个保守默认值，别让列表因为一个没回分的模型而排不动
  const fallback = verdict === "adopt" ? 70 : verdict === "drop" ? 20 : 45;
  const raw = Number(j.score);
  const score = Number.isFinite(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : fallback;
  const why = String(j.why || "").replace(/\s+/g, " ").slice(0, 40);
  return { verdict, score, why };
}

// —————————————————— 确定性垃圾识别（0 模型）
// 为什么要它：预检打分最高的那批"值得写进一页小抄"实测全是非事实——
// 95 分「371700201110000698」（证件号）、95 分「邮件 2017-08-23 ～ 2026-09-07」（时间范围）、
// 90 分「湖北省武汉市」（纯地名）、100 分「拾光35岁」（聊天对象的网名人设）。
// 这四类有共同点：**结构上就能认出来**，不需要理解语义。让模型判它们，既烧魔粒又判不准。
// P1-9（2026-11-23）：规则本体迁到零依赖的 src/junk-rules.js——夜间叙事管线
// （modelscope-daily）也要用同一套，反向 import 本文件会成环。
// 本次新增六类（P1-8 抽样被 Owner 点名）：问句／聊天客套／平台动作（加好友）／
// 名字自我复读／「对方提到X」裸引用／代词通名冒充人名的关系提案。
// 只收录结构极稳的形态；亲密称呼/性话题这类要靠语境，绝不放进确定性规则——
// 误伤他一条真实事实的代价，远大于漏掉一条垃圾。
// （旧实现体已删——见 junk-rules.js；tests/junk-verdict.test.mjs 继续从本文件 import junkVerdict）
export { structuralJunk as junkVerdict, isBadPersonName };


// —————————————————— 本人叙事 / 人物层抽取（夜间第五段用）
// 为什么开这一段：实测竹笛在档案里命中 100 篇、赵鑫 58 篇、金色港湾 57 篇、大二 26 篇，
// 而一页小抄里 0 条、lifeos_person 0 行 —— 他自己的事在最值钱的那层是空的，
// 反倒是 436 条"谁负责发学员手册"在排队。这也是唯一能把每天 250 粒真花出去的方向。
// 主题表只留一份：夜间榨干与手机端说明都读这里。
//
// P0-A（2026-11-22）：从硬编码 6 个词扩到 24–40 个，且来源可追溯——直接派生自
// recall-gaps.js 的 RECALL_DIMS（8 维度：听歌/恋爱/学习/爱好/朋友/家庭/钱工作/旅行）
// 与 LIFE_STAGES（8 个人生阶段）。这样"啃什么"不再是拍脑袋，而是查漏矩阵认为该补的维度。
//
// 为什么不是"阶段×维度"直接拼成一个串：夜间取文是 content LIKE '%主题%'，
// 拼成"大学听歌"永远命不中正文。正确做法是把两个矩阵里所有高信号词摊平成主题集合，
// 每个词都能单独 LIKE 命中；覆盖度由"每维度 N 个词 + 每阶段锚点词"保证。
//
// 顺序约束：老 6 个词必须在前。游标现在大概率停在 i=6（旧 6 主题已啃完），
// 这样新代码上线后从 i=6 自然续到第一个新维度，不会回头重嚼、也不会漏。
const NARRATIVE_LEGACY_SEEDS = ["竹笛", "赵鑫", "金色港湾", "大二", "买房", "王齐铭"];
const NARRATIVE_DIM_PRIMARY_COUNT = 3;   // 每维度取前 3 个高信号 pat（8 维 × 3 = 24）
// 阶段锚点专名，来源为 LIFE_STAGES[i].cue 里点名的地点/时期；纯阶段名另取（见下）。
const NARRATIVE_STAGE_ANCHORS = ["六中", "江南大学", "疫情"];

export function deriveNarrativeTopics() {
  const out = [];
  const seen = new Set();
  const add = (w) => {
    const s = String(w == null ? "" : w).trim();
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  };
  // 老的先放，保证游标从旧主题平滑续到新主题
  for (const s of NARRATIVE_LEGACY_SEEDS) add(s);
  // 8 个维度各取前 3 个关键词：这些正是以前浅嚼从没覆盖的"空白维度"
  for (const d of RECALL_DIMS) {
    for (const p of (Array.isArray(d.pats) ? d.pats : []).slice(0, NARRATIVE_DIM_PRIMARY_COUNT)) add(p);
  }
  // 8 个人生阶段：只取纯中文阶段名（"2020—2022"这类带数字/破折号的 LIKE 命中率低）
  for (const st of LIFE_STAGES) {
    const n = String(st.name || "");
    if (/^[\u4e00-\u9fa5]{2,4}$/.test(n)) add(n);
  }
  for (const a of NARRATIVE_STAGE_ANCHORS) add(a);
  return out.slice(0, 40); // 验收点要求 24–40；上限 40 防止游标一轮太长
}
export const NARRATIVE_TOPICS = deriveNarrativeTopics();

// 叙事段的取文优先级。2026-11-19 在生产只读验出来的：原先按 updated DESC 取 4 篇，
// 「竹笛」捞到的全是 Google分析/YOUTUBE_ANALYSIS 这类偶然提及，
// 而真正写他学笛的回忆录/时间线/画像被"最近更新"挤了出去——白烧魔粒还抽不出东西。
// 越靠近他自己写的东西优先级越高，外部生成的分析报告垫底。
export const NARRATIVE_SOURCE_PRIORITY_SQL =
  "CASE WHEN category IN ('回忆录','时间线','画像','人物画像','自我认识') THEN 0 " +
  "WHEN category IN ('Google分析','Google过目','照片深度','system_status','manual') THEN 2 ELSE 1 END";

export const NARRATIVE_SYSTEM = [
  "你在从一个人的中文档案片段里，抽「关于他自己的事」，用来补人物表和时间线。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"kind":"person" 或 "event","name":"人物名（kind=person 时必填，其他情况空串）",',
  '"relation":"他与此人的关系，只写原文明写的（同学/女朋友/老师/同事…），没写就空串",',
  '"title":"一句话事件标题，≤30 字（kind=event 时必填）",',
  '"date":"原文明写的日期，YYYY-MM-DD 或 YYYY-MM 或 YYYY；没写就空串，绝不推测",',
  '"quote":"支撑这条的原话，必须从给定正文里逐字摘抄",',
  '"note":"一句话补充，没有就空串"}',
  "铁律：",
  "1) quote 必须能在给定正文里原样找到，找不到这条就别输出。",
  "2) 绝不新增原文里没有的时间、人物、关系、因果。",
  "3) 只要他自己的事；同事朋友之间的琐碎分工（谁发手册、谁订设备）不要。",
  "4) 没有可抽的就返回 []。",
  // 2026-11-21 人物层为 0 的根因修复：
  // 档案提纯层很多是「| 年份 | 事件 | 出处\"原话\" | 人物 |」这样的表格行，不是连续叙述。
  // 生产实测：赵鑫主题模型抽出了 person 条目（含"大学室友""大学恋人"），
  // 但因为提示词只说"逐字摘抄正文原话"，模型在表格里找不到整段原话，
  // 就把 quote 全填成空串 → 校验器 quote.length<4 全部丢弃 → 人物表永远 0 行。
  // 这里明确告诉模型：表格里的出处字段、引号内的原话片段、整行内容，
  // 只要能在正文里逐字找到，都可以当 quote。这一条不改变"必须有出处"的铁律，
  // 只是把"出处"的形状说清楚——出处可以是表格单元格，不一定是散文段落。
  "5) 正文常是表格行。表格里引号内的原话、出处字段、或整行文字，只要能在正文里逐字找到，都可以作为 quote 原样摘抄；不要因为看不到长段落就把 quote 留空。"
].join("\n");

// 外部/弱模型产条目回原文比对：2026-11-06 千问那次定下的铁律，这里复用同一套校验。
// 返回通过校验的条目（附命中的那份正文），一条都不放过就一个字都不写库。
// P1-9（2026-11-23）：这里同时是所有叙事管线的质量闸口（夜间榨干/回忆录反刍/模型评测共用）——
// ① kind=person 的 name 过人名门禁（代词/性别/声纹/关系通名冒充人名一律丢）；
// ② kind=event 的 title 过结构垃圾判定（问句/客套/裸引用一律丢）。
// quote 逐字可溯源只保证"没编造"，不保证"是条值得确认的事实"，两道都得有。
export function verifyNarrativeItems(items, docs) {
  const out = [];
  const bodies = (docs || []).map((d) => ({ id: String(d.doc_id || ""), title: String(d.title || ""), category: String(d.category || ""), body: String(d.body || "") }));
  for (const it of Array.isArray(items) ? items : []) {
    const quote = String((it && it.quote) || "").replace(/\s+/g, " ").trim();
    const kind = it && it.kind === "person" ? "person" : (it && it.kind === "event" ? "event" : null);
    if (!kind || quote.length < 4) continue;
    const src = bodies.find((b) => String(b.body).replace(/\s+/g, " ").indexOf(quote) >= 0);
    if (!src) continue;                       // 摘不出原话＝这条没有出处，丢
    if (kind === "person" && !String(it.name || "").trim()) continue;
    if (kind === "person" && isBadPersonName(it.name)) continue;   // P1-9 人名槽门禁
    if (kind === "event" && !String(it.title || "").trim()) continue;
    if (kind === "event" && junkVerdict(String(it.title || ""))) continue;  // P1-9 标题结构垃圾
    const date = /^(\d{4})(-(\d{2}))?(-(\d{2}))?$/.test(String(it.date || "").trim()) ? String(it.date).trim() : "";
    out.push({
      kind,
      name: String(it.name || "").trim().slice(0, 40),
      relation: String(it.relation || "").trim().slice(0, 40),
      title: String(it.title || "").trim().slice(0, 80),
      date,
      quote: quote.slice(0, 300),
      note: String(it.note || "").trim().slice(0, 120),
      doc_id: src.id, doc_title: src.title, doc_category: src.category
    });
  }
  return out;
}

// 一轮约 40 条子请求，候选预检判一条 ≈4 次（1 次上游 + 1 行用量台账 + 1 次健康度 KV + 1 次结论写库）。
// 实测过两种偏科都不行：预检排在轮转里，前面几件"今天已做完"的事白吃 35 条，它每轮只能判 1–2 条，
// 积压三百多条要拖一天多；反过来让它吃满整轮，后面几件又永远轮不到。
// 所以两件事一起做：它每轮先跑（JOBS 里标 lead，不占游标格），但一轮只取「扣掉预留还装得下」的条数，
// 剩下的预算留给同一轮里别的事。判不完的部分留在 pinned_proposal 里，下一轮接着判。
const AUDIT_RESERVE = 16;   // 留给同一轮里别的事的子请求数（8 件各 1 次日锁读 + 1 行台账）
const AUDIT_COST = 4;       // 判一条大致花掉的子请求数（上游 1 + 台账 1 + 健康度 KV ≤1 + 结论写库 1）

async function jobProposalAudit(env, ctx, perTick = 10) {
  const left = ctx.budget_left ? ctx.budget_left() : 40;
  const take = Math.max(1, Math.min(perTick, Math.floor((left - AUDIT_RESERVE) / AUDIT_COST)));
  const rows = await env.DB.prepare(
    "SELECT id, fact_key, value, sources, evidence_json FROM pinned_proposal " +
    "WHERE status='pending' AND audit_json IS NULL ORDER BY id ASC LIMIT ?1"
  ).bind(take).all().then((r) => (r && r.results) || []).catch(() => []);
  let audited = 0, capped = 0, failed = 0, byRule = 0;
  for (const p of rows) {
    if (ctx.state.halted) { capped++; break; }   // 子请求预算用完：剩下的下一条都不判
    const r0 = await auditOneProposal(env, p, ctx.call);
    if (r0.ok && r0.by === "rule") { audited++; byRule++; continue; }
    if (r0.ok) { audited++; continue; }
    if (r0.code === "over_limit") capped++; else if (r0.code !== "skipped") failed++;
  }
  const status = audited ? "ok" : (capped || failed ? "partial" : "skipped");
  // budget_cut：这轮是"还有没判完的候选"就收手的（不是判完了）。预检本身每轮先跑、不占游标，
  // 这个标记主要给台账和面板看：它回答"为什么这轮只判了 6 条"——是预算切出来的量，不是模型挂了。
  return { status, calls: ctx.state.calls, rows: audited, budget_cut: capped > 0,
    detail: JSON.stringify({ scanned: rows.length, audited, failed, capped, by_rule: byRule }) };
}

// P2-2（2026-11-24）：单条候选预检抽成可复用函数。
// 谁在用：① 上面每日批处理（原样语义）；② src/memory-intake.js 的 Workflow
// 流水线与同步降级通道（必须同口径，否则同一候选被两条链判出两个结论）。
// callFn：ctx.call（每日批）或 null（走路由核直调）。返回：
//   { ok:true, by:"rule"|"model", verdict? } / { ok:false, code }
export async function auditOneProposal(env, rowOrId, callFn) {
  const row = typeof rowOrId === "object" && rowOrId !== null ? rowOrId
    : await env.DB.prepare("SELECT id, fact_key, value, sources, evidence_json FROM pinned_proposal WHERE id=?1")
      .bind(Number(rowOrId)).first().catch(() => null);
  if (!row) return { ok: false, code: "not_found" };
  // 结构上就能判死的先判掉：证件号／时间范围／纯地名／网名人设这四类用正则就能抓住，
  // 不配占用一次模型调用。省下的既是魔粒也是子请求。
  const j0 = junkVerdict(row.value);
  if (j0) {
    try {
      await env.DB.prepare("UPDATE pinned_proposal SET audit_json=?1 WHERE id=?2 AND status='pending' AND audit_json IS NULL")
        .bind(JSON.stringify(Object.assign({}, j0, { at: nowIso(), by: "rule" })), row.id).run();
      return { ok: true, by: "rule" };
    } catch { return { ok: false, code: "write_failed" }; }
  }
  let srcs = [];
  try { const j = JSON.parse(String(row.evidence_json || "[]")); if (Array.isArray(j)) srcs = j; } catch {}
  const call = callFn || (await import("./model-router.js")).callModel;
  const r = await call(env, {
    messages: [
      { role: "system", content: AUDIT_SYSTEM },
      { role: "user", content: JSON.stringify({
        候选事实: String(row.value || "").slice(0, 120),
        问法别名: String(row.fact_key || "").slice(0, 120),
        对照来源数: Number(row.sources || 0),
        来源: srcs.slice(0, 4).map((s) => ({ 类别: s.category || "", 标题: String(s.title || "").slice(0, 60) }))
      }) }
    ],
    maxTokens: 120, temperature: 0, timeoutMs: 15000, role: "small", task: "audit"
  });
  if (!r || !r.ok) return { ok: false, code: r && r.over_limit ? "over_limit" : "model_failed" };
  const v = auditVerdictFrom(r.text);
  if (!v) return { ok: false, code: "unparsed" };
  try {
    await env.DB.prepare("UPDATE pinned_proposal SET audit_json=?1 WHERE id=?2 AND status='pending' AND audit_json IS NULL")
      .bind(JSON.stringify({ ...v, at: nowIso() }), row.id).run();
    return { ok: true, by: "model", verdict: v.verdict };
  } catch { return { ok: false, code: "write_failed" }; }
}

// —— 任务 B：补全人生时间线。算已知年份锚点→找缺口→让模型写成好回答的提问 ——
// 硬约束（2026-11-16 修）：只问「本人出生后、且已满 10 岁」的年份；
// 年份必须真的在缺口清单里、且问题里带这个年份，模型自造的年份一律丢弃。
async function jobTimelineGaps(env, ctx, maxNew = 3) {
  const guard = "dq:gapsday:" + ctx.day;
  try { if (env.KV && await env.KV.get(guard)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"day_done"}' }; } catch {}
  const birth = await personaBirthYear(env);
  const max = beijingYear();
  if (!birth) {
    try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {}
    return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"no_birth"}' };
  }
  const known = new Set();
  const harvest = async (sql) => {
    const r = await env.DB.prepare(sql).all().catch(() => ({ results: [] }));
    (r.results || []).forEach((x) => {
      const m = String(x.t || "").match(/(19|20)\d{2}/g);
      // 出生前的年份多半是父母/家庭/别处的年份，不算进「你的人生锚点」
      if (m) m.forEach((y) => { const n = Number(y); if (n >= birth && n <= max) known.add(n); });
    });
  };
  await harvest("SELECT group_concat(content) t FROM documents WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND quality_state IN ('verified','canonical') AND " + catsIn(TIMELINE_CATS) + " AND " + titleSkipSql());
  await harvest("SELECT group_concat(value) t FROM pinned_facts WHERE active=1");
  const years = Array.from(known).sort((a, b) => a - b);
  if (years.length < 2) { try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {} return { status: "skipped", calls: 0, rows: 0, detail: '{"anchors":' + years.length + '}' }; }
  const present = new Set(years);
  const missing = [];
  // 10 岁以前没有可补的「人生经历」，不拿幼儿年份发问；当年还没过完，也不问。
  for (let y = birth + 10; y <= max - 1; y++) if (!present.has(y)) missing.push(y);
  // 问过的年份不再问
  const asked = await env.DB.prepare("SELECT hint FROM lifeos_gap WHERE kind='timeline'").all().catch(() => ({ results: [] }));
  const askedYears = new Set();
  (asked.results || []).forEach((g) => { const m = String(g.hint || "").match(/(19|20)\d{2}/g); if (m) m.forEach((y) => askedYears.add(Number(y))); });
  const fresh = missing.filter((y) => !askedYears.has(y));
  if (!fresh.length) { try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {} return { status: "skipped", calls: 0, rows: 0, detail: JSON.stringify({ missing: missing.length, fresh: 0 }) }; }
  const r = await ctx.call(env, {
    messages: [
      { role: "system", content: "你在帮一个成年人补全他的人生时间线。他出生年 birth_year、今年 now_year 已在输入里；anchors 是他已有记录的年份，missing 是可以问的缺口年份。" +
        "规则：1) 只能挑 missing 列表里的年份，绝不能自己编年份；2) 每题必须写出那个年份；3) 不要写年龄，也不要假设上大学/毕业/工作/结婚等具体节点——你不知道；只问那一年他在哪里、在做什么、和谁、印象最深的一件事；4) 口语、具体、好回答。" +
        "只输出 JSON 数组，每项 {\"year\":数字,\"question\":\"问题\"}，不要多余文字。" },
      { role: "user", content: JSON.stringify({ birth_year: birth, now_year: max, anchors: years.slice(0, 40), missing: fresh.slice(0, 40) }) }
    ],
    maxTokens: 400, temperature: 0.4, timeoutMs: 20000, role: "small", task: "extract"
  });
  if (!r || !r.ok) return { status: (r && r.over_limit) ? "partial" : "error", calls: ctx.state.calls, rows: 0, detail: "{}" };
  let made = 0, dropped = 0;
  for (const it of parseJsonArray(r.text)) {
    const year = Number(it && it.year), q = String((it && it.question) || "").trim().slice(0, 200);
    // 年份必须来自真实缺口，且问题里确实带这个年份；否则视为模型自造，直接丢。
    if (!q || !fresh.includes(year) || q.indexOf(String(year)) < 0) { dropped++; continue; }
    const dup = await env.DB.prepare("SELECT 1 FROM lifeos_gap WHERE kind='timeline' AND (hint=?1 OR question=?2) LIMIT 1").bind(String(year), q).first().catch(() => null);
    if (dup) continue;
    await env.DB.prepare("INSERT INTO lifeos_gap (kind,domain,question,hint,status,created_at) VALUES ('timeline',NULL,?1,?2,'pending',?3)")
      .bind(q, String(year), nowIso()).run();
    made++; if (made >= maxNew) break;
  }
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {}
  return { status: made ? "ok" : "skipped", calls: ctx.state.calls, rows: made,
    detail: JSON.stringify({ birth, missing: missing.length, fresh: fresh.length, made, dropped }) };
}

// —— 任务 C：以前随口说要做、却没下文的事，挑出来追问进度 ——
const OPENLOOP_RE = /(打算|准备|改天|下次|回头|有空|以后再|以后得|争取|考虑要|得去|要去|想去做|一定要)/;
async function jobFollowups(env, ctx, maxNew = 2) {
  const guard = "dq:folday:" + ctx.day;
  try { if (env.KV && await env.KV.get(guard)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"day_done"}' }; } catch {}
  const rows = await env.DB.prepare("SELECT content FROM chat_logs WHERE role='user' ORDER BY id DESC LIMIT 100").all().catch(() => ({ results: [] }));
  const cands = (rows.results || []).map((r) => String(r.content || "").trim()).filter((t) => t.length >= 4 && t.length <= 60 && OPENLOOP_RE.test(t));
  const asked = await env.DB.prepare("SELECT hint FROM lifeos_gap WHERE kind='followup'").all().catch(() => ({ results: [] }));
  const askedSet = new Set((asked.results || []).map((a) => a.hint));
  const fresh = cands.filter((t) => !askedSet.has(t)).slice(0, 10);
  if (!fresh.length) { try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {} return { status: "skipped", calls: 0, rows: 0, detail: '{"cands":0}' }; }
  const r = await ctx.call(env, {
    messages: [
      { role: "system", content: "下面是这个人以前随口说过、可能没下文的话。挑出最多 2 件「确实像待办、值得追问进度」的，各写成一句自然的中文问句（问后来做没做）。只输出 JSON 数组，每项 {\"from\":\"原话\",\"question\":\"问句\"}；都不像待办就输出 []。" },
      { role: "user", content: JSON.stringify(fresh) }
    ],
    maxTokens: 300, temperature: 0.3, timeoutMs: 18000, role: "small", task: "extract"
  });
  if (!r || !r.ok) return { status: (r && r.over_limit) ? "partial" : "error", calls: ctx.state.calls, rows: 0, detail: "{}" };
  let made = 0;
  for (const it of parseJsonArray(r.text)) {
    const from = String((it && it.from) || "").slice(0, 80), q = String((it && it.question) || "").trim().slice(0, 200);
    if (!q) continue;
    const dup = await env.DB.prepare("SELECT 1 FROM lifeos_gap WHERE kind='followup' AND (hint=?1 OR question=?2) LIMIT 1").bind(from, q).first().catch(() => null);
    if (dup) continue;
    await env.DB.prepare("INSERT INTO lifeos_gap (kind,domain,question,hint,status,created_at) VALUES ('followup',NULL,?1,?2,'pending',?3)")
      .bind(q, from, nowIso()).run();
    made++; if (made >= maxNew) break;
  }
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {}
  return { status: made ? "ok" : "skipped", calls: ctx.state.calls, rows: made, detail: JSON.stringify({ cands: fresh.length, made }) };
}

// —— 任务 D：模型写的「本周回顾」（叙事），一周只生成一次。
// 2026-11-26：以前写 kind='weekly'，和纯 SQL 的「本周对照卡」抢同一个通道
// （weeklyLatest 只认 weekly，谁最后插谁赢，互相顶掉）。现独立成 weekly_recap：
// 对照卡负责弹窗（数字），回顾负责推送与「复盘/建议」问答（叙事）。 ——
async function jobWeeklyRecap(env, ctx) {
  const wk = isoWeekStart();
  const guard = "dq:weekly:" + wk;
  try { if (env.KV && await env.KV.get(guard)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"week_done"}' }; } catch {}
  const rows = await env.DB.prepare(
    "SELECT role, content FROM chat_logs WHERE created_at >= datetime('now','-7 days') ORDER BY id DESC LIMIT 200"
  ).all().catch(() => ({ results: [] }));
  const mine = (rows.results || []).filter((r) => r.role === "user").map((r) => String(r.content || "").trim()).filter(Boolean);
  if (mine.length < 3) { try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 900000 }); } catch {} return { status: "skipped", calls: 0, rows: 0, detail: '{"lines":' + mine.length + '}' }; }
  const r = await ctx.call(env, {
    messages: [
      { role: "system", content: "用中文把这个人过去一周记下的话汇总成一份简短回顾。只输出 JSON：{\"summary\":\"两三句话，≤90字\",\"bullets\":[\"≤3条，每条一件具体事\"],\"watch\":\"值得留意或该跟进的一件事，没有就空串\"}。只依据给的句子，不编造。" },
      { role: "user", content: JSON.stringify(mine.slice(0, 80)) }
    ],
    maxTokens: 500, temperature: 0.3, timeoutMs: 20000, role: "small", task: "batch_summary"
  });
  if (!r || !r.ok) return { status: (r && r.over_limit) ? "partial" : "error", calls: ctx.state.calls, rows: 0, detail: "{}" };
  const j = parseJsonObject(r.text) || {};
  const body = [j.summary, (j.bullets || []).map((b) => "· " + b).join("\n"), j.watch ? ("要留意：" + j.watch) : ""].filter(Boolean).join("\n").slice(0, 2000);
  if (!body) return { status: "skipped", calls: ctx.state.calls, rows: 0, detail: '{"reason":"empty"}' };
  await env.DB.prepare("INSERT INTO insight_cards (kind,title,body,evidence,created_at) VALUES ('weekly_recap',?1,?2,'chat_logs 近 7 天（模型叙事回顾）',?3)")
    .bind("本周回顾", body, nowIso()).run();
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 900000 }); } catch {}
  // P1-3 推送：周报生成后提醒（weekly_report 场景 20h 节流 + 日封顶，绝不阻断批处理）
  try { await pushNotify(env, { scenario: "weekly_report", title: "本周回顾已生成", body: String(j.summary || "").slice(0, 120) || "这周的事已经汇总好，点开看一眼。", url: "/m#insights", tag: "weekly" }); } catch { /* 预算/网络问题都吞掉 */ }
  return { status: "ok", calls: ctx.state.calls, rows: 1, detail: '{"lines":' + mine.length + '}' };
}

// —— X-001（2026-12-05）：认知档案夜间兜底重建 ——
// 主触发是小抄写动作（kit 里同步重建）；这条只兜两种漏网：
//   ① 写时重建恰好失败（D1 抖动）留下的旧版；② 7 天没动过小抄但档案被人工更正过。
// 0 模型调用；rebuildCognitionDoc 内容不变时跳过写入（unchanged），绝不空写。
async function jobCognitionDoc(env, ctx) {
  // 每 10 分钟都会带这份名单，日锁让兜底重建一天只干一次（主触发在小抄写路径）。
  const guard = "dq:cognition:" + ctx.day;
  try { if (env.KV && await env.KV.get(guard)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"day_done"}' }; } catch {}
  const r = await rebuildCognitionDoc(env);
  if (!r || !r.ok) return { status: "error", calls: 0, rows: 0, detail: JSON.stringify(r || {}).slice(0, 160) };
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 90000 }); } catch {}
  if (r.unchanged) return { status: "ok", calls: 0, rows: 0, detail: '{"reason":"unchanged"}' };
  return { status: "ok", calls: 0, rows: 1, detail: '{"items":' + (r.items || 0) + ',"created":' + !!r.created + "}" };
}

// —— X-003（2026-12-05）：月度总结（叙事），一月一次 ——
// 照 weekly_recap 的范式（带依据、宁可少写、免费链、KV 月锁）：
// 输入=上月用户原话（chat_logs user 行，与日常记录同源）；
// 产出=documents 里「月度总结/YYYY-MM.md」一份连续档案（logical_key 幂等）。
// 只在每月 1~5 号的 06:00 大预算批尝试；当月不算（数据没合拢）。
const MONTH_RECAP_SYS = [
  "你在给一个人写他上一个月的个人月度总结。输入是他这个月亲口记下的话（原话片段）。",
  "只输出一个 JSON 对象，不要代码块、不要解释：",
  '{"summary":"两三句话，≤110字，写这个月真正发生了什么","bullets":["3~6条，每条一个月内的具体事件或变化，带日子就写日子"],"mood":"从原话里看得出的状态基调，看不出一句话就写 说不准","watch":"值得下月留意或跟进的一件事，没有就空串"}',
  "红线：只依据给的原话，不编造、不推测没发生的事；原话少就少写（bullets 可以只有 1 条）；",
  "不做医学/心理诊断，不评判人品；涉及具体数字和人名照抄原话，不改写。"
].join("\n");

function prevMonth(nowMs) {
  const d = new Date(Number(nowMs) + 8 * 3600000); // 北京时间
  const y = d.getUTCFullYear(), m = d.getUTCMonth(); // m: 0-based，当前月
  const py = m === 0 ? y - 1 : y, pm = m === 0 ? 12 : m; // 上月
  return { ym: py + "-" + String(pm).padStart(2, "0"), y: py, m: pm };
}

export async function buildMonthRecap(env, ctx, opts = {}) {
  const now = Number(opts.now) || Date.now();
  const bjDay = new Date(now + 8 * 3600000).getUTCDate();
  if (opts.force !== true && bjDay > 5) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"not_month_start"}' };
  const { ym, y, m } = prevMonth(now);
  const guard = "dq:monthrecap:" + ym;
  try { if (env.KV && await env.KV.get(guard)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"month_done"}' }; } catch {}
  const start = y + "-" + String(m).padStart(2, "0") + "-01 00:00:00";
  const endUtc = (m === 12 ? (y + 1) + "-01-01" : y + "-" + String(m + 1).padStart(2, "0") + "-01") + " 00:00:00";
  // chat_logs.created_at 是 UTC datetime：取「上月 1 号(北京) 前 8h ~ 本月 1 号(北京) 前 8h」。
  // 用 substr 截日期近似（±1 天误差可接受，叙事场景不卡精度）。
  const rows = await env.DB.prepare(
    "SELECT content FROM chat_logs WHERE role='user' AND created_at >= datetime(?1,'-8 hours') " +
    "AND created_at < datetime(?2,'-8 hours') ORDER BY id LIMIT 400"
  ).bind(start, endUtc).all().catch(() => ({ results: [] }));
  const lines = (rows.results || []).map((x) => String(x.content || "").trim()).filter(Boolean);
  if (lines.length < 5) {
    // 上月几乎没记：也留一行档，说明没素材（档案要诚实，不能凭空跳过让月度断档无痕）
    const body = "# " + ym + " 月度总结\n\n这个月记录太少（" + lines.length + " 条原话），没有可总结的内容。";
    await writeMonthDoc(env, ym, body);
    try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 40 * 86400 }); } catch {}
    return { status: "ok", calls: 0, rows: 1, detail: '{"reason":"thin","lines":' + lines.length + "}" };
  }
  const r = await ctx.call(env, {
    messages: [
      { role: "system", content: MONTH_RECAP_SYS },
      { role: "user", content: "【" + ym + " 的原话（共 " + lines.length + " 条，可能截断）】\n" +
        JSON.stringify(lines.slice(0, 120)) }
    ],
    maxTokens: 700, temperature: 0.3, timeoutMs: 25000, role: "small", task: "batch_summary"
  });
  if (!r || !r.ok) return { status: (r && r.over_limit) ? "partial" : "error", calls: ctx.state.calls, rows: 0, detail: "{}" };
  const j = parseJsonObject(r.text) || {};
  const bits = [j.summary, (j.bullets || []).map((b) => "- " + String(b).trim()).join("\n"),
    j.mood ? ("基调：" + String(j.mood).trim()) : "", j.watch ? ("要留意：" + String(j.watch).trim()) : ""];
  const body = "# " + ym + " 月度总结\n\n" + bits.filter(Boolean).join("\n").slice(0, 3000) +
    "\n\n---\n依据：" + ym + " 全月 " + lines.length + " 条原话记录（chat_logs）。\n";
  const w = await writeMonthDoc(env, ym, body);
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 40 * 86400 }); } catch {}
  return { status: "ok", calls: ctx.state.calls, rows: 1, detail: '{"ym":"' + ym + '","lines":' + lines.length + ',"doc":' + JSON.stringify(w && w.doc_id || "") + "}" };
}

async function writeMonthDoc(env, ym, body) {
  const logical = "月度总结|" + ym;
  const now = new Date().toISOString();
  const old = await env.DB.prepare("SELECT doc_id FROM documents WHERE logical_key=?1 LIMIT 1").bind(logical).first();
  if (old && old.doc_id) {
    await env.DB.prepare("UPDATE documents SET title=?, content=?, body_bytes=?, updated=?, updated_at=? WHERE doc_id=?")
      .bind(ym + " 月度总结", body, new TextEncoder().encode(body).length, now, now, old.doc_id).run().catch(() => {});
    return { doc_id: old.doc_id, created: false };
  }
  const docId = "doc_monthrecap_" + ym.replace("-", "");
  await env.DB.prepare(
    "INSERT INTO documents (doc_id,path,title,category,sha256,body_md,body_bytes,created,updated,source," +
    "content,status,created_at,updated_at,logical_key,layer,authority,canonical,quality_state)" +
    " VALUES (?1,?2,?3,'月度总结','','',?4,?5,?5,'daily_batch',?6,'active',?5,?5,?7,'derived','L2',1,'ok')"
  ).bind(docId, "月度总结/" + ym + ".md", ym + " 月度总结",
    new TextEncoder().encode(body).length, now, body, logical).run().catch(() => {});
  return { doc_id: docId, created: true };
}

async function jobMonthRecap(env, ctx) { return buildMonthRecap(env, ctx); }

// 断点游标：这一轮被预算打断后，下一轮从第几件**轮转 job** 接着跑。
//   ① 拦腰打断在某件还没干完的 job 里（它报了 budget_cut）：游标退回这一件，下一轮从它接着干。
//      以前一律"越过它"，于是每 10 分钟都要先白跑一遍前面那些"今天已完成"的 job
//      （实测一次 35 个子请求），真正有活的候选预检每轮只剩 5 的预算、只能判 1–2 条。
//   ② 账在 job 之间就满了（没进来新的 job）：从下一件开始就是对的。
//   ③ 整轮跑完没被打断：清零回到默认顺序。
// 退回不能没完没了：同一件连着退回 RESUME_MAX 轮后先让开一轮，免得一个长 job 把别的饿死。
// lead job（候选预检）不参与轮转、每轮先跑，所以也不会被游标退回。
// 返回 { cursor, stuck }：stuck 是"已经在同一件上退回几轮"，跟游标一起存在 KV 里（"3*2" = 下标 3、退回 2 轮）。
export const RESUME_MAX = 3;
export function nextCursor(off, executed, lastBudgetCut, halted, span, stuck) {
  if (!span || !halted) return { cursor: 0, stuck: 0 };
  const back = lastBudgetCut ? 1 : 0;
  let cursor = (off + Math.max(0, executed - back)) % span;
  // 退回目标又被打断：计数 +1；换了新的退回目标：从 1 起算（第一次退回也算 1）
  let nextStuck = back ? (cursor === off ? (Number(stuck) || 0) + 1 : 1) : 0;
  if (nextStuck > RESUME_MAX) { cursor = (off + Math.max(0, executed)) % span; nextStuck = 0; }
  return { cursor, stuck: nextStuck };
}

export function cursorValue(cursor, stuck) {
  return stuck > 0 ? cursor + "*" + stuck : String(cursor);
}

export function parseCursor(raw) {
  const parts = String(raw == null ? "" : raw).split("*");
  return { cursor: Math.max(0, Number(parts[0]) || 0), stuck: Math.max(0, Number(parts[1]) || 0) };
}

// 任务：当天综合（2026-11-19）。
// 把「今天记的事 + 想法 + 手表睡眠/步数」放在一起，出一份只带依据的 1–3 条结论。
// 21:00（北京）以后自动跑一次；手动触发可强制。产出只进 documents 的派生层（category=综合），
// 不改任何原话；第二天对话会自动带上（records.recentLifeBlock）。
async function jobSynthesis(env, ctx) {
  // 节流 10 分钟，避免每轮都算；是否要重算看「今天有没有新记录」。
  const throttleKey = "dq:synthesis:try:" + ctx.day;
  try { if (env.KV && !ctx.force && await env.KV.get(throttleKey)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"throttled"}' }; } catch {}
  const bjHour = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours();
  if (!ctx.force && bjHour < 21) {
    return { status: "skipped", calls: 0, rows: 0, detail: JSON.stringify({ reason: "wait_evening", bj_hour: bjHour }) };
  }
  try { if (env.KV && !ctx.force) await env.KV.put(throttleKey, nowIso(), { expirationTtl: 600 }); } catch {}
  // 已经不新了就别重跑：综合的 updated_at 晚于今天最后一条记录/想法，就跳过。
  try {
    const newestRec = await env.DB.prepare(
      "SELECT MAX(created_at) AS m FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
      "AND content LIKE ?1"
    ).bind("%记录时间：" + ctx.day + "%").first();
    const newestIdea = await env.DB.prepare(
      "SELECT MAX(created_at) AS m FROM lifeos_idea WHERE record_date=?1 OR substr(created_at,1,10)=?1"
    ).bind(ctx.day).first();
    const syn = await env.DB.prepare(
      "SELECT updated_at FROM documents WHERE logical_key=?1 LIMIT 1"
    ).bind("综合|" + ctx.day).first();
    const newest = [newestRec && newestRec.m, newestIdea && newestIdea.m].filter(Boolean).sort().pop() || "";
    if (!ctx.force && syn && syn.updated_at && String(syn.updated_at) >= String(newest)) {
      return { status: "skipped", calls: 0, rows: 0, detail: JSON.stringify({ reason: "up_to_date" }) };
    }
  } catch { /* 查不到新旧就照常重算 */ }
  const out = await buildDailySynthesis(env, { day: ctx.day, call: ctx.call });
  return {
    status: out.ok ? "ok" : "error",
    calls: 1, rows: out.ok && !out.skipped ? 1 : 0,
    detail: JSON.stringify({ skipped: out.skipped || null, source: out.source || null, points: (out.points || []).length, records: out.records || 0, ideas: out.ideas || 0 }).slice(0, 400)
  };
}

// 任务：人名等价学习刷新（P1-6 / P1-10 整名对）。扫 doc_corrections 新更正→lifeos_name_pair；
// 源名与目标都是档案真人的更正直接拒绝学习（束磊≠王磊，Owner 点名的逻辑红线）。
// KV 游标只扫新行，重复执行不虚增 hits；0 次模型调用，纯 SQL。
async function jobNameEquiv(env, ctx) {
  let afterId = 0;
  try {
    const st = env.KV ? await env.KV.get("dq:name-equiv:cursor", "json") : null;
    if (st && Number.isFinite(Number(st.after_id))) afterId = Number(st.after_id);
  } catch {}
  const r = await refreshNameEquiv(env, { limit: 300, afterId });
  try { if (env.KV) await env.KV.put("dq:name-equiv:cursor", JSON.stringify({ after_id: r.max_id, at: ctx.day })); } catch {}
  return {
    status: r.ok ? "ok" : "error", calls: 0, rows: r.learned,
    detail: JSON.stringify({ scanned: r.scanned, learned: r.learned, after_id: afterId, max_id: r.max_id })
  };
}

const JOBS = [
  // 攒下来的候选预检是这几天的正事，排在轮转外面每轮先跑：
  // 放进轮转时它每轮只能捡前面剩下的零头（实测 1–2 条），三百多条要拖一天多。
  { name: "proposal_audit", run: jobProposalAudit, lead: true },
  { name: "insights", run: jobInsights },
  { name: "proposals", run: jobPinnedProposals },
  { name: "gaps", run: jobTimelineGaps },
  { name: "followups", run: jobFollowups },
  { name: "weekly_recap", run: jobWeeklyRecap },
  { name: "record_extract", run: jobRecordExtract },
  { name: "name_equiv", run: jobNameEquiv },
  { name: "intent_hardening", run: jobIntentHardening },
  { name: "doc_digest", run: jobDocDigest },
  { name: "synthesis", run: jobSynthesis },
  // P3 主动访谈：重算 lifeos_gap 四因子 priority（信息价值×缺口重要性×可回答性×当前相关性），
  // 0 模型调用纯 SQL；回答处理走 interview/answer 端点（先存原话）。
  { name: "interview_refresh", run: jobInterviewRefresh },
  // X-001：认知档案夜间兜底重建（0 模型调用）；X-003：月初才干的月度总结（免费链 1 次）。
  { name: "cognition_doc", run: jobCognitionDoc },
  { name: "month_recap", run: jobMonthRecap },
];

// 访谈 priority 刷新：懒加载避免顶部引入 interview→recall-gaps 依赖链拖累批处理加载。
// 日锁一天一次就够（priority 是缓变量，10 分钟级重算没有意义还吃子请求）。
async function jobInterviewRefresh(env, ctx) {
  const guardKey = "dq:interview-refresh:" + ctx.day;
  try {
    if (!ctx.force && env.KV && await env.KV.get(guardKey)) return { status: "skipped", calls: 0, rows: 0, detail: '{"reason":"today_done"}' };
  } catch {}
  const { refreshInterviewPriority } = await import("./interview.js");
  const r = await refreshInterviewPriority(env, { now: Date.now() });
  try { if (env.KV) await env.KV.put(guardKey, nowIso(), { expirationTtl: 60 * 60 * 26 }); } catch {}
  return {
    status: r.ok ? "ok" : "error", calls: 0, rows: r.touched || 0,
    detail: JSON.stringify({ scanned: r.scanned, touched: r.touched })
  };
}

// 跑一轮。opts.force 绕过「今天已自动跑过」的 KV 锁；opts.jobs 限定子集（单测/手动）。
export async function runDailyBatch(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const now = Number(opts.now) || Date.now();
  const day = beijingDate(now);
  const maxCalls = Math.max(0, Number(
    opts.budget != null ? opts.budget : (env.DAILY_BATCH_MAX_CALLS || 80)
  ));

  // 每个 job 自带「今天是否已做过」的判断（insights 用 KV 日锁、record_extract 用 extracted 标记、
  // doc_digest 用 KV 摘要键），所以这里不再用一次性 day 锁挡住整批——否则每 10 分钟的增量抽取会被误跳过。
  const maxSubrequests = Math.max(6, Number(
    opts.maxSubrequests != null ? opts.maxSubrequests : (env.DAILY_BATCH_MAX_SUBREQUESTS || 40)
  ));
  const state = { calls: 0, attempts: 0, subreq: 0, by_provider: {}, chain_capped: 0, halted: null };
  const call = makeFreeCaller(env, state, maxCalls, maxSubrequests);
  // job 里所有 D1/KV 调用都走这份带账的 env：超预算立刻抛 subrequest_budget 收手，
  // 而不是等 Cloudflare 把整个请求打成 "Too many subrequests"（那种失败在台账里长得和"模型全挂"一模一样）。
  const ctxEnv = trackBudget(env, state, maxSubrequests);
  const runJobs = JOBS.filter((j) => !opts.jobs || opts.jobs.includes(j.name));
  // lead job 不参与轮转：它每轮先跑（候选预检就是这件——积压三百多条，
  // 放进轮转里它每轮只能捡前面剩下的零头，判完要一天多）。游标只描述"轮转队列走到第几件"。
  const leads = runJobs.filter((j) => j.lead);
  const rotating = runJobs.filter((j) => !j.lead);

  // 公平轮转：一次请求的 subrequest 预算只够跑两三件事。如果每次都从数组头开始，
  // 排在后面的 job 可能永远轮不到（今天就是这样：record_extract 之前先跑的事把预算吃满）。
  // KV 游标记下"上次跑到第几件"，这一轮从那儿接着数；一整轮跑完没被打断就清零。
  const cursorKey = "dq:batch:cursor";
  let cursor = 0, stuck = 0;
  try { if (env.KV) ({ cursor, stuck } = parseCursor(await env.KV.get(cursorKey))); } catch {}
  const span = rotating.length;
  const off = span ? cursor % span : 0;
  const ordered = leads.concat(off ? rotating.slice(off).concat(rotating.slice(0, off)) : rotating);

  const results = [];
  let executed = 0;
  let rotExecuted = 0;
  // 轮转队列里最后一件 job 是不是「干到一半被预算拦住」（它自己如实报了 budget_cut）
  let lastBudgetCut = false;
  for (const j of ordered) {
    // 账已经记满就别再开新 job：job 内部的每次 D1/KV 都被 ctxEnv 记着，
    // 到点会自己抛 subrequest_budget 收手，这里只负责不让下一个 job 再进来。
    if (state.subreq >= maxSubrequests) { state.halted = state.halted || "subrequest_budget"; break; }
    const started = nowIso();
    const before = state.calls;
    let row = { status: "error", calls: 0, rows: 0, detail: "", error: null };
    try {
      const out = await j.run(ctxEnv, { call, state, day, force: !!opts.force, budget_left: () => Math.max(0, maxSubrequests - state.subreq) });
      row = out;
    } catch (e) {
      row = { status: "error", calls: 0, rows: 0, detail: "", error: String(e).slice(0, 200) };
    }
    const calls = state.calls - before;
    // job 自己报的 budget_cut；或它的内部 D1/KV 被记账代理当场抛了 subrequest_budget（catch 成 error）。
    // 两种都是"这件还没干完"，下一轮要从它接着干，不能越过。lead job 每轮本来就先跑，不计进游标。
    if (!j.lead) {
      lastBudgetCut = !!row.budget_cut || (row.status === "error" && /subrequest_budget/.test(String(row.error || "")));
      rotExecuted++;
    }
    const job_id = newId();
    try {
      if (row.status === "skipped") {
        // 2026-12-04 P2：skipped 占流水 88%（实测 22,415 / 25,360 行）。
        // 它没有任何明细价值（calls=0、rows=0、detail 空），只需要计数。
        // 以前每 10 分钟给 14 个任务各插一行；现在只把汇总表那一行 +1，
        // 流水表里只留真正执行过的记录，顺带让「连续失败」告警不再被 skipped 淹没。
        await env.DB.prepare(
          "INSERT INTO lifeos_job_state " +
          "(job, day, last_status, last_started, last1, last2, last3, last_ok_day, " +
          " runs, skipped, ok_runs, ok_plus_done, errors, calls, rows_written, updated_at) " +
          "VALUES (?1,?2,'skipped','','','','','',1,1,0,0,0,0,0,?3) " +
          "ON CONFLICT(job) DO UPDATE SET " +
          "day = CASE WHEN lifeos_job_state.day = ?2 THEN lifeos_job_state.day ELSE ?2 END, " +
          "last_status = 'skipped', " +
          "runs = CASE WHEN lifeos_job_state.day = ?2 THEN lifeos_job_state.runs + 1 ELSE 1 END, " +
          "skipped = CASE WHEN lifeos_job_state.day = ?2 THEN lifeos_job_state.skipped + 1 ELSE 1 END, " +
          "updated_at = ?3"
        ).bind(j.name, day, nowIso()).run();
      } else {
        await env.DB.prepare(
          "INSERT INTO lifeos_daily_job (job_id, day, job, status, calls, rows_written, detail, error, started_at, finished_at, created_at) " +
          "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)"
        ).bind(job_id, day, j.name, row.status, calls, row.rows || 0, row.detail || "", row.error || null, started, nowIso()).run();
      }
    } catch (e) {
      row.error = (row.error ? row.error + "; " : "") + "write_job:" + String(e).slice(0, 120);
    }
    results.push({ job: j.name, status: row.status, calls, rows: row.rows || 0, detail: row.detail });
    executed++;
    state.subreq += 1;   // 上面这条 job 台账写
  }

  const halted = state.halted || null;
  try {
    if (env.KV) {
      await env.KV.put("dq:day:" + day, JSON.stringify({ at: nowIso(), calls: state.calls }));
      // 被预算打断：下次从断点接着轮；整轮跑完：清零回到默认顺序。
      // 断点的两种口径见 nextCursor() 上面的注释（拦腰打断要退回那一件重干）。
      // 游标只数轮转队列，lead job（每轮先跑的预检）不占它的格。
      const nxt = nextCursor(off, rotExecuted, lastBudgetCut, halted, span, stuck);
      await env.KV.put(cursorKey, cursorValue(nxt.cursor, nxt.stuck), { expirationTtl: 86400 });
      // 面板要能回答"上一轮为什么没跑完"：这轮的状态单独存一份，不进 D1、不占写额度
      await env.KV.put("dq:batch:last", JSON.stringify({
        at: nowIso(), jobs_run: executed, jobs_skipped: runJobs.length - executed,
        calls: state.calls, attempts: state.attempts, subreq: state.subreq, cap: maxSubrequests,
        halted, chain_capped: state.chain_capped
      }), { expirationTtl: 86400 });
    }
  } catch {}
  return {
    ok: true, day, calls: state.calls, attempts: state.attempts, by_provider: state.by_provider,
    chain_capped: state.chain_capped, subrequest_budget: maxSubrequests, subrequest_est: state.subreq,
    halted, jobs_skipped: span - executed, results
  };
}

// 「每日额度」视图：额度看板 + 今天跑了什么 + 今天产出的两张洞察。
// U-052：今天（北京时间 0 点起）的模型调用窗口。
// ts 是 UTC ISO，北京 0 点 = UTC 前一天 16:00，所以窗口起点 = day 的 UTC 00:00 再减 8 小时。
// 一眼卡和每日额度弹窗共用这一套窗口，保证两处数字同源。
function todayWindow(day) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? String(day) : beijingDate(Date.now());
  return {
    day: d,
    from: new Date(Date.parse(d + "T00:00:00Z") - 8 * 3600 * 1000).toISOString(),
    to: new Date(Date.parse(d + "T00:00:00Z") + 24 * 3600 * 1000 - 8 * 3600 * 1000).toISOString()
  };
}

export async function todayModelCalls(env, day) {
  if (!env || !env.DB) return 0;
  const w = todayWindow(day);
  try {
    const r = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM lifeos_ai_usage WHERE ts >= ?1 AND ts < ?2"
    ).bind(w.from, w.to).first();
    return Number((r && r.n) || 0);
  } catch { return 0; }
}

// 今天每个模型各自的调用次数（按 provider + model 精确聚合）。
// Workers AI 三个模型共用一个池，但在 usage 表里是三个不同的 model 名，
// 所以逐模型列的时候必须按 model 拆开，不能按 provider 混成一个数。
export async function todayCallsByModel(env, day) {
  if (!env || !env.DB) return [];
  const w = todayWindow(day);
  try {
    const r = await env.DB.prepare(
      "SELECT provider, model, COUNT(*) AS calls FROM lifeos_ai_usage " +
      "WHERE ts >= ?1 AND ts < ?2 GROUP BY provider, model"
    ).bind(w.from, w.to).all();
    return (r && r.results) || [];
  } catch { return []; }
}

// 额度/每日看板：整页数据走快照（2026-12-03 U-064）。
// 以前每次打开弹窗都把 48 小时 usage 明细重算一遍 + 4 条 daily_job 聚合 + 3 次 COUNT，
// 点得越勤 D1 烧得越快。现在 2 小时算一次，其余时间读 1 行快照。
// 为什么是 2 小时：Owner 明确「额度不需要实时，上午/下午/晚上各更新一次就够」。
const DAILY_SNAPSHOT_TTL_S = 7200;

export async function dailyOverview(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const now = Number(opts.now) || Date.now();
  const day = beijingDate(now);
  const snapKey = "daily:" + day + (opts.now ? ":h" : "");
  return getOrBuild(env, snapKey, DAILY_SNAPSHOT_TTL_S,
    () => dailyOverviewUncached(env, now, day), now);
}

async function dailyOverviewUncached(env, now, day) {
  let plan = { models: [], recommendations: [], summary: "", time_slots: [] };
  try { plan = await buildFreeQuotaPlan(env, now); } catch {}
  const jobs = await env.DB.prepare(
    "SELECT job, status, calls, rows_written, detail, error, started_at, finished_at " +
    "FROM lifeos_daily_job WHERE day=?1 ORDER BY started_at DESC LIMIT 40"
  ).bind(day).all().then((r) => (r && r.results) || []).catch(() => []);

  // 全天汇总必须走 SQL 聚合，不能用上面的 LIMIT 40：今天跑几百行时最近 40 行恰好全是
  // skipped，会把 calls 误报成 0（2026-11-17 实测 528 行、最近 40 行全 skip 的坑）。
  const dayAgg = await env.DB.prepare(
    // 0062：从每任务一行的汇总表求和，不再扫当天上千行流水。
    "SELECT SUM(runs) AS runs, COALESCE(SUM(calls),0) AS calls, COALESCE(SUM(rows_written),0) AS rows, " +
    "COALESCE(SUM(ok_runs),0) AS ok_runs, COALESCE(SUM(skipped),0) AS skipped_runs " +
    "FROM lifeos_job_state WHERE day=?1"
  ).bind(day).first().catch(() => null);
  // 每个 job 今天的战绩（去重汇总），给看板「昨天/今天榨额度都干了什么」用。
  const jobSummary = await env.DB.prepare(
    // 0062：同上，读汇总表；字段语义与原来逐行聚合完全一致。
    "SELECT job, runs, ok_runs, skipped AS skipped_runs, " +
    "COALESCE(calls,0) AS calls, COALESCE(rows_written,0) AS rows " +
    "FROM lifeos_job_state WHERE day=?1 ORDER BY calls DESC"
  ).bind(day).all().then((r) => (r && r.results) || []).catch(() => []);

  const insights = {};
  // weekly_recap = 模型叙事「本周回顾」（2026-11-26 起独立通道，不再顶掉对照卡）
  for (const k of ["weekly", "weekly_recap", "health"]) {
    try {
      const c = await env.DB.prepare(
        "SELECT title, body, created_at FROM insight_cards WHERE kind=?1 ORDER BY id DESC LIMIT 1"
      ).bind(k).first();
      if (c) insights[k] = c;
    } catch {}
  }

  const totals = {
    calls: Number(dayAgg && dayAgg.calls || 0),
    rows: Number(dayAgg && dayAgg.rows || 0),
    runs: Number(dayAgg && dayAgg.runs || jobs.length),
    ok_runs: Number(dayAgg && dayAgg.ok_runs || 0),
    skipped_runs: Number(dayAgg && dayAgg.skipped_runs || 0)
  };
  const at_cap = (plan.models || []).filter((m) => m.state === "limited" || m.state === "exhausted").length;

  // 榨干进度：按「同单位 + 同池子」分组，共享池上限只算一次。
  // 以前这里把 次 / neurons / USD 等值 直接加总成一条进度，数字没有意义，已废弃。
  const capped = (plan.models || []).filter((m) => m.limit);
  const drain = {
    groups: groupQuotaPools(plan.models || []),
    pools: capped.map((m) => ({
      display: m.display, used: m.used, limit: m.limit, unit: m.limit_unit || "次",
      // 剩余：官方读了余额/用量的通道（魔搭、OpenRouter）用官方那个数，其余按 limit-used 算。
      remaining: Number.isFinite(Number(m.remaining)) ? Number(m.remaining) : Math.max(0, m.limit - m.used),
      reset: m.reset_text || "",
      used_source: m.used_source || "ledger",
      official_remaining: m.official_remaining ?? null,
      // 「已用」里有多少次是估算 token 撑起来的：按 neurons/points 计的池子必须能说这一句
      estimated_calls: m.used_estimated_calls || 0,
      failed_not_counted: m.failed_calls_not_counted || 0
    })),
    pools_at_cap: at_cap
  };

  const pendingProposals = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending'").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);
  // 预检进度：450 条不是一轮判得完的，面板必须写"判了多少 / 还剩多少"，不能说"已预检"了事。
  const proposalsAudited = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending' AND audit_json IS NOT NULL").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);
  const proposalsAdopt = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending' AND json_extract(audit_json,'$.verdict')='adopt'").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);
  const pendingGaps = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lifeos_gap WHERE status='pending'").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);

  let intent = null;
  try { intent = env.KV ? await env.KV.get("dq:intent:" + day, "json") : null; } catch {}
  // 上一轮批量跑到哪、为什么没跑完：面板要能回答"是不是又被打断了"。
  let batchLast = null;
  try { batchLast = env.KV ? await env.KV.get("dq:batch:last", "json") : null; } catch {}
  // 夜间五段活的产出：原先只写 KV，手机上看不见＝跑了等于没跑。
  // 这里只回"建议"，不含任何已生效的改动；小抄与候选状态一律要他自己点。
  let drainFindings = null;
  try {
    if (env.KV) {
      const [fh, pm, im, nc, ev] = await Promise.all([
        env.KV.get("dq:fact-health:" + day, "json"),
        env.KV.get("dq:prop-merge:" + day, "json"),
        env.KV.get("dq:intent-ms:" + day, "json"),
        env.KV.get(NARRATIVE_CURSOR, "json"),
        env.KV.get(DERIVED_LOCK + "narrative:" + day, "json")
      ]);
      if (fh || pm || im || nc) {
        drainFindings = {
          day,
          fact_health: fh && Array.isArray(fh.findings) ? { n: fh.findings.length, findings: fh.findings.slice(0, 12) } : null,
          prop_merge: pm && Array.isArray(pm.groups) ? { n: pm.groups.length, groups: pm.groups.slice(0, 10) } : null,
          intent_ms: im || null,
          narrative: { cursor: Number((nc && nc.i) || 0), topics: NARRATIVE_TOPICS.length, done: !!(ev && ev.done) }
        };
      }
    }
  } catch {}

  // 模型调用顺序：直接用 Router 的真实链（FREE_CHAIN），而不是额度计划的质量排序。
  // 这样看板展示的才和"实际先调谁"一致；额度数字从 plan.models 按 key 对应补上。
  let modelOrder = [];
  let drainOrder = [];
  let coolingMap = {};
  try {
    // 带 KV 覆盖后的顺序：面板显示必须等于实际先调谁，不能显示代码默认序。
    const rs = routerStatus(env, await getFreeOrder(env), await readCooldowns(env));
    coolingMap = rs.cooling || {};
    const quotaByKey = {};
    for (const m of (plan.models || [])) quotaByKey[m.key] = m;
    modelOrder = (rs.order || []).filter((x) => x.tier === "free").map((x, i) => {
      const q = quotaByKey[x.key] || {};
      // 本机网关额度由桌面客户端管理、网关读不到精确数字，别显示误导性的"按分钟限流"。
      const local = x.provider === "workbuddy" || x.provider === "qwen_gw";
      const cooling = Number(x.cooling_until) || 0;
      let st = local
        ? (x.configured ? "额度由电脑客户端管理" : "未连接，需电脑开机开网关")
        : (q.state_text || (x.configured ? "可用" : "未配置"));
      let rt = local ? "" : (q.reset_text || "");
      // rate_only 的"按分钟限流"被"无日额度，按分钟限流"包含时，只留全的那句，别在一行里说两遍。
      if (rt && st && rt.indexOf(st) >= 0) { st = rt; rt = ""; }
      // 冷却中的通道要说清"现在为什么不是它先答"：给截止时刻，不给一句模糊的"不可用"。
      if (cooling > Date.now()) {
        const d = new Date(cooling + 8 * 3600 * 1000);
        st = "冷却至 " + d.toISOString().slice(11, 16) + "（最近一次 429/故障）";
        rt = "到点自动回到队首，不用手动改";
      }
      return {
        key: x.key, display: x.label || x.model, provider: x.provider, model: x.model,
        configured: !!x.configured, rank: i + 1,
        // 岗位（TASK_ROUTES 反查）：面板"准备干什么"一栏的数据源
        tasks_planned: tasksForModel(x.key),
        used: q.used ?? null, limit: q.limit ?? null, limit_unit: q.limit_unit || "次",
        // U-062④：明细「回答顺序」行也要按额度页口径报剩余（共池/余额/$），带上单位与池归属。
        used_unit: q.used_unit || "次", shared_group: q.shared_group || null,
        used_source_text: q.used_source_text || "",
        official_remaining: q.official_remaining ?? null,
        state: q.state || (x.configured ? "ok" : "unconfigured"),
        state_text: st,
        reset_text: rt,
        cooling_until: cooling > Date.now() ? new Date(cooling).toISOString() : null
      };
    });
    // 批量（榨额度）顺序单列：它不跟面板 ↑↓ 走。_owner 准则——本机网关日常第一、批量垫底。
    // 面板把两条顺序都写出来，免得"我明明把魔搭挪到最后了，批量怎么还在用它"的误会。
    drainOrder = (rs.drain_order || []).map((key, i) => {
      const x = (rs.order || []).find((o) => o.key === key) || {};
      const q = quotaByKey[key] || {};
      const isLocal = x.provider === "workbuddy" || x.provider === "qwen_gw";
      return {
        key, rank: i + 1,
        display: x.label || key,
        configured: !!x.configured,
        used: q.used ?? null, limit: q.limit ?? null, limit_unit: q.limit_unit || "次",
        // U-062④：明细行要按额度页口径讲人话（次 / neurons 折算 / $），得拿到单位。
        used_unit: q.used_unit || "次", quota_kind: q.quota_kind || "", window_calls: q.window_calls ?? null,
        shared_group: q.shared_group || null,
        official_remaining: q.official_remaining ?? null,
        used_source: q.used_source || "ledger",
        state_text: isLocal ? "末位" : (q.state_text || "")
      };
    });
  } catch {}

  // 每个模型今天实际干了什么（Owner 2026-11-21：「那我就要看看每个模型都干了些什么，
  // 准备干些什么，以及剩余的额度情况」）。数据源是 lifeos_ai_usage 真实台账——
  // 绝不编数字：没调用的模型 tasks 为空，面板据此显示"今天还没派活"。
  // 岗位（tasksForModel）来自 TASK_ROUTES，是"计划"；台账是"事实"，两者并排显示。
  let modelActivity = [];
  try {
    const dayStartUtc = new Date(Date.parse(day + "T00:00:00+08:00")).toISOString();
    const ur = await env.DB.prepare(
      "SELECT provider, model, task, COUNT(*) AS calls, SUM(ok) AS ok_calls, " +
      "AVG(latency_ms) AS avg_ms, MAX(ts) AS last_ts " +
      "FROM lifeos_ai_usage WHERE ts >= ?1 GROUP BY provider, model, task ORDER BY calls DESC LIMIT 200"
    ).bind(dayStartUtc).all().then((r) => (r && r.results) || []).catch(() => []);
    // (provider,model) → key：所有链都注册进来。FREE_CHAIN 最后写，保证 zhipu-small
    // （SMALL 里的 key）与 zhipu-free（FREE 里的 key）同模型时统一归到 FREE key，
    // 面板顺序表（model_order）里才查得到它。
    const chanByPM = new Map();
    for (const c of GENERAL_CHAIN.concat(SMALL_CHAIN, PAID_CHAIN || [], FREE_CHAIN)) {
      chanByPM.set(c.provider + "|" + c.model, c.key);
    }
    const byKey = {};
    for (const u of ur) {
      const key = chanByPM.get(u.provider + "|" + u.model) || (u.provider + ":" + u.model);
      const g = byKey[key] || (byKey[key] = { key, provider: u.provider, model: u.model, calls: 0, ok: 0, tasks: [], last_ts: "" });
      const n = Number(u.calls || 0);
      g.calls += n; g.ok += Number(u.ok_calls || 0);
      g.tasks.push({ task: u.task || "chat", calls: n, ok: Number(u.ok_calls || 0), avg_ms: Math.round(Number(u.avg_ms || 0)) });
      if (u.last_ts > g.last_ts) g.last_ts = u.last_ts;
    }
    const dispByKey = {};
    for (const m of modelOrder) dispByKey[m.key] = m.display;
    for (const m of (plan.models || [])) if (!dispByKey[m.key]) dispByKey[m.key] = m.display;
    modelActivity = Object.values(byKey)
      .map((g) => {
        const role = tasksForModel(g.key);
        return Object.assign(g, {
          display: dispByKey[g.key] || (g.provider + " · " + g.model),
          planned_primary: role.primary, planned_backup: role.backup
        });
      })
      .sort((a, b) => b.calls - a.calls);
  } catch {}

  // 榨干额度今天的任务清单：哪些跑完、哪些还在排队。
  // 派生段看 KV 日锁（与 spendRemainder 同一把锁），摘要段看 ai_marker 池子。
  const DRAIN_STAGE_DEFS = [
    { key: "narrative", name: "本人叙事" },
    { key: "audit", name: "候选预检" },
    { key: "fact_health", name: "小抄体检" },
    { key: "prop_merge", name: "候选归并" },
    { key: "intent_ms", name: "意图对照" },
    { key: "memoir_chunk", name: "回忆录切片" }
  ];
  let drainStages = [];
  try {
    if (env.KV) {
      const locks = await Promise.all(DRAIN_STAGE_DEFS.map((x) =>
        env.KV.get(DERIVED_LOCK + x.key + ":" + day, "json").catch(() => null)));
      let narrIdx = 0;
      try {
        const c = await env.KV.get(NARRATIVE_CURSOR, "json");
        narrIdx = Math.max(0, Number((c && c.i) || 0));
      } catch {}
      drainStages = DRAIN_STAGE_DEFS.map((x, i) => {
        const v = locks[i];
        const done = !!(v && v.day === day && v.done);
        const row = { key: x.key, name: x.name, state: done ? "done" : "pending" };
        if (x.key === "narrative" && !done) {
          row.detail = narrIdx + "/" + NARRATIVE_TOPICS.length;
          if (narrIdx > 0) row.state = "partial";
        }
        return row;
      });
    }
  } catch {}
  // 摘要段：池子里还有几篇没摘要 = 今晚还要做几件。
  try {
    if (env.DB && env.DB.prepare) {
      const r = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')='' AND " +
        digestSkipSql() + " AND doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='digest')"
      ).first().catch(() => null);
      const n = Number((r && r.n) || 0);
      drainStages.unshift(n > 0
        ? { key: "digest", name: "档案摘要", state: "pending", detail: "剩 " + n + " 篇" }
        : { key: "digest", name: "档案摘要", state: "done" });
    }
  } catch {}

  return {
    ok: true,
    day,
    ran_today: jobs.length > 0,
    summary: plan.summary,
    models: plan.models,
    model_order: modelOrder,
    // 今天每个模型实际干了什么（真实台账）+ 岗位表里它计划干什么
    model_activity: modelActivity,
    // 批量顺序和日常顺序是两套：面板 ↑↓ 只改日常，批量按额度排（本机网关垫底）
    drain_order: drainOrder,
    // 当前在冷却里的通道（键 → 截止时刻）：面板据此解释"为什么这一轮不是它先答"。
    cooling: coolingMap,
    batch_last: batchLast,
    drain_findings: drainFindings,
    recommendations: plan.recommendations,
    time_slots: plan.time_slots,
    drain_stages: drainStages,
    jobs,
    job_summary: jobSummary,
    insights,
    drain,
    pending_proposals: pendingProposals,
    proposals_audited: proposalsAudited,
    proposals_adopt: proposalsAdopt,
    pending_gaps: pendingGaps,
    intent,
    // U-052：今天逐模型调用次数（北京 0 点起）+ 总数，一眼卡与弹窗共用
    today_calls_by_model: await todayCallsByModel(env, day),
    totals: { ...totals, providers_at_cap: at_cap, model_calls_today: await todayModelCalls(env, day) },
    // U-059：昨天（北京日）总调用数做对比；as_of 是本次快照的北京时间 HH:MM，
    // 免得跑批后数字没动被当成 bug。
    model_calls_yesterday: await todayModelCalls(env, beijingDate(Date.parse(day + "T00:00:00Z") - 8 * 3600 * 1000 - 3600 * 1000)),
    as_of: new Date(now + 8 * 3600 * 1000).toISOString().slice(11, 16),
    // U-064：告诉前端这份数据多久更新一次，避免「怎么没变」被当成 bug。
    refresh_ttl_min: Math.round(DAILY_SNAPSHOT_TTL_S / 60)
  };
}
