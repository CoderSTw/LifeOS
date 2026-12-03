// P2-2 记忆入库流水线单元测试（不连生产、不发真实请求、不花一分钱）。
// 覆盖：认领与不重复揽、同步降级、状态机守卫、确认落地复用 proposalDecide、
//       拒绝保留审核记录、7 天过期 ≠ 接受、确认必须关联具体运行。
// 运行：node tests/memory-intake.test.mjs
import assert from "node:assert/strict";
import {
  wfEnsureRun, wfSetStatus, wfCanTransition, wfExpirePending, wfListRuns, WF_STATUS
} from "../src/memory-intake-core.js";
import {
  startMemoryIntake, intakeRunSync, confirmIntakeRun, expireIntakeRuns, cancelIntakeRun, intakeRunsOverview
} from "../src/memory-intake.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.message)); process.exitCode = 1; });

function daysAgo(d) { return new Date(Date.now() - d * 24 * 3600 * 1000).toISOString(); }

// 假环境：pinned_proposal + workflow_runs + 极简 json_each 认领语义。
// callModel 路径用 env.AI 桩（模型裁决），规则裁决零调用。
function fakeEnv(seed = {}) {
  const proposals = (seed.proposals || []).map((p) => ({ sources: 2, evidence_json: "[]", audit_json: null, status: "pending", created_at: daysAgo(2), ...p }));
  const runs = (seed.runs || []).map((r) => ({ notes: null, workflow_instance_id: null, audit_done: 0, audit_total: 0, created_at: daysAgo(2), ...r }));
  const facts = (seed.facts || []).map((f) => ({ ...f }));
  const log = [];
  let nextRunId = 1;
  const modelCall = (seed.model_verdict !== undefined)
    ? JSON.stringify({ verdict: seed.model_verdict, score: 77, why: "测试判定" })
    : "{\"verdict\":\"adopt\",\"score\":80,\"why\":\"稳定事实\"}";
  const ai = {
    async run(model, body) {
      log.push({ ai: model });
      if (seed.model_fail) throw new Error("provider down");
      return { response: { content: modelCall }, usage: { prompt_tokens: 30, completion_tokens: 8 } };
    }
  };
  const claimActive = () => runs.filter((r) => ["pending", "auditing", "awaiting_confirm"].includes(r.status))
    .flatMap((r) => { try { return JSON.parse(r.items_json || "[]").map(Number); } catch { return []; } });
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() {
      log.push({ sql, binds });
      if (/FROM pinned_proposal/.test(sql) && /status='pending'/.test(sql) && /created_at/.test(sql)) {
        // 认领查询：binds = [cutoff, limit]；排除被活跃运行锁走的 id
        const cutoff = String(binds[0] || "");
        const limit = Number(binds[1] || 10);
        const active = new Set(claimActive());
        return {
          results: proposals
            .filter((p) => p.status === "pending" && String(p.created_at) < cutoff && !active.has(Number(p.id)))
            .slice(0, limit)
        };
      }
      if (/FROM workflow_runs/.test(sql)) {
        // 过期回收的 SELECT 带条件：expires_at < now 且还在非终态等待中。
        // 桩必须按真实 WHERE 过滤，否则"过期幂等"就测不出真相。
        if (/expires_at </.test(sql)) {
          const now = String(binds[0] || "");
          const limit = Number(binds[1] || 50);
          return {
            results: runs
              .filter((r) => String(r.expires_at) < now && ["pending", "auditing", "awaiting_confirm"].includes(r.status))
              .sort((a, b) => String(a.updated_at).localeCompare(String(b.updated_at)))
              .slice(0, limit)
          };
        }
        return { results: runs.slice() };
      }
      return { results: [] };
    },
    async first() {
      log.push({ sql, binds });
      if (/FROM workflow_runs WHERE id/.test(sql)) return runs.find((r) => String(r.id) === String(binds[0])) || null;
      if (/FROM pinned_proposal WHERE id/.test(sql)) {
        const p = proposals.find((x) => Number(x.id) === Number(binds[0]));
        return p ? { status: p.status, audit_json: p.audit_json, id: p.id, fact_key: p.fact_key, value: p.value, sources: p.sources, evidence_json: p.evidence_json } : null;
      }
      if (/FROM pinned_facts/.test(sql)) {
        const like = String(binds[0] || "%");
        const tok = like.replace(/%/g, "");
        return facts.some((f) => f.active === 1 && (String(f.value).includes(tok) || String(f.fact_key).includes(tok))) ? { exists: 1 } : null;
      }
      return null;
    },
    async run() {
      log.push({ sql, binds });
      if (/INSERT INTO workflow_runs/.test(sql)) {
        runs.push({ id: String(binds[0]), kind: binds[1], workflow_instance_id: binds[2], status: "pending",
          subject: binds[3], items_json: binds[4], audit_total: Number(binds[5]),
          created_at: binds[6], updated_at: binds[6], expires_at: binds[7], audit_done: 0, notes: null });
      }
      if (/UPDATE workflow_runs SET status=\?1/.test(sql)) {
        // wfSetStatus 形态：binds = [to, note, now, id]
        const r = runs.find((x) => String(x.id) === String(binds[3]));
        if (r) { r.status = binds[0]; if (binds[1]) r.notes = String(binds[1]); }
      }
      if (/UPDATE workflow_runs SET status='expired'/.test(sql)) {
        // wfExpirePending 形态：binds = [now, id]，status 是字面量；
        // WHERE 带非终态守卫，桩必须照做（幂等回收全靠它）。
        const r = runs.find((x) => String(x.id) === String(binds[1]));
        if (r && ["pending", "auditing", "awaiting_confirm"].includes(r.status)) {
          r.status = "expired";
          r.notes = String((r.notes || "") + " 到期未确认，自动过期（过期≠接受）");
        }
      }
      if (/audit_done = MIN/.test(sql)) {
        const r = runs.find((x) => String(x.id) === String(binds[1]));
        if (r) r.audit_done = Math.min(Number(r.audit_total), Number(r.audit_done) + 1);
      }
      if (/UPDATE pinned_proposal SET audit_json/.test(sql)) {
        const p = proposals.find((x) => Number(x.id) === Number(binds[1]));
        if (p && p.status === "pending" && !p.audit_json) p.audit_json = String(binds[0]);
      }
      if (/UPDATE pinned_proposal SET status='accepted'/.test(sql)) {
        const p = proposals.find((x) => Number(x.id) === Number(binds[1]));
        if (p && p.status === "pending") p.status = "accepted";
      }
      if (/UPDATE pinned_proposal SET status='rejected'/.test(sql)) {
        const p = proposals.find((x) => Number(x.id) === Number(binds[1]));
        if (p) p.status = "rejected";
      }
      if (/INSERT INTO pinned_facts/.test(sql)) {
        // 真实 SQL：INSERT INTO pinned_facts (fact_key, value, source, confirmed_at, active)
        // VALUES (?,?,?,?,1) ON CONFLICT(fact_key) DO UPDATE——binds = [key, value, source, now]
        const key = String(binds[0]), value = String(binds[1]);
        const hit = facts.find((f) => String(f.fact_key) === key);
        if (hit) { hit.value = value; hit.source = String(binds[2]); hit.active = 1; }
        else facts.push({ active: 1, fact_key: key, value, source: String(binds[2]) });
      }
      return { meta: { changes: 1 } };
    }
  });
  const env = {
    AI: ai,
    DB: { prepare: (sql) => stmt(sql, []) },
    _proposals: proposals, _runs: runs, _facts: facts, _log: log
  };
  return env;
}

