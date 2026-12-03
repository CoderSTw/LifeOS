// ============================================================
// P2-3（2026-11-25）Agent 长任务 · Worker 侧接口层
//
// 分工：
//   · agent-tasks-core.js   状态机与 D1 镜像（两边共享）
//   · workflows/agent-task.js  Workflows durable 编排（进度/等待/汇总）
//   · 本文件 Worker 侧：建任务、只读工具执行、写步骤确认落地、面板、取消
//
// 安全边界（指令硬规则）：
//   · 自动执行只限只读/分析/摘要/候选/检查/报告/状态更新——这里统一
//     由 PLAN_BUILDERS 产出的步骤 permission 决定，Workflow 不改它。
//   · 写操作（改正式档案/删数据/写正式记忆/改规则/改预算/外部写/花钱）
//     一律走 confirmAgentTask：核对 task_id + step_id + operation(tool/args)
//     + target 四项，再调用注入的 bridge.execWrite（与手动点确认同路径）。
//     Workflow 侧永远不执行写操作，只发信令。
// ============================================================

import {
  AGENT_KINDS, TASK_STATUS, STEP_STATUS, agentEnsureTask, agentSetTaskStatus,
  agentSetStepStatus, agentBumpDone, agentFinishTask, agentPendingSteps,
  agentTaskOverview, agentTaskDetail, agentCancelTask, taskIsTerminal
} from "./agent-tasks-core.js";

const MAX_STEPS = 8;
const FRESH_HOURS = 1;   // 1 小时内新建的任务留给实时助理，长任务认领更旧的

function nowIso() { return new Date().toISOString(); }
function clip(s, n) { return String(s == null ? "" : s).slice(0, n); }

// ---- 1. 计划生成：按任务类型给出确定性步骤（零模型调用、零成本）----
// 为什么不用模型生成计划：免费档下每次长任务都要先烧一次模型不划算；
// 7 类任务的工具序列是稳定的，模板化可审计、可测试、不会幻觉出不存在的工具。
// 用户目标里的关键词只用于填检索词，全部经过校验（validateToolCall 在调用前）。
const PLAN_BUILDERS = {
  [AGENT_KINDS.archive_research]: (goal) => [
    { tool: "archive.stats", args: {}, permission: "read", risk: "low", reason: "先看档案覆盖率，避免把不完整数据当全集", target: "全库统计" },
    { tool: "archive.search", args: { query: clip(goal, 80), limit: 12 }, permission: "read", risk: "low", reason: "按你的目标检索相关档案", target: clip(goal, 80) }
  ],
  [AGENT_KINDS.material_organize]: (goal) => [
    { tool: "archive.search", args: { query: clip(goal, 80), limit: 12 }, permission: "read", risk: "low", reason: "找出相关文档与事件", target: clip(goal, 80) },
    { tool: "archive.raw_notes", args: { keyword: clip(goal, 40), limit: 10 }, permission: "read", risk: "low", reason: "对照你的原话核对表述", target: "我的原话" }
  ],
  [AGENT_KINDS.memory_analysis]: (goal) => [
    { tool: "review.list", args: { limit: 20 }, permission: "read", risk: "low", reason: "盘点当前待确认的候选记忆", target: "待确认清单" },
    { tool: "archive.raw_notes", args: { keyword: clip(goal, 40), limit: 10 }, permission: "read", risk: "low", reason: "读取相关原话作对照", target: "我的原话" }
  ],
  [AGENT_KINDS.period_summary]: (goal) => [
    { tool: "archive.events", args: { limit: 40 }, permission: "read", risk: "low", reason: "拉取事件时间线", target: "人生事件" },
    { tool: "archive.stats", args: {}, permission: "read", risk: "low", reason: "核对档案覆盖范围", target: "全库统计" }
  ],
  [AGENT_KINDS.person_event_relations]: (goal) => [
    { tool: "archive.persons", args: { limit: 30 }, permission: "read", risk: "low", reason: "列出人物登记值", target: "人物档案" },
    { tool: "archive.events", args: { limit: 40 }, permission: "read", risk: "low", reason: "拉取事件核对关联", target: "人生事件" }
  ],
  [AGENT_KINDS.duplicate_conflict_check]: () => [
    { tool: "archive.conflicts", args: { limit: 20 }, permission: "read", risk: "low", reason: "列出已登记的冲突记录", target: "冲突清单" },
    { tool: "archive.persons", args: { limit: 30 }, permission: "read", risk: "low", reason: "检查人物重名与重复登记", target: "人物档案" }
  ],
  [AGENT_KINDS.system_health_check]: () => [
    { tool: "system.health", args: {}, permission: "read", risk: "low", reason: "检查数据库/通道/积压与完整性", target: "系统健康" },
    { tool: "models.status", args: {}, permission: "read", risk: "low", reason: "核对模型配置与额度口径", target: "模型状态" }
  ]
};

