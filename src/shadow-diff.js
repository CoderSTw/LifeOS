// 影子测试（P2-B）：新旧双管线在同一份语料上的只读对比。
//
// 为什么要它（Owner 拍板「免费模型都用不完，新旧双管线一起跑」）：
// P1-9 一次性改了生成端六处（junkVerdict 六类新规则、人名门禁、别名去重、事件指纹、
// 提示词两条规矩、category 标签不泄漏）。这些都是"拦"，拦对了是收益，拦错了是丢掉真事实。
// 没有对比就只能靠拍脑袋相信"质量变好了"——所以夜里低峰用免费额度回放历史语料，
// 把「旧管线会放行什么」和「新管线会拦掉什么」逐条摆出来。
//
// 三条硬口径（Owner 已定，任何改动都要 Owner 重新拍板）：
//   ① 只读：产出只写 lifeos_shadow_run，**绝不**写 pinned_proposal / lifeos_person /
//      lifeos_event / documents。影子跑错一千次也不能污染生产档案。
//   ② 真实流量不双跑：只回放历史语料（不是当场对话），避免用户等待翻倍与双写风险。
//   ③ freeOnly 硬口径 + KV 独立封顶 dq:shadow 80 次/天：**force 也不能绕过封顶**——
//      封顶是 Owner 定的成本红线，不是调度便利。
//
// 对比方法（关键：闸口差异与模型随机性要分开）：
//   · 事实链：同一篇文档跑两次模型（旧提示词 / 生产现行提示词）。
//     caught（净拦截）= 同一份**旧提示词输出**分别过旧四条闸口 vs 新全量闸口的差集——
//     差额纯粹由闸口造成，不受模型随机性干扰；提示词差异只体现在 kept 两列的总量对比。
//   · 叙事链：同一篇文档跑一次模型（生产现行提示词），同一份输出过两代闸口，同一口径。
import { callModel } from "./model-router.js";
import { PROPOSE_SYSTEM, junkVerdict, verifyNarrativeItems, NARRATIVE_SYSTEM, coreToken } from "./daily-batch.js";

// KV 封顶：一天最多 80 次模型调用（Owner 定）。按天 key，26 小时过期自动归零。
export const SHADOW_DAILY_CAP = 80;
export const SHADOW_WINDOW = [1, 5];        // 北京时间 01:00–05:00（左闭右开，Owner 定）
export const SHADOW_TICK_MINUTE = 20;       // 每 20 分钟一班 → 4 小时 12 班 × 3 次 = 36 次/天，远低于封顶
const PER_ROUND_CALLS = 3;                  // 一轮固定 3 次：事实旧提示词 + 事实新提示词 + 叙事

// —————————————————— 旧管线冻结快照（P1-9 之前，git df44187^ 逐字抄录）
// 只作对比基线使用，**禁止**被生产代码引用。历史版本一旦被"顺手升级"，影子就失去意义。
// tests/shadow-diff.test.mjs 会用 Owner 点名的真实垃圾把这份快照的行为钉死。
export const OLD_PROPOSE_SYSTEM = [
  "你在从一个人的中文档案里抽取「确定、简短、可被别人核对」的事实。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"key":"这个事实的别名，用|分隔2~4个，如 母亲|妈妈|我妈","value":"一句话事实，≤40字，有具体时间/人名就保留","person":"涉及的具体人名，没有就空串"}',
  "只抽这段明确写到的；不推测、不合并、不抽观点/情绪/计划。没有可抽的就返回 []。"
].join("\n");

