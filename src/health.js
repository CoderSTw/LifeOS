// LifeOS · 健康日聚合、天气与日报
//
// 只存日聚合和运动事件；原始 Health 导出留在手机/本地，不进 D1。
// 分析只做趋势、相关性和提醒，不做诊断。所有免费模型按 2026-11-10 授权可读健康聚合。

import { callModel } from "./model-router.js";
import { HEALTH_BASELINE_6Y } from "./health_baseline_6y.js";
// P3-B 数据源状态打点（data-sources.js 零依赖，不成环）
import { sourceBegin, sourceDone } from "./data-sources.js";

const BJ_MS = 8 * 3600 * 1000;
const QINGDAO = { lat: 36.0671, lon: 120.3826 };

const RANGES = {
  steps: [0, 200000],
  distance_km: [0, 500],
  active_energy_kcal: [0, 10000],
  exercise_minutes: [0, 1440],
  stand_hours: [0, 24],
  sleep_total_min: [0, 1440],
  sleep_deep_min: [0, 1440],
  sleep_rem_min: [0, 1440],
  sleep_core_min: [0, 1440],
  resting_hr: [20, 250],
  hrv_ms: [0, 500],
  respiratory_rate: [0, 60],
  spo2: [50, 100],
  weight_kg: [20, 300]
};

export function beijingDate(ms) {
  const d = new Date((Number(ms) || Date.now()) + BJ_MS);
  const p = (n) => (n < 10 ? "0" : "") + n;
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
}

function isDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) && Number.isFinite(Date.parse(String(s) + "T00:00:00Z"));
}

export function clampHealthMetrics(input) {
  const src = input && typeof input === "object" ? input : {};
  const metrics = {};
  const dropped = [];
  for (const key of Object.keys(RANGES)) {
    if (src[key] === undefined || src[key] === null || src[key] === "") continue;
    let raw = src[key];
    if (Array.isArray(raw)) {
      if (!raw.length) continue;
      raw = raw.reduce((a, x) => a + (Number(x) || 0), 0);
    } else if (typeof raw === "string" && /[,;\s]/.test(raw)) {
      // Shortcuts 有时把 List 变成 "13, 15, 233" 这样的字符串，而不是数组。
      const nums = raw.match(/-?\d+(?:\.\d+)?/g);
      if (!nums || !nums.length) continue;
      raw = nums.reduce((a, x) => a + Number(x), 0);
    }
    const n = Number(raw);
    const [lo, hi] = RANGES[key];
    if (!Number.isFinite(n) || n < lo || n > hi) { dropped.push(key); continue; }
    metrics[key] = Math.round(n * 100) / 100;
  }
  return { metrics, dropped };
}

function cleanWorkouts(input) {
  const arr = Array.isArray(input) ? input.slice(0, 50) : [];
  const out = [];
  for (const w of arr) {
    if (!w || typeof w !== "object") continue;
    const duration = Number(w.duration_min);
    const avg = Number(w.avg_hr);
    const max = Number(w.max_hr);
    const energy = Number(w.energy_kcal);
    out.push({
      type: String(w.type || "workout").slice(0, 40),
      start_at: w.start_at ? String(w.start_at).slice(0, 40) : null,
      duration_min: Number.isFinite(duration) && duration >= 0 && duration <= 1440 ? Math.round(duration) : null,
      avg_hr: Number.isFinite(avg) && avg >= 20 && avg <= 250 ? Math.round(avg * 10) / 10 : null,
      max_hr: Number.isFinite(max) && max >= 20 && max <= 250 ? Math.round(max * 10) / 10 : null,
      energy_kcal: Number.isFinite(energy) && energy >= 0 && energy <= 10000 ? Math.round(energy) : null
    });
  }
  return out;
}

// P3-B 数据源状态打点包装：原逻辑在 healthIngestCore（一字未动），
// 这里只在入口/出口给 lifeos_data_source 记"手表健康"来源的同步状态。
// 打点失败绝不影响摄入（sourceBegin/sourceDone 内部全 catch）。dry_run 不打点。
export async function healthIngest(env, input) {
  const b = input && typeof input === "object" ? input : {};
  const dry = b.dry_run === true;
  if (!dry) await sourceBegin(env, "health_shortcuts");
  const out = await healthIngestCore(env, input);
  if (!dry) await sourceDone(env, "health_shortcuts", !!(out && out.ok), out && !out.ok ? ((out.code || "") + " " + (out.detail || "")) : null);
  return out;
}

async function healthIngestCore(env, input) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const body = input && typeof input === "object" ? input : {};
  const rawDate = String(body.date || "").trim();
  const date = rawDate || beijingDate(Date.now() - 86400000);
  if (!isDate(date)) return { ok: false, code: "invalid_date" };
  const today = beijingDate(Date.now());
  const floor = beijingDate(Date.now() - 14 * 86400000);
  if (date > today) return { ok: false, code: "future_date" };
  if (date < floor) return { ok: false, code: "too_old", detail: "只接受最近 14 天" };

  const { metrics, dropped } = clampHealthMetrics(body.metrics || body);
  const workouts = cleanWorkouts(body.workouts);
  if (!Object.keys(metrics).length && !workouts.length) {
    return { ok: false, code: "empty_payload", dropped };
  }
  if (body.dry_run === true) {
    return { ok: true, dry_run: true, date, metrics, dropped, workouts, analysis_pending: false };
  }

  const now = new Date().toISOString();
  const source = String(body.source || "shortcuts").slice(0, 20);
  await env.DB.prepare(
    "INSERT INTO health_daily (date, source, steps, distance_km, active_energy_kcal, exercise_minutes, stand_hours, " +
    "sleep_total_min, sleep_deep_min, sleep_rem_min, sleep_core_min, resting_hr, hrv_ms, respiratory_rate, spo2, weight_kg, " +
    "workouts_count, raw_json, created_at, updated_at) VALUES " +
    "(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20) " +
    "ON CONFLICT(date) DO UPDATE SET source=excluded.source, steps=COALESCE(excluded.steps, health_daily.steps), " +
    "distance_km=COALESCE(excluded.distance_km, health_daily.distance_km), " +
    "active_energy_kcal=COALESCE(excluded.active_energy_kcal, health_daily.active_energy_kcal), " +
    "exercise_minutes=COALESCE(excluded.exercise_minutes, health_daily.exercise_minutes), " +
    "stand_hours=COALESCE(excluded.stand_hours, health_daily.stand_hours), " +
    "sleep_total_min=COALESCE(excluded.sleep_total_min, health_daily.sleep_total_min), " +
    "sleep_deep_min=COALESCE(excluded.sleep_deep_min, health_daily.sleep_deep_min), " +
    "sleep_rem_min=COALESCE(excluded.sleep_rem_min, health_daily.sleep_rem_min), " +
    "sleep_core_min=COALESCE(excluded.sleep_core_min, health_daily.sleep_core_min), " +
    "resting_hr=COALESCE(excluded.resting_hr, health_daily.resting_hr), " +
    "hrv_ms=COALESCE(excluded.hrv_ms, health_daily.hrv_ms), " +
    "respiratory_rate=COALESCE(excluded.respiratory_rate, health_daily.respiratory_rate), " +
    "spo2=COALESCE(excluded.spo2, health_daily.spo2), " +
    "weight_kg=COALESCE(excluded.weight_kg, health_daily.weight_kg), " +
    "workouts_count=excluded.workouts_count, raw_json=excluded.raw_json, updated_at=excluded.updated_at"
  ).bind(
    date, source, metrics.steps ?? null, metrics.distance_km ?? null, metrics.active_energy_kcal ?? null,
    metrics.exercise_minutes ?? null, metrics.stand_hours ?? null, metrics.sleep_total_min ?? null,
    metrics.sleep_deep_min ?? null, metrics.sleep_rem_min ?? null, metrics.sleep_core_min ?? null,
    metrics.resting_hr ?? null, metrics.hrv_ms ?? null, metrics.respiratory_rate ?? null,
    metrics.spo2 ?? null, metrics.weight_kg ?? null, workouts.length,
    JSON.stringify({ metrics, workouts }).slice(0, 20000), now, now
  ).run();

  await env.DB.prepare("DELETE FROM health_workouts WHERE date=?1").bind(date).run();
  for (let i = 0; i < workouts.length; i++) {
    const w = workouts[i];
    await env.DB.prepare(
      "INSERT INTO health_workouts (id, date, type, start_at, duration_min, avg_hr, max_hr, energy_kcal, raw_json, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)"
    ).bind("HW-" + date + "-" + i, date, w.type, w.start_at, w.duration_min, w.avg_hr, w.max_hr, w.energy_kcal,
      JSON.stringify(w).slice(0, 2000), now).run();
  }

  // 数据变了，当天旧的规则/模型日报就过期了：删掉，下次读日报时按新数字重算。
  // 不加这一步，昨天下午上传的半天数据生成的「活动量偏低」会一直挂在日报上不更新。
  try { await env.DB.prepare("DELETE FROM health_insights WHERE date=?1 AND kind='daily'").bind(date).run(); } catch {}

  return { ok: true, date, metrics_saved: Object.keys(metrics).length, workouts_saved: workouts.length, dropped, analysis_pending: true };
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return v.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean);
  return [];
}

