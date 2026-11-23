// P3 主动访谈：把「LifeOS 想知道但该问本人的事」攒成一条有节奏的提问队列。
//
// 设计原则（Owner 五阶段方案原文钉死的口径，逐条对应）：
// · 复用 lifeos_gap 作队列（0045 加列），不新建 interview_tasks——同类实体一个入口，
//   与 P1-5「确认中心逻辑视图」同一精神。
// · 六类问题来源：timeline(时间线断档) / event(事件缺细节) / relation(人物关系空白) /
//   decision(决策缺理由) / cognition(认知变化) / goal(目标缺口)。
//   前四类由现有生成器汇入（recall-gaps/timeline/followups 已写 kind='recall'/'timeline'/
//   'followup'，这里在刷新时按 kind 映射 source_kind）；decision/cognition 由
//   P4/记忆蒸馏提议时带 source_kind 入队。
// · priority = 信息价值 × 缺口重要性 × 可回答性 × 当前相关性（四因子 0..1 乘积）。
//   信息价值：来源种类权重（关系/决策 > 事件 > 时间线 > 目标碎项）。
//   缺口重要性：同域空白越多越大。
//   可回答性：recallEaseRank 现成口径（有锚点的好回答）+ 问句长度。
//   当前相关性：新鲜度衰减（越久没被展示越该轮到，但老掉牙的回忆项缓慢衰减）。
// · 每次只展示一个问题（nextQuestion 只返一条）；回答先存原话（commitRecord），
//   AI 绝不代答/补充（红线）。
// · 频率：每天最多 1 问（KV 日锁）；连续跳过降优先级（skip_count 进衰减并拉长
//   next_ask_at）；可暂停（snooze_until 整体静音）。
import { recallEaseRank, RECALL_EASE_ORDER } from "./recall-gaps.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// 信息价值权重（来源种类）：越接近"他自己的判断与关系"越值钱。
export const VALUE_BY_SOURCE = { relation: 0.9, decision: 0.9, cognition: 0.8, event: 0.7, timeline: 0.6, goal: 0.5 };
// 缺口重要性权重（kind 现成来源映射）：时间线断档说明整段空白，比单条追问重要。
const KIND_TO_SOURCE = { recall: "timeline", timeline: "timeline", followup: "event" };

export function sourceKindOf(g) {
  if (g.source_kind && g.source_kind !== "goal") return String(g.source_kind);
  return KIND_TO_SOURCE[String(g.kind || "")] || "goal";
}

// 四因子 priority（0..1）。纯函数、可单测；skip 衰减与相关性新鲜度都在这里。
export function computePriority(g, ctx = {}) {
  const value = VALUE_BY_SOURCE[sourceKindOf(g)] || 0.5;
  // 缺口重要性：同域 pending 条数越多，说明这块越空白（封顶 5 条线性）
  const domainGaps = Math.max(1, Number(ctx.domainCount || 1));
  const importance = Math.min(1, 0.4 + 0.15 * domainGaps);
  // 可回答性：recall 用现成 easeRank（0 最好答），其他 kind 中性偏上；问句越长越难开口
  const ease = g.kind === "recall" ? (1 - recallEaseRank(g) / (RECALL_EASE_ORDER.length + 1)) : 0.7;
  const qlen = String(g.question || "").length;
  const answerable = Math.max(0.2, ease * (qlen > 60 ? 0.7 : 1));
  // 当前相关性：距上次展示越久越该轮到（对数回升），但 created 超过 90 天的纯回忆项缓慢衰减
  const nowMs = Number(ctx.nowMs) || Date.now();
  const since = g.last_shown_at ? (nowMs - Date.parse(g.last_shown_at)) : (nowMs - Date.parse(String(g.created_at || "").replace(" ", "T") || nowMs - 30 * DAY_MS));
  const staleness = Math.min(1, 0.3 + Math.log10(1 + Math.max(0, since) / DAY_MS) / 1.5);
  // 连续跳过衰减：每次 ×0.75（skip_count 封顶 4 次的影响，不会归零，只是让路）
  const skipPenalty = Math.pow(0.75, Math.min(4, Number(g.skip_count || 0)));
  return Math.round(Math.min(1, Math.max(0, value * importance * answerable * staleness)) * skipPenalty * 1000) / 1000;
}

// 跳过后的下次可问时间：基础 7 天，每多跳一次翻倍（7d→14d→28d→56d→封顶 90d）。
export function nextAskAfterSkip(skipCount) {
  const k = Math.max(0, Math.min(4, Number(skipCount) || 0));
  return Math.min(90, 7 * Math.pow(2, k)) * DAY_MS;
}