// 旧 junkVerdict 四条（纯编号 / 纯时间范围 / 纯行政区划 / 网名人设），逐字冻结。
export function oldJunkVerdict(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const bare = raw.replace(/[\s\-_/.,:;、，。：（）()\[\]【】~～—–至到第页]/g, "");
  const digits = (bare.match(/\d/g) || []).length;
  const cjk = (bare.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (digits >= 6 && cjk === 0) return { verdict: "drop", score: 5, why: "纯编号，不是事实" };
  const D = "(?:(?:19|20)\\d{2}(?:\\s*[-/.年]\\s*\\d{1,2})?(?:\\s*[-/.月]\\s*\\d{1,2})?\\s*[日号]?)";
  const RANGE = new RegExp(
    "^(?:(?:邮件|照片|截图|记录|聊天|文件夹)?\\s*)?" + D +
    "\\s*[~～\\-—–至到]+\\s*(?:" + D + "|至今|现在?)" +
    "\\s*(?:共\\s*\\d+\\s*[封条张次页]?|更新|活跃|发布|归档)?\\s*$"
  );
  if (RANGE.test(raw)) return { verdict: "drop", score: 5, why: "纯时间范围，不是事实" };
  if (raw.length <= 10 && /^(全国|全省)?[\u4e00-\u9fa5]{1,6}(省|市|区|县|镇|乡|村)$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "纯地名，不是事实" };
  }
  if (/^[\u4e00-\u9fa5A-Za-z0-9_]{1,8}(真实)?(19|20)?\d{2}\s*年(份?)?$/.test(raw)
    || /^[\u4e00-\u9fa5A-Za-z0-9_]{1,8}\d{1,3}\s*岁$/.test(raw)) {
    return { verdict: "drop", score: 10, why: "网名/人设，不是他的事实" };
  }
  return null;
}

// 旧闸口下的叙事校验（P1-9 之前）：只看 quote 能否逐字溯源，
// 不看人名是否荒唐（「女」「助理」照收）、标题是否垃圾（问句/客套照收）。
export function oldVerifyNarrative(items, docs) {
  const out = [];
  const bodies = (docs || []).map((d) => ({
    id: String(d.doc_id || ""), title: String(d.title || ""),
    category: String(d.category || ""), body: String(d.body || "")
  }));
  for (const it of Array.isArray(items) ? items : []) {
    const quote = String((it && it.quote) || "").replace(/\s+/g, " ").trim();
    const kind = it && it.kind === "person" ? "person" : (it && it.kind === "event" ? "event" : null);
    if (!kind || quote.length < 4) continue;
    const src = bodies.find((b) => String(b.body).replace(/\s+/g, " ").indexOf(quote) >= 0);
    if (!src) continue;
    if (kind === "person" && !String(it.name || "").trim()) continue;
    if (kind === "event" && !String(it.title || "").trim()) continue;
    out.push({
      kind, name: String(it.name || "").trim().slice(0, 40),
      relation: String(it.relation || "").trim().slice(0, 40),
      title: String(it.title || "").trim().slice(0, 80),
      date: String(it.date || "").trim(), quote: quote.slice(0, 300)
    });
  }
  return out;
}

function factId(value, key) { return String(value || "") + "||" + String(key || ""); }

// 旧事实闸口：value ≥4 字且不被旧四条判死（旧版没有别名去重、没有代词过滤）。
export function oldFactGate(items) {
  const kept = [];
  for (const f of Array.isArray(items) ? items : []) {
    const value = String((f && f.value) || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!value || value.length < 4) continue;
    if (oldJunkVerdict(value)) continue;
    const key = String((f && f.key) || "").trim().slice(0, 120) || value.slice(0, 12);
    kept.push({ value, key, id: factId(value, key) });
  }
  return kept;
}

// 新事实闸口：与生产 jobPinnedProposals 同口径（junkVerdict + 别名去重 + token 长度）。
export function newFactGate(items) {
  const kept = [];
  for (const f of Array.isArray(items) ? items : []) {
    const value = String((f && f.value) || "").trim().replace(/\s+/g, " ").slice(0, 80);
    if (!value || value.length < 4) continue;
    if (junkVerdict(value)) continue;
    const key0 = String((f && f.key) || "").trim().slice(0, 120) || value.slice(0, 12);
    const keySegs = [];
    for (const seg of key0.split("|")) {
      const s2 = seg.trim();
      if (s2 && !keySegs.includes(s2)) keySegs.push(s2);
    }
    const usefulSegs = keySegs.filter((s2) => !/^(我|你|他|她|它|对方|本人|男|女|这事|这个|那个)$/.test(s2));
    const key = (usefulSegs.length ? usefulSegs : keySegs).join("|") || value.slice(0, 12);
    const token = coreToken(value, (f && f.person) || "");
    if (!token || token.length < 2) continue;
    kept.push({ value, key, id: factId(value, key) });
  }
  return kept;
}

