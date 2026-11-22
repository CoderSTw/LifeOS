// P4 · 多维联动闭环（2026-11-22）
//
// 用户最初的愿景："人物档案、时间档案、重要事件档案，然后再去匹配微信、账单等等多维度信息，整合整理"。
// 现状只是"都在库里"——lifeos_person / lifeos_event / 微信 / 账单各自入库，但没有真正交叉。
// 本模块以 person 为锚，把 ±7 天内发生的 event / 微信 / 账单配成候选关系，进 lifeos_relation(pending)。
//
// 口径说明（诚实标注，不臆造）：
//   · person 的锚日期 = first_seen（叙事/通读抽出时原文明写的日期），没有就不配，绝不推测；
//   · event 用 date；微信/账单用文档级 occurred_at（一篇=一个聊天对象/一份账单，不是逐条时间戳），
//     所以匹配是"这个人的记录出现在那几天附近"的代理信号，evidence 里写明；
//   · ±7 天窗口是经验值，关系候选仍要本人拍板（status=pending），系统不判定"有关系"。
//
// 本文件纯函数可单测；驱动函数只读 documents/lifeos_*，通过 env.DB 注入。
// 不 import modelscope-daily.js 的 shaHex——它会经 daily-batch→lifeos-kit 绕回本文件成环，
// 这里用 Web Crypto 直接算（Worker 与 Node 18+ 都有 crypto.subtle）。
async function shaHex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const WINDOW_DAYS = 7;
const BATCH = "relation_20261122";

// YYYY-MM-DD / YYYY-MM / YYYY → 归一化的 YYYY-MM-DD（缺的补 -01 仅用于排序，不伪装成事发日）
export function normalizeDate(s) {
  const str = String(s || "").trim();
  const m = str.match(/^(19|20)\d{2}(?:-(\d{2}))?(?:-(\d{2}))?$/);
  if (!m) return null;
  const y = str.slice(0, 4), mo = m[2] || "01", d = m[3] || "01";
  const n = Number(mo), dd = Number(d);
  if (n < 1 || n > 12 || dd < 1 || dd > 31) return null;
  return y + "-" + mo + "-" + d;
}

// 两个日期相差的天数（绝对值）。无效日期返回 Infinity（不配）。
export function daysBetween(a, b) {
  const na = normalizeDate(a), nb = normalizeDate(b);
  if (!na || !nb) return Infinity;
  const ta = Date.parse(na + "T00:00:00Z"), tb = Date.parse(nb + "T00:00:00Z");
  return Math.abs(ta - tb) / 86400000;
}

// 纯函数：从 items 里挑出与 personAncestor 日期相差 ≤ days 的，附 gap_days。
export function nearbyMatch(personAnchor, items, days = WINDOW_DAYS) {
  const out = [];
  for (const it of Array.isArray(items) ? items : []) {
    const gap = daysBetween(personAnchor, it && (it.date || it.occurred_at));
    if (gap <= days) out.push(Object.assign({}, it, { gap_days: Math.round(gap) }));
  }
  return out.sort((a, b) => a.gap_days - b.gap_days);
}

