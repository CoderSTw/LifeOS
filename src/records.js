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

export async function createFactCandidate(env, { content, date, kind, inboxId }) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const text = String(content || "").trim();
  if (!text) return { ok: false, code: "content_required" };
  const d = date || beijingDate(Date.now());
  const k = kind === "past" ? "past" : "now";
  try {
    const dup = await env.DB.prepare(
      "SELECT id FROM confirm_cards WHERE kind='record_fact' AND source_inbox_id=?1 AND status='pending' LIMIT 1"
    ).bind(inboxId || null).first();
    if (dup) return { ok: true, duplicate: true, id: dup.id };
    const claim = recordKindLabel(k) + " · " + text.slice(0, 120);
    const ctx = JSON.stringify({ record_kind: k, record_date: d, inbox_id: inboxId || null });
    const r = await env.DB.prepare(
      "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, source_inbox_id, status) " +
      "VALUES ('record_fact', ?1, ?2, ?3, ?4, 'pending')"
    ).bind(text.slice(0, 2000), claim, ctx, inboxId || null).run();
    return { ok: true, id: r && r.meta && r.meta.last_row_id };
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