// 更贴近健康 App 的优先级：先算 Watch；iPhone 样本只要和任何 Watch 分钟重叠就丢掉，
// 完全不重叠的 iPhone 步数才补进来。
export function dedupeBySourceOverlap(values, starts, ends, sources) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const es = asArray(ends);
  const sr = asArray(sources);
  const n = Math.min(vs.length, ss.length);
  const watchMinutes = new Set();
  const watchByDate = {};
  const phone = [];
  for (let i = 0; i < n; i++) {
    const start = sampleMs(ss[i]);
    const value = Number(vs[i]);
    if (start === null || !Number.isFinite(value)) continue;
    const end = es[i] !== undefined ? sampleMs(es[i]) : null;
    const duration = end !== null && end > start ? end - start : 60000;
    const minutes = Math.max(1, Math.min(60, Math.ceil(duration / 60000)));
    const date = beijingDate(start);
    const isWatch = /watch/i.test(String(sr[i] || ""));
    if (isWatch) {
      watchByDate[date] = (watchByDate[date] || 0) + value;
      for (let k = 0; k < minutes; k++) watchMinutes.add(Math.floor((start + k * 60000) / 60000));
    } else {
      phone.push({ start, value, minutes, date });
    }
  }
  const out = Object.assign({}, watchByDate);
  for (const p of phone) {
    let overlaps = false;
    for (let k = 0; k < p.minutes; k++) {
      if (watchMinutes.has(Math.floor((p.start + k * 60000) / 60000))) { overlaps = true; break; }
    }
    if (!overlaps) out[p.date] = (out[p.date] || 0) + p.value;
  }
  return out;
}

export function sumWatchOnlyByDate(values, starts, sources) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const sr = asArray(sources);
  const n = Math.min(vs.length, ss.length);
  const out = {};
  for (let i = 0; i < n; i++) {
    if (!/watch/i.test(String(sr[i] || ""))) continue;
    const date = sampleDate(ss[i]);
    const value = Number(vs[i]);
    if (!date || !Number.isFinite(value)) continue;
    out[date] = (out[date] || 0) + value;
  }
  return out;
}

export function averageBySourceDate(values, starts, sources, re) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const sr = asArray(sources);
  const n = Math.min(vs.length, ss.length);
  const sums = {}, counts = {};
  const match = re || /watch/i;
  for (let i = 0; i < n; i++) {
    if (!match.test(String(sr[i] || ""))) continue;
    const date = sampleDate(ss[i]);
    const value = Number(vs[i]);
    if (!date || !Number.isFinite(value)) continue;
    sums[date] = (sums[date] || 0) + value;
    counts[date] = (counts[date] || 0) + 1;
  }
  const out = {};
  for (const date of Object.keys(sums)) {
    out[date] = Math.round((sums[date] / counts[date]) * 10) / 10;
  }
  return out;
}

// HRV（SDNN）日均：Shortcuts 可能把值渲染成 "42 毫秒" 这类带单位的字符串，
// 所以先抽数字再平均；同一天有 Watch 样本时只用 Watch，没有 Watch 才用全部样本。
// sources 整列为空也不会丢数据（和 sleep_sources 那颗地雷不同，这里不拿来源当开关）。
export function averageHrvByDate(values, starts, sources) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const sr = asArray(sources);
  const n = Math.min(vs.length, ss.length);
  const sums = {}, counts = {}, watchSums = {}, watchCounts = {};
  const hasSources = sr.length > 0;
  for (let i = 0; i < n; i++) {
    const m = String(vs[i] === null || vs[i] === undefined ? "" : vs[i]).match(/-?\d+(?:\.\d+)?/);
    if (!m) continue;
    const value = Number(m[0]);
    if (!Number.isFinite(value)) continue;
    const date = sampleDate(ss[i]);
    if (!date) continue;
    sums[date] = (sums[date] || 0) + value;
    counts[date] = (counts[date] || 0) + 1;
    if (hasSources && /watch/i.test(String(sr[i] || ""))) {
      watchSums[date] = (watchSums[date] || 0) + value;
      watchCounts[date] = (watchCounts[date] || 0) + 1;
    }
  }
  const out = {};
  for (const date of Object.keys(sums)) {
    const useWatch = !!watchCounts[date];
    const s = useWatch ? watchSums[date] : sums[date];
    const c = useWatch ? watchCounts[date] : counts[date];
    out[date] = Math.round((s / c) * 10) / 10;
  }
  return out;
}

