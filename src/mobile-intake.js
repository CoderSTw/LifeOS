// 手机上传统一入口（2026-11-29）
//
// 铁律（Owner 拍板）：
//   · 照片原图只做临时输入，绝不进档案库 / D1 / R2 / KV；
//   · 用户可见库里只有 md，txt/csv/json/log 与 OCR 文本最终都落成 md；
//   · 大类固定「手机上传」，细分粗粒度，一类一个连续 md；
//   · 规则先判，判不出立即调免费模型（非 drain），失败回落 other；
//   · 细分类型必须手动确认；确认前在「手机上传/待确认」，确认后追加到细分 md。
//
// 本模块只存轻量状态（mobile_intake_items）：状态、指针、类型、短标题、hash。
// 不存图片，不存 OCR 大段原文；正文永远只在 documents 的 md 里。

import { callModel } from "./model-router.js";
import {
  deriveDocumentMeta, deriveOccurredAt, insertDocumentRow
} from "./document-meta.js";
import { markDirty } from "./snapshot.js";

// ---------------------------------------------------------------- 细分类型注册表
// 新增场景只加这里一项，不改上传主流程。
export const MOBILE_INTAKE_TYPES = Object.freeze([
  {
    key: "food", label: "今日饮食", dir: "今日饮食", category: "手机上传:今日饮食",
    hint: "饭菜、外卖、小票、包装、营养",
    re: /早餐|午餐|晚餐|夜宵|外卖|小票|菜单|营养|热量|卡路里|鸡胸|米饭|面条|蔬菜|饭菜|食物|kcal/i
  },
  {
    key: "note", label: "随手记", dir: "随手记", category: "手机上传:随手记",
    hint: "备忘、便签、手写、摘录、名言",
    re: /备忘|便签|手写|备忘录|随手记|名言|摘录|摘抄|语录|待办|提醒自己/
  },
  {
    key: "exam", label: "体检报告", dir: "体检报告", category: "手机上传:体检报告",
    hint: "体检、检查报告、化验单",
    re: /体检报告|体检|健康检查|化验单|检验报告|检查报告/
  },
  {
    key: "clip", label: "网页剪藏", dir: "网页剪藏", category: "手机上传:网页剪藏",
    hint: "网页、链接、截图里的文章",
    re: /https?:\/\/|网页|链接|剪藏|文章|公众号/
  },
  {
    key: "other", label: "其他", dir: "其他", category: "手机上传:其他",
    hint: "暂时放这，之后可以改类型",
    re: null
  }
]);

const TYPE_KEYS = MOBILE_INTAKE_TYPES.map((t) => t.key);

function typeOf(key) {
  return MOBILE_INTAKE_TYPES.find((t) => t.key === key) || MOBILE_INTAKE_TYPES[MOBILE_INTAKE_TYPES.length - 1];
}

function typeLabel(key) { return typeOf(key).label; }

// ---------------------------------------------------------------- 小工具
function s(v, n = 200) { return String(v === undefined || v === null ? "" : v).slice(0, n); }
function nowIso() { return new Date().toISOString().replace("T", " ").slice(0, 19); }
function beijingDay() { return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); }
function uuid() {
  try { return globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2); }
  catch { return String(Date.now()) + Math.random().toString(16).slice(2); }
}
function fail(code, message, extra = {}) {
  const body = Object.assign({ ok: false, error: code, code, message }, extra);
  return new Response(JSON.stringify(body), {
    status: 400, headers: { "content-type": "application/json; charset=utf-8" }
  });
}
function bytesOf(text) { return new TextEncoder().encode(String(text || "")).length; }