function narrId(x) { return [x.kind, x.name, x.title, x.quote].join("::"); }

// 「像真事实」的粗筛：只用来把疑似误杀排在前面给人看，不是判定。
// 真事实通常 10 字以上、含 6 个以上中文实词；被拦的垃圾多为短问句/客套/通名。
export function looksReal(value) {
  const v = String(value || "").trim();
  const cjk = (v.match(/[\u4e00-\u9fa5]/g) || []).length;
  return cjk >= 6 && v.length >= 10 && !/[？?]$/.test(v);
}

// 取回放语料：canonical、有正文（≥400 字）、按 doc_id 字典序稳定轮转。
// 游标是**数字偏移量**（KV dq:shadow:cursor），每轮前进 need 条；不足则从头补，
// 下一轮偏移量同步归小，环形覆盖全库，幂等、不需要 random。
async function pickCorpus(env, need) {
  let offset = 0;
  try { offset = Math.max(0, Number(env.KV ? await env.KV.get("dq:shadow:cursor") : 0) || 0); } catch { offset = 0; }
  const SQL = "SELECT doc_id, title, substr(content,1,2600) AS body FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND LENGTH(content)>=400 " +
    "ORDER BY doc_id LIMIT ?1 OFFSET ?2";
  let rows = await env.DB.prepare(SQL).bind(need, offset).all().then((r) => (r && r.results) || []).catch(() => []);
  let nextOffset = offset + rows.length;
  if (rows.length < need) {
    const head = await env.DB.prepare(SQL).bind(need - rows.length, 0).all().then((r) => (r && r.results) || []).catch(() => []);
    // 从头补的这批要排掉跟已有重叠的（理论上不重叠，防御一下）。
    const have = new Set(rows.map((x) => x.doc_id));
    const add = head.filter((x) => !have.has(x.doc_id));
    rows = rows.concat(add);
    nextOffset = add.length; // 下一轮从头之后继续
  }
  return { rows, nextOffset };
}

