// 文档身份与生命周期：权威层的一等公民。
//
// 2026-11-10 起，documents 不再只是“有正文就算数”：
//   layer          raw / curated / derived / system
//   authority      L1 本人确认 / L2 一手 / L3 派生 / L4 参考
//   canonical      同一 logical_key 只能有一个 1
//   quality_state  draft / verified / canonical / supplement / archived
//   batch_id       哪一批产出（qwen_20261106 / code_20261109 / legacy_20261104…）
//   source_model   哪个模型/工具产出（qwen-office / deterministic-code / null）
//
// 目的不是多几张表，而是让检索、清理、导入都能回答“哪一份算数”。
// 规则刻意保持纯函数；数据库写入由 upload 路径统一加门禁。

export const DOC_LAYERS = ["raw", "curated", "derived", "system"];
export const DOC_AUTHORITIES = ["L1", "L2", "L3", "L4"];
export const DOC_QUALITY_STATES = ["draft", "verified", "canonical", "supplement", "archived"];

const MULTI_RE = /^(庄|团团)_多维报告_(.+)_(20\d{6})\.md$/;
const STATUS_TS_RE = /^SYSTEM_STATUS-(\d{8})-(\d{6})\.md$/;
const WECHAT_CLEAN_RE = /^(.*)_清洗版(?:_(part\d+))?\.md$/;
const WECHAT_REPORT_RE = /^(.*)_分析报告\.md$/;
const VERSIONED_RE = /^(总时间线|人物画像)_.*_(v\d+)\.md$/;

function baseName(p) {
  const s = String(p || "").replace(/\\/g, "/");
  return s.split("/").pop() || s;
}

function statusStamp(title) {
  const m = STATUS_TS_RE.exec(String(title || ""));
  return m ? m[1] + m[2] : "";
}

export function statusTitleNewer(newTitle, oldTitle) {
  const a = statusStamp(newTitle);
  const b = statusStamp(oldTitle);
  if (!a) return false;
  if (!b) return true;
  return a > b;
}

function versionOf(title) {
  const m = /_v(\d+)\.md$/i.exec(String(title || ""));
  return m ? Number(m[1]) : 0;
}

