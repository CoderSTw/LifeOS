// LifeOS V5.1 · 待确认队列与真实确认操作
//
// 这一模块解决"显示了待确认却没有确认入口"的问题：
//   1) 队列里只放真正需要本人定夺的东西（AI 生成的草稿、AI 建议、来源冲突），
//      用户原话永远不在队列里——原话是已保存的原始记录，不需要审批。
//   2) 每条都能展开看到：原始内容、AI 建议、将影响到哪条档案记录。
//   3) 三个真实动作：确认 / 拒绝 / 修改后确认，每个动作都真的写数据库，
//      并在 lifeos_action_log 留下 before/after，可回查。
//   4) 不删除任何记录：拒绝只是把草稿状态改成 rejected 并留痕。

const PAGE_MAX = 100;

function clampInt(v, dflt, max) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.floor(n)) : dflt;
}
function clip(s, n) { return String(s == null ? "" : s).slice(0, n); }
function parseJson(s, dflt) {
  if (s == null) return dflt;
  try { const v = JSON.parse(String(s)); return v == null ? dflt : v; } catch { return dflt; }
}

const DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const PRECISION = ["day", "month", "year", "range", "approximate", "stage", "unknown"];

const ACTIONS = { confirm: 1, reject: 1, revise_confirm: 1, keep_both: 1 };

