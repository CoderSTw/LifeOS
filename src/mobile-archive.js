// LifeOS V5 第 3—4 步：档案库与同步状态的手机端接口
//
// 全部复用既有数据层：档案检索走 callTool（与 MCP 同一套 SQL 与权限语义），
// 同步状态读 lifeos_inbox。不新建第二套档案结构，不写 D1。
// 依赖注入 callTool / inboxRetry / 限流等，避免与 index.js 形成循环依赖。

const ARCHIVE_LIMIT_MAX = 100;

function clampInt(v, dflt, max) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : dflt;
}

const CONFIRM_LABEL = {
  confirmed: "已确认",
  pending_review: "待确认",
  draft: "AI 草稿待审",
  incomplete: "信息不完整",
  conflict: "存在冲突"
};

// 把档案里的 status / review 字段归一成用户能读懂的四档。
export function confirmState(row) {
  const st = String(row.status || "").toLowerCase();
  const rv = String(row.review_status || "").toLowerCase();
  if (Number(row._conflicts) > 0 || st === "conflict" || st === "disputed") return "conflict";
  if (st === "draft" || rv === "pending" || rv === "needs_review") return "draft";
  if (st === "confirmed" && (!rv || rv === "approved" || rv === "confirmed")) return "confirmed";
  return "incomplete";
}

export function confirmLabel(row) {
  return CONFIRM_LABEL[confirmState(row)] || "未知";
}

