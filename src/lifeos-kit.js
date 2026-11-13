// LifeOS 知识层：档案库 / 一页小抄 / 确认卡 / 更正留痕 / 洞察卡 / 上传与大任务
//
// 设计原则（2026-11-04 定稿）：
//   documents 是唯一真相，原文不可被系统改写；以下所有表都是可丢弃重建的派生层。
//   "数据分析"一律用 SQL 与正则算出来，不让便宜小模型做事实提炼
//   （实测小模型提炼是最差办法，且会丢失后续改口）。
//   所有内部接口统一走 /api/kit/* 与 /m/api/kit/*，由 handleKit 分发。

import { deckSearch } from "./deck-search.js";
import {
  deriveDocumentMeta, prepareMetaForInsert, insertDocumentRow, DOC_CANONICAL_SQL
} from "./document-meta.js";
import { bjDateTime } from "./time.js";
import { beijingDate, healthTodaySummary } from "./health.js";
import { exerciseToday, exerciseLog, exerciseYesterday } from "./exercise.js";
import {
  todayReminders, completeReminder, undoReminder, cancelReminderByTitle,
  createReminder, parseReminder
} from "./reminders.js";
import { quoteOfDay, importQuotes } from "./quotes.js";
import { listRecentIdeas, latestObservation, reclassifyRecord } from "./records.js";
import {
  indexBuildStep, indexStatus, indexStatusCached, indexDropDoc, chunkSearch, purgeChunks
} from "./chunk-index.js";

