// ============================================================
// LifeOS v3 执行层（pipeline）
//
// 分类完之后的四条出路都在这里：
//   recordUtterance — 记一笔（L0 先落地，异步整理，幂等）
//   taskIntake      — 派任务（模型出方案 → 悬赏池，幂等）
//   session*        — 跨设备会话（手机说一半，电脑接着看）
//   costPanel       — 成本面板（每天付费额度看得见才敢花）
//   hybridBoost     — 分段索引给关键词召回加一路（Phase 2）
//
// 成熟方案对照（2026-11-05 查证）：
//   · 幂等：Stripe Idempotency Keys — 客户端键 + 数据库唯一约束 + 命中即返回首次结果。
//     不靠「先查再插」的乐观判断（两台设备同时提交会双双通过）。
//     本库 lifeos_inbox.idempotency_key 本来就是 UNIQUE，直接复用，不新建表。
//   · L0/L1 分层：Letta/MemGPT 的 core vs archival、Zep 的「原始事件先入库」—
//     先存原话再加工，加工失败绝不丢用户的话。
//   · 会话持久化：ChatGPT / OpenAI ChatML 的 session + role + ts 三元组。
//   · 成本护栏：FrugalGPT 的先便宜后贵 + LiteLLM 的 budget-per-day。
// ============================================================

import { chunkSearch } from "./chunk-index.js";
import { quotaState } from "./quota.js";
import { deriveDocumentMeta, insertDocumentRow } from "./document-meta.js";
import { bjDateTime } from "./time.js";
import { getOrBuild } from "./snapshot.js";

// 成本面板快照：10 分钟内重复打开直接读快照（U-064）。
// 注：这个面板目前前端没有入口（loadCost 未被调用），留着是为了以后接上时不再整表扫。
const COST_SNAPSHOT_TTL_S = 600;

const sha256HexLocal = async (text) => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
};

