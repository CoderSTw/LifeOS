// ============================================================
// P2-2（2026-11-24）记忆入库 Workflow · Worker 侧接口层
//
// 分工：
//   · memory-intake-core.js  状态机与 workflow_runs 镜像（两边共享）
//   · src/workflows/memory-intake.js  Workflows 类（durable 执行侧）
//   · 本文件                 Worker 侧：触发入口、确认桥接、过期回收、面板读取
//
// 为什么"认领"这一步在 Worker 侧而不是 Workflow 里：
//   认领是一次普通 D1 写（毫秒级、无等待语义），放 Workflow 里等于把一次
//   短任务塞进多步骤引擎——P2-2 指令明确「不要让 Workflow 取代所有短任务」。
//   真正需要 durable 的是「预检 → 等人（可能几天）→ 收尾」这段，交给 Workflow。
//
// 硬约束（红线，逐条有守卫）：
//   · 本文件绝不写 pinned_facts。采纳一律复用 kitBridge.proposalDecide
//     （与手动点击、批量处置同一条路径：覆盖检查 + 版本账本 + 审计留痕）。
//   · 过期 ≠ 接受：到期只标 workflow_runs.expired，候选行仍是 pending，
//     Owner 之后仍能手点裁决。
//   · Workflows 绑定缺失（本地 dev / 未来回滚）→ 优雅降级：直接同步预检，
//     不伪造 durable 能力，也不让功能不可用。
// ============================================================

import {
  WF_KIND_MEMORY_INTAKE, WF_STATUS, wfEnsureRun, wfSetStatus, wfListRuns, wfExpirePending
} from "./memory-intake-core.js";

const MAX_ITEMS_PER_RUN = 20;          // 单次流水线批量上限：进度可读、失败重放代价小
const FRESH_HOURS = 3;                 // 刚提出 3 小时内的候选不揽——人工节奏更贴合"刚提出来先看一眼"

function nowIso() { return new Date().toISOString(); }

// 结构化判死规则（与 daily-batch 预检同一口径）。
// 注意：不 import daily-batch——daily-batch 反过来 import 本文件的
// intakeAuditOneForRun（给存量 pending 兜底补判），互 import 会成环。
// 规则本体在零依赖的 junk-rules.js，这里只做调用与结论归一。
import { structuralJunk } from "./junk-rules.js";
export { structuralJunk as junkVerdictForIntake };

// ---- 1. 触发入口：认领一批 pending 候选，起一条流水线 ----
export async function startMemoryIntake(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "no_db" };
  const limit = Math.max(1, Math.min(MAX_ITEMS_PER_RUN, Number(opts.limit) || 10));
  const cutoff = new Date(Date.now() - FRESH_HOURS * 3600 * 1000).toISOString();

  // 认领条件：pending、没被别的运行锁走、创建时间早于缓冲线。
  // 新出来的候选留给每日批处理（人工节奏更贴合"刚提出来先看一眼"）。
  const cand = await env.DB.prepare(
    "SELECT p.id, p.fact_key, p.value, p.sources FROM pinned_proposal p " +
    "WHERE p.status='pending' AND p.created_at < ?1 " +
    "AND p.id NOT IN (SELECT CAST(j.value AS INTEGER) FROM workflow_runs r, json_each(r.items_json) j " +
    "                 WHERE r.status IN ('pending','auditing','awaiting_confirm')) " +
    "ORDER BY p.created_at ASC LIMIT ?2"
  ).bind(cutoff, limit).all().catch(() => null);
  const rows = (cand && cand.results) || [];
  if (!rows.length) return { ok: true, claimed: 0, reason: "no_pending_candidates" };

  const items = rows.map((r) => Number(r.id));
  const runId = "MI-" + Date.now().toString(36) + "-" + items.length;
  const ensured = await wfEnsureRun(env, {
    id: runId, kind: WF_KIND_MEMORY_INTAKE,
    subject: "候选记忆预检：" + items.length + " 条", items
  });
  if (!ensured.ok) return { ok: false, code: ensured.code || "run_create_failed" };

  const payload = { run_id: runId, items: rows.map((r) => ({ id: Number(r.id), value: String(r.value || "").slice(0, 160), fact_key: String(r.fact_key || "").slice(0, 160), sources: Number(r.sources || 0) })) };

  // 有 Workflows 绑定 → 交给 durable 引擎，等确认可以等很多天。
  if (env.MEMORY_INTAKE && typeof env.MEMORY_INTAKE.create === "function") {
    try {
      const inst = await env.MEMORY_INTAKE.create({ id: runId, params: payload });
      const bound = await wfSetStatus(env, runId, WF_STATUS.pending);   // 幂等占位，实例已受理
      return { ok: true, claimed: items.length, run_id: runId, mode: "workflow",
        instance_id: inst && inst.id, ids: items, guard: bound.code || "ok" };
    } catch (e) {
      // 引擎不可用（额度/网络）：如实降级到同步通道，不谎报 durable。
      const sync = await intakeRunSync(env, payload, { degrade_reason: String(e && e.message || e).slice(0, 120) });
      return Object.assign({ claimed: items.length, run_id: runId, ids: items }, sync);
    }
  }
  // 无绑定（本地 dev / 未开 Workflows）：同步预检。
  const sync = await intakeRunSync(env, payload, { degrade_reason: "workflows_binding_missing" });
  return Object.assign({ claimed: items.length, run_id: runId, ids: items }, sync);
}

