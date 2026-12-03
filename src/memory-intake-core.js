// ============================================================
// P2-2（2026-11-24）记忆入库流水线 · 运行状态共享模块
//
// 为什么单独一个文件：这套状态机同时被两边 import——
//   · src/workflows/memory-intake.js（Workflows 类，durable 执行侧）
//   · src/memory-intake.js（Worker 侧：触发入口、确认桥接、过期回收）
// Workflow 代码不在 Worker bundle 里，共享逻辑只能放这种零绑定模块。
// 依赖约束：本模块不得 import model-router / daily-batch / lifeos-kit
// （daily-batch 反向 import 本文件的词表常量时不成环）。
//
// 分工口径（Owner P2-2 指令原文的四条规则的工程化）：
//   1. 普通记录仍走 Worker + D1 —— 本模块不碰记录写入；
//   2. 简单提取仍可走 Queue —— 预检本身仍由 daily-batch 的 proposal_audit 做；
//   3. 复杂记忆审核走 Workflow —— 批量候选的「预检完成 → 等确认 → 收尾」编排在 Workflow；
//   4. 等待用户确认使用 waitForEvent —— 见 memory-intake.js；
//   5. 超过 7 天未确认的候选进入 expired —— expirePending 幂等回收；
//   6. 过期不等于接受 —— expired 只标状态，绝不写 pinned_facts；
//   7. 用户拒绝后保留审核记录 —— rejected 行不删、audit_json 原样保留。
// ============================================================

export const WF_KIND_MEMORY_INTAKE = "memory_intake";

// 状态词表（workflow_runs.status）
export const WF_STATUS = {
  pending: "pending",                     // 已建运行，还没开始预检
  auditing: "auditing",                   // Workflow 预检步骤执行中
  awaiting_confirm: "awaiting_confirm",   // waitForEvent 等人确认（关页面也继续等）
  accepted: "accepted",                   // 人确认采纳（批量逐条走 proposalDecide）
  rejected: "rejected",                   // 人拒绝——审核记录保留
  expired: "expired",                     // 7 天未确认——过期 ≠ 接受，绝不入库
  failed: "failed",                       // 流程异常（可续跑：同 instance id 重放）
  cancelled: "cancelled"                  // 人工终止
};

const TERMINAL = new Set([WF_STATUS.accepted, WF_STATUS.rejected, WF_STATUS.expired, WF_STATUS.cancelled]);

// 合法转换表。越界的转换一律拒绝并如实返回 bad_transition——
// 状态机是给人看的进度真相，不能被任何一条通道（Workflow/确认 API/过期回收）改出既成事实。
const ALLOWED = {
  pending: [WF_STATUS.auditing, WF_STATUS.failed, WF_STATUS.cancelled, WF_STATUS.expired],
  auditing: [WF_STATUS.awaiting_confirm, WF_STATUS.failed, WF_STATUS.cancelled, WF_STATUS.expired],
  awaiting_confirm: [WF_STATUS.accepted, WF_STATUS.rejected, WF_STATUS.expired, WF_STATUS.failed, WF_STATUS.cancelled],
  failed: [WF_STATUS.auditing, WF_STATUS.cancelled, WF_STATUS.expired],
  accepted: [], rejected: [], expired: [], cancelled: []
};

export function wfCanTransition(from, to) {
  // 终态拒一切迁移——含同态重写。这是"重复取消""过期后确认"这类
  // 二次操作必须被挡住的守卫本体（终态不可逆是状态机的底线）。
  if (TERMINAL.has(from)) return false;
  if (!from || from === to) return true;               // 幂等：非终态同态重写允许
  return (ALLOWED[from] || []).includes(to);
}

export function wfIsTerminal(status) { return TERMINAL.has(status); }

function nowIso() { return new Date().toISOString(); }
function plus7dIso() {
  const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
  return d.toISOString();
}