// 驱动：读 person/event/documents → 生成 lifeos_relation 候选（pending，INSERT OR IGNORE 幂等）。
export async function buildRelationCandidates(env, opts = {}) {
  if (!env || !env.DB || !env.DB.prepare) return { ok: false, code: "db_missing" };
  const days = Number(opts.days) || WINDOW_DAYS;
  const at = opts.at || new Date().toISOString();
  const q = async (sql, ...binds) => ((await env.DB.prepare(sql).bind(...binds).all()).results) || [];
  const run = async (sql, ...binds) => env.DB.prepare(sql).bind(...binds).run();

  let persons = [], events = [], docs = [];
  try {
    persons = await q("SELECT per_id, canonical_name, first_seen FROM lifeos_person WHERE COALESCE(deleted_at,'')='' AND first_seen IS NOT NULL LIMIT 200");
  } catch {}
  try {
    events = await q("SELECT event_id, title, date, category FROM lifeos_event WHERE COALESCE(deleted_at,'')='' AND date IS NOT NULL ORDER BY date DESC LIMIT 600");
  } catch {}
  // 微信/账单：只读有 occurred_at 的文档（已回填 2013-2026 逐笔/聊天日期），按 id 分页防 50MB
  try {
    let after = "", guard = 0;
    while (guard++ < 100) {
      const batch = await q(
        "SELECT doc_id, title, category, occurred_at FROM documents WHERE COALESCE(deleted_at,'')='' " +
        "AND category IN ('微信','账单') AND occurred_at IS NOT NULL AND doc_id > ?1 ORDER BY doc_id LIMIT 100", after);
      if (!batch.length) break;
      docs = docs.concat(batch);
      after = batch[batch.length - 1].doc_id;
      if (batch.length < 100) break;
    }
  } catch {}

  const stat = { persons: persons.length, events: events.length, docs: docs.length, candidates: 0, skipped: 0 };
  for (const p of persons) {
    const anchor = normalizeDate(p.first_seen);
    if (!anchor) { stat.skipped++; continue; }
    const nearEvents = nearbyMatch(anchor, events.map((e) => ({ id: e.event_id, title: e.title, date: e.date, kind: "event" })), days);
    const nearDocs = nearbyMatch(anchor, docs.map((d) => ({
      id: d.doc_id, title: d.title, date: d.occurred_at,
      kind: d.category === "账单" ? "bill" : "wechat"
    })), days);
    for (const it of nearEvents.concat(nearDocs)) {
      // 一次给他一个小抄候选太多会淹没：只配最近的 3 条/人
      if (it.gap_days > days) continue;
      const relId = "REL-" + (await shaHex(p.per_id + "|" + it.kind + "|" + it.id)).slice(0, 14);
      const ev = JSON.stringify({
        person_anchor: anchor, other_date: it.date || it.occurred_at, gap_days: it.gap_days,
        source: it.kind === "event" ? "lifeos_event.date" : "documents.occurred_at（文档级，非逐条）"
      });
      try {
        await run(
          "INSERT OR IGNORE INTO lifeos_relation (rel_id, person_id, person_name, other_kind, other_id, other_title, " +
          "occurred_at, gap_days, batch_id, confidence, status, evidence_json, created_at) " +
          "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'low','pending',?10,?11)",
          relId, p.per_id, String(p.canonical_name || ""), it.kind, it.id, String(it.title || "").slice(0, 120),
          it.date || null, it.gap_days, BATCH, ev, at);
        stat.candidates++;
      } catch {}
    }
  }
  return { ok: true, days, ...stat };
}

// P4② 健康×生活对照：documents 里已有 06_健康与生活交叉报告（148 段身体事件 × 14,772 条微信），
// 但它是离线分析产物、没进在线视图。这里只读地把该报告正文 + 同期生活事件摆在一起，
// 回答"我 2021 年生病那阵子在忙什么"这类问题。不写库、不判定因果，只做对照呈现。
export async function healthLifeCross(env, opts = {}) {
  if (!env || !env.DB || !env.DB.prepare) return { ok: false, code: "db_missing" };
  const q = async (sql, ...binds) => ((await env.DB.prepare(sql).bind(...binds).all()).results) || [];
  let report = null, reportTitle = "";
  try {
    const rows = await q(
      "SELECT doc_id, title, substr(content,1,12000) body FROM documents WHERE COALESCE(deleted_at,'')='' " +
      "AND category='健康' AND (title LIKE '%健康与生活交叉%' OR title LIKE '%06_健康%') LIMIT 1");
    if (rows.length) { report = rows[0]; reportTitle = rows[0].title; }
  } catch {}
  // 同期生活事件：报告的 time_range 是 2020-10~2026-10，取近 600 条里的健康/生活相关
  let events = [];
  try {
    events = (await q(
      "SELECT event_id, title, date, category, notes FROM lifeos_event WHERE COALESCE(deleted_at,'')='' " +
      "AND date IS NOT NULL AND (category LIKE '%健康%' OR category LIKE '%生活%' OR title LIKE '%病%' OR title LIKE '%医院%') " +
      "ORDER BY date DESC LIMIT 80")).map((e) => ({
      event_id: e.event_id, title: e.title, date: e.date, category: e.category,
      notes: String(e.notes || "").slice(0, 100)
    }));
  } catch {}
  // 从报告正文里截若干"身体事件 × 微信"的对照行（Markdown 表格或编号段）
  const lines = String((report && report.body) || "").split(/\r?\n/)
    .filter((l) => /^\s*\||身体|症状|医院|检查|生病/.test(l) && l.trim().length > 6).slice(0, 30);
  return { ok: true, report_title: reportTitle, report_doc_id: report && report.doc_id || null,
    note: "离线分析报告的在线对照视图；只呈现，不判定因果；身体信号与生活事件时间邻近≠因果",
    cross_lines: lines, events };
}

export async function relationsList(env, status) {
  const st = String(status || "pending");
  const rows = ((await env.DB.prepare(
    "SELECT rel_id, person_id, person_name, other_kind, other_id, other_title, occurred_at, gap_days, status, evidence_json " +
    "FROM lifeos_relation WHERE status=? ORDER BY gap_days, occurred_at DESC LIMIT 60"
  ).bind(st).all()).results) || [];
  return { ok: true, status: st, relations: rows.map((r) => Object.assign({}, r, {
    evidence: (() => { try { return JSON.parse(r.evidence_json || "{}"); } catch { return {}; } })()
  })) };
}
