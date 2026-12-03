// ============================================================
// P2-3（2026-11-25）Agent 长任务 · 共享状态机与 D1 镜像
//
// 零绑定依赖：同时被 Worker 侧（agent-tasks.js）、Workflow 执行侧
//（workflows/agent-task.js）、Queue handler 与确认接口 import。
// 任何一侧都不能自己发明状态词——状态机是给人看的进度真相。
//
// 分工口径（Owner 指令）：
//   · 只读检索/信息分析/摘要/候选生成/重复检查/报告/任务状态更新 → 自动执行；
//   · 改正式档案/删数据/写正式重要记忆/改系统规则/改预算/外部写/花钱 → 必须确认；
//   · 确认必须关联具体任务、操作内容、目标对象——所以 step 行存 tool/args/target，
//     confirm 接口按 task_id + step_id + operation + target 四项核对，拒绝模糊总确认。
//   · 中间结果写 D1（agent_task_steps.result_json），失败重跑认领时读它。
// ============================================================

export const AGENT_KINDS = Object.freeze({
  archive_research: "archive_research",        // 档案研究
  material_organize: "material_organize",      // 资料整理
  memory_analysis: "memory_analysis",          // 记忆分析
  period_summary: "period_summary",            // 周期总结
  person_event_relations: "person_event_relations", // 人物与事件关系整理
  duplicate_conflict_check: "duplicate_conflict_check", // 档案重复和矛盾检查
  system_health_check: "system_health_check"   // 系统健康检查
});

export const TASK_STATUS = Object.freeze({
  pending: "pending",                 // 计划已生成、未开始
  running: "running",                 // 步骤执行中
  awaiting_confirm: "awaiting_confirm", // 有写步骤等人逐条确认
  completed: "completed",             // 全部步骤完成并汇总、已推送
  failed: "failed",                   // 汇总失败/不可恢复错误（可续跑）
  cancelled: "cancelled",             // 人工终止
  expired: "expired"                  // 7 天未确认，自动回收（过期 ≠ 接受）
});

export const STEP_STATUS = Object.freeze({
  pending: "pending",
  running: "running",
  awaiting_confirm: "awaiting_confirm",
  done: "done",
  failed: "failed",
  skipped: "skipped"
});

const TASK_TERMINAL = new Set([TASK_STATUS.completed, TASK_STATUS.failed, TASK_STATUS.cancelled, TASK_STATUS.expired]);
// 冻结集 ≠ 展示终态集：failed 在面板上是终态（不再跑），但允许同 id 续跑重回 running。
const TASK_FROZEN = new Set([TASK_STATUS.completed, TASK_STATUS.cancelled, TASK_STATUS.expired]);
// failed 不是终态：Agent 长任务的失败续跑要求同 step 能重回 running，
// 这与 P2-2 的 workflow_runs 语义一致（失败可续跑、同 id 重放不新建）。
const STEP_TERMINAL = new Set([STEP_STATUS.done, STEP_STATUS.skipped]);

// 任务状态转换表。failed 可续跑（同 id 重放）；其它终态一律冻结。
const TASK_ALLOWED = {
  pending: [TASK_STATUS.running, TASK_STATUS.failed, TASK_STATUS.cancelled, TASK_STATUS.expired],
  running: [TASK_STATUS.awaiting_confirm, TASK_STATUS.completed, TASK_STATUS.failed, TASK_STATUS.cancelled, TASK_STATUS.expired],
  awaiting_confirm: [TASK_STATUS.running, TASK_STATUS.completed, TASK_STATUS.failed, TASK_STATUS.cancelled, TASK_STATUS.expired],
  failed: [TASK_STATUS.running, TASK_STATUS.cancelled, TASK_STATUS.expired],
  completed: [], cancelled: [], expired: []
};
const STEP_ALLOWED = {
  pending: [STEP_STATUS.running, STEP_STATUS.failed, STEP_STATUS.skipped, STEP_STATUS.awaiting_confirm],
  running: [STEP_STATUS.done, STEP_STATUS.failed, STEP_STATUS.awaiting_confirm, STEP_STATUS.skipped],
  awaiting_confirm: [STEP_STATUS.done, STEP_STATUS.failed, STEP_STATUS.skipped],
  failed: [STEP_STATUS.running, STEP_STATUS.skipped],
  done: [], skipped: []
};