async function sha256(text) {
  const enc = new TextEncoder().encode(String(text || ""));
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function one(env, sql, ...binds) {
  const r = await env.DB.prepare(sql).bind(...binds).first();
  return r || null;
}
async function all(env, sql, ...binds) {
  const r = await env.DB.prepare(sql).bind(...binds).all();
  return (r && r.results) || [];
}
async function run(env, sql, ...binds) {
  return await env.DB.prepare(sql).bind(...binds).run();
}

function sourceLabel(source) {
  if (source === "camera") return "相机";
  if (source === "photo") return "相册";
  if (source === "image_ocr") return "照片 OCR";
  return "文件";
}

// ---------------------------------------------------------------- md 归一化
// 库里只有 md：md 原文直存；txt/csv/json/log 包成“原样文本”md；图片 OCR 文本由 block 结构化。
export function normalizeToMd(input = {}) {
  const raw = String(input.content || "");
  const name = s(input.title || input.file_name || "手机上传", 200).replace(/[\r\n]+/g, " ");
  const kind = s(input.source_kind || "text", 40);
  if (kind === "image_ocr") return raw.trim();
  if (/\.md$/i.test(name) || kind === "md") return raw;
  return "# " + name + "\n\n以下为原样文本：\n\n" + raw.trim() + "\n";
}

function keywordText(value) {
  const arr = Array.isArray(value) ? value : String(value || "").split(/[,，、\s]/);
  return arr.map((x) => String(x).replace(/^#/, "").trim()).filter(Boolean).slice(0, 6)
    .map((x) => "#" + x).join(" ");
}

function recordBlock(input) {
  const id = input.intake_id;
  const label = typeLabel(input.type);
  const preview = String(input.text || "").replace(/\s+/g, " ").trim().slice(0, 120);
  const summary = s(input.summary, 160);
  const keywords = keywordText(input.keywords);
  const meta = [
    "- 来源：" + input.source_text,
    "- 细分：" + label + "（" + input.status + "）",
    "- 观测时间：" + input.observed_at,
    "- 原文件：" + s(input.title || "手机上传", 120),
    "- 原文片段：" + (preview || "（空）")
  ];
  if (summary) meta.push("- 摘要：" + summary);
  if (keywords) meta.push("- 关键词：" + keywords);
  return [
    "<!-- intake:" + id + " -->",
    "## " + input.observed_at + " " + label,
    "",
    meta.join("\n"),
    "",
    String(input.text || "").trim(),
    "<!-- /intake:" + id + " -->"
  ].join("\n") + "\n";
}

// ---------------------------------------------------------------- 细分建议
export function suggestTypeByRule(title, text) {
  const head = String(title || "") + "\n" + String(text || "").slice(0, 1500);
  for (const t of MOBILE_INTAKE_TYPES) {
    if (t.re && t.re.test(head)) return t.key;
  }
  return "";
}

export async function suggestType(env, title, text) {
  const byRule = suggestTypeByRule(title, text);
  if (byRule) return { type: byRule, source: "rule" };
  // 规则判不出 → 立即用免费额度（普通链，非 drain），只传短文本，不传图。
  try {
    const r = await callModel(env, {
      messages: [
        {
          role: "system",
          content: "你是手机上传分类器。只输出一个类型 key，不要解释、不要标点。可选：" + TYPE_KEYS.join("、") + "。饭菜单小票归 food；备忘手写摘录归 note；体检化验归 exam；网页链接归 clip；都不像归 other。"
        },
        { role: "user", content: "标题：" + s(title, 120) + "\n正文开头：" + String(text || "").slice(0, 700) }
      ],
      maxTokens: 16, temperature: 0, timeoutMs: 12000
    });
    const raw = String((r && r.text) || "").trim().toLowerCase();
    for (const k of TYPE_KEYS) if (raw === k || raw.indexOf(k) >= 0) return { type: k, source: "model" };
    const zh = String((r && r.text) || "").trim();
    for (const t of MOBILE_INTAKE_TYPES) if (zh.indexOf(t.label) >= 0) return { type: t.key, source: "model" };
  } catch {}
  return { type: "other", source: "fallback" };
}

// ---------------------------------------------------------------- md 文档写入
function docMeta(opts) {
  const meta = deriveDocumentMeta({
    doc_id: opts.doc_id, path: opts.path, title: opts.title,
    category: opts.category, source: opts.source || "mobile_intake",
    logical_key: opts.logical_key || opts.path,
    layer: opts.layer || "curated",
    authority: opts.authority || "L2",
    canonical: opts.canonical === undefined ? 1 : opts.canonical,
    quality_state: opts.quality_state || "verified",
    batch_id: opts.batch_id || "mobile_intake",
    source_model: opts.source_model || "mobile"
  });
  return meta;
}

async function appendBlockToDoc(env, path, block, opts) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await one(env,
      "SELECT doc_id, content, sha256, body_bytes FROM documents WHERE path=? AND COALESCE(deleted_at,'')='' LIMIT 1",
      path);
    if (!row) {
      // 上一块被摘掉后这类连续 md 会整篇软删（removeBlockFromDoc），但 path 有 UNIQUE，
      // 直接 INSERT 必撞约束 → 2026-11-30 真机「kit_error」根因：确认归档后再上传必炸。
      // 正确做法：复活软删空壳并复用，路径、meta 都不变。
      const ghost = await one(env,
        "SELECT doc_id FROM documents WHERE path=? LIMIT 1", path);
      if (ghost) {
        const content = block.trim() + "\n";
        const now = nowIso();
        const res = await run(env,
          "UPDATE documents SET content=?, body_bytes=?, sha256=?, status='active', deleted_at=NULL, " +
          "updated=?, updated_at=? WHERE doc_id=?",
          content, bytesOf(content), await sha256(content), now, now, ghost.doc_id);
        if (res && res.meta && res.meta.changes !== 0) return { doc_id: ghost.doc_id, created: true };
        continue;
      }
      const docId = "doc_" + uuid();
      const content = block.trim() + "\n";
      const meta = docMeta(Object.assign({}, opts, { doc_id: docId, path }));
      await insertDocumentRow(env, {
        doc_id: docId, path, title: opts.title || path.split("/").pop(),
        category: opts.category, source: opts.source || "mobile_intake",
        time_range: opts.observed_at || "", content, body_bytes: bytesOf(content),
        sha256: await sha256(content), created: nowIso(), updated: nowIso(),
        created_at: nowIso(), updated_at: nowIso(),
        occurred_at: opts.observed_at || null, recorded_at: nowIso()
      }, meta);
      return { doc_id: docId, created: true };
    }
    const old = String(row.content || "");
    const next = old.replace(/\s+$/, "") + "\n\n" + block.trim() + "\n";
    const res = await run(env,
      "UPDATE documents SET content=?, body_bytes=?, sha256=?, updated=?, updated_at=? WHERE doc_id=? AND content=?",
      next, bytesOf(next), await sha256(next), nowIso(), nowIso(), row.doc_id, old);
    if (res && res.meta && res.meta.changes !== 0) return { doc_id: row.doc_id, created: false };
  }
  throw new Error("intake_append_conflict");
}

async function removeBlockFromDoc(env, docId, intakeId) {
  if (!docId) return { removed: false };
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await one(env,
      "SELECT doc_id, content FROM documents WHERE doc_id=? AND COALESCE(deleted_at,'')='' LIMIT 1",
      docId);
    if (!row) return { removed: false };
    const content = String(row.content || "");
    const startMark = "<!-- intake:" + intakeId + " -->";
    const endMark = "<!-- /intake:" + intakeId + " -->";
    const a = content.indexOf(startMark);
    const b = content.indexOf(endMark);
    if (a < 0 || b < 0) return { removed: false };
    const next = (content.slice(0, a) + content.slice(b + endMark.length)).replace(/^\n{3,}/, "\n\n").trim();
    const now = nowIso();
    if (!next) {
      // 软删空壳写 sha256=''（列 NOT NULL）。生产库 uq_documents_sha256 必须是
      // **部分唯一索引**（migration 0064）：全列唯一时空壳之间互撞，
      // 第二个待确认文档清空必炸，条目永远删不掉（2026-12-05 横幅 bug 根因）。
      const res = await run(env,
        "UPDATE documents SET content='', body_bytes=0, sha256='', deleted_at=?, updated=?, updated_at=? WHERE doc_id=? AND content=?",
        now, now, now, docId, content);
      if (res && res.meta && res.meta.changes !== 0) return { removed: true, emptied: true };
    } else {
      const res = await run(env,
        "UPDATE documents SET content=?, body_bytes=?, sha256=?, updated=?, updated_at=? WHERE doc_id=? AND content=?",
        next, bytesOf(next), await sha256(next), now, now, docId, content);
      if (res && res.meta && res.meta.changes !== 0) return { removed: true, emptied: false };
    }
  }
  throw new Error("intake_remove_conflict");
}

