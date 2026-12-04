// P5-A 可观测性：每日统一健康摘要 + 5 条异常阈值。
// 数据全部来自现有台账（cron_run / daily_job / ai_usage / data_source / confirm 积压 /
// 备份 latest.json 上报行），本模块不新建观测表——只做只读聚合与判定。
//
// 五条阈值（五阶段方案原文口径）：
//  1. 同一任务连续失败 ≥3 次        → lifeos_daily_job / lifeos_cron_run 连续 error
//  2. 备份超 24 小时未成功          → lifeos_backup_heartbeat 最新一条 > 24h
//  3. 待确认持续增长（对比昨天）    → confirm_cards + pinned_proposal + lifeos_gap(pending)
//  4. AI 调用失败率明显上升         → 近 24h ok=0 占比 ≥ 30% 且调用数 ≥ 10
//  5. 同步连续中断                  → lifeos_data_source failing/stale 连续 3 个源以上
//
// 备份心跳上报：scripts/backup_full.mjs 成功后 POST admin/backup-heartbeat（见 scripts），
// 写进 lifeos_backup_heartbeat（0049 建表）。Workers 侧只读该表，不关心本地文件。

import { getOrBuild } from "./snapshot.js";

const DAY_MS = 86400000;

function n(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; }
function nowIso() { return new Date().toISOString(); }