function parseDurationSec(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const s = String(v || "").trim();
  if (!s) return null;
  if (s.indexOf(":") >= 0) {
    const parts = s.split(":").map(Number);
    if (parts.some((x) => !Number.isFinite(x))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }
  if (/小时|分钟|分|秒/.test(s)) {
    let sec = 0;
    const h = s.match(/(\d+)\s*小时/);
    const m = s.match(/(\d+)\s*(?:分钟|分)/);
    const x = s.match(/(\d+)\s*秒/);
    if (h) sec += Number(h[1]) * 3600;
    if (m) sec += Number(m[1]) * 60;
    if (x) sec += Number(x[1]);
    return sec > 0 ? sec : null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function sleepStage(category) {
  const c = String(category || "").toLowerCase();
  if (/清醒|awake|wake/.test(c)) return "awake";
  if (/卧床|在床|in\s*bed|inbed/.test(c)) return "inbed";
  if (/深度|deep/.test(c)) return "deep";
  // 真机 Shortcuts 返回的是「快速动眼睡眠」（动眼），不是「快速眼动」（眼动）。
  // 2026-11-13 实测：只写 /快速眼动|rem/ 时 REM 全部落到 generic，被
  // total=深+REM+核 排除，睡眠总时长系统性少 80-125 分钟。两种字序都认。
  if (/快速眼动|快速动眼|动眼|rem/.test(c)) return "rem";
  if (/核心|core/.test(c)) return "core";
  return "generic";
}

function sleepNightDate(ms) {
  const bj = new Date(ms + BJ_MS);
  const hour = bj.getUTCHours();
  return hour < 12 ? beijingDate(ms - 86400000) : beijingDate(ms);
}

export function groupSleepByNight(durations, starts, sources, categories) {
  const ds = asArray(durations);
  const ss = asArray(starts);
  const sr = asArray(sources);
  const cs = asArray(categories);
  const n = Math.min(ds.length, ss.length);
  const nights = {};
  const hasSources = sr.length > 0;
  for (let i = 0; i < n; i++) {
    if (hasSources && !/watch/i.test(String(sr[i] || ""))) continue;
    const start = sampleMs(ss[i]);
    const sec = parseDurationSec(ds[i]);
    if (start === null || sec === null || sec <= 0) continue;
    const stage = sleepStage(cs[i]);
    if (stage === "awake" || stage === "inbed") continue;
    const date = sleepNightDate(start);
    const b = nights[date] || { generic: 0, deep: 0, rem: 0, core: 0 };
    if (stage === "deep") b.deep += sec;
    else if (stage === "rem") b.rem += sec;
    else if (stage === "core") b.core += sec;
    else b.generic += sec;
    nights[date] = b;
  }
  const out = {};
  for (const date of Object.keys(nights)) {
    const b = nights[date];
    const deep = Math.round(b.deep / 60);
    const rem = Math.round(b.rem / 60);
    const core = Math.round(b.core / 60);
    const generic = Math.round(b.generic / 60);
    const stages = deep + rem + core;
    // 总时长直接等于三个已取整阶段之和，保证报告里“总 = 深 + REM + 核心”不再差 1 分钟。
    // 原始秒数仍然逐段累加，这里只是取整口径统一。
    const total = stages > 0 ? stages : generic;
    if (total <= 0) continue;
    out[date] = { total_min: total, deep_min: deep, rem_min: rem, core_min: core };
  }
  return out;
}

// Watch 优先、iPhone 只补空档：同一分钟有 Watch 就只用 Watch，没有 Watch 才用 iPhone。
export function dedupeSamplesBySource(values, starts, ends, sources) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const es = asArray(ends);
  const sr = asArray(sources);
  const n = Math.min(vs.length, ss.length);
  const buckets = {};
  for (let i = 0; i < n; i++) {
    const start = sampleMs(ss[i]);
    const value = Number(vs[i]);
    if (start === null || !Number.isFinite(value)) continue;
    const end = es[i] !== undefined ? sampleMs(es[i]) : null;
    const duration = end !== null && end > start ? end - start : 60000;
    const minutes = Math.max(1, Math.min(60, Math.ceil(duration / 60000)));
    const per = value / minutes;
    const source = String(sr[i] || "");
    const watch = /watch/i.test(source);
    for (let k = 0; k < minutes; k++) {
      const t = start + k * 60000;
      const date = beijingDate(t);
      const key = date + ":" + Math.floor(t / 60000);
      if (!buckets[key]) buckets[key] = { date, watch: 0, phone: 0 };
      const field = watch ? "watch" : "phone";
      if (per > buckets[key][field]) buckets[key][field] = per;
    }
  }
  const out = {};
  for (const key of Object.keys(buckets)) {
    const b = buckets[key];
    const value = b.watch > 0 ? b.watch : b.phone;
    if (value > 0) out[b.date] = (out[b.date] || 0) + value;
  }
  return out;
}

export function sampleDate(v) {
  if (v instanceof Date) return beijingDate(v.getTime());
  const s = String(v || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const ts = Date.parse(s);
    if (Number.isFinite(ts)) return beijingDate(ts);
  }
  const m = s.match(/^(\d{4})[-/年、](\d{1,2})[-/月、](\d{1,2})/);
  if (!m) return null;
  const p = (n) => (n < 10 ? "0" : "") + n;
  return m[1] + "-" + p(Number(m[2])) + "-" + p(Number(m[3]));
}

export function sampleMs(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number" && Number.isFinite(v)) return v > 1e12 ? v : v * 1000;
  const s = String(v || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const ts = Date.parse(s);
    if (Number.isFinite(ts)) return ts;
  }
  const m = s.match(/^(\d{4})[-/年、](\d{1,2})[-/月、](\d{1,2})(?:[ T日]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]) - 1, d = Number(m[3]);
  const h = Number(m[4] || 0), mi = Number(m[5] || 0), se = Number(m[6] || 0);
  // 无时区的样本按北京时间解析
  return Date.UTC(y, mo, d, h - 8, mi, se);
}

// 双来源去重：按 1 分钟桶，同一分钟只取一个值（取较大者）。
// 重叠的 iPhone/Watch 步数不会相加；只有一方覆盖的分钟仍会保留。
export function dedupeSamplesByDate(values, starts, ends) {
  const vs = asArray(values);
  const ss = asArray(starts);
  const es = asArray(ends);
  const n = Math.min(vs.length, ss.length);
  const buckets = {};
  for (let i = 0; i < n; i++) {
    const start = sampleMs(ss[i]);
    const value = Number(vs[i]);
    if (start === null || !Number.isFinite(value)) continue;
    const end = es[i] !== undefined ? sampleMs(es[i]) : null;
    const duration = end !== null && end > start ? end - start : 60000;
    const minutes = Math.max(1, Math.min(60, Math.ceil(duration / 60000)));
    const per = value / minutes;
    for (let k = 0; k < minutes; k++) {
      const t = start + k * 60000;
      const date = beijingDate(t);
      const key = date + ":" + Math.floor(t / 60000);
      if (!buckets[key] || per > buckets[key].value) buckets[key] = { date, value: per };
    }
  }
  const out = {};
  for (const key of Object.keys(buckets)) {
    const b = buckets[key];
    out[b.date] = (out[b.date] || 0) + b.value;
  }
  return out;
}

export function groupSamplesByDate(values, dates) {
  const vs = asArray(values);
  const ds = asArray(dates);
  const n = Math.min(vs.length, ds.length);
  const out = {};
  for (let i = 0; i < n; i++) {
    const date = sampleDate(ds[i]);
    const value = Number(vs[i]);
    if (!date || !Number.isFinite(value)) continue;
    out[date] = (out[date] || 0) + value;
  }
  return out;
}

export async function healthIngestSamples(env, input) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const v = input && typeof input === "object" ? input : {};
  const sleepDurations = asArray(v.sleep_durations);
  const sleepStarts = asArray(v.sleep_starts);
  const sleepSources = asArray(v.sleep_sources);
  const sleepCategories = asArray(v.sleep_categories);
  const diagnostics = {
    hr: {
      values: asArray(v.hr_values).length,
      starts: asArray(v.hr_starts).length,
      sources: asArray(v.hr_sources).length
    },
    sleep: {
      durations: sleepDurations.length,
      starts: sleepStarts.length,
      sources: sleepSources.length,
      categories: sleepCategories.length,
      first_duration_type: sleepDurations.length ? typeof sleepDurations[0] : null,
      first_source: sleepSources.length ? String(sleepSources[0] || "").slice(0, 80) : null,
      first_category: sleepCategories.length ? String(sleepCategories[0] || "").slice(0, 80) : null,
      // 排障用：只带第一条的时长/开始时间/解析结果，不含其他健康内容
      first_duration: sleepDurations.length ? String(sleepDurations[0]).slice(0, 40) : null,
      first_start: sleepStarts.length ? String(sleepStarts[0]).slice(0, 40) : null,
      first_start_ms: sleepStarts.length ? sampleMs(sleepStarts[0]) : null,
      first_parsed_sec: sleepDurations.length ? parseDurationSec(sleepDurations[0]) : null,
      first_stage: sleepCategories.length ? sleepStage(sleepCategories[0]) : null
    }
  };
  // 睡眠覆盖度诊断：类别分布 + 清醒/卧床分钟。用来判断"4 小时"是真实睡着，
  // 还是只抓到了部分阶段（例如 REM 全缺），不影响入库结果。
  {
    const counts = {};
    let awakeSec = 0, inbedSec = 0, genericSec = 0;
    const n = Math.min(sleepDurations.length, sleepStarts.length);
    for (let i = 0; i < n; i++) {
      const label = String(sleepCategories[i] || "空").slice(0, 20);
      counts[label] = (counts[label] || 0) + 1;
      const sec = parseDurationSec(sleepDurations[i]);
      if (sec === null || sec <= 0) continue;
      const st = sleepStage(sleepCategories[i]);
      if (st === "awake") awakeSec += sec;
      else if (st === "inbed") inbedSec += sec;
      else if (st === "generic") genericSec += sec;
    }
    diagnostics.sleep.category_counts = counts;
    diagnostics.sleep.awake_min = Math.round(awakeSec / 60);
    diagnostics.sleep.inbed_min = Math.round(inbedSec / 60);
    diagnostics.sleep.generic_min = Math.round(genericSec / 60);
    diagnostics.sleep.last_start = sleepStarts.length ? String(sleepStarts[sleepStarts.length - 1]).slice(0, 40) : null;
  }
  const steps = v.steps_sources
    ? dedupeBySourceOverlap(v.steps_values, v.steps_starts, v.steps_ends, v.steps_sources)
    : v.steps_starts
      ? dedupeSamplesByDate(v.steps_values, v.steps_starts, v.steps_ends)
      : groupSamplesByDate(v.steps_values, v.steps_dates);
  const watchCal = v.active_sources
    ? sumWatchOnlyByDate(v.active_values, v.active_starts, v.active_sources)
    : null;
  const cal = watchCal && Object.keys(watchCal).length
    ? watchCal
    : v.active_starts
      ? dedupeSamplesByDate(v.active_values, v.active_starts, v.active_ends)
      : groupSamplesByDate(v.active_values, v.active_dates);
  const hr = v.hr_sources
    ? averageBySourceDate(v.hr_values, v.hr_starts, v.hr_sources, /watch/i)
    : {};
  const hrv = averageHrvByDate(v.hrv_values, v.hrv_starts, v.hrv_sources);
  // 睡眠不抖机灵：只要拿到了时长就归并，Source 缺失/为空由 groupSleepByNight 自己处理。
  // 之前用 v.sleep_sources 做开关，Shortcuts 一旦不返回 Source 键，整段睡眠就被丢掉。
  const sleep = sleepDurations.length
    ? groupSleepByNight(sleepDurations, sleepStarts, sleepSources, sleepCategories) : {};
  // 睡眠只写批次里最新的 N 个夜晚。真机实测 Shortcuts 的日期过滤语义是
  // “从 N 天前的 0 点开始”，所以最老那一晚通常只剩后半夜；半截值覆盖上一次
  // 算出的完整值比漏一天更糟。默认 3，正好等于「每次补传最近 3 天」的要求。
  // 历史回填时可用 env.HEALTH_SLEEP_NIGHTS 临时放宽（改回 3 即恢复保护）。
  const nightLimit = Math.min(14, Math.max(1, Number(env.HEALTH_SLEEP_NIGHTS) || 3));
  const sleepDates = Object.keys(sleep).sort();
  const writableSleep = new Set(sleepDates.slice(-nightLimit));
  diagnostics.sleep.nights = sleepDates;
  diagnostics.sleep.nights_written = Array.from(writableSleep);
  diagnostics.sleep.night_limit = nightLimit;
  diagnostics.hrv = {
    values: asArray(v.hrv_values).length,
    starts: asArray(v.hrv_starts).length,
    sources: asArray(v.hrv_sources).length,
    days: Object.keys(hrv).length
  };
  const dates = Array.from(new Set(
    Object.keys(steps).concat(Object.keys(cal)).concat(Object.keys(hr))
      .concat(Object.keys(sleep)).concat(Object.keys(hrv))
  )).sort();
  if (!dates.length) {
    return {
      ok: false,
      code: "no_dated_samples",
      diagnostics,
      counts: {
        steps_values: asArray(v.steps_values).length,
        steps_dates: asArray(v.steps_dates).length,
        active_values: asArray(v.active_values).length,
        active_dates: asArray(v.active_dates).length
      }
    };
  }
  if (v.dry_run === true) {
    return { ok: true, dry_run: true, dates, steps, active_energy_kcal: cal, resting_hr: hr, hrv_ms: hrv, sleep, diagnostics };
  }
  const results = [];
  for (const date of dates) {
    const metrics = {};
    if (steps[date] !== undefined) metrics.steps = steps[date];
    if (cal[date] !== undefined) metrics.active_energy_kcal = cal[date];
    if (hr[date] !== undefined) metrics.resting_hr = hr[date];
    if (hrv[date] !== undefined) metrics.hrv_ms = hrv[date];
    if (sleep[date] && writableSleep.has(date)) {
      metrics.sleep_total_min = sleep[date].total_min;
      if (sleep[date].deep_min) metrics.sleep_deep_min = sleep[date].deep_min;
      if (sleep[date].rem_min) metrics.sleep_rem_min = sleep[date].rem_min;
      if (sleep[date].core_min) metrics.sleep_core_min = sleep[date].core_min;
    }
    if (!Object.keys(metrics).length) continue;
    const r = await healthIngest(env, { date, source: "shortcuts-samples", metrics });
    results.push({ date, ok: !!r.ok, code: r.code || null });
  }
  return { ok: true, dates, days: results.length, results, diagnostics };
}

// ---- Health Auto Export 兼容层 ----
// Health Auto Export 的 REST 自动化发送：
// {"data":{"metrics":[{"name":"heart_rate","units":"bpm","data":[{"date":"...","avg":72}]}],"workouts":[]}}
// 这里把常见指标名映射到 LifeOS 的日聚合字段；只取最新一天，避免多天混在一起。
const AUTO_EXPORT_ALIASES = {
  step_count: "steps", steps: "steps",
  walking_running_distance: "distance_km", distance: "distance_km",
  active_energy: "active_energy_kcal", active_energy_burned: "active_energy_kcal",
  apple_exercise_time: "exercise_minutes", exercise_time: "exercise_minutes",
  apple_stand_hour: "stand_hours", stand_hours: "stand_hours",
  sleep_analysis: "sleep_total_min", sleep: "sleep_total_min",
  resting_heart_rate: "resting_hr", resting_hr: "resting_hr",
  heart_rate_variability: "hrv_ms", hrv: "hrv_ms",
  respiratory_rate: "respiratory_rate",
  oxygen_saturation: "spo2", spo2: "spo2",
  weight_body_mass: "weight_kg", weight: "weight_kg"
};

function autoNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
function autoPointDate(p, fallback) {
  const s = String((p && (p.date || p.startDate || p.start)) || "");
  const m = s.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : fallback;
}
function autoPointValue(p) {
  if (!p || typeof p !== "object") return null;
  for (const k of ["qty", "sum", "avg", "value", "amount", "total"]) {
    const n = autoNum(p[k]);
    if (n !== null) return n;
  }
  return null;
}

export function mapAutoExportMetrics(input) {
  const data = (input && input.data) || input || {};
  const metrics = Array.isArray(data.metrics) ? data.metrics : [];
  const dates = [];
  for (const m of metrics) {
    const points = Array.isArray(m.data) ? m.data : [];
    for (const p of points) { const d = autoPointDate(p, null); if (d) dates.push(d); }
  }
  const date = String((data.date || input.date || "")).slice(0, 10) ||
    dates.sort().slice(-1)[0] || beijingDate(Date.now() - 86400000);
  const sums = {}, avgs = {}, counts = {};
  const addSum = (k, v) => { if (v !== null) sums[k] = (sums[k] || 0) + v; };
  const addAvg = (k, v) => { if (v !== null) { avgs[k] = (avgs[k] || 0) + v; counts[k] = (counts[k] || 0) + 1; } };

  for (const m of metrics) {
    const name = String(m.name || "").toLowerCase();
    const key = AUTO_EXPORT_ALIASES[name];
    if (!key) continue;
    const units = String(m.units || "").toLowerCase();
    const points = (Array.isArray(m.data) ? m.data : []).filter((p) => autoPointDate(p, date) === date);
    for (const p of points) {
      if (key === "sleep_total_min") {
        const factor = (units.indexOf("hour") >= 0 || units === "h") ? 60 : 1;
        const total = autoNum(p.asleep) ?? autoNum(p.totalSleep) ?? autoNum(p.qty) ?? autoNum(p.value);
        if (total !== null) addSum("sleep_total_min", total * factor);
        const deep = autoNum(p.deep) ?? autoNum(p.deepSleep);
        const rem = autoNum(p.rem) ?? autoNum(p.remSleep);
        const core = autoNum(p.core) ?? autoNum(p.coreSleep);
        if (deep !== null) addSum("sleep_deep_min", deep * factor);
        if (rem !== null) addSum("sleep_rem_min", rem * factor);
        if (core !== null) addSum("sleep_core_min", core * factor);
        continue;
      }
      const v = autoPointValue(p);
      if (v === null) continue;
      if (key === "steps" || key === "distance_km" || key === "active_energy_kcal" || key === "exercise_minutes" || key === "stand_hours") {
        addSum(key, v);
      } else {
        addAvg(key, v);
      }
    }
  }
  const out = {};
  for (const k of Object.keys(sums)) out[k] = Math.round(sums[k] * 100) / 100;
  for (const k of Object.keys(avgs)) out[k] = Math.round((avgs[k] / counts[k]) * 100) / 100;
  if (out.spo2 && out.spo2 <= 1) out.spo2 = Math.round(out.spo2 * 1000) / 10;
  return { date, metrics: out };
}

function mapAutoExportWorkouts(input) {
  const arr = Array.isArray(input) ? input : [];
  return arr.map((w) => {
    let duration = autoNum(w.duration) ?? autoNum(w.duration_min) ?? autoNum(w.elapsedTime);
    if (duration !== null && duration > 1440) duration = duration / 60; // 秒转分钟
    return {
      type: String(w.name || w.activityType || w.type || "workout").slice(0, 40),
      start_at: w.start || w.startDate || w.date || null,
      duration_min: duration === null ? null : Math.round(duration),
      avg_hr: autoNum(w.avgHeartRate) ?? autoNum(w.avg_hr) ?? autoNum(w.averageHeartRate),
      max_hr: autoNum(w.maxHeartRate) ?? autoNum(w.max_hr),
      energy_kcal: autoNum(w.energy) ?? autoNum(w.activeEnergy) ?? autoNum(w.totalEnergy)
    };
  }).filter((w) => w.type);
}

export async function healthIngestAutoExport(env, input) {
  const body = input && typeof input === "object" ? input : {};
  const data = body.data || body;
  const mapped = mapAutoExportMetrics(body);
  const workouts = mapAutoExportWorkouts(data.workouts || body.workouts);
  if (!Object.keys(mapped.metrics).length && !workouts.length) {
    const names = (Array.isArray(data.metrics) ? data.metrics : []).map((m) => m && m.name).filter(Boolean).slice(0, 30);
    return { ok: false, code: "unsupported_payload", metric_names: names, top_keys: Object.keys(data).slice(0, 20) };
  }
  const r = await healthIngest(env, {
    date: mapped.date,
    source: "health_auto_export",
    metrics: mapped.metrics,
    workouts,
    dry_run: body.dry_run === true
  });
  return Object.assign({ mapped_date: mapped.date, mapped_metrics: mapped.metrics }, r);
}

// “今天已经同步过”只认 07:00（北京）之后的写入。
// 凌晨打开微信先跑一次不应把当天标记掉，否则早上那次真正的睡眠补传会被守卫拦住。
export function syncedToday(updatedAt, nowMs) {
  const t = Date.parse(String(updatedAt || ""));
  if (!Number.isFinite(t)) return false;
  const today = beijingDate(nowMs);
  const guardStart = Date.parse(today + "T07:00:00+08:00");
  return Number.isFinite(guardStart) && t >= guardStart;
}

export async function healthStatus(env, url) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const target = (url && url.searchParams && url.searchParams.get("date")) || beijingDate(Date.now() - 86400000);
  if (!isDate(target)) return { ok: false, code: "invalid_date" };
  const nowMs = Date.now();
  const today = beijingDate(nowMs);
  const day = await env.DB.prepare("SELECT date, updated_at FROM health_daily WHERE date=?1").bind(target).first();
  const last = await env.DB.prepare("SELECT date, updated_at FROM health_daily ORDER BY date DESC LIMIT 1").first();
  const todayRow = await env.DB.prepare("SELECT updated_at FROM health_daily WHERE date=?1").bind(today).first();
  const ins = await env.DB.prepare(
    "SELECT id, date, summary, bullets_json, flag, model, provider, created_at FROM health_insights " +
    "WHERE date=?1 AND kind='daily' ORDER BY created_at DESC LIMIT 1"
  ).bind(target).first();
  const synced = syncedToday(todayRow && todayRow.updated_at, nowMs);
  return {
    ok: true,
    today,
    target_date: target,
    needs_upload: !day,
    analysis_pending: !!day && !ins,
    last_sync_date: last ? last.date : null,
    last_sync_at: last ? last.updated_at : null,
    // 快捷指令的每日守卫：true = 今天 07:00 后已经成功写过库，直接停止。
    today_synced: synced,
    today_synced_text: synced ? "yes" : "no",
    today_sync_at: todayRow ? todayRow.updated_at : null,
    insight: ins ? normalizeStoredInsight(ins) : null
  };
}