// 从标题/分类推导一份文档的默认身份。显式传入的字段优先。
// 这是“旧文档回填”和“新上传默认值”共用的唯一规则，避免两处各漂一套。
export function deriveDocumentMeta(input = {}) {
  const path = String(input.path || "");
  const title = String(input.title || baseName(path));
  const category = String(input.category || "uncategorized");
  const docId = String(input.doc_id || "");
  const source = String(input.source || "");

  let layer = "curated";
  let authority = "L2";
  let canonical = 1;
  let quality = "verified";
  let logical = docId || title;
  let batch = "legacy_20261104";
  let model = null;
  let supersedes = null;

  // 系统状态：只留最新一份 canonical；旧快照归档。是否是“最新”由写入路径再比一次标题时间。
  if (category === "system_status" || /^SYSTEM_STATUS/i.test(title)) {
    layer = "system";
    authority = "L4";
    logical = "system|status";
    canonical = STATUS_TS_RE.test(title) ? 1 : 0;
    quality = canonical ? "verified" : "archived";
    batch = "status_20261105";
    model = "status-push";
  } else if (category === "manual") {
    layer = "system";
    authority = "L4";
    logical = "system|manual|guide";
    batch = "manual_20261105";
    model = "manual-push";
  } else if (category === "correction") {
    layer = "system";
    authority = "L2";
    logical = "system|correction|" + (title.replace(/\.md$/i, "") || docId);
    batch = "correction";
    model = "correction";
  } else if (category === "时间线" || category === "画像") {
    layer = "curated";
    authority = "L3";
    const kind = category === "时间线" ? "时间线" : "画像";
    const full = title.includes("全量");
    logical = kind + "|" + (full ? "全量" : "微信");
    canonical = versionOf(title) >= 2 ? 1 : 0;
    quality = canonical ? "verified" : "archived";
    batch = (kind === "时间线" ? "timeline" : "profile") + "_v" + (versionOf(title) || 1);
    model = "derived-v" + (versionOf(title) || 1);
  } else if (MULTI_RE.test(title)) {
    const m = MULTI_RE.exec(title);
    const who = m[1];
    const dim = m[2];
    const stamp = m[3];
    layer = "derived";
    authority = "L3";
    logical = "微信|" + who + "|多维报告|" + dim;
    // 20261106 是千问模型抽取；20261109 是确定性代码抽取，已记录约 10–15% 维度误判。
    // 现阶段只让 1106 进 canonical，1109 作为 supplement，升档时才用。
    canonical = stamp === "20261106" ? 1 : 0;
    quality = canonical ? "verified" : "supplement";
    batch = stamp === "20261106" ? "qwen_20261106" : "code_20261109";
    model = stamp === "20261106" ? "qwen-office" : "deterministic-code";
  } else if (category === "微信") {
    const clean = WECHAT_CLEAN_RE.exec(title);
    const report = WECHAT_REPORT_RE.exec(title);
    if (clean) {
      layer = "raw";
      authority = "L2";
      logical = "微信|" + clean[1] + "|清洗版" + (clean[2] ? "|" + clean[2] : "");
      batch = "wechat_clean_20261104";
      model = "export";
    } else if (report) {
      layer = "curated";
      authority = "L3";
      logical = "微信|" + report[1] + "|分析报告";
      batch = "wechat_report_20261104";
      model = "qwen-office";
    } else if (title === "_进度.md") {
      layer = "system";
      authority = "L4";
      logical = "system|progress";
      canonical = 0;
      quality = "archived";
      batch = "wechat_progress";
      model = "code";
    } else {
      layer = "derived";
      authority = "L3";
      logical = "微信|" + title;
      batch = "wechat_derived_20261104";
      model = "derived";
    }
  } else if (category === "OCR") {
    if (title.includes("分析报告")) {
      layer = "curated";
      authority = "L3";
      model = "qwen-office";
    } else {
      layer = "raw";
      authority = "L2";
      model = "ocr";
    }
    logical = docId || ("OCR|" + title);
    batch = "ocr_20261103";
  } else if (category === "校验报告") {
    layer = "system";
    authority = "L4";
    logical = "system|verification";
    canonical = 0;
    quality = "archived";
    batch = "verification";
    model = "code";
  } else if (category === "回忆录") {
    if (title.includes("分析报告")) {
      layer = "curated";
      authority = "L3";
      model = "qwen-office";
    } else {
      layer = "curated";
      authority = "L2";
      model = "oral";
    }
    logical = docId || ("回忆录|" + title);
    batch = "memoir_20261104";
  } else if (/分析报告|多维报告/.test(title)) {
    layer = "curated";
    authority = "L3";
    logical = docId || ("report|" + title);
    batch = "report_20261104";
    model = "qwen-office";
  } else if (/清洗版|逐笔|原始|素材/.test(title) || category === "账单") {
    layer = "raw";
    authority = "L2";
    logical = docId || (category + "|" + title);
    batch = "raw_20261104";
    model = "export";
  } else {
    layer = "curated";
    authority = "L2";
    logical = docId || (category + "|" + title);
    batch = source.includes("mobile_upload") ? "mobile_upload" : "curated_20261104";
    model = source.includes("mobile_upload") ? "mobile" : null;
  }

  // 显式字段优先；canonical 允许 0/1/false/true。
  if (input.canonical !== undefined) {
    canonical = input.canonical === true || input.canonical === 1 || input.canonical === "1" ? 1 : 0;
    if (!input.quality_state) quality = canonical ? "verified" : "archived";
  }
  return {
    logical_key: String(input.logical_key || logical || docId || title),
    layer: String(input.layer || layer),
    authority: String(input.authority || authority),
    canonical,
    quality_state: String(input.quality_state || quality),
    batch_id: input.batch_id ? String(input.batch_id) : batch,
    source_model: input.source_model ? String(input.source_model) : model,
    supersedes_doc_id: input.supersedes_doc_id ? String(input.supersedes_doc_id) : supersedes,
    meta_note: input.meta_note ? String(input.meta_note) : null
  };
}

// 事发时间兜底解析（2026-11-22）：上传方没显式给 occurred_at 时，从**原文自己写明**的日期取，
// 绝不推算——原文没写就返回 null。这是 11-22 审计发现的根因：两个上传入口只从 body.occurred_at
// 取值，而微信逐条（`| 2021-11-19 |`）、账单逐笔、time_range 里明明有日期，全部漏存。
// 优先级：显式 occurred_at > time_range 起点（完整日 > 年月）> 正文首个完整日期。
// 月精度补 -01 只用于 D1 按日排序，语义仍是"该月"，不伪装成"1 号发生"。
export function deriveOccurredAt(explicit, timeRange, content) {
  const own = String(explicit || "").trim();
  if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(own)) return own;
  const tr = String(timeRange || "");
  const full = tr.match(/(19|20)\d{2}-\d{2}-\d{2}/);
  if (full) return full[0];
  const mon = tr.match(/(19|20)\d{2}-\d{2}(?!\d)/);
  if (mon) return mon[0] + "-01";
  const body = String(content || "").match(/(19|20)\d{2}-\d{2}-\d{2}/);
  return body ? body[0] : null;
}

