// P3 主动访谈单测：四因子 priority、每次一问、每天最多一问、跳过降权、暂停静音。
// 全部假环境（fake db/kv），不连库不烧模型。
import assert from "node:assert/strict";
import {
  computePriority, nextAskAfterSkip, sourceKindOf,
  interviewNext, interviewShown, interviewAnswer, interviewDecide, interviewSnooze, refreshInterviewPriority
} from "../src/interview.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

const DAY = 86400000;
const NOW = Date.parse("2026-11-23T15:00:00Z"); // 北京 23:00

// ---------------------------------------------------------------- 纯函数
t("source_kind 映射：recall/timeline→timeline、followup→event、显式来源直通", () => {
  assert.equal(sourceKindOf({ kind: "recall" }), "timeline");
  assert.equal(sourceKindOf({ kind: "followup" }), "event");
  assert.equal(sourceKindOf({ kind: "x", source_kind: "relation" }), "relation");
  assert.equal(sourceKindOf({ kind: "x", source_kind: "decision" }), "decision");
  assert.equal(sourceKindOf({ kind: "other" }), "goal");
});
t("四因子乘积：关系类>目标碎项；同分母的相对序稳定", () => {
  const base = { kind: "x", source_kind: "relation", question: "她是谁？", created_at: "2026-11-20 00:00:00" };
  const goal = { ...base, source_kind: "goal" };
  const pRel = computePriority(base, { domainCount: 3, nowMs: NOW });
  const pGoal = computePriority(goal, { domainCount: 3, nowMs: NOW });
  assert.ok(pRel > pGoal, "关系类信息价值更高: " + pRel + " vs " + pGoal);
  assert.ok(pRel <= 1 && pRel > 0);
});
t("可回答性：recall music（最好答）> recall love（最难启齿）", () => {
  const p1 = computePriority({ kind: "recall", domain: "music", question: "那几年你常听谁的歌？", created_at: "2026-11-20 00:00:00" }, { domainCount: 1, nowMs: NOW });
  const p2 = computePriority({ kind: "recall", domain: "love", question: "恋爱那段经历，还记得多少？", created_at: "2026-11-20 00:00:00" }, { domainCount: 1, nowMs: NOW });
  assert.ok(p1 > p2, "听歌比恋爱好开口: " + p1 + " vs " + p2);
});
t("跳过衰减：每跳一次 ×0.75，4 次封顶不归零", () => {
  const g = { kind: "x", source_kind: "event", question: "那天的会开完了吗？", created_at: "2026-11-20 00:00:00" };
  const p0 = computePriority(g, { domainCount: 1, nowMs: NOW });
  const p2 = computePriority({ ...g, skip_count: 2 }, { domainCount: 1, nowMs: NOW });
  assert.ok(p2 < p0 && p2 > p0 * 0.4, "0.56 倍左右: " + p2 + " vs " + p0);
});
t("next_ask_after_skip：7d 起指数翻倍，封顶 90 天", () => {
  assert.equal(nextAskAfterSkip(0), 7 * DAY);
  assert.equal(nextAskAfterSkip(1), 14 * DAY);
  assert.equal(nextAskAfterSkip(4), 90 * DAY);
  assert.equal(nextAskAfterSkip(9), 90 * DAY);
});

// ---------------------------------------------------------------- 假环境
function makeRows() {
  return [
    { id: 1, kind: "recall", domain: "music", question: "那几年你常听谁的歌？", hint: "", status: "pending", created_at: "2026-11-01 00:00:00", priority: 0.9, source_kind: "timeline", skip_count: 0, next_ask_at: null, last_shown_at: null, snooze_until: null },
    { id: 2, kind: "followup", domain: "", question: "那次面试后来怎么样了？", hint: "", status: "pending", created_at: "2026-11-02 00:00:00", priority: 0.5, source_kind: "event", skip_count: 0, next_ask_at: null, last_shown_at: null, snooze_until: null },
    { id: 3, kind: "recall", domain: "love", question: "恋爱那段，还记得多少？", hint: "", status: "skipped", created_at: "2026-11-03 00:00:00", priority: 0.1, source_kind: "timeline", skip_count: 2, next_ask_at: new Date(NOW + 5 * DAY).toISOString(), last_shown_at: null, snooze_until: null } // 未到期
  ];
}
function makeEnv(rows = makeRows(), kv = {}) {
  const writes = [];
  const db = {
    _rows: rows, writes,
    prepare(sql) {
      const step = {
        bind(...v) { step.binds = v; return step; },
        async first() {
          if (/snooze_until IS NOT NULL/.test(sql)) {
            const hit = db._rows.find((r) => r.snooze_until && r.snooze_until > step.binds[0] && /pending|skipped/.test(r.status));
            return hit ? { snooze_until: hit.snooze_until } : null;
          }
          if (/WHERE id=\?1/.test(sql)) return db._rows.find((r) => r.id === step.binds[0]) || null;
          return null;
        },
        async all() {
          if (/FROM lifeos_gap/.test(sql)) {
            // 模拟真库的 ORDER BY priority DESC, created_at ASC + next_ask_at 到期过滤。
            // 输入故意反序（id 从大到小），保证"谁胜出"由排序逻辑决定而非数组顺序。
            let out = db._rows.slice().reverse();
            if (/next_ask_at IS NULL OR next_ask_at/.test(sql)) {
              const nowIso = step.binds && step.binds[0];
              out = out.filter((r) => /pending|skipped/.test(r.status) && (!r.next_ask_at || r.next_ask_at <= nowIso));
              out.sort((a, b) => (b.priority - a.priority) || String(a.created_at).localeCompare(String(b.created_at)));
            }
            return { results: out };
          }
          return { results: [] };
        },
        async run() { writes.push({ sql, binds: step.binds }); return { meta: { changes: 1 } }; }
      };
      return step;
    }
  };
  const store = kv;
  return { DB: db, KV: { async get(k) { return store[k] ?? null; }, async put(k, v) { store[k] = String(v); }, async delete(k) { delete store[k]; } }, _store: store };
}

