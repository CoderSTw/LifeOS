// LifeOS V5.1 / V5.2 · 档案库与同步状态的手机端读取接口
//
// 数据层纪律：
//   * 档案检索继续复用 callTool（与 MCP 同一套 SQL 与权限语义）；
//   * 同步/阅读视图直接读 lifeos_inbox 与 lifeos_document，不新建第二套档案结构；
//   * 本模块只读，不写库（确认与写操作在 mobile-review.js）。
//
// V5.1 分层（用户要求"以原始资料为中心，而不是 AI 报告集合"）：
//   第一层 我的原话  = lifeos_inbox.content（用户自己写的原话，永不加工、永不需要审批）
//   第二层 Raw      = lifeos_document 里 doc_kind='human' 的导入资料 + doc_kind='asset'（只有索引，明确标注）
//   第三层 Clean     = 事件 / 人物 / 地点 / 证据 / 时间线（从 Raw 提炼，带来源）
//   第四层 分析数据  = 分析类文档（自我认识、深度报告、模式洞察）
//   doc_kind='system'（部署/迁移/验收/AI 运行报告）不属于个人档案主体，
//   只有显式 systemDocs() / include_system=1 才返回，默认档案库列表里不再混排。

import { credibility, documentCredibility, CRED_LABEL } from "./credibility.js";
import { detectFactIntent, factTerms } from "./personal-facts.js";
import { getOrBuild } from "./snapshot.js";

const ARCHIVE_LIMIT_MAX = 100;
const PAGE_MAX = 200;
// 阅读器分页：以前每页只有 4,000 字，读一份 5 万字的回忆录要连点十几次，
// 与任务书"长文连续阅读、不截断"相悖。现在默认 6 万字一页，最多 20 万字。
const DOC_PAGE_CHARS_DEFAULT = 60000;
const DOC_PAGE_CHARS_MAX = 200000;

// 2026-11-02（1102）：两份核心回忆录永久置顶。
// 排序只认 pin_rank（>0 才生效），不再靠 updated_at —— 否则任何一次改写顺序都会把核心档案冲走。
const PIN_FIRST_ORDER =
  " ORDER BY (CASE WHEN pin_rank IS NULL OR pin_rank=0 THEN 1 ELSE 0 END)," +
  " COALESCE(NULLIF(pin_rank,0), 999999), updated_at DESC";
const PIN_LABELS = {
  1: { label: "原版 · 本人口述 · 一字不改", tone: "core" },
  2: { label: "整理版 · 按人生时间线重排", tone: "core" }
};
function pinInfo(rank) {
  const r = Number(rank) || 0;
  if (r <= 0) return { pinned: false };
  const p = PIN_LABELS[r] || { label: "核心档案 · 置顶 " + r, tone: "core" };
  return Object.assign({ pinned: true, pin_rank: r }, p);
}

const ANALYSIS_RE = /自我认识|分析|报告|画像|模式|洞察|规律|总结/;
const RAW_UTTERANCE_RE = /原话|随手记录|回忆/;

