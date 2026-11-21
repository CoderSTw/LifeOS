// 个人健康看板（2026-11-21）
// 回答一个问题：「你最近哪件事值得调整？」
// 铁律：只读、不调模型、不写库。每条建议都带真实数字与样本天数；数据不够就老实说不够，
// 绝不编造趋势。规则优先于模型——模型没跑或跑挂时，这块仍然要给得出东西。
//
// 数据口径沿用 health.js：steps < 1000 视为半同步日，不进步数均值；
// 各指标按自己的有效天数计，睡眠缺失不代表步数缺失。

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function num(v) { const x = Number(v); return Number.isFinite(x) ? x : null; }
function avg(rows, key, valid) {
  const xs = rows.map((r) => num(r[key])).filter((x) => x !== null && (!valid || valid(x)));
  if (!xs.length) return null;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
function pct(cur, base) { return base && base > 0 ? Math.round(((cur - base) / base) * 100) : null; }
function mins(m) {
  if (m === null || m === undefined) return "—";
  const v = Math.round(m);
  return Math.floor(v / 60) + " 小时 " + String(v % 60).padStart(2, "0") + " 分";
}

export async function personalHealth(env, dayArg) {
  if (!env || !env.DB || !env.DB.prepare) return { ok: true, day: null, focus: null, reason: "db_missing" };

  // 以最近有数据的一天为锚，而不是墙钟今天——夜里没同步时不能把「今天」当证据。
  let anchor = DAY_RE.test(String(dayArg || "")) ? String(dayArg) : null;
  try {
    if (!anchor) {
      const r = await env.DB.prepare("SELECT date FROM health_daily ORDER BY date DESC LIMIT 1").first();
      anchor = r && r.date ? String(r.date) : null;
    }
  } catch {}
  if (!anchor) {
    return {
      ok: true, day: null, focus: null,
      reason: "no_health_data",
      lines: ["还没有健康数据。先把 Apple 健康导出传一次，我才能说哪件事值得调整。"]
    };
  }

  let recent = [], baseline = null, insight = null;
  try {
    const r = await env.DB.prepare(
      "SELECT date, steps, sleep_total_min, resting_hr, hrv_ms, exercise_minutes, stand_hours " +
      "FROM health_daily WHERE date <= ?1 AND date >= date(?1, '-6 days') ORDER BY date"
    ).bind(anchor).all();
    recent = (r && r.results) || [];
  } catch {}
  try {
    baseline = await env.DB.prepare(
      "SELECT COUNT(*) AS n, " +
      "AVG(CASE WHEN steps >= 1000 THEN steps END) AS steps, " +
      "AVG(sleep_total_min) AS sleep_total_min, AVG(resting_hr) AS resting_hr, AVG(hrv_ms) AS hrv_ms " +
      "FROM health_daily WHERE date < ?1 AND date >= date(?1, '-28 days')"
    ).bind(anchor).first();
  } catch {}
  try {
    insight = await env.DB.prepare(
      "SELECT date, summary, bullets_json, flag FROM health_insights ORDER BY date DESC LIMIT 1"
    ).first();
  } catch {}

  const bSteps = num(baseline && baseline.steps);
  const bSleep = num(baseline && baseline.sleep_total_min);
  const bHr = num(baseline && baseline.resting_hr);
  const bHrv = num(baseline && baseline.hrv_ms);
  const rSteps = avg(recent, "steps", (x) => x >= 1000);
  const rSleep = avg(recent, "sleep_total_min");
  const rHr = avg(recent, "resting_hr");
  const rHrv = avg(recent, "hrv_ms");
  const sleepN = recent.filter((r) => num(r.sleep_total_min) !== null).length;
  const stepN = recent.filter((r) => num(r.steps) !== null && num(r.steps) >= 1000).length;
  const hrN = recent.filter((r) => num(r.resting_hr) !== null).length;

  // 只选一条 focus：按「可执行性 × 数据可信度」排序，不把所有异常一股脑倒给用户。
  const candidates = [];
  if (rSleep !== null && bSleep !== null && sleepN >= 3 && rSleep < 420 && bSleep - rSleep >= 20) {
    candidates.push({
      key: "sleep", level: "warn",
      title: "最近睡得比你自己少 " + Math.round(bSleep - rSleep) + " 分钟",
      why: "近 " + sleepN + " 天平均 " + mins(rSleep) + "，前 28 天是 " + mins(bSleep) + "。",
      action: "今晚提前 30 分钟放下手机，先连睡三天再看变化。",
      evidence: { recent_min: Math.round(rSleep), baseline_min: Math.round(bSleep), days: sleepN }
    });
  }
  if (rSteps !== null && bSteps !== null && stepN >= 3 && rSteps < bSteps * 0.7) {
    const d = pct(rSteps, bSteps);
    candidates.push({
      key: "steps", level: "warn",
      title: "活动量掉了 " + Math.abs(d || 0) + "%",
      why: "近 " + stepN + " 个完整日平均 " + Math.round(rSteps) + " 步，前 28 天是 " + Math.round(bSteps) + " 步。",
      action: "明天午后固定走 20 分钟，先把量补回七成。",
      evidence: { recent_steps: Math.round(rSteps), baseline_steps: Math.round(bSteps), days: stepN }
    });
  }
  if (rHrv !== null && bHrv !== null && sleepN >= 3 && rHrv < bHrv * 0.85) {
    candidates.push({
      key: "hrv", level: "warn",
      title: "恢复指标偏低",
      why: "近 7 天 HRV 平均 " + Math.round(rHrv) + " ms，前 28 天是 " + Math.round(bHrv) + " ms。",
      action: "这两天别加新训练量，把睡眠先稳住。",
      evidence: { recent_hrv: Math.round(rHrv), baseline_hrv: Math.round(bHrv), days: sleepN }
    });
  }
  if (rHr !== null && bHr !== null && hrN >= 3 && rHr > bHr + 4) {
    candidates.push({
      key: "hr", level: "watch",
      title: "静息心率抬高了 " + Math.round(rHr - bHr) + " 次/分",
      why: "近 " + hrN + " 天平均 " + Math.round(rHr) + "，前 28 天是 " + Math.round(bHr) + "。",
      action: "留意这几天的睡眠和饮酒；持续偏高再考虑测一次血压。",
      evidence: { recent_hr: Math.round(rHr), baseline_hr: Math.round(bHr), days: hrN }
    });
  }

  let focus;
  if (candidates.length) {
    const order = { sleep: 0, steps: 1, hrv: 2, hr: 3 };
    candidates.sort((a, b) => (order[a.key] ?? 9) - (order[b.key] ?? 9));
    focus = candidates[0];
  } else if (recent.length >= 3) {
    focus = {
      key: "stable", level: "good",
      title: "最近没有明显要调整的事",
      why: "近 " + recent.length + " 天的睡眠、步数和恢复指标都在你自己过去一个月的正常范围里。",
      action: "保持现在的节奏，继续记录就行。",
      evidence: { days: recent.length }
    };
  } else {
    focus = {
      key: "thin", level: "neutral",
      title: "数据还太少，先别急着下结论",
      why: "最近 7 天只有 " + recent.length + " 天数据，不足以判断趋势。",
      action: "连续传满一周，我再给具体建议。",
      evidence: { days: recent.length }
    };
  }

  const lines = [focus.title, focus.why, focus.action];
  let bullets = [];
  try { bullets = JSON.parse(insight && insight.bullets_json ? insight.bullets_json : "[]") || []; } catch {}

  return {
    ok: true,
    day: anchor,
    focus,
    alternatives: candidates.slice(1, 3),
    insight: insight ? {
      date: insight.date,
      summary: insight.summary || "",
      bullets: Array.isArray(bullets) ? bullets.slice(0, 3) : [],
      flag: insight.flag || null
    } : null,
    metrics: {
      sleep_min: rSleep === null ? null : Math.round(rSleep),
      steps: rSteps === null ? null : Math.round(rSteps),
      hrv_ms: rHrv === null ? null : Math.round(rHrv),
      resting_hr: rHr === null ? null : Math.round(rHr),
      days: recent.length
    },
    lines
  };
}
