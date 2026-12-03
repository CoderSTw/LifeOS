// ============================================================
// P2-2（2026-11-24）记忆入库流水线 · Workflows durable 执行侧
//
// 这条流水线只做一件事：把一批候选记忆按顺序预检完，然后在
// waitForEvent 上等人确认（可以等很多天，关页面、实例重启都不丢），
// 收到确认信号后收尾落状态。
//
// 红线（继承 P2-2 指令，逐条工程化）：
//   · Workflow 绝不写 pinned_facts、绝不裁决业务。
//     采纳/拒绝由 Worker 侧确认接口（memory-intake.js#confirmIntakeRun）
//     复用 proposalDecide 落地——和手动点击同一条路径（版本账本 + 留痕）。
//     这里收到的 sendEvent 只是"已经有人裁决完了，你可以收尾"的信令。
//   · 每步只装一次 D1 读写 + 至多一次模型调用：Free 档每步 CPU 10ms，
//     步骤函数尽量瘦，I/O 交给 durable 引擎重试。
//   · 失败续跑：同名 step 成功后不重跑（Workflows 语义），
//     audit-one-<id> 的幂等键就是候选 id 本身，重放绝不重复入库。
//   · 7 天等待上限由 waitForEvent 的 timeout 表达；超时后运行标 expired，
//     过期 ≠ 接受。
// ============================================================

import { WorkflowEntrypoint } from "cloudflare:workers";
import { WF_STATUS } from "../memory-intake-core.js";

const WAIT_TIMEOUT = "7 days";   // 与 workflow_runs.expires_at（+7 天）同一口径

export class MemoryIntakeFlow extends WorkflowEntrypoint {
  async run(event, step) {
    const payload = event.payload || {};
    const runId = String(payload.run_id || event.instanceId || "");
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (!runId || !items.length) {
      return { ok: false, code: "bad_payload" };
    }

    // ① 认领运行（幂等：同 instanceId 重放不会新建第二条运行）。
    const runState = await step.do("claim-run", async () => {
      const core = await import("../memory-intake-core.js");
      await core.wfEnsureRun(this.env, {
        id: runId, kind: "memory_intake",
        subject: "候选记忆预检：" + items.length + " 条",
        items: items.map((x) => x.id), instanceId: event.instanceId
      });
      const st = await core.wfSetStatus(this.env, runId, WF_STATUS.auditing);
      return { ok: true, transition: st.ok ? "pending→auditing" : (st.code || "same") };
    });

    // ② 逐条预检。一条 = 一步 = 至多一次模型调用（规则判死的 0 调用）。
    //    单条失败不炸整条流水线：失败的候选留 pending，由每日批处理兜底补判。
    const auditResults = [];
    for (const it of items) {
      const one = await step.do("audit-one-" + it.id, async () => {
        const intake = await import("../memory-intake.js");
        return await intake.intakeAuditOneForRun(this.env, runId, it);
      });
      auditResults.push({ id: it.id, ...(one || {}) });
    }
    const audited = auditResults.filter((x) => x && x.audited).length;
    const skipped = auditResults.filter((x) => x && !x.audited);

    // ③ 进入等待：先落状态（面板此刻显示"等你确认"），再挂起。
    const waiting = await step.do("enter-awaiting", async () => {
      const core = await import("../memory-intake-core.js");
      const st = await core.wfSetStatus(this.env, runId, WF_STATUS.awaiting_confirm,
        "预检完成 " + audited + "/" + items.length + "，等待用户确认");
      return { awaiting: !!st.ok };
    });

    // ④ durable 等待用户确认（waitForEvent）。
    //    Worker 侧 confirmIntakeRun 落地裁决后 sendEvent 到这里。
    //    超时 = 7 天无人确认 → expired（过期 ≠ 接受，候选行仍是 pending）。
    let signal = { type: "timeout" };
    try {
      signal = await step.waitForEvent("await-user-confirm", { type: "approval", timeout: WAIT_TIMEOUT });
    } catch { signal = { type: "timeout" }; }

    // ⑤ 收尾：只读镜像状态，绝不写业务表。
    const finish = await step.do("finalize-run", async () => {
      const core = await import("../memory-intake-core.js");
      const cur = await this.env.DB.prepare("SELECT status FROM workflow_runs WHERE id=?1").bind(runId).first().catch(() => null);
      if (signal.type === "timeout" && cur && !core.wfIsTerminal(cur.status)) {
        await core.wfSetStatus(this.env, runId, WF_STATUS.expired, "7 天无人确认，自动过期（过期≠接受）");
        return { ok: true, final: WF_STATUS.expired };
      }
      // 已裁决（confirmIntakeRun 已在 Worker 侧落地并改了状态），核对镜像一致即可。
      if (cur && cur.status === WF_STATUS.awaiting_confirm) {
        // 有人发了确认但 Worker 侧未能落地（桥接缺失等极端情况）：如实标 failed，
        // 绝不在这里代猜一个裁决。
        await core.wfSetStatus(this.env, runId, WF_STATUS.failed, "收到确认信令但运行仍是 awaiting_confirm——Worker 侧未落地，请人工重试确认");
        return { ok: false, final: WF_STATUS.failed, code: "decision_not_applied" };
      }
      return { ok: true, final: cur ? cur.status : "unknown" };
    });

    return {
      ok: finish.ok, run_id: runId, audited, items: items.length,
      skipped_codes: skipped.map((s) => s.code), signal: signal.type,
      final_status: finish.final, claim: runState.transition, awaiting: waiting.awaiting
    };
  }
}