// 规范化：换行统一、全角空格与零宽字符压掉、连续空白合并。
// 幂等键必须建立在规范化文本上，否则「多打一个空格」就会存成两条。
export function normalizeText(text) {
  let s = String(text == null ? "" : text);
  s = s.replace(/\r\n?/g, "\n");
  s = s.replace(/[\u00a0\u3000\u200b]/g, " ");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

// 每条日常记录都同时落一份可检索的 documents，而不是只停在 inbox。
// 这是“记一句 → 明天能问回来”的桥：inbox 是加工队列，documents 才是问答层。
// 幂等以 inbox_id 为 logical_key，重复提交不会造第二篇。
export async function ensureDailyDocument(env, { inboxId, content, source, occurredAt, now }) {
  const logicalKey = "日常记录|" + inboxId;
  const existing = await env.DB.prepare(
    "SELECT doc_id FROM documents WHERE logical_key = ?1 AND COALESCE(deleted_at,'')='' LIMIT 1"
  ).bind(logicalKey).first().catch(() => null);
  if (existing) return { doc_id: existing.doc_id, created: false };

  const docId = "doc_" + crypto.randomUUID();
  const bjDate = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const title = String(content).replace(/\s+/g, " ").trim().slice(0, 28) || "一条记录";
  const body = [
    "# 日常记录",
    "",
    "- 记录时间：" + bjDateTime(now) + "（北京时间）",
    "- 来源：" + source,
    "- Inbox：" + inboxId,
    "",
    String(content)
  ].join("\n");
  const bytes = new TextEncoder().encode(body).length;
  const sha = await sha256HexLocal(body);
  const meta = deriveDocumentMeta({
    doc_id: docId,
    path: "手机记录/" + bjDate + "/" + inboxId + ".md",
    title,
    category: "日常记录",
    source: "daily_record",
    logical_key: logicalKey,
    layer: "raw",
    authority: "L2",
    canonical: 1,
    quality_state: "verified",
    batch_id: "daily_record",
    source_model: "none"
  });
  try {
    await insertDocumentRow(env, {
      doc_id: docId,
      path: "手机记录/" + bjDate + "/" + inboxId + ".md",
      title,
      category: "日常记录",
      source: "daily_record",
      time_range: bjDate,
      content: body,
      body_bytes: bytes,
      sha256: sha,
      created: now,
      updated: now,
      created_at: now,
      updated_at: now,
      occurred_at: occurredAt || null,
      recorded_at: now
    }, meta);
    return { doc_id: docId, created: true };
  } catch (e) {
    // 唯一索引并发撞车：再查一次，查得到就按已存在处理。
    const again = await env.DB.prepare(
      "SELECT doc_id FROM documents WHERE logical_key = ?1 LIMIT 1"
    ).bind(logicalKey).first().catch(() => null);
    if (again) return { doc_id: again.doc_id, created: false };
    throw e;
  }
}

// ---------------------------------------------------------------- 记一笔
// L0：原话 + 幂等键一次性写进 lifeos_inbox（status=pending）。
// 每 10 分钟的 inbox 整理器负责 L1 抽取（人物 / 事件 / 日期 / 是否需要确认）。
// 不在这里同步调模型：手机上「说一句」要尽快有反馈，整理是后台的事。
export async function recordUtterance(env, args = {}) {
  const content = normalizeText(args.content);
  if (!content) return { ok: false, code: "empty_content" };
  // captureOnly：只当「输入账本」留档，不建日常记录文档。
  // 输入契约（2026-11-19）：每句话都先落 L0，分类只决定附加动作，不决定存不存。
  const captureOnly = !!args.captureOnly;
  const source = String(args.source || "mobile").slice(0, 64);
  const clientKey = String(args.operationId || "").trim();
  const contentHash = await sha256HexLocal(content);
  const parts = [content, source, args.occurredAt || ""];
  const idemKey = clientKey || await sha256HexLocal(parts.join("|"));
  const now = new Date().toISOString();

  // 幂等第一道：唯一键。命中就直接把首次结果还回去，绝不第二次落库。
  const dup = await env.DB
    .prepare("SELECT inbox_id, status, received_at, raw_state FROM lifeos_inbox " +
      "WHERE idempotency_key = ?1")
    .bind(idemKey).first();
  if (dup) {
    let doc = null, docError = null;
    if (!captureOnly) {
      try { doc = await ensureDailyDocument(env, { inboxId: dup.inbox_id, content, source, occurredAt: args.occurredAt || null, now }); }
      catch (e) { docError = String(e).slice(0, 160); }
    }
    return { ok: true, duplicate: true, inbox_id: dup.inbox_id, status: dup.status,
      received_at: dup.received_at, raw_state: "saved", op: idemKey,
      record_kind: args.recordKind || null,
      doc_id: doc && doc.doc_id || null, doc_error: docError };
  }

  const inboxId = "INB-" + now.replace(/[-:TZ.]/g, "").slice(0, 14) +
    "-" + Math.random().toString(36).slice(2, 8).toUpperCase();
  try {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO lifeos_inbox (inbox_id, content, source_platform, client_created_at, " +
        "received_at, status, idempotency_key, content_hash, raw_state, record_kind, record_date) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'saved',?9,?10)"
      ).bind(inboxId, content, source, args.occurredAt || null, now,
        captureOnly ? "organized" : "pending", idemKey, contentHash,
        args.recordKind || null, args.recordDate || null),
      // 会话流水：让「说过什么」在别的设备上也看得到（Phase 3）
      env.DB.prepare(
        "INSERT INTO chat_logs (role, content, model_used, provider, elapsed_ms, is_archived, " +
        "session_id, msg_key) VALUES ('user', ?, 'none', ?, 0, 0, ?, ?)"
      ).bind(content, source, String(args.sessionId || "default").slice(0, 64),
        idemKey.slice(0, 40))
    ]);
  } catch (e) {
    // 唯一约束被并发撞了：再读一次，读到就算重复，读不到才算真失败。
    const again = await env.DB.prepare("SELECT inbox_id FROM lifeos_inbox WHERE idempotency_key = ?1")
      .bind(idemKey).first();
    if (again) return { ok: true, duplicate: true, inbox_id: again.inbox_id, raw_state: "saved", op: idemKey };
    // 库里写不进去（实测 2026-11-05：D1 免费档当日 10 万行写入额度用尽）时，
    // 原话先留在 KV 缓冲，每轮 cron 再补进库。原则是「宁可多存一条，也不丢用户的话」，
    // 绝不能让额度问题变成"他说的话消失了"。
    const detail = String(e).slice(0, 200);
    if (env.KV) {
      try {
        await env.KV.put("buffered_record:" + idemKey, JSON.stringify({
          content, source, occurredAt: args.occurredAt || null,
          sessionId: args.sessionId || "default", inbox_id: inboxId, failed_at: now, detail
        }), { expirationTtl: 60 * 60 * 24 * 14 });
        return { ok: true, duplicate: false, buffered: true, inbox_id: inboxId,
          raw_state: "buffered", op: idemKey };
      } catch { /* 缓冲也写不进就如实失败 */ }
    }
    return { ok: false, code: "record_failed", detail };
  }
  let doc = null, docError = null;
  if (!captureOnly) {
    try { doc = await ensureDailyDocument(env, { inboxId, content, source, occurredAt: args.occurredAt || null, now }); }
    catch (e) { docError = String(e).slice(0, 160); }
  }
  return { ok: true, duplicate: false, inbox_id: inboxId, status: captureOnly ? "organized" : "pending",
    received_at: now, raw_state: "saved", op: idemKey,
    record_kind: args.recordKind || null,
    doc_id: doc && doc.doc_id || null, doc_error: docError };
}

