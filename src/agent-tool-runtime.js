// ============================================================
// P2-3（2026-11-25）Agent 长任务 · 只读工具运行时
//
// 为什么独立：Workflow bundle 不能 import src/index.js（会把整个 Worker
// 入口拖进 Workflow，且测试环境会连带加载 cloudflare:workers）。
// 这里实现 7 类长任务用到的只读工具，直接查 D1，与 /m/api 的档案库同表同口径。
// 写操作一律不在这里——必须走 Worker 侧确认接口的既有 15 工具路径。
// ============================================================

import { contentSearch, archiveSearch, archiveStats } from "./lifeos-kit.js";

function clip(s, n) { return String(s == null ? "" : s).slice(0, n); }

export async function runReadTool(env, name, args = {}) {
  if (!env || !env.DB) return { ok: false, code: "no_db" };
  const a = args && typeof args === "object" ? args : {};
  const lim = (n, d, max) => Math.max(1, Math.min(max, Number(n) || d));
  try {
    switch (String(name)) {
      case "archive.stats": {
        // lifeos-kit 的 archiveStats 查的是旧 documents 表，V4 真相在 lifeos_* 表，
        // 长任务必须用后者，否则把空表当全集（P0-3 字段一致性教训）。
        const one = async (sql) => (await env.DB.prepare(sql).first().catch(() => null)) || { n: 0 };
        const events = await one("SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL");
        const persons = await one("SELECT COUNT(*) AS n FROM lifeos_person WHERE deleted_at IS NULL");
        // 文档真相在 documents（749 篇有正文）；lifeos_document 是规划中的 V4 表，
        // 目前 0 行。这里必须与 daily-batch / chunk-index 同口径，否则长任务
        // 的"档案研究/资料整理"永远查不到文档（2026-11-25 审计抓到的真 bug）。
        const docs = await one("SELECT COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')=''");
        const conflicts = await one("SELECT COUNT(*) AS n FROM lifeos_conflict WHERE resolution_status='open'");
        const proposals = await one("SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending'");
        return { ok: true, data: { events: events.n, persons: persons.n, documents: docs.n, open_conflicts: conflicts.n, pending_proposals: proposals.n, source: "lifeos_v4" } };
      }
      case "archive.search": {
        const q = clip(a.query, 80).trim();
        if (!q) return { ok: false, code: "query_required" };
        const limit = lim(a.limit, 10, 50);
        const r = await archiveSearch(env, q, { limit });
        return { ok: true, data: { query: q, searched: r.searched || "d1", results: (r.results || []).slice(0, limit), note: r.note || "" } };
      }
      case "archive.events": {
        const binds = [];
        const where = ["deleted_at IS NULL"];
        if (a.year) { where.push("date LIKE ?"); binds.push(String(a.year) + "%"); }
        if (a.category) { where.push("category=?"); binds.push(clip(a.category, 40)); }
        if (a.keyword) { where.push("(title LIKE ? OR notes LIKE ?)"); const k = "%" + clip(a.keyword, 40) + "%"; binds.push(k, k); }
        const rows = await env.DB.prepare(
          "SELECT event_id, title, date, date_precision, status, category FROM lifeos_event WHERE " +
          where.join(" AND ") + " ORDER BY date DESC LIMIT ?" + (binds.length + 1)
        ).bind(...binds, lim(a.limit, 20, 60)).all().catch(() => null);
        return { ok: true, data: { events: (rows && rows.results) || [], count: ((rows && rows.results) || []).length } };
      }
      case "archive.persons": {
        const binds = [];
        const where = ["deleted_at IS NULL"];
        if (a.query) { where.push("(canonical_name LIKE ? OR relation LIKE ?)"); const q = "%" + clip(a.query, 40) + "%"; binds.push(q, q); }
        const rows = await env.DB.prepare(
          "SELECT per_id, canonical_name, relation FROM lifeos_person WHERE " + where.join(" AND ") +
          " ORDER BY canonical_name ASC LIMIT ?" + (binds.length + 1)
        ).bind(...binds, lim(a.limit, 20, 60)).all().catch(() => null);
        return { ok: true, data: { persons: (rows && rows.results) || [], count: ((rows && rows.results) || []).length } };
      }
      case "archive.raw_notes": {
        const binds = [];
        const where = ["doc_kind='human'"];
        if (a.keyword) { where.push("title LIKE ?"); binds.push("%" + clip(a.keyword, 40) + "%"); }
        const rows = await env.DB.prepare(
          "SELECT doc_id, path, title, category FROM documents WHERE COALESCE(deleted_at,'')='' AND " + where.join(" AND ") +
          " ORDER BY updated_at DESC LIMIT ?" + (binds.length + 1)
        ).bind(...binds, lim(a.limit, 10, 30)).all().catch(() => null);
        return { ok: true, data: { notes: (rows && rows.results) || [], count: ((rows && rows.results) || []).length } };
      }
      case "archive.conflicts": {
        const binds = [];
        const where = ["resolution_status='open'"];
        if (a.entity_id) { where.push("entity_id=?"); binds.push(clip(a.entity_id, 40)); }
        const rows = await env.DB.prepare(
          "SELECT * FROM lifeos_conflict WHERE " + where.join(" AND ") + " LIMIT ?" + (binds.length + 1)
        ).bind(...binds, lim(a.limit, 20, 60)).all().catch(() => null);
        return { ok: true, data: { conflicts: (rows && rows.results) || [], count: ((rows && rows.results) || []).length } };
      }
      case "review.list": {
        const rows = await env.DB.prepare(
          "SELECT item_key, kind, status, created_at FROM confirm_cards WHERE status='pending' ORDER BY created_at DESC LIMIT ?"
        ).bind(lim(a.limit, 20, 50)).all().catch(() => null);
        return { ok: true, data: { items: (rows && rows.results) || [], count: ((rows && rows.results) || []).length } };
      }
      case "models.status": {
        const names = ["OPENAI_API_KEY", "DEEPSEEK_API_KEY", "ZHIPU_API_KEY", "GROQ_API_KEY", "DASHSCOPE_API_KEY"];
        return { ok: true, data: { configured: names.filter((k) => String(env[k] || "").trim().length >= 16), note: "只回配置名，不回任何密钥内容" } };
      }
      case "system.health": {
        const checks = {};
        const pairs = {
          events: "SELECT COUNT(*) AS n FROM lifeos_event WHERE deleted_at IS NULL",
          inbox_failed: "SELECT COUNT(*) AS n FROM lifeos_inbox WHERE status='failed'",
          queue_failed: "SELECT COUNT(*) AS n FROM system_tasks WHERE status='failed'",
          tasks_running: "SELECT COUNT(*) AS n FROM agent_tasks WHERE status IN ('running','awaiting_confirm')"
        };
        for (const [k, sql] of Object.entries(pairs)) {
          checks[k] = Number(((await env.DB.prepare(sql).first().catch(() => null)) || {}).n || 0);
        }
        return { ok: true, data: { checks, environment: env.ENVIRONMENT || "unknown" } };
      }
      case "web.none":
        return { ok: true, data: { note: "助理路径无联网工具；需外部最新信息请用聊天框的 AI 详答。" } };
      default:
        return { ok: false, code: "tool_unavailable", tool: name };
    }
  } catch (e) {
    return { ok: false, code: "tool_exception", detail: clip(String(e && e.message || e), 160) };
  }
}
