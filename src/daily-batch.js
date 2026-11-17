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

import { callModel, routerStatus, getFreeOrder } from "./model-router.js";
import { beijingDate } from "./health.js";
import { insightGenerate, personaBirthYear } from "./lifeos-kit.js";
import { extractFactFree } from "./records.js";
import { classifyIntent } from "./intent.js";
import { buildFreeQuotaPlan, groupQuotaPools } from "./free-quota.js";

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

function parseJsonArray(text) {
  const raw = String(text == null ? "" : text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = raw.indexOf("["), b = raw.lastIndexOf("]");
  if (a < 0 || b <= a) return [];
  try { const j = JSON.parse(raw.slice(a, b + 1)); return Array.isArray(j) ? j : []; } catch { return []; }
}
function parseJsonObject(text) {
  const raw = String(text == null ? "" : text).trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}
// 用来做「多方对照」检索的核心词：优先具体人名，否则取最长中文串；限长避免超过 D1 的 50 字节 LIKE 上限。
function coreToken(value, person) {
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
const TITLE_SKIP = ["清洗版", "逐笔", "每日摘要", "训练总表", "全维度", "多维报告", "补跑", "分析素材", "附录", "SENSITIVE", "_进度"];
function catsIn(cats, alias = "") {
  const p = alias ? alias + "." : "";
  return p + "category IN (" + cats.map((c) => "'" + c + "'").join(",") + ")";
}
function titleSkipSql(alias = "") {
  const p = alias ? alias + "." : "";
  return TITLE_SKIP.map((t) => p + "title NOT LIKE '%" + t + "%'").join(" AND ");
}


// 造一个只走免费链、并会计数的调用器；签名与 callModel(env, args) 对齐，
// 这样 classifyIntent 直接拿它当 opts.callModel 也能用。超过 maxCalls 直接返回不可用。
function makeFreeCaller(env, state, maxCalls) {
  return async function callFree(_env, args) {
    if (state.calls >= maxCalls) return { ok: false, code: "batch_call_cap", over_limit: true };
    state.calls++;
    const r = await callModel(env, { ...(args || {}), freeOnly: true });
    const prov = r && r.provider ? r.provider : "unknown";
    state.by_provider[prov] = (state.by_provider[prov] || 0) + 1;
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
  const ir = await insightGenerate(env, "all");
  const gen = (ir && ir.generated) || [];
  try { if (env.KV) await env.KV.put(guardKey, nowIso(), { expirationTtl: 90000 }); } catch {}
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
        env.DB.prepare("UPDATE lifeos_inbox SET status='organized', needs_user_action=0 WHERE inbox_id=?1")
          .bind(ctxo.inbox_id || "__none__").run()
      ]);
      updated++;
      continue;
    }
    ctxo.who = ex.who || ctxo.who || null;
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
async function jobIntentHardening(env, ctx) {
  let n = 0, hit = 0, capped = 0;
  const miss = [];
  for (const s of INTENT_SAMPLES) {
    const c = await classifyIntent(env, s.t, {
      callModel: ctx.call, force: true, KV: null
    });
    if (c && c.code === "batch_call_cap") { capped++; continue; }
    n++;
    const okIntent = c.intent === s.want;
    const okKind = !s.kind || c.record_kind === s.kind || s.want !== "record";
    if (okIntent && okKind) hit++;
    else miss.push({ t: s.t, want: s.want + (s.kind ? "/" + s.kind : ""), got: c.intent + (c.record_kind ? "/" + c.record_kind : ""), src: c.source });
  }
  const acc = n ? Math.round((hit / n) * 100) : 0;
  try { await env.KV.put("dq:intent:" + ctx.day, JSON.stringify({ acc, n, hit, miss: miss.slice(0, 10) })); } catch {}
  return { status: n ? (acc >= 85 ? "ok" : "partial") : "skipped", calls: ctx.state.calls, rows: 0,
    detail: JSON.stringify({ accuracy: acc, tested: n, missed: miss.slice(0, 8), capped }) };
}

// 任务四：给最近入库、还没有摘要的 canonical 档案补一句话主题，存 KV（不写库）。
async function jobDocDigest(env, ctx, limit = 6) {
  const rows = await env.DB.prepare(
    "SELECT doc_id, title, substr(content,1,2000) body FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND category NOT IN ('账单','微信') " +
    "ORDER BY updated DESC LIMIT ?1"
  ).bind(limit * 3).all();
  const docs = (rows && rows.results) || [];
  let made = 0, scanned = 0, capped = 0;
  for (const d of docs) {
    if (made >= limit) break;
    scanned++;
    const key = "dq:digest:" + d.doc_id;
    try { const hit = await env.KV.get(key); if (hit) continue; } catch {}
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
    try { await env.KV.put(key, line, { expirationTtl: 60 * 60 * 24 * 365 }); } catch {}
    made++;
  }
  return { status: made ? "ok" : (scanned ? "skipped" : "skipped"), calls: ctx.state.calls, rows: 0,
    detail: JSON.stringify({ scanned, made, capped }) };
}

// —— 任务 A：从档案抽「多方对照」的简短事实，进 pinned_proposal 待你确认后才入小抄 ——
// 一页小抄会整表注入每次提示词，所以绝不自动写 active；只攒候选，人来点「采纳」。
const PROPOSE_SYSTEM = [
  "你在从一个人的中文档案里抽取「确定、简短、可被别人核对」的事实。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"key":"这个事实的别名，用|分隔2~4个，如 母亲|妈妈|我妈","value":"一句话事实，≤40字，有具体时间/人名就保留","person":"涉及的具体人名，没有就空串"}',
  "只抽这段明确写到的；不推测、不合并、不抽观点/情绪/计划。没有可抽的就返回 []。"
].join("\n");

async function jobPinnedProposals(env, ctx, maxNew = 6) {
  // 覆盖全部已提纯来源；跳过 ai_marker(kind='propose') 已处理过的文档，
  // 避免永远卡在"最长的前 30 篇"、后面的一直轮不到。
  const docs = await env.DB.prepare(
    "SELECT d.doc_id, d.title, d.category, substr(d.content,1,3000) body FROM documents d " +
    "WHERE COALESCE(d.deleted_at,'')='' AND d.canonical=1 AND d.quality_state IN ('verified','canonical') " +
    "AND " + catsIn(PROPOSE_CATS, "d") + " AND " + titleSkipSql("d") +
    " AND d.doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='propose') " +
    "ORDER BY LENGTH(d.content) DESC LIMIT 25"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  let made = 0, scanned = 0, capped = 0, dups = 0;
  for (const d of docs) {
    if (made >= maxNew) break;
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
      const key = (String((f && f.key) || "").trim().slice(0, 120)) || value.slice(0, 12);
      const token = coreToken(value, (f && f.person) || "");
      if (!token || token.length < 2) continue;
      const like = "%" + token + "%";
      const dupActive = await env.DB.prepare(
        "SELECT 1 FROM pinned_facts WHERE active=1 AND (value LIKE ?1 OR fact_key LIKE ?1) LIMIT 1").bind(like).first().catch(() => null);
      if (dupActive) { dups++; continue; }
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
      await env.DB.prepare(
        "INSERT INTO pinned_proposal (fact_key, value, evidence_json, sources, status, created_at) VALUES (?1,?2,?3,?4,'pending',?5)"
      ).bind(key, value, JSON.stringify(srcs), cats, nowIso()).run();
      made++;
      if (made >= maxNew) break;
    }
  }
  return { status: capped && !made ? "partial" : (made ? "ok" : "skipped"), calls: ctx.state.calls, rows: made,
    detail: JSON.stringify({ scanned, made, dups, capped }) };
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

// —— 任务 D：把关键词式周报升级成模型写的「本周回顾」，一周只生成一次 ——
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
  await env.DB.prepare("INSERT INTO insight_cards (kind,title,body,evidence,created_at) VALUES ('weekly',?1,?2,'chat_logs 近 7 天',?3)")
    .bind("本周回顾", body, nowIso()).run();
  try { if (env.KV) await env.KV.put(guard, nowIso(), { expirationTtl: 900000 }); } catch {}
  return { status: "ok", calls: ctx.state.calls, rows: 1, detail: '{"lines":' + mine.length + '}' };
}

const JOBS = [
  { name: "insights", run: jobInsights },
  { name: "proposals", run: jobPinnedProposals },
  { name: "gaps", run: jobTimelineGaps },
  { name: "followups", run: jobFollowups },
  { name: "weekly_recap", run: jobWeeklyRecap },
  { name: "record_extract", run: jobRecordExtract },
  { name: "intent_hardening", run: jobIntentHardening },
  { name: "doc_digest", run: jobDocDigest },
];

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
  const state = { calls: 0, by_provider: {} };
  const call = makeFreeCaller(env, state, maxCalls);
  const runJobs = JOBS.filter((j) => !opts.jobs || opts.jobs.includes(j.name));

  const results = [];
  for (const j of runJobs) {
    const started = nowIso();
    const before = state.calls;
    let row = { status: "error", calls: 0, rows: 0, detail: "", error: null };
    try {
      const out = await j.run(env, { call, state, day });
      row = out;
    } catch (e) {
      row = { status: "error", calls: 0, rows: 0, detail: "", error: String(e).slice(0, 200) };
    }
    const calls = state.calls - before;
    const job_id = newId();
    try {
      await env.DB.prepare(
        "INSERT INTO lifeos_daily_job (job_id, day, job, status, calls, rows_written, detail, error, started_at, finished_at, created_at) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)"
      ).bind(job_id, day, j.name, row.status, calls, row.rows || 0, row.detail || "", row.error || null, started, nowIso()).run();
    } catch (e) {
      row.error = (row.error ? row.error + "; " : "") + "write_job:" + String(e).slice(0, 120);
    }
    results.push({ job: j.name, status: row.status, calls, rows: row.rows || 0, detail: row.detail });
  }

  try { if (env.KV) await env.KV.put("dq:day:" + day, JSON.stringify({ at: nowIso(), calls: state.calls })); } catch {}
  return { ok: true, day, calls: state.calls, by_provider: state.by_provider, results };
}

