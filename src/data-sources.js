// P3-B 数据源统一管理 + 日历只读导入 + 健康完整性提示。
//
// 方案口径（Owner 五阶段 P3，逐条对应）：
// ·「新增 data_sources 统一管理与首页展示同步状态」→ 本模块 + lifeos_data_source 表（0046）。
// ·「健康数据不重做摄入：补运行状态/失败日志/完整性/更新时间/缺失日期提示」
//   → healthIngest 链路一字不动，这里只在同步收尾打点 + 完整性检查 SQL。
// ·「缺失必须是 NULL 不能当 0」→ 完整性检查把"0 值天数"与"NULL 缺测天数"分开算，
//   生产实况（2026-11-23 查库）：steps_null=1/sleep_null=2/zero=0，口径本来就对，
//   本模块把它变成用户看得见的提示；若哪天出现 0 污染也能立刻暴露。
// ·「日历先只读导入 ICS；情境数据不当事实」→ 事件只进 lifeos_calendar_event，
//   绝不写 documents/lifeos_event，绝不进叙事抽取（那张表没有任何管线在读）。
// ·「邮件暂不做复杂 Agent」→ 只做来源注册，不写抓取逻辑（攒着等用户授权范围）。

const DAY_MS = 86400000;

// ---------------------------------------------------------------- 同步状态打点
// 各摄入端点在入口调 begin、在出口调 done；失败也要调 done(false)。
// 连续失败计数在 done 里维护（≥3 次进异常阈值，由 system-health 汇总展示）。

export async function sourceBegin(env, key) {
  if (!env || !env.DB) return;
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO lifeos_data_source (key, name, kind, last_attempt_at, created_at) VALUES (?1,?1,'sync',?2,?2) " +
      "ON CONFLICT(key) DO UPDATE SET last_attempt_at=excluded.last_attempt_at"
    ).bind(key, now).run().catch(() => {});
  } catch { /* 表不存在（迁移未跑）等场景：静默，打点绝不能影响业务 */ }
}

export async function sourceDone(env, key, ok, errMsg) {
  if (!env || !env.DB) return;
  const now = new Date().toISOString();
  try {
    if (ok) {
      await env.DB.prepare(
        "UPDATE lifeos_data_source SET last_sync_at=?1, last_status='ok', last_error=NULL, " +
        "fail_streak=0, sync_count=sync_count+1 WHERE key=?2"
      ).bind(now, key).run().catch(() => {});
    } else {
      await env.DB.prepare(
        "UPDATE lifeos_data_source SET last_status='fail', last_error=?1, fail_streak=fail_streak+1 WHERE key=?2"
      ).bind(String(errMsg || "unknown").slice(0, 300), key).run().catch(() => {});
    }
  } catch { /* 同上 */ }
}

// 内置来源注册表：overview 时与表内行合并（没同步过也展示"从未同步"）。
export const BUILTIN_SOURCES = [
  { key: "health_shortcuts", name: "手表健康（快捷指令）", kind: "sync", expected_days: 2 },
  { key: "calendar_ics", name: "日历（ICS 只读导入）", kind: "manual", expected_days: null },
  { key: "manual_chat", name: "口述与随手记", kind: "manual", expected_days: null },
  { key: "email", name: "邮件（暂未接入）", kind: "manual", expected_days: null, disabled: true }
];

