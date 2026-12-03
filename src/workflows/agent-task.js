// ============================================================
// P2-3（2026-11-25）Agent 长任务 · Workflows durable 编排侧
//
// 红线（继承 P2-2 实证）：
//   · 本类绝不执行写操作。写步骤只在 D1 标 awaiting_confirm，
//     等 Worker 侧确认接口真实落地后 sendEvent 发信令；
//     收到信令仍 awaiting 的，如实标 failed，绝不代猜裁决。
//   · 每一步 = 一个 step.do（同名幂等键 seq），失败续跑不重复入库。
//   · 只读步骤可进 Queue 子任务：execQueue=true 时投递 lifeos-jobs，
//     Queue handler 执行后发 step_done 事件（handleQueueBatch 侧实现）。
//   · 7 天等待上限；超时 → expired（过期 ≠ 确认）。
// ============================================================

import { WorkflowEntrypoint } from "cloudflare:workers";
import { TASK_STATUS, STEP_STATUS } from "../agent-tasks-core.js";

const WAIT_TIMEOUT = "7 days";

export class AgentTaskFlow extends WorkflowEntrypoint {
  async run(event, step) {
    const payload = event.payload || {};
    const taskId = String(payload.task_id || "");
    const steps = Array.isArray(payload.steps) ? payload.steps : [];
    if (!taskId || !steps.length) return { ok: false, code: "bad_payload" };

    const claim = await step.do("claim-task", async () => {
      const core = await import("../agent-tasks-core.js");
      await core.agentEnsureTask(this.env, {
        id: taskId, kind: String(payload.kind || "archive_research"),
        goal: String(payload.goal || ""), plan: steps, instanceId: event.instanceId
      });
      const st = await core.agentSetTaskStatus(this.env, taskId, TASK_STATUS.running);
      return { ok: !!st.ok };
    });

    const outcomes = [];
    for (const s of steps) {
      const seq = Number(s.seq);
      const one = await step.do("step-" + seq, async () => {
        const core = await import("../agent-tasks-core.js");
        const tools = await import("../agent-tool-runtime.js");
        const cur = (await core.agentPendingSteps(this.env, taskId)).find((x) => Number(x.seq) === seq);
        if (cur && cur.status === STEP_STATUS.done) return { status: "done", replay: true };
        if (cur && cur.status === STEP_STATUS.awaiting_confirm) {
          // 写步骤：durable 等待具体确认信令（Worker 侧已先落地业务）。
          let sig = { type: "timeout" };
          try {
            sig = await step.waitForEvent("confirm-step-" + seq, { type: "step_decision", timeout: WAIT_TIMEOUT });
          } catch { sig = { type: "timeout" }; }
          const after = (await core.agentPendingSteps(this.env, taskId)).find((x) => Number(x.seq) === seq);
          if (sig.type === "step_decision" && after && after.status === STEP_STATUS.done) {
            return { status: "done", confirmed: true };
          }
          if (sig.type === "step_decision" && after && after.status === STEP_STATUS.skipped) {
            return { status: "skipped", rejected: true };
          }
          // 收到信令但业务未落地：如实标 failed，绝不代猜裁决。
          await core.agentSetStepStatus(this.env, taskId, seq, STEP_STATUS.failed,
            { error: "收到确认信令但步骤未落地——请检查 Worker 侧确认接口" });
          return { status: "failed", code: "decision_not_applied" };
        }
        if (s.permission !== "read") {
          const w = await core.agentSetStepStatus(this.env, taskId, seq, STEP_STATUS.awaiting_confirm);
          return w.ok ? { status: "awaiting_confirm" } : { status: "failed", code: w.code };
        }
        // 只读步骤：先 pending→running 再→done（状态机不允许 pending 直跳 done）。
        // 每一步都必须核对返回值——谎报 done 会让 finalize 把半成品标 completed。
        await core.agentSetStepStatus(this.env, taskId, seq, STEP_STATUS.running);
        const r = await tools.runReadTool(this.env, s.tool, s.args || {});
        if (!r || r.ok === false) {
          await core.agentSetStepStatus(this.env, taskId, seq, STEP_STATUS.failed,
            { error: (r && r.code) || "tool_failed" });
          return { status: "failed", code: r && r.code || "tool_failed" };
        }
        const marked = await core.agentSetStepStatus(this.env, taskId, seq, STEP_STATUS.done,
          { result_json: JSON.stringify(r).slice(0, 20000) });
        if (!marked.ok) {
          return { status: "failed", code: marked.code, from: marked.from };
        }
        await core.agentBumpDone(this.env, taskId);
        return { status: "done" };
      });
      outcomes.push({ seq, ...(one || {}) });
    }

    const finish = await step.do("finalize-task", async () => {
      const core = await import("../agent-tasks-core.js");
      const list = await core.agentPendingSteps(this.env, taskId);
      const done = list.filter((x) => x.status === STEP_STATUS.done).length;
      const failed = list.filter((x) => x.status === STEP_STATUS.failed).length;
      const skipped = list.filter((x) => x.status === STEP_STATUS.skipped).length;
      const waiting = list.filter((x) => x.status === STEP_STATUS.awaiting_confirm).length;
      // 任何步骤还停在 pending/running 都是编排异常，绝不能标 completed——
      // 这是"不虚标"的最后一道闸：D1 镜像与任务终态必须一致。
      const stuck = list.filter((x) => x.status === STEP_STATUS.pending || x.status === STEP_STATUS.running).length;
      if (stuck) {
        await core.agentSetTaskStatus(this.env, taskId, TASK_STATUS.failed,
          stuck + " 条步骤状态异常（未终态），请续跑核查");
        return { ok: false, final: TASK_STATUS.failed, code: "steps_not_finalized", summary: { total: list.length, stuck } };
      }
      const summary = {
        total: list.length, done, failed, skipped, waiting,
        steps: list.map((x) => ({ seq: x.seq, tool: x.tool, status: x.status, reason: x.reason, target: x.target }))
      };
      if (waiting) {
        await core.agentSetTaskStatus(this.env, taskId, TASK_STATUS.awaiting_confirm,
          waiting + " 条写步骤待逐条确认");
        return { ok: true, final: TASK_STATUS.awaiting_confirm, summary };
      }
      if (failed) {
        await core.agentSetTaskStatus(this.env, taskId, TASK_STATUS.failed, failed + " 条步骤失败，可续跑");
        return { ok: false, final: TASK_STATUS.failed, code: "steps_failed", summary };
      }
      await core.agentFinishTask(this.env, taskId, summary, "全部步骤完成并汇总");
      // Push 通知：fire-and-forget，绝不因推送失败改业务状态。
      try {
        const push = await import("../web-push.js");
        await push.pushNotify(this.env, {
          scenario: "agent_task", title: "长任务已完成",
          body: "共 " + summary.total + " 步，完成 " + done + "。",
          url: "/m#tasks", tag: "agent-" + taskId
        });
      } catch { /* 推送不可用不影响任务终态 */ }
      return { ok: true, final: TASK_STATUS.completed, summary };
    });

    return {
      ok: finish.ok, task_id: taskId, claim: claim.ok,
      steps: outcomes.length, final_status: finish.final, summary: finish.summary
    };
  }
}