function finalPathFor(type, observedAt) {
  const t = typeOf(type);
  const stamp = t.key === "exam" ? String(observedAt || "").slice(0, 4) : String(observedAt || "").slice(0, 7);
  return "手机上传/" + t.dir + "/" + stamp + ".md";
}

async function maybeEnqueue(env, spec) {
  try {
    const mod = await import("./queue.js");
    if (mod && mod.enqueueTask) await mod.enqueueTask(env, spec);
  } catch {}
}

// ---------------------------------------------------------------- 创建待确认条目
export async function createIntake(env, body = {}) {
  const raw = String(body.content || "");
  if (!raw.trim()) return fail("content_required", "内容为空");
  const bytes = bytesOf(raw);
  if (bytes > 1536 * 1024) return fail("payload_too_large", "超过 1.5MB，请分批上传", { bytes });

  const title = s(body.title || body.file_name || "手机上传", 200) || "手机上传";
  const sourceRaw = s(body.source || "file", 40);
  const source = ["camera", "photo", "image_ocr"].indexOf(sourceRaw) >= 0 ? sourceRaw : "file";
  const sourceKind = ["image_ocr", "md", "text"].indexOf(s(body.source_kind, 40)) >= 0
    ? s(body.source_kind, 40) : "text";
  const markdown = normalizeToMd({ content: raw, title, source_kind: sourceKind });
  const hash = await sha256(markdown);

  // 查重排除 discarded：用户删掉重拍同一张照片是正当场景，
  // 不能让「已删除」的旧条目把新上传静默挡掉（2026-11-30 真机排查发现）。
  const dup = await one(env,
    "SELECT intake_id, status, final_path FROM mobile_intake_items WHERE content_hash=? AND status<>'discarded' ORDER BY id DESC LIMIT 1", hash);
  if (dup) return { ok: true, skipped: true, reason: "duplicate", intake_id: dup.intake_id, status: dup.status, final_path: dup.final_path || "" };

  const observed = deriveOccurredAt(
    s(body.observed_at || body.occurred_at, 40), s(body.time_range, 80), markdown
  ) || beijingDay();
  const batchId = s(body.batch_id, 80) || uuid();
  // 云端视觉已经判断出类型时直接采用；否则走规则 + 模型即时兜底。
  const forcedType = s(body.suggested_type, 40);
  const sg = TYPE_KEYS.indexOf(forcedType) >= 0
    ? { type: forcedType, source: "vision" }
    : await suggestType(env, title, markdown);
  const intakeId = "in_" + uuid();
  const now = nowIso();
  const pendingPath = "手机上传/待确认/" + String(observed).slice(0, 7) + ".md";

  const summary = s(body.summary, 160);
  const keywords = keywordText(body.keywords);
  const block = recordBlock({
    intake_id: intakeId, type: sg.type, observed_at: observed,
    source_text: sourceLabel(source), title, text: markdown, status: "待确认",
    summary, keywords
  });
  const written = await appendBlockToDoc(env, pendingPath, block, {
    title: "手机上传待确认", category: "手机上传:待确认", path: pendingPath,
    layer: "raw", authority: "L2", canonical: 0, quality_state: "draft",
    batch_id: batchId, source_model: sourceKind === "image_ocr" ? "mobile_ocr" : "mobile_file",
    observed_at: observed
  });

  await run(env,
    "INSERT INTO mobile_intake_items (intake_id, batch_id, title, source, source_kind, content_hash, " +
    "suggested_type, status, step_done, step_total, observed_at, pending_doc_id, pending_path, " +
    "summary, keywords, created_at, updated_at) " +
    "VALUES (?,?,?,?,?,?,?,'waiting_confirm',3,3,?,?,?,?,?,?,?)",
    intakeId, batchId, title, source, sourceKind, hash, sg.type, observed,
    written.doc_id, pendingPath, summary, keywords, now, now);

  return {
    ok: true, skipped: false, intake_id: intakeId, batch_id: batchId,
    suggested_type: sg.type, suggested_label: typeLabel(sg.type), suggest_source: sg.source,
    observed_at: observed, pending_path: pendingPath, doc_id: written.doc_id, bytes
  };
}