export async function healthLatest(env, url) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const target = (url && url.searchParams && url.searchParams.get("date")) || beijingDate(Date.now() - 86400000);
  if (!isDate(target)) return { ok: false, code: "invalid_date" };
  const day = await env.DB.prepare("SELECT * FROM health_daily WHERE date=?1").bind(target).first();
  const ins = await env.DB.prepare(
    "SELECT id, date, summary, bullets_json, flag, evidence_json, model, provider, created_at FROM health_insights " +
    "WHERE date=?1 AND kind='daily' ORDER BY created_at DESC LIMIT 1"
  ).bind(target).first();
  const week = await env.DB.prepare(
    "SELECT date, steps, sleep_total_min, resting_hr, hrv_ms, exercise_minutes, weight_kg FROM health_daily " +
    "WHERE date <= ?1 AND date >= date(?1, '-6 days') ORDER BY date"
  ).bind(target).all();
  const weather = await env.DB.prepare("SELECT * FROM weather_daily WHERE date=?1").bind(target).first();
  return {
    ok: true,
    date: target,
    day: day || null,
    insight: ins ? normalizeStoredInsight(ins) : null,
    week: (week && week.results) || [],
    weather: weather || null
  };
}

// 今天页用的健康摘要：只读、不调模型、不写库。
// 睡眠按入睡开始日入库（sleepNightDate）：昨晚的睡眠在「昨天」这行，不在今天。
// 今天这行可能只有午睡，绝不能当成昨晚睡眠。步数/静息心率同样看昨天整天的数据。
export async function healthTodaySummary(env, nowMs = Date.now()) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const today = beijingDate(nowMs);
  const yesterday = new Date(Date.parse(today + "T00:00:00Z") - 86400000).toISOString().slice(0, 10);
  let yRow = null, base = null;
  try {
    const [a, b] = await Promise.all([
      env.DB.prepare(
        "SELECT date, sleep_total_min, steps, resting_hr, hrv_ms, updated_at FROM health_daily WHERE date=?1"
      ).bind(yesterday).first(),
      env.DB.prepare(
        "SELECT COUNT(*) AS n, " +
        "SUM(CASE WHEN sleep_total_min IS NOT NULL THEN 1 ELSE 0 END) AS sleep_n, " +
        "SUM(CASE WHEN resting_hr IS NOT NULL THEN 1 ELSE 0 END) AS hr_n, " +
        "SUM(CASE WHEN hrv_ms IS NOT NULL THEN 1 ELSE 0 END) AS hrv_n, " +
        "AVG(sleep_total_min) AS sleep_avg, AVG(resting_hr) AS hr_avg, AVG(hrv_ms) AS hrv_avg " +
        "FROM health_daily WHERE date < ?1 AND date >= date(?1, '-28 days')"
      ).bind(today).first()
    ]);
    yRow = a; base = b;
  } catch (e) {
    return { ok: false, code: "read_failed", detail: String(e).slice(0, 160), date: today, yesterday };
  }

  const sleep = yRow && yRow.sleep_total_min != null ? Number(yRow.sleep_total_min) : null;
  const steps = yRow && yRow.steps != null ? Number(yRow.steps) : null;
  const rhr = yRow && yRow.resting_hr != null ? Number(yRow.resting_hr) : null;
  const hrv = yRow && yRow.hrv_ms != null ? Number(yRow.hrv_ms) : null;
  const sleepN = Number((base && base.sleep_n) || 0);
  const hrN = Number((base && base.hr_n) || 0);
  const hrvN = Number((base && base.hrv_n) || 0);
  const sleepAvg = base && base.sleep_avg != null ? Number(base.sleep_avg) : null;
  const hrAvg = base && base.hr_avg != null ? Number(base.hr_avg) : null;
  const hrvAvg = base && base.hrv_avg != null ? Number(base.hrv_avg) : null;

  let tier = "unknown", label = "数据不全", analysis = "";
  if (sleep == null) {
    analysis = "昨晚睡眠还没同步，先补上再判断。";
  } else if (sleepN < 7 && hrN < 7) {
    tier = "plain"; label = "基线不足";
    analysis = "数据还不够 7 天，今天只报数字，不判断就绪。";
  } else {
    let score = 0;
    if (sleep >= 420) score++;
    else if (sleep < 360) score--;
    if (hrN >= 7 && rhr != null && hrAvg != null) {
      if (rhr <= hrAvg - 1) score++;
      else if (rhr >= hrAvg + 4) score--;
    }
    if (hrvN >= 7 && hrv != null && hrvAvg != null) {
      if (hrv >= hrvAvg * 1.05) score++;
      else if (hrv <= hrvAvg * 0.9) score--;
    }
    if (score >= 2) {
      tier = "good"; label = "恢复不错";
      analysis = "睡眠够、静息心率低于基线，今天适合安排一件需要专注的事。";
    } else if (score <= -1) {
      tier = "low"; label = "偏低";
      analysis = "睡眠偏少或静息心率偏高，今天先做轻量的，别硬撑。";
    } else {
      tier = "mid"; label = "一般";
      analysis = "睡眠和心率都在常规范围，今天按自己的节奏来。";
    }
  }

  return {
    ok: true,
    date: today,
    yesterday,
    sleep_min: sleep,
    steps,
    resting_hr: rhr,
    hrv_ms: hrv,
    sleep_missing: sleep == null,
    sleep_date: yesterday,
    steps_missing: steps == null,
    hr_missing: rhr == null,
    tier, label, analysis,
    as_of: "睡眠/步数/心率 " + yesterday.slice(5),
    baseline_days: { sleep: sleepN, hr: hrN, hrv: hrvN }
  };
}