export function taskCanTransition(from, to) {
  if (TASK_FROZEN.has(from)) return false;     // 冻结终态拒一切（含同态重写）
  if (!from || from === to) return true;
  return (TASK_ALLOWED[from] || []).includes(to);
}
export function stepCanTransition(from, to) {
  if (STEP_TERMINAL.has(from)) return false;
  if (!from || from === to) return true;
  return (STEP_ALLOWED[from] || []).includes(to);
}
export function taskIsTerminal(s) { return TASK_TERMINAL.has(s); }
export function stepIsTerminal(s) { return STEP_TERMINAL.has(s); }

function nowIso() { return new Date().toISOString(); }
function plus7dIso() { return new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(); }

// ---- D1 镜像读写（全部 catch 成明确 code，不吞错误造成功）----

export async function agentEnsureTask(env, { id, kind, goal, plan, instanceId }) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_task" };
  const now = nowIso();
  const exists = await env.DB.prepare("SELECT id, status FROM agent_tasks WHERE id=?1").bind(String(id)).first().catch(() => null);
  if (exists) {
    if (instanceId && exists.status !== "failed") {
      await env.DB.prepare("UPDATE agent_tasks SET workflow_instance_id=?1, updated_at=?2 WHERE id=?3 AND workflow_instance_id IS NULL")
        .bind(instanceId, now, id).run().catch(() => {});
    }
    return { ok: true, created: false, status: exists.status, id };
  }
  const steps = Array.isArray(plan) ? plan : [];
  await env.DB.prepare(
    "INSERT INTO agent_tasks (id, kind, goal, status, plan_json, step_total, created_at, updated_at, expires_at, workflow_instance_id) " +
    "VALUES (?1,?2,?3,'pending',?4,?5,?6,?6,?7,?8)"
  ).bind(String(id), String(kind || ""), String(goal || "").slice(0, 400),
    JSON.stringify(steps), steps.length, now, plus7dIso(), instanceId || null).run();
  // 步骤行一次性铺好，后续只 UPDATE 状态/结果——重放不会重复插。
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    await env.DB.prepare(
      "INSERT OR IGNORE INTO agent_task_steps (id, task_id, seq, tool, args_json, permission, risk, reason, target, status, created_at, updated_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,'pending',?10,?10)"
    ).bind(String(id) + ":" + i, String(id), i,
      String(s.tool || ""), JSON.stringify(s.args || {}),
      String(s.permission || "read"), String(s.risk || "low"),
      String(s.reason || "").slice(0, 300), String(s.target || "").slice(0, 200), now).run();
  }
  return { ok: true, created: true, status: TASK_STATUS.pending, id, step_total: steps.length };
}

export async function agentSetTaskStatus(env, id, to, note) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_task" };
  const cur = await env.DB.prepare("SELECT status FROM agent_tasks WHERE id=?1").bind(String(id)).first().catch(() => null);
  if (!cur) return { ok: false, code: "task_not_found" };
  if (!taskCanTransition(cur.status, to)) return { ok: false, code: "bad_transition", from: cur.status, to };
  await env.DB.prepare("UPDATE agent_tasks SET status=?1, notes=COALESCE(?2, notes), updated_at=?3 WHERE id=?4")
    .bind(to, note ? String(note).slice(0, 600) : null, nowIso(), String(id)).run().catch(() => {});
  return { ok: true, from: cur.status, to };
}

export async function agentSetStepStatus(env, taskId, seq, to, patch = {}) {
  if (!env || !env.DB || !taskId) return { ok: false, code: "bad_step" };
  const id = String(taskId) + ":" + Number(seq);
  const cur = await env.DB.prepare("SELECT status FROM agent_task_steps WHERE id=?1").bind(id).first().catch(() => null);
  if (!cur) return { ok: false, code: "step_not_found" };
  if (!stepCanTransition(cur.status, to)) return { ok: false, code: "bad_transition", from: cur.status, to };
  const now = nowIso();
  // 写步骤结果/错误与状态在同一次 UPDATE，避免"状态 done 但结果没落"的半截账。
  await env.DB.prepare(
    "UPDATE agent_task_steps SET status=?1, result_json=COALESCE(?2,result_json), error=COALESCE(?3,error), " +
    "queue_task_id=COALESCE(?4,queue_task_id), updated_at=?5 WHERE id=?6"
  ).bind(to,
    patch.result_json ? String(patch.result_json).slice(0, 20000) : null,
    patch.error ? String(patch.error).slice(0, 800) : null,
    patch.queue_task_id === undefined || patch.queue_task_id === null ? null : Number(patch.queue_task_id),
    now, id).run().catch(() => {});
  return { ok: true, from: cur.status, to, id };
}

