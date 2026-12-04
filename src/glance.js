// ============================================================
// LifeOS · 一眼（U-049，2026-12-02）
//
// 今天页第一张卡的数据源。Owner 的原话：
//   「我希望是个综合信息中心，有今天的信息，比如今日的天气，
//     有昨晚的信息，比如榨干额度干了些什么工作」
//   「不仅要展示数据，还要展示成果，但是要简约」
//   「榨干额度最初我的目的就是，能让我直观的看到，做了些什么，有什么成果，
//     额度被消耗的比例，有什么对免费 AI 使用提升的建议和空间」
//
// 所以这里不返回日志，返回一句能读完的汇报：
//   headline —— 干成了什么（只算有产出的，空转不算）
//   quota    —— 额度用掉多少、比例多少
//   tip      —— 一条改进建议（只给最值得改的那一条，不给清单）
//
// 铁律：
//   1. 只报有产出的，skipped 的不算成果，但连续空转要变成 tip；
//   2. 数字全部来自台账，不估、不编；
//   3. 一句话说完，不铺明细（明细仍在设置 → 每日额度里）。
// ============================================================

import { beijingDate, ensureWeather } from "./health.js";
import { getOrBuild } from "./snapshot.js";

// job 名 → 人话。没登记的 job 直接跳过，宁可不显示也不冒工程术语。
// count 为 null 的是「不算成果」的活：
//   modelscope_spend 是消耗（额度单独一行报），intent_hardening / proposal_audit 是自检，
//   checkin 没有产出。把它们算进成果，会变成「榨干额度 137 次」这种把成本当成绩的话。
const JOB_META = {
  modelscope_checkin: { label: "魔搭签到", unit: "", count: null },
  modelscope_spend: { label: "榨干额度", unit: "次", count: null },
  intent_hardening: { label: "意图加固", unit: "次", count: null },
  proposal_audit: { label: "审计提议", unit: "条", count: null },
  interview_refresh: { label: "访谈题", unit: "道", count: "rows" },
  insights: { label: "健康洞察", unit: "条", count: "rows" },
  proposals: { label: "生成提议", unit: "条", count: "rows" },
  record_extract: { label: "抽取记录", unit: "条", count: "rows" },
  doc_digest: { label: "文档摘要", unit: "条", count: "rows" },
  gaps: { label: "补缺口", unit: "个", count: "rows" },
  followups: { label: "跟进提醒", unit: "条", count: "rows" },
  weekly_recap: { label: "周回顾", unit: "份", count: "rows" }
};

// 魔搭每日发放：注册登录 200 + 绑定阿里云 50（free-quota.js 同口径）。
export const MS_DAILY_LIMIT = 250;