function normalizeStoredInsight(row) {
  let bullets = [];
  try { bullets = JSON.parse(row.bullets_json || "[]"); } catch { bullets = []; }
  let evidence = [];
  try { evidence = JSON.parse(row.evidence_json || "[]"); } catch { evidence = []; }
  return {
    id: row.id, date: row.date, summary: row.summary || "", bullets: Array.isArray(bullets) ? bullets : [],
    flag: row.flag || "", evidence: Array.isArray(evidence) ? evidence : [],
    model: row.model || null, provider: row.provider || null, created_at: row.created_at || null
  };
}

function isPartialDay(day, date, nowMs = Date.now()) {
  // 只有「第二天早上之后再写回」的这一行才算完整。当天 17:41 那种半天上传，
  // updated 的北京日期等于当天，说明全天数字还没同步，不能拿去下「活动量偏低」的结论。
  if (!day || !day.updated_at) return true;
  if (date >= beijingDate(nowMs)) return true;
  const updDay = beijingDate(Date.parse(String(day.updated_at)));
  return updDay <= date;
}

export async function healthAnalyze(env, input) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const body = input && typeof input === "object" ? input : {};
  const date = String(body.date || beijingDate(Date.now() - 86400000));
  if (!isDate(date)) return { ok: false, code: "invalid_date" };
  const day = await env.DB.prepare("SELECT * FROM health_daily WHERE date=?1").bind(date).first();
  if (!day) return { ok: false, code: "no_data", date };
  const partial = isPartialDay(day, date);

  // 基线按指标分别计有效天数：只有睡眠的日期不能证明步数基线，43 步的半同步日也不能进均值。
  const baseline = await env.DB.prepare(
    "SELECT COUNT(*) AS n, " +
    "SUM(CASE WHEN steps >= 1000 THEN 1 ELSE 0 END) AS steps_n, " +
    "SUM(CASE WHEN sleep_total_min IS NOT NULL THEN 1 ELSE 0 END) AS sleep_n, " +
    "SUM(CASE WHEN resting_hr IS NOT NULL THEN 1 ELSE 0 END) AS hr_n, " +
    "AVG(CASE WHEN steps >= 1000 THEN steps END) AS steps, " +
    "AVG(sleep_total_min) AS sleep_total_min, AVG(resting_hr) AS resting_hr, " +
    "AVG(hrv_ms) AS hrv_ms, AVG(exercise_minutes) AS exercise_minutes, AVG(weight_kg) AS weight_kg " +
    "FROM health_daily WHERE date < ?1 AND date >= date(?1, '-28 days')"
  ).bind(date).first();
  const week = await env.DB.prepare(
    "SELECT date, steps, sleep_total_min, resting_hr, hrv_ms, exercise_minutes FROM health_daily " +
    "WHERE date <= ?1 AND date >= date(?1, '-6 days') ORDER BY date"
  ).bind(date).all();
  const weather = await ensureWeather(env, date);

  const prompt = buildAnalysisPrompt(day, baseline || {}, (week && week.results) || [], weather, partial);
  const r = await callModel(env, {
    messages: [
      { role: "system", content: "你是 LifeOS 的个人健康数据分析助手。只做趋势、相关性和提醒，不做诊断。" },
      { role: "user", content: prompt }
    ],
    maxTokens: 700,
    temperature: 0.2,
    timeoutMs: 30000,
    prefer: "modelscope-free"
  });

  let parsed = r.ok ? parseJson(r.text) : null;
  let degraded = !parsed;
  if (!parsed) parsed = fallbackInsight(day, baseline || {}, weather);

  const insight = normalizeInsight(parsed, day, baseline || {}, weather);
  // 一天一条：同一 (date, kind) 只保留最新一份，重跑不新增行。
  const id = "HI-" + date + "-daily";
  await env.DB.prepare(
    "INSERT INTO health_insights (id, date, kind, summary, bullets_json, flag, evidence_json, model, provider, created_at) " +
    "VALUES (?1,?2,'daily',?3,?4,?5,?6,?7,?8,?9) " +
    "ON CONFLICT(date, kind) DO UPDATE SET id=excluded.id, summary=excluded.summary, " +
    "bullets_json=excluded.bullets_json, flag=excluded.flag, evidence_json=excluded.evidence_json, " +
    "model=excluded.model, provider=excluded.provider, created_at=excluded.created_at"
  ).bind(
    id, date, insight.summary, JSON.stringify(insight.bullets), insight.flag,
    JSON.stringify(insight.evidence), r.ok ? (r.model || null) : null, r.ok ? (r.provider || null) : null,
    new Date().toISOString()
  ).run();

  return { ok: true, date, insight: Object.assign({ id, date }, insight), model: r.ok ? r.model : null, provider: r.ok ? r.provider : null, degraded };
}