// 分段索引的三个薄封装：包一层 try/catch，迁移还没到位时也不要把整个设置页打挂。
async function kitIndexStatus(env) {
  // 走带缓存的版本：状态查询要扫全表，不能每次开设置都算
  try { return await indexStatusCached(env); }
  catch (e) { return { ok: false, error: String(e).slice(0, 160), chunks: 0, coverage: 0 }; }
}
async function kitIndexBuild(env, maxChunks) {
  try { return await indexBuildStep(env, { maxChunks }); }
  catch (e) { return { ok: false, error: String(e).slice(0, 200) }; }
}
async function kitIndexPurge(env, body) {
  try {
    return await purgeChunks(env, {
      limit: Number(body.limit || 4000), drop: !!body.drop
    });
  }
  catch (e) { return { ok: false, error: String(e).slice(0, 200) }; }
}
async function kitIndexDrop(env, docId) {
  if (!docId) return { ok: false, error: "doc_id_required" };
  try { return await indexDropDoc(env, docId); }
  catch (e) { return { ok: false, error: String(e).slice(0, 160) }; }
}

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function ok(data, status = 200) {
  // 子模块用 fail() 返回的已经是 Response（自带 404/409 等状态码）。
  // 再包一层会把它们变成 200 + "{}"——实测回滚保护就是这样静悄悄失效的。
  if (data instanceof Response) return data;
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
function fail(code, status = 400, extra = {}) {
  return ok({ error: code, ...extra }, status);
}
async function readBody(request) {
  try { return await request.json(); } catch { return {}; }
}
function s(v, max = 200000) {
  return String(v === undefined || v === null ? "" : v).slice(0, max);
}
function nowIso() { return new Date().toISOString().replace("T", " ").slice(0, 19); }

async function sha256Text(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function dailyNoteOf(content) {
  const m = String(content || "").match(/Inbox：[^\n]*\n\n([\s\S]*)$/);
  return m ? m[1].trim() : String(content || "").trim();
}

async function all(env, sql, ...binds) {
  const r = await env.DB.prepare(sql).bind(...binds).all();
  return (r && r.results) || [];
}
async function one(env, sql, ...binds) {
  return await env.DB.prepare(sql).bind(...binds).first();
}
async function run(env, sql, ...binds) {
  return await env.DB.prepare(sql).bind(...binds).run();
}

// ---------------------------------------------------------------- 档案库
// path 存的是完整本地路径，天然带目录结构，不需要额外建表。
function relPath(p, category) {
  let x = s(p).replace(/\\/g, "/");
  const marker = "本地库/";
  const i = x.indexOf(marker);
  if (i >= 0) x = x.slice(i + marker.length);
  const parts = x.split("/").filter(Boolean);
  // 去掉"工作区 / 01_转换中"这类搬运层，只留业务目录
  while (parts.length && /^(工作区|0\d_[^/]*|临时|备份)$/.test(parts[0])) parts.shift();
  if (parts.length <= 1) parts.unshift(s(category) || "未分类");
  return parts;
}

function isAiGenerated(name) {
  return /分析报告|_分析|AI总索引|总结|摘要|summary/i.test(s(name));
}

// 首页唯一的一行“今天”。不调模型：0 token、稳定、每次打开都能出。
// 有记录就说今天/昨天记了几条；没有就说上次记录多久前；再没有就从一句开始。
export async function todayLine(env) {
  const c = await one(env,
    "SELECT " +
    "SUM(CASE WHEN date(COALESCE(created_at,created), '+8 hours') = date('now','+8 hours') THEN 1 ELSE 0 END) AS today, " +
    "SUM(CASE WHEN date(COALESCE(created_at,created), '+8 hours') = date('now','+8 hours','-1 day') THEN 1 ELSE 0 END) AS yesterday, " +
    "COUNT(*) AS total " +
    "FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
    "AND julianday(COALESCE(created_at,created)) >= julianday('now','-30 days')"
  ).catch(() => null);
  const latest = await one(env,
    "SELECT doc_id, title, COALESCE(created_at,created) AS at, " +
    "julianday('now') - julianday(COALESCE(created_at,created)) AS age_days " +
    "FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
    "ORDER BY julianday(COALESCE(created_at,created)) DESC LIMIT 1"
  ).catch(() => null);
  const todayRows = await all(env,
    "SELECT doc_id, title, COALESCE(created_at,created) AS at " +
    "FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
    "AND date(COALESCE(created_at,created), '+8 hours') = date('now','+8 hours') " +
    "ORDER BY julianday(COALESCE(created_at,created)) DESC LIMIT 5"
  ).catch(() => []);

  const today = Number(c && c.today || 0);
  const yesterday = Number(c && c.yesterday || 0);
  const total = Number(c && c.total || 0);
  const title = String(latest && latest.title || "").replace(/\s+/g, " ").trim();
  const age = Math.max(0, Math.floor(Number(latest && latest.age_days || 0)));
  const items = (todayRows || []).map((r) => ({
    doc_id: r.doc_id,
    title: String(r.title || "").replace(/\s+/g, " ").trim(),
    at: r.at,
    time: bjDateTime(r.at).slice(11)
  }));
  let line;
  if (today > 0) {
    line = "今天 · " + today + " 条";
  } else if (yesterday > 0) {
    line = "昨天你记了 " + yesterday + " 条；今天从一句开始。";
  } else if (latest) {
    line = "上次记录是 " + Math.max(1, age) + " 天前；今天从一句开始。";
  } else {
    line = "今天还没有记录；从一句开始。";
  }
  return {
    ok: true, line, items,
    counts: { today, yesterday, total },
    latest: latest ? { doc_id: latest.doc_id, title, at: latest.at, age_days: age } : null
  };
}

// 把“今天”里的一条改掉：只允许改日常记录，保留 doc_id 和出处，不新建第二篇。
export async function dailyUpdate(env, body) {
  const docId = s(body.doc_id, 100).trim();
  const text = s(body.text, 2000).trim();
  if (!docId || !text) return fail("doc_id_and_text_required");
  const d = await one(env,
    "SELECT doc_id, content, source, created_at, created, recorded_at, logical_key " +
    "FROM documents WHERE doc_id=? AND category='日常记录' AND COALESCE(deleted_at,'')=''", docId);
  if (!d) return fail("daily_not_found", 404);

  const oldNote = dailyNoteOf(d.content);
  const recorded = d.recorded_at || d.created_at || d.created || nowIso();
  const inboxId = String(d.logical_key || "").split("|")[1] || "";
  const content = [
    "# 日常记录", "",
    "- 记录时间：" + bjDateTime(recorded) + "（北京时间）",
    "- 来源：" + (d.source || "daily_record"),
    "- Inbox：" + inboxId, "",
    text, ""
  ].join("\n");
  const bytes = new TextEncoder().encode(content).length;
  const sha = await sha256Text(content);
  const now = nowIso();
  await run(env,
    "UPDATE documents SET title=?, content=?, body_md=?, body_bytes=?, sha256=?, updated=?, updated_at=? " +
    "WHERE doc_id=?",
    text.replace(/\s+/g, " ").slice(0, 28), content, content, bytes, sha, now, now, docId);
  if (inboxId) {
    await run(env, "UPDATE lifeos_inbox SET content=? WHERE inbox_id=?", text, inboxId).catch(() => null);
  }
  if (oldNote && oldNote !== text) {
    await run(env,
      "INSERT INTO doc_corrections (doc_id, old_text, new_text, edited_at) VALUES (?,?,?,?)",
      docId, oldNote.slice(0, 1000), text.slice(0, 1000), now).catch(() => null);
  }
  return { ok: true, doc_id: docId, text };
}

export async function dailyDelete(env, body) {
  const docId = s(body.doc_id, 100).trim();
  if (!docId) return fail("doc_id_required");
  const d = await one(env,
    "SELECT doc_id, logical_key FROM documents WHERE doc_id=? AND category='日常记录' AND COALESCE(deleted_at,'')=''", docId);
  if (!d) return fail("daily_not_found", 404);
  const now = nowIso();
  await run(env, "UPDATE documents SET deleted_at=? WHERE doc_id=?", now, docId);
  const inboxId = String(d.logical_key || "").split("|")[1] || "";
  if (inboxId) await run(env, "UPDATE lifeos_inbox SET status='deleted' WHERE inbox_id=?", inboxId).catch(() => null);
  await run(env, "DELETE FROM fact_index WHERE doc_id=?", docId).catch(() => null);
  return { ok: true, deleted: true, doc_id: docId };
}

// 用户点“记住这条事实”才写 fact_index；不点就只当普通日常记录。
export async function factFromRecord(env, body) {
  const docId = s(body.doc_id, 100).trim();
  const text = s(body.text, 600).trim();
  if (!docId || !text) return fail("doc_id_and_text_required");
  const dup = await one(env, "SELECT id FROM fact_index WHERE doc_id=? LIMIT 1", docId);
  if (dup) return { ok: true, duplicate: true, id: dup.id };
  const now = nowIso();
  const subject = text.replace(/\s+/g, " ").slice(0, 24);
  const r = await run(env,
    "INSERT INTO fact_index (subject, predicate, value, occurred_at, recorded_at, doc_id, evidence, source, created_at) " +
    "VALUES (?,?,?,NULL,?,?,?, 'daily_record', ?)",
    subject, "当天记录", text.slice(0, 500), now, docId, text.slice(0, 500), now);
  return { ok: true, duplicate: false, id: r && r.meta ? r.meta.last_row_id : null };
}

export async function archiveStats(env) {
  const rows = await all(env,
    "SELECT category, COUNT(*) AS n, SUM(LENGTH(content)) AS chars, " +
    "MIN(COALESCE(created_at, created)) AS first_at, MAX(COALESCE(updated_at, updated)) AS last_at " +
    "FROM documents WHERE COALESCE(deleted_at,'')='' GROUP BY category ORDER BY n DESC");
  const total = rows.reduce((a, r) => a + Number(r.n || 0), 0);
  const chars = rows.reduce((a, r) => a + Number(r.chars || 0), 0);
  const corrections = await one(env, "SELECT COUNT(*) AS n FROM doc_corrections");
  const cards = await one(env, "SELECT COUNT(*) AS n FROM confirm_cards WHERE status='pending'");
  const facts = await one(env, "SELECT COUNT(*) AS n FROM pinned_facts WHERE active=1");
  let indexed = 0;
  try { const fi = await one(env, "SELECT COUNT(*) AS n FROM fact_index"); indexed = Number(fi && fi.n || 0); } catch {}
  const identity = await one(env,
    "SELECT SUM(CASE WHEN canonical=1 THEN 1 ELSE 0 END) AS canonical, " +
    "SUM(CASE WHEN canonical=0 THEN 1 ELSE 0 END) AS noncanonical, " +
    "SUM(CASE WHEN quality_state='supplement' THEN 1 ELSE 0 END) AS supplement " +
    "FROM documents WHERE COALESCE(deleted_at,'')=''");
  return {
    ok: true,
    total_docs: total,
    canonical_docs: Number(identity && identity.canonical || 0),
    noncanonical_docs: Number(identity && identity.noncanonical || 0),
    supplement_docs: Number(identity && identity.supplement || 0),
    total_chars: chars,
    categories: rows.map((r) => ({
      name: r.category, docs: Number(r.n || 0), chars: Number(r.chars || 0),
      first_at: r.first_at, last_at: r.last_at
    })),
    corrections: Number(corrections && corrections.n || 0),
    pending_cards: Number(cards && cards.n || 0),
    pinned_facts: Number(facts && facts.n || 0),
    indexed_facts: indexed
  };
}

function buildTree(files) {
  const root = { name: "本地库", path: "", docs: 0, chars: 0, children: [] };
  for (const f of files) {
    const parts = relPath(f.path, f.category);
    let node = root;
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const isFile = i === parts.length - 1;
      const name = parts[i];
      acc = acc ? acc + "/" + name : name;
      if (isFile) {
        node.children.push({
          name, path: acc, file: true, doc_id: f.doc_id,
          category: f.category, chars: f.chars, updated: f.updated,
          canonical: f.canonical !== false, layer: f.layer, quality_state: f.quality_state,
          ai_generated: isAiGenerated(name), corrected: !!f.corrected,
          occurred_at: f.occurred_at || null, recorded_at: f.recorded_at || null
        });
      } else {
        let child = node.children.find((c) => !c.file && c.name === name);
        if (!child) {
          child = { name, path: acc, file: false, docs: 0, chars: 0, children: [] };
          node.children.push(child);
        }
        child.docs += 1;
        child.chars += f.chars;
        node = child;
      }
    }
    root.docs += 1;
    root.chars += f.chars;
  }
  const sort = (n) => {
    n.children.sort((a, b) => (b.file ? 0 : 1) - (a.file ? 0 : 1) || a.name.localeCompare(b.name, "zh"));
    n.children.forEach((c) => { if (!c.file) sort(c); });
    return n;
  };
  return sort(root);
}

export async function archiveTree(env) {
  const rows = await all(env,
    "SELECT d.doc_id, d.path, d.title, d.category, LENGTH(d.content) AS chars, " +
    "COALESCE(d.updated_at,d.updated) AS updated, d.occurred_at, d.recorded_at, " +
    "COALESCE(d.canonical,0) AS canonical, d.layer, d.quality_state, " +
    "(SELECT COUNT(*) FROM doc_corrections c WHERE c.doc_id=d.doc_id) AS corrected " +
    "FROM documents d WHERE COALESCE(d.deleted_at,'')=''");
  const files = rows.map((r) => ({
    doc_id: r.doc_id, path: r.path, title: r.title, category: r.category,
    chars: Number(r.chars || 0), updated: r.updated,
    occurred_at: r.occurred_at, recorded_at: r.recorded_at,
    canonical: !!r.canonical, layer: r.layer, quality_state: r.quality_state,
    corrected: Number(r.corrected || 0) > 0
  }));
  return { ok: true, tree: buildTree(files), files, stats: await archiveStats(env) };
}

export async function archiveDoc(env, docId) {
  const d = await one(env,
    "SELECT doc_id, path, title, category, source, time_range, sha256, content, body_md, " +
    "COALESCE(created_at,created) AS created_at, COALESCE(updated_at,updated) AS updated_at, " +
    "occurred_at, recorded_at, logical_key, layer, authority, canonical, quality_state, batch_id, source_model " +
    "FROM documents WHERE doc_id=? AND COALESCE(deleted_at,'')=''", docId);
  if (!d) return fail("doc_not_found", 404);
  const corrections = await all(env,
    "SELECT id, old_text, new_text, edited_at FROM doc_corrections WHERE doc_id=? ORDER BY id", docId);
  const content = s(d.content || d.body_md || "", 4000000);
  return {
    ok: true,
    doc: {
      doc_id: d.doc_id, path: d.path, title: d.title, category: d.category,
      source: d.source, time_range: d.time_range, sha256: d.sha256,
      chars: content.length, created_at: d.created_at, updated_at: d.updated_at,
      occurred_at: d.occurred_at || null, recorded_at: d.recorded_at || null,
      logical_key: d.logical_key, layer: d.layer, authority: d.authority,
      canonical: !!d.canonical, quality_state: d.quality_state,
      batch_id: d.batch_id, source_model: d.source_model,
      ai_generated: isAiGenerated(d.title), content
    },
    corrections,
    note: "原文一字不改；更正只追加留痕，旧字仍可展开。"
  };
}

// ---------------------------------------------------------------- 正文检索（共享）
//
// 桌面端 /api/search 和手机端 /m/api/kit/search 必须走同一套打分逻辑。
// 原来手机端走 archiveSearch，只匹配 title/path、完全不搜正文，实测：
//   金色港湾 → 手机端 0 条 / 桌面端 5 条
//   张莉     → 手机端 0 条 / 桌面端 5 条
//   母亲     → 手机端 0 条 / 桌面端 5 条
//   武汉     → 手机端 2 条（只因为有两个文件名里带「武汉」）
// 也就是说他在手机上搜 3542 万字正文，命中率约等于 0——这就是「模块用不了」的一种。
// 收敛成一份实现，两个端点就不可能再各自漂移（意图门禁就是这么漂的）。
export const SEARCH_LIMIT = 5;
export const SNIPPET_LEN = 100;
export const SEARCH_MAX_TERMS = 8;   // 拆字上限，防止超长 query 拼出巨型 SQL
export const SEARCH_WHOLE_WEIGHT = 100;  // 整词「每次出现」的权重；单字命中最多贡献 8 分，故整词严格主导排序
export const SEARCH_DENSITY_UNIT = 100000;  // 长度归一化的单位：每 10 万字

// 文档层级权重：唯一事实来源。
// SQL 的 CASE 和 JS 的 docLayerWeight 都从 LAYER_RULES 生成，禁止再各写一份——
// 旧版两处硬编码、注释写着「必须保持一致」，那本身就是漂移的入口。
// 顺序 = 匹配优先级：先具体（回忆录的派生提炼），再宽泛（其他 AI 派生报告）。
//
// 2026-11-09 调整：AI 派生报告 1.8 → 1.2。旧表和回忆录同权，而线上有 120 份
// 微信分析报告对 1 份回忆录，「回忆录最高」只是口号。派生材料帮定位，不当证据。
export const LAYER_RULES = [
  { w: 1.45, cat: ["回忆录"], titleAny: ["分析报告", "提炼", "归纳"], note: "回忆录的派生提炼" },
  { w: 1.80, cat: ["回忆录"], note: "口述原话，一手叙事" },
  { w: 1.60, cat: ["时间线", "画像", "correction"], note: "提炼层与纠错记录" },
  // 本人当天/最近写下的记录：短、一手、正是“记了要能问回来”的那一层。
  { w: 1.75, cat: ["日常记录"], note: "本人日常记录" },
  { w: 1.20, titleAny: ["分析报告", "多维报告", "归纳", "总索引", "提炼", "总时间线"], note: "AI 派生报告，只作线索" },
  { w: 1.25, titleAny: ["清洗版"], pathAny: ["清洗版"], note: "微信一手记录" },
  { w: 0.90, cat: ["账单"], pathAny: ["逐笔"], note: "账单逐笔，量大噪声多" },
  { w: 1.10, cat: ["账单", "健康", "合同", "证件", "足迹", "体检"], note: "客观凭证" },
  { w: 0.90, cat: ["命理"], pathAny: ["命理"], note: "命理资料，默认不进检索" },
  { w: 0.60, cat: ["system_status", "manual", "校验报告"], note: "系统文档，不该抢答案" }
];
export const LAYER_DEFAULT = 1.0;

const sqlLit = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const likeLit = (v) => sqlLit("%" + String(v) + "%");

export function layerCondSql(rule) {
  const parts = [];
  if (rule.cat) parts.push("category IN (" + rule.cat.map(sqlLit).join(",") + ")");
  if (rule.titleAny) parts.push("(" + rule.titleAny.map((k) => "title LIKE " + likeLit(k)).join(" OR ") + ")");
  if (rule.pathAny) parts.push("(" + rule.pathAny.map((k) => "path LIKE " + likeLit(k)).join(" OR ") + ")");
  return parts.join(" AND ");
}

export const SEARCH_LAYER_SQL =
  "(CASE " +
  LAYER_RULES.map((r) => "WHEN " + layerCondSql(r) + " THEN " + r.w.toFixed(2) + " ").join("") +
  "ELSE " + LAYER_DEFAULT.toFixed(2) + " END)";

export function docLayerWeight(category, title, path) {
  const cat = String(category || "");
  const t = String(title || "");
  const p = String(path || "");
  for (const rule of LAYER_RULES) {
    if (rule.cat && !rule.cat.includes(cat)) continue;
    if (rule.titleAny && !rule.titleAny.some((k) => t.includes(k))) continue;
    if (rule.pathAny && !rule.pathAny.some((k) => p.includes(k))) continue;
    return rule.w;
  }
  return LAYER_DEFAULT;
}

// 相关性打分 SQL。occTerms 按「出现次数 × 100」计分，hitTerms 只按 0/1 计分，
// titleTerms 命中标题/路径时给固定加权（字段加权，成熟搜索的常规做法）。
// 两者相加后除以文档长度（每 10 万字折算一次），再乘层级权重——
// 解决「91 万字账单靠绝对次数压住 3 万字分析报告」的系统性偏差。
// 绑定顺序：occTerm ×2 → hitTerm ×1 → titleTerm ×2（title/path 各一个）。
export function buildSearchScoreSql(occTerms = [], hitTerms = [], titleTerms = []) {
  const parts = [];
  for (let i = 0; i < occTerms.length; i++) {
    parts.push("((LENGTH(content) - LENGTH(REPLACE(content, ?, ''))) / LENGTH(?) * " + SEARCH_WHOLE_WEIGHT + ")");
  }
  for (let i = 0; i < hitTerms.length; i++) parts.push("(content LIKE ?)");
  if (titleTerms.length) {
    parts.push("(CASE WHEN " + titleTerms.map(() => "title LIKE ? OR path LIKE ?").join(" OR ") + " THEN 8000 ELSE 0 END)");
  }
  if (!parts.length) return "0";
  return "(" + parts.join(" + ") + ") * 1.0 / (1 + LENGTH(content) / " + SEARCH_DENSITY_UNIT + ".0) * " + SEARCH_LAYER_SQL;
}

// 拆字只对中日韩汉字有意义（中文没有分词，"母亲"要拆成"母"/"亲"才召回得到）。
// 对纯 ASCII 查询拆字是纯噪声：SQLite 的 LIKE 对 ASCII 大小写不敏感，
// 把 "zzz" 拆成 %z% 会命中每篇档案元数据头里的 ISO 时间戳（…T01:12:40.501Z），
// 结果乱码查询也能匹配全库（实测 zzzqqqxxx 曾返回 5 条）。故非 CJK 一律整词匹配。
const SEARCH_CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

// D1 官方硬限制（platform/limits）：**LIKE/GLOB 模式最长 50 字节**（含两侧 %）。
// 中文一个字 3 字节 → 整词超过 15 字就必然报错，而且是整条检索报错，
// 用户看到的是"没查到"，实际是 SQL 直接被拒。线上曾以
// "LIKE or GLOB pattern too complex" 的形式出现过同类失败（见 index.js 附近注释）。
// 所以任何进 LIKE 的词都必须先过 likeSafe：剥通配符 + 按字节截断。
export const LIKE_PATTERN_MAX_BYTES = 48;   // 留 2 字节给两侧的 %

export function utf8Bytes(s) {
  let n = 0;
  for (const ch of String(s || "")) {
    const c = ch.codePointAt(0);
    n += c <= 0x7f ? 1 : c <= 0x7ff ? 2 : c <= 0xffff ? 3 : 4;
  }
  return n;
}

// 截断按字节，但不能切坏中文：逐字累加，超过预算就停在前一个字上。
export function likeSafe(t) {
  const s = String(t || "").replace(/[%_\s]+/g, "");
  if (!s) return "";
  if (utf8Bytes(s) <= LIKE_PATTERN_MAX_BYTES) return s;
  let out = "";
  for (const ch of s) {
    const next = out + ch;
    if (utf8Bytes(next) > LIKE_PATTERN_MAX_BYTES) break;
    out = next;
  }
  return out;
}

// 去掉 LIKE 通配符与多余空白，并按 D1 的 50 字节上限截断，避免超长整词把整条检索打死
export function cleanTerm(t) {
  return likeSafe(t);
}

// 从正文里截命中位置附近的一段。优先整词命中位置，找不到则取最早的单字命中位置。
export function buildSnippet(content, terms) {
  const text = String(content || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  let idx = -1;
  const whole = terms.join("");
  if (whole) idx = text.indexOf(whole);
  if (idx < 0) {
    for (const t of terms) {
      const i = text.indexOf(t);
      if (i >= 0 && (idx < 0 || i < idx)) idx = i;
    }
  }
  if (idx < 0) idx = 0;
  // 命中点前留 30 字上下文，总长不超过 SNIPPET_LEN
  const start = Math.max(0, idx - 30);
  const end = Math.min(text.length, start + SNIPPET_LEN);
  return (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "");
}

// ---------------- 流水层：逐条微信聊天 + 账单逐笔 ----------------
// 2026-11-05 从上传清单实测：库里 405 篇正文共 58.3 MB，其中路径带 `/微信/` 的 268 篇就占 49.0 MB（84%），
// 再加上 `交易数据/逐笔` 7 篇 5.4 MB → 这两类占全库字节的 93%。它们是信息密度最低的一层，
// 却把每次检索的候选池和传输量都占满：今天离线实测问「我的母亲叫什么」，top-3 全被聊天流水占掉，
// 回忆录和画像反而被挤出去。这就是「命中率问题」和「额度问题」的共同根源。
// Owner 的决定（2026-11-05）：**一篇都不删**（桌面还有一份原件，库里这份将来还要当出处证据），
// 但默认**退出检索层**——AI 召回、档案库搜索、以及以后建 KV 索引都只看提纯层；
// 命中不足或他显式勾选「含原始聊天」时，才把流水层带上。
// 判定只看路径，不看正文，所以不需要额外读 content。
export const STREAM_PATH_MARKERS = ["/微信/", "/交易数据/逐笔", "逐笔"];
// 名字里带这些词的虽然在微信目录下，其实是提纯产物（每个会话的精读/统计报告、段落索引、总时间线…）：
// 实测 /微信/ 下 268 篇里有 120 篇是这类，按目录一刀切会把"他想搜的那一层"关掉。
export const CURATED_NAME_MARKERS = ["报告", "索引", "时间线", "画像", "提炼", "汇总", "总表", "清单"];

export function isRawStream(row) {
  const p = String((row && (row.path || row.title)) || "").replace(/\\/g, "/");
  if (!p) return false;
  if (!STREAM_PATH_MARKERS.some((m) => p.includes(m))) return false;
  return !CURATED_NAME_MARKERS.some((m) => p.includes(m));
}

// 同一份名单生成 SQL 判定式，JS 和 SQL 不会各漂一套。模式都是常量，不含用户输入，
// 且每条都远低于 D1 的 LIKE 模式 50 字节上限。
export function buildRawStreamSql(col) {
  const c = String(col || 'path');
  const FWD = '/';
  const BACK = "\\";
  // 每个标记出两种写法：上传清单里的 path 是正斜杠，但历史数据可能是反斜杠。
  // 反斜杠只写**一个**：SQLite 的 LIKE 不做转义，写两个就匹配不到真实路径（今天生成时踩过，测试里钉住）。
  function like(m) {
    const fwd = String(m).split(BACK).join(FWD);
    const back = fwd.split(FWD).join(BACK);
    const forms = [];
    if (fwd.indexOf(BACK) < 0) forms.push(fwd);
    if (back.indexOf(FWD) < 0) forms.push(back);
    return forms.map((f) => c + " LIKE '%" + f + "%'").join(' OR ');
  }
  const parts = [];
  for (const m of STREAM_PATH_MARKERS) for (const one of like(m).split(" OR ")) {
    if (parts.indexOf(one) < 0) parts.push(one);   // "逐笔" 这类没有斜杠的标记，两种形式是同一个，去掉重复
  }
  const inStream = '(' + parts.join(' OR ') + ')';
  const guard = [];
  for (const m of CURATED_NAME_MARKERS) guard.push("COALESCE(" + c + ", '') NOT LIKE '%" + m + "%'");
  return '(' + inStream + ' AND ' + guard.join(' AND ') + ')';
}

export const RAW_STREAM_SQL = buildRawStreamSql("path");

// 聊天衍生的「多维报告」条目大表：46 份里 44 份是逐条聊天派生的条目表。
// 2026-11-09 实测：常态全表 LIKE 搜「团团」，24 个候选里 23 个是它们，
// 把提纯层的分析报告 / 总时间线全挤了出去。所以常态不进 RAG 候选池，
// 只有召回不足时由 retrieveForChat 升档放进，并标 tier=curated+chat_reports。
// 两份「重大事件时间线」是结论层，始终保留。与 build_deck.mjs 的分层过滤同口径。
export const CHAT_REPORT_SQL = "(title LIKE '%多维报告%' AND title NOT LIKE '%重大事件时间线%')";

// 默认排除；`RAW_STREAM_SEARCHABLE=1` 环境变量整体退回旧行为，opts.includeRaw 显式覆盖。
export function rawStreamExcluded(env, opts = {}) {
  if (typeof opts.includeRaw === "boolean") return !opts.includeRaw;
  return String((env && env.RAW_STREAM_SEARCHABLE) || "0") !== "1";
}

// 正文检索核心。opts:
//   limit              返回条数，默认 SEARCH_LIMIT
//   excludeCategories  要排除的 documents.category（参数化绑定，不拼字符串）
//   columns            SELECT 的列，默认 "title, path, content"
//   withSnippet        是否用 content 生成 snippet（需要 columns 里含 content）
//
// 相关性打分：整词「出现次数」为主序，单字 LIKE 命中（0/1）仅作次级 tiebreak。
// 两级都不能省：
//   ① 没有打分时 ORDER BY updated，任何查询都只返回「最近更新的几篇大文档」
//      （实测 母亲 / 系统状态 / 使用指南 三个查询返回完全相同的 5 条）。
//   ② 只用 LIKE 的 0/1 命中也不够：万字级汇总档案几乎包含所有常用词，
//      会与真正的专题档案同分，排序又退回按更新时间。
//   ③ 单字若也按出现次数累加会反噬：实测 91 万字的微信账单里 母/亲 偶然
//      出现 1297 次，能把只含整词 1 次的账单顶到第 4 位，压过真正的专题档案。
// 出现次数用 SQLite 的 LENGTH 差值法算，查询词一律用 ? 绑定，不拼进 SQL（防注入）。
//
// 2026-11-05 起加了长度归一化与层级权重（BM25 的手工近似，理由见任务 #19）：
//   score = (整词次数×100 + 单字命中) / (1 + 字数/10万) × 层级权重
// 实测「庄谨瑜」：总时间线 2850 > 交易数据_清洗版 1353 > 庄_分析报告 950，
// 农业银行逐笔/支付宝逐笔沉出前 10；「母亲」前十全部是分析报告/时间线/画像/回忆录。
export async function contentSearch(env, rawQ, opts = {}) {
  const q = cleanTerm(rawQ);
  if (!q) return { q: "", terms: [], rows: [] };

  const limit = Math.min(Math.max(parseInt(opts.limit, 10) || SEARCH_LIMIT, 1), 100);
  // 非 CJK 查询 terms 取 [q]：buildSnippet 靠 terms.join("") 重建整词定位命中点，
  // 传 [q] 可让 snippet 逻辑无需改动就继续工作。
  const terms = SEARCH_CJK.test(q)
    ? Array.from(new Set(q.split(""))).filter((c) => SEARCH_CJK.test(c)).slice(0, SEARCH_MAX_TERMS)
    : [q];
  const patterns = Array.from(new Set([q, ...terms]));
  // 单字项 = patterns 去掉整词本身（非 CJK 查询时 patterns 只有整词，此项为空）
  const chars = patterns.filter((p) => p !== q);

  const scoreExpr = buildSearchScoreSql([q], chars, [q]);
  const where = patterns.map(() => "content LIKE ?").join(" OR ");
  const exclude = (Array.isArray(opts.excludeCategories) ? opts.excludeCategories : [])
    .map((c) => String(c)).filter(Boolean);
  // 流水层默认不进检索（Owner 2026-11-05 决定：留库、但退出检索层）。判定式不含用户输入，是常量。
  const hideStream = rawStreamExcluded(env, opts);
  const columns0 = String(opts.columns || "title, path, content");
  // 分段命中要按 doc_id 对齐，所以列里必须有 doc_id（调用方没写就替他补上）。
  const columns = /(^|[,\s])doc_id([,\s]|$)/.test(columns0) ? columns0 : ("doc_id, " + columns0);

  // 绑定顺序严格按占位符在整条语句里出现的先后：
  //   SELECT 里的 scoreExpr（整词 ×2 → 单字 LIKE） → WHERE 的 category NOT IN → WHERE 的 LIKE
  const sql =
    "SELECT " + columns + ", (" + scoreExpr + ") AS score FROM documents " +
    "WHERE COALESCE(deleted_at, '') = '' AND " + DOC_CANONICAL_SQL + " " +
    (exclude.length
      ? "AND category NOT IN (" + exclude.map(() => "?").join(",") + ") "
      : "") +
    (hideStream ? "AND NOT " + RAW_STREAM_SQL + " " : "") +
    "AND (" + where + ") " +
    "ORDER BY score DESC, updated DESC LIMIT " + limit;
  const binds = [
    q, q,
    ...chars.map((p) => "%" + p + "%"),
    "%" + q + "%", "%" + q + "%",
    ...exclude,
    ...patterns.map((p) => "%" + p + "%")
  ];

  const rows = await all(env, sql, ...binds);
  const out = rows.map((r) => {
    const base = { ...r };
    if (opts.withSnippet) base.snippet = buildSnippet(r.content, terms);
    return base;
  });
  // 档案库搜索结果补「命中在第几字」：分段索引命中就标注，没命中就留空。
  // 这直接回应他的用法——看到结论想立刻翻回原文核对，而不是自己在一篇 20 万字的记录里找。
  if (opts.withWhere !== false && out.length) {
    try {
      const hit = await chunkSearch(env, [q, ...chars], Math.min(40, out.length * 6));
      const best = {};
      for (const c of hit.rows) {
        const rel = -Number(c.rank);
        if (!best[c.doc_id] || rel > best[c.doc_id].rel) best[c.doc_id] = { rel, c };
      }
      for (const r of out) {
        const b = r.doc_id && best[r.doc_id];
        if (b) r.where = "第 " + (Number(b.c.char_start) + 1) + "—" + b.c.char_end + " 字";
      }
    } catch { /* 索引缺失不影响搜索本身 */ }
  }
  return { q, terms, patterns, chars, rows: out };
}

// 个人检索统一排除的元文档：system_status（系统状态自述，每篇约 25KB，纯烧 token）
// 与 manual（使用指南，手机端有专门的「怎么用」面板走 /api/kit/guide 直读）。
// 刻意保留 correction——纠正记录（如「误读纠正_青岛买房」）正是人该搜到的权威答案。
// documents.category 为 NOT NULL，故 NOT IN 不存在 NULL 静默排除整行的问题。
// 检索阶梯：先只看提纯层；候选少于 minRows 再把流水层带上（这样"聊天里确实说过"的事实不会丢）。
// 返回 tier 给上层显示，成本面板能说清这次是"提纯层命中"还是"把 5 千万字流水也扫了一遍"。
export async function contentSearchLadder(env, rawQ, opts = {}) {
  const minRows = Number(opts.minRows || 2);
  const first = await contentSearch(env, rawQ, Object.assign({}, opts, { includeRaw: false }));
  if (!rawStreamExcluded(env, opts) || first.rows.length >= minRows) {
    return Object.assign({}, first, { tier: rawStreamExcluded(env, opts) ? "curated" : "all" });
  }
  const second = await contentSearch(env, rawQ, Object.assign({}, opts, { includeRaw: true }));
  const have = new Set(first.rows.map((r) => String(r.doc_id || r.path || r.title)));
  const added = second.rows.filter((r) => !have.has(String(r.doc_id || r.path || r.title)));
  return Object.assign({}, second, { rows: first.rows.concat(added), tier: added.length ? "curated+stream" : "curated" });
}

export const SEARCH_EXCLUDE_PERSONAL = ["system_status", "manual"];

export async function archiveSearch(env, q, opts = {}) {
  // 先试 KV 倒排：只读 2–3 个分片、0 行 D1，直接把标题/路径/字数给档案库列表。
  if (String(env.DOC_PROFILE_ENABLED || "0") === "1" && !opts.includeRaw) {
    try {
      const d = await deckSearch(env, s(q, 80).trim(), { topK: 40 });
      if (d.hits.length >= 3) {
        return {
          ok: true, searched: "deck", tier: "deck",
          note: "来自 KV 倒排（可搜层 252 篇）：不扫正文、不读 D1。内容仍以原文为准。",
          results: d.hits.map((h) => ({ doc_id: h.doc_id, title: h.title, path: h.path, category: h.category, chars: h.len, score: Math.round(h.score * 100) / 100, ai_generated: isAiGenerated(h.title), stream: false }))
        };
      }
    } catch { /* KV 不可用就退回 LIKE */ }
  }
  const term = s(q, 80).trim();
  if (!term) return { ok: true, results: [] };
  // 刻意不选 content：这个接口一次返回 40 条，而 documents 里最大的单篇约 80 万字，
  // 带上 content 最坏要传 30MB 以上，手机流量和 D1 读取额度都吃不消。
  // 所以这里也不出 snippet，只给命中的文件是哪一篇。
  const ladder = await contentSearchLadder(env, term, {
    limit: 40,
    minRows: 6,
    includeRaw: opts.includeRaw,
    excludeCategories: SEARCH_EXCLUDE_PERSONAL,
    columns: "doc_id, title, path, category, LENGTH(content) AS chars"
  });
  const rows = ladder.rows;
  const tierName = ladder.tier;
  return {
    ok: true,
    searched: "content",
    tier: tierName,
    note: tierName === "curated+stream"
      ? "提纯层命中不足，已把逐条聊天/账单逐笔一起扫了一遍（结果里带「流水」标记）。"
      : "默认只搜提纯层（报告/时间线/画像/回忆录等）；逐条聊天与账单逐笔占库 93% 字数，勾选「含原始聊天」再一起搜。",
    results: rows.map((r) => ({ ...r, ai_generated: isAiGenerated(r.title), stream: isRawStream(r) }))
  };
}

// 改自己录错的话：原话不动，只追加一条留痕
export async function correctionSave(env, body) {
  const docId = s(body.doc_id, 80);
  const oldText = s(body.old_text, 2000).trim();
  const newText = s(body.new_text, 2000).trim();
  if (!docId || !oldText || !newText) return fail("fields_required");
  const d = await one(env, "SELECT doc_id FROM documents WHERE doc_id=?", docId);
  if (!d) return fail("doc_not_found", 404);
  await run(env,
    "INSERT INTO doc_corrections (doc_id, old_text, new_text, edited_at) VALUES (?,?,?,?)",
    docId, oldText, newText, nowIso());
  return { ok: true, msg: "已更正并留痕，原话仍可查看" };
}

// ---------------------------------------------------------------- 一页小抄
export async function pinnedList(env) {
  const rows = await all(env,
    "SELECT fact_key, value, source, confirmed_at FROM pinned_facts WHERE active=1 ORDER BY confirmed_at DESC");
  return { ok: true, facts: rows };
}

export async function pinnedHistory(env, key) {
  const k = s(key, 120).trim();
  if (!k) return fail("key_required");
  const rows = await all(env,
    "SELECT id, fact_key, value, source, event, valid_from, valid_to, created_at " +
    "FROM pinned_fact_versions WHERE fact_key=? ORDER BY id DESC LIMIT 50", k);
  return { ok: true, history: rows };
}

// 事实层版本：关闭当前有效版本，再追加一版。
// pinned_facts 保留「当前值」，本表是只追加的时序账本（migration 0027）。
async function closeFactVersion(env, key) {
  try {
    await run(env,
      "UPDATE pinned_fact_versions SET valid_to=? WHERE fact_key=? AND valid_to IS NULL",
      nowIso(), key);
  } catch { /* 迁移未到位时不阻断主操作 */ }
}
async function addFactVersion(env, key, value, source, event, endNow) {
  try {
    const now = nowIso();
    await run(env,
      "INSERT INTO pinned_fact_versions (fact_key, value, source, event, valid_from, valid_to, created_at) " +
      "VALUES (?,?,?,?,?,?,?)",
      key, value, source, event, now, endNow ? now : null, now);
  } catch {}
}

// 事实层审计：谁在什么时候把哪条事实改成了什么。
// 2026-11-05 姓名小抄被误停用后没有任何痕迹，这次补上。
async function auditPinned(env, action, key, before, after, reason) {
  try {
    const stamp = nowIso().replace(/\D/g, "").slice(0, 14);
    const rand = Math.random().toString(36).slice(2, 8);
    await run(env,
      "INSERT INTO lifeos_action_log (log_id, actor, action, entity_type, entity_id, " +
      "before_json, after_json, reason, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      "LOG-" + stamp + "-" + rand, "mobile_api", action, "pinned_fact", key,
      before ? JSON.stringify(before) : null,
      after ? JSON.stringify(after) : null,
      reason || "", nowIso());
  } catch { /* 审计失败不阻断主操作 */ }
}

export async function pinnedSet(env, body) {
  const key = s(body.fact_key, 120).trim();
  const value = s(body.value, 1000).trim();
  const oldKey = s(body.old_key, 120).trim();
  if (!key) return fail("key_required");
  if (body.remove) {
    // 必须校验 changes：旧版不校验，key 编码不对（例如中文被 GBK 发成乱码）
    // 时匹配 0 行也回 removed:true，等于静默失败。
    const before = await one(env,
      "SELECT fact_key, value, source, confirmed_at, active FROM pinned_facts WHERE fact_key=?", key);
    const r = await run(env, "UPDATE pinned_facts SET active=0 WHERE fact_key=?", key);
    const changes = Number((r && r.meta && r.meta.changes) || 0);
    if (changes > 0) {
      await closeFactVersion(env, key);
      await addFactVersion(env, key, before ? before.value : null, before ? before.source : null, "remove", true);
      await auditPinned(env, "pin_remove", key, before, null, "pinnedSet remove");
    }
    return { ok: true, removed: changes > 0, changes };
  }
  if (!value) return fail("value_required");
  const source = s(body.source || "manual", 120);
  const before = await one(env,
    "SELECT fact_key, value, source, confirmed_at, active FROM pinned_facts WHERE fact_key=?",
    oldKey && oldKey !== key ? oldKey : key);
  // 编辑时允许改「问法」：把旧主键原地换成新主键。
  // 若新主键已被另一条 active 事实占用，明确 409，绝不覆盖别人的值。
  if (oldKey && oldKey !== key) {
    const exists = await one(env,
      "SELECT fact_key FROM pinned_facts WHERE fact_key=? AND active=1", key);
    if (exists) return fail("key_exists", 409, { fact_key: key });
    const r = await run(env,
      "UPDATE pinned_facts SET fact_key=?, value=?, source=?, confirmed_at=?, active=1 WHERE fact_key=?",
      key, value, source, nowIso(), oldKey);
    const changes = Number((r && r.meta && r.meta.changes) || 0);
    if (changes > 0) {
      await closeFactVersion(env, oldKey);
      await addFactVersion(env, key, value, source, "rename", false);
      await auditPinned(env, "pin_update", key, before,
        { fact_key: key, value: value, source: source, active: 1 }, "pinnedSet rename");
      return { ok: true, saved: true, updated: true };
    }
  }
  await run(env,
    "INSERT INTO pinned_facts (fact_key, value, source, confirmed_at, active) VALUES (?,?,?,?,1) " +
    "ON CONFLICT(fact_key) DO UPDATE SET value=excluded.value, source=excluded.source, " +
    "confirmed_at=excluded.confirmed_at, active=1",
    key, value, source, nowIso());
  await closeFactVersion(env, key);
  const versionEvent = !before ? "add" : (before.active ? "update" : "reactivate");
  await addFactVersion(env, key, value, source, versionEvent, false);
  await auditPinned(env, before ? "pin_update" : "pin_add", key, before,
    { fact_key: key, value: value, source: source, active: 1 }, "pinnedSet save");
  return { ok: true, saved: true };
}

// 运行时拼核心背景，替代写死在源码里的 IMPORTANT_FACTS（会过期）
export async function pinnedPrefix(env) {
  try {
    const rows = await all(env, "SELECT fact_key, value FROM pinned_facts WHERE active=1 ORDER BY confirmed_at");
    if (!rows.length) return "";
    return [
      "【核心背景】你正在为用户服务。以下是用户本人确认过的事实，问到它们时优先级最高：",
      ...rows.map((r) => "- " + r.fact_key + "：" + r.value),
      "",
      "如果用户问及这些事实，直接回答，不要说「档案里没有记录」。",
      "【优先级】用户问到上面**同一个人、同一件事**时，以这些事实为准，高于检索片段。",
      // 下面这段边界是必须的，不是客套。
      // 原文只写了「这些事实高于任何检索片段；两者冲突时一律以此为准」，无条件。
      // 实测后果：小抄里没有配偶条目，用户问「我老婆叫什么」，检索明明命中了
      // 正确的人物档案，模型仍然从小抄里抓了唯一的女性名字答「你老婆叫张莉」
      // （张莉是他母亲）。temperature=0 下 3/3 次稳定复现。
      // 所以优先级必须限定在「同一主体」，并且显式禁止跨关系填空。
      "【边界·必须遵守】这份小抄只覆盖它列出的那几个人和事，没列出的就是没有。",
      "  - 问到小抄里没有的人物关系（配偶、子女、兄弟姐妹、朋友等），",
      "    绝不能拿小抄里任何一个人的名字去填空，哪怕性别、辈分看起来对得上。",
      "    母亲的名字不是配偶的名字，父亲的名字不是子女的名字。",
      "  - 小抄没有、检索片段里有：按片段回答，并注明来源文件名。",
      "  - 小抄没有、片段里也没有：直说「档案里没有记录」。",
      "    宁可说不知道，也不能张冠李戴——答错人物关系比答不出来伤害大得多。"
    ].join("\n");
  } catch { return ""; }
}

// 事实类问题先看小抄，命中就 0 token 直答
// 「这句话是不是在问事」的门禁。
//
// 为什么要门禁：小抄匹配是纯关键词的，没有模型兜底。如果不设门禁，
// 一条日记「今天我妈打电话来了」会因为含「妈」被判成查询，直接答成
// 「你母亲叫张莉」——用户的话就丢了。既有原则是「宁可多存一条，也不要丢用户的话」，
// 所以只有出现疑问信号时才走小抄。
//
// 只收疑问词，不收实体名词（籍贯/八字/生日/名字 这类）。
// 收实体名词会让「今天去算了八字」这种日记被吞掉，代价远大于收益。
// 副作用是「我的籍贯」这种光杆名词短语仍会被当成日记存起来——这是刻意的取舍，
// 要改需要另一套判定，不在这一版里悄悄改。
//
// 这段正则原本在 index.js 里被 aiChatRouter 和 aiChatStream 各抄了一份，
// 两份可以各自漂移（实测已经不一致过），所以收敛到这里只留一份。
export const FACT_QUESTION_RE =
  /[?？]|吗|呢|哪|啥|怎么|为什么|如何|有没有|是不是|多少|几岁|几次|几场|几遍|多久|多大|叫什么|是谁|什么时候|名字/;

export function looksLikeFactQuestion(text) {
  return FACT_QUESTION_RE.test(String(text || ""));
}

// 亲属称谓的单字（妈/爸/哥/姐…）。中文口语就是会说「我妈叫什么」，
// 而小抄里的键写的是「母亲|妈妈|妈」，所以单字必须能参与匹配。
// 只白名单亲属称谓，不放开所有单字：放开的话，将来谁写一条键为「钱」的事实，
// 任何含「钱」的问句都会被它截胡。
const KIN_SINGLE = new Set(["妈", "爸", "哥", "姐", "弟", "妹", "爷", "奶", "姥", "叔", "舅", "姨", "婶", "嫂", "娃", "儿", "女"]);

export async function tryFactAnswer(env, question) {
  const q = s(question, 300);
  if (!q) return null;
  let rows;
  try { rows = await all(env, "SELECT fact_key, value FROM pinned_facts WHERE active=1"); }
  catch { return null; }
  if (!rows.length) return null;
  const keys = (k) => String(k)
    .split(/[|/,，、\s]+/)
    .filter((x) => x.length >= 2 || KIN_SINGLE.has(x));
  const QUESTION_WORDS = new Set(["叫什么", "什么时候", "哪一年", "哪年", "是谁",
    "多少", "几岁", "在哪", "名字", "我叫什么", "什么时候买房", "哪年出生"]);
  // 光杆疑问词没有主语，不能用它兜底。
  // 实测：旧代码第二轮允许「叫什么」命中，于是「我老婆叫什么」「我妈叫什么」
  // 「我爸叫什么」全部答成「你叫王磊。」——把自己的名字当成老婆/妈/爸的名字。
  // 0 token 直答不经过模型，也没有任何下游校验，等于系统自信地答错。
  // 只有自带主语的疑问键（我叫什么 / 我哪年出生）才允许兜底。
  const selfQuestion = (k) => k.startsWith("我");
  function pick(allowQuestion) {
    let best = null, bestLen = 0;
    for (const r of rows) {
      for (const k of keys(r.fact_key)) {
        if (QUESTION_WORDS.has(k) && !(allowQuestion && selfQuestion(k))) continue;
        if (q.indexOf(k) >= 0 && k.length > bestLen) { best = r; bestLen = k.length; }
      }
    }
    return best;
  }
  // 第一轮只认实体（母亲/考公/买房/住哪），第二轮才允许「自带主语」的疑问键兜底。
  const best = pick(false) || pick(true);
  if (best) return { ok: true, type: "query", answer: best.value, sources: [],
    keywords: [best.fact_key], retrieval: "pinned_fact", model_used: "none", cached: true };

  // 自报姓名类问题：小抄里没有姓名条目时，绝不能让模型从联系人名/文件名里猜。
  // 实测 2026-11-05：姓名小抄被误停用后，问「我叫什么」检索到庄的聊天记录，
  // glm-4-flash 把会话对象「庄」答成了用户的名字（「你叫庄。」）。
  // 这类问题答案只有两种：小抄里的姓名，或「档案里没有记录」；不交给模型自由发挥。
  if (/我叫什么|我的名字|我是谁|我叫啥/.test(q)) {
    return { ok: true, type: "query", answer: "档案里没有记录你的名字。", sources: [],
      keywords: ["姓名"], retrieval: "self_name_guard", model_used: "none", cached: true };
  }

  // 小抄没有时，查「你亲手确认过」的结构化索引（越点越全，不走模型）
  try {
    const fi = await all(env, "SELECT subject, value, occurred_at FROM fact_index ORDER BY id DESC LIMIT 200");
    const words = q.match(/[\u4e00-\u9fa5]{2,4}/g) || [];
    let hit = null, wlen = 0;
    for (const r of fi) {
      for (const w of words) {
        if (w.length > wlen && String(r.value || "").indexOf(w) >= 0) { hit = r; wlen = w.length; }
      }
    }
    if (hit) return { ok: true, type: "query", answer: String(hit.value).slice(0, 300),
      sources: [], keywords: [hit.subject], retrieval: "fact_index",
      model_used: "none", cached: true, occurred_at: hit.occurred_at || null };
  } catch {}
  // 亲属关系问题：小抄里没有对应条目时，绝不让模型拿别的名字填空。
  // 实测 2026-11-05：问「我老婆叫什么」，小抄只有母亲张莉，glm-4-flash 直接答
  // 「你老婆叫张莉」——提示词边界被弱模型忽略，必须在代码层兜底。
  // 有了对应小抄（键里含这些词）时上面的 pick() 已经命中，不会走到这里。
  const RELATION_GUARDS = [
    { re: /老婆|媳妇|妻子|配偶|爱人|对象/, label: "配偶" },
    { re: /孩子|儿子|女儿|子女/, label: "孩子" },
    { re: /哥哥|姐姐|弟弟|妹妹|兄弟|姐妹|我哥|我姐|我弟|我妹/, label: "兄弟姐妹" }
  ];
  for (const g of RELATION_GUARDS) {
    if (g.re.test(q)) {
      return {
        ok: true, type: "query",
        answer: "档案里没有记录你" + g.label + "的信息。可以先在一页小抄里添加一条。",
        sources: [], keywords: [g.label], retrieval: "relation_guard",
        model_used: "none", cached: true
      };
    }
  }

  return null;
}

// ---------------------------------------------------------------- 确认卡
const CARD_DAILY_LIMIT = 10;

// 确认卡只从「用户自己的口水原话」里抽：回忆录的口述原话 / 段落索引 / 后来补记的经历。
// 微信是双人聊天、账单/足迹/健康/Apple/OCR 是死数据，都不需要人确认；
// 便签里混着论文草稿、党建总结、工资方案，也不适合自动推给人确认；
// 分析报告是派生摘要，同样不作为切片来源。
// 抽错源 = 每天让人确认一堆无关噪声（2026-11-05 Owner 投诉）。
const CARD_SOURCE_WHERE = "category = '回忆录' AND title NOT LIKE '%分析报告%'";

// 文件头元数据行：YAML front matter、会话/时间范围/涉及人物这类块。
// 它们天生日期密集，旧逻辑「第一条含日期的行」必然选中它们，于是确认卡里
// 全是「时间范围: 2026-06-19 ～ …」这种垃圾断言。
function isMetaLine(line) {
  const raw = String(line || "").trim();
  if (!raw) return false;
  if (/^-{3,}$/.test(raw)) return true;
  // 去掉列表符号 / 引用符号 / 表格竖线再判断：
  // 实测遗漏形态是 "- 时间范围：…"（前面多一个 "- "）。
  const t = raw.replace(/^[\s|>*+\-]+/, "");
  if (/^(category|source|time_range|status|created|updated)\s*:/i.test(t)) return true;
  return /^(会话|时间范围|涉及人物|涉及地点|涉及事件|情绪高点|关键词|原始文件|数据源|文件|生成时间|修改时间|字数|正文字数|文件夹|条目数|总条数|清洗后消息数|参与者|并入时间|导出时间)\s*[:：]/.test(t);
}

// 账单型行：数字多、中文少，或明显是还款/账单流水。
// 这些是「死数据」，不该拿来让人点「对」——Owner 2026-11-05 明确要求。
function looksLikeLedger(t) {
  const s2 = String(t || "");
  if (/欠款|还款|账单|余额|转账|分期|借款|贷款|信用卡|花呗|借呗|白条|还款日/.test(s2)) return true;
  const cn = (s2.match(/[\u4e00-\u9fff]/g) || []).length;
  const digits = (s2.match(/\d/g) || []).length;
  return digits >= 12 && cn < 25;
}

function chineseLen(t) {
  return (String(t || "").match(/[\u4e00-\u9fff]/g) || []).length;
}

function claimFromLine(line) {
  // 规则生成"AI 想记成"，不调模型：把补录/记录类日期误当成事件日期，是最典型的坑。
  // 找不到具体日期就返回 null——旧版用「这」兜底，生成过一句没有主语的
  // 「系统可能把「这」当成事件发生日」，用户点「对」后直接污染事实层。
  const m = String(line).match(/(20\d{2}[-/]\d{1,2}[-/]\d{1,2})/);
  if (!m) return null;
  if (/补录|记录于|登记于|便签/.test(line)) {
    return "系统可能把「" + m[1] + "」当成事件发生日（其实是补录/记录日）";
  }
  return null;
}

// 切片确认：只从「用户自己的话」里抽，不调模型。
//   段落索引 → 每一条 P 行就是一段口述原话；
//   便签     → 只取「未分类 / 备忘录」里的叙事句，读书笔记和事业单位资料跳过；
//   其他     → 取一段有上下文的叙事行。
// 账单流水（数字多、中文少，或含欠款/还款/余额等）一律不进确认池——那是死数据。
// 人点一次「对」，只往结构化索引写一条；小抄不再自动增长（Owner 2026-11-05 定）。
export async function factSliceSeed(env, max) {
  if (max <= 0) return 0;
  const docs = await all(env,
    "SELECT doc_id, path, title, category, content FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND " + CARD_SOURCE_WHERE + " " +
    "ORDER BY RANDOM() LIMIT 10");
  let n = 0;
  for (const d of docs) {
    if (n >= max) break;
    const content = String(d.content || "");
    const title = String(d.title || "");
    const candidates = [];

    if (/段落索引/.test(title)) {
      // 口述原话索引：P 行是用户的口水原话；切片带前后各 2 行上下文，
      // 否则卡片里「原文」和「AI 挑出的那句」是同一句，人看不出哪句是哪句。
      const rawLines = content.split(/\n/);
      for (let i = 0; i < rawLines.length; i++) {
        const m = rawLines[i].trim().match(/^[-*\s]*P\d+\s+L\d+(?:-L\d+)?\s+\d+字\s+(.+)$/);
        if (!m) continue;
        const claim = m[1].replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
        if (chineseLen(claim) < 12 || looksLikeLedger(claim)) continue;
        const ctx = [];
        for (let j = Math.max(0, i - 2); j <= Math.min(rawLines.length - 1, i + 2); j++) {
          const raw = rawLines[j].trim();
          const pm = raw.match(/^[-*\s]*P\d+\s+L\d+(?:-L\d+)?\s+\d+字\s+(.+)$/);
          if (pm) { ctx.push(pm[1].replace(/\*\*/g, "").trim()); continue; }
          if (/^\[锚点\]/.test(raw) || /^#{1,6}\s/.test(raw) || isMetaLine(raw)) continue;
          if (!/[\u4e00-\u9fff]/.test(raw)) continue;
          ctx.push(raw.replace(/\*\*/g, "").replace(/^[\s|#>*+\-]+/, "").trim());
        }
        candidates.push({ claim: claim.slice(0, 160), slice: ctx.join("\n").slice(0, 700) });
      }
    } else if (d.category === "便签") {
      // 一条便签一个候选；只留生活类文件夹，跳过读书笔记/事业单位/歌词/APP
      const parts = content.split(/\n(?=### \[\d+\])/);
      for (const p of parts) {
        if (!/^### \[\d+\]/.test(p.trim())) continue;
        const folder = (p.match(/-\s*文件夹[:：]\s*(.+)/) || [])[1] || "";
        if (!/未分类|备忘录/.test(folder)) continue;
        const body = p.split(/\n/).map((x) => x.trim()).filter((x) =>
          x && !isMetaLine(x) && !/^#{1,6}\s/.test(x) && !/^[-|]/.test(x) &&
          !/^---$/.test(x) && /[\u4e00-\u9fff]/.test(x));
        const picks = body.filter((x) => chineseLen(x) >= 15 && !looksLikeLedger(x));
        if (!picks.length) continue;
        // 取这条便签里最长的一句做断言，原文只给正文（去掉文件夹/修改时间等元数据）
        picks.sort((a, b) => b.length - a.length);
        candidates.push({ claim: picks[0].slice(0, 160), slice: body.join("\n").slice(0, 700) });
      }
    } else {
      const lines = content.split(/\n/).map((x) => x.trim()).filter((t) =>
        t.length > 10 && !isMetaLine(t) && !/^\[锚点\]/.test(t) && !/^#{1,6}\s/.test(t) &&
        !/^\|/.test(t) && /[\u4e00-\u9fff]/.test(t) &&
        !/^\*{0,2}(证据|特征|置信度|判断|说明|备注|结论)\*{0,2}\s*[:：]/.test(t.replace(/^[\s|>*+\-]+/, "")));
      for (let i = 0; i < lines.length; i++) {
        const claim = lines[i].replace(/\*\*/g, "").replace(/^[\s|#>*+\-]+/, "").slice(0, 160);
        if (chineseLen(claim) < 15 || looksLikeLedger(claim)) continue;
        const from = Math.max(0, i - 2), to = Math.min(lines.length, i + 3);
        candidates.push({ claim, slice: lines.slice(from, to).join("\n").slice(0, 700) });
      }
    }

    // 打散候选顺序，避免每天总是同一批切片
    for (let k = candidates.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1));
      const tmp = candidates[k]; candidates[k] = candidates[j]; candidates[j] = tmp;
    }
    for (const c of candidates) {
      if (n >= max) break;
      if (!c.claim || !c.slice) continue;
      const dup = await one(env, "SELECT id FROM confirm_cards WHERE original_text=? LIMIT 1", c.slice);
      if (dup) continue;
      await run(env,
        "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, doc_id, doc_path, status) " +
        "VALUES ('fact_slice', ?, ?, ?, ?, ?, 'pending')",
        c.slice, c.claim, "点「对」只写进结构化索引，不写小抄", d.doc_id, d.path);
      n++;
    }
  }
  return n;
}

export async function confirmSeed(env) {
  const pend = await one(env, "SELECT COUNT(*) AS n FROM confirm_cards WHERE status='pending'");
  let need = CARD_DAILY_LIMIT - Number(pend && pend.n || 0);
  if (need <= 0) return { ok: true, added: 0, reason: "pool_full" };

  // 7 天没碰的自动收起来，不占名额
  await run(env,
    "UPDATE confirm_cards SET status='shelved' WHERE status='pending' AND created_at < datetime('now','-7 days')");

  // 来源一：补录/记录日期型歧义（"青岛买房"那类幻觉的根因）
  const docs = await all(env,
    "SELECT doc_id, path, title, content FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND " + CARD_SOURCE_WHERE + " " +
    "AND (content LIKE '%补录%' OR content LIKE '%记录于%') ORDER BY updated DESC LIMIT 8");
  const added = [];

  // 每天留最多 4 张给"随机切片建索引"，其余给冲突与抽检
  const sliced = await factSliceSeed(env, Math.min(4, need));
  need -= sliced;
  for (let i = 0; i < sliced; i++) added.push("fact_slice");

  for (const d of docs) {
    if (need <= 0) break;
    const lines = String(d.content || "").split(/\n/).filter((l) => /补录|记录于|登记于/.test(l) && l.length < 300);
    for (const line of lines.slice(0, 2)) {
      if (need <= 0) break;
      const claim = claimFromLine(line);
      if (!claim) continue;
      const dup = await one(env, "SELECT id FROM confirm_cards WHERE original_text=? LIMIT 1", line.trim().slice(0, 500));
      if (dup) continue;
      await run(env,
        "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, doc_id, doc_path, status) " +
        "VALUES ('date_ambiguity', ?, ?, ?, ?, ?, 'pending')",
        line.trim().slice(0, 500), claim, "来自档案原文，点开可看上下文", d.doc_id, d.path);
      added.push("date_ambiguity");
      need--;
    }
  }

  // 不再生产 random_audit 卡：随机窗口会把「文件夹/修改时间」这种元数据
  // 当成原话推给人确认（2026-11-05 实测）。要抽检，用「上一条不对」主动报。
  // 确认池只留：fact_slice（自己的口述/便签切片）、date_ambiguity、user_report、ui_change。
  return { ok: true, added: added.length, kinds: added };
}

export async function confirmList(env, status) {
  const st = s(status || "pending", 30);
  const rows = await all(env,
    "SELECT id, kind, original_text, ai_claim, context_text, doc_id, doc_path, status, created_at " +
    "FROM confirm_cards WHERE status=? ORDER BY created_at DESC LIMIT 20", st);
  const counts = await all(env, "SELECT status, COUNT(*) AS n FROM confirm_cards GROUP BY status");
  return { ok: true, cards: rows, counts, limit: CARD_DAILY_LIMIT };
}

export async function confirmDecide(env, body) {
  const id = Number(body.id || 0);
  const action = s(body.action, 20);

  // 用户在对话里点「上一条不对」：把原话和当时的回答一起放进待确认
  if (action === "report") {
    const content = s(body.content, 2000).trim();
    const claim = s(body.claim, 2000).trim() || "这条回答不对，请核对";
    if (!content) return fail("content_required");

    // 同一句问话 + 同一条回答，池子里还挂着就不再插一张。
    // 2026-11-06 实测：连点三次「上一条不对」会生成 #92/#93/#94 三张一字不差的卡。
    // 只拦 pending：已被拒/已确认过的旧卡不该挡住「答案改了、我又报一次」。
    const dup = await one(env,
      "SELECT id FROM confirm_cards WHERE kind='user_report' AND status='pending' " +
      "AND original_text=? AND ai_claim=? LIMIT 1", content, claim);
    if (dup) return { ok: true, reported: false, reason: "duplicate_pending", id: dup.id };

    // 「上一条不对」也必须守池子上限（原来它绕过了 CARD_DAILY_LIMIT 直接 INSERT）。
    // 满了就把最旧的一张待确认卡收起来：不删数据、不静默丢掉新反馈。
    const pend = await one(env, "SELECT COUNT(*) AS n FROM confirm_cards WHERE status='pending'");
    if (Number((pend && pend.n) || 0) >= CARD_DAILY_LIMIT) {
      const oldest = await one(env,
        "SELECT id FROM confirm_cards WHERE status='pending' ORDER BY created_at ASC, id ASC LIMIT 1");
      if (oldest) {
        await run(env, "UPDATE confirm_cards SET status='shelved', decided_at=? WHERE id=?", nowIso(), oldest.id);
      }
    }

    await run(env,
      "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, status) " +
      "VALUES ('user_report', ?, ?, ?, 'pending')",
      content, claim, "用户在对话里标记");
    return { ok: true, reported: true };
  }
  if (!id) return fail("id_required");
  const c = await one(env, "SELECT * FROM confirm_cards WHERE id=?", id);
  if (!c) return fail("card_not_found", 404);

  // 界面改动：点「对」才真正写云端配置
  if (c.kind === "ui_change") {
    if (action === "accept") {
      let cfg = null;
      try { cfg = JSON.parse(c.context_text || "[]"); } catch {}
      if (!Array.isArray(cfg) || !cfg.length) return fail("bad_config", 400);
      await uiConfigSet(env, { key: "panels", value: cfg });
      await run(env, "UPDATE confirm_cards SET status='accepted', decided_at=? WHERE id=?", nowIso(), id);
      return { ok: true, accepted: true, applied: "ui_config.panels" };
    }
    await run(env, "UPDATE confirm_cards SET status='rejected', decided_at=? WHERE id=?", nowIso(), id);
    return { ok: true, rejected: true, note: "界面保持原样" };
  }

  if (action === "reject") {
    await run(env, "UPDATE confirm_cards SET status='rejected', decided_at=? WHERE id=?", nowIso(), id);
    return { ok: true, rejected: true };
  }

  // 记录候选事实：确认/修改后写入结构化索引；不是（reject）走上面。
  if (c.kind === "record_fact") {
    if (action !== "accept" && action !== "edit") return fail("unsupported_action", 400);
    let ctx = {};
    try { ctx = JSON.parse(c.context_text || "{}"); } catch {}
    const value = (action === "edit" ? s(body.edit, 1000).trim() : s(c.original_text || c.ai_claim, 1000).trim());
    if (!value) return fail("edit_required");
    const kindLabel = ctx.record_kind === "past" ? "往事" : "当下";
    const occurred = ctx.record_kind === "now" ? (ctx.record_date || null) : null;
    try {
      await run(env,
        "INSERT INTO fact_index (subject, predicate, value, occurred_at, recorded_at, doc_id, evidence, source) " +
        "VALUES (?,?,?,?,?,?,?,?)",
        "我", "记录确认（" + kindLabel + "）", value, occurred, nowIso(),
        c.doc_id || null, String(c.original_text || "").slice(0, 500), "record_confirm");
    } catch {}
    await run(env, "UPDATE confirm_cards SET status='accepted', decided_at=?, user_edit=? WHERE id=?",
      nowIso(), value, id);
    await confirmSeed(env);
    return { ok: true, accepted: true, indexed: true, note: "已写入结构化索引（记录确认）" };
  }

  // 「对」到底断言了什么，必须按 kind 解析——绝不能把 ai_claim 里的界面文案
  // 当成事实值（旧版就这样把小抄写成了「这条还准吗？」）。
  // Owner 2026-11-05 决定：确认卡不再写 pinned_facts，只写 fact_index。
  // 小抄会被整表注入每一次系统提示词，一条脏事实就是永久噪声；fact_index 可重建。
  let value = "";
  let predicate = "人工确认片段";
  let indexed = true;
  if (action === "accept" || action === "supplement") {
    if (c.kind === "fact_slice") {
      value = s(c.ai_claim, 1000);           // 卡片高亮的那一行才是断言
    } else if (c.kind === "date_ambiguity") {
      value = s(c.original_text, 1000);      // 断言的是「这段原文里的日期是补录日」
      predicate = "补录日期（非事发）";
    } else if (action === "accept") {
      // random_audit：只表示「这条旧记录仍然可信」，不是一条新事实；
      // user_report：只表示「那条回答不对」，也不该反向写事实。
      indexed = false;
    }
    if (action === "supplement") {
      const sup = s(body.supplement, 1000).trim();
      if (!sup) return fail("supplement_required");
      if (!value) value = s(c.original_text || c.ai_claim, 1000);
      value = value + "（补充：" + sup + "）";
      predicate = "人工确认片段（含补充）";
      indexed = true;
    }
  } else if (action === "edit") {
    value = s(body.edit, 1000).trim();
    predicate = c.kind === "date_ambiguity" ? "补录日期（非事发）" : "人工更正片段";
  }
  if (!value && indexed) return fail("edit_required");

  if (indexed) {
    // 人确认过的片段 → 结构化索引。occurred_at 一律 NULL：
    // Owner 红线是「年份不可自行推算入档」，切片里的日期是记录日，不是事发日。
    try {
      const seg = String(c.doc_path || "").replace(/\\/g, "/").split("/");
      await run(env,
        "INSERT INTO fact_index (subject, predicate, value, occurred_at, recorded_at, doc_id, evidence, source) " +
        "VALUES (?,?,?,NULL,?,?,?,?)",
        seg.length > 1 ? seg[seg.length - 2] : (c.kind === "user_report" ? "我" : "未分类"), predicate, value,
        nowIso(), c.doc_id || null, String(c.original_text || "").slice(0, 500), "human_confirmed");
    } catch {}
  }
  await run(env, "UPDATE confirm_cards SET status='accepted', decided_at=?, user_edit=? WHERE id=?",
    nowIso(), value || null, id);
  // 点掉一张才补一张
  await confirmSeed(env);
  return {
    ok: true, accepted: true, indexed,
    note: indexed
      ? (action === "supplement" ? "已补充并写入结构化索引" : "已写入结构化索引（不写小抄）")
      : "已确认，本卡不产生事实条目"
  };
}

// ---------------------------------------------------------------- 洞察卡（一个生成器，九种卡片）
// 全部用 SQL / 正则算出来，不调模型：便宜小模型做事实提炼是最差办法。
export const INSIGHT_KINDS = [
  "weekly", "money", "bazi_review", "relationship", "replay",
  "wordfreq", "health", "clone", "socratic"
];

const BAZI_BASE = {
  bazi: "乙亥 甲申 甲戌 癸酉",
  dayMaster: "甲木", month: "申月身弱", likes: "喜水木",
  dayun: "庚辰（2026.9 - 2036.9）",
  note: "命理只作辅助参照，用于解释窗口与倾向，不给未来吉凶预测；与真实经历冲突时以经历为准。"
};

function topN(map, n) {
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, n);
}

async function chatTexts(env) {
  const rows = await all(env, "SELECT content FROM chat_logs ORDER BY id DESC LIMIT 500");
  return rows.map((r) => s(r.content, 2000)).filter(Boolean);
}

async function docsOf(env, category, limit = 3) {
  return await all(env,
    "SELECT title, content FROM documents WHERE COALESCE(deleted_at,'')='' AND category=? " +
    "AND " + DOC_CANONICAL_SQL + " " +
    "ORDER BY canonical DESC, LENGTH(content) DESC LIMIT " + Number(limit), category);
}

function moneyFromText(text) {
  const out = [];
  const re = /(20\d{2}[-/]\d{1,2}[-/]\d{1,2})[^\n]{0,80}?(\d{2,9}(?:\.\d{2})?)/g;
  let m;
  while ((m = re.exec(text)) !== null && out.length < 400) out.push({ date: m[1], amount: Number(m[2]) });
  return out;
}

function yearFromText(text) {
  const years = new Map();
  const re = /(20\d{2})[-/年](\d{1,2})?/g;
  let m;
  while ((m = re.exec(text)) !== null) years.set(m[1], (years.get(m[1]) || 0) + 1);
  return years;
}

async function cardWeekly(env) {
  const logs = await chatTexts(env);
  const freq = new Map();
  for (const t of logs) {
    for (const w of ["累", "烦", "忙", "钱", "想", "没意思", "开心", "焦虑"]) {
      if (t.indexOf(w) >= 0) freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const top = topN(freq, 3).map(([w, n]) => w + " " + n + " 次").join("、") || "暂无高频词";
  return {
    title: "本周洞察 · 一条", body:
      "近 " + logs.length + " 条记录里出现最多的是：" + top + "。\n" +
      "这是数出来的，不是 AI 的解读。如果某个词让你意外，可以点开档案库翻原文核对。",
    evidence: "chat_logs"
  };
}

async function cardMoney(env) {
  const docs = await docsOf(env, "账单", 2);
  const items = docs.flatMap((d) => moneyFromText(String(d.content || "").slice(0, 400000)));
  const byMonth = new Map();
  for (const it of items) {
    const k = it.date.slice(0, 7);
    byMonth.set(k, (byMonth.get(k) || 0) + it.amount);
  }
  const top = topN(byMonth, 6).map(([k, v]) => k + "：" + Math.round(v).toLocaleString() + " 元").join("\n");
  return {
    title: "金钱心理图谱 · 按月的数字", body:
      "从账单原文里按日期抓到 " + items.length + " 笔金额。\n" + (top || "未抓到可对齐的日期与金额") +
      "\n\n这些只是流水，不是评价。要不要结合当时的记录看情绪，由你决定。",
    evidence: "documents.category=账单"
  };
}

async function cardBaziReview(env) {
  const docs = await docsOf(env, "时间线", 1);
  const years = docs.length ? yearFromText(String(docs[0].content || "").slice(0, 300000)) : new Map();
  const list = topN(years, 8).map(([y, n]) => y + " 年：" + n + " 条记载").join("\n");
  return {
    title: "八字流年 · 与真实经历的对齐", body:
      "排盘：" + BAZI_BASE.bazi + "；日主" + BAZI_BASE.dayMaster + "，" + BAZI_BASE.month + "，" +
      BAZI_BASE.likes + "；当前大运 " + BAZI_BASE.dayun + "。\n\n" +
      "档案里各年份的记载条数：\n" + (list || "未解析到年份") +
      "\n\n" + BAZI_BASE.note,
    evidence: "documents.category=时间线 + 用户档案"
  };
}

async function cardRelationship(env) {
  const docs = await docsOf(env, "微信", 1);
  const text = docs.length ? String(docs[0].content || "").slice(0, 200000) : "";
  const hits = ["分手", "吵架", "冷战", "生气", "喜欢", "在吗", "算了"].filter((w) => text.indexOf(w) >= 0);
  return {
    title: "关系风控 · 先看投入再看结论", body:
      "在一份微信档案里出现的信号词：" + (hits.join("、") || "无") +
      "。\n\n这里不做劝分劝合，只提醒一句：投入的时间、钱和情绪是可以数出来的，" +
      "要不要继续，是你自己的决定。需要时可以在对话里点开「理智分析师」。",
    evidence: "documents.category=微信"
  };
}

async function cardReplay(env) {
  const docs = await docsOf(env, "时间线", 1);
  const text = docs.length ? String(docs[0].content || "").slice(0, 300000) : "";
  const risky = ["全部身家", "借钱", "冲动", "赌", "一定要", "必须拿下"].filter((w) => text.indexOf(w) >= 0);
  return {
    title: "历史重演雷达 · 事中提醒", body:
      "档案里出现过的高风险措辞：" + (risky.join("、") || "暂未命中") +
      "。\n\n以后你写下类似的话时，系统会把它和这段历史并排给你看，不替你做判断。",
    evidence: "documents.category=时间线"
  };
}

async function cardWordfreq(env) {
  const logs = await chatTexts(env);
  const freq = new Map();
  const stop = new Set(["我们", "你们", "他们", "这个", "那个", "可以", "什么", "怎么", "因为", "所以", "就是", "没有", "一个", "自己", "现在", "觉得"]);
  for (const t of logs) {
    const clean = t.replace(/[^\u4e00-\u9fa5]/g, "");
    for (let i = 0; i + 2 <= clean.length; i++) {
      const w = clean.slice(i, i + 2);
      if (!stop.has(w)) freq.set(w, (freq.get(w) || 0) + 1);
    }
  }
  const top = topN(freq, 10).map(([w, n]) => w + " " + n).join("、");
  return { title: "潜意识词频 · 数出来的", body: "最近记录里最高频的双字词：" + (top || "样本不足") +
    "\n\n只是统计，不是诊断。", evidence: "chat_logs 双字滑窗" };
}

async function cardHealth(env) {
  const docs = await docsOf(env, "健康", 1);
  const text = docs.length ? String(docs[0].content || "").slice(0, 300000) : "";
  const nums = [];
  const re = /(20\d{2}[-/]\d{1,2}[-/]\d{1,2})[^\n]{0,60}?(\d{2,3}(?:\.\d+)?)\s*(?:bpm|次|小时|步|kg)/gi;
  let m; while ((m = re.exec(text)) !== null && nums.length < 60) nums.push(m[1] + " " + m[2]);
  const logs = await chatTexts(env);
  const fatigue = ["累", "困", "没劲", "疲", "睡不好", "熬"].reduce((n, w) =>
    n + logs.filter((t) => t.indexOf(w) >= 0).length, 0);
  const body = "从健康档案抓到 " + nums.length + " 个带日期的数值点。\n" +
    nums.slice(0, 8).join("\n") +
    "\n\n近 " + logs.length + " 条随口记录里，提到累/困/熬夜的有 " + fatigue + " 条。" +
    "\n\n不推断身体状态，只把数摆出来给你看。";
  return { title: "精力曲线 · 原始数据点", body, evidence: "documents.category=健康 + chat_logs" };
}

async function cardClone(env) {
  const logs = await chatTexts(env);
  const samples = logs.filter((t) => t.length >= 8 && t.length <= 80).slice(0, 12);
  return { title: "你的语言样本 · 原话", body: samples.join("\n") || "样本不足，多说几句就有了。" +
    "\n\n以后想让我用你的口吻写东西，就以这些为样例，不凭空模仿。", evidence: "chat_logs 用户原话" };
}

async function cardSocratic(env) {
  return { title: "苏格拉底盘问 · 默认关闭", body:
    "重大决定前可开启。开启后我不安慰、不建议，只连续追问：\n" +
    "1. 这件事最坏的结果是什么，你扛得住吗？\n2. 有没有证据支持你现在这个判断？\n" +
    "3. 如果一年后回头看，你会怎么评价今天？\n\n" +
    "回答之前先看档案里有没有类似的过去。", evidence: "模式预设" };
}

const CARD_BUILDERS = {
  weekly: cardWeekly, money: cardMoney, bazi_review: cardBaziReview,
  relationship: cardRelationship, replay: cardReplay, wordfreq: cardWordfreq,
  health: cardHealth, clone: cardClone, socratic: cardSocratic
};

export async function insightGenerate(env, kind) {
  const kinds = kind && kind !== "all" ? [s(kind, 30)] : INSIGHT_KINDS;
  const out = [];
  for (const k of kinds) {
    const fn = CARD_BUILDERS[k];
    if (!fn) continue;
    try {
      const c = await fn(env);
      await run(env,
        "INSERT INTO insight_cards (kind, title, body, evidence, created_at) VALUES (?,?,?,?,?)",
        k, c.title, c.body, c.evidence || "", nowIso());
      out.push({ kind: k, title: c.title });
    } catch (e) { out.push({ kind: k, error: String(e).slice(0, 120) }); }
  }
  return { ok: true, generated: out };
}

export async function insightList(env, kind) {
  const rows = kind
    ? await all(env, "SELECT * FROM insight_cards WHERE kind=? ORDER BY id DESC LIMIT 12", s(kind, 30))
    : await all(env,
      "SELECT * FROM insight_cards WHERE id IN (SELECT MAX(id) FROM insight_cards GROUP BY kind) ORDER BY kind");
  return { ok: true, cards: rows, kinds: INSIGHT_KINDS };
}

// 建议类问题直读预计算卡片：0 token，不做实时深度分析
// 用户问"给我点建议/帮我复盘"时，洞察卡是上周就算好的，直接读结论即可。
export async function tryInsightAnswer(env, question) {
  const q = s(question, 300);
  // 明确的“提醒我…”先归待办；不要被“提醒我”这个洞察关键词抢走。
  if (parseReminder(q).matched) return null;
  if (!/建议|怎么办|该不该|帮我分析|怎么看|给我点|复盘|洞察|提醒我|注意什么/.test(q)) return null;
  let kind = "weekly";
  if (/钱|花|消费|账单|买房|财务/.test(q)) kind = "money";
  else if (/身体|累|睡|精力|健康|状态/.test(q)) kind = "health";
  else if (/八字|命理|流年|大运/.test(q)) kind = "bazi_review";
  else if (/她|他|关系|感情|相处|喜欢/.test(q)) kind = "relationship";
  else if (/以前|过去|重演|又|历史/.test(q)) kind = "replay";
  else if (/词|口头|总说|老说/.test(q)) kind = "wordfreq";
  else if (/盘问|追问|问问我|别哄/.test(q)) kind = "socratic";
  try {
    const c = await one(env,
      "SELECT title, body, evidence FROM insight_cards WHERE kind=? ORDER BY id DESC LIMIT 1", kind);
    if (!c) return null;
    return {
      ok: true, type: "query",
      answer: c.title + "\n\n" + c.body,
      sources: [], keywords: [kind], retrieval: "insight_card",
      model_used: "none", cached: true,
      insight_kind: kind, evidence: c.evidence || ""
    };
  } catch { return null; }
}

// 面具：不是九个功能，是九段提示词，读同一份档案
export const MASKS = {
  default: "默契老友：自然、直白，不说客套话。",
  analyst: "理智分析师：只讲事实和逻辑，不给情绪安慰。",
  coach: "心理教练：共情、引导，多问少下结论。",
  intimate: "私密教练：只谈亲密关系与相处策略，尊重边界，不评判。",
  bazi: "八字命理师：以命理为参照框架，落到真实经历证据；与经历冲突时以经历为准，标注置信度，不做吉凶预测。"
};

// ---------------------------------------------------------------- 每周洞察 / 反馈 / 后台执行器
// 一周最多一条；用户回「别烦我」后 30 天不再主动生成（避免变成骚扰）。
export async function weeklyEnsure(env) {
  const stop = await one(env,
    "SELECT created_at FROM insight_cards WHERE feedback='stop' ORDER BY id DESC LIMIT 1");
  if (stop && stop.created_at) {
    const t = Date.parse(String(stop.created_at).replace(" ", "T") + "Z");
    if (Number.isFinite(t) && Date.now() - t < 30 * 86400000) return { ok: true, skipped: "user_stopped" };
  }
  const last = await one(env,
    "SELECT created_at FROM insight_cards WHERE kind='weekly' ORDER BY id DESC LIMIT 1");
  if (last && last.created_at) {
    const t = Date.parse(String(last.created_at).replace(" ", "T") + "Z");
    if (Number.isFinite(t) && Date.now() - t < 7 * 86400000) return { ok: true, skipped: "within_week" };
  }
  return await insightGenerate(env, "weekly");
}

export async function weeklyLatest(env) {
  const c = await one(env,
    "SELECT id, title, body, evidence, feedback, created_at FROM insight_cards " +
    "WHERE kind='weekly' ORDER BY id DESC LIMIT 1");
  return { ok: true, card: c || null };
}

export async function feedbackSave(env, body) {
  const id = Number(body.id || 0);
  const v = s(body.verdict, 20);
  if (!id || !["helpful", "stop"].includes(v)) return fail("bad_feedback");
  await run(env, "UPDATE insight_cards SET feedback=? WHERE id=?", v, id);
  return { ok: true, saved: true, verdict: v };
}

// 后台执行器：领一张 ingest 任务，用规则做整理（抽日期/字数），不调模型。
// 真正的音频转写需要外部 ASR；文本型素材在这里就能完成闭环。
export async function runPendingTask(env) {
  const t = await one(env,
    "SELECT id, payload, title FROM system_tasks WHERE type='ingest' AND status='pending' ORDER BY id LIMIT 1");
  if (!t) return { ok: true, done: 0 };
  await run(env, "UPDATE system_tasks SET status='processing', claimed_by='cloud_cron', claimed_at=? WHERE id=?",
    nowIso(), t.id);
  let p = {};
  try { p = JSON.parse(t.payload || "{}"); } catch {}
  const d = await one(env,
    "SELECT title, content, occurred_at, recorded_at, path FROM documents WHERE doc_id=?", p.doc_id || "");
  let result;
  if (d) {
    const text = String(d.content || "");
    const dates = (text.match(/20\d{2}[-/]\d{1,2}[-/]\d{1,2}/g) || []).slice(0, 12);
    const years = Array.from(new Set(dates.map((x) => x.slice(0, 4))));
    result = JSON.stringify({
      title: d.title, chars: text.length, dates, years,
      occurred_at: d.occurred_at || null, recorded_at: d.recorded_at || null,
      path: d.path,
      note: "规则整理完成：原文未改，可在档案库翻阅；本步骤不调用模型、不消耗额度。"
    });
  } else {
    result = JSON.stringify({ note: "原文档未找到，任务关闭" });
  }
  await run(env, "UPDATE system_tasks SET status='completed', result=? WHERE id=?", result, t.id);
  return { ok: true, done: 1, task_id: t.id };
}

// 语言克隆：把用户本人原话作为风格样本注入，不凭空模仿
export async function cloneStylePrompt(env) {
  const logs = await chatTexts(env);
  const samples = logs.filter((t) => t.length >= 8 && t.length <= 80).slice(0, 8);
  return "【语言样本】以下是用户本人原话，请模仿其用词与句式，不要用书面腔：\n" +
    (samples.join("\n") || "（样本不足）");
}

// 云端界面配置：改样子不用改代码、不用部署，手机上点几下即生效
export async function uiConfigGet(env) {
  const rows = await all(env, "SELECT cfg_key, cfg_value FROM ui_config");
  const config = {};
  for (const r of rows) {
    try { config[r.cfg_key] = JSON.parse(r.cfg_value); } catch { config[r.cfg_key] = r.cfg_value; }
  }
  return { ok: true, config };
}
export async function uiConfigSet(env, body) {
  const k = s(body.key, 60).trim();
  if (!k) return fail("key_required");
  await run(env,
    "INSERT INTO ui_config (cfg_key, cfg_value, updated_at) VALUES (?,?,?) " +
    "ON CONFLICT(cfg_key) DO UPDATE SET cfg_value=excluded.cfg_value, updated_at=excluded.updated_at",
    k, JSON.stringify(body.value === undefined ? null : body.value), nowIso());
  return { ok: true, saved: true, key: k };
}
// 使用指南：存在 documents(category='manual')，改完上传即生效，不用部署
export async function guideGet(env) {
  // 带上 doc_id 与 path：scripts/push_manual.mjs 要靠它找回库里那一篇，
  // 不然同步只能猜路径，猜错就会造出第二份手册。
  const d = await one(env,
    "SELECT doc_id, title, path, content, COALESCE(updated_at, updated) AS updated_at FROM documents " +
    "WHERE category='manual' AND COALESCE(deleted_at,'')='' ORDER BY canonical DESC, updated_at DESC LIMIT 1");
  return { ok: true, guide: d ? {
    doc_id: d.doc_id, title: d.title, path: d.path,
    content: d.content, updated_at: d.updated_at
  } : null };
}

// 改界面不直接落库：先攒一张确认卡，人点了「对」才真正写 ui_config
export async function uiChangeRequest(env, body) {
  const panels = body.panels;
  if (!Array.isArray(panels) || !panels.length) return fail("panels_required");
  const cur = await uiConfigGet(env);
  const curPanels = (cur.config && cur.config.panels) || [];
  const summarize = (list) => list.map((p) =>
    (p.visible === false ? "（隐藏）" : "") + (p.name || p.id) + (p.open ? "〔展开〕" : "")).join(" → ");
  await run(env,
    "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, status) " +
    "VALUES ('ui_change', ?, ?, ?, 'pending')",
    "现在：" + (summarize(curPanels) || "默认顺序"),
    "改成：" + summarize(panels),
    JSON.stringify(panels));
  return { ok: true, pending: true };
}

export async function factIndexList(env) {
  const rows = await all(env,
    "SELECT id, subject, value, occurred_at, evidence, created_at FROM fact_index ORDER BY id DESC LIMIT 60");
  const c = await one(env, "SELECT COUNT(*) AS n FROM fact_index");
  return { ok: true, rows, total: Number(c && c.n || 0) };
}

// ---------------------------------------------------------------- 上传与大任务
export async function uploadIntake(env, body) {
  const content = s(body.content, 1600000);
  const path = s(body.path, 500).trim();
  const category = s(body.category, 60).trim() || "uncategorized";
  if (!path || !content.trim()) return fail("path_and_content_required");
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > 1536 * 1024) return fail("payload_too_large", 413, { bytes, limit: 1536 * 1024 });

  const encoder = new TextEncoder();
  const hashBuf = await crypto.subtle.digest("SHA-256", encoder.encode(content));
  const sha256 = Array.from(new Uint8Array(hashBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  const dup = await one(env, "SELECT doc_id AS id FROM documents WHERE sha256=?", sha256);
  if (dup) return { ok: true, skipped: true, reason: "duplicate_sha256", id: dup.id };

  const docId = "doc_" + crypto.randomUUID();
  const now = nowIso();
  // 事发时间 / 写下时间分开存。缺省时写下时间=现在，事发时间留空表示未知。
  const occurred = s(body.occurred_at, 40).trim() || null;
  const recorded = s(body.recorded_at, 40).trim() || now;
  const title = path.split(/[\\/]/).pop() || path;
  const source = s(body.source || "mobile_upload", 120);
  const meta = await prepareMetaForInsert(env, deriveDocumentMeta({
    doc_id: docId, path, title, category, source,
    logical_key: body.logical_key, layer: body.layer, authority: body.authority,
    canonical: body.canonical, quality_state: body.quality_state,
    batch_id: body.batch_id, source_model: body.source_model,
    supersedes_doc_id: body.supersedes_doc_id
  }), title);
  try {
    // 与 /api/upload 共用同一条写入语句；旧 canonical 的归档也在里面。
    await insertDocumentRow(env, {
      doc_id: docId, path, title, category, source,
      time_range: s(body.time_range || occurred || "", 80), content,
      body_md: content, body_bytes: bytes, sha256,
      created: now, updated: now, created_at: now, updated_at: now,
      occurred_at: occurred, recorded_at: recorded
    }, meta);
  } catch (e) {
    if (/UNIQUE/i.test(String(e))) return fail("path_conflict", 409, { path });
    return fail("insert_failed", 500, { detail: String(e).slice(0, 160) });
  }

  // 大活不当场干：挂一张云端任务卡，免费额度/本地打工脚本来领
  const big = body.big_task === true || bytes > 200 * 1024 || /audio|录音|转写/i.test(s(body.source_kind, 60));
  let taskId = null;
  if (big) {
    const r = await run(env,
      "INSERT INTO system_tasks (type, level, title, description, status, payload) " +
      "VALUES ('ingest','yellow',?,?,'pending',?)",
      "处理新档案：" + title,
      "上传后由后台领取：切片 / 转写 / 抽时间 / 归目录。原文已入库，可直接在档案库翻看。",
      JSON.stringify({ doc_id: docId, path, category, bytes }));
    taskId = r && r.meta && r.meta.last_row_id ? r.meta.last_row_id : null;
  }
  return { ok: true, doc_id: docId, bytes, occurred_at: occurred, recorded_at: recorded,
    task_id: taskId, big_task: !!big,
    meta: { logical_key: meta.logical_key, layer: meta.layer, authority: meta.authority,
      canonical: !!meta.canonical, quality_state: meta.quality_state, batch_id: meta.batch_id } };
}

export async function bigTasks(env) {
  const rows = await all(env,
    "SELECT id, type, level, title, description, status, claimed_by, created_at, result " +
    "FROM system_tasks ORDER BY created_at DESC LIMIT 60");
  const byStatus = {};
  for (const r of rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  return { ok: true, tasks: rows, by_status: byStatus };
}

// 折叠流时间线：年份 + 大事数，点开才展开
export async function timelineYears(env) {
  const docs = await docsOf(env, "时间线", 1);
  const text = docs.length ? String(docs[0].content || "").slice(0, 600000) : "";
  const years = new Map();
  for (const line of text.split(/\n/)) {
    const m = line.match(/(19\d{2}|20\d{2})[-/年](\d{1,2})?/);
    if (!m) continue;
    const y = m[1];
    if (!years.has(y)) years.set(y, []);
    const arr = years.get(y);
    if (arr.length < 8 && line.trim().length > 8) arr.push(line.trim().slice(0, 120));
  }
  return { ok: true, years: Array.from(years.entries()).sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, events]) => ({ year, count: events.length, events })) };
}

// ---------------------------------------------------------------- 一键搬家（store 模式 ZIP，无依赖）
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function zipStore(files) {
  const enc = new TextEncoder();
  const chunks = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.path);
    const data = enc.encode(f.content);
    const crc = crc32(data);
    const lh = new Uint8Array(30 + name.length);
    const v1 = new DataView(lh.buffer);
    v1.setUint32(0, 0x04034b50, true); v1.setUint16(4, 20, true);
    v1.setUint16(6, 0x0800, true); v1.setUint16(8, 0, true);
    v1.setUint32(14, crc, true); v1.setUint32(18, data.length, true);
    v1.setUint32(22, data.length, true); v1.setUint16(26, name.length, true);
    lh.set(name, 30);
    chunks.push(lh, data);
    const ch = new Uint8Array(46 + name.length);
    const v2 = new DataView(ch.buffer);
    v2.setUint32(0, 0x02014b50, true); v2.setUint16(4, 20, true);
    v2.setUint16(6, 20, true); v2.setUint16(8, 0x0800, true);
    v2.setUint16(10, 0, true); v2.setUint32(16, crc, true);
    v2.setUint32(20, data.length, true); v2.setUint32(24, data.length, true);
    v2.setUint16(28, name.length, true); v2.setUint32(42, offset, true);
    ch.set(name, 46);
    central.push(ch);
    offset += lh.length + data.length;
  }
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const eocd = new Uint8Array(22);
  const v3 = new DataView(eocd.buffer);
  v3.setUint32(0, 0x06054b50, true);
  v3.setUint16(8, files.length, true); v3.setUint16(10, files.length, true);
  v3.setUint32(12, cdSize, true); v3.setUint32(16, offset, true);
  return new Blob([...chunks, ...central, eocd], { type: "application/zip" });
}

export async function exportList(env) {
  const rows = await all(env,
    "SELECT category, COUNT(*) AS n, SUM(LENGTH(content)) AS chars FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' GROUP BY category ORDER BY n DESC");
  return { ok: true, categories: rows.map((r) => ({
    category: r.category, docs: Number(r.n), chars: Number(r.chars),
    url: "/api/kit/export?category=" + encodeURIComponent(r.category)
  })) };
}

export async function exportZip(env, category) {
  const rows = await all(env,
    "SELECT path, content, body_md FROM documents WHERE COALESCE(deleted_at,'')='' " +
    (category ? "AND category=? " : "") + "ORDER BY path LIMIT 120",
    ...(category ? [category] : []));
  if (!rows.length) return fail("no_documents", 404);
  const files = rows.map((r) => {
    let p = s(r.path).replace(/\\/g, "/").replace(/^.*?本地库\//, "");
    if (!p.endsWith(".md")) p += ".md";
    return { path: p, content: s(r.content || r.body_md || "", 1500000) };
  });
  const blob = zipStore(files);
  return new Response(blob.stream(), {
    status: 200,
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="lifeos-' + (category || "all") + '.zip"',
      "cache-control": "no-store"
    }
  });
}

// ---------------------------------------------------------------- 统一分发
// ---------------------------------------------------------------- 事实回滚（Phase 3）
// 参照 Zep/Graphiti：事实带时间，改错要能退回「当时那一版」，不是删了重打。
// pinned_fact_versions 已经记好账本，这里只是把某个版本重新立为当前值。
export async function pinnedRollback(env, body) {
  const key = s(body.fact_key, 120).trim();
  const vid = Number(body.version_id);
  if (!key || !vid) return fail("rollback_args_required");
  const ver = await one(env,
    "SELECT id, fact_key, value, source, event, valid_from FROM pinned_fact_versions " +
    "WHERE id=? AND fact_key=?", vid, key);
  if (!ver) return fail("version_not_found", 404, { version_id: vid, fact_key: key });
  if (ver.event === "remove" || !String(ver.value || "").trim()) {
    return fail("rollback_empty_value", 400, { hint: "那一版是停用或空值，不能直接回滚" });
  }
  const before = await one(env,
    "SELECT fact_key, value, source, active FROM pinned_facts WHERE fact_key=?", key);
  if (before && String(before.value) === String(ver.value) && before.active) {
    return { ok: true, already: true, fact_key: key, value: ver.value };
  }
  await run(env,
    "INSERT INTO pinned_facts (fact_key, value, source, confirmed_at, active) VALUES (?,?,?,?,1) " +
    "ON CONFLICT(fact_key) DO UPDATE SET value=excluded.value, source=excluded.source, " +
    "confirmed_at=excluded.confirmed_at, active=1",
    key, ver.value, ver.source || "rollback", nowIso());
  await closeFactVersion(env, key);
  await addFactVersion(env, key, ver.value, ver.source || "rollback", "rollback", false);
  await auditPinned(env, "pin_rollback", key, before,
    { fact_key: key, value: ver.value, from_version: vid }, "pinnedRollback");
  return { ok: true, fact_key: key, value: ver.value, from_version: vid, from: ver.valid_from };
}

// ---------------------------------------------------------------- 事实冲突（Phase 3）
// 同义问法（老婆|妻子|配偶）本该指向同一个答案。两个 key 共享任意一个问法词、
// 值却不同 = 自相矛盾。这正是实测抓到「你老婆叫张莉」那类错误的根源。
export async function factConflicts(env) {
  const rows = await all(env,
    "SELECT fact_key, value, source, confirmed_at FROM pinned_facts WHERE active=1");
  const buckets = {};
  for (const r of rows) {
    const parts = String(r.fact_key).split("|").map((x) => x.trim()).filter(Boolean);
    for (const t of parts) (buckets[t] = buckets[t] || []).push(r);
  }
  const out = [];
  const seen = new Set();
  for (const t of Object.keys(buckets)) {
    const group = buckets[t];
    if (group.length < 2) continue;
    const uniq = new Set(group.map((g) => String(g.value).trim()));
    if (uniq.size < 2) continue;
    const sig = group.map((g) => g.fact_key).sort().join("<");
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ token: t, items: group.map((g) => ({
      fact_key: g.fact_key, value: g.value, source: g.source, confirmed_at: g.confirmed_at
    })) });
  }
  return { ok: true, count: out.length, conflicts: out.slice(0, 20) };
}

// 今天页的唯一聚合接口：一次拿齐今日一句、健康、待办、待确认、昨天运动、后台状态。
// 全部只读；健康分析用确定性规则，不在打开页面时调模型。
export async function todaySummary(env, date) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : beijingDate(Date.now());
  let quote = { ok: false }, health = { ok: false }, exercise = { ok: false };
  let reminders = { ok: false, todos: [], total: 0 };
  let cards = { ok: false, cards: [], counts: [] };
  let ideas = { ok: false, ideas: [] };
  let state = null;
  let cron = null;
  const jobs = [
    quoteOfDay(env, d).then((x) => { quote = x; }).catch(() => {}),
    healthTodaySummary(env).then((x) => { health = x; }).catch(() => {}),
    exerciseYesterday(env).then((x) => { exercise = x; }).catch(() => {}),
    todayReminders(env, d).then((x) => { reminders = x; }).catch(() => {}),
    confirmList(env, "pending").then((x) => { cards = x; }).catch(() => {}),
    listRecentIdeas(env, 3).then((x) => { ideas = x; }).catch(() => {}),
    latestObservation(env, d).then((x) => { state = x; }).catch(() => {}),
    one(env, "SELECT scheduled_for, ok, inbox_done, error FROM lifeos_cron_run WHERE cron='*/10 * * * *' ORDER BY scheduled_for DESC LIMIT 1")
      .then((x) => { cron = x || null; }).catch(() => {})
  ];
  await Promise.all(jobs);
  const cardRows = (cards && cards.cards || []).slice(0, 5);
  const pendingCount = (cards && cards.counts || []).filter((x) => x.status === "pending")[0];
  return {
    ok: true,
    date: d,
    quote: (quote && quote.quote) || { text: "少抽一根，也是赢。", source: "自订", tags: "戒烟" },
    health,
    todos: (reminders && reminders.todos) || [],
    todo_total: Number((reminders && reminders.total) || 0),
    cards: cardRows,
    card_total: Number((pendingCount && pendingCount.n) || cardRows.length),
    ideas: (ideas && ideas.ideas) || [],
    state: state || null,
    exercise,
    cron: cron ? {
      at: cron.scheduled_for || null,
      ok: !!cron.ok,
      inbox_done: Number(cron.inbox_done || 0),
      error: cron.error || null
    } : null
  };
}

export async function handleKit(request, env, url) {  const raw = url.pathname.replace(/^\/m/, "");
  const seg = raw.replace(/^\/api\/kit\/?/, "").split("/").filter(Boolean);
  const action = seg.join("/") || "";
  const method = request.method;
  const body = method === "POST" ? await readBody(request) : {};
  const q = (k) => url.searchParams.get(k) || "";

  try {
    if (action === "today" && method === "GET") return ok(await todayLine(env));
    if (action === "today/summary" && method === "GET") return ok(await todaySummary(env, q("date")));
    if (action === "reminders/today" && method === "GET") return ok(await todayReminders(env, q("date")));
    if (action === "reminders/done" && method === "POST") return ok(await completeReminder(env, body.id));
    if (action === "reminders/undo" && method === "POST") return ok(await undoReminder(env, body.id));
    if (action === "reminders/cancel" && method === "POST") return ok(await cancelReminderByTitle(env, body.title || body.text));
    if (action === "reminders/create" && method === "POST") {
      const rem = parseReminder(String(body.text || ""));
      if (!rem.matched) return fail("not_a_reminder", 400);
      if (rem.needsDate || rem.ambiguous || rem.past) return ok({ ok: false, need: "date", ask: rem.ask });
      return ok(await createReminder(env, {
        title: rem.title, dueDate: rem.dueDate, dueTime: rem.dueTime, rawText: body.text
      }));
    }
    if (action === "quotes/today" && method === "GET") return ok(await quoteOfDay(env, q("date")));
    if (action === "quotes/import" && method === "POST") return ok(await importQuotes(env, body.text));
    if (action === "ideas/recent" && method === "GET") return ok(await listRecentIdeas(env, q("limit") || 3));
    if (action === "records/reclassify" && method === "POST") {
      return ok(await reclassifyRecord(env, { inboxId: body.inbox_id, kind: body.record_kind }));
    }
    if (action === "stats" && method === "GET") return ok(await archiveStats(env));
    if (action === "tree" && method === "GET") return ok(await archiveTree(env));
    if (action === "doc" && method === "GET") return ok(await archiveDoc(env, q("id")));
    if (action === "search" && method === "GET") return ok(await archiveSearch(env, q("q"), { includeRaw: q("include_raw") === "1" }));
    if (action === "correct" && method === "POST") return ok(await correctionSave(env, body));
    if (action === "facts" && method === "GET") return ok(await pinnedList(env));
    if (action === "facts" && method === "POST") return ok(await pinnedSet(env, body));
    if (action === "facts/history" && method === "GET") return ok(await pinnedHistory(env, q("key")));
    if (action === "facts/rollback" && method === "POST") return ok(await pinnedRollback(env, body));
    if (action === "facts/conflicts" && method === "GET") return ok(await factConflicts(env));
    if (action === "index/status" && method === "GET") return ok(await kitIndexStatus(env));
    if (action === "index/build" && method === "POST") {
      return ok(await kitIndexBuild(env, Number(body.max_chunks || 400)));
    }
    if (action === "index/purge" && method === "POST") {
      return ok(await kitIndexPurge(env, body));
    }
    if (action === "index/drop" && method === "POST") {
      return ok(await kitIndexDrop(env, String(body.doc_id || "")));
    }
    if (action === "index/probe" && method === "GET") {
      const r = await chunkSearch(env, [q("t") || "文化宫"], 5);
      return ok({ ok: true, expr: r.expr, rows: r.rows.slice(0, 5) });
    }
    if (action === "cards" && method === "GET") return ok(await confirmList(env, q("status")));
    if (action === "cards" && method === "POST") return ok(await confirmDecide(env, body));
    if (action === "cards/seed" && method === "POST") return ok(await confirmSeed(env));
    if (action === "insights" && method === "GET") return ok(await insightList(env, q("kind")));
    if (action === "insights/generate" && method === "POST") return ok(await insightGenerate(env, q("kind") || body.kind));
    if (action === "masks" && method === "GET") return ok({ ok: true, masks: MASKS });
    if (action === "feedback" && method === "POST") return ok(await feedbackSave(env, body));
    if (action === "weekly" && method === "GET") return ok(await weeklyLatest(env));
    if (action === "weekly" && method === "POST") return ok(await weeklyEnsure(env));
    if (action === "tasks/run" && method === "POST") return ok(await runPendingTask(env));
    if (action === "ui-config" && method === "GET") return ok(await uiConfigGet(env));
    if (action === "ui-config" && method === "POST") return ok(await uiConfigSet(env, body));
    if (action === "facts/index" && method === "GET") return ok(await factIndexList(env));
    if (action === "guide" && method === "GET") return ok(await guideGet(env));
    if (action === "ui-config/pending" && method === "POST") return ok(await uiChangeRequest(env, body));
    if (action === "facts/from-record" && method === "POST") return ok(await factFromRecord(env, body));
    if (action === "daily/update" && method === "POST") return ok(await dailyUpdate(env, body));
    if (action === "daily/delete" && method === "POST") return ok(await dailyDelete(env, body));
    if (action === "exercise/today" && method === "GET") return ok(await exerciseToday(env));
    if (action === "exercise/log" && method === "POST") return ok(await exerciseLog(env, body));
    if (action === "facts/seed" && method === "POST") {
      const n = await factSliceSeed(env, Number(body.max || 4));
      return ok({ ok: true, added: n });
    }
    if (action === "upload" && method === "POST") return ok(await uploadIntake(env, body));
    if (action === "tasks" && method === "GET") return ok(await bigTasks(env));
    if (action === "timeline" && method === "GET") return ok(await timelineYears(env));
    if (action === "export" && method === "GET") {
      if (!q("category")) return ok(await exportList(env));
      return await exportZip(env, q("category"));
    }
    return fail("unknown_action", 404, { action });
  } catch (e) {
    return fail("kit_error", 500, { detail: String(e).slice(0, 300) });
  }
}
