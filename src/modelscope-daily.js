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
//   2. spendRemainder(env, now)—— 北京 21:00 之后：若当日签到成功且余额>0，优先给还没摘要的档案
//                                 补一句话摘要（与 jobDocDigest 同一套语义）；摘要池空了就改跑
//                                 **只含已派生数据**的活（候选预检 / 小抄体检 / 候选归并 / 意图复核魔搭对照），
//                                 绝不把微信/账单原文发给魔搭，也绝不再烧「说明榨干额度的意义」那种空句。
//                                 每次最多 spendPerRun 次，靠 */10 cron 多次把额度花完；余额读官方接口判断。
//
// 全部用内存 fetch 桩可单测；不发真实请求的生产路径由 cron 调用。
import { beijingDate } from "./health.js";
import { callModel } from "./model-router.js";
import { AUDIT_SYSTEM, auditVerdictFrom, parseJsonArray, INTENT_SAMPLES, digestSkipSql, junkVerdict, isBadPersonName, NARRATIVE_SYSTEM, NARRATIVE_TOPICS, NARRATIVE_SOURCE_PRIORITY_SQL, verifyNarrativeItems } from "./daily-batch.js";
import { normalizeEventTitle } from "./junk-rules.js";
import { chewMemoirChunk } from "./memoir-chew.js";
import { classifyIntent } from "./intent.js";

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