function buildAnalysisPrompt(day, baseline, week, weather, partial) {
  const pick = (o, keys) => keys.reduce((a, k) => { if (o && o[k] !== null && o[k] !== undefined) a[k] = o[k]; return a; }, {});
  const MIN_DAYS = 7;
  const hasBaseline = Number(baseline.n) >= MIN_DAYS;
  // 每个指标单独看有效天数：只有睡眠的日期不能当步数基线，半同步日（<1000 步）直接不进均值。
  const base = {};
  if (Number(baseline.steps_n) >= MIN_DAYS) base.steps = baseline.steps;
  if (Number(baseline.sleep_n) >= MIN_DAYS) base.sleep_total_min = baseline.sleep_total_min;
  if (Number(baseline.hr_n) >= MIN_DAYS) base.resting_hr = baseline.resting_hr;
  const usable = Object.keys(base).length > 0;
  const payload = {
    date: day.date,
    metrics: pick(day, ["steps", "distance_km", "active_energy_kcal", "exercise_minutes", "stand_hours", "sleep_total_min",
      "sleep_deep_min", "sleep_rem_min", "sleep_core_min", "resting_hr", "hrv_ms", "respiratory_rate", "spo2", "weight_kg"]),
    baseline_28d: usable ? base : {},
    baseline_note: usable
      ? "baseline_28d 只包含有效天数≥7 的指标；没出现的指标就是历史基线不足，不要写它的平均值/均值/28 天对比"
      : "历史基线不足（各指标有效天数少于 7 天）：不要写平均值、均值、达标、目标、近 7 天平均",
    data_quality: "steps 小于 1000 的日期视为同步不完整，不要解释为活动量下降；某字段缺失就是没有数据，不要推断。" +
      (partial ? " 特别注意：这一天的数据是在当天结束前写入的，很可能只统计到白天，步数/活动偏低是同步时点造成的，不是真的活动量下降——只报已确认的数字，不要下「活动量偏低」的结论。" : ""),
    weather: weather ? pick(weather, ["temp_max_c", "temp_min_c", "precipitation_mm", "humidity_avg", "pm25", "pollen"]) : null,
    personal_baseline_6y: HEALTH_BASELINE_6Y
  };
  if (hasBaseline) {
    payload.last_7_days = (week || []).map((d) => {
      const r = Object.assign({}, d);
      if (r.steps !== null && r.steps !== undefined && Number(r.steps) < 1000) r.steps = null;
      return r;
    });
  }
  return [
    "下面是个人健康日聚合数据（不含姓名、电话、身份证）。",
    JSON.stringify(payload),
    "",
    "请输出严格 JSON，不要代码围栏：",
    '{"summary":"一句话结论","bullets":["3条，每条不超过40字，必须带数字"],"flag":"需要关注的提醒；没有就空字符串","evidence":[{"metric":"sleep_total_min","value":372,"baseline":420}]}',
    "规则：",
    "1. 只做趋势、相关性和提醒，不做诊断；不说‘你有某病’。",
    "2. 异常只建议休息、调整作息或就医评估；不要给药物建议。",
    "3. 缺失数据不要编；可以说‘这项没有数据’。",
    "4. 天气只写相关，不写因果。",
    "5. 不要编造目标值、步数目标、热量目标或医学建议；只引用输入里出现的数字和基线。",
    "6. 如果 baseline_28d.n 小于 7，不要写‘比 28 天均值/超均值’；只说‘历史基线不足’。",
    "7. 不要用‘达标/超标/目标’这类词，除非输入里明确给出了目标值。",
    "8. payload.personal_baseline_6y 是本人 2020-2026 六年纵向基线（median/p05/p95），优先级高于 baseline_28d：某指标当前值越过 p95 或 p05 时可以对照说明；连续 2 天越过才算偏离，在 flag 里提醒并引用该指标的 p95/p05 数值。呼吸频率(respiratory_rate)与夜间最低心率(可用 resting_hr 近似)是本人最灵敏的生病前哨。"
  ].join("\n");
}

