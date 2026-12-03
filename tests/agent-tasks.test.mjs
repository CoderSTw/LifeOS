// P2-3 Agent 长任务执行引擎单元测试（不连生产、不发真实请求、零模型调用）。
// 覆盖：7 类任务计划、只读自动执行、写步骤必须确认、四项核对拒绝模糊确认、
//       拒绝留痕、确认真落地、失败不虚标、过期≠确认、终态守卫、面板不回正文。
// 运行：node tests/agent-tasks.test.mjs
import assert from "node:assert/strict";
import {
  AGENT_KINDS, TASK_STATUS, STEP_STATUS, taskCanTransition, stepCanTransition,
  agentEnsureTask, agentSetStepStatus, agentExpirePending
} from "../src/agent-tasks-core.js";
import { buildPlan, createAgentTask, confirmAgentTask, runTaskSync } from "../src/agent-tasks.js";
import { runReadTool } from "../src/agent-tool-runtime.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

function daysAgo(d) { return new Date(Date.now() - d * 24 * 3600 * 1000).toISOString(); }

// 完整内存桩：agent_tasks / agent_task_steps / 档案只读查询 / 写落地记录。
function fakeEnv(seed = {}) {
  const tasks = (seed.tasks || []).map((x) => ({ status: "pending", step_done: 0, step_total: 0,
    created_at: daysAgo(2), updated_at: daysAgo(2), expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
    reason: "", target: "", ...x }));
  const steps = (seed.steps || []).map((x) => ({ status: "pending", args_json: "{}", permission: "read",
    risk: "low", reason: "", target: "", ...x }));
  const writes = [];
  const data = seed.data || {};
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() {
      if (/FROM agent_tasks/.test(sql)) {
        // agentExpirePending 的 SELECT 带 expires_at/status 条件，桩按真实 WHERE 过滤
        // 才能测出"过期一次后不再重复回收"的幂等语义。
        if (/expires_at </.test(sql)) {
          const now = String(binds[0] || "");
          return { results: tasks.filter((x) => String(x.expires_at) < now &&
            ["pending", "running", "awaiting_confirm"].includes(x.status)) };
        }
        return { results: tasks.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))) };
      }
      if (/FROM agent_task_steps/.test(sql) && /agentExpire|expires_at/.test(sql)) return { results: [] };
      if (/FROM agent_task_steps/.test(sql)) return { results: steps.filter((s) => String(s.task_id) === String(binds[0])).sort((a, b) => a.seq - b.seq) };
      if (/FROM lifeos_event/.test(sql)) return { results: (data.events || []).slice() };
      if (/FROM lifeos_person/.test(sql)) return { results: (data.persons || []).slice() };
      if (/FROM documents|FROM lifeos_document/.test(sql)) return { results: (data.notes || []).slice() };
      if (/FROM lifeos_conflict/.test(sql)) return { results: (data.conflicts || []).slice() };
      if (/FROM confirm_cards/.test(sql)) return { results: (data.cards || []).slice() };
      if (/FROM lifeos_inbox|FROM system_tasks/.test(sql)) return { results: [] };
      return { results: [] };
    },
    async first() {
      if (/FROM agent_tasks WHERE id/.test(sql)) return tasks.find((x) => String(x.id) === String(binds[0])) || null;
      if (/FROM agent_task_steps WHERE id/.test(sql)) return steps.find((x) => String(x.id) === String(binds[0])) || null;
      if (/COUNT\(\*\)/.test(sql)) {
        if (/agent_tasks WHERE status/.test(sql)) return { n: tasks.filter((x) => ["running", "awaiting_confirm"].includes(x.status)).length };
        if (/FROM documents/.test(sql)) return { n: (data.notes || []).length };
        if (/FROM lifeos_event/.test(sql)) return { n: (data.events || []).length };
        if (/FROM lifeos_person/.test(sql)) return { n: (data.persons || []).length };
        return { n: 0 };
      }
      return null;
    },
    async run() {
      if (/INSERT INTO agent_tasks/.test(sql)) {
        tasks.push({ id: binds[0], kind: binds[1], goal: binds[2], status: "pending",
          plan_json: binds[3], step_total: Number(binds[4]), step_done: 0,
          created_at: binds[5], updated_at: binds[5], expires_at: binds[6],
          workflow_instance_id: binds[7], notes: null, result_json: null });
      }
      if (/INSERT OR IGNORE INTO agent_task_steps/.test(sql)) {
        if (!steps.some((s) => s.id === binds[0])) steps.push({ id: binds[0], task_id: binds[1],
          seq: Number(binds[2]), tool: binds[3], args_json: binds[4], permission: binds[5],
          risk: binds[6], reason: binds[7], target: binds[8], status: "pending",
          result_json: null, error: null, queue_task_id: null, created_at: binds[9], updated_at: binds[9] });
      }
      if (/UPDATE agent_tasks SET workflow_instance_id/.test(sql)) {
        const x = tasks.find((r) => String(r.id) === String(binds[2]));
        if (x && !x.workflow_instance_id) x.workflow_instance_id = binds[0];
      }
      if (/UPDATE agent_tasks SET status=\?1/.test(sql)) {
        const x = tasks.find((r) => String(r.id) === String(binds[binds.length - 1]));
        if (x) { x.status = binds[0]; if (binds[1]) x.notes = String(binds[1]); x.updated_at = new Date().toISOString(); }
      }
      if (/UPDATE agent_tasks SET result_json/.test(sql)) {
        const x = tasks.find((r) => String(r.id) === String(binds[binds.length - 1]));
        if (x) { x.result_json = binds[0]; x.step_done = x.step_total; }
      }
      if (/step_done = MIN/.test(sql)) {
        const x = tasks.find((r) => String(r.id) === String(binds[1]));
        if (x) x.step_done = Math.min(x.step_total, Number(x.step_done) + 1);
      }
      if (/UPDATE agent_task_steps SET status/.test(sql)) {
        const x = steps.find((s) => s.id === binds[binds.length - 1]);
        if (x) {
          x.status = binds[0]; x.result_json = binds[1] || x.result_json;
          x.error = binds[2] || x.error; x.queue_task_id = binds[3] === null ? x.queue_task_id : binds[3];
          x.updated_at = new Date().toISOString();
        }
      }
      if (/status='expired'/.test(sql)) {
        const x = tasks.find((r) => String(r.id) === String(binds[1]));
        if (x && ["pending", "running", "awaiting_confirm"].includes(x.status)) {
          x.status = "expired"; x.notes = String(x.notes || "") + " 到期未完成，自动过期（过期≠确认）";
        }
      }
      return { meta: { changes: 1 } };
    }
  });
  const env = {
    DB: { prepare: (sql) => stmt(sql, []) },
    ENVIRONMENT: "test",
    _tasks: tasks, _steps: steps, _writes: writes
  };
  const bridge = {
    execRead: (tool, args) => runReadTool(env, tool, args),
    execWrite: async (op) => { writes.push(op); return { ok: true, wrote: op.tool, target: op.target }; }
  };
  return { env, bridge };
}

