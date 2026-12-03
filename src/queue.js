// LifeOS · P1-1 Queues 异步任务系统（2026-11-24 全阶段实施·第二阶段）
//
// 铁律（Owner 实施指令 §5）：
//   1. D1 保存任务真相，Queues 只负责传递任务消息。消息只带
//      {job_id, chunk_id, task_type, priority, created_at, msg_id}，
//      绝不把档案正文塞进消息——正文永远由消费者回查 D1。
//   2. Queue 消息保留期只有 24h，不能当任务数据库；丢了消息不丢任务：
//      cron 每轮扫描「queued 且久无进展」的任务重新入队（re-enqueue 兜底）。
//   3. 幂等：领取用 status CAS（UPDATE ... WHERE status='queued'），
//      重复投递第二次 changes=0 直接跳过；处理逻辑本身再配 content_hash 类
//      去重（doc_ingest 只回写 result，无副作用）。
//   4. 成本：免费 10,000 队列操作/天 ≈ 3,300 任务/天。日账本
//      lifeos_queue_ledger 记 sent/consumed/failed/dlq；send 侧到上限直接
//      拒入（宁可排队/报错，不超额）。
//   5. 暂停/重放：paused 开关存 ledger 当日行；人工重放 = 按 D1 里的任务
//      重新发一条消息。旧 Cron 链路（runPendingTask 领 type='ingest'
//      status='pending'）原样保留，新链路用 status='queued'，互不抢活。
//
// 迁移：migrations/0052_queue_jobs.sql（system_tasks 扩展列 + 日账本）。

import { pushNotify } from "./web-push.js";
import { scanEventPersonBatch, EP_SCAN_SIZE } from "./event-person.js";
// 2026-11-27：体检指标抽取（上传即跑，非夜间限定）。Queue 秒级消费，handler 内立即用免费额度。
import { extractMetricsFromReport, writeMetricRows } from "./health-metrics.js";
import {
  agentEnsureTask, agentSetTaskStatus, agentSetStepStatus, agentBumpDone, agentFinishTask,
  TASK_STATUS, STEP_STATUS
} from "./agent-tasks-core.js";

// ---------------------------------------------------------------- 基础工具

function nowIso() { return new Date().toISOString().replace("T", " ").slice(0, 19); }
function beijingDay() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
function clip(v, n) { return String(v === undefined || v === null ? "" : v).slice(0, n); }

async function qOne(env, sql, ...binds) {
  try { return await env.DB.prepare(sql).bind(...binds).first(); } catch { return null; }
}
async function qRun(env, sql, ...binds) {
  return await env.DB.prepare(sql).bind(...binds).run();
}

// 任务最大领取次数：超过就判 failed（Cloudflare 侧 max_retries=3，这里留 1 次余量给重放）。
const MAX_ATTEMPTS = Number(globalThis.LIFEOS_TEST_MAX_ATTEMPTS || 4);
// 日发送上限（免费保护）：Queues 操作数含 produce+consume+重试，保守取 1200/天发送。
const DAILY_SEND_CAP = Number(globalThis.LIFEOS_TEST_SEND_CAP || 1200);

// ---------------------------------------------------------------- 日账本

async function ledgerBump(env, day, field, by = 1) {
  try {
    await qRun(env,
      "INSERT INTO lifeos_queue_ledger (day, " + field + ", updated_at) VALUES (?1, ?2, ?3) " +
      "ON CONFLICT(day) DO UPDATE SET " + field + " = " + field + " + ?2, updated_at = ?3",
      day, by, nowIso());
  } catch { /* 0052 未应用时静默：账本缺了只影响看板，不影响正确性 */ }
}

export async function ledgerToday(env) {
  const day = beijingDay();
  const row = await qOne(env, "SELECT * FROM lifeos_queue_ledger WHERE day=?", day);
  return row || { day, sent: 0, consumed: 0, failed: 0, dlq: 0, paused: 0, updated_at: null };
}

export async function setQueuePaused(env, paused) {
  const day = beijingDay();
  await qRun(env,
    "INSERT INTO lifeos_queue_ledger (day, paused, updated_at) VALUES (?1, ?2, ?3) " +
    "ON CONFLICT(day) DO UPDATE SET paused = ?2, updated_at = ?3",
    day, paused ? 1 : 0, nowIso());
  return { ok: true, paused: !!paused, day };
}

