// P4 决策闭环单测：状态机、版本快照、历史锁定、复盘判定、到期队列、经验库引用、
// AI 提议红线（绝不直接 INSERT lifeos_decisions，只进访谈队列）。
// 全部假环境（fake db），不连库。
import assert from "node:assert/strict";
import {
  decisionCreate, decisionConfirm, decisionTrack, decisionChanged, decisionUpdate, decisionReview,
  decisionDueReviews, decisionsList, decisionLessons, decisionPropose, decisionAcceptPropose,
  REVIEW_QUESTIONS
} from "../src/decisions.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// ---------------------------------------------------------------- 假环境
function makeEnv(seedDecisions = [], seedGaps = []) {
  const writes = [];           // 所有非 SELECT 的 SQL 原文（红线断言用）
  const D = seedDecisions;     // lifeos_decisions 行
  const V = [];                // lifeos_decision_versions 行
  const R = [];                // lifeos_decision_reviews 行
  const G = seedGaps;          // lifeos_gap 行
  const db = {
    _D: D, _V: V, _R: R, _G: G, writes,
    prepare(sql) {
      const step = {
        binds: [],
        bind(...v) { step.binds = v; return step; },
        async run() {
          writes.push(sql);
          if (/^INSERT INTO lifeos_decisions /.test(sql)) {
            const b = step.binds;
            D.push({
              decision_id: b[0], background: b[1], problem: b[2], options_json: b[3],
              chosen_option: b[4], reasons: b[5], constraints: b[6], expected_outcome: b[7],
              risks: b[8], confidence: b[9], decided_at: b[10], review_at: b[11],
              status: b[12], source_refs: b[13], created_at: b[14], updated_at: b[15]
            });
            return { meta: { changes: 1 } };
          }
          if (/^INSERT INTO lifeos_decision_versions /.test(sql)) {
            V.push({ version_id: step.binds[0], decision_id: step.binds[1], snapshot_json: step.binds[2], change_note: step.binds[3], changed_at: step.binds[4] });
            return { meta: { changes: 1 } };
          }
          if (/^INSERT INTO lifeos_decision_reviews /.test(sql)) {
            const b = step.binds;
            R.push({ review_id: b[0], decision_id: b[1], expected: b[2], actual: b[3], outcome_rating: b[4], unexpected_events: b[5], user_reflection: b[6], evidence_refs: b[7], cognition_update_candidate: b[8], reviewed_at: b[9], created_at: b[10] });
            return { meta: { changes: 1 } };
          }
          if (/^INSERT INTO lifeos_gap /.test(sql)) {
            const cols = (sql.match(/\(([^)]+)\)\s*VALUES/) || [, ""])[1].split(",").map((s) => s.trim());
            const row = { id: (G.length ? Math.max(...G.map((g) => g.id)) : 0) + 1 };
            cols.forEach((c, i) => { row[c] = step.binds[i]; });
            G.push(row);
            return { meta: { changes: 1 } };
          }
          if (/^UPDATE lifeos_decisions SET status=\?1/.test(sql)) {
            const [to, ts, id, expectFrom] = step.binds;
            const row = D.find((d) => d.decision_id === id && d.status === expectFrom);
            if (!row) return { meta: { changes: 0 } };
            row.status = to; row.updated_at = ts;
            return { meta: { changes: 1 } };
          }
          if (/SET status='reviewed'/.test(sql)) {
            const [, id] = step.binds;
            const row = D.find((d) => d.decision_id === id && (d.status === "confirmed" || d.status === "tracking"));
            if (!row) return { meta: { changes: 0 } };
            row.status = "reviewed";
            return { meta: { changes: 1 } };
          }
          if (/^UPDATE lifeos_decisions SET /.test(sql)) {
            const b = step.binds;
            const id = b[b.length - 1];
            const row = D.find((d) => d.decision_id === id);
            if (!row) return { meta: { changes: 0 } };
            const setCols = (sql.match(/SET (.*?) WHERE/) || [, ""])[1].split(",")
              .map((s) => s.trim().split("=")[0]);
            setCols.forEach((c, i) => { row[c] = b[i]; });
            row.updated_at = b[b.length - 2];
            return { meta: { changes: 1 } };
          }
          if (/^UPDATE lifeos_gap SET status='answered'/.test(sql)) {
            const [, id] = step.binds;
            const row = G.find((g) => g.id === Number(id));
            if (!row) return { meta: { changes: 0 } };
            row.status = "answered";
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
        async first() {
          if (/^SELECT decision_id, status FROM lifeos_decisions/.test(sql)) {
            const r = D.find((d) => d.decision_id === step.binds[0]);
            return r ? { decision_id: r.decision_id, status: r.status } : null;
          }
          if (/^SELECT decision_id FROM lifeos_decisions/.test(sql)) {
            const r = D.find((d) => d.decision_id === step.binds[0]);
            return r ? { decision_id: r.decision_id } : null;
          }
          if (/^SELECT chosen_option FROM lifeos_decisions/.test(sql)) {
            const r = D.find((d) => d.decision_id === step.binds[0]);
            return r ? { chosen_option: r.chosen_option } : null;
          }
          if (/^SELECT \* FROM lifeos_decisions/.test(sql)) {
            return D.find((d) => d.decision_id === step.binds[0]) || null;
          }
          if (/^SELECT id,status,hint FROM lifeos_gap/.test(sql)) {
            const r = G.find((g) => g.id === step.binds[0]);
            return r ? { id: r.id, status: r.status, hint: r.hint } : null;
          }
          return null;
        },
        async all() {
          if (/FROM lifeos_decisions WHERE review_at IS NOT NULL/.test(sql)) {
            const today = step.binds[0];
            const out = D.filter((d) => d.review_at && d.review_at <= today && (d.status === "confirmed" || d.status === "tracking"))
              .sort((a, b) => String(a.review_at).localeCompare(String(b.review_at)));
            return { results: out };
          }
          if (/FROM lifeos_decisions/.test(sql)) {
            let out = D.slice();
            if (/WHERE status=\?1/.test(sql)) out = out.filter((d) => d.status === step.binds[0]);
            return { results: out.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at))) };
          }
          if (/FROM lifeos_decision_reviews r JOIN lifeos_decisions d/.test(sql)) {
            const out = R.map((rv) => {
              const d = D.find((x) => x.decision_id === rv.decision_id) || {};
              return { ...rv, problem: d.problem, chosen_option: d.chosen_option, reasons: d.reasons, confidence: d.confidence };
            });
            return { results: out };
          }
          return { results: [] };
        }
      };
      return step;
    }
  };
  return { DB: db };
}