// 刷新队列 priority 列（夜间批处理调用；纯 SQL 读 + 逐条 UPDATE，0 模型调用）。
export async function refreshInterviewPriority(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const nowMs = Number(opts.now) || Date.now();
  const rows = await env.DB.prepare(
    "SELECT id, kind, domain, question, status, created_at, last_shown_at, next_ask_at, skip_count, source_kind, priority " +
    "FROM lifeos_gap WHERE status IN ('pending','skipped') LIMIT 200"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  // 同域空白计数（一次 GROUP BY 全库拿）
  const counts = await env.DB.prepare(
    "SELECT domain, COUNT(*) AS n FROM lifeos_gap WHERE status IN ('pending','skipped') GROUP BY domain"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  const byDomain = {};
  for (const c of counts) byDomain[String(c.domain || "")] = Number(c.n) || 1;
  let touched = 0;
  for (const g of rows) {
    const p = computePriority(g, { domainCount: byDomain[String(g.domain || "")] || 1, nowMs });
    if (Number(g.priority || 0) !== p) {
      await env.DB.prepare("UPDATE lifeos_gap SET priority=?1 WHERE id=?2").bind(p, g.id).run().catch(() => {});
      touched++;
    }
    // 历史行没有 source_kind（迁移默认 goal），按 kind 回填一次，展示端才能分来源
    const sk = sourceKindOf(g);
    if (!g.source_kind || g.source_kind === "goal") {
      const implied = KIND_TO_SOURCE[String(g.kind || "")];
      if (implied) await env.DB.prepare("UPDATE lifeos_gap SET source_kind=?1 WHERE id=?2").bind(implied, g.id).run().catch(() => {});
    }
  }
  return { ok: true, scanned: rows.length, touched };
}

// 当前该展示的那**一个**问题。规则（全在这一个函数里，好审好测）：
// ① snooze_until 未到 → 整体静音，无问题；
// ② 每天最多 1 问：今天已经 shown 过一条（KV 日锁）→ 无问题；
// ③ 候选 = pending/skipped 且 next_ask_at 为空或已到期；
// ④ priority 最高者胜出；同分取 created 旧的。
export async function interviewNext(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const nowMs = Number(opts.now) || Date.now();
  const isoNow = new Date(nowMs).toISOString();
  const day = new Date(nowMs + 8 * HOUR_MS).toISOString().slice(0, 10);
  // ① 暂停
  try {
    const snz = await env.DB.prepare("SELECT snooze_until FROM lifeos_gap WHERE snooze_until IS NOT NULL AND snooze_until > ?1 LIMIT 1").bind(isoNow).first();
    if (snz && snz.snooze_until) return { ok: true, question: null, muted: "snoozed", snooze_until: snz.snooze_until };
  } catch { /* 列不存在（迁移未跑）等老库场景：当没静音继续 */ }
  // ②③④ 先选出今天的题，再对照日锁放行/拦截：
  // 日锁语义 = 锁值是"今天已展示那道题的 id"（interviewShown 写入）。
  // 同一道题重复请求要放行——看到了没答、刷新页面不能那道题就消失（体验 bug）；
  // 锁的是**别的题**才拦（今天已经问过一道了，换题明天再说）。force（手动/测试）无视锁。
  let rows = [];
  try {
    rows = (await env.DB.prepare(
      "SELECT id, kind, domain, question, hint, status, created_at, priority, source_kind, skip_count, next_ask_at " +
      "FROM lifeos_gap WHERE status IN ('pending','skipped') " +
      "AND (next_ask_at IS NULL OR next_ask_at <= ?1) " +
      "ORDER BY priority DESC, created_at ASC LIMIT 10"
    ).bind(isoNow).all()).results || [];
  } catch {
    rows = (await env.DB.prepare(
      "SELECT id, kind, domain, question, hint, status, created_at FROM lifeos_gap " +
      "WHERE status='pending' ORDER BY id ASC LIMIT 10"
    ).all()).results || [];
  }
  if (!rows.length) return { ok: true, question: null, muted: "empty" };
  const g = rows[0];
  if (!opts.force && env.KV) {
    try {
      const locked = await env.KV.get("dq:interview:day:" + day);
      if (locked != null && String(locked) !== String(g.id)) return { ok: true, question: null, muted: "today_done" };
    } catch {}
  }
  return { ok: true, question: {
    id: g.id, kind: g.kind, source: sourceKindOf(g), domain: g.domain || "",
    question: g.question || "", hint: g.hint || "", priority: Number(g.priority || 0),
    skip_count: Number(g.skip_count || 0)
  } };
}

// 展示回执：今天页真的渲染了这张卡才打点（前端 fire-and-forget 调用）。
// 打 last_shown_at + 落日锁（每天 1 问的执行点）。状态 shown 只用于台账，
// 回答/跳过的 WHERE 不依赖它（防前端漏报导致卡死）。
export async function interviewShown(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = Number(body.id);
  if (!id) return failOut("id_required");
  const nowMs = Date.now();
  const isoNow = new Date(nowMs).toISOString();
  const day = new Date(nowMs + 8 * HOUR_MS).toISOString().slice(0, 10);
  const r = await env.DB.prepare(
    "UPDATE lifeos_gap SET last_shown_at=?1 WHERE id=?2 AND status IN ('pending','skipped')"
  ).bind(isoNow, id).run().catch(() => null);
  try { if (env.KV) await env.KV.put("dq:interview:day:" + day, String(id), { expirationTtl: 26 * 3600 }); } catch {}
  return { ok: true, marked: Number((r && r.meta && r.meta.changes) || 0) > 0 };
}

// 回答：先存原话（commitRecord kind='now'），再结案。AI 不代答、不补充。
// opts.record 可注入（单测免真入库）。
export async function interviewAnswer(env, body = {}, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = Number(body.id);
  const text = String(body.text || "").trim();
  if (!id) return failOut("id_required");
  if (!text) return failOut("text_required");
  const g = await env.DB.prepare("SELECT id, kind, status FROM lifeos_gap WHERE id=?1").bind(id).first();
  if (!g) return failOut("not_found", 404);
  if (g.status !== "pending" && g.status !== "skipped") return failOut("already_decided");
  const commit = opts.record
    ? await opts.record(env, { text, kind: "now", date: body.date || undefined, via: "访谈" })
    : await commitRecordLazy(env, text, body);
  if (!commit || commit.ok === false) {
    return { ok: false, code: (commit && commit.code) || "record_failed", message: (commit && commit.message) || "这条没能记上，原话先留着，稍后重说一遍即可。" };
  }
  await env.DB.prepare(
    "UPDATE lifeos_gap SET status='answered', answer_inbox_id=?1, answered_at=?2, last_shown_at=COALESCE(last_shown_at,?2) WHERE id=?3 AND status IN ('pending','skipped')"
  ).bind(commit.inbox_id || null, new Date().toISOString(), id).run().catch(() => {});
  return { ok: true, answered: true, inbox_id: commit.inbox_id || null };
}

async function commitRecordLazy(env, text, body) {
  const { commitRecord } = await import("./records.js");
  return commitRecord(env, { text, kind: "now", date: body.date || undefined, via: "访谈" });
}

// 处置：skip（跳过，还会再来但降权延后）/ defer（推迟 30 天）/ dismiss（别再问）。
export async function interviewDecide(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = Number(body.id);
  const action = String(body.action || "");
  if (!id) return failOut("id_required");
  if (!/^(skip|defer|dismiss)$/.test(action)) return failOut("bad_action");
  const g = await env.DB.prepare("SELECT id, status, skip_count FROM lifeos_gap WHERE id=?1").bind(id).first();
  if (!g) return failOut("not_found", 404);
  if (g.status !== "pending" && g.status !== "skipped") return failOut("already_decided");
  const isoNow = new Date().toISOString();
  if (action === "dismiss") {
    await env.DB.prepare("UPDATE lifeos_gap SET status='dismissed', answered_at=?1 WHERE id=?2").bind(isoNow, id).run();
    return { ok: true, action, future: "never" };
  }
  const skips = Math.min(4, Number(g.skip_count || 0) + 1);
  if (action === "defer") {
    const until = new Date(Date.now() + 30 * DAY_MS).toISOString();
    await env.DB.prepare("UPDATE lifeos_gap SET status='skipped', skip_count=?1, next_ask_at=?2 WHERE id=?3").bind(skips, until, id).run();
    return { ok: true, action, next_ask_at: until, skip_count: skips };
  }
  // skip：立刻可再排，但降权 + 拉长间隔（下次刷新 priority 会乘 0.75^skip）
  const until = new Date(Date.now() + nextAskAfterSkip(skips)).toISOString();
  await env.DB.prepare("UPDATE lifeos_gap SET status='skipped', skip_count=?1, next_ask_at=?2 WHERE id=?3").bind(skips, until, id).run();
  return { ok: true, action, next_ask_at: until, skip_count: skips };
}

// 暂停/恢复：snooze 全队列静音 N 天（"最近别问我"）。
export async function interviewSnooze(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const days = Math.max(0, Math.min(90, Number(body.days) || 0));
  const target = days === 0 ? null : new Date(Date.now() + days * DAY_MS).toISOString();
  const r = await env.DB.prepare("UPDATE lifeos_gap SET snooze_until=?1 WHERE status IN ('pending','skipped')").bind(target).run();
  return { ok: true, snooze_until: target, rows: Number((r && r.meta && r.meta.changes) || 0) };
}

function failOut(code, status = 200) { return { ok: false, code, status }; }

// 管理/面板视图：队列现状（不打点、不改状态）。
export async function interviewStats(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const bySource = await env.DB.prepare(
    "SELECT COALESCE(source_kind,'goal') AS s, status, COUNT(*) AS n FROM lifeos_gap GROUP BY s, status"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, by_source: bySource };
}