export function buildPlan(kind, goal) {
  const fn = PLAN_BUILDERS[kind];
  if (!fn) return { ok: false, code: "unknown_kind", allowed: Object.keys(AGENT_KINDS) };
  const plan = fn(clip(goal, 400)).slice(0, MAX_STEPS);
  return { ok: true, plan: plan.map((s) => Object.assign({}, s, {
    permission: "read",  // 模板只读，任何写步骤只能由显式确认接口插入
    risk: "low"
  })) };
}

// ---- 2. 建任务：认领 → 建镜像 → 起 Workflow（无绑定则同步降级）----
export async function createAgentTask(env, body = {}, bridge = {}) {
  if (!env || !env.DB) return { ok: false, code: "no_db" };
  const kind = String(body.kind || "").trim();
  const goal = clip(body.goal, 400).trim();
  if (!goal) return { ok: false, code: "goal_required" };
  const built = buildPlan(kind, goal);
  if (!built.ok) return built;
  if (Array.isArray(body.steps) && body.steps.length) {
    // 显式写步骤只能来自确认接口，不接受"顺手带进来"的写操作。
    if (body.steps.some((s) => s && s.permission !== "read")) {
      return { ok: false, code: "write_step_requires_confirm" };
    }
    built.plan = body.steps.slice(0, MAX_STEPS).map((s) => ({
      tool: String(s.tool || ""), args: s.args || {}, permission: "read", risk: "low",
      reason: clip(s.reason || "用户指定步骤", 300), target: clip(s.target || "", 200)
    }));
  }

  const id = "AT-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  const ensured = await agentEnsureTask(env, { id, kind, goal, plan: built.plan });
  if (!ensured.ok) return { ok: false, code: ensured.code || "task_create_failed" };
  const payload = { task_id: id, steps: built.plan.map((s, i) => Object.assign({ seq: i }, s)) };

  if (env.AGENT_TASKS && typeof env.AGENT_TASKS.create === "function") {
    try {
      const inst = await env.AGENT_TASKS.create({ id, params: payload });
      await agentSetTaskStatus(env, id, TASK_STATUS.running, "durable 流水线已受理");
      return { ok: true, task_id: id, mode: "workflow", instance_id: inst && inst.id, steps: built.plan.length };
    } catch (e) {
      const sync = await runTaskSync(env, id, built.plan, bridge, { degrade_reason: clip(String(e && e.message || e), 120) });
      return Object.assign({ task_id: id, steps: built.plan.length }, sync);
    }
  }
  const sync = await runTaskSync(env, id, built.plan, bridge, { degrade_reason: "workflows_binding_missing" });
  return Object.assign({ task_id: id, steps: built.plan.length }, sync);
}

// ---- 3. 同步降级通道：逐条执行只读步骤，写步骤留等待 ----
export async function runTaskSync(env, id, plan, bridge = {}, extra = {}) {
  await agentSetTaskStatus(env, id, TASK_STATUS.running, "同步通道：" + (extra.degrade_reason || "无 Workflows 绑定"));
  let done = 0, failed = 0, awaiting = 0;
  for (let i = 0; i < plan.length; i++) {
    const r = await executeStep(env, id, i, plan[i], bridge);
    if (r.status === STEP_STATUS.done) done++;
    else if (r.status === STEP_STATUS.awaiting_confirm) awaiting++;
    else failed++;
  }
  if (awaiting) await agentSetTaskStatus(env, id, TASK_STATUS.awaiting_confirm, "有 " + awaiting + " 条写步骤待逐条确认");
  else if (!failed) await agentFinishTask(env, id, { steps: plan.length, mode: "sync" }, "同步预检完成");
  else await agentSetTaskStatus(env, id, TASK_STATUS.failed, failed + " 条失败，可续跑");
  return { ok: true, mode: "sync", done, failed, awaiting };
}