function seedConfirmed(extra = {}) {
  return [{
    decision_id: "DC-A", background: "在考虑要不要换工作", problem: "要不要接 B 公司的 offer",
    options_json: JSON.stringify([{ name: "接", pros: "钱多", cons: "远" }, { name: "不接", pros: "稳", cons: "错过" }]),
    chosen_option: "接", reasons: "钱多能攒首付", constraints: "老婆孕期", expected_outcome: "半年内转正涨 30%",
    risks: "通勤 90 分钟", confidence: 70, decided_at: "2026-10-01", review_at: "2026-11-20",
    status: "confirmed", source_refs: null, created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z",
    ...extra
  }];
}

// ---------------------------------------------------------------- 创建与状态机
t("create 一律 draft 起步（AI/用户都不直接落正式决策）", async () => {
  const env = makeEnv();
  const r = await decisionCreate(env, { problem: "要不要报周末游泳班", options: [{ name: "报", pros: "近", cons: "贵" }] });
  assert.equal(r.ok, true);
  assert.equal(r.decision.status, "draft");
  assert.equal(env.DB._D[0].status, "draft");
});
t("create 缺 problem 拒绝", async () => {
  const env = makeEnv();
  const r = await decisionCreate(env, {});
  assert.equal(r.ok, false);
  assert.equal(r.code, "problem_required");
});
t("confirm 没选定选项 → need_chosen，不许确认", async () => {
  const env = makeEnv();
  const c = await decisionCreate(env, { problem: "要不要养猫" });
  const r = await decisionConfirm(env, { decision_id: c.decision.decision_id });
  assert.equal(r.ok, false);
  assert.equal(r.code, "need_chosen");
  assert.equal(env.DB._D[0].status, "draft");
});
t("confirm 有选项 → draft→confirmed；同态重复确认 → bad_transition（不许自转）", async () => {
  const env = makeEnv();
  const c = await decisionCreate(env, { problem: "要不要养猫", chosen_option: "养" });
  const id = c.decision.decision_id;
  const r = await decisionConfirm(env, { decision_id: id });
  assert.equal(r.ok, true);
  assert.equal(env.DB._D[0].status, "confirmed");
  const r2 = await decisionConfirm(env, { decision_id: id }); // confirmed→confirmed：迁移表不含自身
  assert.equal(r2.ok, false);
  assert.equal(r2.code, "bad_transition");
});
t("迁移表：draft 不能跳 tracking/reviewed，终态不能复活，unresolved 可回 confirmed", async () => {
  const env = makeEnv([
    { decision_id: "DC-S1", problem: "p", status: "draft", created_at: "1", updated_at: "1" },
    { decision_id: "DC-S2", problem: "p", status: "completed", chosen_option: "x", created_at: "1", updated_at: "1" },
    { decision_id: "DC-S3", problem: "p", status: "unresolved", chosen_option: "x", created_at: "1", updated_at: "1" }
  ]);
  const a = await decisionTrack(env, { decision_id: "DC-S1" }); // draft→tracking 非法
  assert.equal(a.ok, false);
  assert.equal(a.code, "bad_transition");
  const b = await decisionConfirm(env, { decision_id: "DC-S2" }); // completed→confirmed 非法（终态复活）
  assert.equal(b.ok, false);
  assert.equal(env.DB._D[1].status, "completed");
  const c = await decisionConfirm(env, { decision_id: "DC-S3" }); // unresolved→confirmed 唯一例外
  assert.equal(c.ok, true, "unresolved 想明白了可以回 confirmed");
});
t("track：confirmed→tracking", async () => {
  const env = makeEnv(seedConfirmed());
  const r = await decisionTrack(env, { decision_id: "DC-A" });
  assert.equal(r.ok, true);
  assert.equal(env.DB._D[0].status, "tracking");
});
t("changed 带 superseded_by 双向指针（借鉴 ADR：不改旧判断只标替代）", async () => {
  const env = makeEnv([
    ...seedConfirmed(),
    { decision_id: "DC-A2", problem: "改回周报", status: "confirmed", chosen_option: "改回", created_at: "1", updated_at: "1" }
  ]);
  const r = await decisionChanged(env, { decision_id: "DC-A", superseded_by: "DC-A2" });
  assert.equal(r.ok, true);
  assert.equal(env.DB._D[0].status, "changed");
  assert.equal(env.DB._D[0].superseded_by, "DC-A2", "旧决策记下被谁取代");
  // 目标不存在时不写指针，状态照常迁移
  const r2 = await decisionChanged(env, { decision_id: "DC-A2", superseded_by: "NOT-EXIST" });
  assert.equal(r2.ok, true);
  assert.equal(env.DB._D[1].superseded_by, undefined);
});