// ---- 2. 同步降级通道：不起 Workflow，直接预检完写库 ----
// 语义差别要如实：这条通道没有"等很多天"的 durable 保证，
// 预检完成后立刻返回 awaiting_confirm，等人工裁决（或到期）。
export async function intakeRunSync(env, payload, extra = {}) {
  const runId = payload.run_id;
  const r1 = await wfSetStatus(env, runId, WF_STATUS.auditing, extra.degrade_reason ? ("同步通道：" + extra.degrade_reason) : null);
  if (!r1.ok && r1.code === "bad_transition") return { ok: false, code: r1.code, mode: "sync" };
  let done = 0, failed = 0;
  for (const it of (payload.items || [])) {
    const res = await intakeAuditOneForRun(env, runId, it);
    if (res && res.audited) done++; else failed++;
  }
  const r2 = await wfSetStatus(env, runId, WF_STATUS.awaiting_confirm, "同步预检完成 " + done + "/" + (payload.items || []).length + (failed ? "，失败 " + failed : ""));
  return { ok: r2.ok, mode: "sync", audited: done, failed, status: WF_STATUS.awaiting_confirm };
}

// ---- 3. 单条候选预检（Workflow 与同步通道共用）----
// 只做"预检"这件事：写 audit_json，不改 status、不碰 pinned_facts。
// 口径必须与 daily-batch 的 proposal_audit 完全一致，否则同一个候选
// 会被两条流水线判出两个结论——那才是真实的账目风险。
export { AUDIT_SYSTEM, auditVerdictFrom } from "./daily-batch.js";
import { auditOneProposal } from "./daily-batch.js";

export async function intakeAuditOneForRun(env, runId, item) {
  if (!env || !env.DB || !item || !item.id) return { audited: false, code: "bad_item" };
  const id = Number(item.id);
  // 先确认这条还活着（未被手动裁决 / 未被别的运行判过）——避免白烧一次模型调用。
  const row = await env.DB.prepare(
    "SELECT status, audit_json FROM pinned_proposal WHERE id=?1").bind(id).first().catch(() => null);
  if (!row) return { audited: false, code: "not_found" };
  if (row.status !== "pending") return { audited: false, code: "already_decided", status: row.status };
  if (row.audit_json) return { audited: false, code: "already_audited" };

  const r = await auditOneProposal(env, id);      // 复用 daily-batch 的实现（规则优先 + 模型兜底）
  if (r && r.ok && r.by === "rule") { await bumpAuditSafe(env, runId); return { audited: true, by: "rule" }; }
  if (r && r.ok) { await bumpAuditSafe(env, runId); return { audited: true, by: "model", verdict: r.verdict }; }
  return { audited: false, code: (r && r.code) || "audit_failed" };
}

async function bumpAuditSafe(env, runId) {
  try { const m = await import("./memory-intake-core.js"); await m.wfBumpAudit(env, runId); } catch { /* 进度不阻塞主链路 */ }
}