// 一轮影子：挑语料 → 事实链双提示词 + 叙事链单输出双闸口 → 只写 lifeos_shadow_run。
// opts.call 可注入假调用器（单测用）；opts.now 可注入时间（单测用）；force 仅供手动触发，
// 但绕不过日封顶（③）。
export async function runShadowRound(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const nowMs = Number(opts.now) || Date.now();
  const bj = new Date(nowMs + 8 * 3600 * 1000);
  const bjHour = bj.getUTCHours(), bjMin = bj.getUTCMinutes();
  const day = bj.toISOString().slice(0, 10);
  const force = opts.force === true;

  // 夜间窗口门禁：定时自动跑只在 01:00–05:00。force（管理端手动触发）可越过窗口跑**一班**核验，
  // 但**日封顶对 force 同样硬拦**——封顶是 Owner 定的成本红线，手动核验也不能烧穿当日额度。
  if (!force && !(bjHour >= SHADOW_WINDOW[0] && bjHour < SHADOW_WINDOW[1])) {
    return { ok: true, skipped: "out_of_window", bj_hour: bjHour };
  }
  // 每 20 分钟一班（force 跳过）；同一班重复进入直接返回，cron 每 10 分钟不会双跑。
  const hhmm = String(bjHour).padStart(2, "0") + String(Math.floor(bjMin / SHADOW_TICK_MINUTE) * SHADOW_TICK_MINUTE).padStart(2, "0");
  if (!force && env.KV) {
    try {
      if (await env.KV.get("dq:shadow:tick:" + day + ":" + hhmm)) return { ok: true, skipped: "tick_done", tick: hhmm };
      await env.KV.put("dq:shadow:tick:" + day + ":" + hhmm, "1", { expirationTtl: 60 * 60 * 6 });
    } catch { /* KV 不可用就退化成每轮都跑，靠日封顶兜底 */ }
  }
  // 日封顶：80 次模型调用，force 也拦。按次计数（每次真实调用 +1），余额不够整轮就收手。
  let spent = 0;
  if (env.KV) { try { spent = Number(await env.KV.get("dq:shadow:" + day)) || 0; } catch { spent = 0; } }
  if (spent + PER_ROUND_CALLS > SHADOW_DAILY_CAP) {
    return { ok: true, skipped: "daily_cap", spent, cap: SHADOW_DAILY_CAP };
  }

  const corpus = await pickCorpus(env, 2);
  const docs = corpus.rows;
  if (!docs.length) return { ok: true, skipped: "no_corpus" };
  const factDoc = docs[0];
  const narrDoc = docs[1] || docs[0];

  const doCall = opts.call || (async (system, doc, maxTokens, taskTag) => {
    const r = await callModel(env, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: ("【来源：" + (doc.title || "") + "】\n" + String(doc.body || "")).slice(0, 2600) }
      ],
      maxTokens, temperature: 0, timeoutMs: 25000, role: "small",
      task: taskTag, freeOnly: true, scenario: "drain", maxAttempts: 2
    });
    return r && r.ok ? String(r.text || "") : "";
  });
  const parseArr = (text) => {
    const m = String(text || "").match(/\[[\s\S]*\]/);
    if (!m) return [];
    try { const v = JSON.parse(m[0]); return Array.isArray(v) ? v : []; } catch { return []; }
  };

  // 事实链：旧提示词 / 生产现行提示词，同一篇文档。
  const oldRawText = await doCall(OLD_PROPOSE_SYSTEM, factDoc, 600, "shadow_fact_old");
  const newRawText = await doCall(PROPOSE_SYSTEM, factDoc, 600, "shadow_fact_new");
  // 叙事链：生产现行提示词，一份输出过两代闸口。
  const narrText = await doCall(NARRATIVE_SYSTEM, narrDoc, 900, "shadow_narr");

  const oldItems = parseArr(oldRawText), newItems = parseArr(newRawText), narrItems = parseArr(narrText);
  const modelFail = !oldRawText && !newRawText && !narrText;

  // 净拦截（caught）= 同一份旧输出，旧闸口放行、新闸口拦掉的差集。
  // 比对键用 value 而不是 value+key：新版别名去重只改写 key、不会丢条目，
  // 若按 value+key 比对会把「key 变了」误算成「被拦截」。
  const factOldKept = oldFactGate(oldItems);
  const factNewKept = newFactGate(newItems);
  const factNewValues = new Set(newFactGate(oldItems).map((x) => x.value));
  const factCaught = factOldKept.filter((x) => !factNewValues.has(x.value));

  // 叙事链：同一份输出过两代闸口，同一口径。
  const narrDocs = [{ doc_id: narrDoc.doc_id, title: narrDoc.title, category: "", body: narrDoc.body }];
  const narrOldKept = oldVerifyNarrative(narrItems, narrDocs);
  const narrNewKept = verifyNarrativeItems(narrItems, narrDocs);
  const narrNewIds = new Set(narrNewKept.map(narrId));
  const narrCaught = narrOldKept.filter((x) => !narrNewIds.has(narrId(x)));

  const caughtList = factCaught.map((x) => ({ kind: "fact", text: x.value, real: looksReal(x.value) }))
    .concat(narrCaught.map((x) => {
      const t = x.kind === "person" ? x.name : x.title;
      return { kind: x.kind, text: t, real: looksReal(t) };
    }));
  const suspect = caughtList.filter((x) => x.real).length;
  const samples = caughtList.slice(0, 8);

  const status = modelFail ? "model_fail" : "ok";
  let written = false;
  try {
    await env.DB.prepare(
      "INSERT INTO lifeos_shadow_run (id,day,fact_doc,narr_doc,fact_old_raw,fact_new_raw,fact_old_kept,fact_new_kept," +
      "narr_old_kept,narr_new_kept,caught,suspect,samples_json,calls,status,created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16)"
    ).bind(
      "SH-" + day + "-" + nowMs, day,
      String(factDoc.doc_id || ""), String(narrDoc.doc_id || ""),
      oldItems.length, newItems.length, factOldKept.length, factNewKept.length,
      narrOldKept.length, narrNewKept.length,
      caughtList.length, suspect,
      JSON.stringify(samples), PER_ROUND_CALLS, status, new Date(nowMs).toISOString()
    ).run();
    written = true;
  } catch (e) {
    return { ok: false, code: "write_failed", error: String(e).slice(0, 200) };
  }
  if (written && env.KV) {
    try {
      await env.KV.put("dq:shadow:" + day, String(spent + PER_ROUND_CALLS), { expirationTtl: 60 * 60 * 26 });
      await env.KV.put("dq:shadow:cursor", String(corpus.nextOffset), { expirationTtl: 60 * 60 * 26 * 30 });
    } catch { /* 计数失败下一轮重算，不会烧穿（封顶判断按读到的 spent） */ }
  }

  return {
    ok: status === "ok", status,
    fact: { doc: factDoc.doc_id, old_raw: oldItems.length, new_raw: newItems.length, old_kept: factOldKept.length, new_kept: factNewKept.length, caught: factCaught.length },
    narr: { doc: narrDoc.doc_id, old_kept: narrOldKept.length, new_kept: narrNewKept.length, caught: narrCaught.length },
    caught: caughtList.length, suspect, spent: spent + PER_ROUND_CALLS
  };
}