// 补传 KV 缓冲的原话：额度恢复后（UTC 零点）由 cron 每轮清一小批。
// 用 surrogate 幂等键（buffered:<key>）落库，避免把缓冲键当成用户自带键；
// 内容本身已由 recordUtterance 的 14 天 TTL 保证不会无限堆积。
export async function drainBufferedRecords(env, max = 20) {
  if (!env.KV) return { ok: true, drained: 0, remaining: 0 };
  let list;
  try { list = await env.KV.list({ prefix: "buffered_record:", limit: max }); }
  catch { return { ok: false, code: "kv_list_failed" }; }
  const keys = (list && list.keys) || [];
  let drained = 0, failed = 0;
  for (const k of keys) {
    let item;
    try { item = JSON.parse(await env.KV.get(k.name)); } catch { item = null; }
    if (!item || !item.content) { try { await env.KV.delete(k.name); } catch {} continue; }
    const r = await recordUtterance(env, {
      content: item.content, source: item.source || "mobile",
      occurredAt: item.occurredAt, sessionId: item.sessionId,
      operationId: "buffered:" + String(k.name).slice("buffered_record:".length)
    });
    // buffered=true 说明还是写不进去：留着下一轮再试，不重复消耗额度。
    if (r.ok && !r.buffered) { try { await env.KV.delete(k.name); drained++; } catch {} }
    else if (r.buffered) { failed++; break; }
    else failed++;
  }
  return { ok: true, drained, failed, remaining: keys.length - drained };
}

// ---------------------------------------------------------------- 派任务
export const TASK_PLAN_SYSTEM = [
  "你是 LifeOS 的任务规划助手。用户会用一句话描述要让电脑执行的任务。",
  "先判断任务类型（检索档案 / 整理数据 / 生成文档 / 代码 / 其他），再给出可执行方案。",
  "只输出 Markdown，最多 500 字，严格用这四段：",
  "## 任务理解",
  "一句话复述目标，并列出需要哪些输入、权限或缺失信息。",
  "## 执行步骤",
  "1. ...（可执行、可核对）",
  "## 产出",
  "明确交付物：文件路径/格式/结论/数据表。",
  "## 风险",
  "可能缺什么；不要编造。",
  "不要寒暄，不要调用工具。"
].join("\n");

// 幂等：system_tasks 没有唯一键，用 KV 存「规范化原文 → 任务号」一天。
// 选 KV 不选新表：这是短期防重复提交，不是业务事实，不该进权威库。
export async function taskIntake(env, args = {}, opts = {}) {
  const content = normalizeText(args.content);
  if (!content) return { ok: false, code: "empty_content" };
  const op = await sha256HexLocal(content);
  const cacheKey = "task:op:" + op;
  if (env.KV && !args.force) {
    const hit = await env.KV.get(cacheKey);
    const id = Number(hit);
    if (id) {
      const row = await env.DB.prepare("SELECT * FROM system_tasks WHERE id = ?1").bind(id).first();
      if (row) return { ok: true, duplicate: true, task: row, plan: row.plan_preview || "", op };
    }
  }

  let plan = "";
  let modelLabel = "none";
  let degraded = false;
  if (!args.skipPlan && opts.callModel) {
    const r = await opts.callModel(env, {
      messages: [{ role: "system", content: TASK_PLAN_SYSTEM },
        { role: "user", content: content.slice(0, 2000) }],
      maxTokens: 900, temperature: 0.2, timeoutMs: 30000,
      // 2026-11-19：出方案只用免费强模型。原先默认 prefer:"deepseek" 指向付费档，
      // 又没传 freeOnly，等于派一次任务就可能扣一分钱（Owner 硬规则：只有 AI 详答能付费）。
      prefer: args.prefer || "radeon-deepseek",
      freeOnly: true
    });
    if (r && r.ok) {
      plan = String(r.text || "").trim();
      modelLabel = r.label || r.model || "free";
      degraded = !!r.degraded;
    }
  }
  // 没方案也要把任务收下：话不能丢，桌面端能看到原始诉求自己判断。
  if (!plan) plan = "## 任务理解\n（这次没生成方案，原文如下）\n\n" + content.slice(0, 800);

  const title = content.replace(/\s+/g, " ").slice(0, 60);
  const payload = { request: content, plan, model: modelLabel,
    source: args.source || "mobile_task_chat", op };
  let row;
  try {
    row = await env.DB.prepare(
      "INSERT INTO system_tasks (type, level, title, description, status, payload, created_at) " +
      "VALUES (?1, 'green', ?2, ?3, 'pending', ?4, datetime('now')) RETURNING *"
    ).bind(String(args.type || "mobile_task"), title, content.slice(0, 2000),
      JSON.stringify(payload)).first();
  } catch (e) {
    return { ok: false, code: "task_create_failed", detail: String(e).slice(0, 200) };
  }
  if (env.KV && row && row.id) {
    try { await env.KV.put(cacheKey, String(row.id), { expirationTtl: 86400 }); } catch {}
  }
  return { ok: true, duplicate: false, task: row, plan, model: modelLabel, degraded, op };
}