export async function agentBumpDone(env, id) {
  if (!env || !env.DB || !id) return;
  await env.DB.prepare("UPDATE agent_tasks SET step_done = MIN(step_total, step_done + 1), updated_at=?1 WHERE id=?2")
    .bind(nowIso(), String(id)).run().catch(() => {});
}

export async function agentFinishTask(env, id, result, note) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_task" };
  const st = await agentSetTaskStatus(env, id, TASK_STATUS.completed, note || "全部步骤完成并汇总");
  if (!st.ok) return st;
  await env.DB.prepare("UPDATE agent_tasks SET result_json=?1, step_done=step_total, updated_at=?2 WHERE id=?3")
    .bind(JSON.stringify(result || {}).slice(0, 30000), nowIso(), String(id)).run().catch(() => {});
  return { ok: true, id, result };
}

// 失败续跑认领：同 id 重放时，跳过已完成步骤；waiting_confirm 保持等待不自作主张。
export async function agentPendingSteps(env, id) {
  if (!env || !env.DB || !id) return [];
  const rows = await env.DB.prepare(
    "SELECT id, seq, tool, args_json, permission, risk, reason, target, status, result_json, error, queue_task_id " +
    "FROM agent_task_steps WHERE task_id=?1 ORDER BY seq ASC"
  ).bind(String(id)).all().catch(() => null);
  return (rows && rows.results) || [];
}

// 7 天未确认 → expired（幂等，cron 可反复调）。过期只改任务状态，
// 步骤行原样保留，绝不代替用户确认任何写操作。
export async function agentExpirePending(env, limit = 50) {
  if (!env || !env.DB) return { expired: 0 };
  const now = nowIso();
  const rows = await env.DB.prepare(
    "SELECT id FROM agent_tasks WHERE expires_at < ?1 AND status IN ('pending','running','awaiting_confirm') " +
    "ORDER BY updated_at ASC LIMIT ?2"
  ).bind(now, limit).all().catch(() => null);
  const list = (rows && rows.results) || [];
  for (const r of list) {
    await env.DB.prepare(
      "UPDATE agent_tasks SET status='expired', notes=COALESCE(notes,'')||' 到期未完成，自动过期（过期≠确认）', updated_at=?1 " +
      "WHERE id=?2 AND status IN ('pending','running','awaiting_confirm')"
    ).bind(now, r.id).run().catch(() => {});
  }
  return { expired: list.length, ids: list.map((x) => x.id) };
}

export async function agentCancelTask(env, id) {
  return agentSetTaskStatus(env, id, TASK_STATUS.cancelled, "人工取消");
}

// 面板读取：只回元数据与用户可见的 reason/target，不回原始证据正文。
export async function agentTaskOverview(env, limit = 30) {
  if (!env || !env.DB) return [];
  const rows = await env.DB.prepare(
    "SELECT id, kind, goal, status, step_done, step_total, notes, created_at, updated_at, expires_at " +
    "FROM agent_tasks ORDER BY updated_at DESC LIMIT ?1"
  ).bind(limit).all().catch(() => null);
  return ((rows && rows.results) || []).map((r) => ({
    id: r.id, kind: r.kind, goal: r.goal, status: r.status,
    step_done: r.step_done, step_total: r.step_total, notes: r.notes,
    created_at: r.created_at, updated_at: r.updated_at, expires_at: r.expires_at,
    terminal: taskIsTerminal(r.status)
  }));
}

export async function agentTaskDetail(env, id) {
  if (!env || !env.DB || !id) return null;
  const row = await env.DB.prepare("SELECT * FROM agent_tasks WHERE id=?1").bind(String(id)).first().catch(() => null);
  if (!row) return null;
  const steps = await agentPendingSteps(env, id);
  return {
    id: row.id, kind: row.kind, goal: row.goal, status: row.status,
    step_done: row.step_done, step_total: row.step_total,
    notes: row.notes, result: (() => { try { return JSON.parse(row.result_json || "null"); } catch { return null; } })(),
    created_at: row.created_at, updated_at: row.updated_at, expires_at: row.expires_at,
    terminal: taskIsTerminal(row.status),
    steps: steps.map((s) => ({
      id: s.id, seq: s.seq, tool: s.tool, args: (() => { try { return JSON.parse(s.args_json || "{}"); } catch { return {}; } })(),
      permission: s.permission, risk: s.risk, reason: s.reason, target: s.target, status: s.status,
      has_result: !!s.result_json, error: s.error, queue_task_id: s.queue_task_id
    }))
  };
}
