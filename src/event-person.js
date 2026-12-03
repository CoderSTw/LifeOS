// LifeOS · P1-5 人物 ↔ 事件关联修复（2026-11-24 全阶段实施·第三阶段）
//
// 生产真相（2026-11-24 实测）：208 条事件 / 8 条人物（6 active）/ 关联 0 行。
// Owner 约束：**不凭姓名相似建立确定关系**；回填走 Queue 分批。
//
// 分级口径（证据强度，不是名字相似度）：
//   1) source_doc（可直接回填 lifeos_event_person）：
//      事件的 source_ref 就是人物证据文档，且该文档标题含本名——
//      即「本事件抽自 *王磊口述回忆录原话.md* 这类以该人物为主体的原件」。
//      这是同一来源链的客观事实关联，origin='source_doc'，confidence='high'。
//   2) mention（只进候选池 lifeos_relation，status='pending'）：
//      canonical_name/别名在事件标题命中（medium）或仅在备注正文命中（low）；
//      叙述者自称句式命中升为 high。候选必须本人逐条拍板，系统不转正。
//   3) 单字/双字通名（junk-rules.isBadPersonName）、rejected/candidate 人物：
//      一律不参与——"男/女/我/王老师"这类名字造成的假关联是本轮要修的病灶。
//
// 幂等：event_person 复合主键 INSERT OR IGNORE；候选池 rel_id=sha(person|event)。
// 纯函数（classifyEventPersons）零 DB、可单测；驱动函数只注入 env.DB。

import { isBadPersonName } from "./junk-rules.js";

async function shaHex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function nowIso() { return new Date().toISOString().replace("T", " ").slice(0, 19); }
function clip(v, n) { return String(v === undefined || v === null ? "" : v).slice(0, n); }

export const EP_BATCH_ID = "ep_backfill_v1";
export const EP_SCAN_SIZE = 50; // 每批事件数（Queue 分批，208 事件 ≈ 5 批）

// 含叙述者自称的句式：命中说明事件文本以本人为叙事主体
const NARRATOR_RE = /(我叫|本人名叫|我的名字|作者叫|口述人|我出生)/;

// ---------------------------------------------------------------- 纯函数

// 把 lifeos_person 行加工成匹配锚：姓名 + 别名 + 「本人主体文档」（doc_id 且标题含名）
export function preparePerson(p) {
  let aliases = [];
  try { aliases = JSON.parse(p.aliases_json || "[]"); } catch { aliases = []; }
  let evidence = [];
  try { evidence = JSON.parse(p.evidence_json || "[]"); } catch { evidence = []; }
  const names = [String(p.canonical_name || "").trim()]
    .concat(Array.isArray(aliases) ? aliases.map((a) => String(a && a.name ? a.name : a || "").trim()) : [])
    .filter((n) => n && !isBadPersonName(n));
  // 证据文档中标题含本名者 = 以该人物为主体的原件（如「王磊口述回忆录原话.md」）
  const subjectDocs = [];
  if (Array.isArray(evidence)) {
    for (const e of evidence) {
      const did = String((e && e.doc_id) || "");
      const title = String((e && e.title) || "");
      if (did) subjectDocs.push({ doc_id: did, is_subject: names.some((n) => n.length >= 2 && title.includes(n)) });
    }
  }
  return {
    per_id: p.per_id,
    name: String(p.canonical_name || "").trim(),
    relation: p.relation || null,
    names: names.filter((n) => n.length >= 2), // 单字名不参与文本命中（假阳性主因）
    subjectDocIds: subjectDocs.filter((d) => d.is_subject).map((d) => d.doc_id),
    evidenceDocIds: subjectDocs.map((d) => d.doc_id)
  };
}

// 纯函数：单个事件 × 已备好人物的匹配。
// 返回 null（不关联）或 { layer, confidence, matched_name, where, quote }。
export function matchOne(prep, ev) {
  const title = String(ev.title || "");
  const notes = String(ev.notes || "");
  // 1) source_doc 强证据：事件直接抽自「以该人物为主体的原件」
  if (ev.source_ref && prep.subjectDocIds.includes(ev.source_ref)) {
    const nm = prep.names.find((n) => title.includes(n)) || prep.name;
    return {
      layer: "source_doc", confidence: "high", matched_name: nm || prep.name,
      where: "source_ref", quote: "事件原件 " + clip(ev.source_ref, 60) + "（文档主体即本人）"
    };
  }
  // 2) mention 候选：标题命中=medium；仅备注命中=low；叙述者句式=high（仍只是候选）
  for (const n of prep.names) {
    const inTitle = title.includes(n);
    const inNotes = notes.includes(n);
    if (!inTitle && !inNotes) continue;
    const narrator = NARRATOR_RE.test(title + notes);
    const conf = narrator ? "high" : inTitle ? "medium" : "low";
    const src = inTitle ? title : notes;
    const i = src.indexOf(n);
    return {
      layer: "mention", confidence: conf, matched_name: n,
      where: inTitle ? "title" : "notes",
      quote: clip(src.slice(Math.max(0, i - 12), i + n.length + 12), 60)
    };
  }
  return null;
}