// ---- 4. 单步执行：只读步骤真实跑工具；写步骤只标记等待，绝不代执行 ----
export async function executeStep(env, taskId, seq, step, bridge = {}) {
  const tool = String(step.tool || "");
  if (!tool) return { status: STEP_STATUS.failed, code: "empty_tool" };
  if (step.permission !== "read") {
    const st = await agentSetStepStatus(env, taskId, seq, STEP_STATUS.awaiting_confirm);
    return { status: st.ok ? STEP_STATUS.awaiting_confirm : STEP_STATUS.failed, code: st.code || "needs_confirm" };
  }
  await agentSetStepStatus(env, taskId, seq, STEP_STATUS.running);
  let result;
  try {
    result = bridge.execRead
      ? await bridge.execRead(tool, step.args || {})
      : { ok: false, code: "no_read_bridge" };
  } catch (e) {
    result = { ok: false, code: "tool_exception", detail: clip(String(e && e.message || e), 160) };
  }
  if (!result || result.ok === false) {
    await agentSetStepStatus(env, taskId, seq, STEP_STATUS.failed, {
      error: (result && (result.code + ":" + clip(result.detail, 200))) || "tool_failed"
    });
    return { status: STEP_STATUS.failed, code: result && result.code || "tool_failed" };
  }
  const marked = await agentSetStepStatus(env, taskId, seq, STEP_STATUS.done, { result_json: JSON.stringify(result).slice(0, 20000) });
  if (!marked.ok) return { status: STEP_STATUS.failed, code: marked.code,
    error: "步骤状态写入失败（" + marked.code + "），结果未采纳" };
  await agentBumpDone(env, taskId);
  return { status: STEP_STATUS.done, data: result };
}

// ---- 5. 写步骤确认：四项核对 + 同路径落地 + 唤醒 Workflow ----
// body 必须带 task_id / step_id / operation / target，缺一不可。
// operation = { tool, args }，target = step.target —— 用户在确认卡上看到的就是这些。
export async function confirmAgentTask(env, body = {}, bridge = {}) {
  if (!env || !env.DB) return { ok: false, code: "no_db" };
  const taskId = String(body.task_id || "").trim();
  const stepId = String(body.step_id || "").trim();
  const op = body.operation && typeof body.operation === "object" ? body.operation : null;
  const target = String(body.target || "").trim();
  const decision = String(body.decision || "").trim();
  if (!taskId || !stepId) return { ok: false, code: "task_and_step_required" };
  if (!op || !op.tool) return { ok: false, code: "operation_required" };
  if (!target) return { ok: false, code: "target_required" };
  if (decision !== "approve" && decision !== "reject") return { ok: false, code: "bad_decision" };

  const task = await env.DB.prepare("SELECT status, goal FROM agent_tasks WHERE id=?1").bind(taskId).first().catch(() => null);
  if (!task) return { ok: false, code: "task_not_found" };
  if (taskIsTerminal(task.status)) return { ok: false, code: "task_terminal", status: task.status,
    user_message: "这条任务已经结束（" + task.status + "），不能再确认。" };
  const step = await env.DB.prepare("SELECT * FROM agent_task_steps WHERE id=?1 AND task_id=?2").bind(stepId, taskId).first().catch(() => null);
  if (!step) return { ok: false, code: "step_not_in_task" };
  if (step.permission === "read") return { ok: false, code: "not_write_step",
    user_message: "这一步是只读步骤，无需确认。" };

  // 四项核对：工具名、参数、目标对象必须与镜像逐字一致——模糊总确认在这里被挡死。
  let stepArgs = {};
  try { stepArgs = JSON.parse(step.args_json || "{}"); } catch {}
  const opArgs = op.args && typeof op.args === "object" ? op.args : {};
  if (String(op.tool) !== String(step.tool)) return { ok: false, code: "operation_mismatch",
    user_message: "确认的操作与任务步骤不一致（工具名不符），请回到任务详情重新确认。" };
  if (JSON.stringify(opArgs) !== JSON.stringify(stepArgs)) return { ok: false, code: "operation_mismatch",
    user_message: "确认的操作参数与任务步骤不一致，请回到任务详情重新确认。" };
  if (target !== String(step.target || "")) return { ok: false, code: "target_mismatch",
    user_message: "确认的目标对象与任务步骤不一致，请回到任务详情重新确认。" };
  if (step.status !== STEP_STATUS.awaiting_confirm) return { ok: false, code: "not_awaiting", status: step.status };

  const seq = Number(step.seq);
  if (decision === "reject") {
    await agentSetStepStatus(env, taskId, seq, STEP_STATUS.skipped, { error: "用户明确拒绝该写操作" });
    await agentBumpDone(env, taskId);
    return await finishIfAllDone(env, taskId, bridge, { rejected: stepId });
  }
  const exec = bridge.execWrite
    ? await bridge.execWrite({ tool: step.tool, args: stepArgs, task_id: taskId, step_id: stepId, target })
    : { ok: false, code: "no_write_bridge" };
  if (!exec || exec.ok === false) {
    await agentSetStepStatus(env, taskId, seq, STEP_STATUS.failed, {
      error: (exec && (exec.code + ":" + clip(exec.detail, 200))) || "write_failed"
    });
    return { ok: false, code: (exec && exec.code) || "write_failed",
      user_message: "这一步没能落地（" + ((exec && exec.code) || "write_failed") + "），任务保留待确认，可稍后重试。" };
  }
  const markedDone = await agentSetStepStatus(env, taskId, seq, STEP_STATUS.done, { result_json: JSON.stringify(exec).slice(0, 20000) });
  if (!markedDone.ok) return { ok: false, code: markedDone.code, landed: false,
    user_message: "写操作已执行但步骤状态回写失败（" + markedDone.code + "），请核查任务详情后重试。" };
  await agentBumpDone(env, taskId);

  // 裁决先落地再发信令：即使 Workflow 引擎不可达，业务结果也已确定（同 P2-2）。
  let signaled = false;
  if (env.AGENT_TASKS && task.workflow_instance_id && typeof env.AGENT_TASKS.get === "function") {
    try {
      const inst = await env.AGENT_TASKS.get(task.workflow_instance_id);
      await inst.sendEvent({ type: "step_decision", payload: { step_id: stepId, decision, at: nowIso() } });
      signaled = true;
    } catch { /* 实例不可达不影响已落地的裁决 */ }
  }
  return Object.assign(await finishIfAllDone(env, taskId, bridge, { approved: stepId }),
    { mode: signaled ? "workflow_signaled" : "landed_engine_unreachable" });
}