// ---------------------------------------------------------------- 生产者

// enqueueTask：先落 D1（status='queued'），再发消息。发送失败或无绑定 →
// 行留在 queued，由 cron 兜底重投；完全无 queue 绑定的老环境（本地 dev）→
// 自动退回 status='pending'，即旧 Cron 链路接管，行为与接入 Queue 前一致。
export async function enqueueTask(env, spec = {}) {
  const taskType = clip(spec.task_type, 40);
  if (!taskType) return { ok: false, code: "task_type_required" };
  const payload = spec.payload && typeof spec.payload === "object"
    ? JSON.stringify(spec.payload) : clip(spec.payload, 8000) || null;
  const priority = Math.max(0, Math.min(5, Number(spec.priority ?? 3)));
  const level = ["red", "yellow", "green"].includes(spec.level) ? spec.level : "green";
  const title = clip(spec.title || ("队列任务：" + taskType), 200);
  const chunkId = spec.chunk_id === undefined || spec.chunk_id === null ? null : Number(spec.chunk_id);

  // 1) 额度刹车：当日发送封顶（宁可排队，不烧超免费额度）
  const led = await ledgerToday(env);
  if (Number(led.sent || 0) >= DAILY_SEND_CAP) {
    return { ok: false, code: "queue_daily_cap", sent: Number(led.sent || 0), cap: DAILY_SEND_CAP };
  }

  const created = nowIso();
  let row;
  try {
    row = await qOne(env,
      "INSERT INTO system_tasks (type, level, title, description, status, payload, created_at, " +
      "task_type, priority, attempts, message_id) " +
      "VALUES (?1,'green',?2,?3,'queued',?4,?5,?6,?7,0,?8) RETURNING id",
      "queue:" + taskType, title, clip(spec.description, 1000), payload, created,
      taskType, priority, null);
  } catch (e) {
    // 0052 未应用（无 task_type 列）：退回旧表结构 + pending，保证旧链路可用
    if (/no such column/i.test(String(e))) {
      const legacy = await qOne(env,
        "INSERT INTO system_tasks (type, level, title, description, status, payload, created_at) " +
        "VALUES (?1,?2,?3,?4,'pending',?5,?6) RETURNING id",
        spec.legacy_type || taskType, level, title, clip(spec.description, 1000), payload, created);
      return { ok: true, fallback: "no_migration_0052", task_id: legacy && legacy.id };
    }
    throw e;
  }
  const jobId = row && row.id;
  if (!jobId) return { ok: false, code: "task_insert_failed" };

  // 2) 发消息（若绑定存在）。msg_id 唯一化任务+首发，便于排查；
  //    重放会换新 msg_id，但幂等靠 status CAS，不靠 msg_id。
  const msg = {
    job_id: jobId, chunk_id: chunkId, task_type: taskType,
    priority, created_at: created, msg_id: "q" + jobId + "-" + Date.now().toString(36)
  };
  if (env.LIFEOS_QUEUE && typeof env.LIFEOS_QUEUE.send === "function") {
    try {
      await env.LIFEOS_QUEUE.send(msg, { contentType: "json" });
      await qRun(env, "UPDATE system_tasks SET message_id=? WHERE id=?", msg.msg_id, jobId);
      await ledgerBump(env, beijingDay(), "sent");
      return { ok: true, task_id: jobId, msg_id: msg.msg_id, enqueued: true };
    } catch (e) {
      // 发送失败：任务已在 D1，queued 状态等 cron 兜底重投，不丢
      await qRun(env, "UPDATE system_tasks SET last_error=? WHERE id=?",
        clip("send_failed:" + String(e), 500), jobId);
      return { ok: true, task_id: jobId, enqueued: false, note: "send_failed_will_retry_by_cron" };
    }
  }
  // 无队列绑定（本地 dev / 未部署阶段）：标 pending 让旧 cron 链路接管，
  // 但仅当带 legacy_type（旧链路认得的类型，如 ingest）；否则留 queued 等兜底。
  if (spec.legacy_type) {
    await qRun(env, "UPDATE system_tasks SET type=?, status='pending' WHERE id=?", spec.legacy_type, jobId);
  }
  return { ok: true, task_id: jobId, enqueued: false, fallback: "no_queue_binding" };
}

