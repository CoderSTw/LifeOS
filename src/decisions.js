// P4 决策历史与结果反馈闭环。
//
// 方案红线（Owner 五阶段 P4，逐条对应实现）：
// ·「必须保存当时的判断，不得事后美化」→ 任何 UPDATE 前把旧行整份快照进
//   lifeos_decision_versions；reviewed 之后的决策正文只许追加不许改历史字段
//   （reasons/expected/risks/confidence 在 reviewed/completed 态锁定）。
// ·「用户主动记录须询问确认」→ 直接建卡是 draft，用户确认才 confirmed（状态机）。
// ·「AI 长期讨论后可提议，不得凭一次普通聊天自动建正式决策」→ 本模块没有
//   "AI 自动建决策"的函数；只有 decisionPropose 落 pending 提议（进确认中心），
//   人点确认才成 draft 卡。
// ·「AI 要学的是判断方法而非选对选错」→ reviews 六问里 cognition_update_candidate
//   只是候选文本，须人确认才进记忆层（这里不碰 pinned_facts）。
// ·「决策经验库须同时展示历史来源，不把一次决策当普遍规律」→ decisionLessons
//   每条经验带 source_decisions 引用与"来自 N 次决策"的计数提示。

const DAY_MS = 86400000;
const STATUS_ORDER = ["draft", "confirmed", "tracking", "reviewed", "completed", "abandoned", "changed", "unresolved"];
// 状态机合法迁移表：只许沿主链前进或进终态，不许跳步、不许从终态复活
// （unresolved 是唯一例外——悬而未决想明白了可以回 confirmed 重新计时）。
const ALLOWED_TRANSITIONS = {
  draft: ["confirmed", "abandoned", "changed", "unresolved"],
  confirmed: ["tracking", "reviewed", "abandoned", "changed", "unresolved"],
  tracking: ["reviewed", "completed", "abandoned", "changed", "unresolved"],
  reviewed: ["completed", "abandoned", "changed"],
  completed: [], abandoned: [], changed: [],
  unresolved: ["confirmed", "abandoned", "changed"]
};
// 终态与锁定规则：进入 reviewed/completed/abandoned/changed 后，"当时的判断"字段不可再改。
// background（当时处境）同属"当时"的一部分——事后改背景=美化叙事，一并锁。
const LOCKED_FIELDS = ["background", "problem", "options_json", "chosen_option", "reasons", "constraints", "expected_outcome", "risks", "confidence", "decided_at"];
const LOCKED_STATUSES = ["reviewed", "completed", "abandoned", "changed"];
const RATINGS = ["better_than_expected", "as_expected", "worse_than_expected", "too_early_to_tell"];

