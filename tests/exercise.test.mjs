// 2026-11-12 运动微习惯：后端校验/streak + 前端计数状态机。
// 前端逻辑用标记把线上函数原样取出求值——测的是浏览器真正跑的那份，不是副本。
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeStreak, exerciseToday, exerciseLog } from "../src/exercise.js";
import { beijingDate } from "../src/health.js";
import { fakeDb } from "./fake-store.mjs";
import { MOBILE_HTML } from "../src/mobile-page.js";

const today = beijingDate(Date.now());
function shift(dateStr, days) {
  return new Date(Date.parse(dateStr + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
}

test("streak：今天有记录就从今天往回数", () => {
  assert.equal(computeStreak([today, shift(today, -1), shift(today, -2)], today), 3);
});

test("streak：今天还没练就从昨天往回数（今天仍有机会）", () => {
  assert.equal(computeStreak([shift(today, -1), shift(today, -2)], today), 2);
});

test("streak：断一天就停，历史不清零", () => {
  assert.equal(computeStreak([today, shift(today, -1), shift(today, -3)], today), 2);
  assert.equal(computeStreak([], today), 0);
});

function envWith(rows, dates) {
  return {
    DB: fakeDb([
      { sql: /GROUP BY kind/, all: rows },
      { sql: /SELECT DISTINCT date/, all: dates.map((d) => ({ date: d })) }
    ])
  };
}

test("exerciseToday：各动作总数 + done + streak", async () => {
  const env = envWith(
    [{ kind: "squat", reps: 15, sets: 2 }, { kind: "pushup", reps: 5, sets: 1 }],
    [today, shift(today, -1)]
  );
  const d = await exerciseToday(env);
  assert.equal(d.ok, true);
  assert.equal(d.done, true);
  assert.equal(d.totals.squat, 15);
  assert.equal(d.totals.highknee, 0);
  assert.equal(d.total_reps, 20);
  assert.equal(d.streak, 2);
});

test("exerciseToday：今天没练 → done=false", async () => {
  const d = await exerciseToday(envWith([], []));
  assert.equal(d.done, false);
  assert.equal(d.streak, 0);
});

test("exerciseLog：非法动作与次数拒收", async () => {
  const env = envWith([], []);
  assert.equal((await exerciseLog(env, { kind: "running", reps: 5 })).code, "invalid_kind");
  assert.equal((await exerciseLog(env, { kind: "squat", reps: 0 })).code, "invalid_reps");
  assert.equal((await exerciseLog(env, { kind: "squat", reps: 1000 })).code, "invalid_reps");
  assert.equal((await exerciseLog(env, { kind: "squat", reps: "abc" })).code, "invalid_reps");
});

test("exerciseLog：按北京日期写一组，返回最新总数", async () => {
  const env = envWith([{ kind: "squat", reps: 12, sets: 1 }], [today]);
  const d = await exerciseLog(env, { kind: "squat", reps: 12 });
  assert.equal(d.ok, true);
  assert.equal(d.done, true);
  const ins = env.DB.writes.find((w) => /INSERT INTO exercise_log/.test(w.sql));
  assert.ok(ins, "应写入 exercise_log");
  assert.equal(ins.binds[0], today);
  assert.equal(ins.binds[1], "squat");
  assert.equal(ins.binds[2], 12);
});

// ---- 前端状态机：原样取出线上函数 ----
function exFns() {
  const a = MOBILE_HTML.indexOf("/* EX_SRC_BEGIN */");
  const b = MOBILE_HTML.indexOf("/* EX_SRC_END */");
  assert.ok(a > 0 && b > a, "找不到运动函数标记");
  return new Function(MOBILE_HTML.slice(a, b) +
    "; return { EX_KINDS: EX_KINDS, exNewState: exNewState, exTotal: exTotal, exTapState: exTapState, exSaved: exSaved, exSummaryText: exSummaryText };")();
}

test("计数：同动作连点累加，换动作立即存上一组", () => {
  const { exNewState, exTapState, exTotal } = exFns();
  const st = exNewState();
  assert.equal(exTapState(st, "squat"), null);
  assert.equal(exTapState(st, "squat"), null);
  assert.equal(exTapState(st, "squat"), null);
  assert.equal(st.pendingReps, 3);
  assert.equal(exTotal(st), 3);
  const flush = exTapState(st, "pushup");
  assert.deepEqual(flush, { kind: "squat", reps: 3 });
  assert.equal(st.pendingKind, "pushup");
  assert.equal(st.pendingReps, 1);
});

test("存成功：服务器总数为准；保存期间新点的一组不被清掉（竞态回归）", () => {
  const { exNewState, exTapState, exSaved, exSummaryText, exTotal } = exFns();
  const st = exNewState();
  exTapState(st, "squat");
  exTapState(st, "squat");
  const flush = exTapState(st, "pushup");
  assert.deepEqual(flush, { kind: "squat", reps: 2 });
  exSaved(st, { date: "2026-11-12", done: true, totals: { squat: 2 }, streak: 3 });
  assert.equal(st.pendingKind, "pushup", "新一组不能被上一组的响应清掉");
  assert.equal(st.pendingReps, 1);
  assert.equal(st.done, true);
  assert.equal(exTotal(st), 3);
  assert.equal(exSummaryText(st), "深蹲×2");
  assert.equal(st.streak, 3);
});

test("页面元素：三个动作按钮在今天的运动条中各一处，无模板插值", () => {
  // 历史形态是「右轨 + 今天区」各一处；UI 演进后右轨已收起，
  // 三个按钮统一放在今天页的 exStrip。测试跟产品形态，不为旧断言改 UI。
  assert.equal((MOBILE_HTML.match(/data-kind="pushup"/g) || []).length, 1);
  assert.equal((MOBILE_HTML.match(/data-kind="squat"/g) || []).length, 1);
  assert.equal((MOBILE_HTML.match(/data-kind="highknee"/g) || []).length, 1);
  assert.match(MOBILE_HTML, /id="btnExercise"/);
  // 健康已从独立轨道钮收进「今天页 + 设置左滑」，不再要求 btnHealth。
  // 运动区现挂今天页 texerciseSec / texercise（旧 exStrip 已移除）。
  assert.match(MOBILE_HTML, /id="texerciseSec"/);
  assert.match(MOBILE_HTML, /id="texercise"/);
  assert.equal((MOBILE_HTML.match(/\$\{/g) || []).length, 0);
});