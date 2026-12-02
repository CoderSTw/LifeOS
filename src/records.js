// LifeOS · 记录四类（2026-11-13）
// 往事 / 当下 / 妙想 / 待办。
// 只有往事/当下里的“事件”生成候选事实；状态、妙想、待办都不进事实账本。

import { beijingDate, healthTodaySummary } from "./health.js";
import { callModel } from "./model-router.js";
import { parseReminder, createReminder } from "./reminders.js";
import { ensureDailyDocument } from "./v3-pipeline.js";
import { latestSynthesis } from "./synthesis.js";
import { snapshotDocumentVersion } from "./doc-version.js";
import { normalizeWhoAndLog } from "./name-normalize.js";

export const RECORD_KINDS = ["past", "now", "idea", "todo"];

export const RECORD_LABELS = {
  past: "往事",
  now: "当下",
  idea: "妙想",
  todo: "待办"
};

const STATE_RE = /(很累|累|困|疲惫|没劲|烦|焦虑|难受|心情|状态|压力|失眠|睡不好|身体不舒服|不舒服)/;

export function recordKindLabel(kind) {
  return RECORD_LABELS[kind] || "当下";
}

export function isStateText(text) {
  return STATE_RE.test(String(text || ""));
}

function newId(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

export async function saveIdea(env, { content, date, inboxId }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const text = String(content || "").trim();
  if (!text) return { ok: false, code: "content_required" };
  const d = date || beijingDate(Date.now());
  try {
    const dup = await env.DB.prepare(
      "SELECT id FROM lifeos_idea WHERE source_inbox_id=?1 LIMIT 1"
    ).bind(inboxId || null).first();
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    const id = newId("IDEA");
    await env.DB.prepare(
      "INSERT INTO lifeos_idea (id,content,record_date,source_inbox_id,created_at) VALUES (?1,?2,?3,?4,?5)"
    ).bind(id, text.slice(0, 4000), d, inboxId || null, new Date().toISOString()).run();
    return { ok: true, id };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

export async function saveObservation(env, { content, date, inboxId }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const text = String(content || "").trim();
  if (!text) return { ok: false, code: "content_required" };
  const d = date || beijingDate(Date.now());
  try {
    const dup = await env.DB.prepare(
      "SELECT id FROM lifeos_observation WHERE source_inbox_id=?1 LIMIT 1"
    ).bind(inboxId || null).first();
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    const id = newId("OBS");
    await env.DB.prepare(
      "INSERT INTO lifeos_observation (id,content,record_date,source_inbox_id,created_at) VALUES (?1,?2,?3,?4,?5)"
    ).bind(id, text.slice(0, 2000), d, inboxId || null, new Date().toISOString()).run();
    return { ok: true, id };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

// 句末问号/吗/呢 或句首疑问词：这是提问，不是「发生了一件事」，绝不生成候选事实。
const QUESTION_RE = /(吗|呢)[。！!]?$|[？?]$|^(什么|为什么|为啥|怎么|怎样|哪|是不是|能不能|要不要|可不可以)/;
// 观点/偏好/评价：属于「妙想」，不该进事实账本（「我不想喝可乐」「抽烟不好」教训）。
const OPINION_RE = /(我觉得|我认为|我看|依我看|我猜|大概|也许|应该|最好|最好别|不想|不喜欢|讨厌|再也不|以后不|不好|挺好|不错|其实)/;

export function isQuestionLike(text) { return QUESTION_RE.test(String(text || "")); }
export function isOpinionLike(text) { return OPINION_RE.test(String(text || "")); }

// 抽取「何时 / 何人 / 何事」做候选事实的一行摘要。正则只做保底，
// 更准的 who/when/what 交给每日免费额度批处理（daily-batch）二次抽取。
export function extractEventSummary(text, date, kind) {
  const s = String(text || "").trim().replace(/\s+/g, " ");
  const today = date || beijingDate(Date.now());
  let when = "";
  let m = s.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*(?:[-/月.]\s*(\d{1,2})\s*[日号]?)?/);
  if (m) {
    const mo = m[2] ? String(Number(m[2])).padStart(2, "0") : "";
    const dd = m[3] ? String(Number(m[3])).padStart(2, "0") : "";
    when = m[1] + (mo ? "-" + mo : "") + (dd ? "-" + dd : "");
  } else if ((m = s.match(/(\d{1,2})\s*[月/]\s*(\d{1,2})\s*[日号]?/))) {
    when = today.slice(0, 4) + "-" + String(Number(m[1])).padStart(2, "0") + "-" + String(Number(m[2])).padStart(2, "0");
  } else if (/今天|今晚|今早|今晨/.test(s)) when = today;
  else if (/昨天|昨晚|昨早/.test(s)) when = shiftDate(today, -1);
  else if (/前天/.test(s)) when = shiftDate(today, -2);
  else if (/明天|明早|今晚后/.test(s)) when = shiftDate(today, 1);
  else if (/后天/.test(s)) when = shiftDate(today, 2);
  else if (/上周|上个星期|上礼拜/.test(s)) when = shiftDate(today, -7);
  else if (/上个月|上月/.test(s)) when = shiftDate(today, -30);

  const whoM = s.match(/(?:和|跟|与|同)\s*([一-龥]{2,4}?)(?=[的了和，,。、过聊吃看去进出接办讲换])/);
  const who = whoM ? whoM[1] : "";

  // 核心动作：去掉句首时间词与主语「我」，留事件本体。
  let what = s
    .replace(/^(我|俺|咱)/, "")
    .replace(/^(20\d{2}\s*[-/年.]\s*\d{1,2}\s*(?:[-/月.]\s*\d{1,2}\s*[日号]?)?|\d{1,2}\s*月\s*\d{1,2}\s*[日号]?)\s*(?:补录|记录|登记)?[:：]?\s*/, "")
    .replace(/^(今天|今晚|今早|昨天|昨晚|前天|明天|后天|上周|上个月|最近|刚才?|刚刚)\s*/, "")
    .replace(/[。！!，,]+$/, "")
    .trim();
  if (what.length > 60) what = what.slice(0, 60);
  const head = when ? when + " " : "";
  return {
    when: when || (kind === "past" ? "" : today),
    who, what: what || s.slice(0, 60),
    claim: (head + (what || s.slice(0, 60))).trim()
  };
}

function shiftDate(iso, days) {
  const base = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(base)) return iso;
  return new Date(base + days * 86400000).toISOString().slice(0, 10);
}

// 卡片/事实里显示的日期：今年的写「11月16日」，往年的写「2025年11月16日」。
export function claimDateLabel(iso, today) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const md = Number(m[2]) + "月" + Number(m[3]) + "日";
  return m[1] === String(today || beijingDate(Date.now())).slice(0, 4) ? md : m[1] + "年" + md;
}

// 从一句更正里找日期（ISO / 2026年11月7日 / 11月7日），返回 YYYY-MM-DD；找不到返回空串。
export function dateFromText(text, today) {
  const s = String(text || "");
  const t = /^\d{4}-\d{2}-\d{2}$/.test(String(today || "")) ? String(today) : beijingDate(Date.now());
  let m = s.match(/(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*[日号]?/);
  if (m) {
    const iso = m[1] + "-" + String(Number(m[2])).padStart(2, "0") + "-" + String(Number(m[3])).padStart(2, "0");
    return Date.parse(iso + "T00:00:00Z") ? iso : "";
  }
  m = s.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/);
  if (!m) return "";
  const y = Number(t.slice(0, 4));
  const md = String(Number(m[1])).padStart(2, "0") + "-" + String(Number(m[2])).padStart(2, "0");
  const thisYear = y + "-" + md;
  if (Date.parse(thisYear + "T00:00:00Z") <= Date.parse(t + "T00:00:00Z")) return thisYear;
  return (y - 1) + "-" + md;
}

// 免费模型抽 who/when/what；只用免费链，失败就返回 ok:false，交给下一次批处理重试。
const FACT_EXTRACT_SYSTEM = [
  "你在把一句中文口述拆成结构化事实。只输出一个 JSON 对象，不要代码块、不要解释。",
  '格式：{"who":"人物或空串","when":"YYYY-MM-DD 或空串（没有明确日期就留空，不要编）","what":"去掉时间和主语后的事件本体","valid":true 或 false}',
  "when 必须是 2026-11-16 这种真实日期；不知道就填空串，绝不要输出 YYYY-MM-DD 这类占位符。",
  "valid=false 的情况：这句是提问、观点、偏好、情绪状态，而不是一件真实发生过的事件。",
  "绝不新增句子里没有的时间、人物、因果。"
].join("\n");

function freeCaller(call) {
  if (typeof call === "function") return call;
  return function (env, args) { return callModel(env, Object.assign({}, args || {}, { freeOnly: true })); };
}

export async function extractFactFree(env, { text, recordDate, call }) {
  const content = String(text || "").trim().slice(0, 500);
  if (!content) return { ok: false, code: "content_required" };
  const recDate = /^\d{4}-\d{2}-\d{2}$/.test(String(recordDate || "")) ? String(recordDate) : beijingDate(Date.now());
  let r = null;
  try {
    r = await freeCaller(call)(env, {
      messages: [
        { role: "system", content: FACT_EXTRACT_SYSTEM },
        { role: "user", content: content }
      ],
      maxTokens: 160, temperature: 0, timeoutMs: 9000, role: "small", task: "extract_short"
    });
  } catch {
    return { ok: false, code: "free_failed" };
  }
  if (!r || !r.ok) return { ok: false, code: (r && r.code) || "free_failed" };
  let j = null;
  try {
    const m = String(r.text || "").match(/\{[\s\S]*\}/);
    j = m ? JSON.parse(m[0]) : null;
  } catch {}
  if (!j) return { ok: false, code: "bad_json" };
  const rawWhen = String(j.when || "").trim();
  const dm = rawWhen.match(/^((?:19|20)\d{2})-(\d{2})-(\d{2})$/);
  let when = null;
  if (dm) {
    const t = Date.parse(rawWhen + "T00:00:00Z");
    const cap = Date.parse(recDate + "T00:00:00Z") + 86400000;
    if (Number.isFinite(t) && t <= cap) when = rawWhen;
  }
  if (!when) when = recDate;
  const what = String(j.what || "").trim().slice(0, 80);
  const who = j.who ? String(j.who).trim().slice(0, 20) : "";
  const dl = claimDateLabel(when, recDate);
  return {
    ok: true, valid: j.valid !== false, when, who, what,
    claim: ((dl ? dl + " " : "") + (what || content.slice(0, 60))).trim().slice(0, 200)
  };
}

// 待办日期兜底：正则认不出时让免费模型补 title/due_date，校验通过才建提醒。
export async function parseTodoFree(env, { text, today, call }) {
  const content = String(text || "").trim().slice(0, 300);
  if (!content) return { ok: false, code: "content_required" };
  const t = /^\d{4}-\d{2}-\d{2}$/.test(String(today || "")) ? String(today) : beijingDate(Date.now());
  let r = null;
  try {
    r = await freeCaller(call)(env, {
      messages: [
        { role: "system", content: "把一句中文待办拆成 JSON：{\"title\":\"要做的事\",\"due_date\":\"YYYY-MM-DD 或空串\",\"due_time\":\"HH:MM 或空串\"}。今天是 " + t + "。只理解句子里说的时间（明天/周五/11月20日），没有就留空，绝不编。只输出 JSON。" },
        { role: "user", content: content }
      ],
      maxTokens: 120, temperature: 0, timeoutMs: 8000, role: "small", task: "extract_short"
    });
  } catch {
    return { ok: false, code: "free_failed" };
  }
  if (!r || !r.ok) return { ok: false, code: (r && r.code) || "free_failed" };
  let j = null;
  try {
    const m = String(r.text || "").match(/\{[\s\S]*\}/);
    j = m ? JSON.parse(m[0]) : null;
  } catch {}
  if (!j) return { ok: false, code: "bad_json" };
  const title = String(j.title || "").trim().slice(0, 40);
  const due = String(j.due_date || "").trim();
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { ok: false, code: "no_date" };
  const dt = Date.parse(due + "T00:00:00Z"), base = Date.parse(t + "T00:00:00Z");
  if (!Number.isFinite(dt) || dt < base - 86400000 || dt > base + 366 * 86400000) return { ok: false, code: "date_out_of_range" };
  const tm = String(j.due_time || "").trim();
  return { ok: true, title, dueDate: due, dueTime: /^\d{2}:\d{2}$/.test(tm) ? tm : "" };
}

export async function createFactCandidate(env, { content, date, kind, inboxId, via }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const text = String(content || "").trim();
  if (!text) return { ok: false, code: "content_required" };
  // 问句/观点不该成为候选事实：交给上层按妙想处理，这里直接拒绝，双保险。
  // 但「段奇闻应该算是我谈的第一个女朋友」这种带「应该」的口述是回忆原话，
  // 不是评价：句子里明确出现人物/亲属角色时仍然出卡（2026-11-19 十条实测）。
  // 纯评价（「我妈很烦」「同事讨厌」）即使带人物也不出卡——那是情绪，不是事实。
  if (isQuestionLike(text)) return { ok: false, code: "not_a_fact" };
  if (/(很烦|真烦|烦死|讨厌|不喜欢|难受|焦虑|挺好|不错|很好|不好)/.test(text) && !CARD_MONEY_RE.test(text)) {
    return { ok: false, code: "not_a_fact" };
  }
  if (isOpinionLike(text) && !(CARD_PERSON_RE.test(text) || CARD_ROLE_RE.test(text))) {
    return { ok: false, code: "not_a_fact" };
  }
  const d = date || beijingDate(Date.now());
  const k = kind === "past" ? "past" : "now";
  try {
    const dup = await env.DB.prepare(
      "SELECT id FROM confirm_cards WHERE kind='record_fact' AND source_inbox_id=?1 AND status='pending' LIMIT 1"
    ).bind(inboxId || null).first();
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    const ev = extractEventSummary(text, d, k);
    // P1-6：regex 抽出的 who 若是同音错字且学习门槛已到、档案唯一命中，自动归一。
    // 只改派生字段，original_text（用户原话）不动；纠正留痕在 lifeos_confirm_batch。
    if (ev.who) {
      try {
        const fix = await normalizeWhoAndLog(env, ev.who);
        if (fix) ev.who = fix.to;
      } catch { /* 归一失败不影响记录本体 */ }
    }

    // 卡片上不出现「当下 ·」这类内部标签；日期写成给人看的「11月16日」。
    const dl = claimDateLabel(ev.when || (k === "now" ? d : ""), d);
    const claim = ((dl ? dl + " " : "") + (ev.what || text.slice(0, 60))).trim().slice(0, 200);
    const ctx = JSON.stringify({
      record_kind: k, record_date: d, inbox_id: inboxId || null, via: via || null,
      when: ev.when || null, who: ev.who || null, what: ev.what || null, extracted: "regex"
    });
    const r = await env.DB.prepare(
      "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, source_inbox_id, status) " +
      "VALUES ('record_fact', ?1, ?2, ?3, ?4, 'pending')"
    ).bind(text.slice(0, 2000), claim, ctx, inboxId || null).run();
    return { ok: true, id: r && r.meta && r.meta.last_row_id, claim, when: ev.when, who: ev.who, what: ev.what };
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

export async function listRecentIdeas(env, limit = 3) {
  if (!env || !env.DB) return { ok: false, ideas: [] };
  const n = Math.max(1, Math.min(20, Number(limit) || 3));
  try {
    const r = await env.DB.prepare(
      "SELECT id,content,record_date,created_at FROM lifeos_idea ORDER BY created_at DESC LIMIT ?1"
    ).bind(n).all();
    return { ok: true, ideas: (r && r.results) || [] };
  } catch (e) {
    return { ok: false, ideas: [], detail: String(e).slice(0, 120) };
  }
}

export async function latestObservation(env, date) {
  if (!env || !env.DB) return null;
  const d = date || beijingDate(Date.now());
  try {
    return await env.DB.prepare(
      "SELECT id,content,record_date,created_at FROM lifeos_observation " +
      "WHERE record_date=?1 ORDER BY created_at DESC LIMIT 1"
    ).bind(d).first();
  } catch {
    return null;
  }
}

// 改标签：先撤掉这条 inbox 派生的候选/想法/观察/待办，再按新类型重新处理。
// 已人工确认过的事实不静默删除；只回滚自动派生层。
export async function reclassifyRecord(env, { inboxId, kind, via }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id = String(inboxId || "").trim();
  const k = String(kind || "").trim();
  if (!id) return { ok: false, code: "inbox_id_required" };
  if (!RECORD_KINDS.includes(k)) return { ok: false, code: "invalid_kind" };
  const item = await env.DB.prepare("SELECT * FROM lifeos_inbox WHERE inbox_id=?1").bind(id).first();
  if (!item) return { ok: false, code: "not_found" };

  const today = beijingDate(Date.now());
  await env.DB.batch([
    env.DB.prepare("UPDATE lifeos_inbox SET record_kind=?1, record_date=?2, needs_user_action=0 WHERE inbox_id=?3")
      .bind(k, today, id),
    env.DB.prepare("DELETE FROM confirm_cards WHERE source_inbox_id=?1 AND status<>'accepted'").bind(id),
    env.DB.prepare("DELETE FROM lifeos_idea WHERE source_inbox_id=?1").bind(id),
    env.DB.prepare("DELETE FROM lifeos_observation WHERE source_inbox_id=?1").bind(id),
    env.DB.prepare("UPDATE lifeos_reminder SET status='cancelled' WHERE source_inbox_id=?1 AND status='pending'").bind(id)
  ]);

  const content = String(item.content || "");
  // 输入契约：改判要真正进档案。以前这里只改标签、不建日常记录文档，
  // 结果「改成记录」之后仍然问不回来（2026-11-19）。
  try {
    await ensureDailyDocument(env, {
      inboxId: id, content, source: "mobile_reclassify",
      occurredAt: null, now: new Date().toISOString()
    });
  } catch {}
  let message = "已重新记成" + recordKindLabel(k) + "。";
  if (k === "idea") {
    await saveIdea(env, { content, date: today, inboxId: id });
    await env.DB.prepare("UPDATE lifeos_inbox SET status='organized', processed_at=?1 WHERE inbox_id=?2")
      .bind(new Date().toISOString(), id).run();
  } else if (k === "past" || k === "now") {
    if (isStateText(content)) {
      await saveObservation(env, { content, date: today, inboxId: id });
      await env.DB.prepare("UPDATE lifeos_inbox SET status='organized', processed_at=?1 WHERE inbox_id=?2")
        .bind(new Date().toISOString(), id).run();
      message = "已重新记成" + recordKindLabel(k) + "，状态只做观察，不进事实。";
    } else if (!factCandidateWorthy(content)) {
      // 日常记录默认不出确认卡：没有人物 / 金额 / 具体日期就不打扰。
      await env.DB.prepare("UPDATE lifeos_inbox SET status='organized', processed_at=?1, needs_user_action=0 WHERE inbox_id=?2")
        .bind(new Date().toISOString(), id).run();
      message = "已重新记成" + recordKindLabel(k) + "，没有需要确认的事实。";
    } else {
      await createFactCandidate(env, { content, date: today, kind: k, inboxId: id, via });
      await env.DB.prepare("UPDATE lifeos_inbox SET status='awaiting_user', needs_user_action=1 WHERE inbox_id=?1")
        .bind(id).run();
      message = "已重新记成" + recordKindLabel(k) + "，候选事实已放回“请你确认”。";
    }
  } else if (k === "todo") {
    const rem = parseReminder(content);
    if (!rem.matched || rem.needsTitle || rem.needsDate || rem.ambiguous || rem.past) {
      // 规则认不出时，用免费模型补日期；失败/不合规就照旧问一句，等下一批 10 分钟再试。
      let pm = null;
      try { pm = await parseTodoFree(env, { text: content, today }); } catch {}
      if (pm && pm.ok) {
        const r2 = await createReminder(env, {
          title: pm.title, dueDate: pm.dueDate, dueTime: pm.dueTime,
          rawText: content, sourceInboxId: id
        });
        if (r2 && r2.ok) {
          await env.DB.prepare("UPDATE lifeos_inbox SET status='organized', processed_at=?1 WHERE inbox_id=?2")
            .bind(new Date().toISOString(), id).run();
          return {
            ok: true, record_kind: k, understanding: "记录 · 待办",
            inbox_id: id,
            message: "已记成待办：" + claimDateLabel(pm.dueDate, today) + (pm.dueTime ? " " + pm.dueTime : "") + " · " + pm.title
          };
        }
      }
      await env.DB.prepare("UPDATE lifeos_inbox SET status='awaiting_user', needs_user_action=1 WHERE inbox_id=?1")
        .bind(id).run();
      return {
        ok: true, record_kind: k, understanding: "记录 · 待办",
        inbox_id: id, need: "date", ask: rem.ask || "这条待办还缺日期，再说一句“明天/周五”。",
        message: rem.ask || "已记成待办，但还缺日期。"
      };
    }
    const r = await createReminder(env, {
      title: rem.title, dueDate: rem.dueDate, dueTime: rem.dueTime,
      rawText: content, sourceInboxId: id
    });
    if (!r.ok) return { ok: false, code: r.code, message: "待办没存上。" };
    await env.DB.prepare("UPDATE lifeos_inbox SET status='organized', processed_at=?1 WHERE inbox_id=?2")
      .bind(new Date().toISOString(), id).run();
    message = "已重新记成待办：" + rem.whenLabel + " · " + rem.title;
  }
  return {
    ok: true, record_kind: k,
    understanding: "记录 · " + recordKindLabel(k),
    inbox_id: id, message
  };
}

// 把一个没被存成记录的句子，按用户指定的子类直接建成记录（走和正常记录同样的派生）。
// 用于“把一句问答改判成 记录·某类”：立即入库并回执。同内容+同子类幂等，不重复建。
function hashHex(s) {
  let h = 5381;
  const str = String(s || "");
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16) + "-" + str.length.toString(16);
}

// GBK 字节被当成别的编码发上来时，落库就是这个形状：一长串西里尔／Latin-1 扩展／组合音标，
// 却一个正经汉字都没有（实测样例是「我什么时候去拍情侣照？」被存成 ҽʲôʱȥգ）。
// 2026-11-19 清点：chat_logs 12 行、lifeos_inbox 6 行是这个形状，
// 源头是 shell 按本机 ANSI(936) 传参的临时脚本，不是仓库里的 fetch 路径。
//
// 为什么只挡 commitRecord、不挡 recordUtterance：输入契约（2026-11-19）要求
// 每句话都先落 L0 输入账本，分类只决定附加动作、不决定存不存。所以乱码照样留在 L0
// （可追溯、可回看），但不许再往下变成日常记录文档——否则它会进 documents、
// 被候选抽取和摘要喂给模型，垃圾就正式进入派生层了。
export function looksMojibake(text) {
  const t = String(text || "");
  if (!t) return false;
  // 凡是既不是 ASCII、也不是汉字、又不是中文标点的字符，一律算可疑。
  // 刻意不用固定区间白名单：GBK 误解码会散落到 Latin 扩展 B、希腊、西里尔、亚美尼亚、
  // 阿拉伯等一堆角落——第一版只列了 00C0-024F 与 0400-04FF，第三条真实乱码样本因此漏判。
  const bad = (t.match(/[^\x00-\x7F\u4e00-\u9fff\u3000-\u303f\uff00-\uffef\x0a\x0d\x09]/g) || []).length;
  const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (t.match(/[A-Za-z]/g) || []).length;
  // 三条同时成立才判：可疑字符够多、一个汉字都没有、可疑字符比正常拉丁字母多。
  // 最后一条专门用来放过 "café résumé" 这类正常带重音的西文，别一刀切。
  return bad >= 3 && cjk === 0 && bad > latin && bad >= t.length * 0.3;
}

export async function commitRecord(env, { text, kind, date, via }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const content = String(text || "").trim();
  const k = String(kind || "").trim();
  if (!content) return { ok: false, code: "content_required" };
  if (!RECORD_KINDS.includes(k)) return { ok: false, code: "invalid_kind" };
  // 编码坏了宁可不记，也别把乱码养成一条档案：这条一旦进 documents，
  // 就会被候选抽取和摘要喂给模型，垃圾正式进入派生层。回一句人话让他重发。
  // 只挡这里、不挡 L0 输入账本（recordUtterance）——每句话都先留档是 11-19 定的输入契约。
  if (looksMojibake(content)) {
    return { ok: false, code: "encoding_suspect", message: "这条像是编码坏了（GBK 被发成了 UTF-8），没有记进档案。请把这句话重发一次。" };
  }
  const d = date || beijingDate(Date.now());
  try {
    const key = "reclass-" + hashHex(content + "|" + k);
    let iid = null;
    const ex = await env.DB.prepare("SELECT inbox_id FROM lifeos_inbox WHERE idempotency_key=?1 LIMIT 1").bind(key).first();
    if (ex && ex.inbox_id) {
      iid = ex.inbox_id;
    } else {
      iid = newId("INB");
      await env.DB.prepare(
        "INSERT INTO lifeos_inbox (inbox_id, content, source_platform, received_at, status, idempotency_key, content_hash, record_kind, record_date, needs_user_action) " +
        "VALUES (?1,?2,'mobile-reclassify',?3,'pending',?4,?5,?6,?7,0)"
      ).bind(iid, content.slice(0, 4000), new Date().toISOString(), key, hashHex(content), k, d).run();
    }
    return await reclassifyRecord(env, { inboxId: iid, kind: k, via });
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}

// 日常记录要不要出确认卡（2026-11-19 用户要求）：
// 只有涉及人物、金额、具体日期这类可结构化的事实才出卡；
// 普通"今天心情不错 / 去修了自行车"只留在日常记录里，不再每次都弹一张。
// 相对时间（今天/明天/昨天）不算：几乎每句都有，算进去就等于每句都出卡。
const CARD_MONEY_RE = /\d+(?:\.\d+)?\s*(?:元|块|万|千|百|万元|块钱|人民币|rmb)/i;
const CARD_ABS_DATE_RE = /(?:19|20)\d{2}\s*[-/年.]\s*\d{1,2}/;
const CARD_CN_DATE_RE = /\d{1,2}\s*月\s*\d{1,2}\s*[日号]/;
const CARD_PERSON_RE = /(和|跟|与|同|陪|给|找|问|叫|请)\s*[\u4e00-\u9fa5]{2,4}?(?=[的了和，,。、过聊吃看去进出接办讲换说做]|$)/;
const CARD_ROLE_RE = /(老婆|妻子|老公|丈夫|妈妈|爸爸|母亲|父亲|爸妈|父母|儿子|女儿|孩子|女朋友|男朋友|女友|男友|初恋|对象|同事|领导|老师|医生|护士|朋友|客户|同学|亲戚)/;

export function factCandidateWorthy(text) {
  const s = String(text || "");
  return CARD_MONEY_RE.test(s) || CARD_ABS_DATE_RE.test(s) || CARD_CN_DATE_RE.test(s)
    || CARD_PERSON_RE.test(s) || CARD_ROLE_RE.test(s);
}

// 一句话更正已有档案（2026-11-19）：他回一句「不是2022年，是2021年」，
// 系统要真的去改含这句的那条日常记录，而不是再存一条新的。
// 只动文字，doc_id / 出处 / 原话历史都保留；doc_corrections 留痕，改错还能再改回来。
async function sha256Hex(text) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return ""; }
}

export async function applyCorrection(env, { oldText, newText }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const o = String(oldText || "").trim();
  const n = String(newText || "").trim();
  if (!o || !n) return { ok: false, code: "need_target" };
  if (o === n) return { ok: false, code: "same_text" };
  let rows = null;
  try {
    rows = await env.DB.prepare(
      "SELECT doc_id,title,path,content,logical_key FROM documents " +
      "WHERE category='日常记录' AND COALESCE(deleted_at,'')='' AND content LIKE ?1 " +
      "ORDER BY created_at DESC LIMIT 5"
    ).bind("%" + o + "%").all();
  } catch (e) {
    return { ok: false, code: "read_failed", detail: String(e).slice(0, 120) };
  }
  const list = (rows && rows.results) || [];
  if (!list.length) return { ok: false, code: "no_target" };
  const d = list[0];
  const content = String(d.content || "").replace(o, n);
  const title = String(d.title || "").includes(o) ? String(d.title).replace(o, n) : String(d.title || "");
  const now = new Date().toISOString();
  const bytes = new TextEncoder().encode(content).length;
  const sha = await sha256Hex(content);
  // P0-3（2026-11-24）：Agent/系统更正也属于覆盖正文，改前留旧版完整快照（失败不阻断更正）。
  await snapshotDocumentVersion(env,
    { doc_id: d.doc_id, path: d.path, title: d.title, content: String(d.content || "") },
    { change_type: "correct", change_reason: "更正：" + o.slice(0, 60) + " → " + n.slice(0, 60), changed_by: "records/applyCorrection", source_ref: d.logical_key || d.doc_id });
  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE documents SET title=?, content=?, body_bytes=?, sha256=?, updated=?, updated_at=? WHERE doc_id=?"
      ).bind(title.slice(0, 60), content, bytes, sha || null, now, now, d.doc_id),
      env.DB.prepare(
        "INSERT INTO doc_corrections (doc_id, old_text, new_text, edited_at) VALUES (?1,?2,?3,?4)"
      ).bind(d.doc_id, o.slice(0, 500), n.slice(0, 500), now)
    ]);
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
  return { ok: true, doc_id: d.doc_id, title, old_text: o, new_text: n, other_matches: Math.max(0, list.length - 1) };
}