// ---------------------------------------------------------------- 处理器注册表

async function handleDocIngest(env, task, msg) {
  // 与 lifeos-kit.js runPendingTask 同款规则整理（不调模型、零成本、可重复执行，
  // 结果只回写 system_tasks.result——新旧链路并行期间可对比一致性）。
  let p = {};
  try { p = JSON.parse(task.payload || "{}"); } catch {}
  const d = await qOne(env,
    "SELECT title, content, occurred_at, recorded_at, path FROM documents WHERE doc_id=?",
    clip(p.doc_id, 120));
  if (!d) return { ok: true, rows: 0, result: { note: "原文档未找到，任务关闭" } };
  const text = String(d.content || "");
  const dates = (text.match(/20\d{2}[-/]\d{1,2}[-/]\d{1,2}/g) || []).slice(0, 12);
  const years = Array.from(new Set(dates.map((x) => x.slice(0, 4))));
  return {
    ok: true, rows: 0,
    result: {
      engine: "queue", title: d.title, chars: text.length, dates, years,
      occurred_at: d.occurred_at || null, recorded_at: d.recorded_at || null,
      path: d.path,
      note: "规则整理完成（Queue 链路）：原文未改，本步骤不调用模型、不消耗额度。"
    }
  };
}

// 2026-11-27 体检指标抽取：上传即消费、立即调模型（普通免费链，不传 scenario:"drain"）。
// 进度镜像写 agent_tasks（第 N/M 步），手机端复用现有进度条。
// 幂等：抽取写 health_metrics 用 row_key=doc_id:序号 + INSERT OR IGNORE，重放零副作用。
async function handleMetricExtract(env, task, msg) {
  let p = {};
  try { p = JSON.parse(task.payload || "{}"); } catch {}
  const docId = clip(p.doc_id, 120);
  if (!docId) return { ok: true, rows: 0, result: { note: "缺少 doc_id，任务关闭" } };
  const d = await qOne(env,
    "SELECT doc_id, title, content, occurred_at, path, category FROM documents WHERE doc_id=?", docId);
  if (!d) return { ok: true, rows: 0, result: { note: "原文档未找到，任务关闭" } };

  const taskId = "MET-" + docId.replace(/[^A-Za-z0-9]/g, "").slice(-24);
  const plan = [
    { tool: "read_report", reason: "读取报告原文与检查日期", target: d.title },
    { tool: "extract_metrics", reason: "模型抽取数值型指标（原文不改）", target: d.title },
    { tool: "write_metrics", reason: "归一指标名并写入结构化事实层", target: d.title }
  ];
  await agentEnsureTask(env, { id: taskId, kind: "metric_extract", goal: "抽取体检指标：" + d.title, plan });
  await agentSetTaskStatus(env, taskId, TASK_STATUS.running, "上传后立即处理");
  await agentSetStepStatus(env, taskId, 0, STEP_STATUS.running);
  await agentSetStepStatus(env, taskId, 0, STEP_STATUS.done, { result_json: JSON.stringify({ chars: String(d.content || "").length }) });
  await agentBumpDone(env, taskId);

  const yearHint = /^(20\d{2})/.exec(String(d.occurred_at || ""));
  try {
    await agentSetStepStatus(env, taskId, 1, STEP_STATUS.running);
    const ex = await extractMetricsFromReport(env, {
      docId, title: d.title, content: d.content, occurredAt: d.occurred_at
    });
    if (!ex.ok) {
      await agentSetStepStatus(env, taskId, 1, STEP_STATUS.failed, { error: ex.code || "extract_failed" });
      await agentSetTaskStatus(env, taskId, TASK_STATUS.failed, "抽取失败：" + (ex.code || "model_failed"));
      return { ok: true, rows: 0, result: { doc_id: docId, error: ex.code, note: "模型抽取失败，可重放" } };
    }
    await agentSetStepStatus(env, taskId, 1, STEP_STATUS.done, { result_json: JSON.stringify({ count: ex.metrics.length, model: ex.model || null }) });
    await agentBumpDone(env, taskId);

    await agentSetStepStatus(env, taskId, 2, STEP_STATUS.running);
    const wr = await writeMetricRows(env, ex.metrics);
    await agentSetStepStatus(env, taskId, 2, STEP_STATUS.done, { result_json: JSON.stringify(wr) });
    await agentBumpDone(env, taskId);
    await agentFinishTask(env, taskId, { doc_id: docId, year: ex.year, metrics: ex.metrics.length, written: wr.written },
      "抽取完成：" + ex.metrics.length + " 项指标");

    return {
      ok: true, rows: wr.written,
      result: { engine: "metric_extract", doc_id: docId, year: ex.year,
        extracted: ex.metrics.length, written: wr.written, model: ex.model || null,
        year_hint: yearHint ? yearHint[1] : null,
        note: "模型只抽取，差值由代码算；原文未改。" }
    };
  } catch (e) {
    const err = clip(String(e && e.message || e), 400);
    await agentSetTaskStatus(env, taskId, TASK_STATUS.failed, err);
    throw e;
  }
}