// ---------------------------------------------------------------- 版本快照与历史锁定
t("update 前必先整行快照进版本表（不美化保障）", async () => {
  const env = makeEnv(seedConfirmed({ status: "confirmed" }));
  const r = await decisionUpdate(env, { decision_id: "DC-A", review_at: "2026-12-01", change_note: "改期" });
  assert.equal(r.ok, true);
  assert.equal(env.DB._V.length, 1);
  const snap = JSON.parse(env.DB._V[0].snapshot_json);
  assert.equal(snap.review_at, "2026-11-20", "快照必须是改前的原值");
  assert.equal(env.DB._D[0].review_at, "2026-12-01");
});
t("已 reviewed 的决策改 reasons → history_locked，且不落版本不写库", async () => {
  const env = makeEnv(seedConfirmed({ status: "reviewed" }));
  const r = await decisionUpdate(env, { decision_id: "DC-A", reasons: "其实当时是想逃避通勤" });
  assert.equal(r.ok, false);
  assert.equal(r.code, "history_locked");
  assert.match(r.message, /reasons/);
  assert.equal(env.DB._V.length, 0, "拦下来的改动不许留快照");
  assert.equal(env.DB._D[0].reasons, "钱多能攒首付", "原判断分毫未动");
});
t("已 reviewed 仍允许改非锁定字段（review_at 复盘改期）", async () => {
  const env = makeEnv(seedConfirmed({ status: "reviewed" }));
  const r = await decisionUpdate(env, { decision_id: "DC-A", review_at: "2027-01-01" });
  assert.equal(r.ok, true);
  assert.equal(env.DB._D[0].review_at, "2027-01-01");
});
t("background（当时处境）同属锁定——事后改背景=美化叙事", async () => {
  const env = makeEnv(seedConfirmed({ status: "reviewed" }));
  const r = await decisionUpdate(env, { decision_id: "DC-A", background: "其实当时早就想走了" });
  assert.equal(r.ok, false);
  assert.equal(r.code, "history_locked");
});
t("空改动不快照（versions 只记真实变更）", async () => {
  const env = makeEnv(seedConfirmed());
  const r = await decisionUpdate(env, { decision_id: "DC-A" });
  assert.equal(r.ok, true);
  assert.equal(r.updated, 0);
  assert.equal(env.DB._V.length, 0, "没改任何字段不许留版本噪音");
});