// ---------------------------------------------------------------- 跨设备会话
// 手机端把本地聊天推到云端（按 msg_key 幂等，重复上传等于没上传），
// 电脑端 / 新设备用 sessionLoad 拉回来接着看。
// 删除墓碑：删除会话时在 KV 留 1 小时标记。任何写入路径（前端迟到上传、另一台设备、
// 尚未结束的流式回答）在落库前查墓碑，命中就丢弃，杜绝"删了又被写回来"。
const DELETED_SESSION_PREFIX = "session:deleted:";
export async function markSessionDeleted(env, sessionId) {
  const sid = String(sessionId || "").slice(0, 64);
  if (!sid) return;
  try { if (env.KV) await env.KV.put(DELETED_SESSION_PREFIX + sid, "1", { expirationTtl: 3600 }); } catch (e) {}
}
async function isSessionDeleted(env, sessionId) {
  const sid = String(sessionId || "").slice(0, 64);
  if (!sid || !env.KV) return false;
  try { return !!(await env.KV.get(DELETED_SESSION_PREFIX + sid)); } catch (e) { return false; }
}

// 统一的会话消息幂等键：会话 + 角色 + 内容哈希。忽略前端传来的 m.k——
// 因为从云端读回的 msg_key 若再次参与拼接会生成新 key，导致同一条被存两次。
export async function sessionMsgKey(sessionId, role, content) {
  const sid = String(sessionId || "default").slice(0, 64);
  const r = role === "user" ? "user" : "assistant";
  return (sid + ":" + r + "::" + (await sha256HexLocal(content)).slice(0, 10)).slice(0, 120);
}

export async function sessionSave(env, args = {}) {
  const sessionId = String(args.session_id || "default").slice(0, 64);
  const msgs = Array.isArray(args.messages) ? args.messages.slice(-200) : [];
  if (!msgs.length) return { ok: true, saved: 0, skipped: 0 };
  if (await isSessionDeleted(env, sessionId)) return { ok: true, saved: 0, skipped: msgs.length, deleted: true };
  const statements = [];
  let skipped = 0;
  for (const m of msgs) {
    const role = m.r === "u" ? "user" : "assistant";
    const content = normalizeText(m.t).slice(0, 8000);
    if (!content) { skipped++; continue; }
    const key = await sessionMsgKey(sessionId, role, content);
    statements.push(env.DB.prepare(
      "INSERT OR IGNORE INTO chat_logs (role, content, model_used, is_archived, session_id, msg_key, created_at) " +
      "VALUES (?1, ?2, 'sync', 0, ?3, ?4, COALESCE(?5, datetime('now')))"
    ).bind(role, content, sessionId, key, m.ts || null));
    if (statements.length >= 40) break;
  }
  let written = 0;
  try {
    const rs = await env.DB.batch(statements);
    // 只统计真正插入的条数：INSERT OR IGNORE 撞唯一键时 changes=0，
    // 拿 statements.length 冒充会把「重复推送」显示成「又存了一遍」。
    written = (rs || []).reduce((a, x) => a + Number((x && x.meta && x.meta.changes) || 0), 0);
  } catch (e) {
    return { ok: false, code: "session_save_failed", detail: String(e).slice(0, 200) };
  }
  return { ok: true, saved: written, sent: statements.length, skipped };
}