// 他最近的近况（2026-11-19）：想法 + 日常记录 + 今日待办 + 昨晚健康。
// 目的不是查档案，而是让每句回答都带上「他这个人最近在过什么日子」的背景——
// 他说「片面」就是指这个：问健康只看健康，问记录只看那一条，彼此不串。
// 只读、不写、不调模型；读不到就空着，不影响主链路。
export async function recentLifeBlock(env, nowMs = Date.now()) {
  if (!env || !env.DB) return "";
  const today = beijingDate(nowMs);
  const lines = [];
  // 最近一次夜间综合：昨晚已经替他串好的东西，第二天对话直接能用。
  try {
    const syn = await latestSynthesis(env);
    if (syn && syn.ok && (syn.points || []).length) {
      lines.push("最近一次综合（" + (syn.day || "昨天") + "）：" + syn.points.slice(0, 3).join("；"));
    }
  } catch {}
  try {
    const ideas = await env.DB.prepare(
      "SELECT content FROM lifeos_idea ORDER BY created_at DESC LIMIT 3"
    ).all();
    const is = ((ideas && ideas.results) || [])
      .map((r) => String(r.content || "").replace(/\s+/g, " ").slice(0, 60)).filter(Boolean);
    if (is.length) lines.push("最近的想法：" + is.join("；"));
  } catch {}
  try {
    const docs = await env.DB.prepare(
      "SELECT content FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
      "ORDER BY created_at DESC LIMIT 3"
    ).all();
    const rs = ((docs && docs.results) || []).map((r) => {
      const t = String(r.content || "");
      const i = t.indexOf("- Inbox：");
      const body = i >= 0 ? t.slice(t.indexOf("\n\n", i) + 2) : t;
      return body.replace(/\s+/g, " ").trim().slice(0, 60);
    }).filter(Boolean);
    if (rs.length) lines.push("最近记的事：" + rs.join("；"));
  } catch {}
  try {
    const rem = await env.DB.prepare(
      "SELECT title FROM lifeos_reminder WHERE due_date=?1 AND status='pending' LIMIT 3"
    ).bind(today).all();
    const ts = ((rem && rem.results) || []).map((r) => String(r.title || "")).filter(Boolean);
    if (ts.length) lines.push("今天的待办：" + ts.join("；"));
  } catch {}
  try {
    const hs = await healthTodaySummary(env, nowMs);
    if (hs && hs.ok && hs.sleep_min != null) {
      lines.push("昨晚睡眠：" + (hs.sleep_min / 60).toFixed(1) + " 小时" +
        (hs.steps == null ? "" : "；昨天 " + hs.steps + " 步"));
    }
  } catch {}
  if (!lines.length) return "";
  return ("【他最近的近况｜只作背景，不要当成他这句话里说的新事实】\n" + lines.join("\n")).slice(0, 700);
}