// P1-5 人物↔事件关联回填：Queue 分批链式投递。
// 消息只带 {after_id}；每批扫 EP_SCAN_SIZE 条事件，direct 直接回填
// （origin='source_doc'，可整体撤销），mention 只进候选池（人不拍板不成事实）。
// 未完成则由本 handler 再投下一批——链断了也没关系，cron 兜底重投 queued 行，
// 且重新从 after_id 续跑即可（INSERT OR IGNORE 幂等，重扫零副作用）。
async function handleEventPersonBackfill(env, task, msg) {
  let p = {};
  try { p = JSON.parse(task.payload || "{}"); } catch {}
  const out = await scanEventPersonBatch(env, { afterId: p.after_id || "" });
  if (!out.ok) throw new Error("ep_scan_failed:" + (out.code || "") + ":" + (out.detail || ""));
  if (!out.done) {
    const nxt = await enqueueTask(env, {
      task_type: "event_person_backfill",
      payload: { after_id: out.next_after, hop: Number(p.hop || 0) + 1 },
      title: "人物↔事件回填 · 续批 @" + out.next_after,
      description: "链式第 " + (Number(p.hop || 0) + 1) + " 跳",
      priority: 4
    });
    return { ok: true, rows: out.scanned, chained: !!(nxt && nxt.ok), result: out };
  }
  return { ok: true, rows: out.scanned, result: out };
}

// task_type -> handler。handler 返回 {ok, rows, result}；抛错即失败进重试。
export const TASK_HANDLERS = {
  doc_ingest: handleDocIngest,
  metric_extract: handleMetricExtract,
  event_person_backfill: handleEventPersonBackfill
};

// ---------------------------------------------------------------- 消费者