console.log("agent-tasks (P2-3)");

await t("7 类任务计划全部可生成，步骤合法且只读", async () => {
  const kinds = Object.values(AGENT_KINDS);
  assert.equal(kinds.length, 7);
  for (const k of kinds) {
    const p = buildPlan(k, "整理我的档案");
    assert.equal(p.ok, true, k + " 应能生成计划: " + JSON.stringify(p));
    assert.ok(p.plan.length >= 2 && p.plan.length <= 8, k + " 步骤数应在 2-8");
    assert.ok(p.plan.every((s) => s.permission === "read" && s.risk === "low"), k + " 模板步骤必须只读低风险");
  }
  assert.equal(buildPlan("unknown_kind", "x").ok, false);
});

await t("建任务：镜像行与步骤行一次铺好，按 id 幂等", async () => {
  const { env, bridge } = fakeEnv();
  const r = await createAgentTask(env, { kind: AGENT_KINDS.archive_research, goal: "查我的学历" }, bridge);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.mode, "sync");
  assert.equal(env._tasks.length, 1);
  assert.equal(env._steps.length, 2);
  const again = await agentEnsureTask(env, { id: r.task_id, kind: "x", goal: "x", plan: [] });
  assert.equal(again.created, false);
  assert.equal(env._tasks.length, 1, "同 id 重放不新建任务行");
});