function newId(prefix) {
  return prefix + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function nowIso() { return new Date().toISOString(); }

export function decisionStatusOk(s) { return STATUS_ORDER.includes(String(s)); }
export function ratingOk(r) { return RATINGS.includes(String(r)); }

// 六复盘提问（方案原文口径）：写进 review 表单文案，供前端展示。
export const REVIEW_QUESTIONS = [
  "当时预期的结果，实际发生了什么？（只说事实）",
  "有没有当时完全没想到的变量？",
  "如果重来一次，信息不变，你还会做同样的选择吗？为什么？",
  "这次判断里，哪个理由后来被证明最关键？哪个其实没那么重要？",
  "当时忽略了什么风险或信号？下次遇到类似局面该先问自己什么？",
  "对自己的了解，这次有没有更新？（比如发现自己比想象中更看重稳定/更敢冒险）"
];

function clampStr(v, max) { return String(v == null ? "" : v).trim().slice(0, max); }

// ---------------------------------------------------------------- 创建与状态机
export async function decisionCreate(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const problem = clampStr(body.problem, 400);
  if (!problem) return { ok: false, code: "problem_required", message: "要决的问题得先说一句。" };
  let options = Array.isArray(body.options) ? body.options : [];
  options = options.slice(0, 8).map((o) => ({
    name: clampStr(o && o.name, 120), pros: clampStr(o && o.pros, 400), cons: clampStr(o && o.cons, 400)
  })).filter((o) => o.name);
  const decision = {
    decision_id: newId("DC"),
    background: clampStr(body.background, 800) || null,
    problem,
    options_json: JSON.stringify(options),
    chosen_option: clampStr(body.chosen_option, 200) || null,
    reasons: clampStr(body.reasons, 800) || null,
    constraints: clampStr(body.constraints, 600) || null,
    expected_outcome: clampStr(body.expected_outcome, 600) || null,
    risks: clampStr(body.risks, 600) || null,
    confidence: body.confidence == null ? null : Math.max(0, Math.min(100, Number(body.confidence) || 0)),
    decided_at: clampStr(body.decided_at, 20) || nowIso().slice(0, 10),
    review_at: clampStr(body.review_at, 20) || null,
    status: "draft", // 用户主动记录也先 draft——"询问确认"由确认按钮走 decisionConfirm
    source_refs: body.source_refs ? JSON.stringify(body.source_refs).slice(0, 2000) : null,
    created_at: nowIso(), updated_at: nowIso()
  };
  await env.DB.prepare(
    "INSERT INTO lifeos_decisions (decision_id,background,problem,options_json,chosen_option,reasons,constraints," +
    "expected_outcome,risks,confidence,decided_at,review_at,status,source_refs,created_at,updated_at) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)"
  ).bind(decision.decision_id, decision.background, decision.problem, decision.options_json, decision.chosen_option,
    decision.reasons, decision.constraints, decision.expected_outcome, decision.risks, decision.confidence,
    decision.decided_at, decision.review_at, decision.status, decision.source_refs, decision.created_at, decision.updated_at).run();
  return { ok: true, decision };
}

export async function decisionConfirm(env, body = {}) {
  return decisionTransit(env, body.decision_id, "confirmed");
}
export async function decisionTrack(env, body = {}) {
  return decisionTransit(env, body.decision_id, "tracking");
}

// changed（被新决策取代）带双向指针：旧行记 superseded_by（借鉴 ADR superseded 语义——
// 不改写旧判断，只标注"后来换决定了"，经验库可回溯演化链）。
export async function decisionChanged(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const r = await decisionTransit(env, body.decision_id, "changed");
  if (r.ok && body.superseded_by) {
    const sid = clampStr(body.superseded_by, 40);
    const tgt = await env.DB.prepare("SELECT decision_id FROM lifeos_decisions WHERE decision_id=?1").bind(sid).first();
    if (tgt) {
      await env.DB.prepare("UPDATE lifeos_decisions SET superseded_by=?1, updated_at=?2 WHERE decision_id=?3")
        .bind(sid, nowIso(), clampStr(body.decision_id, 40)).run().catch(() => {});
    }
  }
  return r;
}

async function decisionTransit(env, decisionId, to) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = clampStr(decisionId, 40);
  if (!id || !decisionStatusOk(to)) return { ok: false, code: "bad_request" };
  const cur = await env.DB.prepare("SELECT decision_id, status FROM lifeos_decisions WHERE decision_id=?1").bind(id).first();
  if (!cur) return { ok: false, code: "not_found" };
  // 状态机：查合法迁移表；同态重复确认/终态复活一律拒绝（乐观锁在 WHERE 里兜底并发）
  if (!(ALLOWED_TRANSITIONS[cur.status] || []).includes(to)) {
    return { ok: false, code: "bad_transition", message: "「" + cur.status + "」不能直接变「" + to + "」。", from: cur.status, to };
  }
  // confirmed 必须已有 chosen_option（选了才算决策）
  if (to === "confirmed") {
    const full = await env.DB.prepare("SELECT chosen_option FROM lifeos_decisions WHERE decision_id=?1").bind(id).first();
    if (!full || !full.chosen_option) return { ok: false, code: "need_chosen", message: "还没选定哪个选项——「当时选的是什么」填好再确认。" };
  }
  const r = await env.DB.prepare("UPDATE lifeos_decisions SET status=?1, updated_at=?2 WHERE decision_id=?3 AND status=?4")
    .bind(to, nowIso(), id, cur.status).run();
  return { ok: Number((r && r.meta && r.meta.changes) || 0) > 0, from: cur.status, to };
}

