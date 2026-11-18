// LifeOS · 魔搭 ModelScope 每日魔粒自动化
//
// 背景（Owner 2026-11-18 拍板）：
//   魔搭现行「魔粒制」——每日登录发 200 魔粒、绑定阿里云再 +50，短期魔粒 24h 过期不结转。
//   官方没有"签到按钮"，200 魔粒是「登录」这个动作的副作用：GET /api/v1/users/login/info
//   当日首次调用即发放（同日重复幂等，不重复发）。2026-11-18 实测确认：调 login/info 后
//   账单出现 daily_active +200（expire_at 恰为调用时刻 +24h）。
//
// 风险（Owner 已知悉并接受）：魔搭条款禁"第三方工具刷分"，自动化登录属灰色地带，有冻结权益风险；
//   低频（每天一次）重放网页登录态、不并发、不刷量，把风险压到最低。token 只存 Secret，不落库不进日志。
//
// 两个动作：
//   1. checkin(env, now)       —— 北京每天一次：调 login/info，读账单确认当日 daily_active/aliyun_bindlogin
//                                 是否到账，结果写 KV（dq:ms:checkin:<北京日>）+ lifeos_daily_job。
//   2. spendRemainder(env, now)—— 北京 22:00 之后：若当日签到成功且余额>0，用魔搭模型跑轻量摘要
//                                 （与 jobDocDigest 同一套语义，只是强制 prefer=modelscope-free），
//                                 每次最多 spendPerRun 次，靠 */10 cron 多次把额度花完；余额读官方接口判断。
//
// 全部用内存 fetch 桩可单测；不发真实请求的生产路径由 cron 调用。
import { beijingDate } from "./health.js";
import { callModel } from "./model-router.js";

const MS_BASE = "https://www.modelscope.cn";
const CHECKIN_PREFIX = "dq:ms:checkin:";
const BALANCE_CACHE_KEY = "dq:ms:balance-daily";

function cookieOf(env) {
  const v = env && env.MODELSCOPE_SESSION_COOKIE ? String(env.MODELSCOPE_SESSION_COOKIE).trim() : "";
  return /^ms-[A-Za-z0-9-]{10,}$/.test(v) ? v : "";
}

function headers(env) {
  return {
    "Cookie": "m_session_id=" + cookieOf(env),
    "User-Agent": "Mozilla/5.0 (compatible; LifeOS/1.0)",
    "Referer": MS_BASE + "/",
    "Accept": "application/json"
  };
}