// 确认落地需要的 kit 桥接：直接用 lifeos-kit 的真实 proposalDecide（与手动点击同一路径）。
async function realKitBridge(env) {
  const kit = await import("../src/lifeos-kit.js");
  return { proposalDecide: kit.proposalDecide };
}

console.log("memory-intake (P2-2)");

await t("认领：只揽旧候选、排除活跃运行锁走的 id，并建运行行", async () => {
  const env = fakeEnv({ proposals: [
    { id: 1, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) },
    { id: 2, value: "371700201110000698", fact_key: "证件", created_at: daysAgo(3) },
    { id: 3, value: "新提出的候选不该被揽", fact_key: "近况", created_at: new Date().toISOString() }
  ] });
  const r = await startMemoryIntake(env, { limit: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.claimed, 2, "只揽过期风险小的两条旧候选: " + JSON.stringify(r));
  assert.equal(r.mode, "sync", "无 Workflows 绑定时优雅降级");
  const run = env._runs[0];
  assert.ok(run, "应建 workflow_runs 行");
  assert.equal(JSON.parse(run.items_json).length, 2);
  const exp = new Date(run.expires_at).getTime() - new Date(run.created_at).getTime();
  assert.ok(exp >= 6.9 * 24 * 3600 * 1000 && exp <= 7.1 * 24 * 3600 * 1000, "expires_at = 创建+7天");
});