// ---------------------------------------------------------------- 确认归档
async function confirmOne(env, row, requestedType) {
  const intakeId = row.intake_id;
  const fromType = row.confirmed_type || row.suggested_type || "other";
  const toType = TYPE_KEYS.indexOf(requestedType) >= 0 ? requestedType : fromType;
  const observed = s(row.observed_at, 40) || beijingDay();
  const now = nowIso();

  if (row.status === "done" && fromType === toType) {
    return { intake_id: intakeId, ok: true, already: true, final_path: row.final_path };
  }

  const t = typeOf(toType);
  let finalPath = finalPathFor(toType, observed);
  let moved;
  if (toType === "note") {
    // 随手记和对话里记的一句进同一份文件，按时间倒着翻就是全部。
    const oldDoc = row.status === "done" ? row.final_doc_id : row.pending_doc_id;
    const old = oldDoc ? await one(env, "SELECT content FROM documents WHERE doc_id=?", oldDoc) : null;
    const text = extractBlockText(String((old && old.content) || ""), intakeId);
    moved = await saveUnifiedNote(env, {
      text, source: sourceLabel(row.source), observed_at: s(row.observed_at, 40) || observed,
      summary: s(row.summary, 160), keywords: s(row.keywords, 200),
      intake_id: intakeId, batch_id: s(row.batch_id, 80)
    });
    if (!moved.ok) return { intake_id: intakeId, ok: false, reason: moved.error };
    finalPath = NOTE_PATH;
  } else {
    // 先从旧 md 读出记录块并追加到新 md，再从旧 md 摘除。
    // 顺序反了会把块删掉后读不到正文——这是审计时抓到的第一个坑。
    moved = await appendBlockFromExisting(env, row, intakeId, toType, observed);
    if (!moved.ok) return { intake_id: intakeId, ok: false, reason: moved.reason };
  }

  const oldDoc = row.status === "done" ? row.final_doc_id : row.pending_doc_id;
  if (oldDoc && oldDoc !== moved.doc_id) await removeBlockFromDoc(env, oldDoc, intakeId);

  await run(env,
    "UPDATE mobile_intake_items SET confirmed_type=?, status='done', final_doc_id=?, final_path=?, " +
    "confirmed_at=?, updated_at=?, error=NULL, step_done=step_total WHERE intake_id=?",
    toType, moved.doc_id, finalPath, now, now, intakeId);

  await maybeEnqueue(env, {
    task_type: "doc_ingest", level: "green", priority: 2,
    title: "归档手机上传：" + s(row.title, 80),
    description: "确认后补索引，正文已在 md 里。",
    payload: { doc_id: moved.doc_id, path: finalPath, category: t.category }
  });
  if (toType === "exam") {
    await maybeEnqueue(env, {
      task_type: "metric_extract", level: "green", priority: 2,
      title: "抽取体检指标：" + s(row.title, 80),
      description: "确认归为体检报告后立即抽指标，非 drain。",
      payload: { doc_id: moved.doc_id, path: finalPath, category: t.category, title: s(row.title, 120) }
    });
  }

  return { intake_id: intakeId, ok: true, type: toType, final_path: finalPath, doc_id: moved.doc_id };
}