// 所有步骤都终态 → 汇总写 result_json 并推 Push（失败不阻塞裁决本身）。
async function finishIfAllDone(env, taskId, bridge, extra) {
  const steps = await agentPendingSteps(env, taskId);
  const unfinished = steps.filter((s) => !["done", "failed", "skipped"].includes(s.status));
  if (unfinished.length) return { ok: true, landed: true, remaining: unfinished.length, ...extra };
  const summary = {
    total: steps.length,
    done: steps.filter((s) => s.status === "done").length,
    failed: steps.filter((s) => s.status === "failed").length,
    skipped: steps.filter((s) => s.status === "skipped").length,
    steps: steps.map((s) => ({ seq: s.seq, tool: s.tool, status: s.status,
      reason: s.reason, target: s.target, error: s.error }))
  };
  const fin = summary.failed
    // 有失败步骤就标 failed（可续跑），与 Workflow finalize 的口径统一。
    // 不管"其余都终态"就报 completed——那会让用户以为全部成功（不虚标）。
    ? await agentSetTaskStatus(env, taskId, TASK_STATUS.failed,
        "汇总时有 " + summary.failed + " 条步骤失败，可续跑")
    : await agentFinishTask(env, taskId, summary, "全部步骤已终态，汇总完成");
  await env.DB.prepare("UPDATE agent_tasks SET result_json=?1, step_done=step_total, updated_at=?2 WHERE id=?3")
    .bind(JSON.stringify(summary).slice(0, 30000), nowIso(), String(taskId)).run().catch(() => {});
  if (fin.ok && bridge.pushNotify) {
    try {
      await bridge.pushNotify({
        scenario: "agent_task", title: "长任务已完成",
        body: "共 " + summary.total + " 步，完成 " + summary.done + "，跳过 " + summary.skipped +
          (summary.failed ? "，失败 " + summary.failed : "") + "。",
        url: "/m#tasks", tag: "agent-" + taskId
      });
    } catch { /* 推送失败绝不改已落地的业务状态 */ }
  }
  return { ok: fin.ok, code: fin.code, landed: true, summary, ...extra };
}

export async function agentExpire(env) { return agentExpirePendingWrapper(env); }
async function agentExpirePendingWrapper(env) {
  const m = await import("./agent-tasks-core.js");
  return m.agentExpirePending(env, 50);
}

export async function agentOverview(env) { return agentTaskOverview(env, 30); }
export async function agentDetail(env, id) { return agentTaskDetail(env, id); }
export async function agentCancel(env, id) {
  const r = await agentCancelTask(env, id);
  if (!r.ok) return r;
  if (env.AGENT_TASKS && typeof env.AGENT_TASKS.get === "function") {
    const row = await env.DB.prepare("SELECT workflow_instance_id FROM agent_tasks WHERE id=?1").bind(id).first().catch(() => null);
    if (row && row.workflow_instance_id) {
      try { const inst = await env.AGENT_TASKS.get(row.workflow_instance_id); if (inst && typeof inst.terminate === "function") await inst.terminate(); } catch {}
    }
  }
  return { ok: true, task_id: id, status: TASK_STATUS.cancelled };
}