export function createMobileReview(deps) {
  const { json, err, inboxNow, mobileRateLimit } = deps;

  async function logAction(env, row) {
    try {
      await env.DB.prepare(
        "INSERT INTO lifeos_action_log (log_id, actor, action, entity_type, entity_id, " +
        "before_json, after_json, reason, task_id, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)"
      ).bind(
        row.log_id, clip(row.actor, 40), clip(row.action, 40), clip(row.entity_type, 30),
        clip(row.entity_id, 60), row.before_json || null, row.after_json || null,
        clip(row.reason || "", 500), row.task_id || null, inboxNow()
      ).run();
      return true;
    } catch (e) {
      return false;
    }
  }

  // 一条 Inbox 的"需要定夺"内容：AI 建议 + 它生成的草稿（如果有）
  async function inboxItem(env, row) {
    const proposal = parseJson(row.clean_json || row.organized_json, {});
    let draft = null;
    if (row.linked_entity_type === "event" && row.linked_entity_id) {
      draft = await env.DB.prepare(
        "SELECT event_id, title, date, date_precision, life_stage, category, notes, status, provenance, source_ref " +
        "FROM lifeos_event WHERE event_id=?1"
      ).bind(row.linked_entity_id).first().catch(() => null);
    }
    const kind = clip(proposal.kind || "", 20);
    const why = clip(proposal.reason || row.error || "", 400);
    const needsUser = !!draft && draft.status === "draft";
    return {
      item_key: "inb:" + row.inbox_id,
      item_type: needsUser ? "draft_event" : "proposal",
      inbox_id: row.inbox_id,
      raw_text: row.content,
      raw_state: "saved",
      raw_state_label: "原话已保存（不受确认结果影响）",
      received_at: row.received_at,
      source_platform: row.source_platform,
      ai_kind: kind,
      ai_confidence: clip(proposal.confidence || "", 10),
      ai_reason: why,
      ai_suggestion: needsUser ? null : proposal,
      draft: draft ? {
        event_id: draft.event_id,
        title: draft.title,
        date: draft.date,
        date_precision: draft.date_precision,
        life_stage: draft.life_stage,
        category: draft.category,
        notes: draft.notes,
        status: draft.status,
        provenance: draft.provenance,
        source_ref: draft.source_ref
      } : null,
      // 只有真的存在待审草稿/待审建议时才是 item；否则不应出现在队列里
      requires_action: needsUser || (!draft && (kind === "person" || kind === "place" || proposal.needs_review === true)),
      actions_allowed: needsUser ? ["confirm", "reject", "revise_confirm"]
        : (kind === "person" || kind === "place" || proposal.needs_review === true ? ["confirm", "reject"] : []),
      explain: needsUser
        ? "AI 根据这段原话生成了一条事件草稿。确认=把它当作已确认档案；拒绝=草稿标记为 rejected，原话仍在档案库里；修改后确认=按你改的内容写入再确认。"
        : "AI 认为这条建议需要人工判断，没有替你写入任何档案记录。"
    };
  }

  async function list(env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 30, PAGE_MAX);
    const inboxRows = await env.DB.prepare(
      "SELECT inbox_id, content, source_platform, received_at, status, clean_json, organized_json, " +
      "linked_entity_type, linked_entity_id, error FROM lifeos_inbox " +
      "WHERE needs_user_action=1 ORDER BY received_at DESC LIMIT " + limit
    ).all().catch(() => ({ results: [] }));

    const items = [];
    for (const r of inboxRows.results || []) {
      const it = await inboxItem(env, r);
      if (it.requires_action) items.push(it);
    }

    const conflicts = await env.DB.prepare(
      "SELECT conflict_key, entity_type, entity_id, seq, previous_claim, current_claim, " +
      "correction_source, resolution_status, note FROM lifeos_conflict " +
      "WHERE resolution_status='open' ORDER BY entity_id, seq LIMIT " + limit
    ).all().catch(() => ({ results: [] }));

    const conflictItems = (conflicts.results || []).map((c) => ({
      item_key: "cf:" + c.conflict_key,
      item_type: "conflict",
      entity_type: c.entity_type,
      entity_id: c.entity_id,
      seq: c.seq,
      previous_claim: c.previous_claim,
      current_claim: c.current_claim,
      correction_source: c.correction_source,
      note: c.note,
      actions_allowed: ["confirm", "reject", "keep_both"],
      requires_action: true,
      explain: "同一事实存在两个版本，系统不自行裁定。确认=以当前版本为准；" +
        "拒绝=以之前版本为准；保留两版=标记已知晓、两版都留着。" +
        "默认只更新冲突记录本身；是否同时改档案字段由你勾选决定。"
    }));

    return json({
      ok: true,
      generated_at: inboxNow(),
      counts: { awaiting_user: items.length + conflictItems.length, inbox: items.length, conflicts: conflictItems.length },
      items: items.concat(conflictItems),
      note: "原话不在这里出现：原话是已保存的原始记录，不需要你审批。这里只有 AI 加工结果与来源冲突。"
    });
  }

  async function detail(env, url) {
    const key = clip(url.searchParams.get("item_key") || "", 120).trim();
    if (!key) return err("missing_field", 400, { field: "item_key" });
    if (key.indexOf("inb:") === 0) {
      const row = await env.DB.prepare(
        "SELECT inbox_id, content, source_platform, received_at, status, clean_json, organized_json, " +
        "linked_entity_type, linked_entity_id, error, needs_user_action, user_action, user_action_at " +
        "FROM lifeos_inbox WHERE inbox_id=?1"
      ).bind(key.slice(4)).first().catch(() => null);
      if (!row) return err("not_found", 404, { item_key: key });
      const it = await inboxItem(env, row);
      const history = await env.DB.prepare(
        "SELECT action, actor, reason, before_json, after_json, created_at FROM lifeos_action_log " +
        "WHERE entity_type IN ('inbox','event') AND entity_id IN (?1, COALESCE(?2,'')) ORDER BY created_at DESC LIMIT 20"
      ).bind(row.inbox_id, row.linked_entity_id).all().catch(() => ({ results: [] }));
      return json({ ok: true, item: it, already_actioned: !!row.user_action, action_history: history.results || [] });
    }
    if (key.indexOf("cf:") === 0) {
      const ck = decodeURIComponent(key.slice(3));
      const c = await env.DB.prepare(
        "SELECT conflict_key, entity_type, entity_id, seq, previous_claim, current_claim, correction_source, " +
        "resolution_status, note FROM lifeos_conflict WHERE conflict_key=?1"
      ).bind(ck).first().catch(() => null);
      if (!c) return err("not_found", 404, { item_key: key });
      let entity = null;
      if (c.entity_type === "event") {
        entity = await env.DB.prepare(
          "SELECT event_id, title, date, date_precision, status, provenance FROM lifeos_event WHERE event_id=?1"
        ).bind(c.entity_id).first().catch(() => null);
      }
      return json({ ok: true, item: Object.assign({}, c, { actions_allowed: ["confirm", "reject", "keep_both"] }), entity });
    }
    return err("unknown_item_key", 400, { item_key: key });
  }

  function cleanPatch(patch) {
    const p = patch && typeof patch === "object" ? patch : {};
    const out = {};
    if (typeof p.title === "string" && p.title.trim()) out.title = clip(p.title.trim(), 200);
    if (typeof p.date === "string" && p.date.trim()) {
      const d = p.date.trim().slice(0, 10);
      if (!DATE_RE.test(d)) return { error: "invalid_date", detail: "日期需要 YYYY / YYYY-MM / YYYY-MM-DD" };
      out.date = d;
    }
    if (typeof p.date_precision === "string" && PRECISION.includes(p.date_precision)) out.date_precision = p.date_precision;
    if (typeof p.life_stage === "string") out.life_stage = clip(p.life_stage.trim(), 60);
    if (typeof p.category === "string") out.category = clip(p.category.trim(), 60);
    if (typeof p.notes === "string") out.notes = clip(p.notes, 4000);
    return { fields: out };
  }

  // 真实写入：确认 / 拒绝 / 修改后确认 / 冲突处理
  async function decide(request, env) {
    const rl = await mobileRateLimit(env, request, "review_decide", 20);
    if (!rl.allowed) return json({ error: "rate_limited", retry_after_seconds: 60 }, 429, { "retry-after": "60" });
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const key = clip(body.item_key || "", 120).trim();
    const action = String(body.action || "").trim();
    if (!key) return err("missing_field", 400, { field: "item_key" });
    if (!ACTIONS[action]) return err("unknown_action", 400, { action, allowed: Object.keys(ACTIONS) });
    const note = clip(body.note || "", 500);
    const actor = "mobile";
    const now = inboxNow();

    if (key.indexOf("inb:") === 0) {
      const id = key.slice(4);
      const row = await env.DB.prepare(
        "SELECT inbox_id, content, status, needs_user_action, user_action, linked_entity_type, linked_entity_id, " +
        "clean_json, organized_json FROM lifeos_inbox WHERE inbox_id=?1"
      ).bind(id).first().catch(() => null);
      if (!row) return err("not_found", 404, { item_key: key });
      if (Number(row.needs_user_action) !== 1 && row.user_action) {
        return err("already_actioned", 409, { user_action: row.user_action, user_action_at: row.user_action_at || null });
      }

      let draft = null;
      if (row.linked_entity_type === "event" && row.linked_entity_id) {
        draft = await env.DB.prepare(
          "SELECT event_id, title, date, date_precision, life_stage, category, notes, status, review_status " +
          "FROM lifeos_event WHERE event_id=?1"
        ).bind(row.linked_entity_id).first().catch(() => null);
      }

      if (action === "reject") {
        if (draft && draft.status === "draft") {
          await env.DB.prepare(
            "UPDATE lifeos_event SET status='rejected', status_note=?2, updated_at=?3 WHERE event_id=?1"
          ).bind(draft.event_id, "本人拒绝（" + row.inbox_id + "）" + (note ? "：" + note : ""), now).run();
        }
        await env.DB.prepare(
          "UPDATE lifeos_inbox SET needs_user_action=0, user_action='reject', user_action_at=?2, user_action_by='mobile' " +
          "WHERE inbox_id=?1"
        ).bind(row.inbox_id, now).run();
        await logAction(env, {
          log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + row.inbox_id.slice(-8),
          actor, action: "reject", entity_type: draft ? "event" : "inbox",
          entity_id: draft ? draft.event_id : row.inbox_id,
          before_json: JSON.stringify(draft ? { status: draft.status } : { needs_user_action: 1 }),
          after_json: JSON.stringify(draft ? { status: "rejected" } : { needs_user_action: 0, user_action: "reject" }),
          reason: note || "本人拒绝该 AI 加工结果；原话保留",
          created_at: now
        });
        return json({
          ok: true, action: "reject", item_key: key,
          applied_to: draft ? draft.event_id : row.inbox_id,
          result_label: draft ? "草稿已标记为 rejected" : "建议已标记为不采纳",
          raw_kept: true,
          raw_note: "你的原话仍然完整保存在档案库·我的原话里，拒绝不会删除它。"
        });
      }

      if (action === "revise_confirm") {
        const cleaned = cleanPatch(body.patch);
        if (cleaned.error) return err(cleaned.error, 400, { detail: cleaned.detail });
        const fields = cleaned.fields || {};
        if (!Object.keys(fields).length) return err("empty_patch", 400, { detail: "修改后确认需要至少给出一个修改字段" });
        if (!draft) {
          // 没有草稿时，按修改后的内容新建一条已确认事件（用户明确认可 = 事实来源是本人）
          const eid = await newEventId(env);
          if (!eid) return err("id_generation_failed", 500);
          await env.DB.prepare(
            "INSERT INTO lifeos_event (event_id, title, date, date_precision, life_stage, category, notes, " +
            "status, provenance, source_ref, sensitive, sync_level, review_status, created_at, updated_at) " +
            "VALUES (?1,?2,?3,?4,?5,?6,?7,'confirmed','本人确认（修改后确认）','INBOX:'||?8,0,1,'approved',?9,?9)"
          ).bind(eid, fields.title || clip(row.content, 80), fields.date || null,
            fields.date_precision || (fields.date ? "day" : "unknown"), fields.life_stage || null,
            fields.category || null, fields.notes || null, row.inbox_id, now).run();
          await env.DB.prepare(
            "UPDATE lifeos_inbox SET needs_user_action=0, user_action='revise_confirm', user_action_at=?2, " +
            "user_action_by='mobile', linked_entity_type='event', linked_entity_id=?3 WHERE inbox_id=?1"
          ).bind(row.inbox_id, now, eid).run();
          await logAction(env, {
            log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + row.inbox_id.slice(-8),
            actor, action: "revise_confirm", entity_type: "event", entity_id: eid,
            before_json: null, after_json: JSON.stringify(Object.assign({ source_inbox: row.inbox_id }, fields)),
            reason: note || "本人修改后确认，新建已确认事件", created_at: now
          });
          return json({ ok: true, action: "revise_confirm", item_key: key, applied_to: eid, result_label: "已按你修改的内容建档并确认" });
        }
        const before = { title: draft.title, date: draft.date, status: draft.status };
        const keys = Object.keys(fields);
        const parts = [];
        const binds = [];
        keys.forEach((k, i) => { parts.push(k + "=?" + (i + 1)); binds.push(fields[k]); });
        const b = keys.length;
        parts.push("status=?" + (b + 1), "review_status=?" + (b + 2), "status_note=?" + (b + 3), "updated_at=?" + (b + 4));
        binds.push("confirmed", "approved", clip("本人修改后确认" + (note ? "：" + note : ""), 400), now);
        binds.push(draft.event_id);
        await env.DB.prepare("UPDATE lifeos_event SET " + parts.join(",") + " WHERE event_id=?" + (b + 5))
          .bind(...binds).run();
        await env.DB.prepare(
          "UPDATE lifeos_inbox SET needs_user_action=0, user_action='revise_confirm', user_action_at=?2, user_action_by='mobile' " +
          "WHERE inbox_id=?1"
        ).bind(row.inbox_id, now).run();
        await logAction(env, {
          log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + draft.event_id.slice(-8),
          actor, action: "revise_confirm", entity_type: "event", entity_id: draft.event_id,
          before_json: JSON.stringify(before),
          after_json: JSON.stringify(Object.assign({ status: "confirmed" }, fields)),
          reason: note || "本人修改后确认", created_at: now
        });
        return json({ ok: true, action: "revise_confirm", item_key: key, applied_to: draft.event_id, changed: fields, result_label: "已按你修改的内容更新并确认" });
      }

      // confirm
      if (draft) {
        if (draft.status === "draft") {
          await env.DB.prepare(
            "UPDATE lifeos_event SET status='confirmed', review_status='approved', updated_at=?2 WHERE event_id=?1"
          ).bind(draft.event_id, now).run();
        }
        await env.DB.prepare(
          "UPDATE lifeos_inbox SET needs_user_action=0, user_action='confirm', user_action_at=?2, user_action_by='mobile' " +
          "WHERE inbox_id=?1"
        ).bind(row.inbox_id, now).run();
        await logAction(env, {
          log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + draft.event_id.slice(-8),
          actor, action: "confirm", entity_type: "event", entity_id: draft.event_id,
          before_json: JSON.stringify({ status: draft.status }),
          after_json: JSON.stringify({ status: draft.status === "draft" ? "confirmed" : draft.status, confirmed_by: "mobile" }),
          reason: note || "本人确认 AI 草稿", created_at: now
        });
        return json({ ok: true, action: "confirm", item_key: key, applied_to: draft.event_id, result_label: "草稿已确认并入档" });
      }
      const proposal = parseJson(row.clean_json || row.organized_json, {});
      if (!row.linked_entity_id && (proposal.kind === "person" || proposal.kind === "place")) {
        return err("nothing_to_confirm", 409, {
          detail: "这条建议没有生成任何档案记录；如果确实要建人物/地点，请在记一笔里重新描述，或在深度模式里明确授权创建。"
        });
      }
      await env.DB.prepare(
        "UPDATE lifeos_inbox SET needs_user_action=0, user_action='confirm', user_action_at=?2, user_action_by='mobile' " +
        "WHERE inbox_id=?1"
      ).bind(row.inbox_id, now).run();
      await logAction(env, {
        log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + row.inbox_id.slice(-8),
        actor, action: "confirm", entity_type: "inbox", entity_id: row.inbox_id,
        before_json: JSON.stringify({ needs_user_action: 1 }),
        after_json: JSON.stringify({ needs_user_action: 0, user_action: "confirm" }),
        reason: note || "本人确认（无需写入实体：AI 只做了分类）", created_at: now
      });
      return json({ ok: true, action: "confirm", item_key: key, applied_to: row.inbox_id, result_label: "已确认，本条不再有未决事项" });
    }

    if (key.indexOf("cf:") === 0) {
      const ck = decodeURIComponent(key.slice(3));
      const c = await env.DB.prepare(
        "SELECT conflict_key, entity_type, entity_id, previous_claim, current_claim, resolution_status " +
        "FROM lifeos_conflict WHERE conflict_key=?1"
      ).bind(ck).first().catch(() => null);
      if (!c) return err("not_found", 404, { item_key: key });
      if (c.resolution_status !== "open") {
        return err("already_actioned", 409, { resolution_status: c.resolution_status });
      }
      const chosen = action === "confirm" ? "current" : action === "reject" ? "previous" : "both";
      const label = chosen === "current" ? "以当前版本为准"
        : chosen === "previous" ? "以之前版本为准" : "两版都保留（已知晓）";
      await env.DB.prepare(
        "UPDATE lifeos_conflict SET resolution_status='resolved', " +
        "note=SUBSTR(COALESCE(note,'') || ' | V5.1 本人定夺：' || ?2, 1, 900) WHERE conflict_key=?1"
      ).bind(ck, label + (note ? "（" + note + "）" : "")).run();
      await logAction(env, {
        log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + ck.replace(/[^A-Za-z0-9]/g, "").slice(-10),
        actor, action: action, entity_type: c.entity_type || "conflict", entity_id: c.entity_id || ck,
        before_json: JSON.stringify({ resolution_status: "open", previous_claim: c.previous_claim, current_claim: c.current_claim }),
        after_json: JSON.stringify({ resolution_status: "resolved", chosen }),
        reason: note || label, created_at: now
      });

      // 可选：同时把选定版本写回实体字段（只有日期这类可校验字段才做）
      let entityUpdated = null;
      if (body.apply_to_entity === true && c.entity_type === "event") {
        const claim = chosen === "current" ? c.current_claim : chosen === "previous" ? c.previous_claim : null;
        const m = claim ? String(claim).match(/\d{4}(?:-\d{2}(?:-\d{2})?)?/) : null;
        if (m) {
          const ev = await env.DB.prepare("SELECT event_id, date FROM lifeos_event WHERE event_id=?1")
            .bind(c.entity_id).first().catch(() => null);
          if (ev) {
            await env.DB.prepare("UPDATE lifeos_event SET date=?2, date_precision=?3, updated_at=?4 WHERE event_id=?1")
              .bind(c.entity_id, m[0], m[0].length === 4 ? "year" : m[0].length === 7 ? "month" : "day", now).run();
            entityUpdated = { event_id: ev.event_id, from: ev.date, to: m[0] };
            await logAction(env, {
              log_id: "LOG-" + now.replace(/\D/g, "").slice(0, 14) + "-" + c.entity_id.slice(-8),
              actor, action: "apply_to_entity", entity_type: "event", entity_id: c.entity_id,
              before_json: JSON.stringify({ date: ev.date }), after_json: JSON.stringify({ date: m[0] }),
              reason: "本人勾选：把选定版本写回事件日期", created_at: now
            });
          }
        } else {
          entityUpdated = { skipped: "该版本的记载不是可校验的日期，未改写事件字段" };
        }
      }
      return json({
        ok: true, action, item_key: key, chosen, result_label: label,
        entity_updated: entityUpdated,
        note: "两个版本都还留在冲突记录里，可回查；系统没有自行裁定。"
      });
    }

    return err("unknown_item_key", 400, { item_key: key });
  }

  async function newEventId(env) {
    // 与云端整理用的是同一套 ID 生成，避免产生第二种编号规则。
    try {
      const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_event").first();
      const n = Number((r && r.n) || 0) + 1;
      const cand = "EVT-CLOUD-" + String(n).padStart(6, "0");
      const exists = await env.DB.prepare("SELECT event_id FROM lifeos_event WHERE event_id=?1").bind(cand).first();
      if (!exists) return cand;
      for (let i = 1; i < 200; i++) {
        const c2 = "EVT-CLOUD-" + String(n + i).padStart(6, "0");
        const e2 = await env.DB.prepare("SELECT event_id FROM lifeos_event WHERE event_id=?1").bind(c2).first();
        if (!e2) return c2;
      }
    } catch { /* fallthrough */ }
    return null;
  }

  async function history(env, url) {
    const limit = clampInt(url.searchParams.get("limit"), 20, PAGE_MAX);
    const entity = clip(url.searchParams.get("entity_id") || "", 60);
    const sql = entity
      ? "SELECT log_id, actor, action, entity_type, entity_id, reason, created_at FROM lifeos_action_log " +
        "WHERE entity_id=?1 OR entity_type='inbox' ORDER BY created_at DESC LIMIT " + limit
      : "SELECT log_id, actor, action, entity_type, entity_id, reason, created_at FROM lifeos_action_log " +
        "ORDER BY created_at DESC LIMIT " + limit;
    const st = entity ? env.DB.prepare(sql).bind(entity) : env.DB.prepare(sql);
    const r = await st.all().catch(() => ({ results: [] }));
    return json({ ok: true, count: (r.results || []).length, entries: r.results || [], note: "确认/拒绝/修改后确认/名称更正的真实操作记录。" });
  }

  return { list, detail, decide, history, inboxItem };
}