// 从旧 md 里读出该 intake 的块，再追加到新 md。只在确认时读一次，状态表不落正文。
async function appendBlockFromExisting(env, row, intakeId, toType, observed) {
  const oldDoc = row.status === "done" ? row.final_doc_id : row.pending_doc_id;
  if (!oldDoc) return { ok: false, reason: "source_doc_missing" };
  const old = await one(env, "SELECT content FROM documents WHERE doc_id=? LIMIT 1", oldDoc);
  const content = String((old && old.content) || "");
  const startMark = "<!-- intake:" + intakeId + " -->";
  const endMark = "<!-- /intake:" + intakeId + " -->";
  const a = content.indexOf(startMark);
  const b = content.indexOf(endMark);
  if (a < 0 || b < 0) return { ok: false, reason: "block_missing" };
  const block = content.slice(a, b + endMark.length) + "\n";
  const t = typeOf(toType);
  const path = finalPathFor(toType, observed);
  // 幂等：若上一轮已写入目标 md、只是中途失败没来得及更新状态，重试时不再重复追加。
  const existed = await one(env,
    "SELECT doc_id, content FROM documents WHERE path=? AND COALESCE(deleted_at,'')='' LIMIT 1", path);
  if (existed && String(existed.content || "").indexOf(startMark) >= 0) {
    return { ok: true, doc_id: existed.doc_id, path, already: true };
  }
  const written = await appendBlockToDoc(env, path, block, {
    title: t.label + " " + String(observed).slice(0, 7),
    category: t.category, path, layer: "curated", authority: "L2",
    canonical: 1, quality_state: "verified",
    batch_id: s(row.batch_id, 80), source_model: "mobile_intake",
    observed_at: observed
  });
  return { ok: true, doc_id: written.doc_id, path };
}