function parseJson(text) {
  const raw = String(text || "").trim();
  try { return JSON.parse(raw); } catch { /* 继续 */ }
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1].trim()); } catch { /* 继续 */ } }
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(raw.slice(a, b + 1)); } catch { /* 放弃 */ } }
  return null;
}

function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function fmt(n, unit) {
  const v = num(n);
  if (v === null) return null;
  return (Math.round(v * 10) / 10) + (unit || "");
}

export function fallbackInsight(day, baseline, weather) {
  const bullets = [];
  const evidence = [];
  // 老调用方只传 n 没传分指标天数时，按 n 处理；新查询一律按指标自己的有效天数。
  const baseDays = (key) => {
    const v = baseline && baseline[key + "_n"];
    return v === null || v === undefined ? Number(baseline && baseline.n) || 0 : Number(v) || 0;
  };
  const hasSleepBase = baseDays("sleep") >= 7;
  const hasHrBase = baseDays("hr") >= 7;
  const hasStepsBase = baseDays("steps") >= 7;
  const sleep = num(day.sleep_total_min), bSleep = num(baseline.sleep_total_min);
  if (sleep !== null) {
    if (hasSleepBase && bSleep) {
      const diff = Math.round(sleep - bSleep);
      bullets.push("睡眠 " + fmt(sleep / 60, "h") + "，比 28 日均值" + (diff >= 0 ? "多 " : "少 ") + Math.abs(diff) + " 分钟。");
      evidence.push({ metric: "sleep_total_min", value: sleep, baseline: Math.round(bSleep) });
    } else {
      bullets.push("睡眠 " + fmt(sleep / 60, "h") + "；历史基线不足。");
    }
  }
  const hr = num(day.resting_hr), bHr = num(baseline.resting_hr);
  if (hr !== null) {
    if (hasHrBase && bHr) {
      const diff = Math.round((hr - bHr) * 10) / 10;
      bullets.push("静息心率 " + fmt(hr) + "，比基线" + (diff >= 0 ? "高 " : "低 ") + Math.abs(diff) + "。");
      evidence.push({ metric: "resting_hr", value: hr, baseline: Math.round(bHr * 10) / 10 });
    } else {
      bullets.push("静息心率 " + fmt(hr) + "；历史基线不足。");
    }
  }
  const steps = num(day.steps), bSteps = num(baseline.steps);
  if (steps !== null) {
    if (hasStepsBase && bSteps) {
      const pct = Math.round((steps / bSteps - 1) * 100);
      bullets.push("步数 " + Math.round(steps) + "，比 28 日均值" + (pct >= 0 ? "高 " : "低 ") + Math.abs(pct) + "%。");
      evidence.push({ metric: "steps", value: steps, baseline: Math.round(bSteps) });
    } else {
      bullets.push("步数 " + Math.round(steps) + "；历史基线不足。");
    }
  }
  const energy = num(day.active_energy_kcal);
  if (energy !== null) bullets.push("活动热量 " + fmt(energy) + " 千卡。");
  if (weather && weather.precipitation_mm !== null && weather.precipitation_mm !== undefined) {
    bullets.push("天气：降水 " + fmt(weather.precipitation_mm, "mm") + "，只作相关性参考。");
  }
  const flags = [];
  if (hasSleepBase && sleep !== null && sleep < 360) flags.push("睡眠不足 6 小时");
  if (hasHrBase && hr !== null && bHr && hr - bHr >= 10) flags.push("静息心率比基线高 10 以上");
  if (hasStepsBase && steps !== null && bSteps && steps < bSteps * 0.6) flags.push("步数明显低于基线");
  return {
    summary: "这是按规则生成的健康日报；模型不可用时仍保留关键数字。",
    bullets: bullets.slice(0, 3),
    flag: flags.length ? flags.join("；") + "。如果持续不适，建议就医评估。" : "",
    evidence
  };
}