// 后端在流式回答结束时落 assistant，与前端 sessionSave 用同一套 msg_key 规则：
// 前端新建回答的 m.k 为空（String(m.k||"")===""），故这里的 key 也用空档，
// 前端再把同一条回答推上来时 INSERT OR IGNORE 会命中同一 key，不会重复。
// 这样历史会话不再"只有提问没回答"——回答生成即入库，不依赖前端 2.5s 防抖上传。
export async function sessionSaveAnswer(env, sessionId, text) {
  const sid = String(sessionId || "default").slice(0, 64);
  const content = normalizeText(text).slice(0, 8000);
  if (!content || sid === "default") return { ok: true, saved: 0 };
  if (await isSessionDeleted(env, sid)) return { ok: true, saved: 0, deleted: true };
  const key = await sessionMsgKey(sid, "assistant", content);
  try {
    const rs = await env.DB.prepare(
      "INSERT OR IGNORE INTO chat_logs (role, content, model_used, is_archived, session_id, msg_key, created_at) " +
      "VALUES ('assistant', ?, 'sync', 0, ?, ?, datetime('now'))"
    ).bind(content, sid, key).run();
    return { ok: true, saved: Number((rs && rs.meta && rs.meta.changes) || 0) };
  } catch (e) {
    return { ok: false, detail: String(e).slice(0, 160) };
  }
}

export async function sessionLoad(env, args = {}) {
  const sessionId = String(args.session_id || "default").slice(0, 64);
  const limit = Math.max(1, Math.min(200, Number(args.limit) || 60));
  const r = await env.DB.prepare(
    "SELECT role, content, model_used, created_at, msg_key FROM chat_logs " +
    "WHERE session_id = ?1 ORDER BY id DESC LIMIT ?2"
  ).bind(sessionId, limit).all();
  const rows = ((r && r.results) || []).reverse().map((x) => ({
    r: x.role === "user" ? "u" : "a",
    t: String(x.content || ""),
    ts: x.created_at,
    k: x.msg_key
  }));
  return { ok: true, session_id: sessionId, count: rows.length, messages: rows };
}

export async function sessionList(env) {
  // 2026-12-03 U-064 修正：会话列表本来就是「点开抽屉才加载」（loadSessList 由手势触发），
  // 加缓存只会让「刚说完话打开看不到新会话」。所以这里不加快照，只做两件真有用的事：
  //   1) 只查最近 30 天，不再把全部历史分组一遍；
  //   2) 首句预览仍是每会话一次索引查询，不扫正文。
  // 首句预览：每个会话取最早一条 user 消息做标题来源（纯 SQL，0 token，不加表）。
  const r = await env.DB.prepare(
    "SELECT session_id, COUNT(*) AS n, MAX(created_at) AS last, " +
    "(SELECT c2.content FROM chat_logs c2 " +
    " WHERE c2.session_id = c1.session_id AND c2.role = 'user' " +
    " ORDER BY c2.id ASC LIMIT 1) AS preview " +
    "FROM chat_logs c1 " +
    "WHERE c1.session_id IS NOT NULL AND c1.session_id <> '' " +
    "AND c1.created_at >= datetime('now','-30 days') " +
    "GROUP BY c1.session_id " +
    "ORDER BY last DESC LIMIT 100"
  ).all();
  const rows = (r && r.results) || [];
  // 去重：不同 session_id 可能有相同首句（同一段对话被两台设备各存一次）。
  // 按规范化标题去重，保留该标题下时间最新的那条；不删云端原始数据。
  const seen = new Set();
  const out = [];
  for (const x of rows) {
    const key = normalizeText(x.preview || "").replace(/\s/g, "").slice(0, 40);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    out.push(x);
  }
  return { ok: true, sessions: out };
}

// ---------------------------------------------------------------- 成本面板
// 口径写死在返回里，不靠界面猜：
//   spent_today = daily_cost 当天累计（按次估算的付费花费，免费模型永远记 0）
//   by_provider = 今天真实调用次数（含免费），失败也算一次
//   trend7      = 近 7 天花费，用来看有没有失控
export async function costPanel(env) {
  return getOrBuild(env, "cost", COST_SNAPSHOT_TTL_S, () => costPanelUncached(env));
}