// 首页/管理端一览：每个来源的状态 + 数据完整性提示。
export async function sourcesOverview(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const nowMs = Number(opts.now) || Date.now();
  let rows = [];
  try {
    rows = (await env.DB.prepare(
      "SELECT key,name,kind,enabled,expected_days,last_sync_at,last_status,last_error,fail_streak,sync_count FROM lifeos_data_source"
    ).all()).results || [];
  } catch { rows = []; } // 迁移未跑：只剩内置注册表
  const byKey = {};
  for (const r of rows) byKey[r.key] = r;
  const out = [];
  for (const b of BUILTIN_SOURCES) {
    const r = byKey[b.key] || {};
    const last = r.last_sync_at || null;
    const ageDays = last ? (nowMs - Date.parse(last)) / DAY_MS : null;
    const stale = ageDays != null && b.expected_days != null && ageDays > b.expected_days;
    const never = !last;
    out.push({
      key: b.key, name: r.name || b.name, kind: b.kind,
      enabled: b.disabled ? 0 : (r.enabled == null ? 1 : r.enabled),
      last_sync_at: last, last_status: r.last_status || null, last_error: r.last_error || null,
      fail_streak: Number(r.fail_streak || 0), sync_count: Number(r.sync_count || 0),
      expected_days: b.expected_days,
      state: b.disabled ? "disabled" : never ? "never" : (Number(r.fail_streak || 0) >= 3 ? "failing" : stale ? "stale" : (r.last_status === "fail" ? "last_failed" : "fresh"))
    });
  }
  // 健康完整性：近 14 天缺测（NULL）天数与 0 污染天数分开报。
  let integrity = null;
  try {
    const h = await env.DB.prepare(
      "SELECT COUNT(*) AS days," +
      " SUM(CASE WHEN steps IS NULL THEN 1 ELSE 0 END) AS steps_missing," +
      " SUM(CASE WHEN steps = 0 THEN 1 ELSE 0 END) AS steps_zero," +
      " SUM(CASE WHEN sleep_total_min IS NULL THEN 1 ELSE 0 END) AS sleep_missing," +
      " MAX(date) AS newest FROM health_daily WHERE date >= date('now','-14 day')"
    ).first();
    integrity = {
      recent_days: Number((h && h.days) || 0),
      steps_missing: Number((h && h.steps_missing) || 0),
      steps_zero_pollution: Number((h && h.steps_zero) || 0), // >0 即红线破坏，要查摄入端
      sleep_missing: Number((h && h.sleep_missing) || 0),
      newest_date: (h && h.newest) || null
    };
  } catch { /* 没有健康表就算了 */ }
  // 日历规模提示（情境层，不当事实）。
  let calendar = null;
  try {
    const c = await env.DB.prepare(
      "SELECT COUNT(*) AS n, MAX(start_at) AS newest FROM lifeos_calendar_event"
    ).first();
    calendar = { events: Number((c && c.n) || 0), newest_start: (c && c.newest) || null };
  } catch { /* 迁移未跑 */ }
  return { ok: true, sources: out, health_integrity: integrity, calendar };
}

// ---------------------------------------------------------------- 日历 ICS 只读导入
// 解析：只认 VEVENT 的 UID / SUMMARY / DTSTART / DTEND / LOCATION / DESCRIPTION，
// 支持 DATE 与 DATE-TIME（含 Z/±hhmm 偏移），RRULE 不展开（只读导入、情境数据，
// 展开重复事件属过度工程——Owner 方案「先只读导入」）。
// 安全：单文件封顶 2MB、事件封顶 2000 条、字段截断；不联网、不执行任何嵌入内容。

const ICS_UNESCAPE = (s) => String(s || "")
  .replace(/\\\\n/gi, "\n").replace(/\\,/g, ",").replace(/\\;/g, ";").replace(/\\\\/g, "\\");

export function parseIcs(text, opts = {}) {
  const raw = String(text || "");
  if (raw.length > 2 * 1024 * 1024) return { ok: false, code: "too_large", events: [] };
  const lines = raw.replace(/\r\n[ \t]/g, "").split(/\r?\n/); // 折叠行还原
  const events = [];
  let cur = null;
  let count = 0;
  const CAP = Number(opts.cap) || 2000;
  for (const line of lines) {
    const L = line.trim();
    if (L === "BEGIN:VEVENT") { cur = {}; continue; }
    if (L === "END:VEVENT") {
      if (cur && (cur.title || cur.start_at)) { events.push(cur); count++; }
      cur = null;
      if (count >= CAP) break;
      continue;
    }
    if (!cur) continue;
    const ci = L.indexOf(":");
    if (ci <= 0) continue;
    const kParts = L.slice(0, ci).split(";");
    const k = kParts[0].toUpperCase();
    const val = L.slice(ci + 1);
    const params = {};
    for (const p of kParts.slice(1)) {
      const pi = p.indexOf("=");
      if (pi > 0) params[p.slice(0, pi).toUpperCase()] = p.slice(pi + 1);
    }
    if (k === "UID") cur.uid = val.slice(0, 200);
    else if (k === "SUMMARY") cur.title = ICS_UNESCAPE(val).slice(0, 300);
    else if (k === "DTSTART") { cur.start_at = icsToIso(val, params); if (!/T/.test(String(val))) cur.all_day = 1; }
    else if (k === "DTEND") cur.end_at = icsToIso(val, params);
    else if (k === "LOCATION") cur.location = ICS_UNESCAPE(val).slice(0, 200);
    else if (k === "DESCRIPTION") cur.note = ICS_UNESCAPE(val).slice(0, 800);
  }
  const bad = events.filter((e) => !e.uid).map((e) => { e.uid = "gen-" + (e.start_at || "") + "-" + (e.title || "").slice(0, 40); return e; });
  return { ok: true, events, dropped: Math.max(0, count - events.length) };
}