export function createMobileArchive(deps) {
  const { json, err, callTool, inboxNow, inboxRetry, mobileRateLimit } = deps;

  async function overview(env) {
    const one = (sql) => env.DB.prepare(sql).first().catch(() => null);
    const all = (sql) => env.DB.prepare(sql).all().catch(() => ({ results: [] }));
    const [counts, years, cats, conflicts, inbox, segs] = await Promise.all([
      one("SELECT (SELECT COUNT(*) FROM lifeos_event) AS events," +
        " (SELECT COUNT(*) FROM lifeos_person) AS persons," +
        " (SELECT COUNT(*) FROM lifeos_place) AS places," +
        " (SELECT COUNT(*) FROM lifeos_document) AS documents," +
        " (SELECT COUNT(*) FROM lifeos_document WHERE body_included=1) AS documents_with_body," +
        " (SELECT COUNT(*) FROM lifeos_evidence) AS evidence," +
        " (SELECT COUNT(*) FROM lifeos_event WHERE status='confirmed') AS events_confirmed," +
        " (SELECT COUNT(*) FROM lifeos_event WHERE status='draft') AS events_draft," +
        " (SELECT COUNT(*) FROM lifeos_event WHERE date IS NULL OR date='') AS events_no_date"),
      all("SELECT substr(date,1,4) AS year, COUNT(*) AS n FROM lifeos_event" +
        " WHERE date IS NOT NULL AND date != '' GROUP BY year ORDER BY year"),
      all("SELECT COALESCE(category,'未分类') AS category, COUNT(*) AS n FROM lifeos_event" +
        " GROUP BY category ORDER BY n DESC LIMIT 40"),
      one("SELECT COUNT(*) AS open_conflicts FROM lifeos_conflict WHERE resolution_status='open'"),
      all("SELECT status, COUNT(*) AS n FROM lifeos_inbox GROUP BY status"),
      one("SELECT COUNT(*) AS segments FROM lifeos_source_segment")
    ]);
    const inboxBy = {};
    (inbox.results || []).forEach((x) => { inboxBy[x.status] = x.n; });
    const c = counts || {};
    return json({
      ok: true,
      generated_at: inboxNow(),
      counts: c,
      documents_without_body: Math.max(0, (c.documents || 0) - (c.documents_with_body || 0)),
      segments: (segs && segs.segments) || 0,
      years: (years.results || []).map((y) => ({ year: y.year, events: y.n })),
      categories: (cats.results || []).map((x) => ({ category: x.category, events: x.n })),
      open_conflicts: (conflicts && conflicts.open_conflicts) || 0,
      inbox_by_status: inboxBy,
      completeness: {
        confirmed: c.events_confirmed || 0,
        draft: c.events_draft || 0,
        no_date: c.events_no_date || 0,
        note: "完整性只按云端现有记录统计；未列出的年份或类别不代表没有发生，只代表尚未整理进来。"
      },
      coverage_note: "统计口径=云端 D1 现有记录。"
    });
  }

  async function timeline(env, url) {
    const year = (url.searchParams.get("year") || "").slice(0, 4);
    const category = (url.searchParams.get("category") || "").slice(0, 40);
    const keyword = (url.searchParams.get("keyword") || "").slice(0, 60);
    const perId = (url.searchParams.get("per_id") || "").slice(0, 20);
    const limit = clampInt(url.searchParams.get("limit"), 40, ARCHIVE_LIMIT_MAX);
    const args = { limit };
    if (year) args.year = year;
    if (category) args.category = category;
    if (keyword) args.keyword = keyword;
    if (perId) args.per_id = perId;
    const out = await callTool(env, "lifeos_query_events", args);
    if (!out.ok) return json({ ok: false, code: out.code, events: [] });
    const raw = out.data && (out.data.events || out.data.results) || out.data || [];
    const list = (Array.isArray(raw) ? raw : []).map((e) => Object.assign({}, e, {
      confirm_state: confirmState(e), confirm_label: CONFIRM_LABEL[confirmState(e)],
      excerpt: String(e.notes || "").slice(0, 180)
    }));
    return json({ ok: true, filter: args, count: list.length, events: list });
  }

  async function search(env, url) {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
    if (!q) return err("missing_field", 400, { field: "q" });
    const limit = clampInt(url.searchParams.get("limit"), 15, 50);
    const out = await callTool(env, "lifeos_search", { query: q, limit });
    return json(out.ok
      ? { ok: true, query: q, results: out.data }
      : { ok: false, query: q, code: out.code });
  }

  async function persons(env, url) {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 40);
    const limit = clampInt(url.searchParams.get("limit"), 60, ARCHIVE_LIMIT_MAX);
    const sql = q
      ? "SELECT per_id, canonical_name, display_name, relation, relation_group, first_seen, status, node_only, v4_path" +
        " FROM lifeos_person WHERE canonical_name LIKE ?1 OR display_name LIKE ?1 OR relation LIKE ?1 OR aliases_json LIKE ?1" +
        " ORDER BY per_id LIMIT ?2"
      : "SELECT per_id, canonical_name, display_name, relation, relation_group, first_seen, status, node_only, v4_path" +
        " FROM lifeos_person WHERE node_only=0 ORDER BY per_id LIMIT ?1";
    const binds = q ? ["%" + q + "%", limit] : [limit];
    const r = await env.DB.prepare(sql).bind(...binds).all().catch(() => ({ results: [] }));
    const rows = r.results || [];
    const enriched = await Promise.all(rows.slice(0, 25).map(async (p) => {
      const c = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM lifeos_event_person WHERE per_id=?1"
      ).bind(p.per_id).first().catch(() => ({ n: null }));
      return Object.assign({}, p, { event_count: c ? c.n : null });
    }));
    return json({ ok: true, query: q, count: rows.length, persons: enriched });
  }

  async function person(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const out = await callTool(env, "lifeos_get_person", { id_or_name: id });
    if (!out.ok) return json({ ok: false, code: out.code });
    const evs = await env.DB.prepare(
      "SELECT ep.event_id, e.title, e.date, e.category, e.status FROM lifeos_event_person ep" +
      " JOIN lifeos_event e ON e.event_id=ep.event_id WHERE ep.per_id=?1 ORDER BY e.date LIMIT 60"
    ).bind(id).all().catch(() => ({ results: [] }));
    return json({
      ok: true, person: out.data,
      events: (evs.results || []).map((e) => Object.assign({}, e, {
        confirm_state: confirmState(e), confirm_label: CONFIRM_LABEL[confirmState(e)]
      })),
      note: "关系与事件按档案登记值原样返回；推测关系不会被当作事实。"
    });
  }

  async function event(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const ev = await env.DB.prepare(
      "SELECT event_id, title, date, date_precision, date_text_original, life_stage, age, category," +
      " status, status_note, notes, source_ref, v4_path FROM lifeos_event WHERE event_id=?1"
    ).bind(id).first();
    if (!ev) return err("not_found", 404, { event_id: id });
    const [people, places, conflicts, evidence] = await Promise.all([
      env.DB.prepare(
        "SELECT ep.per_id, ep.role, p.canonical_name, p.relation FROM lifeos_event_person ep" +
        " LEFT JOIN lifeos_person p ON p.per_id=ep.per_id WHERE ep.event_id=?1"
      ).bind(id).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        "SELECT epl.plc_id, l.name, l.place_type FROM lifeos_event_place epl" +
        " LEFT JOIN lifeos_place l ON l.plc_id=epl.plc_id WHERE epl.event_id=?1"
      ).bind(id).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        "SELECT conflict_key, previous_claim, current_claim, correction_source, resolution_status" +
        " FROM lifeos_conflict WHERE entity_id=?1"
      ).bind(id).all().catch(() => ({ results: [] })),
      env.DB.prepare(
        "SELECT evd_id, title, evidence_type, date, original_location, related_events_json" +
        " FROM lifeos_evidence WHERE related_events_json LIKE ?1 LIMIT 10"
      ).bind("%" + id + "%").all().catch(() => ({ results: [] }))
    ]);
    const open = (conflicts.results || []).filter((c) => c.resolution_status === "open").length;
    const state = confirmState(Object.assign({}, ev, { _conflicts: open }));
    return json({
      ok: true,
      event: Object.assign({}, ev, { confirm_state: state, confirm_label: CONFIRM_LABEL[state] }),
      people: people.results || [],
      places: places.results || [],
      conflicts: (conflicts.results || []).map((c) => Object.assign({}, c, {
        note: "两版并存，系统不自行裁定，需本人确认"
      })),
      evidence: evidence.results || [],
      provenance_note: "notes 为档案整理内容；source_ref 与 v4_path 指向原始证据。原始表达与整理内容分列展示。"
    });
  }

  async function document(env, url) {
    const id = (url.searchParams.get("id") || url.searchParams.get("path") || "").trim().slice(0, 200);
    if (!id) return err("missing_field", 400, { field: "id" });
    const maxChars = clampInt(url.searchParams.get("max_chars"), 6000, 20000);
    const out = await callTool(env, "lifeos_get_document", { path_or_id: id, max_chars: maxChars });
    if (out.ok) {
      return json(Object.assign({ ok: true, body_note: "正文为云端已入库内容；未入库文档只返回标题与路径。" }, out.data));
    }
    // 工具层只返回有正文的文档。这里回退到索引查询，让"仅索引"的文档仍能显示
    // 标题、路径与未入库原因，而不是只丢一个 not_found 给用户。
    const idx = await env.DB.prepare(
      "SELECT doc_id, title, path, category, body_included, LENGTH(body_md) AS body_len, v4_path" +
      " FROM lifeos_document WHERE doc_id=?1 OR path=?1 LIMIT 1"
    ).bind(id, id).first().catch(() => null);
    if (!idx) return json({ ok: false, code: out.code || "not_found" });
    return json({
      ok: true, doc_id: idx.doc_id, title: idx.title, path: idx.path, category: idx.category,
      body_included: idx.body_included, v4_path: idx.v4_path, body_md: null,
      body_state: "仅索引（正文未入库）",
      note: "该文档在云端只有索引条目，正文未入库，因此无法阅读内容；这里显示的是索引信息，不是正文。",
      body_note: "工具层不返回未入库正文，避免把标题当作已读内容。"
    });
  }

  async function evidence(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const ev = await env.DB.prepare(
      "SELECT evd_id, title, evidence_type, date, date_precision, original_location, derived_files," +
      " sha256, backup_level, related_events_json, related_people_json, notes, provenance, v4_path" +
      " FROM lifeos_evidence WHERE evd_id=?1"
    ).bind(id).first();
    if (!ev) return err("not_found", 404, { evd_id: id });
    const parse = (s) => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
    const evIds = parse(ev.related_events_json);
    const derived = evIds.length
      ? await env.DB.prepare(
          "SELECT event_id, title, date, category, status FROM lifeos_event WHERE event_id IN (" +
          evIds.map((_, i) => "?" + (i + 1)).join(",") + ") LIMIT 60"
        ).bind(...evIds).all().catch(() => ({ results: [] }))
      : { results: [] };
    return json({
      ok: true,
      evidence: Object.assign({}, ev, { related_events: evIds, related_people: parse(ev.related_people_json) }),
      derived_events: (derived.results || []).map((e) => Object.assign({}, e, {
        confirm_label: CONFIRM_LABEL[confirmState(e)]
      })),
      note: "原始证据与其提炼出的结构化信息分列；sha256 与原件位置可用于追溯。"
    });
  }

  async function conflicts(env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 50, 200);
    const out = await callTool(env, "lifeos_get_conflicts", { limit });
    return json(out.ok
      ? Object.assign({ ok: true, note: "冲突表示同一事实存在两个版本，系统不自行裁定。" }, out.data)
      : { ok: false, code: out.code });
  }

  async function list(env, url) {
    const kind = (url.searchParams.get("kind") || "events").slice(0, 20);
    const limit = clampInt(url.searchParams.get("limit"), 40, ARCHIVE_LIMIT_MAX);
    if (kind === "places") {
      const r = await env.DB.prepare(
        "SELECT plc_id, name, place_type, location, period, current_status, v4_path FROM lifeos_place ORDER BY plc_id LIMIT ?1"
      ).bind(limit).all().catch(() => ({ results: [] }));
      return json({ ok: true, kind, items: r.results || [] });
    }
    if (kind === "evidence") {
      const r = await env.DB.prepare(
        "SELECT evd_id, title, evidence_type, date, original_location FROM lifeos_evidence ORDER BY evd_id LIMIT ?1"
      ).bind(limit).all().catch(() => ({ results: [] }));
      return json({ ok: true, kind, items: r.results || [] });
    }
    if (kind === "documents") {
      const r = await env.DB.prepare(
        "SELECT doc_id, title, path, category, body_included, LENGTH(body_md) AS body_len FROM lifeos_document" +
        " ORDER BY updated_at DESC LIMIT ?1"
      ).bind(limit).all().catch(() => ({ results: [] }));
      return json({
        ok: true, kind,
        items: (r.results || []).map((d) => Object.assign({}, d, {
          body_state: d.body_included ? "正文已入库" : "仅索引（正文未入库）"
        }))
      });
    }
    if (kind === "persons") return persons(env, url);
    return timeline(env, url);
  }

  // 同步状态与 AI 整理状态分开：一条记录可以已同步但尚未整理。
  async function syncStatus(env) {
    const rows = await env.DB.prepare(
      "SELECT inbox_id, status, source_platform, received_at, processed_at, attempts, error," +
      " linked_entity_type, linked_entity_id, length(content) AS content_len" +
      " FROM lifeos_inbox ORDER BY received_at DESC LIMIT 30"
    ).all().catch(() => ({ results: [] }));
    const list2 = (rows.results || []).map((r) => {
      const sync = r.status === "failed" ? "failed" : "synced";
      const organize = r.status === "organized" || r.status === "needs_review" ? "archived"
        : r.status === "processing" ? "processing"
        : r.status === "failed" ? "pending" : "pending";
      return Object.assign({}, r, {
        sync_state: sync,
        sync_label: sync === "synced" ? "已同步到云端" : "同步失败",
        organize_state: organize,
        organize_label: ({ pending: "待 AI 整理", processing: "AI 整理中", archived: "已整理" })[organize],
        needs_review: r.status === "needs_review"
      });
    });
    const counts = { synced: 0, failed: 0, organize_pending: 0, organize_archived: 0, needs_review: 0 };
    list2.forEach((x) => {
      if (x.sync_state === "synced") counts.synced++; else counts.failed++;
      if (x.organize_state === "archived") counts.organize_archived++; else counts.organize_pending++;
      if (x.needs_review) counts.needs_review++;
    });
    let heartbeat = null;
    try { heartbeat = JSON.parse(await env.KV.get("meta:inbox_worker") || "null"); } catch { heartbeat = null; }
    return json({
      ok: true, generated_at: inboxNow(),
      states_note: "同步状态（synced/failed）与 AI 整理状态（pending/processing/archived）彼此独立。",
      counts, records: list2,
      worker_heartbeat: heartbeat,
      cron_note: "云端每 10 分钟处理一小批 Inbox；最近处理时间见 worker_heartbeat.at。"
    });
  }

  async function syncRetry(request, env) {
    const rl = await mobileRateLimit(env, request, "sync_retry", 10);
    if (!rl.allowed) return json({ error: "rate_limited", retry_after_seconds: 60 }, 429);
    let body; try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const id = String(body.inbox_id || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "inbox_id" });
    return inboxRetry(env, id);
  }

  return { overview, timeline, search, persons, person, event, document, evidence, conflicts, list, syncStatus, syncRetry };
}