await t("只读步骤自动执行：真实查到 D1 数据并写中间结果", async () => {
  const { env, bridge } = fakeEnv({ data: { events: [{ event_id: "EVT-1", title: "毕业", date: "2016-06-01" }] } });
  const r = await createAgentTask(env, { kind: AGENT_KINDS.period_summary, goal: "总结我的经历" }, bridge);
  assert.equal(r.ok, true);
  assert.equal(r.done >= 1, true, "只读步骤应自动完成: " + JSON.stringify(r));
  const evStep = env._steps.find((s) => s.tool === "archive.events");
  assert.equal(evStep.status, "done");
  assert.match(String(evStep.result_json), /EVT-1/, "中间结果必须写进 D1 供续跑/汇总");
});

await t("写步骤绝不自动执行：只标 awaiting_confirm，零写入", async () => {
  const { env } = fakeEnv();
  await agentEnsureTask(env, { id: "AT-W", kind: "memory_analysis", goal: "写正式记忆",
    plan: [{ tool: "review.decide", args: { item_key: "C-1", action: "confirm" }, permission: "write_confirm", risk: "high", reason: "测试", target: "候选 C-1" }] });
  const r = await runTaskSync(env, "AT-W", [{ tool: "review.decide", args: { item_key: "C-1", action: "confirm" }, permission: "write_confirm", risk: "high", reason: "测试", target: "候选 C-1" }], {});
  assert.equal(r.awaiting, 1);
  assert.equal(env._steps[0].status, "awaiting_confirm");
  assert.equal(env._writes.length, 0, "未经确认绝不写库");
});

await t("模糊总确认被拒：缺 task_id/step_id/operation/target 逐项挡住", async () => {
  const { env, bridge } = fakeEnv({ tasks: [{ id: "AT-1", status: "awaiting_confirm" }],
    steps: [{ id: "AT-1:0", task_id: "AT-1", seq: 0, tool: "review.decide",
      args_json: JSON.stringify({ item_key: "C-1", action: "confirm" }),
      permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }] });
  const cases = [
    [{}, "task_and_step_required"],
    [{ task_id: "AT-1" }, "task_and_step_required"],
    [{ task_id: "AT-1", step_id: "AT-1:0" }, "operation_required"],
    [{ task_id: "AT-1", step_id: "AT-1:0", operation: { tool: "review.decide", args: { item_key: "C-1", action: "confirm" } } }, "target_required"]
  ];
  for (const [body, code] of cases) {
    const r = await confirmAgentTask(env, body, bridge);
    assert.equal(r.ok, false); assert.equal(r.code, code, JSON.stringify(body));
  }
  assert.equal(env._writes.length, 0);
});

await t("确认关联具体任务/操作/对象：工具名/参数/目标任一不符都拒绝", async () => {
  const { env, bridge } = fakeEnv({ tasks: [{ id: "AT-1", status: "awaiting_confirm" }],
    steps: [{ id: "AT-1:0", task_id: "AT-1", seq: 0, tool: "review.decide",
      args_json: JSON.stringify({ item_key: "C-1", action: "confirm" }),
      permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }] });
  const good = { task_id: "AT-1", step_id: "AT-1:0", decision: "approve", target: "候选 C-1",
    operation: { tool: "review.decide", args: { item_key: "C-1", action: "confirm" } } };
  for (const [patch, code] of [
    [{ task_id: "AT-OTHER" }, "task_not_found"],
    [{ step_id: "AT-1:9" }, "step_not_in_task"],
    [{ operation: { tool: "record.save_note", args: { item_key: "C-1", action: "confirm" } } }, "operation_mismatch"],
    [{ operation: { tool: "review.decide", args: { item_key: "C-999", action: "confirm" } } }, "operation_mismatch"],
    [{ target: "另一个对象" }, "target_mismatch"]
  ]) {
    const r = await confirmAgentTask(env, Object.assign({}, good, patch), bridge);
    assert.equal(r.ok, false, JSON.stringify(patch)); assert.equal(r.code, code);
  }
  assert.equal(env._writes.length, 0, "任何错配都不得落地");
});