// 记下这一刻就顺手帮他想一层（2026-11-19）：
// 这句话里出现了谁、是什么时候、什么状态，以及和以前哪条是同一个主题。
// 纯规则、0 模型、最多一次 LIKE；只做提示，不替他下结论。
export async function recordInsight(env, content, date) {
  const text = String(content || "").trim();
  if (!text) return null;
  const roleRe = /(老婆|妻子|老公|丈夫|妈妈|爸爸|母亲|父亲|爸妈|父母|女朋友|男朋友|女友|男友|初恋|对象|儿子|女儿|同事|领导|老师|医生|朋友|客户|同学|亲戚)/g;
  const people = Array.from(new Set((text.match(roleRe) || [])));
  const nameRe = /(?:和|跟|与|同|陪|叫|认识)\s*([\u4e00-\u9fa5]{2,4})(?=[的了和，,。、\s]|$|过|聊|吃|去|在|说)/g;
  let m;
  while ((m = nameRe.exec(text))) people.push(m[1]);
  const uniq = Array.from(new Set(people)).slice(0, 3);
  const moods = [[/疲惫|很累|累/, "疲惫"], [/焦虑|烦|压力/, "焦躁"], [/失眠|睡不好/, "睡眠差"],
    [/开心|爽|兴奋/, "不错"], [/心情|状态/, "状态"]];
  const mood = ((moods.find(([re]) => re.test(text)) || [])[1]) || "";
  const marks = [];
  if (/初二|初一|初三|初中|高中|大学|小时候/.test(text)) marks.push("学生时代");
  if (/(19|20)\d{2}年|\d{1,2}月/.test(text)) marks.push("具体时间");
  let related = [];
  const key = uniq[0] || "";
  if (key) {
    try {
      const r = await env.DB.prepare(
        "SELECT title, content FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
        "AND content LIKE ?1 ORDER BY created_at DESC LIMIT 4"
      ).bind("%" + key + "%").all();
      related = ((r && r.results) || []).map((x) => {
        const t = String(x.content || "");
        const i = t.indexOf("- Inbox：");
        return (i >= 0 ? t.slice(t.indexOf("\n\n", i) + 2) : t).replace(/\s+/g, " ").trim();
      }).filter((t) => t && !t.includes(text.slice(0, 10))).slice(0, 2);
    } catch {}
  }
  const parts = [];
  if (uniq.length) parts.push("人物：" + uniq.join("、"));
  if (marks.length) parts.push(marks.join("、"));
  if (mood) parts.push("状态：" + mood);
  if (related.length) parts.push("和之前这条同一主题：「" + related[0].slice(0, 30) + "」");
  return parts.length ? { text: parts.join("；").slice(0, 120), people: uniq, mood, related } : null;
}