// 汇总：给管理端点用的一眼结论（近 N 天，按天分组 + 被拦样本近 20 条）。
export async function shadowSummary(env, days = 7) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const rows = await env.DB.prepare(
    "SELECT day, COUNT(*) AS rounds, SUM(calls) AS calls, SUM(caught) AS caught, SUM(suspect) AS suspect, " +
    "SUM(fact_old_kept) AS fact_old_kept, SUM(fact_new_kept) AS fact_new_kept, " +
    "SUM(narr_old_kept) AS narr_old_kept, SUM(narr_new_kept) AS narr_new_kept " +
    "FROM lifeos_shadow_run WHERE day >= date('now','-' || ?1 || ' day') GROUP BY day ORDER BY day DESC"
  ).bind(String(Math.max(1, Number(days) || 7))).all().then((r) => (r && r.results) || []).catch(() => []);
  const t = rows.reduce((a, r) => {
    a.rounds += Number(r.rounds) || 0; a.calls += Number(r.calls) || 0;
    a.caught += Number(r.caught) || 0; a.suspect += Number(r.suspect) || 0;
    a.fact_old_kept += Number(r.fact_old_kept) || 0; a.fact_new_kept += Number(r.fact_new_kept) || 0;
    a.narr_old_kept += Number(r.narr_old_kept) || 0; a.narr_new_kept += Number(r.narr_new_kept) || 0;
    return a;
  }, { rounds: 0, calls: 0, caught: 0, suspect: 0, fact_old_kept: 0, fact_new_kept: 0, narr_old_kept: 0, narr_new_kept: 0 });
  const recent = await env.DB.prepare(
    "SELECT day, fact_doc, narr_doc, caught, suspect, samples_json, status, created_at FROM lifeos_shadow_run " +
    "WHERE caught > 0 ORDER BY created_at DESC LIMIT 20"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, days, by_day: rows, total: t, cap_per_day: SHADOW_DAILY_CAP, recent_caught: recent };
}