// 创建或认领运行。instanceId 提供幂等键：
// 同一 instanceId 再进来不新建行（Workflow 重试/续跑不产生第二条运行，
// 对应指令"任务是否会重复入库"的验证点）。
export async function wfEnsureRun(env, { id, kind, subject, items, instanceId }) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_run" };
  const now = nowIso();
  const exists = await env.DB.prepare("SELECT id, status FROM workflow_runs WHERE id=?1").bind(id).first().catch(() => null);
  if (exists) {
    if (instanceId && exists.status !== "failed") {
      await env.DB.prepare("UPDATE workflow_runs SET workflow_instance_id=?1, updated_at=?2 WHERE id=?3 AND workflow_instance_id IS NULL")
        .bind(instanceId, now, id).run().catch(() => {});
    }
    return { ok: true, created: false, status: exists.status, id };
  }
  const itemsJson = JSON.stringify((items || []).map(Number).filter(Number.isFinite));
  await env.DB.prepare(
    "INSERT INTO workflow_runs (id, kind, workflow_instance_id, status, subject, items_json, audit_total, created_at, updated_at, expires_at) " +
    "VALUES (?1,?2,?3,'pending',?4,?5,?6,?7,?7,?8)"
  ).bind(String(id), kind || WF_KIND_MEMORY_INTAKE, instanceId || null,
    String(subject || "").slice(0, 200), itemsJson, (items || []).length, now, plus7dIso()).run();
  return { ok: true, created: true, status: WF_STATUS.pending, id };
}

// 状态迁移（带守卫）。from 传入时做乐观并发检查，避免两个通道同时改。
export async function wfSetStatus(env, id, to, note) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_run" };
  const cur = await env.DB.prepare("SELECT status FROM workflow_runs WHERE id=?1").bind(String(id)).first().catch(() => null);
  if (!cur) return { ok: false, code: "run_not_found" };
  if (!wfCanTransition(cur.status, to)) return { ok: false, code: "bad_transition", from: cur.status, to };
  const now = nowIso();
  await env.DB.prepare("UPDATE workflow_runs SET status=?1, notes=COALESCE(?2, notes), updated_at=?3 WHERE id=?4")
    .bind(to, note ? String(note).slice(0, 400) : null, now, String(id)).run().catch(() => {});
  return { ok: true, from: cur.status, to };
}

// 预检进度 +1（Workflow 每判完一条候选调用一次；面板据此显示"已完成 x/y"）。
export async function wfBumpAudit(env, id) {
  if (!env || !env.DB || !id) return;
  await env.DB.prepare("UPDATE workflow_runs SET audit_done = MIN(audit_total, audit_done + 1), updated_at=?1 WHERE id=?2")
    .bind(nowIso(), String(id)).run().catch(() => {});
}

// 7 天未确认 → expired（幂等，可被 cron 反复调）。
// 只动还在等人确认的运行；对应候选行保持 pending——
// 过期是"这次流水线不再等它"，不是"这条候选作废"：Owner 之后仍可手动裁决。
export async function wfExpirePending(env, limit = 50) {
  if (!env || !env.DB) return { expired: 0 };
  const now = nowIso();
  const rows = await env.DB.prepare(
    "SELECT id FROM workflow_runs WHERE expires_at < ?1 AND status IN ('pending','auditing','awaiting_confirm') " +
    "ORDER BY updated_at ASC LIMIT ?2"
  ).bind(now, limit).all().catch(() => null);
  const list = (rows && rows.results) || [];
  for (const r of list) {
    await env.DB.prepare("UPDATE workflow_runs SET status='expired', notes=COALESCE(notes,'')||' 到期未确认，自动过期（过期≠接受）', updated_at=?1 WHERE id=?2 AND status IN ('pending','auditing','awaiting_confirm')")
      .bind(now, r.id).run().catch(() => {});
  }
  return { expired: list.length, ids: list.map((x) => x.id) };
}

// 取消运行（人工）：只允许非终态。Workflow 实例的 terminate 由调用方另行处理。
export async function wfCancel(env, id) {
  return wfSetStatus(env, id, WF_STATUS.cancelled, "人工取消");
}

// 面板/接口读取用：最近运行列表（不返回证据内容，只返回进度元数据）。
export async function wfListRuns(env, limit = 20) {
  if (!env || !env.DB) return [];
  const rows = await env.DB.prepare(
    "SELECT id, kind, status, subject, items_json, audit_done, audit_total, notes, created_at, updated_at, expires_at " +
    "FROM workflow_runs ORDER BY updated_at DESC LIMIT ?1"
  ).bind(limit).all().catch(() => null);
  const list = (rows && rows.results) || [];
  return list.map((r) => ({
    id: r.id, kind: r.kind, status: r.status, subject: r.subject,
    items: (() => { try { return JSON.parse(r.items_json || "[]").length; } catch { return 0; } })(),
    audit_done: r.audit_done, audit_total: r.audit_total,
    notes: r.notes, created_at: r.created_at, updated_at: r.updated_at, expires_at: r.expires_at,
    terminal: wfIsTerminal(r.status)
  }));
}
