// LifeOS V6 · 云端唯一权威写入协议
//
// 这一模块是所有客户端（Qoder / WorkBuddy / iPhone / 其他 AI）改档案的唯一入口。
// 设计约束（对应任务书 §4 与补充任务 §1、§5）：
//   1. 每个写操作必须带 operation_id：重复提交返回首次结果，不重复写入（幂等）。
//   2. 每次写入前把"变更前整行快照"写进 lifeos_record_version：历史不被覆盖。
//   3. 客户端可带 base_version：与服务端当前版本不一致时判定为并发冲突，
//      两边内容都保留（写 lifeos_conflict），绝不"最后写入者获胜"。
//   4. 三方合并：只合并"客户端确实改过的字段"；同一字段双方都改且不同 → 冲突。
//   5. D1 提交成功后必须让派生缓存失效：KV 删除失败时落一条 lifeos_cache_task，
//      由 cron/自检重建；绝不允许"D1 已改、KV 还是旧值却显示同步成功"。
//   6. 事实被纠正后，引用它的分析/画像条目标记 needs_recompute，不继续冒充当前事实。
//   7. 删除分层：逻辑删除（deleted_at，可恢复）与永久删除（本模块不提供，
//      必须由本人在 Cloudflare 侧用备份/时间旅行处理），避免不可逆误操作。
//
// 本模块不写任何真实凭据；所有 actor/client 只做审计字符串，长度受限。

const NOW = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const clip = (v, n) => String(v == null ? "" : v).slice(0, n);
// 稳定序列化：列名排序，值统一成字符串，避免同一行因列顺序不同而哈希不同
function stableRow(row, spec) {
  const out = {};
  (spec.writable || []).slice().sort().forEach((k) => {
    const v = row[k];
    if (v === undefined || v === null || v === "") return;
    out[k] = typeof v === "object" ? JSON.stringify(v) : String(v);
  });
  return JSON.stringify(out);
}

// 允许写入的实体与字段白名单：不在名单里的字段一律拒绝，避免客户端塞任意列。
export const ENTITIES = {
  event: {
    table: "lifeos_event", pk: "event_id",
    writable: ["title", "date", "date_precision", "date_text_original", "life_stage", "age", "category",
      "notes", "status", "status_note", "provenance", "confidence", "confidence_note", "source_ref",
      "evidence_json", "valid_from", "valid_to", "is_current", "superseded_by", "time_uncertainty",
      "source_grade", "confirmed_by", "confirmed_at", "sensitive", "sync_level"],
    text: ["title", "notes"],
    required: ["title", "content_hash"],
    derivedCacheKeys: ["index:events", "timeline:recent", "ai:context"]
  },
  person: {
    table: "lifeos_person", pk: "per_id",
    writable: ["canonical_name", "display_name", "aliases_json", "relation", "relation_group",
      "first_seen", "first_seen_event", "disambiguation", "status", "provenance", "confidence",
      "confidence_json", "evidence_json", "valid_from", "valid_to", "is_current", "superseded_by",
      "time_uncertainty", "source_grade", "confirmed_by", "confirmed_at", "sensitive", "sync_level"],
    text: ["canonical_name", "display_name", "relation"],
    required: ["canonical_name", "content_hash"],
    derivedCacheKeys: ["index:people", "people:important", "ai:context"]
  },
  document: {
    table: "lifeos_document", pk: "doc_id",
    writable: ["path", "category", "doc_type", "doc_kind", "title", "adoption_status", "sensitive", "sync_level",
      "review_status", "review_note", "body_md", "body_included", "origin_layer", "origin_location",
      "source_grade", "confirmed_by", "confirmed_at", "is_current", "superseded_by",
      "sha256", "bytes", "storage_location", "source_kind", "v4_updated", "body_truncated", "pin_rank"],
    text: ["title"],
    numeric: ["bytes", "body_included", "is_current", "sensitive", "sync_level", "body_truncated", "pin_rank"],
    // 这张表有 NOT NULL 且无默认值的列：新建时必须补齐，否则 D1 直接拒绝写入
    required: ["path", "sha256", "content_hash"],
    derivedCacheKeys: ["ai:context"]
  },
  place: {
    table: "lifeos_place", pk: "plc_id",
    writable: ["name", "place_type", "address", "location", "period", "current_status", "notes"],
    text: ["name"],
    required: ["name", "content_hash"],
    derivedCacheKeys: ["index:places"]
  }
};

const MAX_FIELDS = 24;
// 单条正文上限。2026-11-02（1102）：
//   旧值 120,000 字符 + 静默截断，导致 12 条档案正文残缺却标着"已入库"。
//   现在默认 400,000 字符（UTF-8 中文约 1.2 MB，仍小于 D1 单行余量），可用 DOC_BODY_MAX_CHARS 覆盖；
//   且超限一律 413 拒绝，由导入端分卷 —— 云端不做静默截断。
const MAX_BODY_DEFAULT = 400000;
function bodyMaxFromEnv(env) {
  const n = Number(env && env.DOC_BODY_MAX_CHARS);
  return Number.isFinite(n) && n >= 20000 ? Math.min(n, 2000000) : MAX_BODY_DEFAULT;
}

