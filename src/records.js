// LifeOS · 记录四类（2026-11-13）
// 往事 / 当下 / 妙想 / 待办。
// 只有往事/当下里的“事件”生成候选事实；状态、妙想、待办都不进事实账本。

import { beijingDate } from "./health.js";
import { parseReminder, createReminder } from "./reminders.js";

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

export async function createFactCandidate(env, { content, date, kind, inboxId }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const text = String(content || "").trim();
  if (!text) return { ok: false, code: "content_required" };
  // 问句/观点不该成为候选事实：交给上层按妙想处理，这里直接拒绝，双保险。
  if (isQuestionLike(text) || isOpinionLike(text)) return { ok: false, code: "not_a_fact" };
  const d = date || beijingDate(Date.now());
  const k = kind === "past" ? "past" : "now";
  try {
    const dup = await env.DB.prepare(
      "SELECT id FROM confirm_cards WHERE kind='record_fact' AND source_inbox_id=?1 AND status='pending' LIMIT 1"
    ).bind(inboxId || null).first();
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    const ev = extractEventSummary(text, d, k);
    const claim = (k === "past" ? "往事 · " : "当下 · ") + ev.claim;
    const ctx = JSON.stringify({
      record_kind: k, record_date: d, inbox_id: inboxId || null,
      when: ev.when || null, who: ev.who || null, what: ev.what || null, extracted: "regex"
    });
    const r = await env.DB.prepare(
      "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, source_inbox_id, status) " +
      "VALUES ('record_fact', ?1, ?2, ?3, ?4, 'pending')"
    ).bind(text.slice(0, 2000), claim.slice(0, 200), ctx, inboxId || null).run();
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
export async function reclassifyRecord(env, { inboxId, kind }) {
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
    } else {
      await createFactCandidate(env, { content, date: today, kind: k, inboxId: id });
      await env.DB.prepare("UPDATE lifeos_inbox SET status='awaiting_user', needs_user_action=1 WHERE inbox_id=?1")
        .bind(id).run();
      message = "已重新记成" + recordKindLabel(k) + "，候选事实已放回“请你确认”。";
    }
  } else if (k === "todo") {
    const rem = parseReminder(content);
    if (!rem.matched || rem.needsTitle || rem.needsDate || rem.ambiguous || rem.past) {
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

export async function commitRecord(env, { text, kind, date }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const content = String(text || "").trim();
  const k = String(kind || "").trim();
  if (!content) return { ok: false, code: "content_required" };
  if (!RECORD_KINDS.includes(k)) return { ok: false, code: "invalid_kind" };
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
    return await reclassifyRecord(env, { inboxId: iid, kind: k });
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160) };
  }
}