// 修改：先快照旧行进版本表，再更新；已复盘/已终结的决策，"当时的判断"字段锁定。
export async function decisionUpdate(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = clampStr(body.decision_id, 40);
  if (!id) return { ok: false, code: "bad_request" };
  const cur = await env.DB.prepare("SELECT * FROM lifeos_decisions WHERE decision_id=?1").bind(id).first();
  if (!cur) return { ok: false, code: "not_found" };
  const patch = {};
  for (const f of ["background", "problem", "chosen_option", "reasons", "constraints", "expected_outcome", "risks", "decided_at", "review_at"]) {
    if (body[f] != null) patch[f] = clampStr(body[f], 800);
  }
  if (body.options != null) patch.options_json = JSON.stringify((Array.isArray(body.options) ? body.options : []).slice(0, 8).map((o) => ({
    name: clampStr(o && o.name, 120), pros: clampStr(o && o.pros, 400), cons: clampStr(o && o.cons, 400)
  })));
  if (body.confidence != null) patch.confidence = Math.max(0, Math.min(100, Number(body.confidence) || 0));
  const locked = LOCKED_STATUSES.includes(cur.status);
  const violations = Object.keys(patch).filter((k) => locked && LOCKED_FIELDS.includes(k));
  if (violations.length) {
    return { ok: false, code: "history_locked", message: "这条决策已「" + cur.status + "」，当时的判断不能改（" + violations.join("、") + "）。要记录变化，就新建一条或做复盘。" };
  }
  // 快照（不美化保障：改之前的原样全量留存）。空改动不快照——防"点了保存没改任何字段
  // 也留一条版本"的噪音（versions 表只记真实变更）。
  const cols = Object.keys(patch);
  if (!cols.length) return { ok: true, updated: 0 };
  await env.DB.prepare("INSERT INTO lifeos_decision_versions (version_id, decision_id, snapshot_json, change_note, changed_at) VALUES (?1,?2,?3,?4,?5)")
    .bind(newId("DV"), id, JSON.stringify(cur), clampStr(body.change_note, 300) || null, nowIso()).run();
  await env.DB.prepare(
    "UPDATE lifeos_decisions SET " + cols.map((c) => c + "=?" + (cols.indexOf(c) + 1)).join(",") + ", updated_at=?" + (cols.length + 1) + " WHERE decision_id=?" + (cols.length + 2)
  ).bind(...cols.map((c) => patch[c]), nowIso(), id).run();
  return { ok: true, updated: cols.length };
}

// ---------------------------------------------------------------- 复盘
export async function decisionReview(env, body = {}, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = clampStr(body.decision_id, 40);
  const actual = clampStr(body.actual, 1200);
  const rating = String(body.outcome_rating || "");
  if (!id || !actual || !ratingOk(rating)) return { ok: false, code: "bad_request", message: "实际结果和四选一判定（比预期好/符合/差/不好说）都得填。" };
  const d = await env.DB.prepare("SELECT * FROM lifeos_decisions WHERE decision_id=?1").bind(id).first();
  if (!d) return { ok: false, code: "not_found" };
  // 只有已确认/跟踪中的决策才有"当时的预期"可复盘（draft 没定、终态已结）
  if (d.status !== "confirmed" && d.status !== "tracking") {
    return { ok: false, code: "bad_status", message: "这条决策现在是「" + d.status + "」——复盘只针对已确认（或跟踪中）的决策。" };
  }
  const review = {
    review_id: newId("RV"), decision_id: id,
    expected: d.expected_outcome || null,
    actual,
    outcome_rating: rating,
    unexpected_events: clampStr(body.unexpected_events, 800) || null,
    user_reflection: clampStr(body.user_reflection, 1500) || null, // 本人反思原话，AI 不代写（红线）
    evidence_refs: body.evidence_refs ? JSON.stringify(body.evidence_refs).slice(0, 1000) : null,
    cognition_update_candidate: clampStr(body.cognition_update_candidate, 400) || null,
    reviewed_at: clampStr(body.reviewed_at, 20) || nowIso().slice(0, 10),
    created_at: nowIso()
  };
  await env.DB.prepare(
    "INSERT INTO lifeos_decision_reviews (review_id,decision_id,expected,actual,outcome_rating,unexpected_events," +
    "user_reflection,evidence_refs,cognition_update_candidate,reviewed_at,created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)"
  ).bind(review.review_id, id, review.expected, review.actual, review.outcome_rating, review.unexpected_events,
    review.user_reflection, review.evidence_refs, review.cognition_update_candidate, review.reviewed_at, review.created_at).run();
  await env.DB.prepare("UPDATE lifeos_decisions SET status='reviewed', updated_at=?1 WHERE decision_id=?2 AND status IN ('confirmed','tracking')")
    .bind(nowIso(), id).run().catch(() => {});
  return { ok: true, review, needs_cognition_confirm: !!review.cognition_update_candidate };
}