await t("approve 落地：走注入的写路径、步骤 done、任务 completed、推 Push", async () => {
  const pushed = [];
  const { env, bridge } = fakeEnv({ tasks: [{ id: "AT-1", status: "awaiting_confirm" }],
    steps: [{ id: "AT-1:0", task_id: "AT-1", seq: 0, tool: "review.decide",
      args_json: JSON.stringify({ item_key: "C-1", action: "confirm" }),
      permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }] });
  bridge.pushNotify = async (x) => { pushed.push(x); return { ok: true }; };
  const r = await confirmAgentTask(env, { task_id: "AT-1", step_id: "AT-1:0", decision: "approve", target: "候选 C-1",
    operation: { tool: "review.decide", args: { item_key: "C-1", action: "confirm" } } }, bridge);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(env._writes.length, 1);
  assert.equal(env._writes[0].target, "候选 C-1");
  assert.equal(env._steps[0].status, "done");
  assert.equal(env._tasks[0].status, "completed");
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0].scenario, "agent_task");
});

await t("reject 留痕：标 skipped 不写库，理由入库，任务 completed", async () => {
  const { env, bridge } = fakeEnv({ tasks: [{ id: "AT-1", status: "awaiting_confirm" }],
    steps: [{ id: "AT-1:0", task_id: "AT-1", seq: 0, tool: "review.decide",
      args_json: JSON.stringify({ item_key: "C-1", action: "confirm" }),
      permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }] });
  const r = await confirmAgentTask(env, { task_id: "AT-1", step_id: "AT-1:0", decision: "reject", target: "候选 C-1",
    operation: { tool: "review.decide", args: { item_key: "C-1", action: "confirm" } } }, bridge);
  assert.equal(r.ok, true);
  assert.equal(env._writes.length, 0);
  assert.equal(env._steps[0].status, "skipped");
  assert.match(String(env._steps[0].error), /拒绝/);
  assert.equal(env._tasks[0].status, "completed");
});

await t("终态冻结：completed 后重复确认被拒，状态机拒绝一切终态迁移", async () => {
  const { env, bridge } = fakeEnv({ tasks: [{ id: "AT-1", status: "completed" }],
    steps: [{ id: "AT-1:0", task_id: "AT-1", seq: 0, tool: "review.decide",
      args_json: "{}", permission: "write_confirm", target: "候选 C-1", status: "done" }] });
  const r = await confirmAgentTask(env, { task_id: "AT-1", step_id: "AT-1:0", decision: "approve", target: "候选 C-1",
    operation: { tool: "review.decide", args: {} } }, bridge);
  assert.equal(r.ok, false); assert.equal(r.code, "task_terminal");
  assert.equal(taskCanTransition("completed", "running"), false);
  assert.equal(taskCanTransition("expired", "expired"), false);
  assert.equal(stepCanTransition("done", "done"), false);
  assert.equal(stepCanTransition("failed", "running"), true, "失败步骤允许续跑");
});

await t("过期 ≠ 确认：7 天未确认只标 expired，步骤不自动 done，不写库", async () => {
  const { env, bridge } = fakeEnv({
    tasks: [{ id: "AT-OLD", status: "awaiting_confirm", expires_at: daysAgo(1) }],
    steps: [{ id: "AT-OLD:0", task_id: "AT-OLD", seq: 0, tool: "review.decide",
      args_json: "{}", permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }]
  });
  const r = await agentExpirePending(env);
  assert.equal(r.expired, 1);
  assert.equal(env._tasks[0].status, "expired");
  assert.match(String(env._tasks[0].notes), /过期≠确认/);
  assert.equal(env._steps[0].status, "awaiting_confirm", "过期绝不代替用户确认步骤");
  assert.equal(env._writes.length, 0);
  const again = await agentExpirePending(env);
  assert.equal(again.expired, 0, "幂等：过期后不再重复回收");
});