// 「每日额度」视图：额度看板 + 今天跑了什么 + 今天产出的两张洞察。
export async function dailyOverview(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const now = Number(opts.now) || Date.now();
  const day = beijingDate(now);
  let plan = { models: [], recommendations: [], summary: "", time_slots: [] };
  try { plan = await buildFreeQuotaPlan(env, now); } catch {}
  const jobs = await env.DB.prepare(
    "SELECT job, status, calls, rows_written, detail, error, started_at, finished_at " +
    "FROM lifeos_daily_job WHERE day=?1 ORDER BY started_at DESC LIMIT 40"
  ).bind(day).all().then((r) => (r && r.results) || []).catch(() => []);

  // 全天汇总必须走 SQL 聚合，不能用上面的 LIMIT 40：今天跑几百行时最近 40 行恰好全是
  // skipped，会把 calls 误报成 0（2026-11-17 实测 528 行、最近 40 行全 skip 的坑）。
  const dayAgg = await env.DB.prepare(
    "SELECT COUNT(*) AS runs, COALESCE(SUM(calls),0) AS calls, COALESCE(SUM(rows_written),0) AS rows, " +
    "SUM(CASE WHEN status='ok' OR status='partial' THEN 1 ELSE 0 END) AS ok_runs, " +
    "SUM(CASE WHEN status='skipped' THEN 1 ELSE 0 END) AS skipped_runs FROM lifeos_daily_job WHERE day=?1"
  ).bind(day).first().catch(() => null);
  // 每个 job 今天的战绩（去重汇总），给看板「昨天/今天榨额度都干了什么」用。
  const jobSummary = await env.DB.prepare(
    "SELECT job, COUNT(*) AS runs, SUM(CASE WHEN status='ok' OR status='partial' THEN 1 ELSE 0 END) AS ok_runs, " +
    "SUM(CASE WHEN status='skipped' THEN 1 ELSE 0 END) AS skipped_runs, " +
    "COALESCE(SUM(calls),0) AS calls, COALESCE(SUM(rows_written),0) AS rows " +
    "FROM lifeos_daily_job WHERE day=?1 GROUP BY job ORDER BY calls DESC"
  ).bind(day).all().then((r) => (r && r.results) || []).catch(() => []);

  const insights = {};
  for (const k of ["weekly", "health"]) {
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
    pools: capped.map((m) => ({ display: m.display, used: m.used, limit: m.limit, unit: m.limit_unit || "次", remaining: Math.max(0, m.limit - m.used), reset: m.reset_text || "" })),
    pools_at_cap: at_cap
  };

  const pendingProposals = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending'").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);
  const pendingGaps = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM lifeos_gap WHERE status='pending'").first().then((r) => Number((r && r.n) || 0)).catch(() => 0);

  let intent = null;
  try { intent = env.KV ? await env.KV.get("dq:intent:" + day, "json") : null; } catch {}

  // 模型调用顺序：直接用 Router 的真实链（FREE_CHAIN），而不是额度计划的质量排序。
  // 这样看板展示的才和"实际先调谁"一致；额度数字从 plan.models 按 key 对应补上。
  let modelOrder = [];
  try {
    // 带 KV 覆盖后的顺序：面板显示必须等于实际先调谁，不能显示代码默认序。
    const rs = routerStatus(env, await getFreeOrder(env));
    const quotaByKey = {};
    for (const m of (plan.models || [])) quotaByKey[m.key] = m;
    modelOrder = (rs.order || []).filter((x) => x.tier === "free").map((x, i) => {
      const q = quotaByKey[x.key] || {};
      // 本机网关额度由桌面客户端管理、网关读不到精确数字，别显示误导性的"按分钟限流"。
      const local = x.provider === "workbuddy" || x.provider === "qwen_gw";
      let st = local
        ? (x.configured ? "额度由电脑客户端管理" : "未连接，需电脑开机开网关")
        : (q.state_text || (x.configured ? "可用" : "未配置"));
      let rt = local ? "" : (q.reset_text || "");
      // rate_only 的"按分钟限流"被"无日额度，按分钟限流"包含时，只留全的那句，别在一行里说两遍。
      if (rt && st && rt.indexOf(st) >= 0) { st = rt; rt = ""; }
      return {
        key: x.key, display: x.label || x.model, provider: x.provider, model: x.model,
        configured: !!x.configured, rank: i + 1,
        used: q.used ?? null, limit: q.limit ?? null, limit_unit: q.limit_unit || "次",
        state: q.state || (x.configured ? "ok" : "unconfigured"),
        state_text: st,
        reset_text: rt
      };
    });
  } catch {}

  return {
    ok: true,
    day,
    ran_today: jobs.length > 0,
    summary: plan.summary,
    models: plan.models,
    model_order: modelOrder,
    recommendations: plan.recommendations,
    time_slots: plan.time_slots,
    jobs,
    job_summary: jobSummary,
    insights,
    drain,
    pending_proposals: pendingProposals,
    pending_gaps: pendingGaps,
    intent,
    totals: { ...totals, providers_at_cap: at_cap }
  };
}