// 检索默认只看当前有效版本。新写入若忘了给 metadata，canonical 默认 0 / draft，
// 会被挡在默认检索之外——这是刻意的门禁，不是 bug。
export const DOC_CANONICAL_SQL = "(canonical = 1 AND quality_state IN ('verified','canonical'))";

export function canonicalSql(alias = "") {
  const p = alias ? alias + "." : "";
  return "(" + p + "canonical = 1 AND " + p + "quality_state IN ('verified','canonical'))";
}

// 系统状态快照：新标题比现有 canonical 旧时，不允许顶掉最新一份。
export async function prepareMetaForInsert(env, meta, title) {
  if (meta.logical_key !== "system|status" || !meta.canonical) return meta;
  try {
    const cur = await env.DB.prepare(
      "SELECT title FROM documents WHERE logical_key = ? AND canonical = 1 AND COALESCE(deleted_at,'') = '' ORDER BY title DESC LIMIT 1"
    ).bind(meta.logical_key).first();
    if (cur && !statusTitleNewer(title, cur.title)) {
      meta.canonical = 0;
      meta.quality_state = "archived";
      meta.meta_note = "older status snapshot";
    }
  } catch { /* 迁移未到位时按传入值写入；不让上传整体失败 */ }
  return meta;
}

// 同一 logical_key 的旧 canonical 先归档，再插新 canonical。调用方应把这两步放进同一个 batch。
export function archiveCanonicalStmt(env, meta) {
  if (!meta || !meta.canonical || !meta.logical_key) return null;
  return env.DB.prepare(
    "UPDATE documents SET canonical = 0, quality_state = 'archived' " +
    "WHERE logical_key = ? AND canonical = 1 AND COALESCE(deleted_at,'') = ''"
  ).bind(meta.logical_key);
}

// 唯一的 documents 写入语句。两个上传入口（/api/upload 与 kit/upload）都走这里，
// 以后加字段只改一处，避免“门禁在一处、旧 SQL 在另一处”再次漂移。
export async function insertDocumentRow(env, rec, meta) {
  const stmt = env.DB.prepare(
    "INSERT INTO documents (doc_id, path, title, category, source, time_range, content, body_md, body_bytes, sha256, " +
    "status, created, updated, created_at, updated_at, deleted_at, occurred_at, recorded_at, " +
    "logical_key, layer, authority, canonical, quality_state, batch_id, source_model, supersedes_doc_id, meta_note) " +
    "VALUES (?,?,?,?,?,?,?,?,?,?, 'active', ?,?,?,?, NULL, ?,?, ?,?,?,?,?,?,?,?,?)"
  ).bind(
    rec.doc_id, rec.path, rec.title || "", rec.category || "uncategorized",
    rec.source || null, rec.time_range || null, rec.content || "",
    // 2026-11-19 停止双写：body_md 曾是 content 的逐字副本（实测 719/719 行全等），
    // 一列 40.4 MB、两列 80.7 MB，而读侧全部写成 `content || body_md` 的兜底形式，
    // 正文只在 content 一处活着就够了。doc_chunks 的 char_start/char_end 偏移、
    // 检索打分、批量摘要都读 content，所以留 content、清 body_md。
    // 完整性链不断：sha256 仍是正文哈希、body_bytes 仍是真实字节数，
    // 备份/对账脚本改为按 content 复算（见 scripts/restore_drill.mjs 等）。
    // body_md NOT NULL，故写空串而不是 NULL。要恢复双写只改这一行。
    "",
    Number(rec.body_bytes || 0), rec.sha256 || "",
    rec.created, rec.updated, rec.created_at || rec.created, rec.updated_at || rec.updated,
    rec.occurred_at || null, rec.recorded_at || rec.updated,
    meta.logical_key, meta.layer, meta.authority, meta.canonical, meta.quality_state,
    meta.batch_id, meta.source_model, meta.supersedes_doc_id, meta.meta_note
  );
  const archive = archiveCanonicalStmt(env, meta);
  const results = archive ? await env.DB.batch([archive, stmt]) : [await stmt.run()];
  return results[results.length - 1];
}