export async function intakeConfirm(env, body = {}) {
  const r = await intakeConfirmInner(env, body);
  // 2026-12-03 U-064：确认入库后档案库概览的计数要立刻更新，否则刚导入的看不到。
  if (r && r.ok) await markDirty(env, ["archive_overview", "home_four"]);
  return r;
}

async function intakeConfirmInner(env, body = {}) {
  let rows = [];
  if (Array.isArray(body.items) && body.items.length) {
    const wanted = {};
    for (const it of body.items) {
      const id = s(it && it.intake_id, 120);
      if (id) wanted[id] = s(it && it.type, 40);
    }
    for (const id of Object.keys(wanted)) {
      const r = await one(env, "SELECT * FROM mobile_intake_items WHERE intake_id=? LIMIT 1", id);
      if (r && ["waiting_confirm", "failed", "processing", "done"].indexOf(r.status) >= 0) {
        rows.push(Object.assign({}, r, { _wanted: wanted[id] }));
      }
    }
  } else if (s(body.batch_id, 80)) {
    rows = await all(env,
      "SELECT * FROM mobile_intake_items WHERE batch_id=? AND status IN ('waiting_confirm','failed','processing') ORDER BY id LIMIT 50",
      s(body.batch_id, 80));
    rows = rows.map((r) => Object.assign({}, r, { _wanted: s(body.type, 40) }));
  } else {
    return fail("confirm_args_required", "需要 items 或 batch_id");
  }
  if (!rows.length) return fail("no_pending_items", "没有待确认条目");

  const results = [];
  let confirmed = 0, failed = 0;
  for (const r of rows) {
    try {
      const out = await confirmOne(env, r, r._wanted || r.suggested_type);
      if (out.ok) confirmed++; else failed++;
      results.push(out);
    } catch (e) {
      failed++;
      results.push({ intake_id: r.intake_id, ok: false, reason: String(e && e.message || e).slice(0, 120) });
    }
  }
  return { ok: true, confirmed, failed, results };
}