// ---------------------------------------------------------------- 复盘
t("review 判定不在四选一内 → bad_request", async () => {
  const env = makeEnv(seedConfirmed());
  const r = await decisionReview(env, { decision_id: "DC-A", actual: "还行", outcome_rating: "great" });
  assert.equal(r.ok, false);
  assert.equal(r.code, "bad_request");
});
t("review 落库：expected 自动带出当时快照、status→reviewed、认知候选只标 needs_confirm", async () => {
  const env = makeEnv(seedConfirmed());
  const r = await decisionReview(env, {
    decision_id: "DC-A", actual: "转正了但通勤熬人", outcome_rating: "worse_than_expected",
    user_reflection: "我比自己以为的更看重时间", cognition_update_candidate: "我其实把通勤权重看得太低"
  });
  assert.equal(r.ok, true);
  const rv = env.DB._R[0];
  assert.equal(rv.expected, "半年内转正涨 30%", "复盘对读的是当时的预期原文");
  assert.equal(rv.outcome_rating, "worse_than_expected");
  assert.equal(env.DB._D[0].status, "reviewed");
  assert.equal(r.needs_cognition_confirm, true, "认知候选须人确认——只打标记不入库");
  assert.equal(env.DB._R[0].user_reflection, "我比自己以为的更看重时间", "原话不代写不改");
});
t("REVIEW_QUESTIONS 六问齐全（方案原文口径锚点）", () => {
  assert.equal(REVIEW_QUESTIONS.length, 6);
});

// ---------------------------------------------------------------- 到期队列与经验库
t("dueReviews 只捞 review_at 到期且 confirmed/tracking 的，过期最久在前", async () => {
  const env = makeEnv([
    ...seedConfirmed({ review_at: "2026-11-15" }),
    { decision_id: "DC-B", problem: "p2", status: "confirmed", review_at: "2026-11-01", chosen_option: "x", created_at: "1", updated_at: "1" },
    { decision_id: "DC-C", problem: "p3", status: "draft", review_at: "2026-11-01", created_at: "1", updated_at: "1" },
    { decision_id: "DC-D", problem: "p4", status: "confirmed", review_at: "2026-12-31", created_at: "1", updated_at: "1" }
  ]);
  const r = await decisionDueReviews(env, { today: "2026-11-23" });
  assert.deepEqual(r.due.map((d) => d.decision_id), ["DC-B", "DC-A"], "draft 不进队列、未到期不进、旧优先");
});
t("lessons 每条经验带来源决策引用 + caveat（不把一次当规律）", async () => {
  const env = makeEnv(seedConfirmed());
  const rr = await decisionReview(env, { decision_id: "DC-A", actual: "符合预期", outcome_rating: "as_expected" });
  assert.equal(rr.ok, true, "confirmed 态可复盘");
  const r = await decisionLessons(env);
  assert.equal(r.ok, true);
  assert.equal(r.reviews[0].decision_id, "DC-A");
  assert.equal(r.reviews[0].problem, "要不要接 B 公司的 offer", "经验必须能回溯到当时那条决策");
  assert.match(r.caveat, /不是普遍规律/);
  assert.equal(r.outcome_mix.as_expected, 1);
});