async function getJson(url, env, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: "GET", headers: headers(env), signal: ctrl.signal });
    const text = await res.text();
    let body = null;
    try { body = JSON.parse(text); } catch {}
    return { status: res.status, ok: res.ok, body };
  } catch (e) {
    return { status: 0, ok: false, body: null, error: String(e).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

// 读当日账单（北京自然日），返回 { active, bind, earned, spent, ok, code }。
// 账单 records: { gmt_created:'YYYY-MM-DD', type:'EARN'|'SPEND_CONFIRM'|'EXPIRE',
//                 rule_key:'daily_active'|'aliyun_bindlogin'|'api_inference', total_amount, ... }
export async function readTodayLedger(env, now = Date.now(), fetched) {
  const cookie = cookieOf(env);
  if (!cookie) return { ok: false, code: "no_session", active: false, bind: false, earned: 0, spent: 0 };
  const day = beijingDate(now);
  const r = fetched
    ? { status: 200, ok: true, body: fetched }
    : await getJson(MS_BASE + "/openapi/v1/magicubes/transactions?page=1&page_size=50", env);
  if (r.status === 401 || r.status === 403) {
    return { ok: false, code: r.status === 401 ? "session_expired" : "risk_control", active: false, bind: false, earned: 0, spent: 0 };
  }
  if (!r.ok || !r.body || r.body.success === false) {
    return { ok: false, code: "ledger_unavailable", active: false, bind: false, earned: 0, spent: 0 };
  }
  const records = (r.body.data && (r.body.data.records || r.body.data.items)) || [];
  let active = false, bind = false, earned = 0, spent = 0;
  for (const x of records) {
    if (String(x.gmt_created || "").slice(0, 10) !== day) continue;
    const amt = Number(x.total_amount) || 0;
    if (x.type === "EARN" && x.rule_key === "daily_active") { active = true; earned += amt; }
    if (x.type === "EARN" && x.rule_key === "aliyun_bindlogin") { bind = true; earned += amt; }
    if (x.type === "SPEND_CONFIRM" && x.rule_key === "api_inference") { spent += amt; }
  }
  return { ok: true, code: null, active, bind, earned, spent };
}

// 签到：北京每天一次。用 KV 日键做幂等锁（同一天重复调用直接返回上次结果）。
// 调 login/info（幂等，触发当日发放）→ 读账单确认 → 写 KV + lifeos_daily_job。
export async function checkin(env, now = Date.now(), inject) {
  const day = beijingDate(now);
  const cookie = cookieOf(env);
  if (!cookie) return { ok: false, code: "no_session", day, earned: 0, already: false };
  const key = CHECKIN_PREFIX + day;

  // 幂等：今天已经跑过就直接回读结果，不再请求魔搭（防重复登录触发风控）。
  try {
    if (env.KV) {
      const hit = await env.KV.get(key, "json");
      if (hit && hit.day === day) return { ...hit, already: true };
    }
  } catch {}

  const ledgerBefore = inject && inject.ledgerBefore
    ? await readTodayLedger(env, now, inject.ledgerBefore)
    : await readTodayLedger(env, now);
  // 早上还没领（active=false）才调 login/info；已领就跳过登录动作，只记账。
  let loginStatus = "skipped_already_earned";
  let loginCode = null;
  if (!ledgerBefore.ok || !ledgerBefore.active) {
    const lr = inject && inject.login
      ? inject.login
      : await getJson(MS_BASE + "/api/v1/users/login/info", env);
    loginStatus = lr.status;
    if (lr.status === 401 || lr.status === 403) {
      const out = { ok: false, code: lr.status === 401 ? "session_expired" : "risk_control", day, earned: 0, login: loginStatus };
      await writeResult(env, key, out, day, now);
      return out;
    }
  }

  const ledger = inject && inject.ledgerAfter
    ? await readTodayLedger(env, now, inject.ledgerAfter)
    : await readTodayLedger(env, now);
  const out = {
    ok: ledger.ok && ledger.active,
    code: ledger.ok ? (ledger.active ? null : "not_earned") : ledger.code,
    day, earned: ledger.earned, bind: ledger.bind, active: ledger.active,
    login: loginStatus, already: false
  };
  await writeResult(env, key, out, day, now);
  return out;
}

async function writeResult(env, key, out, day, now) {
  try { if (env.KV) await env.KV.put(key, JSON.stringify(out), { expirationTtl: 60 * 60 * 48 }); } catch {}
  // 留一行 job 台账与现有 lifeos_daily_job 同构，手机端「每日额度」能照常看到
  try {
    if (env.DB && env.DB.prepare) {
      await env.DB.prepare(
        "INSERT INTO lifeos_daily_job (job_id, day, job, status, calls, rows_written, detail, error, started_at, finished_at, created_at) " +
        "VALUES (?1,?2,'modelscope_checkin',?3,?4,0,?5,?6,?7,?8,?9)"
      ).bind(
        "ms-checkin-" + day + "-" + String(now), day,
        out.ok ? "done" : "failed", out.ok ? 0 : 1,
        JSON.stringify({ earned: out.earned || 0, bind: !!out.bind, login: out.login || "" }),
        out.code || null,
        new Date(now).toISOString(), new Date(now).toISOString(), new Date(now).toISOString()
      ).run();
    }
  } catch {}
}

// 读官方余额（Bearer API Key，复用现成的 MODELSCOPE_API_KEY；读不到返回 null）
export async function readBalance(env, fetched) {
  if (!env || !env.MODELSCOPE_API_KEY) return null;
  const r = fetched
    ? { ok: true, status: 200, body: fetched }
    : await (async () => {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 6000);
        try {
          const res = await fetch(MS_BASE + "/openapi/v1/magicubes/balance", {
            headers: { Authorization: "Bearer " + String(env.MODELSCOPE_API_KEY).trim(), Accept: "application/json" },
            signal: ctrl.signal
          });
          let body = null; try { body = await res.json(); } catch {}
          return { ok: res.ok, status: res.status, body };
        } catch (e) { return { ok: false, status: 0, body: null }; }
        finally { clearTimeout(timer); }
      })();
  if (!r.ok || !r.body || !r.body.data) return null;
  const n = Number(r.body.data.available_balance);
  return Number.isFinite(n) ? n : null;
}

// 花完：北京 22:00 之后才允许。当天签到未成功就不花（避免用存量长期魔粒破坏"当天花完"口径）。
// 每次最多 spendPerRun 次（默认 20），靠 */10 cron 反复触发，直到余额 <= reserve 为止。
// 强制度只走魔搭：prefer=modelscope-free + freeOnly，且结果失败就停，不滑到别的模型。
export async function spendRemainder(env, now = Date.now(), opts = {}) {
  const hour = new Date(now + 8 * 3600 * 1000).getUTCHours();
  const day = beijingDate(now);
  if (hour < 22 && !opts.forceHour) return { ok: true, skipped: "before_22", day, calls: 0, spent: 0 };
  if (!opts.force) {
    const check = await checkin(env, now);
    if (!check.ok) return { ok: true, skipped: "checkin_failed", day, code: check.code, calls: 0, spent: 0 };
  }

  const perRun = Math.max(1, Math.min(30, Number(opts.spendPerRun) || 20));
  const reserve = Math.max(0, Number(opts.reserve) || 2);
  let balance = opts.balance !== undefined ? Number(opts.balance) : await readBalance(env);
  const before = balance;
  if (balance === null) return { ok: false, code: "balance_unavailable", day, calls: 0, spent: 0 };
  let calls = 0;
  // 先捞还没摘要过的文档：花掉的魔粒换成一份有用的短摘要（和 jobDocDigest 同一套语义，
  // 用 ai_marker 去重，不会重复烧同一篇）。白天的 doc_digest 用别的模型跑过的会被这里的
  // ai_marker 过滤掉，所以这里只处理"还没人摘要"的，不跟正常批处理和抢。
  let docs = [];
  try {
    if (env.DB && env.DB.prepare) {
      const rows = await env.DB.prepare(
        "SELECT doc_id, title, substr(content,1,1800) body FROM documents " +
        "WHERE COALESCE(deleted_at,'')='' AND category NOT IN ('账单','微信') " +
        "AND doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='digest') " +
        "ORDER BY updated DESC LIMIT ?1"
      ).bind(perRun).all();
      docs = (rows && rows.results) || [];
    }
  } catch {}
  let marked = 0;
  const doCall = (body) => opts.callModel
    ? opts.callModel(body)
    : callModel(env, { ...body, maxTokens: body.maxTokens || 60, timeoutMs: 15000, prefer: "modelscope-free", freeOnly: true, task: "ms_quota_drain" });

  if (docs.length) {
    for (let i = 0; i < docs.length && balance > reserve && calls < perRun; i++) {
      const d = docs[i];
      const r = await doCall({ messages: [
        { role: "system", content: "用一句不超过 30 个字的中文概括这份档案在讲什么。只输出那句话，不要引号。" },
        { role: "user", content: ("标题：" + (d.title || "") + "\n" + String(d.body || "")).slice(0, 1600) }
      ], maxTokens: 60, temperature: 0.2 });
      if (!r || !r.ok || (r.provider && r.provider !== "modelscope")) break; // 不是魔搭就停，绝不拿别的模型凑数
      calls++;
      balance -= 1; // 该模型 1 魔粒/次（官方模型页与余额实测一致）
      const line = String(r.text || "").trim().replace(/^["'“”]+|["'“”]+$/g, "").slice(0, 80);
      if (line && env.KV) {
        try { await env.KV.put("dq:digest:" + d.doc_id, line, { expirationTtl: 60 * 60 * 24 * 365 }); } catch {}
      }
      if (env.DB && env.DB.prepare) {
        try {
          await env.DB.prepare("INSERT OR IGNORE INTO ai_marker (doc_id, kind, created_at) VALUES (?1,'digest',?2)")
            .bind(d.doc_id, new Date(now).toISOString()).run();
          marked++;
        } catch {}
      }
    }
  } else {
    // 没有待摘要文档（理论上少见）：用一句固定任务消耗，仍强制魔搭，拿不到魔搭就停。
    while (balance > reserve && calls < perRun) {
      const r = await doCall({ messages: [
        { role: "system", content: "用一句不超过 30 个字的中文回答。只输出那句话。" },
        { role: "user", content: "请用一句话说明「把当天免费额度用完、避免过期浪费」的意义。" }
      ], maxTokens: 40, temperature: 0.2 });
      if (!r || !r.ok || (r.provider && r.provider !== "modelscope")) break;
      calls++;
      balance -= 1;
    }
  }
  const after = opts.balance !== undefined ? balance : (await readBalance(env));
  return { ok: true, day, calls, marked, spent: Number.isFinite(after) ? before - after : before - balance, balance_before: before, balance_after: after };
}