export function makeHealth(env) {
  async function q(sql, binds = []) {
    try {
      const st = env.DB.prepare(sql);
      const r = await (binds.length ? st.bind(...binds) : st).all();
      return (r && r.results) || [];
    } catch { return null; } // 表缺失/老库：按“无数据”处理，不挂看板
  }
  async function q1(sql, binds = []) {
    const rows = await q(sql, binds);
    return rows && rows.length ? rows[0] : null;
  }

  // 阈值1：同一任务连续失败 ≥3 次（daily_job 按任务名连续 error）。
  // day 列是北京时间 YYYY-MM-DD，窗口边界必须调用方算好传入——SQL 里 localtime 是 UTC，不能用。
  async function streakFailures() {
    const fromDay = new Date(Date.now() - 7 * DAY_MS + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const jobs = await q(
      "WITH ranked AS (" +
      "  SELECT job, status, started_at, ROW_NUMBER() OVER (PARTITION BY job ORDER BY started_at DESC) rn" +
      "  FROM lifeos_daily_job WHERE day >= ?1" +
      ") SELECT job, status FROM ranked WHERE rn <= 3",
      [fromDay]
    );
    const streaks = [];
    if (jobs) {
      const byJob = {};
      for (const j of jobs) (byJob[j.job] = byJob[j.job] || []).push(j.status);
      for (const [job, sts] of Object.entries(byJob)) {
        if (sts.length >= 3 && sts.every((s) => s === "error")) streaks.push({ kind: "daily_job", name: job, streak: sts.length });
      }
    }
    return streaks;
  }

  // 阈值2：备份超 24h 未成功
  async function backupStale() {
    const row = await q1("SELECT finished_at, ok FROM lifeos_backup_heartbeat ORDER BY finished_at DESC LIMIT 1");
    if (!row || !row.finished_at) return { stale: null, reason: "no_heartbeat" }; // 从未上报过：只提示不报警
    const ageMs = Date.now() - Date.parse(String(row.finished_at).replace(" ", "T") + (String(row.finished_at).includes("Z") ? "" : "Z"));
    if (!row.ok) return { stale: true, hours: n(ageMs / 3600000), reason: "last_failed" };
    if (ageMs > 24 * 3600 * 1000) return { stale: true, hours: Math.round(ageMs / 360000) / 10, reason: "too_old" };
    return { stale: false, hours: Math.round(ageMs / 360000) / 10 };
  }

  // 阈值3：待确认积压（今天 vs 昨天，KV 轮转），增长才报。
  // prev 来自"昨天第一次摘要调用"写入的 dq:backlog:prev（TTL 48h）；不再依赖
  // 不存在的快照 job——数据源缺口是上一版实现自查出来的。
  async function backlogTrend() {
    const today = await q1(
      "SELECT (SELECT COUNT(*) FROM confirm_cards WHERE status='pending') AS c, " +
      "(SELECT COUNT(*) FROM pinned_proposal WHERE status='pending') AS p, " +
      "(SELECT COUNT(*) FROM lifeos_gap WHERE status='pending') AS g"
    );
    const total = n(today && today.c) + n(today && today.p) + n(today && today.g);
    let prev = 0;
    const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
    try {
      if (env.KV) {
        const saved = await env.KV.get("dq:backlog:prev", "json"); // {day,total}
        if (saved && saved.day !== day && n(saved.total) > 0) prev = n(saved.total);
        const marked = await env.KV.get("dq:backlog:written:" + day);
        if (!marked) {
          await env.KV.put("dq:backlog:written:" + day, "1", { expirationTtl: 48 * 3600 });
          await env.KV.put("dq:backlog:prev", JSON.stringify({ day, total }), { expirationTtl: 48 * 3600 });
        }
      }
    } catch {}
    return { total, parts: { cards: n(today && today.c), proposals: n(today && today.p), gaps: n(today && today.g) }, prev };
  }

  // 阈值4：AI 失败率（近 24h）
  async function aiFailRate() {
    const since = new Date(Date.now() - DAY_MS).toISOString();
    const row = await q1(
      "SELECT COUNT(*) AS total, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS fails FROM lifeos_ai_usage WHERE ts >= ?1",
      [since]
    );
    const total = n(row && row.total), fails = n(row && row.fails);
    return { total, fails, rate: total ? fails / total : 0 };
  }

  // 阈值5：数据源同步中断（failing ≥3 或 stale ≥3）
  async function sourceOutage() {
    const rows = await q("SELECT source_id, last_status, last_sync_at, fail_streak FROM lifeos_data_source");
    if (!rows) return { failing: 0, stale: 0, names: [] };
    const nowMs = Date.now();
    let failing = 0, stale = 0; const names = [];
    for (const r of rows) {
      const isFailing = n(r.fail_streak) >= 3 || r.last_status === "failing";
      const age = r.last_sync_at ? nowMs - Date.parse(String(r.last_sync_at).replace(" ", "T") + (String(r.last_sync_at).includes("Z") ? "" : "Z")) : Infinity;
      const isStale = r.last_status === "stale" || age > 3 * DAY_MS;
      if (isFailing) { failing++; names.push(r.source_id + "(failing)"); }
      else if (isStale) { stale++; names.push(r.source_id + "(stale)"); }
    }
    return { failing, stale, names: names.slice(0, 6) };
  }

  // 汇总：10 项摘要 + 5 阈值判定
  // 2026-12-04：整包加快照。原来首页四问每次重算都要跑一遍 streakFailures，
  // 扫 7 天 lifeos_daily_job（实测约 4.4 万行/次、21 次/小时），加上其余 7 条聚合
  // 一小时能读写近百万行——这些只是"健康提醒"，十分钟更新一次完全够。
  // 快照表缺失或读写失败时 getOrBuild 自动降级直算，不影响页面。
  const HEALTH_SNAPSHOT_TTL_S = 600;
  async function healthSummary(opts = {}) {
    if (opts.now) return healthSummaryUncached(opts);
    return getOrBuild(env, "system_health", HEALTH_SNAPSHOT_TTL_S, () => healthSummaryUncached(opts));
  }

  async function healthSummaryUncached(opts = {}) {
    const nowMs = Date.now();
    const since = new Date(nowMs - DAY_MS).toISOString();
    const [cron, jobs, ai, backlog, backup, sources, size, shadow] = await Promise.all([
      q1("SELECT COUNT(*) AS runs, SUM(CASE WHEN ok=0 THEN 1 ELSE 0 END) AS fails, MAX(started_at) AS last_at FROM lifeos_cron_run WHERE started_at >= ?1", [since]),
      q1("SELECT COUNT(*) AS runs, SUM(CASE WHEN status='error' THEN 1 ELSE 0 END) AS errs, SUM(calls) AS calls FROM lifeos_daily_job WHERE started_at >= ?1", [since]),
      aiFailRate(),
      backlogTrend(),
      backupStale(),
      sourceOutage(),
      // 容量：D1 远端禁 pragma_page_count（SQLITE_AUTH），用主要表内容字节和做近似，
      // 口径写进字段名（approx）——不冒充精确库文件大小。
      q1("SELECT (SELECT COALESCE(SUM(LENGTH(COALESCE(content,''))),0) FROM documents) + " +
         "(SELECT COALESCE(SUM(LENGTH(COALESCE(content,''))),0) FROM lifeos_inbox) + " +
         "(SELECT COUNT(*) * 128 FROM lifeos_ai_usage) AS approx_bytes"),
      q1("SELECT COUNT(*) AS rounds, SUM(caught) AS caught FROM lifeos_shadow_run WHERE created_at >= ?1", [since])
    ]);

    const alerts = [];
    // 1 连续失败
    const streaks = await streakFailures();
    for (const s of streaks) alerts.push({ level: "warn", code: "job_streak_fail", message: "任务「" + s.name + "」已连续失败 " + s.streak + " 次", detail: s });
    // 2 备份过期
    if (backup.stale === true) alerts.push({ level: "warn", code: "backup_stale", message: "备份已 " + backup.hours + " 小时未成功（阈值 24h）" + (backup.reason === "last_failed" ? "，且最后一次是失败的" : ""), detail: backup });
    else if (backup.reason === "no_heartbeat") alerts.push({ level: "info", code: "backup_no_heartbeat", message: "还没有备份心跳上报（部署 0049 后跑一次备份脚本即开始）" });
    // 3 积压增长
    if (backlog.prev > 0 && backlog.total > backlog.prev * 1.5 && backlog.total - backlog.prev >= 5) {
      alerts.push({ level: "warn", code: "backlog_growth", message: "待确认积压 " + backlog.prev + "→" + backlog.total + "（涨超 50% 且多 5 条以上）", detail: backlog });
    }
    // 4 AI 失败率
    if (ai.total >= 10 && ai.rate >= 0.3) alerts.push({ level: "warn", code: "ai_fail_rate", message: "近 24h AI 调用失败率 " + Math.round(ai.rate * 100) + "%（" + ai.fails + "/" + ai.total + "）", detail: ai });
    // 5 同步中断
    if (sources.failing >= 3 || sources.stale >= 3) {
      alerts.push({ level: "warn", code: "sync_outage", message: "数据源同步中断：" + sources.failing + " 个 failing / " + sources.stale + " 个 stale", detail: sources });
    }

    return {
      ok: true,
      at: nowIso(),
      window_hours: 24,
      cron: { runs: n(cron && cron.runs), fails: n(cron && cron.fails), last_at: (cron && cron.last_at) || null },
      jobs: { runs: n(jobs && jobs.runs), errors: n(jobs && jobs.errs), calls: n(jobs && jobs.calls) },
      ai: ai,
      backlog: backlog,
      backup: backup,
      sources: sources,
      db_bytes: n(size && size.approx_bytes),
      shadow: { rounds: n(shadow && shadow.rounds), caught: n(shadow && shadow.caught) },
      alerts: alerts,
      healthy: alerts.filter((a) => a.level === "warn").length === 0
    };
  }

  // 备份心跳写入（备份脚本上报用；只 INSERT 不改历史）
  async function backupHeartbeat(body = {}) {
    const okFlag = body.ok === false ? 0 : 1;
    const id = "BH-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await env.DB.prepare(
      "INSERT INTO lifeos_backup_heartbeat (id, backup_id, ok, sql_bytes, sql_sha256, documents, error, finished_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)"
    ).bind(id, String(body.backup_id || id).slice(0, 40), okFlag, n(body.sql_bytes) || null, String(body.sql_sha256 || "").slice(0, 64) || null,
      n(body.documents) || null, String(body.error || "").slice(0, 300) || null, nowIso()).run();
    return { ok: true, id };
  }

  return { healthSummary, backupHeartbeat, streakFailures, backupStale, backlogTrend, aiFailRate, sourceOutage };
}