await t("模型/工具失败不虚标：步骤标 failed，任务标 failed 可续跑", async () => {
  const { env } = fakeEnv();
  const plan = [{ tool: "archive.search", args: { query: "x" }, permission: "read", risk: "low", reason: "测试", target: "x" }];
  await agentEnsureTask(env, { id: "AT-F", kind: AGENT_KINDS.archive_research, goal: "失败测试", plan });
  const r = await runTaskSync(env, "AT-F", plan, { execRead: async () => ({ ok: false, code: "tool_failed" }) });
  assert.equal(r.failed, 1);
  assert.equal(env._tasks[0].status, "failed");
  assert.equal(env._steps[0].status, "failed");
  assert.match(String(env._steps[0].error), /tool_failed/);
  assert.equal(taskCanTransition("failed", "running"), true, "失败任务可续跑");
});

await t("文档查询走真相表 documents：V4 空表不能让档案研究查不到文档", async () => {
  const { env } = fakeEnv({ data: { notes: [{ doc_id: "DOC-1", title: "我的毕业论文", path: "/学历/论文.md", category: "学历" }] } });
  const r = await runReadTool(env, "archive.raw_notes", { keyword: "毕业", limit: 5 });
  assert.equal(r.ok, true);
  assert.equal(r.data.count, 1);
  assert.equal(r.data.notes[0].doc_id, "DOC-1", "长任务必须能读到 749 篇真实文档所在的表");
  const stats = await runReadTool(env, "archive.stats", {});
  assert.equal(stats.ok, true);
  assert.equal(stats.data.documents, 1, "统计也必须取 documents 表");
});

await t("汇总不虚标：有失败步骤的任务标 failed 可续跑，不报 completed", async () => {
  const { env, bridge } = fakeEnv({
    tasks: [{ id: "AT-MIX", status: "awaiting_confirm" }],
    steps: [
      { id: "AT-MIX:0", task_id: "AT-MIX", seq: 0, tool: "archive.stats", args_json: "{}", permission: "read", target: "统计", status: "failed", error: "tool_failed" },
      { id: "AT-MIX:1", task_id: "AT-MIX", seq: 1, tool: "review.decide", args_json: "{}", permission: "write_confirm", target: "候选 C-1", status: "awaiting_confirm" }
    ]
  });
  const r = await confirmAgentTask(env, { task_id: "AT-MIX", step_id: "AT-MIX:1", decision: "approve", target: "候选 C-1",
    operation: { tool: "review.decide", args: {} } }, bridge);
  assert.equal(r.ok, true);
  assert.equal(env._tasks[0].status, "failed", "有失败步骤绝不报 completed");
  assert.equal(r.summary.failed, 1);
  assert.equal(taskCanTransition("failed", "running"), true, "失败任务可续跑");
});

await t("状态写入闸门：pending 不能直跳 done，虚标 done 被状态机挡住", async () => {
  const { env } = fakeEnv();
  await agentEnsureTask(env, { id: "AT-S", kind: AGENT_KINDS.archive_research, goal: "闸门",
    plan: [{ tool: "archive.stats", args: {}, permission: "read", risk: "low" }] });
  assert.equal(stepCanTransition("pending", "done"), false, "pending→done 越级必须被拒");
  const jump = await agentSetStepStatus(env, "AT-S", 0, STEP_STATUS.done, { result_json: "{}" });
  assert.equal(jump.ok, false);
  assert.equal(jump.code, "bad_transition");
  assert.equal(env._steps[0].status, "pending", "越级写入不得改动 D1 镜像");
  const r1 = await agentSetStepStatus(env, "AT-S", 0, STEP_STATUS.running);
  assert.equal(r1.ok, true);
  const r2 = await agentSetStepStatus(env, "AT-S", 0, STEP_STATUS.done, { result_json: "{}" });
  assert.equal(r2.ok, true, "pending→running→done 合法");
});

await t("建任务拒绝夹带写步骤：write 必须由确认接口插入", async () => {
  const { env, bridge } = fakeEnv();
  const r = await createAgentTask(env, { kind: AGENT_KINDS.memory_analysis, goal: "测试",
    steps: [{ tool: "review.decide", args: {}, permission: "write_confirm" }] }, bridge);
  assert.equal(r.ok, false);
  assert.equal(r.code, "write_step_requires_confirm");
  assert.equal(env._tasks.length, 0);
});

console.log("agent-tasks: " + n + " tests passed");