// DTSTART:20260101 / 20260101T090000 / 20260101T090000Z / 带 TZID（偏移未知时按本地挂 0 点）
function icsToIso(val, params) {
  const v = String(val || "").trim();
  const d = v.slice(0, 8);
  if (!/^\d{8}$/.test(d)) return null;
  const y = d.slice(0, 4), mo = d.slice(4, 6), da = d.slice(6, 8);
  if (v.length <= 8) return y + "-" + mo + "-" + da + "T00:00:00";
  const t = v.slice(9, 15);
  if (!/^\d{6}$/.test(t)) return y + "-" + mo + "-" + da + "T00:00:00";
  const hh = t.slice(0, 2), mi = t.slice(2, 4), ss = t.slice(4, 6);
  const base = y + "-" + mo + "-" + da + "T" + hh + ":" + mi + ":" + ss;
  if (v.endsWith("Z")) return base + "Z";
  if (params && params.TZID) return base; // 有 TZID 无偏移：存本地挂钟时间，展示端只读不换算
  return base;
}

// 导入执行：解析 → 逐条 UPSERT（按 UID 去重，重复导入覆盖不翻倍）→ 打点。
// source_key 固定 calendar_ics；导入是覆盖式的（同一 ICS 反复导不会越导越多）。
export async function importCalendarIcs(env, body = {}, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  await sourceBegin(env, "calendar_ics");
  const text = String(body.ics_text || body.text || "");
  const parsed = opts.parsed || parseIcs(text);
  if (!parsed.ok) {
    await sourceDone(env, "calendar_ics", false, parsed.code);
    return { ok: false, code: parsed.code };
  }
  if (!parsed.events.length) {
    await sourceDone(env, "calendar_ics", false, "empty_ics");
    return { ok: false, code: "empty_ics", message: "这份 ICS 里没解析到任何事件（确认导出时选了『事件』且含 SUMMARY）。" };
  }
  const now = new Date().toISOString();
  let upserted = 0, failed = 0;
  for (const e of parsed.events) {
    try {
      await env.DB.prepare(
        "INSERT INTO lifeos_calendar_event (event_uid,source_key,title,start_at,end_at,all_day,location,note,imported_at) " +
        "VALUES (?1,'calendar_ics',?2,?3,?4,?5,?6,?7,?8) " +
        "ON CONFLICT(event_uid) DO UPDATE SET title=excluded.title, start_at=excluded.start_at, end_at=excluded.end_at, " +
        "all_day=excluded.all_day, location=excluded.location, note=excluded.note, imported_at=excluded.imported_at"
      ).bind(e.uid, String(e.title || "（无标题）").slice(0, 300), e.start_at || null, e.end_at || null,
             e.all_day ? 1 : 0, e.location || null, e.note || null, now).run();
      upserted++;
    } catch { failed++; }
    if (upserted + failed >= 2000) break; // 与解析封顶一致，防子请求预算
  }
  await sourceDone(env, "calendar_ics", upserted > 0, failed ? ("部分失败 " + failed) : null);
  return { ok: upserted > 0, imported: upserted, failed, parsed: parsed.events.length };
}

// 日历事件查询（只读展示；绝不参与叙事/抽取管线）。
export async function calendarList(env, days = 7) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const n = Math.max(1, Math.min(90, Number(days) || 7));
  const rows = await env.DB.prepare(
    "SELECT event_uid,title,start_at,end_at,all_day,location FROM lifeos_calendar_event " +
    "WHERE start_at IS NOT NULL AND date(substr(start_at,1,10)) >= date('now','-' || ?1 || ' day') " +
    "ORDER BY start_at ASC LIMIT 200"
  ).bind(String(n)).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, days: n, events: rows };
}
