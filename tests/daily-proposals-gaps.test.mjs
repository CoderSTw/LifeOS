// 每日额度批处理「四件事」的产出接口：小抄候选（pinned_proposal）与想问你的事（lifeos_gap）。
// 不连生产、不调模型；用假 DB 验证 list/decide/answer/dismiss 的读写与状态流转。
import assert from "node:assert/strict";
import {
  proposalsList, proposalDecide, gapsList, gapAnswer, gapDismiss
} from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

function fakeEnv(seed = {}) {
  const proposals = (seed.proposals || []).map((p) => ({ ...p }));
  const gaps = (seed.gaps || []).map((g) => ({ ...g }));
  const run_log = [];
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() {
      if (/FROM pinned_proposal/i.test(sql)) {
        return { results: proposals.filter((p) => /status='pending'/i.test(sql) ? p.status === "pending" : true) };
      }
      if (/FROM lifeos_gap/i.test(sql)) {
        const kindBind = /AND kind=\?/i.test(sql) ? String(binds[0] || "") : "";
        return { results: gaps.filter((g) => g.status === "pending" && (!kindBind || g.kind === kindBind)) };
      }
      return { results: [] };
    },
    async first() {
      if (/FROM pinned_proposal WHERE id/i.test(sql)) {
        const id = Number(binds[0]);
        return proposals.find((p) => Number(p.id) === id) || null;
      }
      if (/FROM lifeos_gap WHERE id/i.test(sql)) {
        const id = Number(binds[0]);
        return gaps.find((g) => Number(g.id) === id) || null;
      }
      // pinnedSet 的新键检查：一律当作「还没有这条 active 事实」。
      return null;
    },
    async run() {
      run_log.push(sql);
      if (/UPDATE pinned_proposal SET status='accepted'/i.test(sql)) {
        const id = Number(binds[1]); const p = proposals.find((x) => Number(x.id) === id); if (p) p.status = "accepted";
      }
      if (/UPDATE pinned_proposal SET status='rejected'/i.test(sql)) {
        const id = Number(binds[1]); const p = proposals.find((x) => Number(x.id) === id); if (p) p.status = "rejected";
      }
      if (/UPDATE lifeos_gap SET status='dismissed'/i.test(sql)) {
        const id = Number(binds[1]); const g = gaps.find((x) => Number(x.id) === id); if (g) g.status = "dismissed";
      }
      return { success: true, meta: { changes: 1 } };
    }
  });
  return {
    proposals, gaps, run_log,
    DB: { prepare: (sql) => stmt(sql, []), batch: async (arr) => { for (const s of arr) await s.run(); return []; } },
    KV: { async get() { return null; }, async put() {} },
    ENVIRONMENT: "test"
  };
}

const seedProposal = { id: 1, fact_key: "母亲|我妈", value: "我母亲叫李桂芳，1958 年生。", evidence_json: '[{"doc_id":"D1","title":"回忆录","category":"回忆录"}]', sources: 2, status: "pending" };
const seedGap = { id: 7, kind: "timeline", domain: null, question: "2008 年那会儿你在做什么？", hint: "2008", status: "pending" };

// fail() 返回的是 Response（带状态码），成功返回的是普通对象；单测统一取出 error 字段。
async function errCode(r) {
  if (r instanceof Response) return (await r.json()).error;
  return r && r.error;
}

await t("proposalsList 只回 pending，并把 evidence_json 解析成数组", async () => {
  const env = fakeEnv({ proposals: [seedProposal] });
  const r = await proposalsList(env);
  assert.equal(r.ok, true);
  assert.equal(r.proposals.length, 1);
  assert.equal(r.proposals[0].sources, 2);
  assert.ok(Array.isArray(r.proposals[0].evidence) && r.proposals[0].evidence[0].category === "回忆录");
});

await t("proposalDecide accept 走 pinnedSet 入库并把候选标 accepted", async () => {
  const env = fakeEnv({ proposals: [seedProposal] });
  const r = await proposalDecide(env, { id: 1, action: "accept" });
  assert.equal(r.ok, true);
  assert.equal(r.accepted, true);
  assert.ok(env.run_log.some((s) => /INSERT INTO pinned_facts/i.test(s)), "应写入 pinned_facts");
  assert.ok(env.run_log.some((s) => /UPDATE pinned_proposal SET status='accepted'/i.test(s)));
  assert.equal(env.proposals[0].status, "accepted");
});

await t("proposalDecide reject 只标 rejected，绝不写小抄", async () => {
  const env = fakeEnv({ proposals: [seedProposal] });
  const r = await proposalDecide(env, { id: 1, action: "reject" });
  assert.equal(r.ok, true);
  assert.ok(!env.run_log.some((s) => /INSERT INTO pinned_facts/i.test(s)), "拒绝绝不能进小抄");
  assert.equal(env.proposals[0].status, "rejected");
});

await t("proposalDecide 缺 id / 找不到 → 明确失败", async () => {
  const env = fakeEnv({ proposals: [seedProposal] });
  assert.equal(await errCode(await proposalDecide(env, { action: "accept" })), "id_required");
  assert.equal(await errCode(await proposalDecide(env, { id: 999, action: "accept" })), "not_found");
});

await t("gapsList 只回 pending；按 kind 过滤", async () => {
  const env = fakeEnv({ gaps: [seedGap] });
  const all = await gapsList(env, "");
  assert.equal(all.gaps.length, 1);
  const tl = await gapsList(env, "timeline");
  assert.equal(tl.gaps.length, 1);
  const fu = await gapsList(env, "followup");
  assert.equal(fu.gaps.length, 0, "没有 followup 就不该混进来");
});

await t("gapDismiss 把问题标 dismissed", async () => {
  const env = fakeEnv({ gaps: [seedGap] });
  const r = await gapDismiss(env, { id: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.dismissed, true);
  assert.equal(env.gaps[0].status, "dismissed");
});

await t("gapAnswer 缺文本/缺 id/找不到 → 明确失败（不硬记）", async () => {
  const env = fakeEnv({ gaps: [seedGap] });
  assert.equal(await errCode(await gapAnswer(env, { id: 7, text: "" })), "text_required");
  assert.equal(await errCode(await gapAnswer(env, { text: "x" })), "id_required");
  assert.equal(await errCode(await gapAnswer(env, { id: 999, text: "在老家务农" })), "not_found");
});

await t("timeline 只回出生后满 10 岁、且不是今年的年份（出生前/幼儿年份一律不回）", async () => {
  const env = fakeEnv({ gaps: [
    { id: 1, kind: "timeline", domain: null, question: "1986年发生了什么？", hint: "1986", status: "pending" },
    { id: 2, kind: "timeline", domain: null, question: "2010年你在哪？", hint: "2010", status: "pending" },
    { id: 3, kind: "followup", domain: null, question: "后来做了吗？", hint: "别的事", status: "pending" }
  ] });
  const orig = env.DB.prepare;
  env.DB.prepare = (sql) => {
    if (/FROM pinned_facts/i.test(sql)) {
      return {
        bind() { return this; },
        async first() { return { value: "你生于 1995-08-11（公历，北京海淀）" }; },
        async all() { return { results: [] }; }
      };
    }
    return orig(sql);
  };
  const r = await gapsList(env, "");
  assert.deepEqual(r.gaps.map((g) => g.id).sort((a, b) => a - b), [2, 3], "1986 早于 1995 出生，必须被滤掉");
});

console.log("daily-proposals-gaps: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
