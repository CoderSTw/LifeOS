// 系统健康看板（2026-11-21 接管审计新增）
// 目的：把「系统在后台到底干了什么」从设置抽屉深处拉到一处清晰可视化。
// 回答三个用户真正关心的问题：昨晚魔粒花了没、档案长出知识没、有多少等你拍板。
// 纯只读：不写任何表、不调模型；数据来自 dailyOverview 已有聚合 + D1 COUNT。
import { dailyOverview } from "./daily-batch.js";
import { reconcileSources } from "./cross-source.js";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function n(v) { const x = Number(v); return Number.isFinite(x) ? x : 0; }

// 安全 COUNT：表不存在 / 无权限都不让整块看板挂掉，造影出「—」交给前端处理。
async function count(env, table, where) {
  try {
    const sql = "SELECT COUNT(*) AS n FROM " + table + (where ? " WHERE " + where : "");
    const r = await env.DB.prepare(sql).first();
    return n(r && r.n);
  } catch { return null; }
}

export async function systemHealth(env, dayArg) {
  const day = DAY_RE.test(String(dayArg || "")) ? String(dayArg) : null;
  const ov = await dailyOverview(env, day ? { now: Date.parse(day + "T12:00:00Z") } : {}).catch(() => ({ ok: false }));
  const summary = (ov && ov.job_summary) || [];
  const spend = summary.find((j) => j.job === "modelscope_spend") || null;

  // 档案「长成知识」的三个观测点：人物层 / 事件层 / 一页小抄。
  // 人物层从 0 变成 >0 是这轮 P0 修复（叙事段提最优先）的直接验收指标。
  const [persons, events, facts, pendingCards, pendingProposals] = await Promise.all([
    count(env, "lifeos_person", "COALESCE(deleted_at,'')=''"),
    count(env, "lifeos_event", "COALESCE(deleted_at,'')=''"),
    count(env, "pinned_facts", "active=1"),
    count(env, "confirm_cards", "status='pending'"),
    count(env, "pinned_proposal", "status='pending'")
  ]);

  const calls = spend ? n(spend.calls) : 0;
  const rows = spend ? n(spend.rows) : 0;
  const lastRun = summary.reduce((best, j) => {
    const t = String(j.finished_at || j.started_at || "");
    return t > best ? t : best;
  }, "");

  // 三条一句话结论，给「打开就知道系统有没有在干活」用，不需要用户自己拼数字。
  const lines = [];
  if (calls > 0) lines.push("昨晚免费额度花了 " + calls + " 次，写回 " + rows + " 条派生结果");
  else lines.push("昨晚免费额度没有花出去（看下方作业明细找原因）");
  if (persons !== null) lines.push(persons > 0
    ? "人物层已长出 " + persons + " 条候选，档案开始从文本变成知识"
    : "人物层还是 0：叙事抽取尚未产出（新代码待夜间跑一轮验收）");
  const todo = n(pendingCards) + n(pendingProposals);
  if (todo > 0) lines.push("有 " + todo + " 条候选等你拍板（确认卡 + 事实候选）");

  // 跨源对账：把「同一主题不同年份」的候选矛盾也放进看板，打开就有「只有它能给你的东西」。
  // 只读、开销小（每个主题一条 LIKE 查询），失败不影响看板主体。
  let conflicts = [];
  try {
    const rec = await reconcileSources(env);
    conflicts = (rec && rec.findings) || [];
    const high = conflicts.filter((c) => c.severity === "high");
    if (high.length) lines.push("档案对账发现 " + high.length + " 处年份冲突待你裁决（点开「跨源对账」看原文）");
  } catch {}

  return {
    ok: true,
    day: (ov && ov.day) || day,
    at: lastRun || null,
    spend: { calls, rows, ran: !!spend },
    archive: { persons, events, facts },
    pending: { cards: pendingCards, proposals: pendingProposals },
    conflicts,
    lines,
    jobs: summary.slice(0, 8).map((j) => ({
      job: j.job, runs: n(j.runs), calls: n(j.calls), rows: n(j.rows),
      ok_runs: n(j.ok_runs), skipped_runs: n(j.skipped_runs)
    }))
  };
}