// 回看：最近若干天的日常记录 + 本周条数 + 连续天数。
// 数据只读 documents（日常记录、canonical、未软删），不碰 inbox 里的对话流水。
function bjHHMM(iso) {
  const t = Date.parse(String(iso || ""));
  if (!Number.isFinite(t)) return "";
  const d = new Date(t + 8 * 3600 * 1000);
  const h = d.getUTCHours(), m = d.getUTCMinutes();
  return (h < 10 ? "0" : "") + h + ":" + (m < 10 ? "0" : "") + m;
}

// 文档正文头部是元信息（# 日常记录 / 记录时间 / 来源 / Inbox），回看只显示用户原话。
function recordBodyText(row) {
  // P1-B（2026-11-23）：正文入口统一为 content，body_md 仅历史兜底（全表已归空串）。
  const body = String(row.content || row.body_md || "");
  const k = body.indexOf("- Inbox：");
  if (k >= 0) {
    const n = body.indexOf("\n\n", k);
    if (n >= 0 && body.slice(n + 2).trim()) return body.slice(n + 2).trim().slice(0, 800);
  }
  const firstBlank = body.indexOf("\n\n");
  return (firstBlank >= 0 ? body.slice(firstBlank + 2) : body).trim().slice(0, 800);
}

function shiftIsoDay(iso, delta) {
  const t = Date.parse(iso + "T00:00:00Z");
  if (!Number.isFinite(t)) return iso;
  return new Date(t + delta * 86400000).toISOString().slice(0, 10);
}