// ---------------------------------------------------------------- 确认弹窗预览
// 状态表只存指针，不把正文塞进去。点「去确认」时按 intake_id 回读 md 里的记录块，
// 只取这一条 OCR 正文，不返回整本月度文件。
function extractBlockText(content, intakeId) {
  const text = String(content || "");
  const start = "<!-- intake:" + intakeId + " -->";
  const end = "<!-- /intake:" + intakeId + " -->";
  const a = text.indexOf(start);
  if (a < 0) return "";
  const from = a + start.length;
  const b = text.indexOf(end, from);
  const block = text.slice(from, b < 0 ? undefined : b);
  const out = [];
  let started = false;
  for (const line of block.split("\n")) {
    if (/^## /.test(line) || /^- /.test(line)) continue;
    if (!line.trim()) { if (started) out.push(""); continue; }
    started = true;
    out.push(line);
  }
  return out.join("\n").trim();
}

export async function intakePreview(env, body = {}) {
  const ids = (Array.isArray(body.intake_ids) ? body.intake_ids : [])
    .map((x) => s(x, 80)).filter(Boolean).slice(0, 50);
  if (!ids.length) return { ok: true, previews: {} };
  const marks = ids.map(() => "?").join(",");
  const items = await all(env,
    "SELECT intake_id, pending_doc_id, final_doc_id FROM mobile_intake_items WHERE intake_id IN (" + marks + ")",
    ...ids);
  const docIds = [];
  for (const it of items) {
    for (const id of [it.pending_doc_id, it.final_doc_id]) {
      if (id && docIds.indexOf(id) < 0) docIds.push(id);
    }
  }
  const byId = {};
  if (docIds.length) {
    const dMarks = docIds.map(() => "?").join(",");
    const docs = await all(env, "SELECT doc_id, content FROM documents WHERE doc_id IN (" + dMarks + ")", ...docIds);
    for (const d of docs) byId[d.doc_id] = d.content || "";
  }
  const previews = {};
  for (const it of items) {
    const docId = it.pending_doc_id || it.final_doc_id;
    previews[it.intake_id] = extractBlockText(byId[docId], it.intake_id).slice(0, 800);
  }
  return { ok: true, previews };
}

// ---------------------------------------------------------------- 改类型后重新识别
// 原图只在浏览器内存里暂存到用户确认那一刻；后端只接收重跑后的 md 正文。
export async function intakeReanalyze(env, body = {}) {
  const intakeId = s(body.intake_id, 80);
  const raw = String(body.content || "").trim();
  const type = s(body.suggested_type, 40);
  if (!intakeId || !raw) return fail("reanalyze_args_required", "缺少条目或内容");
  if (TYPE_KEYS.indexOf(type) < 0) return fail("bad_type", "类型不对");
  const row = await one(env,
    "SELECT * FROM mobile_intake_items WHERE intake_id=? AND status='waiting_confirm'", intakeId);
  if (!row) return fail("not_waiting", "这条已经归档或不存在");
  const docId = s(row.pending_doc_id, 120);
  const doc = docId ? await one(env, "SELECT doc_id, content FROM documents WHERE doc_id=?", docId) : null;
  if (!doc) return fail("pending_doc_missing", "待确认文档不存在");
  const source = String(doc.content || "");
  const start = "<!-- intake:" + intakeId + " -->";
  const end = "<!-- /intake:" + intakeId + " -->";
  const a = source.indexOf(start);
  const b = a < 0 ? -1 : source.indexOf(end, a);
  if (a < 0 || b < 0) return fail("block_missing", "没找到这条记录块");
  const summary = s(body.summary !== undefined ? body.summary : row.summary, 160);
  const keywords = keywordText(body.keywords !== undefined ? body.keywords : row.keywords);
  const block = recordBlock({
    intake_id: intakeId,
    type,
    observed_at: s(row.observed_at, 40) || beijingDay(),
    source_text: sourceLabel(row.source) + " · " + (s(body.note, 40) || "已重新识别"),
    title: s(row.title, 120),
    text: raw,
    status: "待确认",
    summary, keywords
  });
  const next = source.slice(0, a) + block.trim() + source.slice(b + end.length);
  const now = nowIso();
  const res = await run(env,
    "UPDATE documents SET content=?, body_bytes=?, sha256=?, updated=?, updated_at=? WHERE doc_id=? AND content=?",
    next, bytesOf(next), await sha256(next), now, now, docId, source);
  if (!res || !res.meta || res.meta.changes === 0) return fail("reanalyze_conflict", "内容刚被改过，请重试");
  const hash = await sha256(normalizeToMd({ content: raw, title: row.title, source_kind: row.source_kind }));
  await run(env,
    "UPDATE mobile_intake_items SET suggested_type=?, content_hash=?, summary=?, keywords=?, updated_at=? WHERE intake_id=?",
    type, hash, summary, keywords, now, intakeId);
  return {
    ok: true, intake_id: intakeId, suggested_type: type,
    preview: extractBlockText(next, intakeId).slice(0, 800)
  };
}

// ---------------------------------------------------------------- 删除识别失败/不准的待确认项
// 原图本来就不在库里；这里只摘掉待确认 md 里的记录块，并把状态标成 discarded。
// 已经归档的不允许从这里删，避免把正式档案悄悄抹掉。
export async function intakeDiscard(env, body = {}) {
  const ids = (Array.isArray(body.intake_ids) ? body.intake_ids : [body.intake_id])
    .map((x) => s(x, 80)).filter(Boolean).slice(0, 50);
  if (!ids.length) return fail("discard_args_required", "缺少要删除的条目");
  const marks = ids.map(() => "?").join(",");
  const rows = await all(env,
    "SELECT intake_id, status, pending_doc_id, final_doc_id FROM mobile_intake_items " +
    "WHERE intake_id IN (" + marks + ") AND status IN ('waiting_confirm','failed','processing')",
    ...ids);
  const results = [];
  let discarded = 0, failed = 0;
  const now = nowIso();
  for (const r of rows) {
    try {
      for (const docId of [r.pending_doc_id, r.final_doc_id]) {
        if (docId) await removeBlockFromDoc(env, docId, r.intake_id);
      }
      await run(env,
        "UPDATE mobile_intake_items SET status='discarded', error=NULL, confirmed_at=NULL, updated_at=? WHERE intake_id=?",
        now, r.intake_id);
      discarded++;
      results.push({ intake_id: r.intake_id, ok: true, status: "discarded" });
    } catch (e) {
      failed++;
      results.push({ intake_id: r.intake_id, ok: false, reason: String(e && e.message || e).slice(0, 120) });
    }
  }
  // 2026-12-05 横幅删不掉 bug：一条没删成也返回 ok:true，前端弹「已删除」，
  // 15 秒轮询一刷新横幅又回来——用户只能反复删、反复看它出现。如实报错。
  if (ids.length && discarded === 0 && failed > 0) {
    return fail("discard_failed",
      "云端没能删掉这条（" + s(results[0] && results[0].reason, 120) + "），请重试");
  }
  return { ok: true, discarded, failed, results };
}

// ---------------------------------------------------------------- 统一随手记
// 普通对话记一句 + 拍照识别归档，都写进同一份文件，按时间倒着翻就是全部。
// 口述回忆录是 L1 一手叙事，另存原版，不混进来。
const NOTE_PATH = "本地库/随手记/随手记.md";
const NOTE_CATEGORY = "随手记";

function bjNow() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
}

