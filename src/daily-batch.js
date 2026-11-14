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

import { callModel } from "./model-router.js";
import { beijingDate } from "./health.js";
import { insightGenerate } from "./lifeos-kit.js";
import { classifyIntent } from "./intent.js";
import { buildFreeQuotaPlan } from "./free-quota.js";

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
  "valid=false 的情况：这句是提问、观点、偏好、情绪状态，而不是一件真实发生过的事件。",
  "绝不新增句子里没有的时间、人物、因果。"
].join("\n");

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
    const r = await ctx.call(env, {
      messages: [
        { role: "system", content: EXTRACT_SYSTEM },
        { role: "user", content: text }
      ],
      maxTokens: 160, temperature: 0, timeoutMs: 15000, role: "small", task: "extract_short"
    });
    if (!r || !r.ok) { if (r && r.over_limit) { capped++; continue; } skipped++; continue; }
    let j = null;
    try { const m = String(r.text || "").match(/\{[\s\S]*\}/); j = m ? JSON.parse(m[0]) : null; } catch {}
    if (!j) { skipped++; continue; }
    // 提问/观点：撤回候选事实，改记成妙想，别把「你说…吗」当事实。
    if (j.valid === false) {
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
    const kindLabel = ctxo.record_kind === "past" ? "往事" : "当下";
    const parts = [];
    if (j.when) parts.push(String(j.when).slice(0, 10));
    if (j.what) parts.push(String(j.what).slice(0, 80));
    const claim = (kindLabel + " · " + (parts.join(" ") || text.slice(0, 60))).slice(0, 200);
    ctxo.who = j.who ? String(j.who).slice(0, 20) : (ctxo.who || null);
    ctxo.when = j.when ? String(j.when).slice(0, 10) : (ctxo.when || null);
    ctxo.what = j.what ? String(j.what).slice(0, 120) : (ctxo.what || null);
    ctxo.extracted = "model";
    await env.DB.prepare("UPDATE confirm_cards SET ai_claim=?1, context_text=?2 WHERE id=?3 AND status='pending'")
      .bind(claim, JSON.stringify(ctxo), c.id).run();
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

const JOBS = [
  { name: "insights", run: jobInsights },
  { name: "record_extract", run: jobRecordExtract },
  { name: "intent_hardening", run: jobIntentHardening },
  { name: "doc_digest", run: jobDocDigest }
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

  const insights = {};
  for (const k of ["weekly", "health"]) {
    try {
      const c = await env.DB.prepare(
        "SELECT title, body, created_at FROM insight_cards WHERE kind=?1 ORDER BY id DESC LIMIT 1"
      ).bind(k).first();
      if (c) insights[k] = c;
    } catch {}
  }

  const totals = jobs.reduce((a, j) => { a.calls += Number(j.calls || 0); a.rows += Number(j.rows_written || 0); return a; }, { calls: 0, rows: 0 });
  const at_cap = (plan.models || []).filter((m) => m.state === "limited" || m.state === "exhausted").length;

  let intent = null;
  try { intent = env.KV ? await env.KV.get("dq:intent:" + day, "json") : null; } catch {}

  return {
    ok: true,
    day,
    ran_today: jobs.length > 0,
    summary: plan.summary,
    models: plan.models,
    recommendations: plan.recommendations,
    time_slots: plan.time_slots,
    jobs,
    insights,
    intent,
    totals: { calls: totals.calls, rows: totals.rows, providers_at_cap: at_cap }
  };
}