// ---- 4. 确认桥接：手机确认卡 → 唤醒等待中的 Workflow ----
// 规则（P2-2 指令）：用户确认必须关联具体任务/操作/对象。
// 所以入参以 run_id 为准，一个 run 对应一批明确列出的候选 id；
// 不接受"全部同意"这种没有对象的模糊确认。
export async function confirmIntakeRun(env, body = {}, kitBridge = {}) {
  if (!env || !env.DB) return { ok: false, code: "no_db" };
  const runId = String(body.run_id || "").trim();
  const decision = String(body.decision || "").trim();       // accept / reject
  if (!runId) return { ok: false, code: "run_id_required" };
  if (decision !== "accept" && decision !== "reject") return { ok: false, code: "bad_decision" };

  const run = await env.DB.prepare("SELECT * FROM workflow_runs WHERE id=?1").bind(runId).first().catch(() => null);
  if (!run) return { ok: false, code: "run_not_found" };
  if (run.status !== WF_STATUS.awaiting_confirm) {
    return { ok: false, code: "not_awaiting", status: run.status,
      user_message: "这条流水线当前不在等待确认状态（现在是 " + run.status + "）。" };
  }
  let ids = [];
  try { ids = JSON.parse(run.items_json || "[]").map(Number).filter(Number.isFinite); } catch { ids = []; }
  // 允许只确认其中一部分（逐条勾选）；不传 = 本批全部
  const chosen = Array.isArray(body.ids) && body.ids.length ? body.ids.map(Number).filter((x) => ids.includes(x)) : ids;
  if (!chosen.length) return { ok: false, code: "ids_not_in_run" };

  const payload = { decision, ids: chosen, at: nowIso() };

  // 落地与唤醒的次序（P2-2 拍板）：**裁决先落地**——用户点下确认的这一刻，
  // 走的就是手动点击同一条 proposalDecide 路径（版本账本 + 留痕 + 可撤销），
  // 反馈确定、不依赖 durable 引擎活着。sendEvent 只是叫醒还在等待的 Workflow
  // 收尾（它的 finalize 步骤核对镜像状态，绝不代猜裁决）。
  const direct = await applyIntakeDecision(env, runId, decision, chosen, kitBridge);
  if (env.MEMORY_INTAKE && run.workflow_instance_id && typeof env.MEMORY_INTAKE.get === "function") {
    try {
      const inst = await env.MEMORY_INTAKE.get(run.workflow_instance_id);
      await inst.sendEvent({ type: "approval", payload });
      return Object.assign({ mode: "workflow_signaled", run_id: runId, decision, ids: chosen }, direct);
    } catch {
      // 实例已结束/不可达不影响正确性：裁决已落地，Workflow 侧要么已自行收尾、
      // 要么到期标 expired——两种都不会误改已落地的业务状态。
      return Object.assign({ mode: "landed_engine_unreachable", run_id: runId, decision, ids: chosen }, direct);
    }
  }
  return Object.assign({ mode: "sync", run_id: runId, decision, ids: chosen }, direct);
}

// 落地裁决：一律复用 kitBridge.proposalDecide（同手动点击路径，留痕可撤销）。
async function applyIntakeDecision(env, runId, decision, ids, kitBridge) {
  const decide = kitBridge && typeof kitBridge.proposalDecide === "function" ? kitBridge.proposalDecide : null;
  if (!decide) return { ok: false, code: "no_decide_bridge" };
  let done = 0, skipped = 0;
  const results = [];
  for (const id of ids) {
    try {
      const r = await decide(env, { id, action: decision });
      if (r && r.ok) done++; else skipped++;
      results.push({ id, ok: !!(r && r.ok), code: r && r.code });
    } catch { skipped++; }
  }
  // 一条都没落地就不标终态——"确认了但实际零采纳"必须如实留在等待中让人重试，
  // 绝不能把 skipped 全员的运行粉饰成 accepted/rejected（不虚标红线）。
  if (done === 0 && skipped > 0) {
    return { ok: false, code: "no_decision_landed", run_id: runId, decision, done, skipped, results,
      user_message: "本批 " + skipped + " 条都没能落地（可能已被逐条裁决或库异常），运行保持等待，可稍后重试或逐条处理。" };
  }
  const to = decision === "accept" ? WF_STATUS.accepted : WF_STATUS.rejected;
  const st = await wfSetStatus(env, runId, to, "人工确认落地：" + done + " 条" + (skipped ? "，跳过 " + skipped : ""));
  return { ok: !!st.ok, run_id: runId, decision, done, skipped, results,
    status: decision === "accept" ? WF_STATUS.accepted : WF_STATUS.rejected };
}

// ---- 5. cron 钩子：过期回收 + 面板数据 ----
export async function expireIntakeRuns(env) { return wfExpirePending(env, 50); }
export async function intakeRunsOverview(env) { return wfListRuns(env, 20); }

// ---- 6. 手动取消（非终态才允许）----
export async function cancelIntakeRun(env, body = {}) {
  const runId = String(body.run_id || "").trim();
  if (!runId) return { ok: false, code: "run_id_required" };
  const run = await env.DB.prepare("SELECT workflow_instance_id, status FROM workflow_runs WHERE id=?1").bind(runId).first().catch(() => null);
  if (!run) return { ok: false, code: "run_not_found" };
  if (env.MEMORY_INTAKE && run.workflow_instance_id && typeof env.MEMORY_INTAKE.get === "function") {
    try { const inst = await env.MEMORY_INTAKE.get(run.workflow_instance_id); if (typeof inst.terminate === "function") await inst.terminate(); } catch { /* 实例可能已结束 */ }
  }
  const r = await wfSetStatus(env, runId, WF_STATUS.cancelled, "人工取消");
  return r.ok ? { ok: true, run_id: runId, status: WF_STATUS.cancelled } : r;
}
