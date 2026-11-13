// LifeOS · 运动微习惯打卡（2026-11-12）
//
// 微习惯（Tiny Habits / Streaks 的做法）：行为缩到不可能失败——1 个就算当天达标；
// 完成立即有正反馈；断一天不清零历史、不责备。
// 只存"组"（北京日期 + 动作 + 次数），不存心率/轨迹，D1 容量可忽略。
// streak 查询时按日期连续性算，不落库，永远可以从原始行重建。

import { beijingDate } from "./health.js";

const KINDS = ["pushup", "squat", "highknee"];
const MAX_REPS = 999;

function prevDate(dateStr) {
  const ms = Date.parse(dateStr + "T00:00:00Z") - 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

// 连续天数：今天有记录就从今天往回数；今天还没练就从昨天往回数（今天仍有机会）。
export function computeStreak(dates, today) {
  const set = new Set(dates);
  let cur = set.has(today) ? today : prevDate(today);
  let n = 0;
  while (set.has(cur)) { n++; cur = prevDate(cur); }
  return n;
}

export async function exerciseToday(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const today = beijingDate(Date.now());
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT kind, SUM(reps) AS reps, COUNT(*) AS sets FROM exercise_log WHERE date=?1 GROUP BY kind"
    ).bind(today).all();
    rows = (r && r.results) || [];
  } catch {
    return { ok: false, code: "table_missing" };
  }
  const totals = {}, sets = {};
  for (const k of KINDS) { totals[k] = 0; sets[k] = 0; }
  for (const row of rows) {
    if (KINDS.indexOf(row.kind) < 0) continue;
    totals[row.kind] = Number(row.reps || 0);
    sets[row.kind] = Number(row.sets || 0);
  }
  let streak = 0;
  try {
    const dr = await env.DB.prepare(
      "SELECT DISTINCT date FROM exercise_log ORDER BY date DESC LIMIT 400"
    ).all();
    streak = computeStreak(((dr && dr.results) || []).map((x) => x.date), today);
  } catch { /* streak 算不出不影响打卡视图 */ }
  const total = KINDS.reduce((a, k) => a + totals[k], 0);
  return { ok: true, date: today, done: total > 0, totals, sets, streak, total_reps: total };
}

const KIND_LABELS = { pushup: "俯卧撑", squat: "深蹲", highknee: "高抬腿" };

// 指定北京日期的运动汇总：今天页用“昨天”，其他接口仍可用“今天”。
export async function exerciseDate(env, date) {
  if (!env || !env.DB) return { ok: false, code: "db_missing", date: date || null };
  const d = String(date || beijingDate(Date.now()));
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT kind, SUM(reps) AS reps, COUNT(*) AS sets FROM exercise_log WHERE date=?1 GROUP BY kind"
    ).bind(d).all();
    rows = (r && r.results) || [];
  } catch {
    return { ok: false, code: "table_missing", date: d };
  }
  const items = [];
  let totalReps = 0, totalSets = 0;
  for (const k of KINDS) {
    const row = rows.filter((x) => x.kind === k)[0];
    if (!row) continue;
    const reps = Number(row.reps || 0);
    const sets = Number(row.sets || 0);
    if (!reps) continue;
    items.push({ kind: k, label: KIND_LABELS[k], reps, sets });
    totalReps += reps;
    totalSets += sets;
  }
  return { ok: true, date: d, done: items.length > 0, items, total_reps: totalReps, total_sets: totalSets };
}

export async function exerciseYesterday(env) {
  const today = beijingDate(Date.now());
  const y = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  return exerciseDate(env, y);
}

export async function exerciseLog(env, input) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const body = input && typeof input === "object" ? input : {};
  const kind = String(body.kind || "");
  const reps = Math.round(Number(body.reps));
  if (KINDS.indexOf(kind) < 0) return { ok: false, code: "invalid_kind" };
  if (!Number.isFinite(reps) || reps < 1 || reps > MAX_REPS) return { ok: false, code: "invalid_reps" };
  const date = beijingDate(Date.now());
  try {
    await env.DB.prepare(
      "INSERT INTO exercise_log (date, kind, reps, created_at) VALUES (?1,?2,?3,?4)"
    ).bind(date, kind, reps, new Date().toISOString()).run();
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
  return await exerciseToday(env);
}