function clampInt(v, dflt, max) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : dflt;
}
function clampOffset(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
function like(s) { return "%" + String(s).replace(/[%_]/g, "") + "%"; }

// 兼容旧导出：以前的"待确认"标签把 review_status='pending' 当成草稿，
// 而全库 review_status 都是 pending（历史遗留），导致 126 条事件全被标成草稿待审。
// 现在统一走 credibility()，只看 status / provenance / confidence / 冲突。
export function confirmLabel(row) {
  return credibility(row).label;
}
export { CRED_LABEL };

export function createMobileArchive(deps) {
  const { json, err, callTool, inboxNow, inboxRetry, mobileRateLimit } = deps;
  const one = (env, sql, binds) => {
    const st = binds && binds.length ? env.DB.prepare(sql).bind(...binds) : env.DB.prepare(sql);
    return st.first().catch(() => null);
  };
  const all = (env, sql, binds) => {
    const st = binds && binds.length ? env.DB.prepare(sql).bind(...binds) : env.DB.prepare(sql);
    return st.all().catch(() => ({ results: [] }));
  };
  const withCred = (row, kind) => {
    const c = credibility(row, kind);
    return Object.assign({}, row, { cred_state: c.state, cred_label: c.label });
  };

  // ---------------- 概览与四层入口 ----------------
  // 2026-12-03 U-064：这一屏要跑十几次全表 COUNT（事件/人物/地点/文档/证据/原话…）。
  // 注意：这里**没有定时任务**，只在「你点开档案库」时才可能算一次；
  // 30 分钟内重复进出直接读上次结果（打开→返回→再进 不会连算三遍）。
  // 新增文档/事件会标脏 archive_overview，所以「刚导入的」立刻能看到。
  const OVERVIEW_TTL_S = 1800;
  async function overview(env) {
    const payload = await getOrBuild(env, "archive_overview", OVERVIEW_TTL_S, () => overviewUncached(env));
    return json(payload);
  }
  async function overviewUncached(env) {
    const counts = await one(env,
      "SELECT (SELECT COUNT(*) FROM lifeos_event) AS events," +
      " (SELECT COUNT(*) FROM lifeos_person) AS persons," +
      " (SELECT COUNT(*) FROM lifeos_place) AS places," +
      " (SELECT COUNT(*) FROM lifeos_document) AS documents," +
      " (SELECT COUNT(*) FROM lifeos_document WHERE body_included=1 AND doc_kind='human') AS raw_documents," +
      " (SELECT COUNT(*) FROM lifeos_document WHERE doc_kind='asset') AS asset_documents," +
      " (SELECT COUNT(*) FROM lifeos_document WHERE doc_kind='system') AS system_documents," +
      " (SELECT COUNT(*) FROM lifeos_evidence) AS evidence," +
      " (SELECT COUNT(*) FROM lifeos_inbox) AS raw_notes," +
      " (SELECT COUNT(*) FROM lifeos_inbox WHERE needs_user_action=1) AS awaiting_user," +
      " (SELECT COUNT(*) FROM lifeos_event WHERE status='draft') AS events_draft," +
      " (SELECT COUNT(*) FROM lifeos_event WHERE date IS NULL OR date='') AS events_no_date");
    const years = await all(env,
      "SELECT substr(date,1,4) AS year, COUNT(*) AS n FROM lifeos_event" +
      " WHERE date IS NOT NULL AND date != '' GROUP BY year ORDER BY year");
    const cats = await all(env,
      "SELECT COALESCE(category,'未分类') AS category, COUNT(*) AS n FROM lifeos_event" +
      " GROUP BY category ORDER BY n DESC LIMIT 40");
    const conflicts = await one(env, "SELECT COUNT(*) AS open_conflicts FROM lifeos_conflict WHERE resolution_status='open'");
    const analysisDocs = await one(env,
      "SELECT COUNT(*) AS n FROM lifeos_document WHERE deleted_at IS NULL AND doc_kind='human'" +
      " AND (category LIKE '%自我认识%' OR title LIKE '%分析%' OR title LIKE '%报告%' OR title LIKE '%模式%' OR title LIKE '%洞察%')");
    // 核心档案（两份回忆录）：由 pin_rank 固定顺序，永远排在所有分层之前
    const coreDocs = await all(env,
      "SELECT doc_id, title, path, category, body_included, bytes, LENGTH(body_md) AS body_chars," +
      " updated_at, COALESCE(pin_rank,0) AS pin_rank FROM lifeos_document" +
      " WHERE deleted_at IS NULL AND pin_rank IS NOT NULL AND pin_rank > 0" + PIN_FIRST_ORDER + " LIMIT 10");
    const c = counts || {};
    return {
      ok: true,
      generated_at: inboxNow(),
      counts: c,
      layers: [
        { key: "raw-notes", label: "我的原话", desc: "你亲口说过、亲手写过的原始记录，点开可读全文，不需要审批。", count: c.raw_notes || 0 },
        { key: "raw", label: "原始资料 Raw", desc: "导入的文档与原始文件；只有索引的会明确标注正文未导入。", count: (c.raw_documents || 0) + (c.asset_documents || 0) },
        { key: "clean", label: "清洗资料 Clean", desc: "从原始资料整理出的人物、事件、时间线、地点、证据。", count: (c.events || 0) + (c.persons || 0) + (c.places || 0) + (c.evidence || 0) },
        { key: "analysis", label: "分析数据", desc: "基于原始资料与 Clean 生成的分析与归纳，标明来源与不确定项。", count: (analysisDocs && analysisDocs.n) || 0 }
      ],
      system_documents: c.system_documents || 0,
      core_documents: (coreDocs.results || []).map((d) => Object.assign(
        { id: d.doc_id, title: d.title, path: d.path, category: d.category,
          chars: Number(d.body_chars || 0), bytes: Number(d.bytes || 0), updated_at: d.updated_at,
          body_included: Number(d.body_included) ? 1 : 0,
          route: "#/archive/document/" + d.doc_id },
        pinInfo(d.pin_rank))),
      documents_without_body: c.asset_documents || 0,
      awaiting_user: c.awaiting_user || 0,
      open_conflicts: (conflicts && conflicts.open_conflicts) || 0,
      years: (years.results || []).map((y) => ({ year: y.year, events: y.n })),
      categories: (cats.results || []).map((x) => ({ category: x.category, events: x.n })),
      completeness: {
        draft: c.events_draft || 0,
        no_date: c.events_no_date || 0,
        note: "完整性只按云端现有记录统计；未列出的年份或类别不代表没有发生，只代表尚未整理进来。"
      },
      coverage_note: "统计口径=云端 D1 现有记录。"
    };
  }

  // ---------------- 第一层：我的原话 ----------------
  async function rawNotes(env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 20, PAGE_MAX);
    const offset = clampOffset(url.searchParams.get("offset"));
    const q = (url.searchParams.get("keyword") || "").trim().slice(0, 60);
    const sql = q
      ? "SELECT inbox_id, content, source_platform, client_created_at, received_at, status, raw_state," +
        " needs_user_action, user_action, linked_entity_type, linked_entity_id" +
        " FROM lifeos_inbox WHERE content LIKE ?1 ORDER BY received_at DESC LIMIT ?2 OFFSET ?3"
      : "SELECT inbox_id, content, source_platform, client_created_at, received_at, status, raw_state," +
        " needs_user_action, user_action, linked_entity_type, linked_entity_id" +
        " FROM lifeos_inbox ORDER BY received_at DESC LIMIT ?1 OFFSET ?2";
    const binds = q ? [like(q), limit, offset] : [limit, offset];
    const r = await all(env, sql, binds);
    const total = await one(env, q
      ? "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE content LIKE ?1"
      : "SELECT COUNT(*) AS n FROM lifeos_inbox", q ? [like(q)] : []);
    return json({
      ok: true,
      layer: "raw",
      query: q,
      total: (total && total.n) || 0,
      offset,
      count: (r.results || []).length,
      items: (r.results || []).map((x) => ({
        inbox_id: x.inbox_id,
        content: x.content,
        chars: String(x.content || "").length,
        source_platform: x.source_platform,
        received_at: x.received_at,
        raw_state: "saved",
        raw_state_label: "原话已保存",
        cred_state: "raw",
        cred_label: CRED_LABEL.raw,
        needs_user_action: !!Number(x.needs_user_action),
        user_action: x.user_action,
        linked_entity_id: x.linked_entity_id
      })),
      note: "原话永远按用户提交的原样保存，AI 整理与确认动作都不会改写这一列。"
    });
  }

  async function rawNote(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const row = await one(env,
      "SELECT inbox_id, content, source_platform, client_created_at, received_at, processed_at, status," +
      " raw_state, needs_user_action, user_action, user_action_at, user_action_by, clean_json, clean_at," +
      " linked_entity_type, linked_entity_id FROM lifeos_inbox WHERE inbox_id=?1", [id]);
    if (!row) return err("not_found", 404, { inbox_id: id });
    const proposal = (() => { try { return JSON.parse(row.clean_json || row.organized_json || "{}"); } catch { return null; } })();
    const linked = row.linked_entity_id
      ? await one(env, "SELECT event_id, title, date, status FROM lifeos_event WHERE event_id=?1", [row.linked_entity_id])
      : null;
    return json({
      ok: true,
      raw: {
        inbox_id: row.inbox_id, content: row.content, chars: String(row.content || "").length,
        source_platform: row.source_platform, received_at: row.received_at,
        raw_state: "saved", raw_state_label: "原话已保存", cred_label: CRED_LABEL.raw
      },
      clean: proposal ? { ai_kind: proposal.kind, ai_confidence: proposal.confidence, ai_reason: proposal.reason, cleaned_at: row.clean_at } : null,
      derived: linked ? Object.assign({}, linked, { cred_state: credibility(linked).state, cred_label: credibility(linked).label }) : null,
      user_action: row.user_action ? { action: row.user_action, at: row.user_action_at, by: row.user_action_by } : null,
      needs_user_action: !!Number(row.needs_user_action),
      note: "Raw（原话）／Clean（AI 整理）／派生（草稿事件）分列展示，AI 加工结果不覆盖也不替代原话。"
    });
  }

  // ---------------- 第二层：原始资料 Raw（文档） ----------------
  async function documents(env, url) {
    const layer = (url.searchParams.get("layer") || "raw").slice(0, 20);
    const limit = clampInt(url.searchParams.get("limit"), 20, PAGE_MAX);
    const offset = clampOffset(url.searchParams.get("offset"));
    const q = (url.searchParams.get("keyword") || "").trim().slice(0, 60);
    const category = (url.searchParams.get("category") || "").trim().slice(0, 40);
    const includeSystem = url.searchParams.get("include_system") === "1";

    const parts = ["deleted_at IS NULL"];
    const values = [];
    if (layer === "system") {
      parts.push("doc_kind='system'");
    } else if (layer === "analysis") {
      parts.push("doc_kind='human'");
      parts.push("(category LIKE '%自我认识%' OR title LIKE '%分析%' OR title LIKE '%报告%' OR title LIKE '%模式%' OR title LIKE '%洞察%')");
    } else if (layer === "assets") {
      parts.push("doc_kind='asset'");
    } else if (includeSystem) {
      // 显式要求时才把系统报告放进列表
      parts.push("doc_kind IN ('human','system')");
      parts.push("NOT (category LIKE '%自我认识%' OR title LIKE '%分析%' OR title LIKE '%报告%' OR title LIKE '%模式%' OR title LIKE '%洞察%')");
    } else {
      parts.push("doc_kind='human'");
      parts.push("NOT (category LIKE '%自我认识%' OR title LIKE '%分析%' OR title LIKE '%报告%' OR title LIKE '%模式%' OR title LIKE '%洞察%')");
    }
    if (category) { parts.push("category=?" + (values.push(category), values.length)); }
    if (q) {
      const l = like(q);
      parts.push("(title LIKE ?" + (values.push(l), values.length) +
        " OR path LIKE ?" + (values.push(l), values.length) +
        " OR body_md LIKE ?" + (values.push(l), values.length) + ")");
    }
    const clause = parts.join(" AND ");
    const selectBody = "FROM lifeos_document WHERE " + clause;
    const finalSql = "SELECT doc_id, title, path, category, doc_kind, adoption_status, body_included, bytes," +
      " LENGTH(body_md) AS body_chars, updated_at, content_hash, COALESCE(pin_rank,0) AS pin_rank " + selectBody +
      " " + PIN_FIRST_ORDER + " LIMIT " + limit + " OFFSET " + offset;
    const st = values.length ? env.DB.prepare(finalSql).bind(...values) : env.DB.prepare(finalSql);
    const r = await st.all().catch(() => ({ results: [] }));
    const totalRow = await one(env, "SELECT COUNT(*) AS n " + selectBody, values);
    return json({
      ok: true, layer, query: q, category,
      total: (totalRow && totalRow.n) || 0, offset,
      count: (r.results || []).length,
      items: (r.results || []).map((d) => {
        const c = documentCredibility(d);
        return Object.assign({}, d, {
          cred_state: c.state, cred_label: c.label,
          pin: pinInfo(d.pin_rank),
          body_state: Number(d.body_included) === 1
            ? "正文已入库（可阅读，长文分页）"
            : "正文未导入：云端只有索引条目，原件在本地库（见 path），不提供虚构正文。"
        });
      }),
      note: "系统运行/AI 报告不混在这一层：doc_kind='system' 只在 layer=system 或 include_system=1 时返回。"
    });
  }

  // ---------------- 文档详情（全文阅读 + 分页） ----------------
  async function document(env, url) {
    const id = (url.searchParams.get("id") || url.searchParams.get("path") || "").trim().slice(0, 200);
    if (!id) return err("missing_field", 400, { field: "id" });
    const maxChars = clampInt(url.searchParams.get("max_chars"), DOC_PAGE_CHARS_DEFAULT, DOC_PAGE_CHARS_MAX);
    const offset = clampOffset(url.searchParams.get("offset"));
    const wantAll = url.searchParams.get("all") === "1";
    const row = await one(env,
      "SELECT doc_id, path, category, doc_type, title, doc_kind, adoption_status, body_included, bytes," +
      " LENGTH(body_md) AS body_chars, body_md, review_status, entity_type, entity_id, content_hash, updated_at," +
      " COALESCE(pin_rank,0) AS pin_rank" +
      " FROM lifeos_document WHERE doc_id=?1 OR path=?2 LIMIT 1", [id, id]);
    if (!row) return err("not_found", 404, { id });

    const total = Number(row.body_chars || 0);
    const cred = documentCredibility(row);
    if (!Number(row.body_included) || !row.body_md) {
      return json({
        ok: true, doc_id: row.doc_id, title: row.title, path: row.path, category: row.category,
        doc_kind: row.doc_kind, adoption_status: row.adoption_status, body_included: 0,
        body_md: null, body_chars_total: 0, body_state: "正文未导入",
        cred_state: cred.state, cred_label: cred.label,
        note: "这条记录是本地原始文件的索引（" + (row.bytes ? Math.round(row.bytes / 1024) + " KB" : "大小未知") +
          "）。云端尚未接入该文件正文，因此没有可读内容；这里显示的是索引信息，不是正文，也不会生成正文。",
        where_is_original: row.path
      });
    }
    const full = String(row.body_md);
    const limit = wantAll ? Math.min(full.length, DOC_PAGE_CHARS_MAX) : maxChars;
    const body = full.slice(offset, offset + limit);
    const next = offset + body.length;
    const versions = await all(env,
      "SELECT version, change_type, change_reason, changed_by, created_at, bytes" +
      " FROM lifeos_document_version WHERE doc_id=?1 ORDER BY version DESC LIMIT 8", [row.doc_id]);
    return json({
      ok: true,
      doc_id: row.doc_id, title: row.title, path: row.path, category: row.category,
      doc_kind: row.doc_kind, adoption_status: row.adoption_status,
      body_included: 1, body, offset, body_chars_total: full.length, returned_chars: body.length,
      has_more: next < full.length, next_offset: next < full.length ? next : null,
      progress: full.length ? Math.min(100, Math.round((next / full.length) * 100)) : 100,
      cred_state: cred.state, cred_label: cred.label,
      pin: pinInfo(row.pin_rank),
      versions: versions.results || [],
      entity: row.entity_id ? { entity_type: row.entity_type, entity_id: row.entity_id } : null,
      content_hash: row.content_hash, updated_at: row.updated_at,
      body_note: "正文为云端已入库内容，按 offset 分段返回；长文可点「继续阅读」，位置由本机记住。"
    });
  }

  // ---------------- 第三层：Clean（事件 / 人物 / 证据） ----------------
  async function timeline(env, url) {
    const year = (url.searchParams.get("year") || "").slice(0, 4);
    const month = (url.searchParams.get("month") || "").slice(0, 7);
    const category = (url.searchParams.get("category") || "").slice(0, 40);
    const keyword = (url.searchParams.get("keyword") || "").slice(0, 60);
    const perId = (url.searchParams.get("per_id") || "").slice(0, 20);
    const limit = clampInt(url.searchParams.get("limit"), 40, ARCHIVE_LIMIT_MAX);
    const offset = clampOffset(url.searchParams.get("offset"));
    const parts = ["deleted_at IS NULL"];
    const values = [];
    if (month) { parts.push("substr(date,1,7)=?" + (values.push(month), values.length)); }
    else if (year) { parts.push("substr(date,1,4)=?" + (values.push(year), values.length)); }
    if (category) { parts.push("category=?" + (values.push(category), values.length)); }
    if (perId) { parts.push("event_id IN (SELECT event_id FROM lifeos_event_person WHERE per_id=?" + (values.push(perId), values.length) + ")"); }
    if (keyword) {
      const l = like(keyword);
      parts.push("(title LIKE ?" + (values.push(l), values.length) + " OR notes LIKE ?" + (values.push(l), values.length) + ")");
    }
    const sql = "SELECT event_id, title, date, date_precision, life_stage, category, status, provenance, confidence," +
      " substr(notes,1,220) AS excerpt, source_ref FROM lifeos_event WHERE " +
      (parts.length ? parts.join(" AND ") : "deleted_at IS NULL") +
      " ORDER BY date IS NULL, date DESC, event_id LIMIT " + limit + " OFFSET " + offset;
    const st = values.length ? env.DB.prepare(sql).bind(...values) : env.DB.prepare(sql);
    const r = await st.all().catch(() => ({ results: [] }));
    const rows = r.results || [];
    const enriched = await Promise.all(rows.map(async (e) => {
      const cf = await one(env, "SELECT COUNT(*) AS n FROM lifeos_conflict WHERE entity_id=?1 AND resolution_status='open'", [e.event_id]);
      return withCred(Object.assign({}, e, { _conflicts: cf ? cf.n : 0 }));
    }));
    return json({
      ok: true, layer: "clean",
      filter: { year, month, category, keyword, per_id: perId },
      count: enriched.length, offset, events: enriched,
      note: "date_precision 保留原始时间精度；空日期排在最后，代表时间待补，不代表没发生。"
    });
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

  // ---------------- V5.2 §7 全局搜索（分组 + 分页 + 真实详情跳转） ----------------
  async function searchAll(env, url) {
    const started = Date.now();
    const q = (url.searchParams.get("q") || "").trim().slice(0, 60);
    if (!q) return err("missing_field", 400, { field: "q" });
    const per = clampInt(url.searchParams.get("per_group"), 6, 20);
    // 自然语言问句先识别意图，再用档案里的真实说法去检索；
    // 不能拿整句「我什么时候上的大学」去做 LIKE，那永远撞不上结构化字段。
    const intent = detectFactIntent(q);
    const terms = [...new Set((intent ? factTerms(intent.key, q) : [q]).map((t) => String(t || "").trim()).filter(Boolean))].slice(0, 6);
    const useTerms = terms.length ? terms : [q];
    const orLike = (cols, ts) => {
      const parts = [], binds = [];
      ts.forEach((t) => cols.forEach((c) => { parts.push(c + " LIKE ?"); binds.push(like(t)); }));
      return { sql: parts.length ? "(" + parts.join(" OR ") + ")" : "1=0", binds };
    };
    const wRaw = orLike(["content"], useTerms);
    const wFacts = orLike(["title", "notes"], useTerms);
    const wPersons = orLike(["canonical_name", "display_name", "relation", "aliases_json"], useTerms);
    const wPlaces = orLike(["name", "location"], useTerms);
    const wDocs = orLike(["title", "path", "body_md"], useTerms);
    const wAnalysis = orLike(["title", "body_md"], useTerms);
    const wEvidence = orLike(["title", "notes"], useTerms);
    const wConflicts = orLike(["previous_claim", "current_claim"], useTerms);

    const raw = await all(env,
      "SELECT inbox_id, content, received_at, needs_user_action FROM lifeos_inbox WHERE " + wRaw.sql +
      " ORDER BY received_at DESC LIMIT " + per, wRaw.binds);
    const facts = await all(env,
      "SELECT event_id, title, date, date_precision, status, provenance, confidence, category," +
      " substr(notes,1,160) AS excerpt FROM lifeos_event WHERE deleted_at IS NULL AND " + wFacts.sql +
      " ORDER BY date IS NULL, date DESC LIMIT " + per, wFacts.binds);
    const persons = await all(env,
      "SELECT per_id, canonical_name, display_name, relation, status, provenance, confidence FROM lifeos_person" +
      " WHERE deleted_at IS NULL AND " + wPersons.sql + " LIMIT " + per, wPersons.binds);
    const places = await all(env,
      "SELECT plc_id, name, place_type, location, period FROM lifeos_place WHERE " + wPlaces.sql + " LIMIT " + per, wPlaces.binds);
    const docs = await all(env,
      // 任务书 §2.6：搜索结果不能只有一个文件名，必须给命中上下文。
      // excerpt 以第一个检索词为锚点，取其前 90 字起、共 300 字；无正文（仅索引）时返回 null。
      "SELECT doc_id, title, path, category, doc_kind, body_included, adoption_status, COALESCE(pin_rank,0) AS pin_rank," +
      " CASE WHEN body_md IS NULL THEN NULL" +
      "      ELSE substr(body_md, max(instr(body_md, ?1) - 90, 1), 300) END AS excerpt" +
      " FROM lifeos_document" +
      " WHERE deleted_at IS NULL AND doc_kind<>'system' AND " + wDocs.sql +
      PIN_FIRST_ORDER + " LIMIT " + per, [useTerms[0]].concat(wDocs.binds));
    const analysis = await all(env,
      "SELECT doc_id, title, category, doc_kind, body_included FROM lifeos_document" +
      " WHERE deleted_at IS NULL AND doc_kind='human' AND (category LIKE '%自我认识%' OR title LIKE '%分析%' OR title LIKE '%报告%')" +
      " AND " + wAnalysis.sql + " LIMIT " + per, wAnalysis.binds);
    const evidence = await all(env,
      "SELECT evd_id, title, evidence_type, date, original_location FROM lifeos_evidence WHERE " + wEvidence.sql + " LIMIT " + per, wEvidence.binds);
    const conflicts = await all(env,
      "SELECT conflict_key, entity_type, entity_id, previous_claim, current_claim FROM lifeos_conflict" +
      " WHERE resolution_status='open' AND " + wConflicts.sql + " LIMIT " + per, wConflicts.binds);

    // 意图命中时，直接给出结构化事实层的答案（与 AI 助理同一套逻辑），再附关键词结果。
    let answer = null;
    if (intent && typeof deps.personalFacts === "function") {
      try {
        const pf = deps.personalFacts(env);
        const r = intent.key === "age"
          ? await pf.answerAge(false)
          : (intent.key === "birth" ? await pf.answerAge(true) : await pf.answerFact(intent.key, q));
        if (r) {
          const ev = (r.evidence && r.evidence.length ? r.evidence : (r.items || [])).slice(0, 6).map((e) => ({
            id: e.id, title: e.title || e.name, date: e.date, table: e.table || e.tbl, tier: e.tier || e.status,
            provenance: e.provenance || ""
          }));
          answer = {
            tier: r.tier, statement: r.statement, uncertainty: r.uncertainty || "",
            conflict_note: r.conflict_note || "",
            next: r.next || [], searched: r.searched || [], evidence: ev
          };
        }
      } catch (e) { answer = { tier: "error", statement: "结构化事实检索暂时失败：" + String(e).slice(0, 80), evidence: [] }; }
    }
    const mapEvent = (e) => {
      const c = credibility(e);
      return {
        id: e.event_id, title: e.title, date: e.date, date_precision: e.date_precision,
        snippet: String(e.excerpt || e.title || "").slice(0, 140),
        cred_state: c.state, cred_label: c.label, route: "#/archive/event/" + e.event_id
      };
    };
    return json({
      ok: true, query: q, per_group: per, took_ms: Date.now() - started,
      intent: intent ? { key: intent.key, label: intent.label } : null,
      searched_terms: useTerms,
      answer,
      note: intent
        ? "已先按问题意图检索结构化字段（" + useTerms.join("、") + "），再附上关键词命中的原始资料。"
        : "口径：只在云端已入库的正文与标题里检索。检索不到不等于没发生，只说明这条资料还没进云端。",
      groups: [
        { key: "facts", label: "直接事实", note: "已登记的人生事件；点进去可看来源与相关人物。", items: (facts.results || []).map(mapEvent) },
        {
          key: "evidence", label: "原始证据", note: "带原件位置/校验值的证据条目。",
          items: (evidence.results || []).map((e) => ({
            id: e.evd_id, title: e.title, date: e.date, snippet: e.original_location || "",
            cred_state: "raw", cred_label: CRED_LABEL.raw, route: "#/archive/evidence/" + e.evd_id
          }))
        },
        {
          key: "raw", label: "原始资料与我的原话", note: "你写过的原话 + 导入文档；只有索引的会标注正文未导入。",
          items: (raw.results || []).map((r) => ({
            id: r.inbox_id, title: String(r.content || "").slice(0, 60), date: r.received_at,
            snippet: String(r.content || "").slice(0, 140), cred_state: "raw", cred_label: CRED_LABEL.raw,
            route: "#/archive/raw/" + r.inbox_id
          })).concat((docs.results || []).map((d) => {
            const c = documentCredibility(d);
            const ex = String(d.excerpt || "").replace(/\s+/g, " ").trim();
            return {
              id: d.doc_id, title: d.title, date: "",
              // 任务书 §2.6：搜索结果必须给命中上下文，不能只有一个文件名
              snippet: (ex ? "…" + ex.slice(0, 120) + "…" : d.category + " · " + d.path),
              source: d.path, body_included: d.body_included,
              pin: pinInfo(d.pin_rank),
              cred_state: c.state, cred_label: c.label, route: "#/archive/document/" + d.doc_id
            };
          }))
        },
        {
          key: "clean", label: "清洗资料（人物与地点）", note: "人物关系按档案登记值返回，推测不当作事实。",
          items: (persons.results || []).map((p) => {
            const c = credibility(p);
            return {
              id: p.per_id, title: p.canonical_name, date: "", snippet: p.relation || "",
              cred_state: c.state, cred_label: c.label, route: "#/archive/person/" + p.per_id
            };
          }).concat((places.results || []).map((x) => ({
            id: x.plc_id, title: x.name, date: x.period || "", snippet: x.location || "",
            cred_state: "organized", cred_label: CRED_LABEL.organized, route: "#/archive/places"
          })))
        },
        {
          key: "analysis", label: "分析结果", note: "AI 归纳，必须能回到 Raw/Clean。",
          items: (analysis.results || []).map((d) => ({
            id: d.doc_id, title: d.title, date: "", snippet: d.category,
            cred_state: "ai_inferred", cred_label: CRED_LABEL.ai_inferred, route: "#/archive/document/" + d.doc_id
          }))
        },
        {
          key: "conflict", label: "存在冲突", note: "两版并存，系统不自行裁定，可在确认队列里定夺。",
          items: (conflicts.results || []).map((cf) => ({
            id: cf.conflict_key, title: cf.entity_id + " 的两个版本", date: "",
            snippet: "旧：" + String(cf.previous_claim || "").slice(0, 60) + " ／ 新：" + String(cf.current_claim || "").slice(0, 60),
            cred_state: "conflict", cred_label: CRED_LABEL.conflict, route: "#/review"
          }))
        }
      ]
      // 这里原本还有一条 note（"口径：只在云端已入库的正文与标题里检索…"），
      // 与上面第 459 行那条同键重复。JS 对象字面量同键取**最后一个**，
      // 所以 459 行那个 `intent ? … : …` 三元一直是死代码：
      // 接口永远只返回通用口径那句，「已先按问题意图检索结构化字段（…）」
      // 这条更有用的说明从来没发出去过。esbuild 的 duplicate-key 告警指的就是这个。
      // 删掉重复的那条、保留 459 行：它的 else 分支本来就是这句通用口径，
      // 所以信息一条没少，反而把意图说明救回来了。
    });
  }

  async function persons(env, url) {
    const q = (url.searchParams.get("q") || "").trim().slice(0, 40);
    const limit = clampInt(url.searchParams.get("limit"), 60, ARCHIVE_LIMIT_MAX);
    const sql = q
      ? "SELECT per_id, canonical_name, display_name, relation, relation_group, first_seen, status, provenance," +
        " confidence, node_only, aliases_json, v4_path FROM lifeos_person" +
        " WHERE deleted_at IS NULL AND (canonical_name LIKE ?1 OR display_name LIKE ?1 OR relation LIKE ?1 OR aliases_json LIKE ?1)" +
        " ORDER BY per_id LIMIT ?2"
      : "SELECT per_id, canonical_name, display_name, relation, relation_group, first_seen, status, provenance," +
        " confidence, node_only, aliases_json, v4_path FROM lifeos_person WHERE deleted_at IS NULL AND node_only=0" +
        " ORDER BY per_id LIMIT ?1";
    const binds = q ? ["%" + q + "%", limit] : [limit];
    const r = await all(env, sql, binds);
    const rows = r.results || [];
    const enriched = await Promise.all(rows.slice(0, 30).map(async (p) => {
      const c = await one(env, "SELECT COUNT(*) AS n FROM lifeos_event_person WHERE per_id=?1", [p.per_id]);
      const cf = await one(env, "SELECT COUNT(*) AS n FROM lifeos_conflict WHERE entity_id=?1 AND resolution_status='open'", [p.per_id]);
      const cred = credibility(Object.assign({}, p, { _conflicts: cf ? cf.n : 0 }));
      return Object.assign({}, p, {
        event_count: c ? c.n : null,
        cred_state: cred.state, cred_label: cred.label,
        // 权威姓名只取 canonical_name：页面与 AI 都从这里取，不再各自拼字符串。
        authoritative_name: p.canonical_name || p.display_name || "(未登记姓名)"
      });
    }));
    return json({
      ok: true, query: q, count: rows.length, persons: enriched,
      note: "姓名一律取人物表的 canonical_name（权威字段），不由模型或前端猜测。"
    });
  }

  async function person(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const out = await callTool(env, "lifeos_get_person", { id_or_name: id });
    if (!out.ok) return json({ ok: false, code: out.code });
    const evs = await all(env,
      "SELECT ep.event_id, e.title, e.date, e.category, e.status, e.provenance, ep.role, ep.source_ref" +
      " FROM lifeos_event_person ep JOIN lifeos_event e ON e.event_id=ep.event_id" +
      " WHERE ep.per_id=?1 AND e.deleted_at IS NULL ORDER BY e.date LIMIT 60", [id]);
    const docs = await all(env,
      "SELECT doc_id, title, category, doc_kind, body_included FROM lifeos_document" +
      " WHERE deleted_at IS NULL AND (entity_id=?1 OR title LIKE ?2) ORDER BY updated_at DESC LIMIT 20", [id, "%" + id + "%"]);
    const cf = await all(env,
      "SELECT conflict_key, previous_claim, current_claim, resolution_status FROM lifeos_conflict WHERE entity_id=?1", [id]);
    const pend = await all(env,
      "SELECT rel_id, other_id, other_title, confidence FROM lifeos_relation" +
      " WHERE person_id=?1 AND other_kind='event' AND status='pending' LIMIT 10", [id]);
    const base = (out.data && out.data.person) || out.data || {};
    const openCf = (cf.results || []).filter((x) => x.resolution_status === "open").length;
    const cred = credibility(Object.assign({}, base, { _conflicts: openCf }));
    return json({
      ok: true,
      person: Object.assign({}, base, {
        authoritative_name: base.canonical_name || "(未登记姓名)",
        cred_state: cred.state, cred_label: cred.label
      }),
      events: (evs.results || []).map((e) => withCred(e)),
      related_documents: (docs.results || []).map((d) => {
        const c = documentCredibility(d);
        return Object.assign({}, d, { cred_state: c.state, cred_label: c.label });
      }),
      conflicts: cf.results || [],
      pending_event_candidates: (pend.results || []).map((x) => Object.assign({
        note: "文本命中，未确认；不确认不算关联"
      }, x)),
      note: "关系与事件按档案登记值原样返回；推测关系不会被当作事实。姓名取人物表权威字段。"
    });
  }

  async function event(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const ev = await one(env,
      "SELECT event_id, title, date, date_precision, date_text_original, life_stage, age, category," +
      " status, status_note, notes, provenance, confidence, source_ref, evidence_json, v4_path" +
      " FROM lifeos_event WHERE event_id=?1", [id]);
    if (!ev) return err("not_found", 404, { event_id: id });
    const [people, places, conflicts, evidence, sourceInbox, pendingRels] = await Promise.all([
      all(env, "SELECT ep.per_id, ep.role, ep.source_ref, ep.origin, ep.confidence, p.canonical_name, p.relation" +
        " FROM lifeos_event_person ep LEFT JOIN lifeos_person p ON p.per_id=ep.per_id WHERE ep.event_id=?1", [id]),
      all(env, "SELECT epl.plc_id, l.name, l.place_type FROM lifeos_event_place epl" +
        " LEFT JOIN lifeos_place l ON l.plc_id=epl.plc_id WHERE epl.event_id=?1", [id]),
      all(env, "SELECT conflict_key, previous_claim, current_claim, correction_source, resolution_status" +
        " FROM lifeos_conflict WHERE entity_id=?1", [id]),
      all(env, "SELECT evd_id, title, evidence_type, date, original_location FROM lifeos_evidence" +
        " WHERE related_events_json LIKE ?1 LIMIT 10", ["%" + id + "%"]),
      (() => {
        const ref = String(ev.source_ref || "");
        const m = ref.match(/INBOX:(INB-[A-Z0-9]+)/);
        if (!m) return Promise.resolve(null);
        return one(env, "SELECT inbox_id, content, received_at, raw_state FROM lifeos_inbox WHERE inbox_id=?1", [m[1]]);
      })(),
      // P1-5：文本命中但尚未拍板的关联候选（不混入 people，单独列）
      all(env, "SELECT rel_id, person_id, person_name, confidence FROM lifeos_relation" +
        " WHERE other_kind='event' AND other_id=?1 AND status='pending' LIMIT 10", [id])
    ]);
    const open = (conflicts.results || []).filter((c) => c.resolution_status === "open").length;
    const cred = credibility(Object.assign({}, ev, { _conflicts: open }));
    return json({
      ok: true,
      event: Object.assign({}, ev, { cred_state: cred.state, cred_label: cred.label }),
      people: people.results || [],
      pending_person_candidates: (pendingRels.results || []).map((x) => Object.assign({
        note: "文本命中，未确认；不确认不算关联"
      }, x)),
      places: places.results || [],
      conflicts: (conflicts.results || []).map((c) => Object.assign({}, c, {
        note: "两版并存，系统不自行裁定，可在确认队列定夺"
      })),
      evidence: evidence.results || [],
      raw_source: sourceInbox ? Object.assign({ from_inbox: true }, sourceInbox) : null,
      provenance_note: "notes 是档案整理内容；source_ref/v4_path/raw_source 指向原始出处。整理内容与原话分列展示。"
    });
  }

  async function evidence(env, url) {
    const id = (url.searchParams.get("id") || "").trim().slice(0, 40);
    if (!id) return err("missing_field", 400, { field: "id" });
    const ev = await one(env,
      "SELECT evd_id, title, evidence_type, date, date_precision, original_location, derived_files," +
      " sha256, backup_level, related_events_json, related_people_json, notes, provenance, v4_path" +
      " FROM lifeos_evidence WHERE evd_id=?1", [id]);
    if (!ev) return err("not_found", 404, { evd_id: id });
    const parse = (s) => { try { const v = JSON.parse(s || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
    const evIds = parse(ev.related_events_json);
    const derived = evIds.length
      ? await all(env, "SELECT event_id, title, date, category, status, provenance FROM lifeos_event WHERE event_id IN (" +
        evIds.map((_, i) => "?" + (i + 1)).join(",") + ") LIMIT 60", evIds)
      : { results: [] };
    return json({
      ok: true,
      evidence: Object.assign({}, ev, { related_events: evIds, related_people: parse(ev.related_people_json), cred_state: "raw", cred_label: CRED_LABEL.raw }),
      derived_events: (derived.results || []).map((e) => withCred(e)),
      note: "原始证据与其提炼出的结构化信息分列；sha256 与原件位置可用于追溯。"
    });
  }

  async function conflicts(env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 50, 200);
    const out = await callTool(env, "lifeos_get_conflicts", { limit });
    return json(out.ok
      ? Object.assign({ ok: true, note: "冲突表示同一事实存在两个版本，系统不自行裁定。可在确认队列逐条定夺。" }, out.data)
      : { ok: false, code: out.code });
  }

  async function list(env, url) {
    const kind = (url.searchParams.get("kind") || "events").slice(0, 20);
    if (kind === "places") {
      const limit = clampInt(url.searchParams.get("limit"), 40, ARCHIVE_LIMIT_MAX);
      const r = await all(env,
        "SELECT plc_id, name, place_type, location, period, current_status, v4_path FROM lifeos_place ORDER BY plc_id LIMIT ?1", [limit]);
      return json({ ok: true, kind, items: r.results || [] });
    }
    if (kind === "evidence") {
      const limit = clampInt(url.searchParams.get("limit"), 40, ARCHIVE_LIMIT_MAX);
      const r = await all(env, "SELECT evd_id, title, evidence_type, date, original_location FROM lifeos_evidence ORDER BY evd_id LIMIT ?1", [limit]);
      return json({ ok: true, kind, items: r.results || [] });
    }
    if (kind === "documents" || kind === "raw" || kind === "analysis" || kind === "system") {
      return documents(env, url);
    }
    if (kind === "persons") return persons(env, url);
    return timeline(env, url);
  }

  // ---------------- 同步状态（与整理、确认三态分离） ----------------
  async function syncStatus(env) {
    const rows = await all(env,
      "SELECT inbox_id, status, source_platform, received_at, processed_at, attempts, error," +
      " linked_entity_type, linked_entity_id, raw_state, needs_user_action, user_action," +
      " substr(content,1,120) AS excerpt, length(content) AS content_len" +
      " FROM lifeos_inbox ORDER BY received_at DESC LIMIT 30");
    const list2 = (rows.results || []).map((r) => {
      // 能在云端读到这一行，就说明原话已经保存成功；整理失败不等于没保存。
      const sync = "saved";
      const organize = r.status === "organized" || r.status === "awaiting_user" ? "done"
        : r.status === "processing" ? "processing"
        : r.status === "awaiting_ai" ? "waiting_model"
        : r.status === "failed" ? "failed" : "pending";
      const confirm = Number(r.needs_user_action) === 1 ? "awaiting_user"
        : r.user_action ? "resolved" : "none";
      return Object.assign({}, r, {
        raw_state: "saved", raw_state_label: "原话已保存",
        sync_state: sync,
        sync_label: "已在云端",
        organize_state: organize,
        organize_label: ({ pending: "待 AI 整理", processing: "AI 整理中", done: "AI 已整理", waiting_model: "等服务端配置模型", failed: "AI 整理失败（原话仍在）" })[organize],
        confirm_state: confirm,
        confirm_label: ({ none: "不需要确认", awaiting_user: "有 AI 建议待你定夺", resolved: "已处理" })[confirm],
        user_action: r.user_action
      });
    });
    const counts = { saved: 0, failed: 0, organize_pending: 0, organize_done: 0, organize_failed: 0, awaiting_user: 0 };
    list2.forEach((x) => {
      if (x.sync_state === "saved") counts.saved++; else counts.failed++;
      if (x.organize_state === "done") counts.organize_done++;
      else if (x.organize_state === "failed") counts.organize_failed++;
      else counts.organize_pending++;
      if (x.confirm_state === "awaiting_user") counts.awaiting_user++;
    });
    let heartbeat = null;
    try { heartbeat = JSON.parse(await env.KV.get("meta:inbox_worker") || "null"); } catch { heartbeat = null; }
    return json({
      ok: true, generated_at: inboxNow(),
      states_note: "三个状态彼此独立：原话保存状态 / AI 整理状态 / 待你确认状态。原话不需要确认。",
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

  // ---------------- V5.2 §10 最近新增 / §12 回顾 ----------------
  async function recent(env, url) {
    const days = clampInt(url.searchParams.get("days"), 30, 365);
    const limit = clampInt(url.searchParams.get("limit"), 20, 60);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const notes = await all(env,
      "SELECT inbox_id, substr(content,1,120) AS excerpt, received_at FROM lifeos_inbox" +
      " WHERE received_at >= ?1 ORDER BY received_at DESC LIMIT " + limit, [since]);
    const events = await all(env,
      "SELECT event_id, title, date, status, created_at FROM lifeos_event" +
      " WHERE deleted_at IS NULL AND created_at >= ?1 ORDER BY created_at DESC LIMIT " + limit, [since]);
    const docs = await all(env,
      "SELECT doc_id, title, category, doc_kind, updated_at FROM lifeos_document" +
      " WHERE deleted_at IS NULL AND updated_at >= ?1 ORDER BY updated_at DESC LIMIT " + limit, [since]);
    return json({
      ok: true, since, days,
      raw_notes: (notes.results || []).map((x) => Object.assign({}, x, { cred_label: CRED_LABEL.raw })),
      events: (events.results || []).map((x) => withCred(x)),
      documents: (docs.results || []).map((x) => {
        const c = documentCredibility(x);
        return Object.assign({}, x, { cred_state: c.state, cred_label: c.label });
      }),
      note: "「最近新增」按云端写入时间统计；它不代表你的生活只发生了这些，只代表云端新增了这些条目。"
    });
  }

  async function digest(env, url) {
    const scope = url.searchParams.get("scope") === "week" ? "week" : "day";
    const ms = scope === "week" ? 7 * 86400000 : 86400000;
    const since = new Date(Date.now() - ms).toISOString();
    const notes = await all(env,
      "SELECT inbox_id, substr(content,1,200) AS excerpt, received_at, status, needs_user_action" +
      " FROM lifeos_inbox WHERE received_at >= ?1 ORDER BY received_at", [since]);
    const events = await all(env,
      "SELECT event_id, title, date, category, status, provenance FROM lifeos_event" +
      " WHERE deleted_at IS NULL AND created_at >= ?1 ORDER BY created_at", [since]);
    const awaiting = await one(env, "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE needs_user_action=1");
    const openCf = await one(env, "SELECT COUNT(*) AS n FROM lifeos_conflict WHERE resolution_status='open'");
    const themes = {};
    (events.results || []).forEach((e) => {
      const k = e.category || "未分类";
      themes[k] = (themes[k] || 0) + 1;
    });
    return json({
      ok: true, scope, since,
      new_raw_notes: (notes.results || []).map((x) => Object.assign({}, x, { cred_label: CRED_LABEL.raw })),
      new_or_edited_archive_rows: (events.results || []).map((e) => withCred(e)),
      theme_counts: Object.keys(themes).map((k) => ({ theme: k, n: themes[k] })),
      pending_confirm: (awaiting && awaiting.n) || 0,
      open_conflicts: (openCf && openCf.n) || 0,
      note: "回顾只做汇总，不给你贴标签，也不把 AI 推断当事实；没有通知、没有定时任务。"
    });
  }

  // ---------------- V5.2 §14 个性化（可查、可纠正、有来源） ----------------
  async function personalization(env) {
    const explicit = await all(env,
      "SELECT doc_id, title, category, path, updated_at, substr(body_md,1,600) AS excerpt" +
      " FROM lifeos_document WHERE deleted_at IS NULL AND doc_kind='human' AND (category LIKE '%自我认识%' OR title LIKE '%原则%' OR title LIKE '%偏好%')" +
      " ORDER BY updated_at DESC LIMIT 20");
    const wide = await all(env,
      "SELECT doc_id, title, category, substr(body_md, max(instr(body_md,'宽时间法')-120, 1), 360) AS excerpt" +
      " FROM lifeos_document WHERE deleted_at IS NULL AND body_md LIKE '%宽时间法%' LIMIT 8");
    const analysis = await all(env,
      "SELECT doc_id, title, category FROM lifeos_document WHERE deleted_at IS NULL AND doc_kind='human'" +
      " AND (title LIKE '%模式%' OR title LIKE '%人格%' OR title LIKE '%决策%' OR title LIKE '%画像%') LIMIT 20");
    const corrections = await all(env,
      "SELECT log_id, action, entity_type, entity_id, reason, created_at FROM lifeos_action_log" +
      " WHERE action IN ('confirm','reject','revise_confirm','correct_name') ORDER BY created_at DESC LIMIT 20");
    return json({
      ok: true,
      explicit_preferences: {
        label: "你明确表达过的",
        items: (explicit.results || []).map((d) => ({ id: d.doc_id, title: d.title, excerpt: d.excerpt, route: "#/archive/document/" + d.doc_id })),
        note: "以下条目来自你本人写进档案的原文，不是模型推断。"
      },
      wide_time_method: {
        label: "宽时间法（你明确要求保留的原则）",
        hits: (wide.results || []).map((d) => ({ id: d.doc_id, title: d.title, excerpt: d.excerpt, route: "#/archive/document/" + d.doc_id })),
        note: "命中 N 份档案正文；建议时间安排、任务管理、压力相关方案时按此原则参考。"
      },
      observed_tendencies: {
        label: "多次资料里观察到的（AI 归纳）",
        items: (analysis.results || []).map((d) => ({ id: d.doc_id, title: d.title, route: "#/archive/document/" + d.doc_id })),
        note: "这些是 AI 归纳结果，不是你说过的话；点开可以看来源。"
      },
      your_corrections: {
        label: "你已经纠正过的",
        items: corrections.results || [],
        note: "确认/拒绝/修改后确认都会留在这里，模型下次读取时会看到你的定夺。"
      }
    });
  }

  // ---------------- V5.2 §13 健康检查（只报告，不修改） ----------------
  async function healthChecks(env) {
    const t0 = Date.now();
    const draftEvents = await one(env, "SELECT COUNT(*) AS n FROM lifeos_event WHERE status='draft' AND deleted_at IS NULL");
    const orphansEp = await one(env,
      "SELECT COUNT(*) AS n FROM lifeos_event_person ep LEFT JOIN lifeos_person p ON p.per_id=ep.per_id" +
      " WHERE p.per_id IS NULL");
    const dupNames = await all(env,
      "SELECT canonical_name, COUNT(*) AS n FROM lifeos_person WHERE deleted_at IS NULL GROUP BY canonical_name HAVING COUNT(*)>1 ORDER BY n DESC LIMIT 20");
    const rawWithoutSource = await one(env,
      "SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL AND (source_ref IS NULL OR source_ref='') AND status='draft'");
    const cleanNoSource = await one(env,
      "SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL AND provenance IS NULL AND status<>'draft'");
    const assets = await one(env, "SELECT COUNT(*) AS n FROM lifeos_document WHERE deleted_at IS NULL AND doc_kind='asset'");
    const noBody = await one(env, "SELECT COUNT(*) AS n FROM lifeos_document WHERE deleted_at IS NULL AND body_included=0");
    const pendingInbox = await one(env, "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE status IN ('pending','processing','awaiting_ai')");
    const failedInbox = await one(env, "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE status='failed'");
    const awaitingUser = await one(env, "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE needs_user_action=1");
    const openConf = await one(env, "SELECT COUNT(*) AS n FROM lifeos_conflict WHERE resolution_status='open'");
    const undated = await one(env, "SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL AND (date IS NULL OR date='')");
    const noDatePrecision = await one(env, "SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL AND (date_precision IS NULL OR date_precision='' OR date_precision='unknown')");
    let usage = { calls: 0, paid_cny: 0 };
    try {
      const u = await one(env, "SELECT COUNT(*) AS calls, COALESCE(SUM(cost_cny),0) AS paid_cny FROM lifeos_ai_usage WHERE substr(ts,1,10) >= date('now','-1 day')");
      usage = { calls: (u && u.calls) || 0, paid_cny: Number((u && u.paid_cny) || 0) };
    } catch { /* 用量表还没建时不阻断健康检查 */ }
    let heartbeat = null;
    try { heartbeat = JSON.parse(await env.KV.get("meta:inbox_worker") || "null"); } catch { heartbeat = null; }

    const items = [
      { key: "db", label: "数据库", state: "ok", detail: "D1 只读探测正常，检查耗时 " + (Date.now() - t0) + "ms" },
      { key: "kv", label: "KV", state: env ? "ok" : "unknown", detail: heartbeat ? ("整理心跳 " + (heartbeat.at || "")) : "暂无整理心跳记录" },
      { key: "draft_events", label: "未确认草稿事件", state: (draftEvents && draftEvents.n) ? "attention" : "ok", count: (draftEvents && draftEvents.n) || 0, detail: "确认队列可以逐条处理" },
      { key: "awaiting_user", label: "待你确认", state: (awaitingUser && awaitingUser.n) ? "attention" : "ok", count: (awaitingUser && awaitingUser.n) || 0, detail: "只有 AI 加工结果与冲突需要你定夺，原话不需要" },
      { key: "open_conflicts", label: "来源冲突", state: (openConf && openConf.n) ? "attention" : "ok", count: (openConf && openConf.n) || 0, detail: "两版并存，系统不自行裁定" },
      { key: "inbox_pending", label: "Inbox 待整理/整理中", state: (pendingInbox && pendingInbox.n) ? "attention" : "ok", count: (pendingInbox && pendingInbox.n) || 0, detail: "每 10 分钟处理一小批" },
      { key: "inbox_failed", label: "保存失败", state: (failedInbox && failedInbox.n) ? "bad" : "ok", count: (failedInbox && failedInbox.n) || 0, detail: "失败可以重新排队" },
      { key: "orphan_links", label: "孤立人物关联", state: (orphansEp && orphansEp.n) ? "bad" : "ok", count: (orphansEp && orphansEp.n) || 0, detail: "事件人物表里指向不存在人物的记录数" },
      { key: "dup_persons", label: "重复姓名", state: (dupNames.results || []).length ? "attention" : "ok", detail: (dupNames.results || []).map((x) => x.canonical_name + "×" + x.n).join("、") || "没有同名冲突", items: dupNames.results || [] },
      { key: "raw_no_source", label: "草稿缺原始来源", state: (rawWithoutSource && rawWithoutSource.n) ? "attention" : "ok", count: (rawWithoutSource && rawWithoutSource.n) || 0 },
      { key: "clean_no_provenance", label: "已入库内容缺来源标注", state: (cleanNoSource && cleanNoSource.n) ? "attention" : "ok", count: (cleanNoSource && cleanNoSource.n) || 0 },
      { key: "assets_not_imported", label: "正文未导入的原始文件", state: "attention", count: (noBody && noBody.n) || 0, detail: "其中 doc_kind='asset' " + ((assets && assets.n) || 0) + " 条只有索引，云端读不到正文" },
      { key: "events_no_date", label: "没有时间的事件", state: (undated && undated.n) ? "attention" : "ok", count: (undated && undated.n) || 0, detail: "时间不确定的条目会排在时间线末尾并标注待补" },
      { key: "events_precision_unknown", label: "时间精度未知", state: (noDatePrecision && noDatePrecision.n) ? "attention" : "ok", count: (noDatePrecision && noDatePrecision.n) || 0 },
      { key: "ai_recent", label: "近 24 小时模型调用", state: "ok", count: usage.calls, detail: "付费支出约 " + usage.paid_cny.toFixed(4) + " 元（含估算）" }
    ];
    const bad = items.filter((x) => x.state === "bad").length;
    const attention = items.filter((x) => x.state === "attention").length;
    return json({
      ok: true, generated_at: inboxNow(),
      summary: bad ? ("有 " + bad + " 项需要处理") : attention ? ("有 " + attention + " 项可以慢慢补") : "各项正常",
      checks: items,
      safety_note: "健康检查只发现和报告，不会自动删除、合并、改名或修改人物关系。"
    });
  }

  return {
    overview, layers: overview, timeline, search, searchAll, persons, person, event,
    document, documents, rawNotes, rawNote, evidence, conflicts, list,
    syncStatus, syncRetry, recent, digest, personalization, healthChecks
  };
}