async function costPanelUncached(env) {
  const budget = Number(env.MODEL_DAILY_BUDGET_RMB || 0.5);
  // 额度面板一起给出：他不升付费档，那么"今天还剩多少 D1 额度"就是能不能用的第一道问题
  const d1 = await quotaState(env).catch(() => null);
  // 读不到就标读不到：面板显示 0 会被当成「今天没花钱」，那是骗人。
  // 实测 2026-11-05：D1 当日读额度打满时，这几条查询会静默返回空。
  const missing = [];
  const grab = (label, p) => Promise.resolve(p).then((v) => (v == null ? (missing.push(label), null) : v));
  // 北京日边界改成显式范围：以前写 date(ts,'+8 hours')=date('now','+8 hours')，
  // 把索引列包在函数里，ts 上的索引直接失效，每次打开成本面板都要全表扫两遍（U-064）。
  const bjDay = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const dayStartUtc = new Date(Date.parse(bjDay + "T00:00:00Z") - 8 * 3600 * 1000).toISOString();
  const dayEndUtc = new Date(Date.parse(bjDay + "T00:00:00Z") + 16 * 3600 * 1000).toISOString();
  const today = await grab('daily_cost', env.DB.prepare(
    "SELECT COALESCE(SUM(cost_rmb),0) AS spent FROM daily_cost WHERE date = ?1"
  ).bind(bjDay).first().catch(() => null));
  const calls = await grab('by_provider', env.DB.prepare(
    "SELECT provider, COUNT(*) AS n, SUM(ok) AS ok_n, ROUND(SUM(cost_cny),4) AS cny " +
    "FROM lifeos_ai_usage WHERE ts >= ?1 AND ts < ?2 " +
    "GROUP BY provider ORDER BY n DESC"
  ).bind(dayStartUtc, dayEndUtc).all().catch(() => null));
  const trend = await grab('trend7', env.DB.prepare(
    "SELECT date, ROUND(cost_rmb,4) AS spent FROM daily_cost " +
    "WHERE date >= date(?1, '-6 day') ORDER BY date DESC"
  ).bind(bjDay).all().catch(() => null));
  const total = await grab('calls_today', env.DB.prepare(
    "SELECT COUNT(*) AS n, SUM(ok) AS ok_n, ROUND(SUM(cost_cny),4) AS cny " +
    "FROM lifeos_ai_usage WHERE ts >= ?1 AND ts < ?2"
  ).bind(dayStartUtc, dayEndUtc).first().catch(() => null));
  const spent = Number((today && today.spent) || 0);
  return {
    ok: true,
    budget_rmb: budget,
    spent_today_rmb: Math.round(spent * 10000) / 10000,
    remaining_rmb: Math.max(0, Math.round((budget - spent) * 10000) / 10000),
    used_ratio: budget > 0 ? Math.min(1, spent / budget) : 0,
    paid_allowed: spent < budget,
    calls_today: Number((total && total.n) || 0),
    ok_today: Number((total && total.ok_n) || 0),
    by_provider: (calls && calls.results) || [],
    trend7: (trend && trend.results) || [],
    d1: d1 || null,
    note: "免费模型一律记 0 成本；这里的数字是按次估算口径，不是账单。",
    ...(missing.length ? { unavailable: missing,
      unavailable_note: "这几项今天读不出来（多半是 D1 当日读额度已满），数字不代表真实为零。" } : {})
  };
}

// ---------------------------------------------------------------- 分段召回（Phase 2）
// 把 FTS 的 chunk 命中折成「每篇文档的最好成绩 + 可引用的段」，
// 供上层与关键词 LIKE 分数合并。bm25() 越小（负得越多）越相关，这里翻成正数。
export async function hybridBoost(env, terms, limit = 24) {
  if (!terms || !terms.length) return { byDoc: {}, expr: "", chunks: 0 };
  let res;
  try {
    res = await chunkSearch(env, terms, limit);
  } catch (e) {
    // 索引还没建 / FTS 表不存在：这一路直接放弃，不影响原来的关键词召回。
    return { byDoc: {}, expr: "", chunks: 0, error: String(e).slice(0, 160) };
  }
  const byDoc = {};
  for (const row of res.rows) {
    const rel = Math.max(0, -Number(row.rank));
    const d = byDoc[row.doc_id] || (byDoc[row.doc_id] = { best: 0, chunks: [] });
    if (rel > d.best) d.best = rel;
    if (d.chunks.length < 3) {
      d.chunks.push({ chunk_id: row.chunk_id, seq: row.seq, rank: Number(row.rank),
        char_start: row.char_start, char_end: row.char_end, title: row.title });
    }
  }
  return { byDoc, expr: res.expr, chunks: res.rows.length };
}