t("interviewNext：只返一条、priority 最高者胜出、未到 next_ask_at 的不参选", async () => {
  const env = makeEnv();
  const r = await interviewNext(env, { now: NOW });
  assert.equal(r.ok, true);
  assert.equal(r.question.id, 1, "0.9 的最高");
  assert.equal(r.question.source, "timeline");
});
t("每天最多 1 问：锁的是别题→拦；锁的就是当前题→放行（没答刷新不能消失）；force 越过", async () => {
  const env = makeEnv();
  env._store["dq:interview:day:2026-11-23"] = "2"; // 今天展示的是 id=2，当前最优是 id=1 → 换题要拦
  const r = await interviewNext(env, { now: NOW });
  assert.equal(r.question, null);
  assert.equal(r.muted, "today_done");
  const env2 = makeEnv();
  env2._store["dq:interview:day:2026-11-23"] = "1"; // 锁的就是这道题本身 → 重复请求放行
  const same = await interviewNext(env2, { now: NOW });
  assert.equal(same.question.id, 1, "看到没答，刷新后题还在");
  const f = await interviewNext(env, { now: NOW, force: true });
  assert.equal(f.question.id, 1);
});
t("snooze 静音：snooze_until 在未来 → 无问题", async () => {
  const rows = makeRows();
  rows[0].snooze_until = new Date(NOW + DAY).toISOString();
  const env = makeEnv(rows);
  const r = await interviewNext(env, { now: NOW });
  assert.equal(r.question, null);
  assert.equal(r.muted, "snoozed");
});
t("shown 打点：写 last_shown_at + 落日锁", async () => {
  const env = makeEnv();
  const r = await interviewShown(env, { id: 1 });
  // interviewShown 内部用真实 Date.now()，只断言形状与写行为
  assert.equal(r.ok, true);
  const w = env.DB.writes.find((x) => /UPDATE lifeos_gap SET last_shown_at/.test(x.sql));
  assert.ok(w, "有打点写库");
});
t("skip：降权延后（skip_count+1、next_ask_at 至少 7 天后）", async () => {
  const env = makeEnv();
  const r = await interviewDecide(env, { id: 1, action: "skip" });
  assert.equal(r.ok, true);
  assert.equal(r.skip_count, 1);
  assert.ok(Date.parse(r.next_ask_at) - Date.now() >= 6 * 3600 * 1000 * 24);
  const w = env.DB.writes.find((x) => /SET status='skipped'/.test(x.sql));
  assert.ok(w, "状态改 skipped 还会再来");
});
t("defer：推迟 30 天；dismiss：别再问", async () => {
  const env = makeEnv();
  const d = await interviewDecide(env, { id: 2, action: "defer" });
  assert.ok(Date.parse(d.next_ask_at) > Date.now() + 29 * 86400000);
  const x = await interviewDecide(env, { id: 2, action: "dismiss" });
  assert.equal(x.future, "never");
  const bad = await interviewDecide(env, { id: 2, action: "whatever" });
  assert.equal(bad.code, "bad_action");
});
t("回答先存原话：注入 record 收到的就是用户原话一字不差（AI 不代答红线）", async () => {
  const env = makeEnv();
  let recorded = null;
  const r = await interviewAnswer(env, { id: 2, text: "面试过了，明年三月入职新公司" }, {
    record: async (_e, arg) => { recorded = arg; return { ok: true, inbox_id: "IBX-9" }; }
  });
  assert.equal(r.ok, true);
  assert.equal(recorded.text, "面试过了，明年三月入职新公司");
  assert.equal(recorded.via, "访谈");
  const w = env.DB.writes.find((x) => /SET status='answered'/.test(x.sql));
  assert.ok(w, "结案写库");
});
t("已结案的不重复处置（幂等）", async () => {
  const rows = makeRows();
  rows[1].status = "answered";
  const env = makeEnv(rows);
  const r = await interviewAnswer(env, { id: 2, text: "再说一遍" }, { record: async () => ({ ok: true, inbox_id: "x" }) });
  assert.equal(r.code, "already_decided");
});
t("snooze(days)=7 全队列静音；snooze(0) 恢复", async () => {
  const env = makeEnv();
  const r = await interviewSnooze(env, { days: 7 });
  assert.ok(r.snooze_until && Date.parse(r.snooze_until) > Date.now() + 6 * 86400000);
  const back = await interviewSnooze(env, { days: 0 });
  assert.equal(back.snooze_until, null);
});
t("refreshInterviewPriority：只写变化的行、goal 行按 kind 回填 source_kind", async () => {
  const rows = makeRows();
  rows.forEach((r) => { r.priority = 0; });
  rows[1].source_kind = "goal"; rows[1].kind = "followup";
  const env = makeEnv(rows);
  const r = await refreshInterviewPriority(env, { now: NOW });
  assert.equal(r.ok, true);
  assert.ok(r.touched > 0, "priority 全部重算写入");
  const backfill = env.DB.writes.find((x) => /SET source_kind/.test(x.sql));
  assert.ok(backfill, "followup 回填成 event");
});

setTimeout(() => {
  console.log("interview: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