// 纯函数：一批事件 × 一组备好人物的全量分类。
export function classifyEventPersons(events, preps) {
  const direct = [];   // [{ event_id, per_id, match }]
  const mentions = []; // [{ event_id, per_id, match }]
  for (const ev of events) {
    if (!ev || !ev.event_id) continue;
    for (const p of preps) {
      const m = matchOne(p, ev);
      if (!m) continue;
      if (m.layer === "source_doc") direct.push({ event_id: ev.event_id, per_id: p.per_id, match: m, relation: p.relation });
      else mentions.push({ event_id: ev.event_id, per_id: p.per_id, match: m, relation: p.relation });
    }
  }
  return { direct, mentions };
}

// ---------------------------------------------------------------- 驱动

async function kAll(env, sql, ...binds) {
  const st = binds.length ? env.DB.prepare(sql).bind(...binds) : env.DB.prepare(sql);
  return ((await st.all()).results) || [];
}
async function kRun(env, sql, ...binds) {
  return env.DB.prepare(sql).bind(...binds).run();
}

// 读 active 人物并备好匹配锚（rejected/candidate 永不参与）
export async function loadPreps(env) {
  const rows = await kAll(env,
    "SELECT per_id, canonical_name, relation, aliases_json, evidence_json " +
    "FROM lifeos_person WHERE status='active' AND COALESCE(deleted_at,'')='' LIMIT 200");
  return rows.map(preparePerson).filter((p) => p.name && !isBadPersonName(p.name));
}

// 单批扫描：event_id > afterId 的 EP_SCAN_SIZE 条事件。
// direct → 直接 INSERT OR IGNORE lifeos_event_person（origin='source_doc'，同原件客观事实）
// mention → INSERT OR IGNORE lifeos_relation(pending)（候选，人不拍板不成事实）
export async function scanEventPersonBatch(env, { afterId = "", persons = null } = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const preps = persons || await loadPreps(env);
  const at = nowIso();
  const events = await kAll(env,
    "SELECT event_id, title, notes, source_ref, date FROM lifeos_event " +
    "WHERE COALESCE(deleted_at,'')='' AND event_id > ?1 ORDER BY event_id LIMIT ?2",
    String(afterId || ""), EP_SCAN_SIZE);
  const { direct, mentions } = classifyEventPersons(events, preps);

  let inserted = 0, dup = 0, candNew = 0, candDup = 0;
  const evById = new Map(events.map((e) => [e.event_id, e]));
  for (const d of direct) {
    try {
      const srcRef = String((evById.get(d.event_id) || {}).source_ref || "");
      const r = await kRun(env,
        "INSERT OR IGNORE INTO lifeos_event_person (event_id, per_id, origin, role, confidence, source_ref, content_hash, created_at, updated_at) " +
        "VALUES (?1,?2,'source_doc',?3,'high',?4,?5,?6,?6)",
        d.event_id, d.per_id, d.relation || null, srcRef,
        await shaHex(d.event_id + "|" + d.per_id + "|source_doc"), at);
      const ch = Number((r && r.meta && r.meta.changes) || 0);
      if (ch) inserted++; else dup++;
    } catch (e) { return { ok: false, code: "insert_failed", detail: clip(String(e), 200), next_after: events.length ? events[events.length - 1].event_id : afterId }; }
  }
  for (const m of mentions) {
    const relId = "EPR-" + (await shaHex(m.per_id + "|" + m.event_id)).slice(0, 14);
    const ev = evById.get(m.event_id) || {};
    const evidence = JSON.stringify({
      matched_name: m.match.matched_name, where: m.match.where, quote: m.match.quote,
      batch: EP_BATCH_ID, note: "文本命中即候选；来源同原件才可能直接回填。不凭姓名相似建确定关系。"
    });
    try {
      const r = await kRun(env,
        "INSERT OR IGNORE INTO lifeos_relation (rel_id, person_id, person_name, other_kind, other_id, other_title, occurred_at, gap_days, batch_id, confidence, status, evidence_json, created_at) " +
        "VALUES (?1,?2,?3,'event',?4,?5,?6,0,?7,?8,'pending',?9,?10)",
        relId, m.per_id, clip(m.match.matched_name || "", 60), m.event_id,
        clip(ev.title || "", 120), ev.date || null, EP_BATCH_ID, m.match.confidence, evidence, at);
      const ch = Number((r && r.meta && r.meta.changes) || 0);
      if (ch) candNew++; else candDup++;
    } catch { /* 单条候选失败不影响整批 */ }
  }

  const done = events.length < EP_SCAN_SIZE;
  const nextAfter = events.length ? events[events.length - 1].event_id : String(afterId || "");
  return {
    ok: true, scanned: events.length, done,
    direct_inserted: inserted, direct_already: dup,
    candidates_new: candNew, candidates_already: candDup,
    after_id: String(afterId || ""), next_after: nextAfter
  };
}