function dayLabel(date, today) {
  if (date === today) return "今天";
  if (date === shiftIsoDay(today, -1)) return "昨天";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ""));
  if (!m) return String(date || "");
  const md = Number(m[2]) + "月" + Number(m[3]) + "日";
  return m[1] === today.slice(0, 4) ? md : m[1] + "年" + md;
}

export async function recentRecords(env, { days = 30, limit = 300 } = {}) {
  if (!env || !env.DB) return { ok: false, days: [], today: [], week_count: 0, streak_days: 0, total: 0 };
  const today = beijingDate(Date.now());
  const n = Math.max(1, Math.min(90, Number(days) || 30));
  const earliest = shiftIsoDay(today, -(n - 1));
  let rows = [], total = 0;
  try {
    const r = await env.DB.prepare(
      "SELECT doc_id, title, body_md, content, time_range, created_at, occurred_at FROM documents " +
      "WHERE category='日常记录' AND COALESCE(deleted_at,'')='' AND canonical=1 " +
      "AND COALESCE(time_range, substr(created_at,1,10)) >= ?1 " +
      "ORDER BY COALESCE(time_range, substr(created_at,1,10)) DESC, created_at DESC LIMIT ?2"
    ).bind(earliest, Math.max(20, Math.min(600, Number(limit) || 300))).all();
    rows = (r && r.results) || [];
    const t = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' AND canonical=1"
    ).first();
    total = Number((t && t.n) || 0);
  } catch (e) {
    return { ok: false, code: "read_failed", days: [], today: [], week_count: 0, streak_days: 0, total: 0 };
  }

  const map = new Map();
  for (const row of rows) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(row.time_range || ""))
      ? String(row.time_range)
      : String(row.created_at || "").slice(0, 10);
    if (!map.has(date)) map.set(date, []);
    map.get(date).push({
      doc_id: row.doc_id,
      at: bjHHMM(row.created_at),
      text: recordBodyText(row)
    });
  }
  const dayList = Array.from(map.keys()).sort().reverse().map((date) => ({
    date, label: dayLabel(date, today), items: map.get(date)
  }));

  // 本周从周一算（北京时间）。
  const t0 = Date.parse(today + "T00:00:00Z");
  const dow = new Date(t0).getUTCDay() || 7;          // 周日=7
  const weekStart = shiftIsoDay(today, -(dow - 1));
  let weekCount = 0;
  dayList.forEach((d) => { if (d.date >= weekStart) weekCount += d.items.length; });

  // 连续天数：今天没有就从昨天开始往回数，断了就停。
  const set = new Set(dayList.map((d) => d.date));
  let streak = 0;
  let cur = set.has(today) ? today : shiftIsoDay(today, -1);
  while (set.has(cur)) { streak++; cur = shiftIsoDay(cur, -1); }

  return {
    ok: true, today, week_start: weekStart, days: dayList,
    today_items: (map.get(today) || []),
    week_count: weekCount, streak_days: streak, total
  };
}