// 复盘到期队列（今天页/访谈来源用）：review_at 已过且未 reviewed 的决策。
export async function decisionDueReviews(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const today = clampStr(opts.today || nowIso().slice(0, 10), 10);
  const rows = await env.DB.prepare(
    "SELECT decision_id, problem, chosen_option, expected_outcome, confidence, decided_at, review_at, status " +
    "FROM lifeos_decisions WHERE review_at IS NOT NULL AND review_at != '' AND review_at <= ?1 " +
    "AND status IN ('confirmed','tracking') ORDER BY review_at ASC LIMIT 10"
  ).bind(today).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, due: rows };
}

// ---------------------------------------------------------------- 队列与经验库
export async function decisionsList(env, status) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const s = clampStr(status, 20);
  const rows = await env.DB.prepare(
    "SELECT * FROM lifeos_decisions " + (decisionStatusOk(s) ? "WHERE status=?1 " : "") +
    "ORDER BY updated_at DESC LIMIT 60"
  ).bind(...(decisionStatusOk(s) ? [s] : [])).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, decisions: rows.map((d) => ({ ...d, options: safeParse(d.options_json) })) };
}

// 经验库：复盘过的决策按"判断方法"聚合展示（带来源引用，不把一次当规律）。
export async function decisionLessons(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const rows = await env.DB.prepare(
    "SELECT r.review_id, r.decision_id, r.outcome_rating, r.unexpected_events, r.cognition_update_candidate, r.reviewed_at, " +
    "d.problem, d.chosen_option, d.reasons, d.confidence " +
    "FROM lifeos_decision_reviews r JOIN lifeos_decisions d ON d.decision_id = r.decision_id " +
    "ORDER BY r.reviewed_at DESC LIMIT 30"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  const rated = { better_than_expected: 0, as_expected: 0, worse_than_expected: 0, too_early_to_tell: 0 };
  for (const x of rows) if (rated[x.outcome_rating] != null) rated[x.outcome_rating]++;
  return {
    ok: true, reviews: rows, outcome_mix: rated, decision_count: rows.length,
    caveat: "经验来自这些具体决策（不是普遍规律）；认知候选须你确认才会进记忆层。"
  };
}

// AI 提议通道：长期讨论攒出"像决策"的东西 → 落确认中心 pending，人确认才成 draft 卡。
// 红线：本模块绝不因一次普通聊天直接 INSERT lifeos_decisions。
export async function decisionPropose(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const problem = clampStr(body.problem, 400);
  if (!problem) return { ok: false, code: "problem_required" };
  const proposed = {
    problem,
    background: clampStr(body.background, 800),
    options: Array.isArray(body.options) ? body.options.slice(0, 8) : [],
    chosen_option: clampStr(body.chosen_option, 200),
    reasons: clampStr(body.reasons, 800),
    expected_outcome: clampStr(body.expected_outcome, 600),
    confidence: body.confidence == null ? null : Math.max(0, Math.min(100, Number(body.confidence) || 0)),
    source_kind: "decision",
    via: "ai_proposal"
  };
  // 落进访谈队列（decision 来源的问题），用户回答"确认记下来"即成 draft 卡。
  // question 里嵌『问题摘要』文本；hint 存 decision_proposal|提案JSON，interview 侧据此识别。
  const qText = "你在做一个决定：「" + problem.slice(0, 120) + "」——要把它记进决策档案吗？（确认后可随时复盘）";
  const hint = "decision_proposal|" + JSON.stringify(proposed).slice(0, 1800);
  const prio = Math.min(1, Math.max(0, Number(proposed.confidence ?? 60) / 100));
  await env.DB.prepare(
    "INSERT INTO lifeos_gap (kind,domain,question,hint,status,source_kind,priority,created_at) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?7,?8)"
  ).bind("decision", "", qText, hint, "pending", "decision", prio, nowIso()).run()
    .catch(async () => {
      // 老库无 source_kind/priority 列时也能进队列（列缺失时降级少列 INSERT）
      await env.DB.prepare(
        "INSERT INTO lifeos_gap (kind,domain,question,hint,status,created_at) VALUES (?1,?2,?3,?4,?5,?6)"
      ).bind("decision", "", qText, "decision_proposal", "pending", nowIso()).run();
    });
  return { ok: true, proposed, note: "已进访谈队列，等他确认——AI 无权直接建正式决策。" };
}

// Owner 2026-11-24 问「决策提议忘了怎么办」：AI 提议一旦进队列，就不能被
// 访谈日锁/skip 冷却藏起来——今天页要一直看得见、点得动。本函数只读。
export async function decisionPendingProposals(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  let rows = [];
  try {
    rows = (await env.DB.prepare(
      "SELECT id, question, hint, priority, created_at FROM lifeos_gap " +
      "WHERE kind='decision' AND status IN ('pending','skipped') " +
      "AND hint LIKE 'decision_proposal%' ORDER BY created_at ASC LIMIT 5"
    ).all()).results || [];
  } catch {
    // 老库无 hint 列语义差异时兜底：按 kind 过滤
    try {
      rows = (await env.DB.prepare(
        "SELECT id, question, hint, NULL AS priority, created_at FROM lifeos_gap " +
        "WHERE kind='decision' AND status IN ('pending','skipped') ORDER BY created_at ASC LIMIT 5"
      ).all()).results || [];
    } catch { return { ok: true, proposals: [] }; }
  }
  const proposals = [];
  for (const r of rows) {
    let proposed = null;
    try { proposed = JSON.parse(String(r.hint || "").slice("decision_proposal|".length)); } catch { /* 裸标记或脏 JSON：只带问题文本 */ }
    proposals.push({
      gap_id: r.id,
      problem: (proposed && proposed.problem) || String(r.question || "").slice(0, 120),
      chosen_option: (proposed && proposed.chosen_option) || "",
      confidence: proposed && proposed.confidence != null ? proposed.confidence : null,
      created_at: r.created_at
    });
  }
  return { ok: true, proposals };
}

// 人点对「decision_proposal」访谈题的「记下来」→ 才由提案落成 draft 卡（红线：须人确认）。
export async function decisionAcceptPropose(env, body = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const gapId = Number(body.gap_id);
  if (!gapId) return { ok: false, code: "gap_required" };
  const g = await env.DB.prepare("SELECT id,status,hint FROM lifeos_gap WHERE id=?1").bind(gapId).first();
  if (!g) return { ok: false, code: "not_found" };
  if (g.status !== "pending" && g.status !== "skipped") return { ok: false, code: "already_decided" };
  const raw = String(g.hint || "");
  if (!raw.startsWith("decision_proposal|")) return { ok: false, code: "not_a_proposal" };
  let proposed = null;
  try { proposed = JSON.parse(raw.slice("decision_proposal|".length)); } catch { return { ok: false, code: "bad_proposal" }; }
  const r = await decisionCreate(env, proposed);
  if (!r.ok) return r;
  await env.DB.prepare("UPDATE lifeos_gap SET status='answered', answered_at=?1 WHERE id=?2").bind(nowIso(), gapId).run().catch(() => {});
  return { ok: true, decision: r.decision, gap_id: gapId };
}

function safeParse(s) { try { const v = JSON.parse(String(s || "[]")); return Array.isArray(v) ? v : []; } catch { return []; } }