// 花魔粒也要留台账（2026-11-19 补）。以前只有 console.log，生产日志留不住，
// 结果"昨天到底花了几粒、剩几粒过期"只能靠 lifeos_ai_usage 反推，余额更是无从核验。
// 与 modelscope_checkin 同构写一行 lifeos_daily_job，手机端「每日额度」照常能看到。
async function writeSpendRow(env, day, now, out) {
  try {
    if (env && env.DB && env.DB.prepare) {
      await env.DB.prepare(
        "INSERT INTO lifeos_daily_job (job_id, day, job, status, calls, rows_written, detail, error, started_at, finished_at, created_at) " +
        "VALUES (?1,?2,'modelscope_spend',?3,?4,?5,?6,?7,?8,?9,?10)"
      ).bind(
        "ms-spend-" + day + "-" + String(now), day,
        out.ok ? "done" : "failed", Number(out.calls) || 0, Number(out.marked) || 0,
        JSON.stringify({
          spent: out.spent ?? 0, balance_before: out.balance_before ?? null,
          balance_after: out.balance_after ?? null, per_run: out.per_run ?? null,
          // 2026-11-19 补：单轮到底为什么停（额度见底 / 单轮上限 / 子请求天花板 / 没活可干），
          // 以及这一轮各阶段各干了多少。以前只有 calls，"20 次就停"看起来像模型挂了，其实是被平台掐的。
          subreq: out.subreq ?? null, cut: out.cut ?? null,
          no_work: !!out.no_work, stages: out.stages || null,
          // 停下来那一刻的真实原因。2026-11-20 整晚 cut=non_modelscope 却查不到为什么，
          // 因为没有这一列——只知道没花魔粒，不知道魔搭到底是被冷却、没配 key、还是根本没被试。
          fail: out.fail || null
        }),
        // error 列写停机原因的一句话，便于直接 SELECT 出来看，不用逐行解析 detail
        out.fail ? (out.cut + " " + (out.fail.code || "") + " " + (out.fail.provider || "")).trim() : (out.code || null),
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

// —— 子请求记账（2026-11-19 补，这是"魔粒没花干净"的真正原因之一）——
// Cloudflare 免费档「一个请求最多 50 次子请求」是硬上限，而且 cron 这一轮里
// 批量增量（runDailyBatch）、索引维护、魔粒花完是**同一个请求**的三段 waitUntil，共用这 50 条。
// 一次模型调用至少 2 条（上游 fetch + 一行用量台账），预检还要再写一次结论 = 3 条。
// 以前 spendRemainder 完全不记账：夜里批量多数 job 被日锁跳过（约 10 条），
// 魔粒 20 次 × 2 = 40 条，合计正好贴着 50 —— 所以"满 20"的轮次能成，
// 而批量真干了活的那几轮只剩 5 次、8 次的空间，超出后 fetch 直接抛错、
// 连台账都写不进去（logUsage 的 catch 吞掉），看起来就像"模型挂了"。
// 现在给魔粒这一段留 28 条（夜间批量通常 10–15 条，合计 ≤43，离 50 有余量），
// 记满就收手、把 cut 原因写进台账，剩下的交给 10 分钟后的下一轮。
// 21:00–06:00 共 54 轮，每轮 6–10 次也有 324–540 的容量，覆盖 250 粒绰绰有余。
const SUBREQ_CAP = 28;
// 叙事段（⑤）独立子请求配额：一段最多花这些，先跑、跑满就停，给①-④留出预算。
const NARRATIVE_SUBREQ_CAP = 16;
const DERIVED_LOCK = "dq:ms:derived:";   // + 阶段名 + ":" + 北京日

function spendState(balance, perRun, reserve, cap) {
  // fail：停下来那一刻的真实原因（code / provider / http_status / 各通道尝试）。
  // 以前只有 cut=non_modelscope 一个词，查不出是冷却、没配 key 还是被降级，
  // 于是整晚每轮白烧 6 次别的池子而没人知道——2026-11-20 就是这么过的。
  return { balance, perRun, reserve, cap, calls: 0, subreq: 0, cut: null, fail: null, t0: Date.now() };
}
// need：这一次干活预计还要花几条子请求（调用 2 + 可能的写库/写 KV 1~2）
// 另外固定留 3 条收尾：读官方余额、写一行 modelscope_spend 台账、以及阶段日锁的读取。
// 不留这 3 条就会出现"活干完了、台账写不进去"——那正是以前短轮次隐形的原因。
const NARR_CURSOR = "dq:ms:topic-cursor";   // 第五段的主题游标：一轮啃一个主题
const INTENT_CURSOR = "dq:ms:intent-cursor"; // 第四段的样本游标：没跑完就下一轮接着，别重烧
const TEARDOWN_RESERVE = 3;                 // 收尾台账/回读要留的子请求，不能提前花光

// 夜间这一串调用的墙上时间预算。单轮最坏 9 次调用；40 秒超时看着不贵，
// 但 10 分钟一节拍，真花到 400 秒就会跟下一轮叠在一起，两台实例并发跑同一段更难看。
// 所以除了子请求上限，再压一条时间线：到点就停手，剩下的留给下一轮（各段都有游标）。
// 2026-11-21 强制补跑三次实测：4 篇文档缩到 2600 字、输出 320 token，仍在 40 秒准时 timeout
//（推理端点本身 0.3 秒可达，是模型生成/排队慢）。放宽到 90 秒再验一次；
// 单轮仍有子请求上限和墙上预算兜底，不会无限等。
const DRAIN_TIMEOUT_MS = 90000;
// 2026-11-21 22:50 修正：根因排查发现叙事卡死的最后一块拼图——
// 输出被 maxTokens 截断后 JSON 无闭合 ]，旧解析器整批丢弃（raw=0）。
// 截断容错已上线（parseJsonArray salvage），实测赵鑫主题 raw=11/valid=10（含 3 条 person）。
// 但生产强制跑仍卡满 wall 时钟：首选 radeon-deepseek 在赵鑫/竹笛主题复测 60s timeout
// （每次强制都先在它身上烧掉 90–180 秒才轮到 Workers AI）。
// 按「免费模型岗位表」把 Workers AI 提为首选（4.6s、raw=11/valid=10），Radeon 降兜底。
const NARRATIVE_MODEL_CHAIN = ["workersai-llama", "radeon-deepseek"];
const DRAIN_WALL_MS = 300000;
// 小抄体检一块几条。19 条一整块要模型吐 700 token，实测在魔搭免费档 40 秒都回不完；
// 6 条一块（约 200 token 输出）跟成功那次摘要同量级。块数多 = 调用次数多，正好是要花掉的魔粒。
const FACT_HEALTH_CHUNK = 6;

// content_hash 是 NOT NULL 无默认的列，写候选行必须自己算一个。
async function shaHex(text) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return "0".repeat(64); }
}
function canSpend(s, need = 3) {
  if (s.calls >= s.perRun) { s.cut = s.cut || "per_run"; return false; }
  if (!(s.balance > s.reserve)) { s.cut = s.cut || "balance_floor"; return false; }
  if (s.subreq + need + TEARDOWN_RESERVE > s.cap) { s.cut = s.cut || "subrequest_cap"; return false; }
  // 墙上时间也到了就收手：宁可这一轮少花几粒，也不要两轮叠跑
  if (Date.now() - s.t0 > (s.wall || DRAIN_WALL_MS)) { s.cut = s.cut || "wall_clock"; return false; }
  return true;
}
// 与 daily-batch 的 makeFreeCaller 同一口径：试了几个通道 + 1 行台账 + 健康度真打的那几次 KV
function accountCall(s, r) {
  const att = (r && r.attempts && r.attempts.length) || 1;
  s.subreq += att + 1 + ((r && r.kv_ops_health) || 0);
}
// 只认魔搭：拿不到魔搭就停，绝不滑到别的模型凑数（Owner 硬规则）
function isMs(r) { return !!(r && r.ok && (!r.provider || r.provider === "modelscope")); }

// 停下来时把真实原因留在预算对象上，最后随台账落库。
// 只记一个词（non_modelscope）等于没记：分不清是通道没配、被冷却、还是被 prefer 降级。
function noteNotMs(st, r) {
  const code = (r && r.code) || "";
  // 原因分档：钉住魔搭后「没配 key / 在冷却 / 真超时」和「跑到了别的池子」是四件事，
  // 不能都写成 non_modelscope——那样看台账的人会以为还在降级，其实是上游不回。
  st.cut = st.cut || (code === "pinned_unavailable" ? "modelscope_unavailable"
    : code === "pinned_cooling" ? "modelscope_cooling"
    : code === "timeout" || /^http_5\d\d/.test(code) ? "modelscope_unresponsive"
    : "non_modelscope");
  st.fail = {
    code: (r && r.code) || null,
    provider: (r && r.provider) || null,
    status: (r && (r.http_status || r.status)) || null,
    detail: String((r && (r.detail || r.error)) || "").slice(0, 140),
    cooling_until: (r && r.cooling_until) || null,
    tried: ((r && r.attempts) || []).map((x) => String(x.key || x.provider || "") + ":" + String(x.status || x.code || "ok")).slice(0, 6)
  };
}

// —— 摘要池空了以后跑什么（Owner 2026-11-19「第二条」）——
// 实测：非微信/账单的 274 篇档案已 100% 摘要完，摘要池天天是 0；
// 而微信 417 篇 + 账单 12 篇按设计不进摘要（占全库 82% 体积）。
// 第一条（把微信/账单开头也发给魔搭）被 Owner 否掉：那是给魔搭新开一个原始数据暴露面。
// 所以这里只跑**已经派生出来的数据**：小抄事实、候选事实、意图样本集。
// 三条红线：① 绝不 SELECT documents.content 发给魔搭；② 绝不改 status/active，确认权只在人；
//          ③ 判不出来就不写，不留半成品结论。
const FACT_HEALTH_SYSTEM = [
  "你在给一个人的「一页小抄」做体检。小抄只放长期稳定、他随时可能问到的事实（身份、亲属、房产、学历、工作、健康基线）。",
  "输入是他现在挂着的全部小抄事实。只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"key":"原样照抄输入的 key","issue":"duplicate|conflict|stale|not_pinned|ok","why":"不超过 20 个字的中文理由","merge_to":"issue=duplicate 时给出另一条的 key，否则空串"}',
  "duplicate=与另一条讲同一件事（重复挂载）；conflict=与另一条互相矛盾（必须指出矛盾在哪）；",
  "stale=只是一时状态/计划/单次行程，不该长期挂在小抄；not_pinned=太窄的一次性细节（合同乙方、代理人姓名这类）；ok=没问题。",
  "key 必须来自输入，绝不编造；绝不新增输入里没有的事实；每条最多给一个 issue。"
].join("\n");

const MERGE_SYSTEM = [
  "下面是一组「AI 从他自己档案里抽出来的候选事实」，它们的问法别名相同、正文也有共同字样，可能是同一件事的不同说法。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"ids":[确实是同一件事的候选 id],"keep":建议保留的那个 id,"why":"不超过 20 个字的中文理由"}',
  "只把确实讲同一件事的放进一组；讲不同事的不要合并（别名相同不代表同一件事，宁可返回 []）。",
  "ids 和 keep 必须来自输入，绝不编造。这是给人看的合并建议，不会自动执行。"
].join("\n");

// 归一化正文：去掉空白与常见标点，用来找"完全同文"的重复候选（这一档不需要模型）
function normValue(v) {
  return String(v || "").replace(/[\s，。、；：！？,.;:!?'\"“”‘’()（）\-—~～]/g, "");
}
// 4 字中文串集合：判"两句话是否在讲同一件事"的最低信号。
// 为什么不能只按别名聚簇（2026-11-19 实测）：436 条 pending 的别名多是"职业/消费/朋友与社交"
// 这种泛词，光按别名能聚出 65 簇 258 条，但簇里装的是"匡晓亮是声乐高级教师"和"于娜负责学员手册"
// 这种毫不相干的事——拿去问模型只会白烧魔粒。加上正文 4 字共同串，才是真的疑似同一件事。
function grams4(v) {
  const t = String(v || "").replace(/[^一-龥]/g, "");
  const s = new Set();
  for (let i = 0; i + 4 <= t.length; i++) s.add(t.slice(i, i + 4));
  return s;
}
function sharesGram(a, b) {
  if (!a.size || !b.size) return false;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const x of small) if (big.has(x)) return true;
  return false;
}
// 预检结论里挑"最该保留"的那条：分数高的优先，同分取 id 小的
function keepOf(arr) {
  let best = arr[0], bestScore = -1;
  for (const p of arr) {
    let sc = -1;
    try { sc = Number((JSON.parse(String(p.audit_json || "{}")) || {}).score); } catch {}
    if (!Number.isFinite(sc)) sc = -1;
    if (sc > bestScore || (sc === bestScore && p.id < best.id)) { best = p; bestScore = sc; }
  }
  return best.id;
}

// 摘要池为空时的四段活，按"对他最有用的先跑"排序。
// 每段都受同一个预算约束（余额 / 单轮上限 / 子请求），跑不完下一轮接着跑。
async function drainDerived(env, now, day, ctx) {
  const { doCall, bump, s } = ctx;
  const out = { marked: 0, halted: false, stages: {} };
  const can = (need = 4) => canSpend(s, need);
  const at = new Date(now).toISOString();
  // 统一出口：只有魔搭成功才计一次、扣一粒；不是魔搭就整段停手
  const call = async (body) => {
    const r = await doCall(body);
    if (!isMs(r)) { out.halted = true; noteNotMs(s, r); return null; }
    s.calls++; s.balance -= 1;
    return r;
  };
  const locked = async (stage) => {
    try {
      if (env.KV) { bump(1); const v = await env.KV.get(DERIVED_LOCK + stage + ":" + day, "json"); return !!(v && v.day === day && v.done); }
    } catch {}
    return false;
  };
  const finish = async (stage, payload) => {
    try {
      if (env.KV) { bump(1); await env.KV.put(DERIVED_LOCK + stage + ":" + day, JSON.stringify({ day, done: true, at, ...payload }), { expirationTtl: 60 * 60 * 48 }); }
    } catch {}
  };
  const put = async (key, val, ttl) => {
    try { if (env.KV) { bump(1); await env.KV.put(key, JSON.stringify(val), { expirationTtl: ttl }); } } catch {}
  };
  // 跑完了就把游标删掉：留着会让第二天误从中间开始（游标里带 day 也会挡住，但删掉最干净）
  const dropCursor = async (key) => {
    try { if (env.KV) { bump(1); await env.KV.delete(key); } } catch {}
  };
  // ⑤ 提为最高优先级（2026-11-21 审计）：以前它排在最后，SUBREQ_CAP=28 被签到(6)+前四段吃光，
  //    can(6) 永远过不了，叙事抽取从上线起一次没跑（lifeos_person=0）。现在它第一个跑，
  //    且有独立子请求账本 narrState —— 跑满自己的 NARRATIVE_SUBREQ_CAP 就让位给①-④，
  //    既保证「有额度花在交叉分析上」，又不会把其它派生段的预算全吞掉。
  const narrState = { subreq: 0 };
  // 与 canSpend 同口径，但子请求只查自己的账本：余额/perRun/墙上时间仍跟全局一致。
  // ignoreBalance：叙事段现在走 Workers AI / Radeon，不扣魔粒，魔搭余额不该再卡它。
  const narrCan = (need = 4, ignoreBalance = false) => {
    if (s.calls >= s.perRun) { s.cut = s.cut || "per_run"; return false; }
    if (!ignoreBalance && !(s.balance > s.reserve)) { s.cut = s.cut || "balance_floor"; return false; }
    if (narrState.subreq + need + TEARDOWN_RESERVE > NARRATIVE_SUBREQ_CAP) { s.cut = s.cut || "narrative_subrequest_cap"; return false; }
    if (Date.now() - s.t0 > (s.wall || DRAIN_WALL_MS)) { s.cut = s.cut || "wall_clock"; return false; }
    return true;
  };
  const narrBump = (n = 1) => { narrState.subreq += n; bump(n); };

  // ⑤ 本人叙事 + 人物层：档案里竹笛命中 100 篇、赵鑫 58 篇，而 lifeos_person 0 行、小抄 0 条。
  //    「我和赵鑫在一起几年了」这类问题结构上就答不了，因为没有任何实体与起止日期。
  //    这一段也是唯一能把当天 250 粒真花出去的活：前四段实测只够 ~21 次。
  //    暴露面控制：只读 canonical 提纯层，只取关键词前后各 400/1000 字的窗口而非整篇，
  //    账单/微信原文按 digestSkipSql 排除（与白天摘要池同一份名单）。
  //    可信度控制：模型每条必须带一句 quote，且该 quote 要能在发出去的正文里逐字找到，
  //    找不到就整条丢弃——外部模型产条目回原文比对，是 2026-11-06 千问那次定下的铁律。
  //    入库一律 review_status='pending' + confidence='low'，人物标 candidate、事件标 draft：
  //    模型只做候选，绝不自动变成"已确认的事实"，转正得他自己点。
  if (env.DB && env.DB.prepare && narrCan(6, true) && !(await locked("narrative"))) {
    let idx = 0;
    try {
      narrBump(1);
      const c = env.KV ? await env.KV.get(NARR_CURSOR, "json") : null;
      idx = Math.max(0, Number((c && c.i) || 0));
    } catch {}
    if (idx >= NARRATIVE_TOPICS.length) {
      await finish("narrative", { topics: idx });
      out.stages.narrative = { topics_done: idx, total: NARRATIVE_TOPICS.length, complete: true };
    } else {
      const topic = NARRATIVE_TOPICS[idx];
      let docs = [];
      try {
        narrBump(1);
        const r = await env.DB.prepare(
          "SELECT doc_id, title, category, substr(content, max(instr(content, ?1) - 400, 1), 1400) body FROM documents " +
          "WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND quality_state IN ('verified','canonical') AND " + digestSkipSql() + " " +
          "AND content LIKE ?1 ORDER BY " + NARRATIVE_SOURCE_PRIORITY_SQL + ", updated DESC LIMIT 2"
        ).bind("%" + topic + "%").all();
        docs = (r && r.results) || [];
      } catch {}
      const st = { topic, cursor: idx + 1, docs: docs.length, raw: 0, dropped: 0, persons: 0, events: 0, dup: 0, proposed: 0 };
      if (!docs.length) st.skipped = "no_source";
      else if (narrCan(4, true)) {
        st.entered = true; // 诊断：区分「预算判断挡住」和「模型链没出条目」
        // 2026-11-21 强制补跑实测：4 篇 × 1400 字 + 700 token 输出在魔搭免费档 40 秒必超时，
        // 叙事段 raw=0、人物层继续为 0，还触发 3 分钟冷却。这里砍到 4 篇 × 约 650 字 + 320 token，
        // 宁可每条候选短一点，也要先把「人物层从 0 长出候选」这条链路真正跑通。
        const merged = docs.map((d) =>
          "【" + (d.category || "") + " · " + (d.title || "") + "】\n" + String(d.body || "").slice(0, 500)
        ).join("\n---\n").slice(0, 1200);
        // 交替链：首选 Workers AI（实测 1.65s），失败/冷却就切 Radeon（13.8s）。
        // 两条都不扣魔粒，所以余额见底的夜里照样能长出人物/事件候选。
        let res = null, lastFail = null;
        for (const pin of NARRATIVE_MODEL_CHAIN) {
          if (!narrCan(4, true)) { st.capped = true; break; }
          // 直调 doCall：上层的 call() 只认魔搭返回，会把 Workers AI / Radeon 的结果吞成 null。
          const r = await doCall({
            messages: [
              { role: "system", content: NARRATIVE_SYSTEM },
              { role: "user", content: "主题：" + topic + "\n\n" + merged }
            ],
            maxTokens: 700, temperature: 0, pinProvider: pin
          });
          if (r && r.ok && r.text) {
            res = r; st.model = pin;
            // 诊断用：只留 120 字符判断模型有没有按 JSON 输出，不进业务表。
            st.reply_head = String(r.text).trim().slice(0, 120);
            break;
          }
          lastFail = r;
        }
        if (!res && lastFail) st.fail = lastFail.code || "no_narrative_model";
        if (res) {
          const rawItems = parseJsonArray(res.text) || [];
          const items = verifyNarrativeItems(rawItems, docs);
          st.raw = rawItems.length;
          st.dropped = Math.max(0, rawItems.length - items.length);
          // P1-9 事件标题归一查重表：老逻辑只比 title 全等，模型换个动词
          // （获得/认证/认定）同一件事就连进三条草稿（Owner 点名教师资格证三连）。
          // 每个主题段拉一次现有标题，写前比 normalizeEventTitle 指纹。
          const titleNorm = new Set();
          try {
            narrBump(1);
            const ex0 = await env.DB.prepare(
              "SELECT title FROM lifeos_event WHERE COALESCE(deleted_at,'')=''"
            ).all();
            for (const t0 of ((ex0 && ex0.results) || [])) titleNorm.add(normalizeEventTitle(t0.title));
          } catch {}
          for (const it of items.slice(0, 6)) {
            if (!narrCan(4, true)) { st.capped = true; break; }
            // P1-9 人名/标题质量门禁统一在 verifyNarrativeItems（daily-batch）执行——
            // 代词通名冒充人名、问句客套当事件标题的条目在那里就被丢弃，不重复计。
            const hash = await shaHex(it.kind + "|" + (it.name || it.title) + "|" + it.doc_id);
            // P1-9：主题词只进 evidence 供溯源，不再泄漏进用户可见的 category 标签。
            const evObj = { doc_id: it.doc_id, title: it.doc_title, category: it.doc_category, quote: it.quote };
            if (it.kind === "event") evObj.topic = topic;
            const evidence = JSON.stringify([evObj]);
            try {
              if (it.kind === "person") {
                narrBump(1);
                const ex = await env.DB.prepare(
                  "SELECT per_id FROM lifeos_person WHERE canonical_name=?1 AND COALESCE(deleted_at,'')='' LIMIT 1"
                ).bind(it.name).first();
                if (ex) { st.dup++; continue; }
                narrBump(1);
                await env.DB.prepare(
                  "INSERT INTO lifeos_person (per_id, canonical_name, display_name, aliases_json, relation, first_seen, " +
                  "provenance, confidence, status, review_status, evidence_json, content_hash, created_at, updated_at) " +
                  "VALUES (?1,?2,?2,'[]',?3,?4,'夜间叙事抽取（AI）','low','candidate','pending',?5,?6,?7,?7)"
                ).bind("PER-" + hash.slice(0, 12), it.name, it.relation || null, it.date || null, evidence, hash, at).run();
                st.persons++;
              } else {
                narrBump(1);
                // P1-9：指纹查重（含同批内防重），替代只比 title 全等的老逻辑
                const fp = normalizeEventTitle(it.title);
                if (fp && titleNorm.has(fp)) { st.dup++; continue; }
                const ex = await env.DB.prepare(
                  "SELECT event_id FROM lifeos_event WHERE title=?1 AND COALESCE(deleted_at,'')='' LIMIT 1"
                ).bind(it.title).first();
                if (ex) { st.dup++; continue; }
                if (fp) titleNorm.add(fp);
                const prec = it.date.length === 10 ? "day" : it.date.length === 7 ? "month" : it.date.length === 4 ? "year" : null;
                narrBump(1);
                await env.DB.prepare(
                  "INSERT INTO lifeos_event (event_id, title, date, date_precision, category, notes, status, provenance, " +
                  "confidence, source_ref, review_status, evidence_json, content_hash, created_at, updated_at) " +
                  "VALUES (?1,?2,?3,?4,?5,?6,'draft','夜间叙事抽取（AI）','low',?7,'pending',?8,?9,?10,?10)"
                ).bind("EVT-NIGHT-" + hash.slice(0, 12), it.title, it.date || null, prec,
                  // P1-9：category 不再拼搜索主题词——"夜间叙事·疫情" 这种把管线内部
                  // 取文关键词泄漏成用户可见标签（Owner 问"2016 有疫情吗"即此）。
                  // 主题只存 evidence_json.topic 供溯源；provenance 列已标明管线来源。
                  "夜间叙事", it.note || it.quote, it.doc_id, evidence, hash, at).run();
                st.events++;
              }
              // 关系事实同时投一份进 pinned_proposal：那里已经有他习惯的「采纳 / 驳回」按钮，
              // 不必为这批候选另造一套审批界面。红线不变——模型只做候选，进的是 pending 池，
              // 绝不写 pinned_facts、绝不自动生效。
              if (it.kind === "person" && it.relation) {
                const pv = "档案里记着 " + it.name + " 与你是「" + it.relation + "」关系（出处：" + (it.doc_title || "提纯层") + "）";
                if (!junkVerdict(pv)) {
                  try {
                    narrBump(1);
                    const seen = await env.DB.prepare("SELECT id FROM pinned_proposal WHERE value=?1 LIMIT 1").bind(pv).first();
                    if (!seen) {
                      narrBump(1);
                      await env.DB.prepare(
                        "INSERT INTO pinned_proposal (fact_key, value, evidence_json, sources, status, created_at) " +
                        "VALUES (?1,?2,?3,?4,'pending',?5)"
                      ).bind(it.name + "|关系", pv,
                        JSON.stringify([{ doc_id: it.doc_id, title: it.doc_title, category: it.doc_category, quote: it.quote }]),
                        1, at).run();
                      st.proposed++;
                    }
                  } catch {}
                }
              }
            } catch {}
          }
          out.marked += st.persons + st.events + st.proposed;
        }
      }
      // 游标无论有没有产出都要前进，否则会永远卡在第 0 个主题上白烧魔粒
      try {
        narrBump(1);
        if (env.KV) await env.KV.put(NARR_CURSOR, JSON.stringify({ i: idx + 1, at, topic }), { expirationTtl: 60 * 60 * 72 });
      } catch {}
      if (idx + 1 >= NARRATIVE_TOPICS.length) await finish("narrative", { topics: NARRATIVE_TOPICS.length });
      out.stages.narrative = st;
    }
  }
  // ① 还没预检的候选事实：与白天 jobProposalAudit 同一提示词、同一判分口径，只写 audit_json。
  //    夜里新抽出来的候选（放宽标题规则后 proposals 重新有活）就在这里被就地预检，不用等到明天。
  const tried = new Set();
  let audited = 0, auditScanned = 0;
  let byRule = 0;
  while (env.DB && env.DB.prepare && can(4)) {
    let rows = [];
    try {
      bump(1);
      const r = await env.DB.prepare(
        "SELECT id, fact_key, value, sources, evidence_json FROM pinned_proposal " +
        "WHERE status='pending' AND audit_json IS NULL ORDER BY id ASC LIMIT 10"
      ).all();
      rows = ((r && r.results) || []).filter((p) => !tried.has(p.id));
    } catch { break; }
    if (!rows.length) break;
    auditScanned += rows.length;
    for (const p of rows) {
      tried.add(p.id);
      if (!can(4)) break;
      // 结构上就能判死的先判掉，一粒魔搭都不烧（与白天 jobProposalAudit 同一口径）
      const j0 = junkVerdict(p.value);
      if (j0) {
        try {
          bump(1);
          await env.DB.prepare("UPDATE pinned_proposal SET audit_json=?1 WHERE id=?2 AND status='pending' AND audit_json IS NULL")
            .bind(JSON.stringify(Object.assign({}, j0, { at, by: "rule" })), p.id).run();
          audited++; out.marked++; byRule++;
        } catch {}
        continue;
      }
      let srcs = [];
      try { const j = JSON.parse(String(p.evidence_json || "[]")); if (Array.isArray(j)) srcs = j; } catch {}
      const r = await call({ messages: [
        { role: "system", content: AUDIT_SYSTEM },
        { role: "user", content: JSON.stringify({
          候选事实: String(p.value || "").slice(0, 120),
          问法别名: String(p.fact_key || "").slice(0, 120),
          对照来源数: Number(p.sources || 0),
          来源: srcs.slice(0, 4).map((x) => ({ 类别: x.category || "", 标题: String(x.title || "").slice(0, 60) }))
        }) }
      ], maxTokens: 120, temperature: 0 });
      if (!r) break;
      const v = auditVerdictFrom(r.text);
      if (!v) continue;   // 判不出来就不写，那条留给下一轮
      try {
        bump(1);
        await env.DB.prepare("UPDATE pinned_proposal SET audit_json=?1 WHERE id=?2 AND status='pending' AND audit_json IS NULL")
          .bind(JSON.stringify({ ...v, at }), p.id).run();
        audited++; out.marked++;
      } catch {}
    }
    if (out.halted) break;
  }
  if (auditScanned || audited) out.stages.audit = { scanned: auditScanned, audited, by_rule: byRule };
  if (out.halted) return out;

  // ② 小抄体检：19 条 active 事实里实测有重复（两条生日）、别名撞车（两条都占"工作|职业"）、
  //    还有一次性细节（合同乙方/代理人）和单次行程（杭州两日游）混在里面。
  //    只产出建议写 KV，绝不动 pinned_facts —— 下架/合并都得他自己点。
  if (can(2) && !(await locked("fact-health")) && can(4)) {
    let facts = [];
    try {
      bump(1);
      const r = await env.DB.prepare("SELECT fact_key, substr(value,1,120) value FROM pinned_facts WHERE active=1 ORDER BY confirmed_at LIMIT 60").all();
      facts = (r && r.results) || [];
    } catch {}
    if (facts.length) {
      const keys = new Set(facts.map((f) => String(f.fact_key || "")));
      const findings = [];
      let complete = true;
      // 一块 6 条，不是一块 19 条。证据：15:20 摘要段（maxTokens 60）7.9 秒返回成功，
      // 15:30 起体检段（一次发 19 条、要 700 token）连续 15s/40s/40s 超时。
      // 同一个模型、同一个晚上，差别只在输出规模——所以这是我们的参数问题，不是上游死了。
      for (let i = 0; i < facts.length; i += FACT_HEALTH_CHUNK) {
        if (!can(4)) { complete = false; break; }
        const chunk = facts.slice(i, i + FACT_HEALTH_CHUNK);
        const r = await call({ messages: [
          { role: "system", content: FACT_HEALTH_SYSTEM },
          { role: "user", content: JSON.stringify(chunk.map((f) => ({ key: String(f.fact_key || "").slice(0, 80), value: String(f.value || "").slice(0, 120) }))) }
        ], maxTokens: 320, temperature: 0 });
        if (!r) { complete = false; break; }
        for (const x of parseJsonArray(r.text)) {
          const key = String((x && x.key) || "");
          const issue = String((x && x.issue) || "");
          // key 必须是真挂着的那条、issue 必须是五种之一：模型自造的一律丢弃
          if (!keys.has(key) || !["duplicate", "conflict", "stale", "not_pinned", "ok"].includes(issue)) continue;
          findings.push({ key, issue, why: String(x.why || "").replace(/\s+/g, " ").slice(0, 40), merge_to: String(x.merge_to || "").slice(0, 80) });
        }
      }
      if (findings.length) await put("dq:fact-health:" + day, { at, n: facts.length, findings }, 60 * 60 * 24 * 30);
      if (complete) await finish("fact-health", { n: facts.length, findings: findings.length });
      out.stages.fact_health = { scanned: facts.length, findings: findings.length, complete };
    }
    if (out.halted) return out;
  }

  // ③ 候选归并建议：436 条 pending 他一条条点根本点不完，而里面确实有重复。
  //    分两档（2026-11-19 实测后定的口径）：
  //      甲档 正文完全同文 → 确定性可判，0 次模型直接给"留哪条"的建议；
  //      乙档 别名相同**且**正文有 4 字共同串 → 疑似同一件事的不同说法，才花魔粒问模型。
  //    为什么不能只按别名聚簇：实测光按别名能聚出 65 簇 258 条，但"职业"那簇 25 条里装的是
  //    "匡晓亮是声乐高级教师"和"于娜负责学员手册"这种毫不相干的事，问模型只会白烧粒。
  //    只写 KV 建议，绝不改 pinned_proposal.status。跑不完就记下已完成的簇，下一轮接着跑。
  if (can(2) && !(await locked("prop-merge")) && can(4)) {
    let props = [];
    try {
      bump(1);
      const r = await env.DB.prepare("SELECT id, fact_key, substr(value,1,90) value, audit_json FROM pinned_proposal WHERE status='pending' ORDER BY id LIMIT 600").all();
      props = (r && r.results) || [];
    } catch {}
    if (props.length) {
      let prev = {};
      try { bump(1); prev = (await env.KV.get("dq:prop-merge:" + day, "json")) || {}; } catch {}
      const groups = Array.isArray(prev.groups) ? prev.groups : [];
      const doneSigs = new Set(Array.isArray(prev.sigs) ? prev.sigs : []);
      const usedIds = new Set();

      // 甲档：正文完全同文的重复——确定性可判，不花一次模型，直接给建议。
      const exact = new Map();
      for (const p of props) {
        const k = normValue(p.value);
        if (!k) continue;
        if (!exact.has(k)) exact.set(k, []);
        exact.get(k).push(p);
      }
      let exactGroups = 0, exactRows = 0;
      for (const [, arr] of exact) {
        if (arr.length < 2) continue;
        const ids = arr.map((p) => p.id);
        for (const id of ids) usedIds.add(id);
        groups.push({ token: "同文", ids, keep: keepOf(arr), why: "正文完全相同", auto: true });
        exactGroups++; exactRows += ids.length;
      }

      // 乙档：别名相同**且**正文有 4 字共同串——疑似同一件事的不同说法，这才值得花魔粒问模型。
      const byAlias = new Map();
      for (const p of props) {
        if (usedIds.has(p.id)) continue;
        const aliases = String(p.fact_key || "").split("|").map((x) => x.trim()).filter((x) => x.length >= 2 && x.length <= 12);
        for (const a of aliases) {
          if (!byAlias.has(a)) byAlias.set(a, []);
          byAlias.get(a).push(p);
        }
      }
      const ordered = [...byAlias.entries()].filter(([, arr]) => arr.length >= 2).sort((a, b) => b[1].length - a[1].length);
      const clusters = [];
      for (const [token, arr] of ordered) {
        const members = arr.filter((p) => !usedIds.has(p.id)).map((p) => ({ p, g: grams4(p.value) }));
        if (members.length < 2) continue;
        const taken = new Set();
        for (let i = 0; i < members.length; i++) {
          if (taken.has(i)) continue;
          const comp = [i]; taken.add(i);
          for (let j = i + 1; j < members.length; j++) {
            if (taken.has(j)) continue;
            if (comp.some((k) => sharesGram(members[k].g, members[j].g))) { comp.push(j); taken.add(j); }
          }
          if (comp.length < 2) continue;
          const items = comp.map((k) => members[k].p).slice(0, 25);
          for (const p of items) usedIds.add(p.id);
          clusters.push({ token, items, sig: items.map((p) => p.id).join(",") });
        }
      }
      let complete = true, used = 0;
      for (const c of clusters) {
        if (doneSigs.has(c.sig)) continue;
        if (!can(4)) { complete = false; break; }
        const payload = c.items.map((p) => {
          let verdict = "";
          try { verdict = String((JSON.parse(String(p.audit_json || "{}")) || {}).verdict || ""); } catch {}
          return { id: p.id, key: String(p.fact_key || "").slice(0, 60), value: String(p.value || "").slice(0, 80), verdict };
        });
        const ids = new Set(payload.map((x) => x.id));
        const r = await call({ messages: [
          { role: "system", content: MERGE_SYSTEM },
          { role: "user", content: JSON.stringify(payload) }
        ], maxTokens: 600, temperature: 0 });
        if (!r) { complete = false; break; }
        for (const g of parseJsonArray(r.text)) {
          const list = (Array.isArray(g && g.ids) ? g.ids : []).map(Number).filter((x) => ids.has(x));
          const keep = Number(g && g.keep);
          if (list.length < 2 || !ids.has(keep)) continue;   // 编造的 id 一律丢弃
          groups.push({ token: c.token, ids: list, keep, why: String(g.why || "").replace(/\s+/g, " ").slice(0, 40) });
        }
        doneSigs.add(c.sig); used++;
      }
      await put("dq:prop-merge:" + day, { at, scanned: props.length, exact_groups: exactGroups, clusters: clusters.length, sigs: [...doneSigs], groups }, 60 * 60 * 24 * 30);
      if (complete) await finish("prop-merge", { clusters: clusters.length, groups: groups.length });
      out.stages.prop_merge = { scanned: props.length, exact_groups: exactGroups, exact_rows: exactRows, clusters: clusters.length, done: doneSigs.size, groups: groups.length, used, complete };
    }
    if (out.halted) return out;
  }

  // ④ 意图复核·魔搭对照：同一套 20 条活体样本，白天用免费链跑一遍，夜里用魔搭再跑一遍。
  //    两个准确率摆在一起才能回答"魔搭到底能不能当主力"，而不是只看它花了几粒。
  //    必须绕开 intent:v9 缓存，否则拿到的是白天别的模型的结论，等于没跑。
  if (can(2) && !(await locked("intent")) && can(4)) {
    const noKv = Object.create(env || {});
    noKv.KV = null;
    const total = INTENT_SAMPLES.length;
    // 游标必须落盘。2026-11-20 审出来的饿死 bug：这段以前每轮都从第 0 条重跑，
    // 而日锁要求"单轮跑完 20 条"才落——20 条 × ≈3 子请求 ≈ 60，远超 SUBREQ_CAP 28，
    // 于是每轮只能测 ~9 条、lock 永远拿不到、下一轮再从第 0 条开始。
    // 后果有两层：这一段的准确率永远是同一批前 9 条的数（假完整），
    // 而且排在它后面的第五段「本人叙事」被彻底饿死，一次都没跑过（实测 lifeos_person 0 行）。
    let startAt = 0, tested = 0, hit = 0, modelN = 0, complete = true, ranThisRound = 0;
    const miss = [];
    try {
      bump(1);
      const c = env.KV ? await env.KV.get(INTENT_CURSOR, "json") : null;
      if (c && c.day === day) {
        startAt = Math.max(0, Math.min(total, Number(c.i) || 0));
        tested = Number(c.tested) || 0; hit = Number(c.hit) || 0;
        modelN = Number(c.model_n) || 0;
        if (Array.isArray(c.miss)) miss.push(...c.miss);
      }
    } catch {}
    const adapter = async (_e, body) => {
      const r = await doCall(body);
      if (!isMs(r)) { out.halted = true; noteNotMs(s, r); return r; }
      s.calls++; s.balance -= 1; modelN++;
      return r;
    };
    for (const smp of INTENT_SAMPLES.slice(startAt)) {
      if (!can(4)) { complete = false; break; }
      const c = await classifyIntent(noKv, smp.t, { callModel: adapter, force: true });
      if (out.halted) { complete = false; break; }
      ranThisRound++; tested++;
      const okIntent = c && c.intent === smp.want;
      const okKind = !smp.kind || (c && c.record_kind === smp.kind) || smp.want !== "record";
      if (okIntent && okKind) hit++;
      else if (miss.length < 10) miss.push({ t: smp.t, want: smp.want + (smp.kind ? "/" + smp.kind : ""), got: (c && c.intent) + (c && c.record_kind ? "/" + c.record_kind : ""), src: c && c.source });
    }
    const acc = tested ? Math.round((hit / tested) * 100) : 0;
    startAt += ranThisRound;
    // 游标每轮都要写：不写完就退出去，下一轮接着跑，而不是从头再烧一遍同样的样本。
    if (!complete) await put(INTENT_CURSOR, { day, i: startAt, tested, hit, model_n: modelN, miss: miss.slice(0, 10) }, 60 * 60 * 24);
    else await dropCursor(INTENT_CURSOR);
    if (tested) await put("dq:intent-ms:" + day, { at, acc, n: tested, hit, model_n: modelN, total, complete, miss: miss.slice(0, 10) }, 60 * 60 * 24 * 30);
    if (complete && tested >= total) await finish("intent", { acc, n: tested });
    // from_cursor 让台账说清"这轮的 9 条是第 10–18 条，不是又测了一遍前 9 条"
    out.stages.intent_ms = { acc, tested, total, model_n: modelN, complete, from_cursor: startAt - ranThisRound, ran: ranThisRound };
  }

  // ⑤b P0-B 回忆通读式咀嚼：每轮取 1 片未嚼的 L0 原文全文送模型，逐片推进到 100% 覆盖。
  //    放在所有核心派生段之后、用 narrState 的独立子请求账本（不扣魔粒），
  //    这样预算紧张的轮次核心段先跑够，通读只用剩余额度，绝不饿死意图段/体检段
  //    （测试④"样本游标跨轮"对子请求数极敏感，插在它之前会把它卡在 0/20）。
  //    chunk 的 pending→done 自带游标，重启/换日从第一片 pending 继续，天然幂等；
  //    表不存在（migration 未上线）时整段静默跳过，不影响生产其它功能。
  if (env.DB && env.DB.prepare && !out.halted && narrCan(4, true) && can(4)) {
    let chunk = null;
    try {
      bump(1);
      const cr = await env.DB.prepare(
        "SELECT chunk_id, doc_id, batch_id, seq, char_start, char_end, body FROM lifeos_memoir_chunk " +
        "WHERE status='pending' ORDER BY doc_id, seq LIMIT 1"
      ).all();
      chunk = ((cr && cr.results) || [])[0] || null;
    } catch {}
    if (chunk) {
      const cst = await chewMemoirChunk(env, chunk, { doCall, shaHex, at, chain: NARRATIVE_MODEL_CHAIN });
      narrBump(6); // 一片最多 2 次模型调用 + 至多 8 条入库，按 6 计量保守封顶
      out.marked += cst.persons + cst.events;
      out.stages.memoir_chunk = cst;
    } else {
      out.stages.memoir_chunk = { pool: 0, note: "无 pending 片（未建表或已啃完）" };
    }
  }

  return out;
}

// 花完：北京 21:00 之后才允许（2026-11-19 Owner 拍板，从 22:00 提前一小时）。
// 当天签到未成功就不花（避免用存量长期魔粒破坏"当天花完"口径）。
// 每次最多 spendPerRun 次（默认 30），但**子请求天花板通常先到**（见 SUBREQ_CAP），
// 靠 */10 cron 反复触发，直到余额 <= reserve 为止。
// 强制度只走魔搭：prefer=modelscope-free + freeOnly，且结果失败就停，不滑到别的模型。
export async function spendRemainder(env, now = Date.now(), opts = {}) {
  const hour = new Date(now + 8 * 3600 * 1000).getUTCHours();
  const day = beijingDate(now);
  // 2026-11-21 修：以前的门禁是 hour<21 就跳，可 cron 侧窗口写的是 21:00–06:00（含跨零点）。
  // 结果北京 00:00–05:59 每一轮都被这里弹回 before_21、连台账都不写——夜里后半个窗口是死代码，
  // 摘要池掏空后本该跑的派生段（含唯一写 lifeos_person 的叙事段⑤）永远够不着。
  // 改成回绕判定：21–23 与 0–5 都放行，与 index.js cron ④ 的 bjHour>=21||bjHour<6 同口径。
  const inNight = hour >= 21 || hour < 6;
  if (!inNight && !opts.forceHour) return { ok: true, skipped: "before_21", day, calls: 0, spent: 0 };
  if (!opts.force) {
    const check = await checkin(env, now);
    if (!check.ok) {
      // 这条以前直接 return、不写台账：于是"整晚一粒没花"在账面上彻底隐形，
      // 只能看到"没有行"，看不出是没花还是没跑。2026-11-21 复盘昨晚就是这样断档 6 小时。
      // before_21 仍然不写（那是设计外的时段，写了每天白多一百行）。
      const out = { ok: true, skipped: "checkin_failed", day, code: check.code, calls: 0, spent: 0 };
      await writeSpendRow(env, day, now, out);
      return out;
    }
  }

  const perRun = Math.max(1, Math.min(30, Number(opts.spendPerRun) || 30));
  const reserve = Math.max(0, Number(opts.reserve) || 2);
  const cap = Math.max(6, Number(opts.subreqCap) || SUBREQ_CAP);
  let balance = opts.balance !== undefined ? Number(opts.balance) : await readBalance(env);
  const before = balance;
  if (balance === null) {
    const out = { ok: false, code: "balance_unavailable", day, calls: 0, spent: 0 };
    await writeSpendRow(env, day, now, out);
    return out;
  }
  const s = spendState(balance, perRun, reserve, cap);
  // 单轮墙上预算做成可注入：否则测试要在CI里真等五分钟才能验到「到点收手」这一条。
  s.wall = Number(opts.wallMs) > 0 ? Number(opts.wallMs) : DRAIN_WALL_MS;
  const bump = (n = 1) => { s.subreq += n; };
  if (!opts.force) bump(6);            // 签到那一串：KV 日键 + 账单读 + 可能的 login + 再读账单 + 写 KV + 一行台账
  if (opts.balance === undefined) bump(1);   // 官方余额接口

  const doCall = async (body) => {
    // 钉死魔搭：这一轮的花费只准记在魔粒上。以前用 prefer，魔搭一排到后面就
    // 静默改烧 workersai/radeon（2026-11-20 整晚：每轮 6 次全落在别的池子、300 粒没动）。
    // 两条路共用同一个 req，桩测试才能直接断言"确实钉住了"，而不是只改生产分支。
    // 夜间专用超时：白天批量那档用 15 秒（小提示词、量大、宁可快失败下一轮再来），
    // 夜里这几段提示词动辄四五千字，魔搭免费档是偏慢的那一类。
    // 2026-11-20 23:30 实测钉死魔搭后第一次真调用就是 `timeout / latency=15000`——
    // 正好卡在上限上，说明真实耗时被 15 秒截断了，不是模型挂了那么绝对。
    // 放宽到 40 秒：单轮仍受 SUBREQ_CAP 约束（最多约 9 次），最坏 9×40=360 秒，
    // 稳在 10 分钟节拍之内，不会跟下一轮叠在一起。
    const req = Object.assign({}, body, {
      maxTokens: body.maxTokens || 60, timeoutMs: body.timeoutMs || DRAIN_TIMEOUT_MS,
      // 默认仍钉死魔搭（花魔粒的活）；叙事段会显式传 NARRATIVE_MODEL_CHAIN 里的通道——
      // 那是实测出来的例外：魔搭做长抽取稳定超时，改由 Workers AI / Radeon 出结构化候选。
      pinProvider: body.pinProvider || "modelscope", freeOnly: true,
      task: body.pinProvider ? "narrative_extract" : "ms_quota_drain"
    });
    const r = opts.callModel ? await opts.callModel(req) : await callModel(env, req);
    accountCall(s, r);
    return r;
  };

  // 先捞还没摘要过的文档：花掉的魔粒换成一份有用的短摘要（和 jobDocDigest 同一套语义，
  // 用 ai_marker 去重，不会重复烧同一篇）。白天的 doc_digest 用别的模型跑过的会被这里的
  // ai_marker 过滤掉，所以这里只处理"还没人摘要"的，不跟正常批处理抢。
  // 明确排除微信/账单：那两类占全库 82% 体积，且 Owner 否掉了把它们发给魔搭的方案。
  let docs = [];
  try {
    if (env.DB && env.DB.prepare) {
      bump(1);
      const rows = await env.DB.prepare(
        "SELECT doc_id, title, substr(content,1,1800) body FROM documents " +
        "WHERE COALESCE(deleted_at,'')='' AND " + digestSkipSql() + " " +
        "AND doc_id NOT IN (SELECT doc_id FROM ai_marker WHERE kind='digest') " +
        "ORDER BY updated DESC LIMIT ?1"
      ).bind(perRun).all();
      docs = (rows && rows.results) || [];
    }
  } catch {}
  let marked = 0;
  let stages = {};
  let noWork = false;

  if (docs.length) {
    for (let i = 0; i < docs.length && canSpend(s, 4); i++) {
      const d = docs[i];
      const r = await doCall({ messages: [
        { role: "system", content: "用一句不超过 30 个字的中文概括这份档案在讲什么。只输出那句话，不要引号。" },
        { role: "user", content: ("标题：" + (d.title || "") + "\n" + String(d.body || "")).slice(0, 1600) }
      ], maxTokens: 60, temperature: 0.2 });
      if (!isMs(r)) { noteNotMs(s, r); break; }
      s.calls++;
      s.balance -= 1; // 该模型 1 魔粒/次（官方模型页与余额实测一致）
      const line = String(r.text || "").trim().replace(/^["'“”]+|["'“”]+$/g, "").slice(0, 80);
      if (line && env.KV) {
        try { bump(1); await env.KV.put("dq:digest:" + d.doc_id, line, { expirationTtl: 60 * 60 * 24 * 365 }); } catch {}
      }
      if (env.DB && env.DB.prepare) {
        try {
          bump(1);
          await env.DB.prepare("INSERT OR IGNORE INTO ai_marker (doc_id, kind, created_at) VALUES (?1,'digest',?2)")
            .bind(d.doc_id, new Date(now).toISOString()).run();
          marked++;
        } catch {}
      }
    }
    stages.digest = { pool: docs.length, made: marked };
  } else {
    // 摘要池空了（2026-11-19 起天天如此）：改跑只含已派生数据的四段活。
    // 这里**不再**有"用一句话说明榨干额度的意义"那种固定句——对档案库零收益，纯烧粒。
    const d = await drainDerived(env, now, day, { doCall, bump, s });
    marked = d.marked;
    stages = d.stages;
    // 魔搭长抽取不行，但短摘要实测 7.8s 成功（2026-11-21 九通道压测）。
    // 摘要池空了也别让魔粒空转过期：给最近几篇 canonical 文档补一句"关键事实"。
    // P0-C（2026-11-22）：以前这句只写 KV 就丢（"嚼了没咽下去"），现在同时投一份进
    // pinned_proposal(pending)——进档案、可被检索/问答引用、能被他点采纳或驳回。
    // 红线：fact_key 带 doc_id 去重（同一份文档只提一次），status=pending 绝不自动生效，
    // evidence_json 记 doc_id/title 让出处可回溯，垃圾短句走 junkVerdict 先筛。
    let microMade = 0, microPool = 0, microProposed = 0;
    if (env.DB && env.DB.prepare && canSpend(s, 4)) {
      try {
        bump(1);
        const rr = await env.DB.prepare(
          "SELECT doc_id, title, substr(content,1,1400) body FROM documents " +
          "WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND quality_state IN ('verified','canonical') AND " + digestSkipSql() + " " +
          "ORDER BY updated DESC LIMIT 3"
        ).all();
        const pool = (rr && rr.results) || [];
        microPool = pool.length;
        for (const x of pool) {
          if (!canSpend(s, 4)) { s.cut = s.cut || "subrequest_cap"; break; }
          const r = await doCall({ messages: [
            { role: "system", content: "只输出一句不超过 30 个字的中文关键事实，不要引号、不要解释。" },
            { role: "user", content: ("标题：" + (x.title || "") + "\n" + String(x.body || "")).slice(0, 1600) }
          ], maxTokens: 60, temperature: 0 });
          if (!isMs(r)) { noteNotMs(s, r); break; }
          s.calls++; s.balance -= 1;
          const line = String(r.text || "").trim().replace(/^["'“”]+|["'“”]+$/g, "").slice(0, 80);
          if (line && env.KV) { try { bump(1); await env.KV.put("dq:ms:micro:" + day + ":" + x.doc_id, line, { expirationTtl: 604800 }); microMade++; } catch {} }
          // P0-C：咽回档案。摘要是模型概括、不是逐字 quote，所以只进 pending 候选池，
          // 由本人在确认卡上拍板；evidence 带 doc_id/title 保证可回溯来源。
          if (line && env.DB && env.DB.prepare && !junkVerdict(line)) {
            const key = "digest|" + x.doc_id;
            try {
              bump(1);
              const seen = await env.DB.prepare(
                "SELECT id FROM pinned_proposal WHERE fact_key=?1 LIMIT 1"
              ).bind(key).first();
              if (!seen) {
                bump(1);
                const ev = JSON.stringify([{ doc_id: x.doc_id, title: x.title || "", source: "micro_digest", line }]);
                await env.DB.prepare(
                  "INSERT INTO pinned_proposal (fact_key, value, evidence_json, sources, status, created_at) " +
                  "VALUES (?1,?2,?3,1,'pending',?4)"
                ).bind(key, line, ev, new Date(now).toISOString()).run();
                microProposed++;
              }
            } catch {}
          }
        }
      } catch {}
    }
    if (microPool) stages.micro_digest = { pool: microPool, made: microMade, proposed: microProposed };
    noWork = !d.halted && s.calls === 0;
  }
  if (opts.balance === undefined) bump(1);
  const after = opts.balance !== undefined ? s.balance : (await readBalance(env));
  const out = {
    ok: true, day, calls: s.calls, marked, per_run: perRun,
    spent: Number.isFinite(after) ? before - after : before - s.balance,
    balance_before: before, balance_after: after,
    subreq: s.subreq, cut: s.cut, stages, no_work: noWork, fail: s.fail,
    wall_ms: Date.now() - s.t0
  };
  // calls=0 也记一行：那正是"余额已见底/已花干净/没活可干"的证据，不该在台账上隐形。
  await writeSpendRow(env, day, now, out);
  return out;
}