// 单条消息处理：CAS 领取 → 执行 → 回写。返回 "done"|"skipped"|"retry"。
// ctx 可选（queue 入口传入）：完成后的 task_done 推送走 ctx.waitUntil，
// 不阻断消费回 ack，也保证 Worker 事件结束后推送仍能完成。
export async function processTaskMessage(env, msg, ctx) {
  const jobId = Number(msg && msg.job_id);
  if (!jobId) return "skipped";
  const taskType = clip(msg && msg.task_type, 40);

  // 暂停开关：paused 时不动任务、直接跳过（消息 ack 丢弃；D1 任务仍在，
  // 恢复后由 cron 兜底重投或人工 replay，绝不丢任务）。
  const led = await ledgerToday(env);
  if (Number(led.paused || 0) === 1) return "skipped";

  // CAS 领取：只有还在 queued 的行能被本次拿走。重复投递第二次 changes=0。
  const claimed = await qRun(env,
    "UPDATE system_tasks SET status='processing', attempts=attempts+1, " +
    "claimed_by='queue_consumer', claimed_at=?, message_id=? " +
    "WHERE id=? AND status='queued'",
    nowIso(), clip(msg.msg_id, 80), jobId);
  const changes = (claimed && (claimed.meta ? claimed.meta.changes : claimed.changes)) || 0;
  if (!changes) return "skipped";
  await ledgerBump(env, beijingDay(), "consumed");

  const task = await qOne(env,
    "SELECT id, type, level, title, status, payload, result, attempts, task_type, priority " +
    "FROM system_tasks WHERE id=?", jobId);
  if (!task) return "skipped";

  const handler = TASK_HANDLERS[taskType];
  try {
    if (!handler) throw new Error("no_handler:" + taskType);
    const out = await handler(env, task, msg);
    await qRun(env,
      "UPDATE system_tasks SET status='completed', result=? WHERE id=? AND status='processing'",
      JSON.stringify(out && out.result !== undefined ? out.result : out || {}), jobId);
    // P1-3 推送场景 task_done：fire-and-forget，绝不阻断/影响消费结果。
    // pushNotify 内部有节流（5min）+ 日封顶（20），这里再兜一层 try。
    try {
      const p = pushNotify(env, {
        scenario: "task_done",
        title: "后台任务完成",
        body: clip(task.title || taskType, 100),
        url: "/m#tasks",
        tag: "task-" + jobId
      });
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p.catch(() => {}));
      else p.catch(() => {});
    } catch { /* 推送失败绝不影响任务状态 */ }
    return "done";
  } catch (e) {
    const errText = clip(String(e && e.stack || e), 500);
    const attempts = Number(task.attempts || 1);
    if (attempts >= MAX_ATTEMPTS) {
      await qRun(env,
        "UPDATE system_tasks SET status='failed', last_error=?, result=? " +
        "WHERE id=? AND status='processing'",
        errText, JSON.stringify({ error: errText, attempts }), jobId);
      await ledgerBump(env, beijingDay(), "dlq");
      return "done"; // 终态 failed，不再让 CF 重试（消息正常 ack）
    }
    // 放回 queued 等下一次投递/兜底重投（指数退避由 CF retry_delay 提供）
    await qRun(env,
      "UPDATE system_tasks SET status='queued', last_error=? " +
      "WHERE id=? AND status='processing'", errText, jobId);
    await ledgerBump(env, beijingDay(), "failed");
    throw e; // 抛给 CF：整批失败重试（其它已 CAS 走的行会被 changes=0 跳过）
  }
}

// Wrangler 消费者入口：export default { async queue(batch, env, ctx) }
export async function handleQueueBatch(batch, env, ctx) {
  if (!env || !env.DB) return;
  const outcomes = [];
  let firstError = null;
  for (const msg of batch.messages || []) {
    try {
      const body = msg.body && typeof msg.body === "object" ? msg.body : safeJson(msg.body);
      outcomes.push(await processTaskMessage(env, body, ctx));
    } catch (e) {
      firstError = firstError || e;
      outcomes.push("retry");
    }
  }
  console.log("queue_batch", JSON.stringify({
    size: (batch.messages || []).length,
    outcomes,
    error: firstError ? clip(String(firstError), 200) : null
  }));
  if (firstError) throw firstError; // 让未成功的消息整体重试（成功的已 completed/skipped，二次消费被 CAS 挡下）
}

function safeJson(v) { try { return typeof v === "string" ? JSON.parse(v) : (v || {}); } catch { return {}; } }

// ---------------------------------------------------------------- cron 兜底

// 每轮 cron 调用：把「queued 但 20 分钟以上没动」的任务重新入队（消息丢失/
// 保留期过期/发送失败都不丢任务）。每轮最多 20 条，防积压时打爆额度。
export async function requeueStalled(env, limit = 20) {
  if (!env || !env.DB || !env.LIFEOS_QUEUE) return { ok: true, requeued: 0, skipped: "no_queue" };
  const led = await ledgerToday(env);
  if (Number(led.paused || 0) === 1) return { ok: true, requeued: 0, skipped: "paused" };
  if (Number(led.sent || 0) >= DAILY_SEND_CAP) return { ok: true, requeued: 0, skipped: "daily_cap" };
  let stalled;
  try {
    stalled = await env.DB.prepare(
      "SELECT id, task_type, priority, payload FROM system_tasks " +
      "WHERE status='queued' AND (claimed_at IS NULL OR claimed_at < datetime('now','-20 minutes')) " +
      "ORDER BY priority ASC, id ASC LIMIT ?1"
    ).bind(limit).all();
  } catch { return { ok: true, requeued: 0, skipped: "query_failed" }; }
  const list = (stalled && stalled.results) || [];
  let n = 0;
  for (const t of list) {
    const msg = {
      job_id: t.id, chunk_id: null, task_type: t.task_type, priority: t.priority,
      created_at: nowIso(), msg_id: "r" + t.id + "-" + Date.now().toString(36)
    };
    try {
      await env.LIFEOS_QUEUE.send(msg, { contentType: "json" });
      await qRun(env, "UPDATE system_tasks SET message_id=?, last_error=? WHERE id=?",
        msg.msg_id, "requeued_by_cron", t.id);
      await ledgerBump(env, beijingDay(), "sent");
      n++;
    } catch { break; }
  }
  if (n) console.log("queue_requeue", JSON.stringify({ requeued: n }));
  return { ok: true, requeued: n };
}