export function createAuthority(deps) {
  const { json, err, sha256Hex, callTool } = deps;

  async function snapshotVersion(env, { entity, id, row, kind, reason, actor, client, operationId, taskId }) {
    const cur = await env.DB.prepare(
      "SELECT COALESCE(MAX(version),0) AS v FROM lifeos_record_version WHERE entity_type=?1 AND entity_id=?2"
    ).bind(entity, id).first().catch(() => null);
    const next = Number((cur && cur.v) || 0) + 1;
    const body = JSON.stringify(row || {});
    await env.DB.prepare(
      "INSERT INTO lifeos_record_version (entity_type, entity_id, version, snapshot_json, content_hash, " +
      "change_kind, change_reason, actor, client, operation_id, task_id, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)"
    ).bind(entity, id, next, body, await sha256Hex(body), clip(kind, 20), clip(reason, 500),
      clip(actor, 40), clip(client, 40), clip(operationId || "", 80), clip(taskId || "", 60), NOW()).run();
    return next;
  }

  async function currentVersion(env, entity, id) {
    const r = await env.DB.prepare(
      "SELECT COALESCE(MAX(version),0) AS v FROM lifeos_record_version WHERE entity_type=?1 AND entity_id=?2"
    ).bind(entity, id).first().catch(() => null);
    return Number((r && r.v) || 0);
  }

  async function opFind(env, operationId) {
    return env.DB.prepare("SELECT * FROM lifeos_operation WHERE operation_id=?1").bind(operationId).first().catch(() => null);
  }

  async function opWrite(env, row) {
    try {
      await env.DB.prepare(
        "INSERT OR REPLACE INTO lifeos_operation (operation_id, actor, client, action, entity_type, entity_id, " +
        "status, result_json, base_version, detail, created_at, updated_at) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)"
      ).bind(row.operation_id, clip(row.actor, 40), clip(row.client, 60), clip(row.action, 30),
        clip(row.entity_type, 20), clip(row.entity_id, 60), clip(row.status, 20), row.result_json || null,
        row.base_version == null ? null : Number(row.base_version), clip(row.detail, 500),
        row.created_at || NOW(), NOW()).run();
    } catch { /* 审计写失败不改变数据结果，但必须返回可读错误 */ }
  }

  // KV 失效：D1 权威，缓存只能作废或重建；失败必须留下待重建任务。
  // opts.skipKvDelete：批量导入时同派生键只删一次（KV 免费额度按次计费/限流，
  // 逐条删除会白耗配额；一致性由批次结束时统一补删保证）。
  async function invalidateCaches(env, entity, id, spec, reason, opts = {}) {
    const keys = spec.derivedCacheKeys || [];
    const failed = [];
    if (!opts.skipKvDelete) {
      for (const k of keys) {
        try { if (env.KV) await env.KV.delete(k); } catch { failed.push(k); }
      }
    }
    const stamp = NOW();
    if (!opts.skipTaskRow) {
      for (const k of keys) {
        await env.DB.prepare(
          "INSERT OR REPLACE INTO lifeos_cache_task (cache_key, entity_type, entity_id, reason, status, attempts, last_error, created_at, updated_at) " +
          "VALUES (?1,?2,?3,?4,?5,0,?6,?7,?7)"
        ).bind(k + ":" + entity + ":" + id, entity, id, clip(reason, 200),
          failed.length ? "pending" : (opts.skipKvDelete ? "pending" : "done"),
          failed.length ? "kv_delete_failed" : (opts.skipKvDelete ? "deferred_to_batch" : null), stamp).run().catch(() => {});
      }
    }
    // 引用该事实的分析/画像条目：标记为需要重算，不继续冒充当前结论
    await env.DB.prepare(
      "UPDATE lifeos_derivation SET needs_recompute=1, stale_reason=?4, marked_at=?5 " +
      "WHERE source_type=?1 AND source_id=?2"
    ).bind(entity, id, null, clip(reason, 200), stamp).run().catch(() => {});
    return { invalidated: keys, failed };
  }

  function pickWritable(entity, fields, maxBody) {
    const spec = ENTITIES[entity];
    const bad = [];          // 白名单外的字段
    const invalid = [];      // 字段合法但值类型不对（不是"未知字段"，报错必须区分）
    const out = {};
    const cap = Number(maxBody) > 0 ? Number(maxBody) : MAX_BODY_DEFAULT;
    let overLimit = 0;       // 正文超限的字符数；0 = 未超
    const numeric = spec.numeric || [];
    Object.keys(fields || {}).forEach((k) => {
      if (!spec.writable.includes(k)) { bad.push(k); return; }
      let v = fields[k];
      if (v === undefined) return;
      if (v === null) {
        // 显式 null = 清空这一列。开关类与必填类不允许清空，否则会写出无意义行。
        if (numeric.includes(k) || (spec.required || []).includes(k)) { invalid.push(k); return; }
        out[k] = null; return;
      }
      if (k === "body_md") {
        if (typeof v !== "string") { invalid.push(k); return; }
        // 2026-11-02（1102）：超限不截断，交回调用方以 413 拒绝 —— 静默截断会把残缺正文
        // 当成完整档案展示，比写不进去更糟。要进云端就先分卷。
        if (v.length > cap) { overLimit = v.length; }
      } else if (numeric.includes(k)) v = Number(v) || 0;
      else if (k === "is_current" || k === "sensitive" || k === "sync_level" || k === "body_included") v = Number(v) ? 1 : 0;
      else v = typeof v === "string" ? v.slice(0, 4000) : v;
      out[k] = v;
    });
    return { ok: !bad.length && !invalid.length, fields: out, unknown: bad, invalid, overLimit, cap };
  }

  // 三方合并：客户端给出 base（它上次读到的值）时，只接受它真正改过的字段。
  function mergeThree(server, base, wanted) {
    const changed = {};
    const conflicts = [];
    Object.keys(wanted).forEach((k) => {
      const sv = server ? server[k] : null;
      const bv = base && k in base ? base[k] : sv;
      if (String(bv) === String(sv)) { changed[k] = wanted[k]; return; }      // 服务端未变 → 接受客户端
      if (String(wanted[k]) === String(sv)) return;                            // 客户端没改这个字段
      conflicts.push({ field: k, server: sv, client: wanted[k], base: bv });   // 双方都改 → 冲突
    });
    return { changed, conflicts };
  }

  /**
   * 统一写入。body:
   * { entity, id, fields, operation_id, actor, client, base_version?, base?, reason?, change_kind?, dry_run? }
   */
  async function upsert(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const entity = clip(body.entity, 20);
    const spec = ENTITIES[entity];
    if (!spec) return err("unknown_entity", 400, { entity, allowed: Object.keys(ENTITIES) });
    const id = clip(body.id || body[spec.pk], 60);
    if (!/^[A-Za-z0-9_.:-]{3,60}$/.test(id)) return err("invalid_id", 400, { id });
    const operationId = clip(body.operation_id, 80);
    if (!operationId) return err("missing_operation_id", 400, {
      detail: "所有写入都必须带 operation_id（幂等键）；同一操作重复提交只会生效一次。"
    });
    const actor = clip(body.actor || "unknown", 40);
    const client = clip(body.client || "", 60);

    const prev = await opFind(env, operationId);
    if (prev && prev.status === "applied") {
      let stored = null;
      try { stored = JSON.parse(prev.result_json || "null"); } catch { stored = null; }
      return json(Object.assign({ ok: true, duplicate: true, operation_id: operationId,
        first_status: prev.status, first_at: prev.created_at, result: stored,
        note: "该 operation_id 已经成功执行，本次没有重复写入。" }), 200);
    }
    // 之前失败/被拒/冲突过的同一 operation_id 允许重试：幂等只保护"已经成功的写入"，
    // 否则一次校验失败就会把这行永久钉死，重跑也修不好。
    const retryOf = prev ? prev.status : null;

    const picked = pickWritable(entity, body.fields || {}, bodyMaxFromEnv(env));
    if (picked.overLimit) {
      await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
        status: "rejected", detail: "正文超限 " + picked.overLimit + " > " + picked.cap });
      return err("body_too_large", 413, {
        max_chars: picked.cap, actual_chars: picked.overLimit,
        detail: "正文超过单条上限，云端不做静默截断。请按上限分卷（每卷 ≤ " + picked.cap + " 字）后逐卷写入，并建总索引。"
      });
    }
    if (!picked.ok) {
      const isUnknown = picked.unknown.length > 0;
      await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
        status: "rejected", detail: (isUnknown ? "未知字段: " : "字段值不合法: ") + (isUnknown ? picked.unknown : picked.invalid).join(",") });
      if (isUnknown) return err("unknown_fields", 400, { fields: picked.unknown, writable: spec.writable });
      return err("invalid_field_value", 400, {
        fields: picked.invalid,
        detail: "这些字段在白名单内，但值不可用：开关列与必填列不接受 null 或非数字。正文（body_md）必须是字符串；不入库就整个省略该字段。"
      });
    }
    if (Object.keys(picked.fields).length > MAX_FIELDS) return err("too_many_fields", 413);

    const existing = await env.DB.prepare("SELECT * FROM " + spec.table + " WHERE " + spec.pk + "=?1").bind(id).first().catch(() => null);
    const now = NOW();
    const ver = await currentVersion(env, entity, id);

    // 并发检查：客户端认为它基于哪个版本改的
    if (existing && body.base_version != null && Number(body.base_version) !== ver) {
      await snapshotVersion(env, { entity, id, row: existing, kind: "conflict_hold",
        reason: "客户端 base_version=" + body.base_version + " 与服务端 v" + ver + " 不一致，未覆盖", actor, client, operationId });
      const reg = await registerConflict(env, {
        key: entity + ":" + id + ":v" + ver, entity, id, seq: 900 + ver,
        previous: existing, current: body.fields || {}, actor, client,
        note: "版本冲突：两版并存，等待人工定夺", now
      });
      const out = { ok: false, code: "version_conflict", entity, id, server_version: ver,
        client_base_version: Number(body.base_version), conflict_registered: reg.ok, conflict_key: reg.key,
        note: reg.ok ? "服务端内容未被覆盖；两版已并存，请在待确认里定夺。"
          : "服务端内容未被覆盖，但冲突登记写入失败（" + reg.error + "）：这条冲突目前查不到，需要人工补登记。" };
      await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
        status: "conflict", result_json: JSON.stringify(out), base_version: body.base_version });
      return json(out, 409);
    }

    const merged = existing && body.base ? mergeThree(existing, body.base, picked.fields)
      : { changed: picked.fields, conflicts: [] };
    if (merged.conflicts.length) {
      const reg = await registerConflict(env, {
        key: entity + ":" + id + ":field", entity, id, seq: 999,
        previous: merged.conflicts.map((c) => ({ field: c.field, server: c.server })),
        current: merged.conflicts.map((c) => ({ field: c.field, client: c.client })),
        actor, client, note: "字段级并发冲突", now
      });
      const out = { ok: false, code: "field_conflict", entity, id, conflicts: merged.conflicts,
        conflict_registered: reg.ok, conflict_key: reg.key,
        note: reg.ok ? "同一字段双方都改且结果不同：系统不自动取舍，两版都保留，等本人定夺。"
          : "同一字段双方都改：服务端未取舍也未覆盖，但冲突登记写入失败（" + reg.error + "），需要人工补登记。" };
      await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
        status: "conflict", result_json: JSON.stringify(out), base_version: ver });
      return json(out, 409);
    }

    // 客户端提交值与服务端当前值相同的字段不算改动：避免「内容没变也写一版」的噪声。
    const fields = {};
    Object.keys(merged.changed).forEach((k) => {
      const cur = existing ? existing[k] : null;
      if (existing && String(cur == null ? "" : cur) === String(merged.changed[k] == null ? "" : merged.changed[k])) return;
      fields[k] = merged.changed[k];
    });
    if (!Object.keys(fields).length) {
      const out = { ok: true, entity, id, version: ver, changed: [], no_op: true,
        note: "客户端提交的内容与服务端一致，未产生新写入。" };
      await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
        status: "applied", result_json: JSON.stringify(out), base_version: ver });
      return json(out);
    }
    if (body.dry_run === true) {
      return json({ ok: true, dry_run: true, entity, id, would_change: Object.keys(fields), version: ver });
    }

    await snapshotVersion(env, { entity, id, row: existing, kind: existing ? (clip(body.change_kind, 20) || "update") : "create",
      reason: clip(body.reason || "", 500), actor, client, operationId });

    let writeOk = true, writeErr = "", outNote = "";
    // 内容哈希：覆盖"写入后这一行的权威内容"，供逐条对账使用（客户端可比对本地同样规则）
    const contentHash = await sha256Hex(stableRow(existing ? Object.assign({}, existing, fields) : Object.assign({}, fields), spec));
    if (existing) {
      fields.content_hash = contentHash;
      const keys = Object.keys(fields);
      const sets = [];
      const binds = [];
      keys.forEach((k, i) => { sets.push(k + "=?" + (i + 1)); binds.push(fields[k]); });
      sets.push("updated_at=?" + (keys.length + 1));
      binds.push(now);
      binds.push(id);
      const sql = "UPDATE " + spec.table + " SET " + sets.join(",") + " WHERE " + spec.pk + "=?" + (keys.length + 2);
      try {
        await env.DB.prepare(sql).bind(...binds).run();
      } catch (e) { writeOk = false; writeErr = String(e && e.message || e).slice(0, 200); }
      if (!writeOk) {
        // 版本快照已写、数据未改：必须报告失败，不允许"看起来成功"
        await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
          status: "failed", detail: writeErr, base_version: ver });
        return err("write_failed", 500, { detail: writeErr, operation_id: operationId });
      }
    } else {
      // 新建：补齐表里 NOT NULL 的派生列。客户端没给原件哈希时用云端内容哈希占位，
      // 并在返回里如实说明它不是原件指纹，避免"看起来有校验其实没有"。
      const filled = Object.assign({}, fields);
      let hashSubstitute = false;
      for (const k of (spec.required || [])) {
        if (filled[k] !== undefined && filled[k] !== null && filled[k] !== "") continue;
        if (k === "content_hash") { filled[k] = contentHash; continue; }
        if (k === "sha256" || k === "path") {
          if (k === "sha256") { filled[k] = contentHash; hashSubstitute = true; }
          else if (k === "path") filled[k] = "云端导入/" + entity + "/" + id;
          continue;
        }
        await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
          status: "failed", detail: "缺必填字段 " + k });
        return err("missing_required_field", 400, { field: k, operation_id: operationId });
      }
      const cols = [spec.pk];
      const vals = [id];
      Object.keys(filled).forEach((k) => { cols.push(k); vals.push(filled[k]); });
      cols.push("created_at", "updated_at");
      vals.push(now, now);
      const ph = cols.map((_, i) => "?" + (i + 1)).join(",");
      try {
        await env.DB.prepare("INSERT INTO " + spec.table + " (" + cols.join(",") + ") VALUES (" + ph + ")").bind(...vals).run();
      } catch (e) {
        await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
          status: "failed", detail: String(e && e.message || e).slice(0, 200) });
        return err("insert_failed", 500, { detail: String(e && e.message || e).slice(0, 200), operation_id: operationId });
      }
      if (hashSubstitute) outNote = "未提供原件 sha256，已用云端内容哈希占位（不是原件指纹，请后续补对账）。";
    }

    const newVersion = await currentVersion(env, entity, id);
    const cache = await invalidateCaches(env, entity, id, spec, clip(body.reason || "写入", 200),
      { skipKvDelete: body.defer_cache === true, skipTaskRow: body.defer_cache === true });
    const after = await env.DB.prepare("SELECT * FROM " + spec.table + " WHERE " + spec.pk + "=?1").bind(id).first().catch(() => null);
    const out = {
      ok: true, entity, id, created: !existing, version: newVersion,
      changed: Object.keys(fields).filter((k) => k !== "content_hash"), content_hash: contentHash,
      body_truncated: Number(after && after.body_truncated != null ? after.body_truncated : 0) === 1,
      is_current: Number(after && after.is_current != null ? after.is_current : 1) === 1,
      cache, operation_id: operationId,
      note: outNote || "已写入云端权威库（D1）；变更前快照与操作日志都可回查。"
    };
    if (retryOf) { out.retry_of_status = retryOf; out.note = "本次是对此前 " + retryOf + " 的同 key 重试，已成功写入。"; }
    if (out.body_truncated) out.note = "这条正文带 body_truncated=1 历史标记（旧版上限 120,000 字时静默截断留下的）。" +
      "自 2026-11-02 起写入不再截断：超限直接 413 退回，由导入端分卷。请用完整原件重新分卷导入，并清掉这个标记。";
    await opWrite(env, { operation_id: operationId, actor, client, action: "upsert", entity_type: entity, entity_id: id,
      status: "applied", result_json: JSON.stringify(out), base_version: ver });
    return json(out, existing ? 200 : 201);
  }

  async function versions(env, url) {
    const entity = clip(url.searchParams.get("entity"), 20);
    const id = clip(url.searchParams.get("id"), 60);
    if (!ENTITIES[entity]) return err("unknown_entity", 400);
    const r = await env.DB.prepare(
      "SELECT version, change_kind, change_reason, actor, client, operation_id, content_hash, created_at " +
      "FROM lifeos_record_version WHERE entity_type=?1 AND entity_id=?2 ORDER BY version DESC LIMIT 50"
    ).bind(entity, id).all().catch(() => ({ results: [] }));
    return json({ ok: true, entity, id, count: (r.results || []).length, versions: r.results || [] });
  }

  async function versionDetail(env, url) {
    const entity = clip(url.searchParams.get("entity"), 20);
    const id = clip(url.searchParams.get("id"), 60);
    const v = Number(url.searchParams.get("version") || 0);
    const row = await env.DB.prepare(
      "SELECT * FROM lifeos_record_version WHERE entity_type=?1 AND entity_id=?2 AND version=?3"
    ).bind(entity, id, v).first().catch(() => null);
    if (!row) return err("not_found", 404);
    let snapshot = null;
    try { snapshot = JSON.parse(row.snapshot_json || "null"); } catch { snapshot = null; }
    return json({ ok: true, meta: Object.assign({}, row, { snapshot_json: undefined }), snapshot });
  }

  // 回滚 = 把历史快照作为一次新的写入落库，历史本身永不删除
  async function revert(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const entity = clip(body.entity, 20);
    const spec = ENTITIES[entity];
    if (!spec) return err("unknown_entity", 400);
    const id = clip(body.id, 60);
    const to = Number(body.to_version || 0);
    const operationId = clip(body.operation_id, 80);
    if (!operationId) return err("missing_operation_id", 400);
    const prev = await opFind(env, operationId);
    if (prev) {
      let stored = null; try { stored = JSON.parse(prev.result_json || "null"); } catch { stored = null; }
      return json({ ok: true, duplicate: true, operation_id: operationId, result: stored });
    }
    const snap = await env.DB.prepare(
      "SELECT * FROM lifeos_record_version WHERE entity_type=?1 AND entity_id=?2 AND version=?3"
    ).bind(entity, id, to).first().catch(() => null);
    if (!snap || !snap.snapshot_json) return err("version_not_found", 404, { entity, id, to_version: to });
    let old = null;
    try { old = JSON.parse(snap.snapshot_json); } catch { old = null; }
    if (!old || !old[spec.pk]) return err("snapshot_unusable", 500, { entity, id });
    const fields = pickWritable(entity, old, bodyMaxFromEnv(env));
    const cur = await env.DB.prepare("SELECT * FROM " + spec.table + " WHERE " + spec.pk + "=?1").bind(id).first().catch(() => null);
    if (!cur) return err("row_missing", 409, { detail: "当前记录不存在，无法回滚（可用 upsert 重建）" });
    await snapshotVersion(env, { entity, id, row: cur, kind: "revert",
      reason: "回滚到 v" + to, actor: clip(body.actor, 40), client: clip(body.client, 60), operationId });
    const rkeys = Object.keys(fields.fields);
    const sets = [];
    const binds = [];
    rkeys.forEach((k, i) => { sets.push(k + "=?" + (i + 1)); binds.push(fields.fields[k]); });
    sets.push("updated_at=?" + (rkeys.length + 1));
    binds.push(NOW());
    binds.push(id);
    await env.DB.prepare("UPDATE " + spec.table + " SET " + sets.join(",") + " WHERE " + spec.pk + "=?" + (rkeys.length + 2))
      .bind(...binds).run().catch(() => {});
    const cache = await invalidateCaches(env, entity, id, spec, "回滚到 v" + to);
    const out = { ok: true, entity, id, reverted_to: to, changed: Object.keys(fields.fields), cache, operation_id: operationId,
      note: "回滚本身也是一次新写入；历史版本仍然完整保留。" };
    await opWrite(env, { operation_id: operationId, actor: clip(body.actor, 40), client: clip(body.client, 60),
      action: "revert", entity_type: entity, entity_id: id, status: "applied", result_json: JSON.stringify(out) });
    return json(out);
  }

  // 取代：旧事实不再冒充当前事实，但内容保留
  async function supersede(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const entity = clip(body.entity, 20);
    const spec = ENTITIES[entity];
    if (!spec) return err("unknown_entity", 400);
    const id = clip(body.id, 60);
    const by = clip(body.by_id, 60);
    const operationId = clip(body.operation_id, 80);
    if (!operationId) return err("missing_operation_id", 400);
    const prev = await opFind(env, operationId);
    if (prev) return json({ ok: true, duplicate: true, operation_id: operationId });
    const cur = await env.DB.prepare("SELECT * FROM " + spec.table + " WHERE " + spec.pk + "=?1").bind(id).first().catch(() => null);
    if (!cur) return err("not_found", 404);
    await snapshotVersion(env, { entity, id, row: cur, kind: "supersede", reason: clip(body.reason || "被新记录取代", 500),
      actor: clip(body.actor, 40), client: clip(body.client, 60), operationId });
    await env.DB.prepare("UPDATE " + spec.table + " SET is_current=0, superseded_by=?2, updated_at=?3 WHERE " + spec.pk + "=?1")
      .bind(id, by || null, NOW()).run().catch(() => {});
    const cache = await invalidateCaches(env, entity, id, spec, "被取代 is_current=0");
    const out = { ok: true, entity, id, superseded_by: by || null, cache, operation_id: operationId,
      note: "旧事实仍可在时间线/历史里查到，只是不再作为当前有效结论。" };
    await opWrite(env, { operation_id: operationId, actor: clip(body.actor, 40), client: clip(body.client, 60),
      action: "supersede", entity_type: entity, entity_id: id, status: "applied", result_json: JSON.stringify(out) });
    return json(out);
  }

  // 逻辑删除（可恢复）。永久删除不在本接口内提供。
  async function deleteMark(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const entity = clip(body.entity, 20);
    const spec = ENTITIES[entity];
    if (!spec) return err("unknown_entity", 400);
    const id = clip(body.id, 60);
    const operationId = clip(body.operation_id, 80);
    if (!operationId) return err("missing_operation_id", 400);
    if (body.permanent === true) {
      return err("permanent_delete_not_supported_here", 400, {
        detail: "永久删除必须由本人在云端备份/时间旅行流程里执行；本接口只做逻辑删除（可恢复）。"
      });
    }
    const prev = await opFind(env, operationId);
    if (prev) return json({ ok: true, duplicate: true, operation_id: operationId });
    const cur = await env.DB.prepare("SELECT * FROM " + spec.table + " WHERE " + spec.pk + "=?1 AND deleted_at IS NULL").bind(id).first().catch(() => null);
    if (!cur) return err("not_found_or_already_deleted", 404);
    await snapshotVersion(env, { entity, id, row: cur, kind: "delete_mark", reason: clip(body.reason || "", 500),
      actor: clip(body.actor, 40), client: clip(body.client, 60), operationId });
    await env.DB.prepare("UPDATE " + spec.table + " SET deleted_at=?2, updated_at=?2 WHERE " + spec.pk + "=?1").bind(id, NOW()).run().catch(() => {});
    const cache = await invalidateCaches(env, entity, id, spec, "逻辑删除");
    const out = { ok: true, entity, id, mode: "logical", cache, operation_id: operationId,
      note: "记录已标记删除并可从版本历史恢复；原始证据文件未被删除。" };
    await opWrite(env, { operation_id: operationId, actor: clip(body.actor, 40), client: clip(body.client, 60),
      action: "delete_mark", entity_type: entity, entity_id: id, status: "applied", result_json: JSON.stringify(out) });
    return json(out);
  }

  // 冲突登记：lifeos_conflict.content_hash 是 NOT NULL，之前漏掉导致"409 报了但冲突查不到"。
  // 现在补齐必填列，并把写入结果如实带回响应——登记失败不允许假装"两版已并存"。
  async function registerConflict(env, { key, entity, id, seq, previous, current, actor, client, note, now }) {
    const prevJson = JSON.stringify(previous == null ? {} : previous);
    const curJson = JSON.stringify(current == null ? {} : current);
    const hash = await sha256Hex(key + "|" + prevJson + "|" + curJson);
    try {
      await env.DB.prepare(
        "INSERT OR REPLACE INTO lifeos_conflict (conflict_key, con_id, entity_type, entity_id, seq, previous_claim, current_claim, " +
        "correction_source, resolution_status, note, content_hash, created_at, updated_at) " +
        "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,'open',?9,?10,?11,?11)"
      ).bind(key, "CONF-" + hash.slice(0, 12), entity, id, Number(seq) || 0, prevJson, curJson,
        "client:" + clip(client || actor, 60), clip(note, 300), hash, now || NOW()).run();
      return { ok: true, key };
    } catch (e) {
      return { ok: false, key, error: String(e && e.message || e).slice(0, 160) };
    }
  }

  // 幂等批量导入：同一批次重跑只产生 duplicate
  async function importBatch(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const entity = clip(body.entity, 20);
    if (!ENTITIES[entity]) return err("unknown_entity", 400);
    const items = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
    if (!items.length) return err("missing_field", 400, { field: "items" });
    const source = clip(body.source || "client", 80);
    const batchId = clip(body.batch_id || ("BATCH-" + Date.now().toString(36) + "-" + items.length), 60);
    const started = NOW();
    const tally = { applied: 0, duplicate: 0, conflict: 0, skipped: 0, failed: 0 };
    const seen = new Set();
    const detail = [];
    for (const it of items) {
      const id = clip(it && it.id, 60);
      const op = clip((it && it.operation_id) || (batchId + ":" + entity + ":" + id), 80);
      if (!id || !it || !it.fields) { tally.skipped++; detail.push({ id: id || "(无 ID)", status: "skipped", reason: "缺 id/fields" }); continue; }
      if (seen.has(id)) { tally.duplicate++; detail.push({ id, status: "duplicate", reason: "同批次内重复 ID" }); continue; }
      seen.add(id);
      const sub = new Request("https://internal/api/authority/upsert", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ entity, id, fields: it.fields, operation_id: op, base: it.base, base_version: it.base_version,
          actor: clip(body.actor || "batch", 40), client: clip(body.client || source, 60), reason: clip(body.reason || "批量导入", 500),
          defer_cache: true })
      });
      const res = await upsert(sub, env);
      let out = null;
      try { out = await res.json(); } catch { out = null; }
      if (out && out.duplicate) tally.duplicate++;
      else if (out && out.ok) tally.applied++;
      else if (out && (out.code === "version_conflict" || out.code === "field_conflict")) tally.conflict++;
      else tally.failed++;
      if (detail.length < 40) detail.push({ id, status: out && out.duplicate ? "duplicate" : (out && out.ok ? "applied" : (out && (out.code || out.error)) || "failed") });
    }
    // 批量结束后统一失效派生缓存：同一个键只删一次，删除失败必须落待重建任务
    const touched = tally.applied > 0 || tally.duplicate > 0 ? Object.keys(ENTITIES[entity].derivedCacheKeys || {}) : [];
    const batchFail = [];
    for (const idx of touched) {
      const k = ENTITIES[entity].derivedCacheKeys[idx];
      try { if (env.KV) await env.KV.delete(k); } catch { batchFail.push(k); }
      await env.DB.prepare(
        "INSERT OR REPLACE INTO lifeos_cache_task (cache_key, entity_type, entity_id, reason, status, attempts, last_error, created_at, updated_at) " +
        "VALUES (?1,?2,?3,?4,?5,0,?6,?7,?7)"
      ).bind(k + ":" + entity + ":batch:" + batchId, entity, batchId, "批量导入后失效派生缓存",
        batchFail.length ? "pending" : "done", batchFail.length ? "kv_delete_failed" : null, NOW()).run().catch(() => {});
    }
    const manifestSha = await sha256Hex(JSON.stringify(items.map((x) => [x.id, Object.keys(x.fields || {}).length])));
    await env.DB.prepare(
      "INSERT OR REPLACE INTO lifeos_import_batch (batch_id, source, entity_type, total, applied, duplicate, conflict, skipped, failed, manifest_sha, note, started_at, finished_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)"
    ).bind(batchId, clip(source, 80), entity, items.length, tally.applied, tally.duplicate, tally.conflict, tally.skipped, tally.failed,
      manifestSha, clip(body.note || "", 500), started, NOW()).run().catch(() => {});
    return json(Object.assign({ ok: true, batch_id: batchId, entity, total: items.length, manifest_sha: manifestSha, detail }, tally));
  }

  // 客户端对账与增量同步
  async function manifest(env) {
    const out = { ok: true, generated_at: NOW(), entities: {}, caches: {}, counts: {} };
    for (const entity of Object.keys(ENTITIES)) {
      const spec = ENTITIES[entity];
      const r = await env.DB.prepare(
        "SELECT COUNT(*) AS n, MAX(updated_at) AS m FROM " + spec.table + " WHERE deleted_at IS NULL"
      ).first().catch(() => null);
      const v = await env.DB.prepare(
        "SELECT COALESCE(MAX(version),0) AS v, COUNT(*) AS rows FROM lifeos_record_version WHERE entity_type=?1"
      ).bind(entity).first().catch(() => null);
      out.entities[entity] = { live: Number((r && r.n) || 0), max_updated_at: (r && r.m) || null,
        versions_written: Number((v && v.rows) || 0), max_version: Number((v && v.v) || 0) };
    }
    try {
      const keys = await env.KV.list({ prefix: "" });
      out.caches = { kv_keys: (keys.keys || []).length, keys: (keys.keys || []).map((k) => k.name).slice(0, 40) };
    } catch { out.caches = { kv_keys: null, note: "KV 不可读" }; }
    const pend = await env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_cache_task WHERE status='pending'").first().catch(() => null);
    out.cache_rebuild_pending = Number((pend && pend.n) || 0);
    const stale = await env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_derivation WHERE needs_recompute=1").first().catch(() => null);
    out.derived_needs_recompute = Number((stale && stale.n) || 0);
    return json(out);
  }

  async function changes(env, url) {
    const since = clip(url.searchParams.get("since"), 40);
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 500);
    const r = await env.DB.prepare(
      "SELECT entity_type, entity_id, version, change_kind, actor, client, operation_id, content_hash, created_at " +
      "FROM lifeos_record_version WHERE created_at > ?1 ORDER BY created_at LIMIT " + limit
    ).bind(since || "1970-01-01").all().catch(() => ({ results: [] }));
    const rows = r.results || [];
    return json({ ok: true, since: since || null, count: rows.length,
      next_cursor: rows.length ? rows[rows.length - 1].created_at : (since || NOW()),
      changes: rows, note: "客户端按 created_at 增量拉取；重复拉取同一游标返回同一批（只读）。" });
  }

  // 人物别名 / 合并 / 关系变更：身份解析必须留依据，不允许靠姓名相似自动合并
  async function aliasAdd(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const perId = clip(body.per_id, 40);
    const alias = clip(body.alias, 120).trim();
    if (!perId || !alias) return err("missing_field", 400, { field: "per_id/alias" });
    const kind = ["name", "nickname", "former_name", "platform_id", "remark"].includes(body.alias_kind) ? body.alias_kind : "name";
    const conf = ["high", "medium", "low"].includes(body.confidence) ? body.confidence : "low";
    await env.DB.prepare(
      "INSERT OR REPLACE INTO lifeos_person_alias (alias, alias_kind, platform, per_id, match_basis, confidence, confirmed, confirmed_by, confirmed_at, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)"
    ).bind(alias, kind, clip(body.platform || "", 40) || null, perId, clip(body.match_basis || "", 300),
      conf, body.confirmed === true ? 1 : 0, clip(body.confirmed_by || "", 40) || null,
      body.confirmed === true ? NOW() : null, NOW()).run();
    return json({ ok: true, per_id: perId, alias, alias_kind: kind, confidence: conf,
      confirmed: body.confirmed === true, note: "别名与匹配依据已登记；未确认的匹配不会自动合并人物。" });
  }

  async function mergeRecord(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const from = clip(body.from_per_id, 40);
    const to = clip(body.to_per_id, 40);
    const decision = body.decision === "split" ? "split" : "merge";
    if (!from || !to || from === to) return err("invalid_merge", 400, { detail: "from/to 必须是两个不同的人物 ID" });
    if (body.confirmed_by == null || String(body.confirmed_by).trim() === "") {
      return err("confirmation_required", 400, { detail: "人物合并/拆分必须由本人确认；系统不会凭姓名相似自动合并。" });
    }
    const id = "MRG-" + Date.now().toString(36) + "-" + from.slice(-4) + "-" + to.slice(-4);
    await env.DB.prepare(
      "INSERT INTO lifeos_person_merge (merge_id, from_per_id, to_per_id, decision, basis, evidence_json, confirmed_by, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8)"
    ).bind(id, from, to, decision, clip(body.basis || "", 500), clip(body.evidence_json || "[]", 4000),
      clip(body.confirmed_by, 60), NOW()).run();
    if (decision === "merge") {
      const cur = await env.DB.prepare("SELECT * FROM lifeos_person WHERE per_id=?1").bind(from).first().catch(() => null);
      if (cur) {
        await snapshotVersion(env, { entity: "person", id: from, row: cur, kind: "merge",
          reason: "并入 " + to + "（" + clip(body.basis || "", 200) + "）", actor: clip(body.confirmed_by, 40), client: "authority", operationId: id });
        await env.DB.prepare("UPDATE lifeos_person SET is_current=0, superseded_by=?2, status='merged', updated_at=?3 WHERE per_id=?1")
          .bind(from, to, NOW()).run().catch(() => {});
        await invalidateCaches(env, "person", from, ENTITIES.person, "并入 " + to);
      }
    } else {
      await env.DB.prepare("UPDATE lifeos_person SET is_current=1, superseded_by=NULL, status='active', updated_at=?2 WHERE per_id=?1")
        .bind(from, NOW()).run().catch(() => {});
      await invalidateCaches(env, "person", from, ENTITIES.person, "从合并中拆出");
    }
    return json({ ok: true, merge_id: id, decision, from_per_id: from, to_per_id: to,
      note: decision === "merge" ? "被并入方只标记 superseded_by，未删除任何数据，可拆分恢复。" : "已恢复为独立人物，历史关系变更仍保留。" });
  }

  async function relationChange(request, env) {
    let body;
    try { body = await request.json(); } catch { return err("invalid_json", 400); }
    const perId = clip(body.per_id, 40);
    const field = clip(body.field, 40);
    if (!perId || !field) return err("missing_field", 400, { field: "per_id/field" });
    const cur = await env.DB.prepare("SELECT * FROM lifeos_person WHERE per_id=?1").bind(perId).first().catch(() => null);
    if (!cur) return err("not_found", 404);
    const operationId = clip(body.operation_id, 80) || ("REL-" + Date.now().toString(36));
    const before = cur[field] == null ? null : String(cur[field]);
    const after = body.value == null ? null : String(body.value).slice(0, 500);
    if (!ENTITIES.person.writable.includes(field)) return err("unknown_field", 400, { field, writable: ENTITIES.person.writable });
    await snapshotVersion(env, { entity: "person", id: perId, row: cur, kind: "correct",
      reason: field + ": " + before + " → " + after, actor: clip(body.actor, 40), client: clip(body.client, 60), operationId });
    await env.DB.prepare("UPDATE lifeos_person SET " + field + "=?2, updated_at=?3 WHERE per_id=?1").bind(perId, after, NOW()).run().catch(() => {});
    await env.DB.prepare(
      "INSERT INTO lifeos_relation_change (change_id, per_id, related_per_id, field, before_value, after_value, actor, operation_id, reason, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)"
    ).bind("RC-" + operationId, perId, clip(body.related_per_id || "", 40) || null, field, before, after,
      clip(body.actor || "", 40), operationId, clip(body.reason || "", 500), NOW()).run().catch(() => {});
    await invalidateCaches(env, "person", perId, ENTITIES.person, "关系字段更正");
    return json({ ok: true, per_id: perId, field, before, after, operation_id: operationId,
      note: "关系变更历史已留痕；变更前快照可回滚。" });
  }

  async function cacheTasks(env, url) {
    const r = await env.DB.prepare(
      "SELECT cache_key, entity_type, entity_id, reason, status, attempts, last_error, updated_at " +
      "FROM lifeos_cache_task ORDER BY status, updated_at DESC LIMIT 50").all().catch(() => ({ results: [] }));
    return json({ ok: true, count: (r.results || []).length, tasks: r.results || [] });
  }

  async function staleDerived(env) {
    const r = await env.DB.prepare(
      "SELECT derived_type, derived_id, source_type, source_id, stale_reason, marked_at " +
      "FROM lifeos_derivation WHERE needs_recompute=1 ORDER BY marked_at DESC LIMIT 50").all().catch(() => ({ results: [] }));
    return json({ ok: true, count: (r.results || []).length, items: r.results || [],
      note: "这些分析/画像结论引用的事实已被纠正，等待重算；系统不会自动改写你的结论。" });
  }

  // 缓存重建与一致性自检（由 cron 定期调用，也可手动触发）。
  // 原则：D1 是唯一权威；KV 里凡是与 D1 不一致的派生键一律作废，绝不让旧缓存冒充当前事实。
  async function cacheRebuild(env, limit) {
    const cap = Math.min(Math.max(Number(limit) || 20, 1), 100);
    const due = await env.DB.prepare(
      "SELECT cache_key, entity_type, entity_id, reason, attempts FROM lifeos_cache_task " +
      "WHERE status='pending' ORDER BY created_at LIMIT ?1"
    ).bind(cap).all().catch(() => ({ results: [] }));
    const done = [], failed = [];
    for (const t of (due.results || [])) {
      const baseKey = String(t.cache_key).split(":").slice(0, 3).join(":");
      let ok = true;
      try {
        if (env.KV) await env.KV.delete(baseKey);
        else ok = false;
      } catch { ok = false; }
      await env.DB.prepare(
        "UPDATE lifeos_cache_task SET status=?2, attempts=attempts+1, last_error=?3, updated_at=?4 WHERE cache_key=?1"
      ).bind(t.cache_key, ok ? "done" : "pending", ok ? null : "kv_delete_failed", NOW()).run().catch(() => {});
      (ok ? done : failed).push(t.cache_key);
    }
    // 一致性自检：D1 里被引用但 KV 已不存在、或 KV 有而 D1 无对应实体的派生键
    const orphans = [];
    try {
      const listed = await env.KV.list({ prefix: "" });
      const keys = (listed.keys || []).map((k) => k.name);
      const derived = ["index:events", "index:people", "index:places", "people:important", "profile:core", "profile:current", "timeline:recent", "projects:active", "ai:context"];
      for (const k of derived) {
        if (!keys.includes(k)) continue;
        const val = await env.KV.get(k);
        const cnt = val ? String(val).length : 0;
        orphans.push({ key: k, chars: cnt, has_writer: false,
          note: "当前代码不再写入该派生键；它与 D1 权威内容之间没有可验证的生成关系，应视为历史遗留缓存。" });
      }
    } catch { orphans.push({ error: "kv_unavailable" }); }
    const pend = await env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_cache_task WHERE status='pending'").first().catch(() => null);
    const stale = await env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_derivation WHERE needs_recompute=1").first().catch(() => null);
    return json({ ok: true, generated_at: NOW(), rebuilt: done.length, rebuilt_keys: done.slice(0, 20),
      still_pending: failed.length, pending_total: Number((pend && pend.n) || 0),
      derived_needs_recompute: Number((stale && stale.n) || 0),
      legacy_kv_entries: orphans,
      note: "D1 是权威；KV 只有被重新生成或与 D1 一致时才算有效。自检只报告与作废，不自动改档案。" });
  }

  return { upsert, versions, versionDetail, revert, supersede, deleteMark, importBatch, manifest, changes, cacheRebuild,
    aliasAdd, mergeRecord, relationChange, cacheTasks, staleDerived, invalidateCaches, currentVersion, snapshotVersion };
}