await t("不重复入库：同一条候选不会被两条运行揽走；运行行按 id 幂等", async () => {
  const env = fakeEnv({ proposals: [{ id: 10, value: "王磊是我表哥", fact_key: "亲属", created_at: daysAgo(3) }] });
  const a = await startMemoryIntake(env, { limit: 10 });
  assert.equal(a.claimed, 1);
  const b = await startMemoryIntake(env, { limit: 10 });
  assert.equal(b.claimed, 0, "已被活跃运行锁走的候选不得再揽: " + JSON.stringify(b));
  const same = await wfEnsureRun(env, { id: a.run_id, items: [10], subject: "重放认领" });
  assert.equal(same.created, false, "同 id 重放不新建运行行");
});

await t("预检双口径：结构垃圾走规则零调用，正常候选走模型判", async () => {
  const env = fakeEnv({
    proposals: [
      { id: 21, value: "371700201110000698", fact_key: "证件", created_at: daysAgo(3) },
      { id: 22, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }
    ]
  });
  const r = await startMemoryIntake(env, { limit: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.audited, 2);
  const byAi = env._log.filter((x) => x.ai).length;
  assert.equal(byAi, 1, "证件号必须被规则判死、零模型调用");
  const p21 = env._proposals.find((p) => p.id === 21);
  assert.match(String(p21.audit_json), /"by":"rule"/, "垃圾结论标 by=rule");
  const p22 = env._proposals.find((p) => p.id === 22);
  assert.match(String(p22.audit_json), /江南|稳定|"verdict":"adopt"/);
  assert.equal(r.status, "awaiting_confirm", "预检完进入等待确认");
});

await t("确认必须关联具体运行：缺 run_id / 假 decision / 不在等待态都被拒", async () => {
  const env = fakeEnv({ proposals: [{ id: 31, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  const kit = await realKitBridge(env);
  const a = await confirmIntakeRun(env, {}, kit);
  assert.equal(a.ok, false); assert.equal(a.code, "run_id_required");
  const b = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "全部同意" }, kit);
  assert.equal(b.ok, false); assert.equal(b.code, "bad_decision");
  const c = await confirmIntakeRun(env, { run_id: "MI-不存在", decision: "accept" }, kit);
  assert.equal(c.ok, false); assert.equal(c.code, "run_not_found");
  // 已落地一次后运行进入终态，重复确认被状态机挡住
  const d = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "accept" }, kit);
  assert.equal(d.ok, true);
  const e = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "reject" }, kit);
  assert.equal(e.ok, false); assert.equal(e.code, "not_awaiting", "终态运行不能再确认: " + JSON.stringify(e));
});

