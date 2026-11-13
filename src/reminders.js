// LifeOS · 今日待办（2026-11-13）
// 只做“今天到期、打勾完成”的一次性待办；不做通知、不做重复、不显示逾期。
// 原话仍由 lifeos_inbox / chat_logs 保存，这里只存解析后的结构化字段。

import { beijingDate } from "./health.js";

const WEEK = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
const WEEK_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const REMIND_MARKER = /(提醒我|提醒一下|提醒下|别忘了|记得要|记得提醒|到点提醒|叫我)/;

function pad(n) { return (n < 10 ? "0" : "") + n; }

export function addDays(dateStr, n) {
  const ms = Date.parse(dateStr + "T00:00:00Z") + n * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function weekday(dateStr) {
  return new Date(dateStr + "T00:00:00Z").getUTCDay(); // 0=周日
}

function cnNum(s) {
  const d = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const t = String(s || "").trim();
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  if (t === "十") return 10;
  if (t.indexOf("十") >= 0) {
    const p = t.split("十");
    return (p[0] ? (d[p[0]] || 0) : 1) * 10 + (p[1] ? (d[p[1]] || 0) : 0);
  }
  return d[t] || 0;
}

export function formatReminderWhen(dueDate, dueTime, today) {
  const base = today || beijingDate(Date.now());
  if (!dueDate) return "";
  let label;
  if (dueDate === base) label = "今天";
  else if (dueDate === addDays(base, 1)) label = "明天 " + dueDate.slice(5).replace("-", "-");
  else {
    const d = new Date(dueDate + "T00:00:00Z");
    label = dueDate.slice(5).replace("-", "-") + " " + WEEK_NAMES[d.getUTCDay()];
  }
  return dueTime ? label + " " + dueTime : label;
}

// 只认明确说法，避免把“明天要下雨”当成待办。
export function parseReminder(text, nowMs = Date.now()) {
  const raw = String(text || "").trim();
  if (!raw || !REMIND_MARKER.test(raw)) return { matched: false };
  const today = beijingDate(nowMs);
  let s = " " + raw + " ";
  let dueDate = null, ambiguous = false, ask = null, past = false;

  // 相对日期：先大后天，再后天/明天/今天
  const rel = [
    { re: /大后天/, n: 3 },
    { re: /后天/, n: 2 },
    { re: /明天/, n: 1 },
    { re: /今天/, n: 0 }
  ];
  for (const x of rel) {
    if (x.re.test(s)) { dueDate = addDays(today, x.n); s = s.replace(x.re, " "); break; }
  }

  // 下周X / 周X
  if (!dueDate && !ambiguous) {
    let m = s.match(/下周([一二三四五六日天])/);
    if (m) {
      const target = WEEK[m[1]];
      const dow = weekday(today); // 0=周日
      const toMonday = ((1 - dow) + 7) % 7 || 7; // 今天周一 -> 下周一
      dueDate = addDays(today, toMonday + ((target - 1 + 7) % 7));
      s = s.replace(m[0], " ");
    } else {
      m = s.match(/(?:周|星期|礼拜)([一二三四五六日天])/);
      if (m) {
        const target = WEEK[m[1]];
        const dow = weekday(today);
        const delta = (target - dow + 7) % 7;
        if (delta === 0) {
          ambiguous = true;
          ask = "今天就是" + m[0] + "，你是说今天还是下周" + m[1] + "？";
        } else {
          dueDate = addDays(today, delta);
        }
        s = s.replace(m[0], " ");
      }
    }
  }

  // 绝对日期：2026-11-20 / 11月20日
  if (!dueDate && !ambiguous) {
    let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) {
      dueDate = m[1] + "-" + pad(m[2]) + "-" + pad(m[3]);
      s = s.replace(m[0], " ");
    } else {
      m = s.match(/(\d{1,2})月(\d{1,2})[日号]?/);
      if (m) {
        dueDate = today.slice(0, 4) + "-" + pad(m[1]) + "-" + pad(m[2]);
        if (dueDate < today) past = true;
        s = s.replace(m[0], " ");
      }
    }
  }

  // 时间：晚上八点 / 14:30 / 8点
  let dueTime = null;
  let tm = s.match(/(上午|早上|早晨|中午|下午|晚上|夜里|凌晨)\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*(?:点|时)(半|\d{1,2}分?)?/);
  if (!tm) tm = s.match(/(\d{1,2})\s*(?:点|时)(半|\d{1,2}分?)?/);
  if (tm) {
    let h = cnNum(tm[2]);
    const period = tm[1] || "";
    if ((period === "下午" || period === "晚上" || period === "夜里") && h < 12) h += 12;
    if (period === "中午" && h < 11) h += 12;
    if (period === "凌晨" && h === 12) h = 0;
    let min = 0;
    const mm = tm[3] || "";
    if (mm === "半") min = 30;
    else {
      const n = parseInt(mm, 10);
      if (Number.isFinite(n)) min = n;
    }
    if (h >= 0 && h <= 23 && min >= 0 && min <= 59) dueTime = pad(h) + ":" + pad(min);
    s = s.replace(tm[0], " ");
  } else {
    tm = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    if (tm) { dueTime = pad(tm[1]) + ":" + tm[2]; s = s.replace(tm[0], " "); }
  }

  let title = s
    .replace(REMIND_MARKER, " ")
    .replace(/[，。！？、,.!?：:；;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  title = title.replace(/^(我|要|得|需要|去|一下|到时候)\s*/, "").trim();
  title = title.replace(/\s*(提醒我|别忘了|提醒一下)$/, "").trim();

  if (!title) return { matched: true, needsTitle: true, ask: "要提醒你做什么？", dueDate, dueTime, today };
  if (ambiguous) return { matched: true, ambiguous: true, ask, dueDate: null, dueTime, title, today };
  if (!dueDate) return { matched: true, needsDate: true, ask: "哪天？今天 / 明天 / 周五", dueDate: null, dueTime, title, today };
  if (past) return { matched: true, past: true, ask: "这个日期已经过去了，要改成哪天？", dueDate: null, dueTime, title, today };

  return {
    matched: true, dueDate, dueTime, title, today,
    whenLabel: formatReminderWhen(dueDate, dueTime, today)
  };
}

// 取消候选：只取“取消/删掉/不用 + 标题”；不要求一定含“提醒”，
// 但调用方要先用数据库确认真的有这条待办，没找到就继续走普通对话。
export function parseCancelCandidate(text) {
  const s = String(text || "").trim();
  const m = s.match(/^(取消|删掉|不用|别)\s*(提醒)?[：:\s]*(.+?)(的提醒|提醒)?[。！!]?$/);
  if (!m) return null;
  let title = String(m[3] || "").replace(/^(提醒我|提醒)\s*/, "").trim();
  if (!title || title.length > 40) return null;
  return { title };
}

export async function createReminder(env, input = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const title = String(input.title || "").trim().slice(0, 120);
  const dueDate = String(input.dueDate || "");
  const dueTime = input.dueTime ? String(input.dueTime).slice(0, 5) : null;
  if (!title) return { ok: false, code: "title_required" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return { ok: false, code: "invalid_date" };

  const dup = await env.DB.prepare(
    "SELECT id, title, due_date, due_time, status FROM lifeos_reminder " +
    "WHERE title=?1 AND due_date=?2 AND status='pending' LIMIT 1"
  ).bind(title, dueDate).first();
  if (dup) return { ok: true, duplicate: true, reminder: dup };

  const id = "REM-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO lifeos_reminder (id,title,due_date,due_time,status,source_inbox_id,raw_text,created_at) " +
      "VALUES (?1,?2,?3,?4,'pending',?5,?6,?7)"
    ).bind(id, title, dueDate, dueTime, input.sourceInboxId || null,
      String(input.rawText || "").slice(0, 2000), now).run();
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
  return {
    ok: true, duplicate: false,
    reminder: { id, title, due_date: dueDate, due_time: dueTime, status: "pending" }
  };
}

export async function todayReminders(env, date) {
  if (!env || !env.DB) return { ok: false, code: "db_missing", todos: [], total: 0 };
  const d = date || beijingDate(Date.now());
  try {
    const r = await env.DB.prepare(
      "SELECT id,title,due_date,due_time,status,created_at FROM lifeos_reminder " +
      "WHERE due_date=?1 AND status='pending' " +
      "ORDER BY (due_time IS NULL), due_time, created_at LIMIT 50"
    ).bind(d).all();
    const rows = (r && r.results) || [];
    return { ok: true, date: d, todos: rows, total: rows.length };
  } catch (e) {
    return { ok: false, code: "table_missing", todos: [], total: 0, detail: String(e).slice(0, 160) };
  }
}

export async function completeReminder(env, id) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  if (!id) return { ok: false, code: "id_required" };
  try {
    const r = await env.DB.prepare(
      "UPDATE lifeos_reminder SET status='done', completed_at=?1 WHERE id=?2 AND status='pending'"
    ).bind(new Date().toISOString(), String(id)).run();
    return { ok: true, changes: Number(r && r.meta && r.meta.changes || 0) };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

export async function undoReminder(env, id) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  if (!id) return { ok: false, code: "id_required" };
  try {
    const r = await env.DB.prepare(
      "UPDATE lifeos_reminder SET status='pending', completed_at=NULL WHERE id=?1 AND status='done'"
    ).bind(String(id)).run();
    return { ok: true, changes: Number(r && r.meta && r.meta.changes || 0) };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

export async function cancelReminderByTitle(env, title, today) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const t = String(title || "").trim();
  if (!t) return { ok: false, code: "title_required" };
  const base = today || beijingDate(Date.now());
  try {
    const row = await env.DB.prepare(
      "SELECT id,title,due_date FROM lifeos_reminder WHERE status='pending' " +
      "AND title LIKE ?1 AND due_date >= ?2 ORDER BY due_date, created_at LIMIT 1"
    ).bind("%" + t + "%", base).first();
    if (!row) return { ok: false, code: "not_found" };
    await env.DB.prepare(
      "UPDATE lifeos_reminder SET status='cancelled' WHERE id=?1 AND status='pending'"
    ).bind(row.id).run();
    return { ok: true, reminder: row };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}