// ---------------------------------------------------------------- AI 提议红线
t("红线：decisionPropose 全程绝不出现 INSERT INTO lifeos_decisions", async () => {
  const env = makeEnv();
  const r = await decisionPropose(env, { problem: "要不要把课时费改成按学期收", confidence: 80 });
  assert.equal(r.ok, true);
  const decWrites = env.DB.writes.filter((s) => /INSERT INTO lifeos_decisions\b/.test(s));
  assert.equal(decWrites.length, 0, "AI 提议只许进访谈队列，绝不直接建正式决策！SQL=" + env.DB.writes.join(" ;; "));
  assert.match(env.DB.writes[0], /INSERT INTO lifeos_gap/);
});
t("propose 的 hint 带 decision_proposal| 前缀 + 提案 JSON（可回读）", async () => {
  const env = makeEnv();
  await decisionPropose(env, { problem: "要不要养鱼", chosen_option: "养", reasons: "练耐心" });
  const g = env.DB._G[0];
  assert.equal(g.kind, "decision");
  assert.ok(g.hint.startsWith("decision_proposal|"));
  const p = JSON.parse(g.hint.slice("decision_proposal|".length));
  assert.equal(p.problem, "要不要养鱼");
  assert.equal(p.chosen_option, "养");
  assert.match(g.question, /要不要养鱼/);
});
t("人确认 accept：提案 → draft 卡 + gap 结案 answered；非提案 gap 拒绝", async () => {
  const env = makeEnv([], [
    { id: 7, kind: "decision", status: "pending", hint: "decision_proposal|{\"problem\":\"要不要养鱼\",\"chosen_option\":\"养\"}", question: "q", created_at: "2026-11-23" },
    { id: 8, kind: "recall", status: "pending", hint: "普通缺口没有提案头", question: "q2", created_at: "2026-11-23" }
  ]);
  const r = await decisionAcceptPropose(env, { gap_id: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.decision.status, "draft", "人确认后也只是 draft，还要再 confirm 才算正式");
  assert.equal(env.DB._G[0].status, "answered");
  assert.equal(env.DB._D.length, 1);
  const r2 = await decisionAcceptPropose(env, { gap_id: 8 });
  assert.equal(r2.ok, false);
  assert.equal(r2.code, "not_a_proposal");
});
t("accept 已结案的 gap 拒绝（防重复建卡）", async () => {
  const env = makeEnv([], [{ id: 9, kind: "decision", status: "dismissed", hint: "decision_proposal|{\"problem\":\"x\"}" }]);
  const r = await decisionAcceptPropose(env, { gap_id: 9 });
  assert.equal(r.ok, false);
  assert.equal(r.code, "already_decided");
  assert.equal(env.DB._D.length, 0);
});

// ---------------------------------------------------------------- list
t("decisionsList status 过滤 + options JSON 解析回数组", async () => {
  const env = makeEnv(seedConfirmed());
  const all = await decisionsList(env, "");
  assert.equal(all.decisions.length, 1);
  assert.equal(all.decisions[0].options.length, 2);
  const drafts = await decisionsList(env, "draft");
  assert.equal(drafts.decisions.length, 0);
});

setTimeout(() => {
  console.log("decisions: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