export async function saveUnifiedNote(env, opts = {}) {
  const text = String(opts.text || "").trim();
  if (!text) return { ok: false, error: "empty_text" };
  const intakeId = s(opts.intake_id, 80);
  const src = s(opts.source, 20) || "对话";
  const at = s(opts.observed_at, 40) || bjNow();
  const startMark = intakeId ? "<!-- note:" + intakeId + " -->" : "";
  const endMark = intakeId ? "<!-- /note:" + intakeId + " -->" : "";
  const summary = s(opts.summary, 160);
  const keywords = keywordText(opts.keywords);
  const lines = ["[随手·" + at + "·" + src + "]", text];
  if (summary) lines.push("- 摘要：" + summary);
  if (keywords) lines.push("- 关键词：" + keywords);
  const block = (startMark ? startMark + "\n" : "") + lines.join("\n") + "\n" + (endMark ? endMark : "");

  const existing = await one(env,
    "SELECT doc_id, content FROM documents WHERE path=? AND COALESCE(deleted_at,'')='' LIMIT 1", NOTE_PATH);
  if (existing && startMark && String(existing.content || "").indexOf(startMark) >= 0) {
    return { ok: true, doc_id: existing.doc_id, path: NOTE_PATH, already: true };
  }
  const written = await appendBlockToDoc(env, NOTE_PATH, block, {
    title: "随手记", category: NOTE_CATEGORY, path: NOTE_PATH,
    layer: "curated", authority: "L2", canonical: 1, quality_state: "verified",
    batch_id: s(opts.batch_id, 80) || "unified_note", source_model: "unified_note",
    observed_at: at.slice(0, 10)
  });
  return { ok: true, doc_id: written.doc_id, path: NOTE_PATH };
}

// ---------------------------------------------------------------- 顶部横幅状态
export async function intakeStatus(env) {
  const rows = await all(env,
    "SELECT intake_id, batch_id, title, source, suggested_type, confirmed_type, status, " +
    "step_done, step_total, observed_at, created_at, pending_path, final_path, error " +
    "FROM mobile_intake_items WHERE status IN ('waiting_confirm','processing','failed') ORDER BY created_at DESC LIMIT 50");
  const summary = { all: rows.length, waiting_confirm: 0, processing: 0, failed: 0 };
  for (const r of rows) {
    if (r.status === "waiting_confirm") summary.waiting_confirm++;
    else if (r.status === "failed") summary.failed++;
    else summary.processing++;
  }
  return { ok: true, summary, items: rows };
}

export function intakeTypes() {
  return {
    ok: true,
    // 预留给以后的菜品/手写增强：默认 none，不传原图、不调视觉 API。
    vision_provider: "none",
    vision_enabled: false,
    types: MOBILE_INTAKE_TYPES.map((t) => ({
      key: t.key, label: t.label, hint: t.hint, dir: t.dir
    }))
  };
}