function normalizeInsight(parsed, day, baseline, weather) {
  const p = parsed && typeof parsed === "object" ? parsed : {};
  const fallback = fallbackInsight(day, baseline || {}, weather);
  const hasBaseline = Number(baseline && baseline.n) >= 7;
  // 基线不足时，弱模型很容易编“达标/目标/平均/近 7 天/基线”；这些句子直接丢弃。
  const banned = hasBaseline
    ? /(达标|超标|目标)/
    : /(达标|超标|目标|平均|均值|28\s*天|近\s*7\s*天|基线)/;
  // 某个指标有效天数不足 7 天，就不许把它和“平均/均值/28 天/基线”放同一句。
  const days = (key) => {
    const v = baseline && baseline[key + "_n"];
    return v === null || v === undefined ? Number(baseline && baseline.n) || 0 : Number(v) || 0;
  };
  const noBase = [];
  if (days("steps") < 7) noBase.push(/步/);
  if (days("sleep") < 7) noBase.push(/睡眠/);
  if (days("hr") < 7) noBase.push(/心率/);
  const avgClaim = (s) => /(平均|均值|28\s*天|基线)/.test(s) && noBase.some((re) => re.test(s));
  const missing = [];
  if (day.sleep_total_min === null || day.sleep_total_min === undefined) missing.push(/睡眠/);
  // 静息心率与 HRV 分开判：只有心率有数时不能因此放行 HRV，也不能因为心率缺失误删有效 HRV。
  if (day.resting_hr === null || day.resting_hr === undefined) missing.push(/静息心率|心率(?!变异)/);
  if (day.hrv_ms === null || day.hrv_ms === undefined) missing.push(/HRV|心率变异/i);
  if (day.weight_kg === null || day.weight_kg === undefined) missing.push(/体重/);
  // 睡眠分期也按“缺了就别说”处理，避免模型拿 0 当没有 REM。
  if (day.sleep_deep_min === null || day.sleep_deep_min === undefined) missing.push(/深睡|深度睡眠/);
  // 手表实际写的是「快速动眼睡眠」（动眼），不是「快速眼动」（眼动），两种字序都要拦。
  if (day.sleep_rem_min === null || day.sleep_rem_min === undefined) missing.push(/快速眼动|快速动眼|\bREM\b/i);
  if (day.sleep_core_min === null || day.sleep_core_min === undefined) missing.push(/核心睡眠/);
  const mentionsMissing = (s) => missing.some((re) => re.test(s));
  const rawBullets = Array.isArray(p.bullets)
    ? p.bullets.filter((x) => typeof x === "string" && x.trim()).slice(0, 3)
    : [];
  const clean = rawBullets.filter((x) => !banned.test(x) && !mentionsMissing(x) && !avgClaim(x));
  const hadBanned = clean.length !== rawBullets.length;
  let bullets = hadBanned ? fallback.bullets.concat(clean) : clean;
  bullets = Array.from(new Set(bullets)).slice(0, 3);
  if (!bullets.length) bullets = fallback.bullets;
  let summary = String(p.summary || "").trim();
  if (!summary || banned.test(summary) || mentionsMissing(summary) || avgClaim(summary)) summary = bullets[0] || fallback.summary;
  let flag = String(p.flag || "").trim();
  if (banned.test(flag) || mentionsMissing(flag) || avgClaim(flag)) flag = fallback.flag;
  const evidence = Array.isArray(p.evidence) ? p.evidence.slice(0, 6) : fallback.evidence;
  return {
    summary: summary.slice(0, 160),
    bullets: bullets.slice(0, 3),
    flag: flag.slice(0, 240),
    evidence
  };
}

export async function ensureWeather(env, date) {
  if (!env || !env.DB) return null;
  const existing = await env.DB.prepare("SELECT * FROM weather_daily WHERE date=?1").bind(date).first();
  if (existing) return existing;
  const w = await fetchWeather(date);
  if (!w) return null;
  await env.DB.prepare(
    "INSERT OR REPLACE INTO weather_daily (date, temp_max_c, temp_min_c, precipitation_mm, humidity_avg, pm25, pollen, raw_json, fetched_at) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)"
  ).bind(w.date, w.temp_max_c, w.temp_min_c, w.precipitation_mm, w.humidity_avg, w.pm25, w.pollen,
    JSON.stringify(w.raw || {}).slice(0, 12000), new Date().toISOString()).run();
  return w;
}

export async function fetchWeather(date) {
  try {
    const base = "latitude=" + QINGDAO.lat + "&longitude=" + QINGDAO.lon + "&timezone=Asia%2FShanghai&past_days=2&forecast_days=1";
    const [wr, ar] = await Promise.all([
      fetch("https://api.open-meteo.com/v1/forecast?" + base + "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&hourly=relative_humidity_2m"),
      fetch("https://air-quality-api.open-meteo.com/v1/air-quality?" + base + "&hourly=pm2_5,birch_pollen,grass_pollen")
    ]);
    const w = wr.ok ? await wr.json() : null;
    const a = ar.ok ? await ar.json() : null;
    const daily = (w && w.daily) || {};
    const times = daily.time || [];
    const i = times.indexOf(date);
    if (i < 0) return null;
    let humidity = null, pm25 = null, pollen = null;
    const wh = (w && w.hourly) || {};
    const wht = wh.time || [];
    const whv = wh.relative_humidity_2m || [];
    const humVals = [];
    for (let k = 0; k < wht.length; k++) {
      if (String(wht[k]).slice(0, 10) !== date) continue;
      if (Number.isFinite(Number(whv[k]))) humVals.push(Number(whv[k]));
    }
    if (humVals.length) humidity = Math.round((humVals.reduce((x, y) => x + y, 0) / humVals.length) * 10) / 10;
    const h = (a && a.hourly) || {};
    const ht = h.time || [];
    const pm = h.pm2_5 || [];
    const bp = h.birch_pollen || [];
    const gp = h.grass_pollen || [];
    const pmVals = [], pollenVals = [];
    for (let k = 0; k < ht.length; k++) {
      if (String(ht[k]).slice(0, 10) !== date) continue;
      if (pm[k] !== null && pm[k] !== undefined && Number.isFinite(Number(pm[k]))) pmVals.push(Number(pm[k]));
      if (bp[k] !== null || gp[k] !== null) {
        const pv = (Number(bp[k]) || 0) + (Number(gp[k]) || 0);
        if (Number.isFinite(pv)) pollenVals.push(pv);
      }
    }
    if (pmVals.length) pm25 = Math.round((pmVals.reduce((x, y) => x + y, 0) / pmVals.length) * 10) / 10;
    if (pollenVals.length) pollen = Math.round((pollenVals.reduce((x, y) => x + y, 0) / pollenVals.length) * 10) / 10;
    return {
      date,
      temp_max_c: num(daily.temperature_2m_max && daily.temperature_2m_max[i]),
      temp_min_c: num(daily.temperature_2m_min && daily.temperature_2m_min[i]),
      precipitation_mm: num(daily.precipitation_sum && daily.precipitation_sum[i]),
      humidity_avg: humidity,
      pm25,
      pollen,
      raw: { daily: { time: [date], temperature_2m_max: daily.temperature_2m_max && [daily.temperature_2m_max[i]], temperature_2m_min: daily.temperature_2m_min && [daily.temperature_2m_min[i]], precipitation_sum: daily.precipitation_sum && [daily.precipitation_sum[i]] } }
    };
  } catch {
    return null;
  }
}