function dayDiff(from, to) {
  const a = Date.parse(String(from) + "T00:00:00Z");
  const b = Date.parse(String(to) + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// 夜里那批活：按 job 汇总当天所有 run。
// 注意 lifeos_daily_job 每 10 分钟一轮，同一个 job 一天会有上百条 skipped，
// 所以必须 SUM 聚合，不能取任意一条。
//
// 2026-12-03 U-064：这张表每天新增一千多行，以前每次打开首页都把全表 GROUP BY 一遍
// 找「上次成功是哪天」，越用越慢。现在按天存快照，6 小时算一次。
// 为什么是 6 小时而不是 2 小时：这一块是「昨晚干了什么 + 哪个任务很久没产出」，
// 一天最多变一次，没必要跟额度一样勤。
const GLANCE_SNAPSHOT_TTL_S = 21600;

export async function nightReport(env, day) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? String(day) : beijingDate(Date.now());
  if (!env || !env.DB) return { ok: false, day: d };
  return getOrBuild(env, "glance:" + d, GLANCE_SNAPSHOT_TTL_S,
    () => nightReportUncached(env, d));
}

async function nightReportUncached(env, d) {
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT job, " +
      "SUM(CASE WHEN status IN ('ok','partial','done') THEN 1 ELSE 0 END) AS ok_runs, " +
      "SUM(CASE WHEN status='skipped' THEN 1 ELSE 0 END) AS skip_runs, " +
      "SUM(COALESCE(calls,0)) AS calls, SUM(COALESCE(rows_written,0)) AS rows " +
      "FROM lifeos_daily_job WHERE day=?1 GROUP BY job"
    ).bind(d).all();
    rows = (r && r.results) || [];
  } catch { return { ok: false, day: d }; }

  // 成果：有产出才算；按数量倒序，最多三条——多了就不是"一眼"了。
  const done = [];
  for (const r of rows) {
    const meta = JOB_META[r.job];
    if (!meta || !meta.count) continue;
    const n = Number(r[meta.count] || 0);
    if (!(n > 0)) continue;
    done.push({ job: r.job, label: meta.label, n, unit: meta.unit });
  }
  done.sort((a, b) => b.n - a.n);
  const top = done.slice(0, 3);

  // 额度：魔搭当天被调了多少次 / 每日发放量。
  const msCalls = Number((rows.find((r) => r.job === "modelscope_spend") || {}).calls || 0);
  const quota = {
    used: msCalls,
    limit: MS_DAILY_LIMIT,
    pct: msCalls > 0 ? Math.min(100, Math.round((msCalls / MS_DAILY_LIMIT) * 100)) : 0
  };

  // 建议：找出「最久没干成活」的那件，只给一条。
  // 只看最近 60 天：再久也不会改变「该提醒」这个结论，但能把扫描行数封住。
  let tip = "";
  try {
    const since = new Date(Date.parse(d + "T00:00:00Z") - 60 * 86400000).toISOString().slice(0, 10);
    const r = await env.DB.prepare(
      "SELECT job, MAX(day) AS last_ok FROM lifeos_daily_job " +
      "WHERE status IN ('ok','partial','done') AND day >= ?1 GROUP BY job"
    ).bind(since).all();
    let worst = null;
    for (const x of (r && r.results) || []) {
      const meta = JOB_META[x.job];
      if (!meta || !x.last_ok) continue;
      const age = dayDiff(x.last_ok, d);
      if (age == null || age < 7) continue;          // 一周内没干成不算问题
      if (!worst || age > worst.age) worst = { job: x.job, label: meta.label, age };
    }
    if (worst) tip = worst.label + "已 " + worst.age + " 天没产出";
  } catch { /* 建议拿不到就不给，不编 */ }

  // 一句话成果：排访谈题 11 道 · 健康洞察 1 条 · 意图加固 7 次
  const headline = top.length
    ? top.map((x) => x.label + " " + x.n + (x.unit ? " " + x.unit : "")).join(" · ")
    : "";

  return {
    ok: true,
    day: d,
    night: {
      headline,
      items: top,
      quota,
      tip,
      // 「还剩多少」是 Owner 最关心的那个数（原话：额度被消耗的比例、有什么空间），
      // 所以比例后面必须跟剩余量，不能只给百分比让人自己减。
      quotaText: quota.used > 0
        ? "额度 " + quota.used + "/" + quota.limit + "（" + quota.pct + "%），还剩 " + Math.max(0, quota.limit - quota.used) + " 次"
        : "额度还没动"
    }
  };
}

// 今日天气：Open-Meteo 免费、无 Key、青岛。
// ensureWeather 本身带「有就返回」的缓存，所以一天只会真的抓一次；
// 抓不到就返回 null，前端整行不显示——不编「晴」也不显示「未知」。
export async function weatherToday(env) {
  const d = beijingDate(Date.now());
  try {
    const w = await ensureWeather(env, d);
    if (!w) return { ok: true, day: d, weather: null };
    return {
      ok: true,
      day: d,
      weather: {
        temp_max: w.temp_max_c == null ? null : Number(w.temp_max_c),
        temp_min: w.temp_min_c == null ? null : Number(w.temp_min_c),
        precipitation: w.precipitation_mm == null ? null : Number(w.precipitation_mm),
        pm25: w.pm25 == null ? null : Number(w.pm25),
        text: weatherText(w)
      }
    };
  } catch {
    return { ok: false, day: d, weather: null };
  }
}

// 天气翻成人话：温度区间 + 降水 + 空气。缺哪个就不说哪个。
export function weatherText(w) {
  const bits = [];
  const hi = w && w.temp_max_c, lo = w && w.temp_min_c;
  if (hi != null && lo != null) bits.push(Math.round(lo) + "~" + Math.round(hi) + "℃");
  else if (hi != null) bits.push(Math.round(hi) + "℃");
  const p = w && w.precipitation_mm;
  if (p != null) {
    if (p >= 10) bits.push("有雨 " + p + "mm");
    else if (p > 0) bits.push("零星小雨 " + p + "mm");
  }
  const pm = w && w.pm25;
  if (pm != null) bits.push("空气 " + Math.round(pm) + " " + airText(pm));
  return bits.join(" · ");
}

// PM2.5 分档用国标 24 小时均值：≤35 优、≤75 良、≤115 轻度、≤150 中度、≤250 重度。
export function airText(pm) {
  const n = Number(pm);
  if (!Number.isFinite(n)) return "";
  if (n <= 35) return "优";
  if (n <= 75) return "良";
  if (n <= 115) return "轻度污染";
  if (n <= 150) return "中度污染";
  if (n <= 250) return "重度污染";
  return "严重污染";
}