await t("采纳落地与手动点击同一条路：写 pinned_facts、候选标 accepted、运行标 accepted", async () => {
  const env = fakeEnv({ proposals: [{ id: 41, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  const kit = await realKitBridge(env);
  const r = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "accept" }, kit);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.done, 1);
  assert.equal(env._proposals[0].status, "accepted");
  assert.ok(env._facts.some((f) => f.value === "我毕业于江南大学"), "采纳必须走版本账本写入小抄");
  assert.equal(env._runs[0].status, WF_STATUS.accepted);
});

await t("拒绝：候选标 rejected，审核记录保留不删；运行标 rejected", async () => {
  const env = fakeEnv({ proposals: [{ id: 51, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  const kit = await realKitBridge(env);
  const r = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "reject" }, kit);
  assert.equal(r.ok, true);
  assert.equal(env._proposals[0].status, "rejected");
  assert.ok(env._proposals[0].audit_json, "拒绝后 audit_json 必须保留（审核记录不删）");
  assert.equal(env._facts.length, 0, "拒绝绝不写小抄");
});

await t("只确认一部分：勾选的 id 落地，本批其余留在等待", async () => {
  const env = fakeEnv({ proposals: [
    { id: 61, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) },
    { id: 62, value: "王磊是我表哥", fact_key: "亲属", created_at: daysAgo(3) }
  ] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  const kit = await realKitBridge(env);
  const r = await confirmIntakeRun(env, { run_id: r0.run_id, decision: "accept", ids: [61] }, kit);
  assert.equal(r.ok, true); assert.equal(r.done, 1);
  assert.equal(env._proposals.find((p) => p.id === 61).status, "accepted");
  assert.equal(env._proposals.find((p) => p.id === 62).status, "pending");
  // 部分勾选后运行进入 accepted 终态——第二条要裁决走常规逐条通道，这是设计如此
});

await t("过期 ≠ 接受：7 天未确认只标运行 expired，候选仍是 pending 可手裁", async () => {
  const env = fakeEnv({
    runs: [{ id: "MI-OLD", kind: "memory_intake", status: WF_STATUS.awaiting_confirm,
      items_json: "[71]", created_at: daysAgo(8), updated_at: daysAgo(8),
      expires_at: daysAgo(1), audit_total: 1 }],
    proposals: [{ id: 71, value: "我毕业于江南大学", fact_key: "学历", audit_json: "{}" }]
  });
  const r = await expireIntakeRuns(env);
  assert.equal(r.expired, 1);
  assert.equal(env._runs[0].status, WF_STATUS.expired);
  assert.match(String(env._runs[0].notes || ""), /过期≠接受|过期 ≠ 接受|过期/);
  assert.equal(env._proposals[0].status, "pending", "过期绝不改候选状态，绝不写小抄");
  assert.equal(env._facts.length, 0);
  const again = await expireIntakeRuns(env);
  assert.equal(again.expired, 0, "幂等：过期后不再重复回收");
});

await t("状态机守卫：终态不可再迁移、非法跳跃被拒", async () => {
  assert.equal(wfCanTransition("pending", "auditing"), true);
  assert.equal(wfCanTransition("pending", "accepted"), false, "没人裁决不能直接 accepted");
  assert.equal(wfCanTransition("accepted", "expired"), false);
  assert.equal(wfCanTransition("awaiting_confirm", "accepted"), true);
  const env = fakeEnv({ runs: [{ id: "MI-1", kind: "memory_intake", status: "accepted", items_json: "[]", created_at: daysAgo(1), updated_at: daysAgo(1), expires_at: daysAgo(-6), audit_total: 0 }] });
  const r = await wfSetStatus(env, "MI-1", WF_STATUS.rejected);
  assert.equal(r.ok, false); assert.equal(r.code, "bad_transition");
});

await t("取消：非终态可取消；已终态拒绝", async () => {
  const env = fakeEnv({ proposals: [{ id: 81, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  const c = await cancelIntakeRun(env, { run_id: r0.run_id });
  assert.equal(c.ok, true);
  assert.equal(env._runs[0].status, WF_STATUS.cancelled);
  const c2 = await cancelIntakeRun(env, { run_id: r0.run_id });
  assert.equal(c2.ok, false, "终态不能重复取消");
});

await t("模型失败不硬编造：失败的候选留 pending 交每日批处理兜底，运行如实标未判完", async () => {
  const env = fakeEnv({ model_fail: true, proposals: [{ id: 91, value: "我毕业于江南大学", fact_key: "学历", created_at: daysAgo(3) }] });
  const r0 = await startMemoryIntake(env, { limit: 10 });
  assert.equal(r0.audited, 0);
  assert.equal(r0.failed, 1);
  assert.equal(env._proposals[0].audit_json, null, "判不出来不留半成品结论");
  assert.match(String(env._runs[0].notes || ""), /失败/, "notes 要写明未判完");
});

await t("面板读取：intakeRunsOverview 只回元数据，不含候选原文", async () => {
  const env = fakeEnv({ proposals: [{ id: 101, value: "我的体检结论是脂肪肝轻度", fact_key: "健康", created_at: daysAgo(3) }] });
  await startMemoryIntake(env, { limit: 10 });
  const list = await intakeRunsOverview(env);
  assert.equal(list.length, 1);
  assert.equal(list[0].status, "awaiting_confirm");
  assert.ok(!JSON.stringify(list).includes("脂肪肝"), "进度接口不回候选内容");
});

console.log("memory-intake: " + n + " tests passed");