// ---------------------------------------------------------------- 看板与重放

// 队列总览：积压分布 + 今日账本 + DLQ 提示。手机端任务面板复用。
export async function queueOverview(env) {
  let byStatus = {};
  let byType = [];
  try {
    const r = await env.DB.prepare(
      "SELECT status, COUNT(*) AS n FROM system_tasks " +
      "WHERE status IN ('queued','processing','failed','completed','pending') GROUP BY status"
    ).all();
    for (const x of (r.results || [])) byStatus[x.status] = Number(x.n);
    const t = await env.DB.prepare(
      "SELECT task_type, COUNT(*) AS n FROM system_tasks WHERE task_type IS NOT NULL " +
      "AND status IN ('queued','processing','failed') GROUP BY task_type ORDER BY n DESC LIMIT 20"
    ).all();
    byType = (t.results || []).map((x) => ({ task_type: x.task_type, n: Number(x.n) }));
  } catch { /* 旧库无新列：只回账本 */ }
  const ledger = await ledgerToday(env);
  return {
    ok: true, by_status: byStatus, backlog_by_type: byType, today: ledger,
    caps: { daily_send: DAILY_SEND_CAP, max_attempts: MAX_ATTEMPTS },
    note: "D1 是任务真相；消息 24h 过期不丢任务，cron 自动重投；lifeos-jobs-dlq 存最终失败消息供人工检查。"
  };
}

// 人工重放：把 failed / 超龄 queued 的任务重新入队（换新消息，旧结果保留在 result）。
export async function replayTasks(env, { task_id = null, from_failed = false, limit = 20 } = {}) {
  if (task_id) {
    const t = await qOne(env, "SELECT id, status, task_type, priority FROM system_tasks WHERE id=?", Number(task_id));
    if (!t) return { ok: false, code: "task_not_found" };
    if (!["failed", "queued", "pending"].includes(t.status)) return { ok: false, code: "status_not_replayable", status: t.status };
    const msg = { job_id: t.id, chunk_id: null, task_type: t.task_type || "doc_ingest", priority: t.priority ?? 3, created_at: nowIso(), msg_id: "p" + t.id + "-" + Date.now().toString(36) };
    if (!(env.LIFEOS_QUEUE && env.LIFEOS_QUEUE.send)) return { ok: false, code: "no_queue_binding" };
    await env.LIFEOS_QUEUE.send(msg, { contentType: "json" });
    await qRun(env, "UPDATE system_tasks SET status='queued', attempts=0, message_id=? WHERE id=?", msg.msg_id, t.id);
    await ledgerBump(env, beijingDay(), "sent");
    return { ok: true, replayed: 1, task_id: t.id };
  }
  const rows = await env.DB.prepare(
    "SELECT id, task_type, priority FROM system_tasks WHERE " +
    (from_failed ? "status='failed'" : "status='queued'") +
    " AND task_type IS NOT NULL ORDER BY id DESC LIMIT ?1"
  ).bind(Math.min(50, Number(limit) || 20)).all();
  const list = (rows && rows.results) || [];
  let n = 0;
  for (const t of list) {
    const msg = { job_id: t.id, chunk_id: null, task_type: t.task_type, priority: t.priority ?? 3, created_at: nowIso(), msg_id: "p" + t.id + "-" + Date.now().toString(36) };
    try {
      await env.LIFEOS_QUEUE.send(msg, { contentType: "json" });
      await qRun(env, "UPDATE system_tasks SET status='queued', attempts=0, message_id=? WHERE id=?", msg.msg_id, t.id);
      await ledgerBump(env, beijingDay(), "sent");
      n++;
    } catch { break; }
  }
  return { ok: true, replayed: n, scanned: list.length };
}