// 撤销一条输入：只回滚这条自己派生的东西，软删日常记录文档，不物理删任何原文证据。
// 输入契约（2026-11-19）：说得不对可以当场撤回，用户才敢下笔。
export async function undoInboxRecord(env, { inboxId, text }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const id0 = String(inboxId || "").trim();
  let row = null;
  try {
    if (id0) {
      row = await env.DB.prepare(
        "SELECT inbox_id, content FROM lifeos_inbox WHERE inbox_id=?1"
      ).bind(id0).first();
    }
    if (!row && text) {
      row = await env.DB.prepare(
        "SELECT inbox_id, content FROM lifeos_inbox WHERE content=?1 AND COALESCE(status,'')<>'deleted' " +
        "ORDER BY received_at DESC LIMIT 1"
      ).bind(String(text).trim().slice(0, 4000)).first();
    }
  } catch (e) {
    return { ok: false, code: "lookup_failed", detail: String(e).slice(0, 160) };
  }
  if (!row || !row.inbox_id) {
    return { ok: false, code: "not_found", message: "没找到这条，可能已经撤销过了。" };
  }
  const id = row.inbox_id;
  const now = new Date().toISOString();
  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE lifeos_inbox SET status='deleted', needs_user_action=0, processed_at=?1 WHERE inbox_id=?2"
      ).bind(now, id),
      env.DB.prepare("DELETE FROM confirm_cards WHERE source_inbox_id=?1 AND status<>'accepted'").bind(id),
      env.DB.prepare("DELETE FROM lifeos_idea WHERE source_inbox_id=?1").bind(id),
      env.DB.prepare("DELETE FROM lifeos_observation WHERE source_inbox_id=?1").bind(id),
      env.DB.prepare("UPDATE lifeos_reminder SET status='cancelled' WHERE source_inbox_id=?1 AND status='pending'").bind(id),
      // 文档软删：deleted_at 立起来、canonical 落下，检索立刻看不到，数据仍在库里可恢复。
      env.DB.prepare(
        "UPDATE documents SET deleted_at=?1, canonical=0, quality_state='archived', updated_at=?1, updated=?1 " +
        "WHERE logical_key=?2"
      ).bind(now, "日常记录|" + id)
    ]);
  } catch (e) {
    return { ok: false, code: "undo_failed", detail: String(e).slice(0, 160) };
  }
  return { ok: true, undone: true, inbox_id: id, message: "已撤销，这条不再进档案。" };
}