// 候选处置：accept=转正写入 event_person（origin='confirmed_backfill'，人是唯一裁判）；
// reject=标 dismissed；两路都不删除 relation 行（保留决策留痕）。
export async function decideEventPerson(env, { rel_id, action }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = clip(rel_id, 60);
  const rows = await kAll(env,
    "SELECT rel_id, person_id, other_kind, other_id, status, evidence_json FROM lifeos_relation WHERE rel_id=?1", id);
  const rel = rows[0];
  if (!rel) return { ok: false, code: "rel_not_found" };
  if (rel.other_kind !== "event") return { ok: false, code: "not_event_relation" };
  if (!["accept", "reject"].includes(action)) return { ok: false, code: "bad_action" };
  const at = nowIso();
  if (action === "reject") {
    await kRun(env, "UPDATE lifeos_relation SET status='dismissed' WHERE rel_id=?1 AND status='pending'", id);
    return { ok: true, action: "reject", rel_id: id };
  }
  if (rel.status === "confirmed") return { ok: true, action: "accept", rel_id: id, note: "已是确定关系，未重复写入" };
  // 已存在（同件同人，来源不同）：视为合并，不重复插
  const exists = await kAll(env, "SELECT origin FROM lifeos_event_person WHERE event_id=?1 AND per_id=?2", rel.other_id, rel.person_id);
  if (!exists.length) {
    await kRun(env,
      "INSERT OR IGNORE INTO lifeos_event_person (event_id, per_id, origin, role, confidence, source_ref, content_hash, created_at, updated_at) " +
      "VALUES (?1,?2,'confirmed_backfill',NULL,'confirmed_by_user',?3,?4,?5,?5)",
      rel.other_id, rel.person_id, "rel:" + id, clip(await shaHex(rel.other_id + "|" + rel.person_id + "|confirm"), 64), at);
  }
  await kRun(env, "UPDATE lifeos_relation SET status='confirmed' WHERE rel_id=?1", id);
  return { ok: true, action: "accept", rel_id: id, merged: exists.length > 0 };
}

// 回填健康度：覆盖率 / 候选积压 / 每人事件数（手机端概览与报告取证用）
export async function eventPersonHealth(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const c = await kAll(env,
    "SELECT (SELECT COUNT(*) FROM lifeos_event WHERE COALESCE(deleted_at,'')='') AS events," +
    " (SELECT COUNT(*) FROM lifeos_person WHERE status='active' AND COALESCE(deleted_at,'')='') AS persons," +
    " (SELECT COUNT(*) FROM lifeos_event_person) AS links," +
    " (SELECT COUNT(DISTINCT event_id) FROM lifeos_event_person) AS events_linked," +
    " (SELECT COUNT(*) FROM lifeos_relation WHERE batch_id='" + EP_BATCH_ID + "' AND status='pending') AS pending_candidates," +
    " (SELECT COUNT(*) FROM lifeos_relation WHERE batch_id='" + EP_BATCH_ID + "' AND status='confirmed') AS confirmed_from_candidates");
  const byPerson = await kAll(env,
    "SELECT p.per_id, p.canonical_name, COUNT(ep.event_id) AS n " +
    "FROM lifeos_person p LEFT JOIN lifeos_event_person ep ON ep.per_id=p.per_id " +
    "WHERE p.status='active' AND COALESCE(p.deleted_at,'')='' GROUP BY p.per_id ORDER BY n DESC LIMIT 50");
  const r = c[0] || {};
  return {
    ok: true, events: Number(r.events || 0), persons: Number(r.persons || 0),
    links: Number(r.links || 0), events_linked: Number(r.events_linked || 0),
    coverage: r.events ? Math.round((Number(r.events_linked) / Number(r.events)) * 1000) / 10 : 0,
    pending_candidates: Number(r.pending_candidates || 0),
    confirmed_from_candidates: Number(r.confirmed_from_candidates || 0),
    by_person: byPerson.map((x) => ({ per_id: x.per_id, name: x.canonical_name, events: Number(x.n || 0) })),
    note: "links=确定关系；pending_candidates=文本命中候选（须逐条确认）；来源同原件的直接回填可整体撤销（origin='source_doc'）。"
  };
}

// 撤销一次来源回填（B 类回滚通道）：删除 origin='source_doc' 的行并留操作日志。
export async function rollbackSourceDocLinks(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const perId = opts && opts.per_id ? clip(opts.per_id, 60) : null;
  let r;
  if (perId) {
    r = await kRun(env, "DELETE FROM lifeos_event_person WHERE origin='source_doc' AND per_id=?1", perId);
  } else {
    r = await kRun(env, "DELETE FROM lifeos_event_person WHERE origin='source_doc'");
  }
  const removed = Number((r && r.meta && r.meta.changes) || 0);
  try {
    await kRun(env,
      "INSERT INTO lifeos_operation (operation_id, actor, client, action, entity_type, entity_id, status, result_json, created_at) VALUES (?1,'system','worker','revert','event_person','backfill:source_doc','applied',?2,?3)",
      "OP-" + clip(await shaHex("rollback_source_doc|" + String(perId) + "|" + Date.now()), 32), JSON.stringify({ removed, per_id: perId }), nowIso());
  } catch { /* 台账失败不回滚主操作 */ }
  return { ok: true, removed, scope: perId || "all" };
}
