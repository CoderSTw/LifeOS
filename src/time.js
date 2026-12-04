// ============================================================
// 时间口径（唯一一份）
//
// 规则：库里一律存 UTC（datetime('now') / ISO Z），只在给人看的地方换成北京时间。
// 为什么不在库里直接存 +8：一改就要回写全部历史行，且和外部数据源（微信/健康/账单）
// 的时间戳打架；成熟做法（Google/Apple 的日历、Zep 的时序事实）都是「存 UTC，按用户时区渲染」。
//
// 但「今天」这个概念必须按他的日子算：D1 的 date('now') 是 UTC，
// UTC 零点 = 北京 08:00，会导致"今日成本"早上被莫名清零、夜间花费算到前一天。
// 所以凡按天聚合的地方一律用北京日界（BJ_DAY_SQL）。
// ============================================================

export const BJ_OFFSET_MIN = 480;                 // UTC+8

// 在 SQL 里把 UTC 时间串换算到北京。用法：WHERE ${BJ_DAY_SQL(ts列)} = ${bjTodaySql()}
export const BJ_DAY_SQL = (col) => "date(" + col + ", '+8 hours')";
// D1 里没有列、只要"今天的北京日期"时用它
export const BJ_TODAY_SQL = "date('now', '+8 hours')";

// 一律按 UTC 时间戳解析成毫秒。
// 支持两种来源：D1 的 "2026-11-05 06:20:00"（无时区标记，本身就是 UTC）
// 与 ISO 的 "2026-11-05T06:20:00.123Z"。
export function utcMs(value) {
  const s = String(value || "").trim();
  if (!s) return null;
  // YYYY-MM-DD 后接空格或 T，再接 HH:MM(:SS)。一律按 UTC 解释。
  // 用 [0-9] 而不是反斜杠速记：这一版之前写成 \d 时混进过一个错字符，
  // 结果是所有时间都走 Date.parse 的本地时区分支，整整差了 8 小时。
  const m = s.match(/^([0-9]{4})-([0-9]{2})-([0-9]{2})[T ]([0-9]{2}):([0-9]{2})(?::([0-9]{2}))?/);
  if (!m) {
    const t = Date.parse(s);
    return isNaN(t) ? null : t;
  }
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
}


function shift(ms) {
  return new Date(ms + BJ_OFFSET_MIN * 60000);
}

const p2 = (n) => String(n).padStart(2, "0");

// 给人看的北京时间：今天 15:20 / 昨天 09:03 / 11-03 22:10 / 2026-11-03 22:10
export function bjLabel(value, nowMs) {
  const ms = utcMs(value);
  // 解析不出来的（比如"2011 年前后"这种他自己写的时间）原样显示，
  // 绝不能变成空白——他的经历里大量时间本来就是大概的。
  if (ms == null) return String(value || "");
  const d = shift(ms);
  const now = shift(nowMs == null ? Date.now() : nowMs);
  const hm = p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
  const sameDay = d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() && d.getUTCDate() === now.getUTCDate();
  if (sameDay) return "今天 " + hm;
  const yest = new Date(now.getTime() - 86400000);
  if (d.getUTCFullYear() === yest.getUTCFullYear() && d.getUTCMonth() === yest.getUTCMonth() &&
    d.getUTCDate() === yest.getUTCDate()) return "昨天 " + hm;
  const md = d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()) + " " + hm;
  return md;
}

// 给人看的完整北京时间：2026-11-10 19:50（不带“今天/昨天”，适合写进正文）
export function bjDateTime(value) {
  const ms = utcMs(value);
  if (ms == null) return String(value || "");
  const d = shift(ms);
  return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()) +
    " " + p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
}

// 只取北京日期（按天聚合的键）：2026-11-05
export function bjDay(value) {
  // 数字按毫秒时间戳处理。早先一律走 utcMs(String(value))，于是 bjToday() 传
  // Date.now() 会被 Date.parse 判成 NaN，静默返回空串——凡是按"今天"过滤的地方
  // 就一条也查不到，而且不报错。它一直没人调用，所以这个洞一直没露出来。
  const ms = typeof value === "number" ? value : utcMs(value);
  if (ms == null) return "";
  const d = shift(ms);
  return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate());
}

export function bjToday() {
  return bjDay(Date.now());
}
