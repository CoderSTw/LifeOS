// P1 积压分级/垃圾清理/批量处置单测：纯函数 + 假 DB，不连库。
import assert from "node:assert/strict";
import { isJunkProposalValue, proposalsList, proposalsDecideBatch } from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 假 DB：pinned_proposal 按 id 存状态；记录每次 UPDATE 留痕。
function fakeEnv(rows) {
  const byId = new Map(rows.map((r) => [r.id, Object.assign({ status: "pending" }, r)]));
  const writes = [];
  const DB = {
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...xs) { binds = xs; return stmt; },
        async all() {
          if (/FROM pinned_proposal WHERE status='pending' LIMIT 2000/.test(sql))
            return { results: [...byId.values()].filter((r) => r.status === "pending") };
          if (/FROM pinned_proposal/.test(sql))
            return { results: [...byId.values()].filter((r) => r.status === "pending").slice(0, 10) };
          return { results: [] };
        },
        async first() {
          if (/COUNT\(\*\) AS n/.test(sql)) {
            const a = [...byId.values()];
            if (/audit_json IS NOT NULL/.test(sql)) return { n: a.filter((r) => r.audit_json).length };
            return { n: a.filter((r) => r.status === "pending").length };
          }
          if (/FROM pinned_proposal WHERE id=\?/.test(sql)) return byId.get(binds[0]) || null;
          return null;
        },
        async run() {
          if (/SET status=\?, decided_at=\? WHERE id=\?/.test(sql)) {
            const [status, , id] = binds;
            if (byId.has(id)) byId.get(id).status = status;
            writes.push({ sql: "UPDATE status=" + status, id });
          } else if (/SET status='dismissed'/.test(sql)) {
            const id = binds[binds.length - 1];
            if (byId.has(id)) byId.get(id).status = "dismissed";
            writes.push({ sql: "UPDATE status=dismissed", id });
          } else if (/COUNT/.test(sql)) { /* noop */ }
          return { success: true };
        }
      };
      return stmt;
    }
  };
  return { env: { DB }, byId, writes };
}

await t("垃圾候选判定：只认人称/性别代词，不误伤真实事实", async () => {
  for (const v of ["男", "女", "我", "对方", "男声", "嗯", "不知道"]) assert.equal(isJunkProposalValue(v), true, v);
  for (const v of ["束磊是大学室友", "2014-06-05 打钱 500", "金色港湾", "", "他出生在山东"]) {
    assert.equal(isJunkProposalValue(v), false, v);
  }
});

await t("proposalsList：垃圾候选自动标 dismissed 留痕、不删除", async () => {
  const rows = [
    { id: 1, fact_key: "k1", value: "男", sources: 1 },
    { id: 2, fact_key: "k2", value: "赵鑫是室友", sources: 2, audit_json: JSON.stringify({ verdict: "adopt", score: 80 }) },
    { id: 3, fact_key: "k3", value: "对方", sources: 1 }
  ];
  const { env, byId, writes } = fakeEnv(rows);
  const out = await proposalsList(env);
  assert.equal(byId.get(1).status, "dismissed", "垃圾'男'应被标 dismissed");
  assert.equal(byId.get(3).status, "dismissed", "垃圾'对方'应被标 dismissed");
  assert.equal(byId.get(2).status, "pending", "真实事实保持 pending");
  assert.ok(writes.some((w) => w.sql === "UPDATE status=dismissed" && w.id === 1), "要有留痕更新");
  assert.ok(out.proposals.some((p) => p.id === 2), "真实候选仍在列表");
  assert.ok(!out.proposals.some((p) => p.id === 1), "垃圾不再进列表");
});

await t("proposalsList：候选带 tier 分级，一批只推 10 条", async () => {
  const rows = Array.from({ length: 15 }, (_, i) => ({
    id: i + 1, fact_key: "k" + i, value: "事实" + i, sources: 2,
    audit_json: i % 3 === 0 ? JSON.stringify({ verdict: "adopt", score: 80 }) : (i % 3 === 1 ? JSON.stringify({ verdict: "doubt", score: 20 }) : null)
  }));
  const { env } = fakeEnv(rows);
  const out = await proposalsList(env);
  assert.ok(out.proposals.length <= 10, "一批最多 10 条");
  const tiers = new Set(out.proposals.map((p) => p.tier));
  assert.ok(tiers.has("high") && tiers.has("low"), "应有 high/low 分级");
});

await t("proposalsDecideBatch：显式 ids 批量驳回，上限20，逐条留痕", async () => {
  const rows = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, fact_key: "k" + i, value: "事实" + i, sources: 1 }));
  const { env, byId, writes } = fakeEnv(rows);
  const out = await proposalsDecideBatch(env, { ids: Array.from({ length: 25 }, (_, i) => i + 1), action: "reject" });
  assert.equal(out.requested, 25);
  assert.equal(out.done, 20, "单次上限 20 条");
  assert.equal(byId.get(1).status, "rejected");
  assert.equal(byId.get(21).status, "pending", "第 21 条不应被处理");
  assert.ok(writes.length === 20, "每条都有 UPDATE 留痕");
});

await t("proposalsDecideBatch：不提供批量采纳，防误操作", async () => {
  const { env } = fakeEnv([{ id: 1, fact_key: "k", value: "事实", sources: 1 }]);
  const out = await proposalsDecideBatch(env, { ids: [1], action: "accept" });
  // fail() 返回 Response（status 400），不是普通对象
  assert.ok(out instanceof Response ? out.status === 400 : out.ok === false, "批量采纳必须被拒");
});

console.log("p1-pending-triage: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
