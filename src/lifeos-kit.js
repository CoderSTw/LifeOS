// LifeOS 知识层：档案库 / 一页小抄 / 确认卡 / 更正留痕 / 洞察卡 / 上传与大任务
//
// 设计原则（2026-11-04 定稿）：
//   documents 是唯一真相，原文不可被系统改写；以下所有表都是可丢弃重建的派生层。
//   "数据分析"一律用 SQL 与正则算出来，不让便宜小模型做事实提炼
//   （实测小模型提炼是最差办法，且会丢失后续改口）。
//   所有内部接口统一走 /api/kit/* 与 /m/api/kit/*，由 handleKit 分发。

import { deckSearch } from "./deck-search.js";
import { snapshotDocumentVersion, listDocumentVersions } from "./doc-version.js";
// P1-1 新旧链路并行验证：上传大任务同时挂旧 ingest(pending) 与新 doc_ingest(queued)
import { enqueueTask } from "./queue.js";
// 2026-11-27：体检指标结构化事实层 + 自动归类（规则优先，判不出立即调模型，非夜间限定）
import { autoCategory, correctMetric, listMetrics } from "./health-metrics.js";
// 2026-11-29：手机上传统一入口（相机/照片/文件 → OCR/文本 → md → 手动确认细分）
import { createIntake, intakeStatus, intakeConfirm, intakeTypes, intakePreview, intakeReanalyze, intakeDiscard, saveUnifiedNote } from "./mobile-intake.js";
import { analyzeVision, visionModelId, probeOcrEngines, ocrModelId, ocrEngineConfig } from "./vision-intake.js";
import { triageProposals, bucketCounts, pickBatch, BUCKET_CN, BUCKET_ORDER } from "./triage.js";
// X-001（2026-12-05）：个人认知可读档案——小抄写动作成功后同步重建（纯派生视图，0 模型调用）。
import { rebuildCognitionDoc } from "./cognition-doc.js";
import {
  deriveDocumentMeta, prepareMetaForInsert, insertDocumentRow, DOC_CANONICAL_SQL, deriveOccurredAt
} from "./document-meta.js";
import { bjDateTime, utcMs } from "./time.js";
import { beijingDate, healthTodaySummary, healthStatus } from "./health.js";
import { exerciseToday, exerciseLog, exerciseYesterday } from "./exercise.js";
import {
  todayReminders, completeReminder, undoReminder, cancelReminderByTitle,
  createReminder, parseReminder
} from "./reminders.js";
import { quoteOfDay, importQuotes, extractQuotes } from "./quotes.js";
import { syncRecallGaps, RECALL_EASE_ORDER, recallEaseRank } from "./recall-gaps.js";
import { moneyCurve, relationCurve, timelineMonth } from "./timeline-analytics.js";
import { buildRelationCandidates, relationsList, healthLifeCross } from "./cross-link.js";
import { eventPersonHealth, decideEventPerson, rollbackSourceDocLinks, EP_BATCH_ID } from "./event-person.js";
import { listRecentIdeas, latestObservation, reclassifyRecord, commitRecord, undoInboxRecord, recentRecords, extractFactFree, dateFromText, claimDateLabel } from "./records.js";
import { latestSynthesis, buildDailySynthesis } from "./synthesis.js";
import { confirmationsList, confirmationDecide, adoptLowRiskBatch, undoConfirmBatch, confirmationsStats, dismissDropProposals, purgeStructuralJunk, fixEventLabelLeak, eventDupReport, eventMergeDups, recycleJunkCard } from "./confirmations.js";
// P2-B 影子测试端点（shadow/summary 只读汇总；shadow/run 手动一班，日封顶硬拦）
import { runShadowRound, shadowSummary } from "./shadow-diff.js";
// P3 主动访谈端点。依赖方向只有 kit→interview→recall-gaps（recallEaseRank 本体在 recall-gaps，
// 不在 kit——避免成环）。
import { interviewNext, interviewShown, interviewAnswer, interviewDecide, interviewSnooze, interviewStats, refreshInterviewPriority } from "./interview.js";
// P3-B 数据源统一管理 + 日历 ICS 只读导入（零依赖模块，不成环）
import { sourcesOverview, importCalendarIcs, calendarList } from "./data-sources.js";
// P4 决策历史与复盘闭环（decisionPropose 只进访谈队列；AI 无权直接建正式决策）
import { decisionCreate, decisionConfirm, decisionTrack, decisionChanged, decisionUpdate, decisionReview, decisionDueReviews, decisionsList, decisionLessons, decisionPropose, decisionAcceptPropose, decisionPendingProposals, REVIEW_QUESTIONS } from "./decisions.js";
// P5-A 可观测性：每日健康摘要 + 5 条异常阈值（只读聚合现有台账）
import { makeHealth } from "./observability.js";
// P1-9：fact_key 复读别名读侧收敛（「彭婷|彭婷|彭婷」→「彭婷」），不动库存值
import { dedupFactKey } from "./junk-rules.js";
import { computeAge, birthFromText } from "./personal-facts.js";
import { getOrBuild } from "./snapshot.js";
import {
  indexBuildStep, indexStatusCached, indexDropDoc, chunkSearch, purgeChunks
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

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  // 个人数据不做任何缓存：撤销后立刻进今天页还看到旧记录，就是 GET 被浏览器复用了（2026-11-19）。
  "cache-control": "no-store, no-cache, must-revalidate"
};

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
    "SELECT doc_id, path, title, content, sha256, source, created_at, created, recorded_at, logical_key " +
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
  // P0-3（2026-11-24）：编辑日常记录属于正文覆盖写入，改前留旧版完整快照（同 sha 自动跳过）。
  await snapshotDocumentVersion(env,
    { doc_id: d.doc_id, path: d.path, title: d.title, content: String(d.content || ""), sha256: d.sha256 },
    { change_type: "update", change_reason: "编辑日常记录", changed_by: "kit/daily_update", source_ref: d.logical_key || d.doc_id });
  await run(env,
    "UPDATE documents SET title=?, content=?, body_bytes=?, sha256=?, updated=?, updated_at=? " +
    "WHERE doc_id=?",
    text.replace(/\s+/g, " ").slice(0, 28), content, bytes, sha, now, now, docId);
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

// 档案库目录树：只查渲染目录真正需要的列。
// 以前这里还带 files 全量和 await archiveStats(env)（6 个 COUNT + 对 3500 万字正文做 SUM(LENGTH)），
// 而手机端一个字段都不读——点开档案库要等它算完，这就是"卡几秒"的主因。
// stats 有独立的 ?action=stats 接口，需要时单独取；corrected 改用一次 LEFT JOIN，不再逐行子查询。
export async function archiveTree(env) {
  const rows = await all(env,
    "SELECT d.doc_id, d.path, d.title, d.category, LENGTH(d.content) AS chars, " +
    "COALESCE(d.updated_at,d.updated) AS updated, d.occurred_at, d.recorded_at, " +
    "COALESCE(d.canonical,0) AS canonical, d.layer, d.quality_state, " +
    "COALESCE(c.n,0) AS corrected " +
    "FROM documents d " +
    "LEFT JOIN (SELECT doc_id, COUNT(*) AS n FROM doc_corrections GROUP BY doc_id) c " +
    "ON c.doc_id=d.doc_id " +
    "WHERE COALESCE(d.deleted_at,'')=''");
  const files = rows.map((r) => ({
    doc_id: r.doc_id, path: r.path, title: r.title, category: r.category,
    chars: Number(r.chars || 0), updated: r.updated,
    occurred_at: r.occurred_at, recorded_at: r.recorded_at,
    canonical: !!r.canonical, layer: r.layer, quality_state: r.quality_state,
    corrected: Number(r.corrected || 0) > 0
  }));
  return { ok: true, tree: buildTree(files) };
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
  // P0-3：版本账本（轻量列，不含正文），手机端展示「历史版本」用。
  let versionList = [];
  try { versionList = await listDocumentVersions(env, docId); } catch { /* 未迁移时不阻断阅读 */ }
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
    versions: versionList.slice(0, 10).map((v) => ({
      version: v.version, change_type: v.change_type, change_reason: v.change_reason,
      changed_by: v.changed_by, snapshot_at: v.snapshot_at, bytes: v.bytes, sha256: v.sha256
    })),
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
// 标题加权黑名单：这些词在标题里到处都是（「初三至高中毕业经历」「回忆原话记录_大学至2019年前后」），
// 拿到 8000 分标题加权只会把泛词命中的文档顶到最前，把真正的答案压到第 4、5 名。
// 实测 2026-11-17：X08「性方面的经历」被两条"…毕业经历"标题挤掉，F08「哪所大学」被"…大学至2019…"挤掉。
// 名单只针对"整词就是泛词"的情况；「交易数据」「农业银行」这类有信息量的词不受影响。
export const TITLE_BOOST_STOPWORDS = /^(大学|学校|经历|方面|事情|时候|情况|问题|东西|地方|记录|时间|清单|列表|照片|图片|文件|数据|报告|分析|人物|工作|学习|读书|银行|流水|城市|名字|关系|状态|内容|详情|总结|概览)$/;

export function titleBoostTerms(terms) {
  return (terms || []).filter((t) => t && !TITLE_BOOST_STOPWORDS.test(String(t)));
}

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
  // 2026-11-19 实测：这里原来只往 doc_corrections 写一行，正文根本没改——
  // 用户改完再看还是旧内容，检索也还是旧内容。现在真正落盘，再留痕。
  const d = await one(env,
    "SELECT doc_id, path, title, content, body_md, sha256 FROM documents WHERE doc_id=? AND COALESCE(deleted_at,'')=''", docId);
  if (!d) return fail("doc_not_found", 404);
  const content0 = String(d.content || d.body_md || "");
  // P1-B（2026-11-23）：正文入口统一为 content；body_md 只兜底读，不再双写。
  let content = content0, applied = false;
  if (content0.includes(oldText)) { content = content0.replace(oldText, newText); applied = true; }
  if (!applied) return fail("old_text_not_found", 404);
  const title = String(d.title || "").includes(oldText) ? String(d.title).replace(oldText, newText) : String(d.title || "");
  const now = nowIso();
  const bytes = new TextEncoder().encode(content).length;
  const sha = await sha256Text(content);
  // P0-3（2026-11-24）：用户更正属于「修改档案正文」，覆盖前先给旧版留完整快照。
  // 失败降级：快照不阻断更正（更正更重要），返回体带 version_error 供面板提示。
  const ver = await snapshotDocumentVersion(env,
    { doc_id: d.doc_id, path: d.path, title: d.title, content: content0, sha256: d.sha256 },
    { change_type: "correct", change_reason: "更正：" + oldText.slice(0, 60) + " → " + newText.slice(0, 60), changed_by: "kit/correct", source_ref: d.doc_id });
  await run(env,
    "UPDATE documents SET title=?, content=?, body_bytes=?, sha256=?, updated=?, updated_at=? " +
    "WHERE doc_id=?",
    title.slice(0, 60), content, bytes, sha, now, now, docId);
  await run(env,
    "INSERT INTO doc_corrections (doc_id, old_text, new_text, edited_at) VALUES (?,?,?,?)",
    docId, oldText, newText, now);
  return { ok: true, msg: "已更正并留痕，原话仍可查看", version: ver.version || null, version_error: ver.error || null };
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

// —— 每日额度产出 A：小抄候选（pinned_proposal）——
// AI 从档案里抽出、且至少被 2 个来源对照的简短事实先进这里，绝不自动进小抄；
// 只有你在 UI 点「采纳」，才经 pinnedSet 正式写进 pinned_facts（带版本账本与审计）。
function proposalEvidence(raw) {
  try { const j = JSON.parse(String(raw || "[]")); return Array.isArray(j) ? j : []; } catch { return []; }
}

// P1（2026-11-22）：结构性垃圾候选的保守判定——只认"候选值本身就是个人称/性别代词"
// 这种绝不可能是事实的，标 dismissed 留痕。判定宁可漏判不可误伤（与 daily-batch.junkVerdict 同口径，
// 这里内联是因为 lifeos-kit 不能反向 import daily-batch——后者依赖前者，会成环）。
export function isJunkProposalValue(value) {
  const v = String(value == null ? "" : value).trim();
  if (!v || v.length > 8) return false;
  return /^(男|女|我|你|他|她|它|对方|本人|男声|女声|不知道|无|有|是|否|对|嗯|啊|的|了)$/.test(v);
}

export async function proposalsList(env, opts = {}) {
  // P1 分级呈现：一批只推 10 条（原 40 条把确认卡淹没），按 tier 分组——
  //   high = 预检 adopt 高分；mid = 未预检；low = 预检 doubt/低分。
  // P1-4 六类分档（triage，纯规则零模型）：accepted / needs_confirm / duplicate /
  //   insufficient / conflict / ignorable。只加视图，绝不改 status——
  //   确认权只在人（红线第 1 条），任何分档都不自动转正。
  // 分批（Owner 口径）：默认一批 5 条，offset 翻页；批次取 needs_confirm+accepted
  //   两档（值得看的），其余档在计数里报出来，不淹没当前批。
  // 排序：high → mid → low，组内按分数/来源。垃圾候选（"男/女/我/对方"）先批量标
  // dismissed 留痕（不是删除），不再占用他的注意力。
  const batchSize = Math.max(1, Math.min(20, Number(opts.size) || 5));
  const batchOffset = Math.max(0, Number(opts.offset) || 0);
  try {
    const junk = await all(env, "SELECT id, value FROM pinned_proposal WHERE status='pending' LIMIT 2000");
    for (const j of (junk || [])) {
      if (isJunkProposalValue(j.value)) {
        await run(env, "UPDATE pinned_proposal SET status='dismissed', decided_at=? WHERE id=? AND status='pending'", nowIso(), j.id);
      }
    }
  } catch { /* 清理失败不影响主列表读取 */ }

  // P1-4：全量拉取（上限 650 覆盖现有积压），六类分档后按桶取批。
  // SQL 只按预检分数排；重复/冲突等桶间语义在 triageProposals 里判。
  const rowsAll = await all(env,
    "SELECT id, fact_key, value, evidence_json, sources, created_at, audit_json FROM pinned_proposal " +
    "WHERE status='pending' " +
    "ORDER BY COALESCE(CAST(json_extract(audit_json, '$.score') AS INTEGER), -1) DESC, sources DESC, id DESC LIMIT 650");
  const audited = await one(env,
    "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending' AND audit_json IS NOT NULL");
  const total = await one(env, "SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending'");

  // 当前小抄现值（供 duplicate/conflict 桶判定）
  let factsForTriage = [];
  try {
    factsForTriage = await all(env, "SELECT fact_key, value FROM pinned_facts WHERE active=1 LIMIT 2000");
  } catch { /* 表不可用时降级为无对照 */ }

  const mapped = rowsAll.map((p) => {
    let audit = null;
    try {
      const a = JSON.parse(String(p.audit_json || "null"));
      if (a && a.verdict) audit = {
        verdict: String(a.verdict), score: Number(a.score) || 0,
        why: String(a.why || "").slice(0, 40), at: String(a.at || "")
      };
    } catch { /* 脏数据不影响候选本体 */ }
    const score = audit ? audit.score : -1;
    const tier = !audit ? "mid" : (audit.verdict === "adopt" && score >= 60) ? "high" : "low";
    return {
      id: p.id, fact_key: dedupFactKey(p.fact_key), value: p.value, sources: Number(p.sources || 0),
      evidence: proposalEvidence(p.evidence_json),
      audit, tier
    };
  });
  // 六类分档（纯函数，不写库）
  const triagedAll = triageProposals(mapped, factsForTriage);
  const counts = bucketCounts(triagedAll);
  // 审核批：六桶全排（needs_confirm → accepted → conflict → duplicate →
  //   insufficient → ignorable）。全部进批才吃得空积压：duplicate/ignorable 的
  //   出路是勾选后「批量不用」（decide-batch 只改状态可回滚），不能藏起来。
  let batch = [];
  const batchBuckets = BUCKET_ORDER;
  for (const b of batchBuckets) {
    const { items } = pickBatch(triagedAll, b, batchOffset, batchSize);
    batch = batch.concat(items);
    if (batch.length >= batchSize) { batch = batch.slice(0, batchSize); break; }
  }
  // 桶内剩余（本桶还没看过的），给"下一批"进度感知
  const remaining = triagedAll.filter((t) =>
    batchBuckets.includes(t.bucket) && !batch.some((b) => b.id === t.id)).length;

  return {
    ok: true,
    audit_done: Number((audited && audited.n) || 0),
    audit_total: Number((total && total.n) || 0),
    tier_note: "high=预检建议采纳 / mid=待预检 / low=预检存疑；P1-4 六类分档只产生视图，绝不自动转正",
    buckets: counts,
    batch: { offset: batchOffset, size: batchSize, remaining_after: remaining },
    proposals: batch.map((t) => Object.assign(t, { bucket_cn: BUCKET_CN[t.bucket] || t.bucket }))
  };
}

// ---------------------------------------------------------------- P1-4 候选审核（分档器在 triage.js，import 在文件顶部）

export async function proposalDecide(env, body) {
  const id = Number(body.id);
  const action = s(body.action, 20).trim();
  if (!id) return fail("id_required");
  const p = await one(env, "SELECT id, fact_key, value, status FROM pinned_proposal WHERE id=?", id);
  if (!p) return fail("not_found", 404);
  if (action === "accept") {
    if (p.status === "pending") {
      // 复用 pinnedSet：走和手动添加完全一样的入库路径（覆盖检查、版本账本、审计）。
      const r = await pinnedSet(env, { fact_key: p.fact_key, value: p.value, source: "ai_proposal" });
      if (r instanceof Response) return r;         // key_exists 等冲突原样回传
      await run(env, "UPDATE pinned_proposal SET status='accepted', decided_at=? WHERE id=?", nowIso(), id);
    }
    return { ok: true, accepted: true, fact_key: p.fact_key };
  }
  if (action === "reject") {
    await run(env, "UPDATE pinned_proposal SET status='rejected', decided_at=? WHERE id=?", nowIso(), id);
    return { ok: true, rejected: true };
  }
  return fail("bad_action");
}

// P1 批量处置：用户显式勾选一批 id 后一次裁决。保守约束：
//   · 单次上限 20 条，防手滑全选几百条；
//   · 逐条复用 proposalDecide（accept 仍走 pinnedSet 版本账本，事后可用 facts/rollback 撤销）；
//   · action 只接受 reject / dismiss（批量"采纳"风险高，必须逐条点，不提供）；
//   · 只作用于同类同来源由调用方（UI）保证——这里只认 id 列表本身。
export async function proposalsDecideBatch(env, body) {
  const ids = Array.isArray(body.ids) ? body.ids.map(Number).filter((x) => Number.isFinite(x) && x > 0) : [];
  const action = s(body.action, 20).trim();
  if (!ids.length) return fail("ids_required");
  if (action !== "reject" && action !== "dismiss") return fail("bad_action");
  const take = ids.slice(0, 20);
  let done = 0, skipped = 0;
  const now = nowIso();
  for (const id of take) {
    const p = await one(env, "SELECT id, status FROM pinned_proposal WHERE id=?", id);
    if (!p || p.status !== "pending") { skipped++; continue; }
    const target = action === "reject" ? "rejected" : "dismissed";
    await run(env, "UPDATE pinned_proposal SET status=?, decided_at=? WHERE id=? AND status='pending'", target, now, id);
    done++;
  }
  return { ok: true, action, requested: ids.length, done, skipped,
    note: "批量驳回/忽略只改候选状态、可回滚；批量采纳刻意不提供，需逐条确认" };
}

// —— 每日额度产出 B：想问你的事（lifeos_gap：timeline 缺口 + followup 开放回路）——
// 你回答后走统一写入口记一笔（缺口补的是往事，追问补的是当下近况），问题标 answered。
// 出生年：时间线问题必须落在「你本人出生后、且已满 10 岁」的年份里。
export async function personaBirthYear(env) {
  try {
    const row = await one(env,
      "SELECT value FROM pinned_facts WHERE active=1 AND (fact_key LIKE '%出生%' OR fact_key LIKE '%生日%') LIMIT 1");
    const m = String((row && row.value) || "").match(/(19|20)\d{2}/);
    return m ? Number(m[0]) : null;
  } catch {
    return null;
  }
}

function gapYearOk(g, birth, nowY) {
  if (!birth || g.kind !== "timeline") return true;
  const m = String(g.hint || "").match(/(19|20)\d{2}/);
  const y = m ? Number(m[0]) : 0;
  return y >= birth + 10 && y <= nowY - 1;
}

// P2（2026-11-22）：recall 问题按"最容易回答先问"排序。口述补录越具体越容易开口——
// 听歌/学习/旅行这类有明确锚点（一首歌、一次考试、一趟远行）的先问，恋爱/性这类最私密、
// 最难启齿的排最后。真正内容只能本人填，系统只调整提问顺序，绝不代答。
// P3（2026-11-23）：本体在 src/recall-gaps.js（第 21 行已 import），
// 这里 re-export 保持外部旧 import 零改动；interview.js 直接 import recall-gaps，消除 kit↔interview 成环。
export { RECALL_EASE_ORDER, recallEaseRank };

export async function gapsList(env, kind) {
  const k = s(kind, 20).trim();
  const birth = await personaBirthYear(env);
  const nowY = Number(beijingDate(Date.now()).slice(0, 4));
  const rows = k === "timeline" || k === "followup"
    ? await all(env,
      "SELECT id, kind, domain, question, hint, created_at FROM lifeos_gap " +
      "WHERE status='pending' AND kind=? ORDER BY id DESC LIMIT 30", k)
    : await all(env,
      "SELECT id, kind, domain, question, hint, created_at FROM lifeos_gap " +
      "WHERE status='pending' ORDER BY id DESC LIMIT 30");
  const usable = (rows || []).filter((g) => gapYearOk(g, birth, nowY));
  // recall 类按易答度升序；同维度内旧的在前（id 小），其余 kind 保持原顺序
  return { ok: true, gaps: usable.map((g, i) => ({ g, i })).sort((a, b) => {
    const ra = recallEaseRank(a.g), rb = recallEaseRank(b.g);
    if (ra !== rb) return ra - rb;
    return a.i - b.i;
  }).map((x) => x.g) };
}

export async function gapAnswer(env, body) {
  const id = Number(body.id);
  const text = s(body.text, 2000).trim();
  if (!id) return fail("id_required");
  if (!text) return fail("text_required");
  const g = await one(env, "SELECT id, kind, status FROM lifeos_gap WHERE id=?", id);
  if (!g) return fail("not_found", 404);
  const kind = g.kind === "timeline" || g.kind === "recall" ? "past" : "now";
  const commit = await commitRecord(env, { text, kind, date: body.date || undefined, via: "几件事" });
  if (!commit || commit.ok === false)
    return ok({ ok: false, code: (commit && commit.code) || "record_failed", message: (commit && commit.message) || "这条没能记上。" });
  await run(env,
    "UPDATE lifeos_gap SET status='answered', answer_inbox_id=?, answered_at=? WHERE id=? AND status='pending'",
    commit.inbox_id || null, nowIso(), id);
  // 回答后立刻用免费模型把 who/when/what 抽好，卡片上直接显示「11月7日 再没抽烟」。
  // 模型不可用/超时就不管，10 分钟批处理会重试；绝不回落到付费模型。
  let refined = false;
  if (commit.inbox_id) {
    try {
      const card = await one(env,
        "SELECT id, context_text FROM confirm_cards WHERE source_inbox_id=?1 AND kind='record_fact' AND status='pending' LIMIT 1",
        commit.inbox_id);
      if (card) {
        const ex = await extractFactFree(env, { text, recordDate: body.date || undefined });
        if (ex && ex.ok && ex.valid) {
          let cx = {};
          try { cx = JSON.parse(card.context_text || "{}"); } catch {}
          cx.when = ex.when;
          cx.who = ex.who || cx.who || null;
          cx.what = ex.what || cx.what || null;
          cx.extracted = "model";
          await run(env,
            "UPDATE confirm_cards SET ai_claim=?1, context_text=?2 WHERE id=?3 AND status='pending'",
            ex.claim, JSON.stringify(cx), card.id);
          refined = true;
        }
      }
    } catch { /* 免费模型不可用就留给批处理 */ }
  }
  return { ok: true, answered: true, inbox_id: commit.inbox_id || null, kind, refined, message: commit.message || "已记下。" };
}

export async function gapDismiss(env, body) {
  const id = Number(body.id);
  if (!id) return fail("id_required");
  const r = await run(env, "UPDATE lifeos_gap SET status='dismissed', answered_at=? WHERE id=? AND status='pending'", nowIso(), id);
  return { ok: true, dismissed: Number((r && r.meta && r.meta.changes) || 0) > 0 };
}

// —— 事件主干（批次2）：draft → confirmed / rejected ——
// 各源汇入的候选事件默认 draft，只有你在「确认事件」里点确认才升 confirmed。
// 一句话摘要：从 notes 用规则提炼（不用小模型改写，避免失真/改口丢失）。
export function deriveEventSummary(title, notes) {
  let n = String(notes || "").replace(/\s+/g, " ").replace(/\*\*/g, "");
  n = n.replace(/〔[^〕]*〕/g, "");                    // 去掉〔并记…〕括注
  n = n.trim();
  const m = n.match(/^(.{4,46}?)([。；;]|$)/);          // 取到第一个句末标点（保留原文首句，含年份也无妨）
  let s = (m ? m[1] : n).trim();
  if (!s || s.length < 4) s = String(title || "").trim();
  if (s.length > 46) s = s.slice(0, 46) + "…";
  return s;
}
// 证据来源：把 evidence_json 的 ref 串按 ； 切成「来源类型 · 定位」列表。
export function deriveEventSources(evidenceJson) {
  let ref = "";
  try {
    const arr = JSON.parse(String(evidenceJson || "[]"));
    if (Array.isArray(arr)) { const f = arr.find((x) => x && x.ref); ref = f ? String(f.ref) : ""; }
  } catch {}
  if (!ref) return [];
  const out = [];
  String(ref).split(/[；;]/).forEach((seg) => {
    const t = seg.replace(/\*\*/g, "").trim();
    if (!t) return;
    const i = t.indexOf("/");
    if (i > 0 && i <= 12) out.push({ cat: t.slice(0, i).trim(), rest: t.slice(i + 1).trim() });
    else out.push({ cat: "", rest: t });
  });
  return out.slice(0, 6);
}

export async function eventsList(env, status) {
  const st = s(status, 20).trim() || "draft";
  const rows = await all(env,
    "SELECT event_id, title, date, date_precision, date_text_original, category, life_stage, sensitive, source_grade, notes, evidence_json, status " +
    "FROM lifeos_event WHERE status=? AND COALESCE(deleted_at,'')='' " +
    "ORDER BY (date IS NULL), date DESC, event_id DESC LIMIT 40", st);
  return {
    ok: true,
    events: (rows || []).map((e) => Object.assign({}, e, {
      summary: deriveEventSummary(e.title, e.notes),
      sources: deriveEventSources(e.evidence_json)
    }))
  };
}

export async function eventDecide(env, body) {
  const id = s(body.event_id, 60).trim();
  const action = s(body.action, 20).trim();
  if (!id) return fail("event_id_required");
  if (action !== "confirm" && action !== "reject" && action !== "delete") return fail("bad_action");
  const now = nowIso();
  if (action === "confirm") {
    await run(env,
      "UPDATE lifeos_event SET status='confirmed', review_status='confirmed', confirmed_by='mobile_api', confirmed_at=?, reviewed_at=?, updated_at=? WHERE event_id=?",
      now, now, now, id);
    return { ok: true, event_id: id, status: "confirmed" };
  }
  if (action === "delete") {
    await run(env,
      "UPDATE lifeos_event SET status='archived', review_status='archived', reviewed_at=?, updated_at=? WHERE event_id=?",
      now, now, id);
    return { ok: true, event_id: id, status: "archived" };
  }
  await run(env,
    "UPDATE lifeos_event SET status='rejected', review_status='rejected', reviewed_at=?, updated_at=? WHERE event_id=?",
    now, now, id);
  return { ok: true, event_id: id, status: "rejected" };
}

// 运行时拼核心背景，替代写死在源码里的 IMPORTANT_FACTS（会过期）
export async function pinnedPrefix(env) {
  try {
    // 2026-11-27：AI 推断的事实默认生效，但必须和「用户亲手确认的」分开标注——
    // 整表注入时一句话笼统说成"用户确认过"，会让模型把推断当硬事实、跨主体填空。
    const rows = await all(env, "SELECT fact_key, value, source FROM pinned_facts WHERE active=1 ORDER BY confirmed_at");
    if (!rows.length) return "";
    const inferred = (r) => /ai_inferred|ai_proposal/.test(String(r.source || ""));
    const confirmed = rows.filter((r) => !inferred(r));
    const auto = rows.filter(inferred);
    const lines = ["【核心背景】你正在为用户服务。以下是他的一页小抄，问到时优先级最高："];
    if (confirmed.length) {
      lines.push("【他本人确认过的】");
      confirmed.forEach((r) => lines.push("- " + r.fact_key + "：" + r.value));
    }
    if (auto.length) {
      lines.push("【由档案推断的｜他随时会改，别当成他亲口确认】");
      auto.forEach((r) => lines.push("- " + r.fact_key + "：" + r.value));
    }
    lines.push("");
    lines.push("两类都可以直接回答；但【由档案推断的】若与他本人确认的或检索原文冲突，以原文和他确认的为准，并说明这是从档案推断的。");
    return lines.concat([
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
    ]).join("\n");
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

// 年龄必须由「一页小抄里的出生日期 + 今天」算，不能靠检索。
// 实测 2026-11-14：问「我多少岁了」，检索命中 2021 年微信里一句「我今年26岁」，
// 模型照抄成 26；而小抄里的出生日期 1995-08-11 算出来是 31 周岁。
function birthDateFromFact(value) {
  const b = birthFromText(value);
  if (b && b.date) return b.date;
  const m = String(value || "").match(/(19\d{2})[-年.\/](\d{1,2})[-月.\/](\d{1,2})/);
  if (!m) return null;
  return m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0");
}

/** 从一页小抄的出生条目算周岁；没有可解析的出生日期时返回 null。 */
export function ageAnswerFromPinned(rows, todayISO) {
  const list = Array.isArray(rows) ? rows : [];
  const birth = list.find((r) => /出生|生日|生于|生辰/.test(String(r.fact_key || "")));
  if (!birth) return null;
  const date = birthDateFromFact(birth.value);
  if (!date) return null;
  const age = computeAge(date, todayISO);
  if (!age) return null;
  if (age.kind === "range") {
    return { answer: "档案只记了出生年份 " + age.birth_year + "，按今天算在 " + age.min + "–" + age.max + " 岁之间。", birth: date, age };
  }
  return {
    answer: "你今年 " + age.years + " 周岁（出生日期 " + date + "，" +
      (age.hadBirthday ? "今年生日已过" : "今年生日还没到") + "）。",
    birth: date, age
  };
}

// ————————————————————————————— 结构化索引（fact_index）问答
// 2026-11-19 重写这一段。旧实现是 `q.match(/[\u4e00-\u9fa5]{2,4}/g)` 贪心定长切词，
// 它会把关键词整个切碎：「我今天是戒烟第几天」切成「我今天是 / 戒烟第几」，
// 「我想起大二那天特别热」切成「我想起大 / 二那天特 / 别热」——「戒烟」「大二」「竹笛」
// 一个都不剩下，indexOf 永远匹配不上。实测拿他 10 条真实问句跑，命中 0 条。
// 检索主路（index.js）早就为同一个坑补过 2 字片段，这条支路漏了，现在照搬思路补齐。
const FI_STOP_GRAMS = new Set([
  "今天", "昨天", "明天", "什么", "怎么", "多少", "时候", "这个", "那个", "自己",
  "一下", "可以", "有没有", "是不", "不是", "一个", "现在", "以前", "一直"
]);

// 把中文串切成所有 2 字片段（滑窗，不是贪心定长）
export function zhBigrams(text) {
  const out = new Set();
  for (const run of String(text || "").match(/[\u4e00-\u9fa5]{2,}/g) || []) {
    for (let i = 0; i + 2 <= run.length; i++) out.add(run.slice(i, i + 2));
  }
  return out;
}

// 天数／年数类问句：「第几天 / 多少天 / 几天了 / 几年了 / 多久了」
const DURATION_RE = /第几天|多少天|几天了|几天啦|多久了|几年了|几个月|多长时间|从什么时候|从哪天/;

function dayDiff(fromIso, toIso) {
  const a = Date.parse(fromIso + "T00:00:00Z");
  const b = Date.parse(toIso + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

// 锚点 → 中文时长说法。起止日都算进去，所以「第 N 天」＝间隔+1。
export function durationPhrase(anchor, today) {
  const gap = dayDiff(anchor, today);
  if (gap === null || gap < 0) return null;
  const n = gap + 1;
  const months = Math.floor(gap / 30.44);
  const years = Math.floor(gap / 365.25);
  const parts = ["第 " + n + " 天（起算日 " + anchor + "，到今天 " + today + " 满 " + gap + " 天）"];
  if (gap >= 60 && months >= 2) parts.push("约 " + months + " 个月");
  if (years >= 1) parts.push("约 " + years + " 年");
  return parts.join("，");
}

// 纯函数：给一批 fact_index 行和一句问话，返回该直答什么。0 模型、0 写库，可单测。
// 打分用「命中的非常见 2 字片段个数」而不是「最长命中片段」——
// 只按最长会在平局时把「截止到今天还没有喝」当成「戒烟第几天」的答案，
// 那是 0 token 直答，没有下游校验，等于系统自信地答错。
export function answerFromFactIndex(rows, question, today) {
  const q = String(question || "");
  const qg = zhBigrams(q);
  // 「戒烟／戒酒／戒糖」这类问法，原话里通常不出现「戒X」二字——
  // 他写的是「没再抽过烟」「没再喝过酒」。只在戒X这一种问法下放宽到单字，
  // 不做通用单字匹配，否则随便一个"的/了/吗"都能把不相干的条目捞上来。
  const quitChars = new Set((q.match(/戒[\u4e00-\u9fa5]/g) || []).map((x) => x[1]));
  if (!qg.size && !quitChars.size) return null;
  let best = null, bestScore = 0, bestLong = 0;
  for (const r of rows || []) {
    const value = String(r.value || "");
    if (!value) continue;
    let score = 0, longest = 0;
    for (const g of qg) {
      if (FI_STOP_GRAMS.has(g)) continue;
      if (value.indexOf(g) >= 0) { score++; if (g.length > longest) longest = g.length; }
    }
    for (const c of quitChars) if (value.indexOf(c) >= 0) score++;
    // 平局时取更靠后的 id（rows 已按 id DESC，先见的更新）——所以这里用严格大于。
    if (score > bestScore || (score === bestScore && score > 0 && longest > bestLong)) {
      best = r; bestScore = score; bestLong = longest;
    }
  }
  if (!best || bestScore < 1) return null;
  const value = String(best.value || "");
  const spoken = { ok: true, type: "query", sources: [], keywords: [best.subject],
    retrieval: "fact_index", model_used: "none", cached: true, occurred_at: best.occurred_at || null };

  // 「第几天」类问句不能只把原句甩回去——那正是 2026-11-12 答错「戒烟第 3 天」的那一步。
  // 锚点优先用 occurred_at；没有就从他自己的原话里确定性抽日期（dateFromText 已有
  // 「月日晚于今天就算去年」的规则）。抽不到就不硬算，退回原句。
  // 注意：只在这里算，绝不把推出来的年份写回 occurred_at（Owner 红线：年份不可自行推算入档）。
  if (DURATION_RE.test(q)) {
    // 原话里写明的日期优先于 occurred_at：
    // 实测「从 11 月 7 日后就没再喝过酒」这条 occurred_at 是 2026-11-16（他说这话的当天），
    // 拿它当起点会把「第 13 天」答成「第 4 天」——又是一次自信答错。
    const anchor = dateFromText(value, today) ||
      (/^\d{4}-\d{2}-\d{2}$/.test(String(best.occurred_at || "")) ? String(best.occurred_at) : "");
    const phrase = anchor ? durationPhrase(anchor, today) : null;
    if (phrase) {
      return Object.assign(spoken, {
        answer: phrase + "。你的原话：「" + value.slice(0, 200) + "」",
        anchor_date: anchor, retrieval: "fact_index_duration"
      });
    }
  }
  return Object.assign(spoken, { answer: value.slice(0, 300) });
}

export async function tryFactAnswer(env, question) {
  const q = s(question, 300);
  if (!q) return null;
  let rows;
  try { rows = await all(env, "SELECT fact_key, value FROM pinned_facts WHERE active=1"); }
  catch { return null; }
  if (!rows.length) return null;

  // 历史类问法（第一份工作 / 最早 / 以前 / 上一份…）问的是过去，小抄存的是当前状态。
  // 实测 2026-11-20：「我第一份工作是什么」命中「工作|单位|在哪上班|职业」，
  // 直接把「你现在在文化宫工作」当成第一份工作答了——0 token、零校验、自信答错。
  // 这类问题一律交给档案检索/模型，不走小抄。
  // 2026-11-21 接管审计收窄：只保留【明确指向过去】的标志词。原先还拦「什么工作/哪些工作/
  // 做过什么/干过什么」，但「我在文化宫做什么工作」问的是当前状态，小抄里恰恰有正确的
  // 当前条目（工作|单位|在哪上班|职业 → 文化宫），拦掉它等于逼系统去档案里乱翻、反而易答错。
  // 中性的「什么工作」不再单列拦截；真正的历史问句已被「第一份/以前/上一份/最早」覆盖。
  if (/(第一份|第一个|最早|最初|以前|之前|上一份|上份|历任|换过|当年)/.test(q)) return null;

  // 年龄类问题先算，0 token，且优先于任何检索片段。
  // 只认「我今年多大 / 我几岁 / 多少岁 / 我的年龄 / 周岁 / 虚岁」，
  // 不把「房子多大」「我老婆多少岁」这类问题误当成用户自己的年龄。
  const ageQuestion = /(我|俺|咱)(今年|现在|目前|的)?(多少岁|几岁|多大|年龄|周岁|虚岁)/.test(q);
  if (ageQuestion) {
    const hit = ageAnswerFromPinned(rows, beijingDate(Date.now()));
    if (hit) {
      return {
        ok: true, type: "query", answer: hit.answer, sources: [],
        keywords: ["年龄", "出生日期"], retrieval: "pinned_fact_age",
        model_used: "none", cached: true, birth: hit.birth,
        age_years: hit.age && hit.age.years != null ? hit.age.years : null
      };
    }
  }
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
    const fi = await all(env, "SELECT id, subject, value, occurred_at FROM fact_index ORDER BY id DESC LIMIT 200");
    const hit = answerFromFactIndex(fi, q, beijingDate(Date.now()));
    if (hit) return hit;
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

// 旧确认卡「自动补池」已停用（2026-11-14 所有者决定）。
// 原因：这里每天会从回忆录里再抽最多 4 张 fact_slice + date_ambiguity，
// 你手动删掉 8 张旧卡后，下一次点确认又会补回来——删不干净。
// 现在确认池只由「记录·往事/当下」的候选事实（record_fact）与 user_report 主动产生。
// 保留 7 天自动收起，避免僵尸 pending 卡占名额；不再生成任何新卡。
export async function confirmSeed(env) {
  try {
    await run(env,
      "UPDATE confirm_cards SET status='shelved' WHERE status='pending' AND created_at < datetime('now','-7 days')");
  } catch {}
  return { ok: true, added: 0, kinds: [], reason: "auto_seed_disabled" };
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

  // 工作碎片/结构垃圾回收卡：拦下了给一次反悔机会（Owner 2026-11-24 口径）。
  // accept=留着→提案退回 pending；reject=不留→卡关账、提案维持 dismissed。
  if (c.kind === "junk_recycle") {
    return ok(await recycleJunkCard(env, kitBridge(env), id, action === "accept" ? "accept" : "reject"));
  }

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

  // 纠错卡「改答案」：更正里带日期就按那天记一条往事，让后续走候选事实（可再改），
  // 而不是把一句没有日期的更正塞进 fact_index。
  if (c.kind === "user_report" && action === "edit") {
    const val = s(body.edit, 1000).trim();
    if (!val) return fail("edit_required");
    const day = dateFromText(val);
    if (day) {
      const cr = await commitRecord(env, { text: val, kind: "past", date: day, via: "确认更正" });
      if (!cr || cr.ok === false) return ok({ ok: false, code: (cr && cr.code) || "record_failed", message: (cr && cr.message) || "这条没能记上。" });
      await run(env, "UPDATE confirm_cards SET status='accepted', decided_at=?, user_edit=? WHERE id=?", nowIso(), val, id);
      return { ok: true, accepted: true, recorded: true, inbox_id: cr.inbox_id || null,
        message: "已按 " + claimDateLabel(day) + " 记下，放进「确认」等你过目。" };
    }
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
    // 确认过就把这条记录从「等你处理」里销账，别让 inbox 永远停在 awaiting_user。
    if (ctx.inbox_id) {
      try {
        await run(env,
          "UPDATE lifeos_inbox SET status='organized', needs_user_action=0, processed_at=?, user_action=?, user_action_at=? WHERE inbox_id=?",
          nowIso(), action === "edit" ? "corrected" : "confirmed", nowIso(), ctx.inbox_id);
      } catch {}
    }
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
// 洞察只保留两类：每周一条 + 精力/健康一条。其余七类（金钱/八字/关系/重演/词频/口吻/盘问）
// 2026-11-14 所有者决定不再用，生成器与卡片一并删掉，历史 insight_cards 行留着不影响主链路。
export const INSIGHT_KINDS = ["weekly", "health"];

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

// ---------------------------------------------------------------- 本周对照卡
// 2026-11-26 重写（Owner 判旧词频卡"提供不了任何有效信息"）。旧卡的三个病，
// 全部有生产数据实锤，新卡逐条对着防：
//  · 旧卡标题"本周"、实际读全部历史（LIMIT 500 无时间过滤，实测"近 348 条"=全库）
//    → 新卡每个查询都带 7 天窗口，窗口口径写进 evidence；
//  · 旧卡把 AI 的回复也数进"你的高频词"（348 条里 135 条是 assistant）
//    → 新卡只数 role='user'；
//  · 纯计数没有信息量，对比才有 → 三段：身体（本周 vs 上周）、口述账本、拍板欠账。
// 红线：全部 SQL/JS 直算 0 token；上周样本不足就不做比值（实测上周 6 条 vs 本周
// 177 条这种空窗期，比值毫无意义）；变化不过阈值就明说"都在日常波动内"，
// 不硬凑；缺数据的天数如实标注，不假装完整。
const WEEK_SECONDS = 7 * 86400;

function weekWindowSql(col, tzShift) {
  // 返回 [w0 表达式, w1 表达式]：近 7 天 / 前 7 天。tzShift 为 "+8 hours," 或 ""。
  const t = tzShift ? "'" + tzShift + "'," : "";
  const base = "datetime('now'," + t + "'-7 day')";
  const base14 = "datetime('now'," + t + "'-14 day')";
  return [
    "SUM(CASE WHEN " + col + " >= " + base + " THEN 1 ELSE 0 END)",
    "SUM(CASE WHEN " + col + " >= " + base14 + " AND " + col + " < " + base + " THEN 1 ELSE 0 END)"
  ];
}

async function cardWeekly(env) {
  const lines = [];

  // —— 身体：四个指标挑「变化最大且过阈值」的一条报 ——
  // date 是北京时间日历日（健康上报按北京日切），窗口用 +8 hours 对齐；
  // AVG 自动忽略 NULL，所以"几天有数"必须单独数出来，否则缺 2 天的均值会被当成整周。
  const hb = await all(env,
    "SELECT CASE WHEN date >= date('now','+8 hours','-6 day') THEN 0 " +
    "            WHEN date >= date('now','+8 hours','-13 day') THEN 1 END wk, " +
    "SUM(CASE WHEN steps IS NOT NULL THEN 1 ELSE 0 END) steps_d, ROUND(AVG(steps)) steps, " +
    "SUM(CASE WHEN sleep_total_min IS NOT NULL THEN 1 ELSE 0 END) sleep_d, ROUND(AVG(sleep_total_min)) sleep, " +
    "SUM(CASE WHEN resting_hr IS NOT NULL THEN 1 ELSE 0 END) rhr_d, ROUND(AVG(resting_hr)) rhr, " +
    "SUM(CASE WHEN hrv_ms IS NOT NULL THEN 1 ELSE 0 END) hrv_d, ROUND(AVG(hrv_ms)) hrv " +
    "FROM health_daily WHERE date >= date('now','+8 hours','-13 day') GROUP BY wk");
  const b0 = hb.find((r) => r.wk === 0), b1 = hb.find((r) => r.wk === 1);
  // big：够不够"值得报"的门槛；delta：括号里的差值怎么说人话。
  // 排名一律用相对变化 |x-a|/a——这是唯一能跨步数/睡眠/心率/HRV 比较的量；
  // 展示却用各自的自然单位（睡眠说"少 32 分钟"比"-7%"直观），两件事分开。
  const METRICS = [
    { label: "日均步数", d: "steps_d", v: "steps", minDays: 4,
      big: (a, x) => a > 0 && Math.abs(x - a) / a >= 0.2,
      fmt: (x) => Math.round(x).toLocaleString("en-US") + " 步",
      delta: (a, x) => Math.round((x - a) / a * 100) + "%" },
    { label: "平均睡眠", d: "sleep_d", v: "sleep", minDays: 4,
      big: (a, x) => Math.abs(x - a) >= 30,
      fmt: (x) => Math.floor(x / 60) + " 小时 " + (Math.round(x) % 60) + " 分",
      delta: (a, x) => (x > a ? "多 " : "少 ") + Math.abs(Math.round(x - a)) + " 分钟" },
    { label: "静息心率", d: "rhr_d", v: "rhr", minDays: 4,
      big: (a, x) => Math.abs(x - a) >= 3,
      fmt: (x) => Math.round(x) + " bpm",
      delta: (a, x) => (x > a ? "升 " : "降 ") + Math.abs(Math.round(x - a)) + " 点" },
    { label: "HRV", d: "hrv_d", v: "hrv", minDays: 4,
      big: (a, x) => a > 0 && Math.abs(x - a) / a >= 0.1,
      fmt: (x) => Math.round(x) + " ms",
      delta: (a, x) => Math.round((x - a) / a * 100) + "%" },
  ];
  let best = null;
  for (const m of METRICS) {
    if (!b0 || !b1) continue;
    const n0 = Number(b0[m.d] || 0), n1 = Number(b1[m.d] || 0);
    const v0 = b0[m.v], v1 = b1[m.v];
    if (v0 == null || v1 == null) continue;
    if (n0 < m.minDays || n1 < m.minDays) continue;   // 基线不足，不碰比值
    if (!m.big(v1, v0)) continue;                    // 没过阈值，不小题大做
    const score = v1 > 0 ? Math.abs(v0 - v1) / v1 : 0;
    if (!best || score > best.score) {
      best = { score, m, n0, v0, v1,
        text: "身体 · " + m.label + "这周 " + m.fmt(v0) + "，上周 " + m.fmt(v1) +
          "（" + m.delta(v1, v0) + "）。本周 " + n0 + " 天有数。" };
    }
  }
  lines.push(best ? best.text : "身体 · 步数/睡眠/心率/HRV 和上周比都在日常波动内，没什么可报的。");

  // —— 口述账本：本周存了几段，上周几段（user 消息 = 回忆/记一笔的原料）——
  // created_at 存的是 UTC datetime，滚动 7 天窗口直接按 UTC 比较才是精确 7×24h，
  // 不加 +8（加了会把窗口偏 8 小时）。只有 health_daily.date 是北京日历日才需 +8。
  const [cw0, cw1] = weekWindowSql("created_at", "");
  const cb = await one(env,
    "SELECT " + cw0 + " w0, " + cw1 + " w1 FROM chat_logs WHERE role='user'");
  const u0 = Number((cb && cb.w0) || 0), u1 = Number((cb && cb.w1) || 0);
  // 口径诚实：chat_logs 的 user 消息是"你往输入框打了多少条"（记一笔/提问/闲聊都算），
  // 不等于"存进档案多少段"——回忆模式的文字走 memoir/say 直接进 documents，不落这张表。
  // 所以这里只报输入条数，不吹成"存档量"；也不做倍数对比（受"是否刚开始用"影响太大）。
  if (u0 === 0) {
    lines.push("记录 · 这 7 天没往输入框写过东西。打开「回忆」说一段，或随手记一笔都行。");
  } else {
    lines.push("记录 · 这 7 天输入 " + u0 + " 条（记一笔 / 提问都算），上周 " + u1 + " 条。");
  }

  // —— 拍板欠账：确认卡是"AI 出候选、你点头才算数"的账，欠几条必须让你知道 ——
  // decided_at 是 UTC datetime，窗口不加 +8。
  const cc = await one(env,
    "SELECT SUM(status='pending') pend, " +
    "SUM(CASE WHEN decided_at >= datetime('now','-7 day') THEN 1 ELSE 0 END) done7 " +
    "FROM confirm_cards");
  const pend = Number((cc && cc.pend) || 0), done7 = Number((cc && cc.done7) || 0);
  if (pend > 0) lines.push("拍板 · 本周确认了 " + done7 + " 张候选卡，还有 " + pend + " 张等你点头（今天页「确认」区）。");
  else if (done7 > 0) lines.push("拍板 · 本周确认了 " + done7 + " 张候选卡，没有欠账。");

  // —— 词频降级成附注：只数本周、只数你的话；本周不足 10 条就不数 ——
  let topWords = [];
  if (u0 >= 10) {
    const rows = await all(env,
      "SELECT content FROM chat_logs WHERE role='user' AND created_at >= datetime('now','-7 day') LIMIT 500");
    const freq = new Map();
    for (const r of rows) {
      const t = String(r.content || "");
      for (const w of ["累", "烦", "忙", "钱", "想", "没意思", "开心", "焦虑"]) {
        if (t.indexOf(w) >= 0) freq.set(w, (freq.get(w) || 0) + 1);
      }
    }
    topWords = topN(freq, 3).filter(([, n]) => n >= 2);
    if (topWords.length) lines.push("附注 · 这 7 天你的话里：" + topWords.map(([w, n]) => w + " " + n + " 次").join("、") + "。（只数了你的，AI 回声不算）");
  }

  // 结构化数据：前端精美卡片的数据源；旧版前端/旧测试仍读 body 纯文本，两边都活着。
  // 环比方向语义：steps/HRV 降是中性偏负、睡眠少是负、静息心率升是负——
  // 不做健康评判（铁律：不主动健康轰炸），颜色只表达"变化幅度感知"，负向红/正向绿仅用于步数。
  const data = {
    headline: best ? {
      key: best.m.d.replace('_d', ''),
      label: best.m.label,
      now: best.m.fmt(best.v0),
      prev: best.m.fmt(best.v1),
      delta: best.m.delta(best.v1, best.v0),
      // 步数/HRV/睡眠：降=红；静息心率：升=红
      bad: best.m.d === "rhr_d" ? best.v0 > best.v1 : best.v0 < best.v1,
      days: best.n0
    } : null,
    flat: !best,
    record: { now: u0, prev: u1 },
    confirm: { done: done7, pending: pend },
    words: topWords.map(([w, n]) => ({ w, n }))
  };

  return {
    title: "本周对照 · 近 7 天",
    body: lines.join("\n"),
    evidence: "health_daily + chat_logs(role=user) + confirm_cards · 近 7 天窗口",
    data
  };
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

const CARD_BUILDERS = {
  weekly: cardWeekly,
  health: cardHealth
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
        "INSERT INTO insight_cards (kind, title, body, evidence, data_json, created_at) VALUES (?,?,?,?,?,?)",
        k, c.title, c.body, c.evidence || "", c.data ? JSON.stringify(c.data) : null, nowIso());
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
  if (!/建议|怎么办|该不该|帮我分析|怎么看|给我点|复盘|洞察|注意什么/.test(q)) return null;
  // 身体/精力走 health；复盘/建议优先读模型叙事回顾（weekly_recap），
  // 没有叙事卡时退回纯 SQL 的本周对照卡（weekly）。
  let kind = /身体|累|睡|精力|健康|状态|作息/.test(q) ? "health" : "weekly_recap";
  try {
    let c = await one(env,
      "SELECT title, body, evidence FROM insight_cards WHERE kind=? ORDER BY id DESC LIMIT 1", kind);
    if (!c && kind === "weekly_recap") {
      // 退回对照卡也只认新式（旧词频卡已判无效，不能拿来当复盘结论）
      c = await one(env,
        "SELECT title, body, evidence FROM insight_cards WHERE kind='weekly' " +
        "AND evidence LIKE '%近 7 天窗口%' ORDER BY id DESC LIMIT 1");
      if (c) kind = "weekly";
    }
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
  // 时间解析必须走 utcMs：卡片 created_at 有两种格式（lifeos-kit 写 "…-… …:…:…"、
  // daily-batch 写 ISO 带 Z）。以前手工拼 "T"+"Z" 遇到带 Z 的值变成 "…ZZ" →
  // Date.parse=NaN → 7 天保护整个失效，实测生产库每天插一张新卡（2026-11-26 修复）。
  // 降频/保护都只认新式对照卡（evidence 带"近 7 天窗口"）：
  //   · 旧词频卡上点过的「别烦我」不该压制全新的对照卡——那是对旧设计的不满，
  //     不是对新设计。否则升级后 30 天内新卡一张都出不来（实测生产最新 stop 是旧卡）。
  //   · 同理 7 天保护也只认新卡，否则旧卡把新卡顶到自然过期。
  const NEW = "evidence LIKE '%近 7 天窗口%'";
  const stop = await one(env,
    "SELECT created_at FROM insight_cards WHERE feedback='stop' AND " + NEW + " ORDER BY id DESC LIMIT 1");
  const stopT = stop && utcMs(stop.created_at);
  if (stopT != null && Date.now() - stopT < 30 * 86400000) return { ok: true, skipped: "user_stopped" };
  const last = await one(env,
    "SELECT created_at FROM insight_cards WHERE kind='weekly' AND " + NEW + " ORDER BY id DESC LIMIT 1");
  const lastT = last && utcMs(last.created_at);
  if (lastT != null && Date.now() - lastT < 7 * 86400000) return { ok: true, skipped: "within_week" };
  return await insightGenerate(env, "weekly");
}

export async function weeklyLatest(env) {
  const c = await one(env,
    "SELECT id, title, body, evidence, feedback, data_json, created_at FROM insight_cards " +
    "WHERE kind='weekly' AND evidence LIKE '%近 7 天窗口%' ORDER BY id DESC LIMIT 1");
  // 只认新式对照卡：升级前那种旧词频卡就算没过期也一律不再弹（Owner 判定无效）。
  // 新卡要等 cron 里 weeklyEnsure 生成——最迟 10 分钟，弹出来的第一张就是新卡。
  if (c && c.data_json) {
    try { c.data = JSON.parse(c.data_json); } catch { c.data = null; }
  }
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
  // 2026-11-27：默认自动归类。规则命中零成本；判不出立即调模型（白天也用额度，非 drain），
  // 不阻塞主流程——模型失败由 autoCategory 自己回落 uncategorized。显式传入的合法分类仍尊重。
  const supplied = s(body.category, 60).trim();
  let category = supplied && supplied !== "uncategorized" && supplied !== "auto" ? supplied : "";
  let categorySource = supplied ? "caller" : "";
  if (!category) {
    const ac = await autoCategory(env, path, content);
    category = ac.category;
    categorySource = ac.source;
  }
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
  // 事发时间 / 写下时间分开存。缺省时写下时间=现在；事发时间从原文明示日期兜底解析（不推算）。
  const occurred = deriveOccurredAt(s(body.occurred_at, 40), s(body.time_range, 80), content);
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
      body_bytes: bytes, sha256,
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
  let queueTaskId = null;
  if (big) {
    const r = await run(env,
      "INSERT INTO system_tasks (type, level, title, description, status, payload) " +
      "VALUES ('ingest','yellow',?,?,'pending',?)",
      "处理新档案：" + title,
      "上传后由后台领取：切片 / 转写 / 抽时间 / 归目录。原文已入库，可直接在档案库翻看。",
      JSON.stringify({ doc_id: docId, path, category, bytes }));
    taskId = r && r.meta && r.meta.last_row_id ? r.meta.last_row_id : null;
    // P1-1 并行验证（2026-11-24）：同一份活儿再挂一条 Queue 任务（doc_ingest，
    // status='queued'）。旧链路 cron 领 pending、消费者领 queued，互不抢活；
    // 两边 result 都是规则整理结果，可直接对比一致性，验证通过后再切换。
    // 失败绝不影响上传主流程——enqueueTask 内部全部有兜底（无绑定退回/日封顶拒入）。
    try {
      const q = await enqueueTask(env, {
        task_type: "doc_ingest", level: "yellow", priority: 3,
        title: "[队列] 处理新档案：" + title,
        description: "P1-1 新旧并行验证：与旧 ingest 任务同参对照。",
        payload: { doc_id: docId, path, category, bytes }
      });
      if (q && q.ok) queueTaskId = q.task_id;
    } catch { /* 队列不可用不影响上传 */ }
  }

  // 体检报告：上传即挂指标抽取（不是夜间限定）。Queue 秒级消费，handler 内立即调模型抽指标。
  // 只认「体检」分类或文件名带体检报告——Owner 自己转 md 且文件名带字样，规则必命中。
  let metricTaskId = null;
  if (/体检/.test(category) || /体检报告|体检/.test(path)) {
    try {
      const mt = await enqueueTask(env, {
        task_type: "metric_extract", level: "green", priority: 2,
        title: "抽取体检指标：" + title,
        description: "上传即处理：模型抽指标 → 归一 → 写 health_metrics，代码算数值。",
        payload: { doc_id: docId, path, category, title }
      });
      if (mt && mt.ok) metricTaskId = mt.task_id;
    } catch { /* 不影响上传 */ }
  }

  return { ok: true, doc_id: docId, bytes, occurred_at: occurred, recorded_at: recorded,
    task_id: taskId, queue_task_id: queueTaskId, metric_task_id: metricTaskId, big_task: !!big,
    category, category_source: categorySource,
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

// ---------------------------------------------------------------- 口述回忆录原版（2026-11-22，2026-11-25 分册版）
// Owner 定的产品口径：手机端「回忆模式」里输入的每段经历**逐字**追加进云端原版档案
// （lifeos 口述回忆录.md），这份文件是一切衍生物（时间线、画像、事件候选）的源头。
// 红线与全库一致：
//   · 原文不可被系统/AI 改写——只做追加，绝不做润色、归纳、重排；AI 抽取走既有
//     digest/咀嚼链路产出 pending 候选，由他确认才生效；
//   · canonical=1 + quality_state=verified：他自己口述的一手叙事，天然有检索资格，
//     并让夜间摘要池（排除账单/微信/system_status/manual）自动把它消化衍生；
//   · 并发保护用 CAS：读旧内容 → UPDATE ... WHERE content=旧值；失败就重读重试。
// 2026-11-25 分册：单册写满自动开下一册（第一册沿用老路径，兼容存量数据）。
//   · 段号改为显式计数（header 里的「累计段数」），不再靠正则数正文——
//     用户正文里写「[口述·…·第N段]」这类字样也不会让段号错乱；
//   · 每册 logical_key 带册号，避免建新册时把旧册 canonical 归档掉；
//   · 读取按册返回，查看界面分册切换，不再有 60 万字符静默截断。
const MEMOIR_BASE_PATH = "本地库/回忆录/lifeos 口述回忆录.md";   // 第 1 册（沿用旧路径，兼容存量）
const MEMOIR_ORAL_LOGICAL = "memoir|oral|original";
const MEMOIR_VOL_CAP = 500 * 1024;   // 单册正文上限（字符）：远低于读取/显示的 60 万，留足余量
const MEMOIR_SEG_MAX = 8000;         // 单段字数上限

function memoirPath(vol) {
  return vol <= 1 ? MEMOIR_BASE_PATH : "本地库/回忆录/lifeos 口述回忆录-" + vol + ".md";
}
function memoirLogical(vol) {
  return vol <= 1 ? MEMOIR_ORAL_LOGICAL : MEMOIR_ORAL_LOGICAL + "|v" + vol;
}
function memoirTitle(vol) {
  return vol <= 1 ? "lifeos 口述回忆录.md" : "lifeos 口述回忆录(" + vol + ").md";
}
// 段号/字数显式计数写进 header 的固定行，重建时整体刷新。
// 只从我们自己生成的这两行解析，不扫描正文——正文里出现相似字样也不会污染计数。
const MEMOIR_META_SEGS = /累计段数：(\d+)/;
const MEMOIR_META_CHARS = /正文字数：(\d+)/;
function memoirHeader(vol, segs, chars) {
  return "# lifeos 口述回忆录（原版） · 第 " + vol + " 册\n\n" +
    "> 本文件由 LifeOS「回忆模式」逐字累积：你输入的每段经历原样保存在这里，永不改写。\n" +
    "> 时间线、画像、事件等一切衍生内容都从这份原版消化而来（AI 只出候选，你确认才生效）。\n" +
    "> 第 " + vol + " 册 · 累计段数：" + segs + " · 正文字数：" + chars + "。\n\n---\n\n";
}
function readMemoirMeta(content) {
  const c = String(content || "");
  const sm = c.match(MEMOIR_META_SEGS), cm = c.match(MEMOIR_META_CHARS);
  return { segs: sm ? Number(sm[1]) : null, chars: cm ? Number(cm[1]) : null };
}
const MEMOIR_SPLIT = "\n\n---\n\n";
function memoirBody(content) {
  const c = String(content || "");
  const i = c.indexOf(MEMOIR_SPLIT);
  return i < 0 ? c : c.slice(i + MEMOIR_SPLIT.length);
}
// 段间分隔也计入字数（口径与旧版一致，回执不会因分册突然变小）。
function memoirBodyChars(content) {
  return memoirBody(content).trim().length;
}
// 正文里的段标头只用于展示着色；段号来源已改为 header 显式计数。
// 保留此函数供既有工具/测试核对展示段数，但不再作为写入时的计数依据。
function parseMemoirSegments(content) {
  const body = memoirBody(content);
  const out = [];
  const re = /\[口述·(\d{4}-\d{2}-\d{2} \d{2}:\d{2})·第(\d+)段\]\n([\s\S]*?)(?=\n\n\[口述·|$)/g;
  let m;
  while ((m = re.exec(body)) !== null) out.push({ at: m[1], n: Number(m[2]), text: m[3].trim() });
  return out;
}
async function loadVolume(env, vol) {
  return one(env, "SELECT doc_id, content, updated_at FROM documents WHERE path=?1 AND COALESCE(deleted_at,'')=''", memoirPath(vol));
}
// 探测已存在的最大册号（用于读取册列表；从 1 往上找，遇空洞跳过最多 3 层）。
async function listVolumes(env) {
  const out = [];
  for (let v = 1; v <= 200; v++) {
    const row = await loadVolume(env, v);
    if (row && row.content) {
      const meta = readMemoirMeta(row.content);
      out.push({ vol: v, doc_id: row.doc_id, content: row.content, updated_at: row.updated_at,
        // 段号只能来自 header（正文里的伪标头不可信），缺失则退回正则数一遍
        segs: meta.segs == null ? parseMemoirSegments(row.content).length : meta.segs,
        // 字数一律按正文实际长度算：header 里的数字只是展示，
        // 一旦因并发/手工编辑过期，用它会误判"还没满"而写爆单册
        chars: memoirBodyChars(row.content) });
    } else if (!out.length) {
      // 一册都没有：不用再往上找，省掉 200 次空查
      break;
    } else if (v > 3) {
      // 已有册，连续 3 册都没有就认为到头（册号连续分配，不该有永久空洞）
      const last = await loadVolume(env, v + 1);
      const last2 = await loadVolume(env, v + 2);
      if (!last && !last2) break;
    }
  }
  return out;
}
// 当前应写入的册：优先最后一册，若满则新建下一册。
// total 是所有册加起来的正文字数——回执里的「累计」必须是全局的，
// 否则换到第 2 册时数字会从 50 万突然掉回几十，看着像数据丢了。
async function targetVolume(env) {
  const vols = await listVolumes(env);
  const total = vols.reduce((a, v) => a + v.chars, 0);
  if (!vols.length) return { vol: 1, row: null, segs: 0, chars: 0, total: 0, nextVol: false };
  const last = vols[vols.length - 1];
  if (last.chars + 1 < MEMOIR_VOL_CAP) return { vol: last.vol, row: last, segs: last.segs, chars: last.chars, total, nextVol: false };
  return { vol: last.vol + 1, row: null, segs: last.segs, chars: 0, total, nextVol: true };
}
function appendToVolume(content, at, segN, text) {
  return memoirBody(content).replace(/\s+$/, "") +
    "\n\n[口述·" + at + "·第" + segN + "段]\n" + text + "\n";
}

// POST memoir/say {text} —— 追加一段口述，返回回执（第 N 段、共 X 字）。
export async function memoirSay(env, body) {
  const text = String(body.text || "").replace(/\r\n/g, "\n").trim();
  if (!text) return fail("empty_text", 400);
  if (text.length > MEMOIR_SEG_MAX) return fail("segment_too_long", 400, { max: MEMOIR_SEG_MAX });
  const at = bjDateTime(nowIso());
  const target = await targetVolume(env);
  const segN = target.segs + 1;
  const nextChars = (target.nextVol ? 0 : target.chars) + text.length;   // 本册字数（写进 header）
  const totalChars = target.total + text.length;                          // 全局累计（回执用）

  // 新建册（第一册或写满后的下一册）
  if (!target.row) {
    const docId = "doc_" + crypto.randomUUID();
    const created = nowIso();
    const content = memoirHeader(target.vol, segN, nextChars) +
      "[口述·" + at + "·第" + segN + "段]\n" + text + "\n";
    const bytes = new TextEncoder().encode(content).length;
    const sha256 = await sha256Text(content);
    const meta = {
      logical_key: memoirLogical(target.vol), layer: "curated", authority: "L1",
      canonical: 1, quality_state: "verified",
      batch_id: "oral_memoir_20261122", source_model: "oral_input",
      supersedes_doc_id: null, meta_note: "口述回忆录原版第" + target.vol + "册：逐字累积，系统只追加不改写"
    };
    await insertDocumentRow(env, {
      doc_id: docId, path: memoirPath(target.vol), title: memoirTitle(target.vol),
      category: "回忆录", source: "oral_memoir",
      time_range: at.slice(0, 10), content,
      body_bytes: bytes, sha256,
      created, updated: created, created_at: created, updated_at: created,
      occurred_at: null, recorded_at: created
    }, meta);
    return { ok: true, seg_n: segN, chars: text.length, total_chars: totalChars, vol_chars: nextChars,
      volume: target.vol, created: true, doc_id: docId };
  }

  // 追加到现有册：CAS 写回，失败重读重建重试。
  const path = memoirPath(target.vol);
  let oldFull = String(target.row.content || "");
  // 单段字数已达上限：明确报错，不再静默截断（前端会提示改用「导出+新建」而非重试）
  if (oldFull.length + text.length > MEMOIR_VOL_CAP + 64 * 1024) {
    return fail("memoir_full", 413, { limit: MEMOIR_VOL_CAP, volume: target.vol });
  }
  const newBody = appendToVolume(oldFull, at, segN, text);
  let next = memoirHeader(target.vol, segN, nextChars) + newBody;
  let saved = false, lastErr = "", finalN = segN, finalChars = nextChars;
  for (let tries = 0; tries < 3 && !saved; tries++) {
    const now2 = nowIso();
    const bytes = new TextEncoder().encode(next).length;
    const sha256 = await sha256Text(next);
    try {
      const r = await env.DB.prepare(
        "UPDATE documents SET content=?1, sha256=?2, body_bytes=?3, updated=?4, updated_at=?5 " +
        "WHERE path=?6 AND content=?7"
      ).bind(next, sha256, bytes, now2, now2, path, oldFull).run();
      saved = Number((r && r.meta && r.meta.changes) || 0) === 1;
      if (!saved) lastErr = "cas_miss";
    } catch (e) { lastErr = String(e).slice(0, 120); }
    if (saved) break;
    const fresh = await loadVolume(env, target.vol);
    if (!fresh || !fresh.content) return fail("memoir_row_lost", 500);
    oldFull = String(fresh.content);
    const fm = readMemoirMeta(oldFull);
    finalN = (fm.segs == null ? parseMemoirSegments(oldFull).length : fm.segs) + 1;
    const fc = memoirBodyChars(oldFull);
    finalChars = fc + text.length;
    next = memoirHeader(target.vol, finalN, finalChars) +
      appendToVolume(oldFull, bjDateTime(nowIso()), finalN, text);
  }
  if (!saved) return fail("cas_conflict", 409, { note: "并发写入未落，请重试", detail: lastErr });
  return { ok: true, seg_n: finalN, chars: text.length, total_chars: totalChars, vol_chars: finalChars,
    volume: target.vol, created: false, doc_id: target.row.doc_id };
}

// GET memoir/original?vol=N —— 册列表 + 指定册正文（默认最后一册）。
// 返回 volumes 供界面分册切换；content 只给当前册，杜绝 60 万字符静默截断。
export async function memoirOriginal(env, query) {
  const vols = await listVolumes(env);
  if (!vols.length) return { ok: true, exists: false, content: "", segs: 0, chars: 0, volumes: [], volume: 1 };
  let want = query && query.vol ? Number(query.vol) : vols[vols.length - 1].vol;
  if (!vols.some(v => v.vol === want)) want = vols[vols.length - 1].vol;
  const cur = vols.find(v => v.vol === want);
  return {
    ok: true, exists: true, doc_id: cur.doc_id,
    content: String(cur.content || "").slice(0, 700000),
    segs: cur.segs, chars: cur.chars, updated_at: cur.updated_at,
    volume: cur.vol,
    volumes: vols.map(v => ({ vol: v.vol, segs: v.segs, chars: v.chars }))
  };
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

// 成品分类 = 档案库「我的记录」这一组：口述正文、分析报告、画像、时间线、便签。
// 原料（微信/OCR/账单…）是喂分析用的燃料，体积占大头，不进导出（Owner 2026-11-27 定）。
const PRODUCT_CATEGORIES = [
  "回忆录原件", "回忆录", "画像", "时间线", "锤子便签", "便签", "口述",
  "手机上传:今日饮食", "手机上传:随手记", "手机上传:体检报告", "手机上传:网页剪藏", "手机上传:其他",
  "随手记"
];
const PRODUCT_PLACEHOLDERS = PRODUCT_CATEGORIES.map(() => "?").join(",");
// 单类导出上限：防极端分类（如微信历史大表）把 Workers 内存撑爆；成品总量远低于此。
const EXPORT_ROW_CAP = 2000;

export async function exportList(env) {
  // 只 COUNT 不读 content：SUM(LENGTH(content)) 会把全库正文字节都读一遍，白烧 D1 额度。
  const rows = await all(env,
    "SELECT category, COUNT(*) AS n FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND category IN (" + PRODUCT_PLACEHOLDERS + ") " +
    "GROUP BY category ORDER BY n DESC",
    ...PRODUCT_CATEGORIES);
  return { ok: true, categories: rows.map((r) => ({
    category: r.category, docs: Number(r.n),
    url: "/api/kit/export?category=" + encodeURIComponent(r.category)
  })) };
}

export async function exportZip(env, category) {
  const allProducts = category === "product";
  const rows = await all(env,
    "SELECT path, content, body_md FROM documents WHERE COALESCE(deleted_at,'')='' " +
    (allProducts ? "AND category IN (" + PRODUCT_PLACEHOLDERS + ") " :
      (category ? "AND category=? " : "")) + "ORDER BY path LIMIT " + EXPORT_ROW_CAP,
    ...(allProducts ? PRODUCT_CATEGORIES : (category ? [category] : [])));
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
      "content-disposition": 'attachment; filename="lifeos-' + (allProducts ? "product" : encodeURIComponent(category || "all")) + '.zip"',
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

// P5 只读聚合缓存：今天页四问 / 健康摘要每次要跑 ~10 个 D1 查询。
// 2026-11-05 曾因 D1 读额度打满全站 503——这类纯展示聚合加 3 分钟 KV 缓存，
// 把"每次刷新都全表 COUNT"压成"每 3 分钟一次"。读写失败一律回退直查，绝不因缓存挂页面。
async function cachedRead(env, key, ttlSec, producer) {
  try {
    if (env.KV) {
      const hit = await env.KV.get(key, "json");
      if (hit && hit.v != null) return hit.v;
    }
  } catch { /* 缓存读失败：当未命中 */ }
  const val = await producer();
  try { if (env.KV && val && val.ok) await env.KV.put(key, JSON.stringify({ v: val }), { expirationTtl: ttlSec }); } catch {}
  return val;
}

// P5-B 首页四问（五阶段方案）：打开这页只需要答案——
//   ① 我最近怎么样 ② LifeOS 了解到什么 ③ 有什么要我确认补充 ④ 有什么值得关注
// 每问一句人话 + 跳转锚点（anchor 对应今天页已有 section id / 抽屉页）。
// 全部只读、不调模型：数字来自现有台账聚合，失败项按"未知"降级不挂整块。
//
// U-049（2026-12-02）：从四句砍到两句。Owner 的判断是「四句话这名字不好听，第②句
// 『人物 5 · 事件 8 · 事实 12』对我没用」。砍掉的两句：
//   ① 我最近怎么样 —— 一眼卡里的天气行 + 健康卡的「今天记了」已经覆盖，重复；
//   ② 它了解到什么 —— 纯工程指标，用户读不出意义。
// 保留的两句是真正需要他动手/留意的：要我确认什么、值得关注。
// 函数名和 home/four 路由保持不变（前端、测试、module-map 都按这个路径调用），只是返回两条。
// 2026-12-03 U-064：首页四问每次打开要跑 6 个 COUNT + 决策复盘 + 访谈题 + 系统健康，
// 十几条查询里还有几张全表 COUNT。改成 10 分钟快照，其余时间读 1 行。
// 确认/改判/记一笔这些写操作会标脏，所以「刚确认完」不会看到旧数字。
const HOME_FOUR_TTL_S = 600;

export async function homeFour(env) {
  const d = beijingDate(Date.now());
  if (!env || !env.DB) return { ok: false, day: d, items: [] };
  // key 不带日期：body 里已有 day，TTL 只有 10 分钟，跨天最多旧 10 分钟，不值得多一个键。
  return getOrBuild(env, "home_four", HOME_FOUR_TTL_S, () => homeFourUncached(env, d));
}

async function homeFourUncached(env, d) {
  let cardsN = null, propN = null, gapN = null, dueN = 0, question = null, digestLine = "", sys = null, decPropN = 0;
  await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM confirm_cards WHERE status='pending' AND kind IN ('record_fact','user_report')").first().then((x) => { cardsN = Number(x && x.n); }).catch(() => {}),
    env.DB.prepare("SELECT COUNT(*) AS n FROM pinned_proposal WHERE status='pending'").first().then((x) => { propN = Number(x && x.n); }).catch(() => {}),
    env.DB.prepare("SELECT COUNT(*) AS n FROM lifeos_gap WHERE status='pending'").first().then((x) => { gapN = Number(x && x.n); }).catch(() => {}),
    decisionDueReviews(env, {}).then((x) => { dueN = ((x && x.due) || []).length; }).catch(() => {}),
    interviewNext(env, {}).then((x) => { question = (x && x.question) || null; }).catch(() => {}),
    decisionPendingProposals(env).then((x) => { decPropN = ((x && x.proposals) || []).length; }).catch(() => {}),
    env.DB.prepare("SELECT title FROM insight_cards ORDER BY created_at DESC LIMIT 1").first()
      .then((x) => { digestLine = String((x && x.title) || "").slice(0, 40); }).catch(() => {}),
    makeHealth(env).healthSummary().then((x) => { sys = x; }).catch(() => {})
  ]);
  const todo = (Number.isFinite(cardsN) ? cardsN : 0) + (Number.isFinite(propN) ? propN : 0);
  const out = [];
  // ③ 有什么要我确认补充——积压数 + 若访谈有题就点名。
  // Owner 2026-11-24「忘了怎么办」：决策提议不受访谈日锁影响，单独计入并有
  // 常显落点（tdecSec 提议区）——即使今天那道访谈题是别的，提议也提醒得到。
  // 锚点：有决策提议→tdecSec（常显）；有访谈题→tintSec；否则→tcardSec。
  out.push({
    q: "要我确认什么",
    a: (decPropN > 0 ? "有 " + decPropN + " 条决策提议等你拍板" : question
      ? "有 " + todo + " 条等确认；另外想问你：" + String(question.question || "").slice(0, 42)
      : (todo + (Number.isFinite(gapN) ? gapN : 0)) > 0
        ? todo + " 条待确认" + (Number.isFinite(gapN) && gapN ? "，另有 " + gapN + " 个想问你的" : "")
        : "暂时没有等你拍板的事"),
    anchor: decPropN > 0 ? "tdecSec" : (question ? "tintSec" : "tcardSec")
  });
  // ④ 有什么值得关注——复盘到期 > 系统异常 > 最新一条简报
  // U-048：兜底那句来自 insight_cards（简报），锚点却一直指向综合块；简报拆成独立卡后改为指向 tdigestSec。
  {
    let line = "没有特别的事";
    if (dueN > 0) line = dueN + " 个决策到复盘时间了";
    else if (sys && Array.isArray(sys.alerts) && sys.alerts.some((a) => a.level === "warn")) {
      const w = sys.alerts.find((a) => a.level === "warn");
      line = "系统提醒：" + String(w.message).slice(0, 42);
    } else if (digestLine) line = "最新简报：" + digestLine;
    out.push({ q: "值得关注", a: line, anchor: dueN > 0 ? "tdecSec" : (digestLine ? "tdigestSec" : "tsysSec") });
  }
  return { ok: true, day: d, items: out };
}

// 今天页的唯一聚合接口：一次拿齐今日一句、健康、待办、待确认、昨天运动、后台状态。
// 全部只读；健康分析用确定性规则，不在打开页面时调模型。
// 2026-12-03 U-064：今天页这块一次要跑十几个查询（健康/待办/记录/确认/引用…），
// 以前每次打开都重算。健康数据一天只变一次、待办几分钟才动一次，5 分钟快照足够。
// 这也是首页合并成单请求的前提——不加快照，合并后单请求的子请求数会顶到上限。
const TODAY_SUMMARY_TTL_S = 300;

export async function todaySummary(env, date) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) ? String(date) : beijingDate(Date.now());
  if (!env || !env.DB) return { ok: false, day: d };
  return getOrBuild(env, "today_summary:" + d, TODAY_SUMMARY_TTL_S, () => todaySummaryUncached(env, d));
}

async function todaySummaryUncached(env, d) {
  let quote = { ok: false }, health = { ok: false }, exercise = { ok: false };
  let reminders = { ok: false, todos: [], total: 0 };
  let cards = { ok: false, rows: [] };
  let ideas = { ok: false, ideas: [] };
  let state = null;
  let cron = null;
  let healthSync = null;
  const jobs = [
    quoteOfDay(env, d).then((x) => { quote = x; }).catch(() => {}),
    healthTodaySummary(env).then((x) => { health = x; }).catch(() => {}),
    healthStatus(env).then((x) => { healthSync = x; }).catch(() => {}),
    exerciseYesterday(env).then((x) => { exercise = x; }).catch(() => {}),
    todayReminders(env, d).then((x) => { reminders = x; }).catch(() => {}),
    // 确认只留两类新卡：候选事实 record_fact + 用户纠错 user_report。
    // 旧 fact_slice/date_ambiguity/random_audit/ui_change 不再进今天页。
    env.DB.prepare(
      "SELECT id, kind, original_text, ai_claim, context_text, doc_id, doc_path, created_at " +
      "FROM confirm_cards WHERE status='pending' AND kind IN ('record_fact','user_report') " +
      "ORDER BY created_at DESC LIMIT 30").all().then((r) => { cards = { ok: true, rows: (r && r.results) || [] }; }).catch(() => {}),
    listRecentIdeas(env, 3).then((x) => { ideas = x; }).catch(() => {}),
    latestObservation(env, d).then((x) => { state = x; }).catch(() => {}),
    one(env, "SELECT scheduled_for, ok, inbox_done, error FROM lifeos_cron_run WHERE cron='*/10 * * * *' ORDER BY scheduled_for DESC LIMIT 1")
      .then((x) => { cron = x || null; }).catch(() => {})
  ];
  await Promise.all(jobs);
  const cardRows = (cards && cards.rows || []).slice(0, 5);
  const cardTotal = (cards && cards.rows || []).length;
  return {
    ok: true,
    date: d,
    quote: (quote && quote.quote) || { text: "少抽一根，也是赢。", source: "自订", tags: "戒烟" },
    health,
    health_sync: healthSync,
    todos: (reminders && reminders.todos) || [],
    todo_total: Number((reminders && reminders.total) || 0),
    cards: cardRows,
    card_total: cardTotal,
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

// P1-5 确认中心桥接：confirmations.js 不反向 import 本模块（会成环），
// 处置/读写函数从这里按引用注入。新增处置动作只改这一处。
// P2-2：导出给 index.js 的 memory-intake 路由用（同一桥接、同一落地路径）。
export function kitBridge(e) {
  return { all, one, run, isJunkProposalValue, proposalDecide, eventDecide, confirmDecide, pinnedSet };
}

export async function handleKit(request, env, url) {  const raw = url.pathname.replace(/^\/m/, "");
  const seg = raw.replace(/^\/api\/kit\/?/, "").split("/").filter(Boolean);
  const action = seg.join("/") || "";
  const method = request.method;
  const body = method === "POST" ? await readBody(request) : {};
  const q = (k) => url.searchParams.get(k) || "";

  try {
    if (action === "today" && method === "GET") return ok(await todayLine(env));
    // 这里原来还套了一层 KV cachedRead(180s)，而 homeFour 内部已有 D1 快照。
    // 两层缓存的后果：写入时 markDirty 只清掉 D1 那层，KV 还会继续吐 3 分钟旧数据；
    // 而且 KV 免费档一天只有 1000 次写。快照层已经够用，去掉这层。
    if (action === "home/four" && method === "GET") return ok(await homeFour(env));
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
    if (action === "quotes/import" && method === "POST") return ok(await importQuotes(env, body.text, { quotes: body.quotes, source: body.source }));
    // 2026-12-01 Owner：摘抄必须先过 AI 的眼睛——一大段里哪些是值得留的句子，模型判断，
    // 用户勾选后走 quotes/import 的 quotes 数组入库。AI 不可用时服务端自动退标点切分。
    if (action === "quotes/extract" && method === "POST") return ok(await extractQuotes(env, body.text));
    if (action === "ideas/recent" && method === "GET") return ok(await listRecentIdeas(env, q("limit") || 3));
    // 当天的综合：只读最近一篇；POST 可以强制现在生成（测试/手动）。
    if (action === "life/synthesis" && method === "GET") return ok(await latestSynthesis(env));
    if (action === "life/synthesis" && method === "POST") {
      return ok(await buildDailySynthesis(env, { day: body.date || beijingDate(Date.now()) }));
    }
    if (action === "records/reclassify" && method === "POST") {
      return ok(await reclassifyRecord(env, { inboxId: body.inbox_id, kind: body.record_kind }));
    }
    if (action === "records/commit" && method === "POST") {
      return ok(await commitRecord(env, { text: body.text, kind: body.record_kind, date: body.date }));
    }
    if (action === "records/undo" && method === "POST") {
      return ok(await undoInboxRecord(env, { inboxId: body.inbox_id, text: body.text }));
    }
    if (action === "records/recent" && method === "GET") {      return ok(await recentRecords(env, { days: Number(q("days")) || 30 }));
    }
    if (action === "stats" && method === "GET") return ok(await archiveStats(env));
    if (action === "tree" && method === "GET") return ok(await archiveTree(env));
    if (action === "doc" && method === "GET") return ok(await archiveDoc(env, q("id")));
    if (action === "search" && method === "GET") return ok(await archiveSearch(env, q("q"), { includeRaw: q("include_raw") === "1" }));
    if (action === "correct" && method === "POST") return ok(await correctionSave(env, body));
    if (action === "facts" && method === "GET") return ok(await pinnedList(env));
    // X-001（2026-12-05）：小抄任何写动作（新增/编辑/停用/回滚/改名）成功后，
    // 同步重建「个人认知」可读档案（纯 SQL 2 读 1 写、0 模型调用，失败不阻断）。
    if (action === "facts" && method === "POST") {
      const r = await pinnedSet(env, body);
      // 子模块返回的是 Response（自带 404/409 状态码），只有 JSON 成功体才触发重建。
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch { /* 派生视图失败不影响小抄 */ } }
      return ok(r);
    }
    if (action === "facts/history" && method === "GET") return ok(await pinnedHistory(env, q("key")));
    if (action === "facts/rollback" && method === "POST") {
      const r = await pinnedRollback(env, body);
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    if (action === "facts/conflicts" && method === "GET") return ok(await factConflicts(env));
    if (action === "proposals" && method === "GET") return ok(await proposalsList(env, { size: Number(q("size")), offset: Number(q("offset")) }));
    // X-001：采纳/驳回候选可能改变小抄当前值，处置后重建认知档案（同上，静默降级）。
    if (action === "proposals/decide" && method === "POST") {
      const r = await proposalDecide(env, body);
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    if (action === "proposals/decide-batch" && method === "POST") {
      const r = await proposalsDecideBatch(env, body);
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    // X-001：认知档案手动重建端点（小抄页「刷新档案」用；幂等，无变化时不写）。
    if (action === "cognition/rebuild" && method === "POST") return ok(await rebuildCognitionDoc(env));
    // P1-5 确认中心：三表逻辑视图（数据原位不动，处置桥接回现有函数）
    if (action === "confirmations/list" && method === "GET") {
      return ok(await confirmationsList(env, kitBridge(env), { limit: Number(q("limit")) || 10 }));
    }
    if (action === "confirmations/decide" && method === "POST") {
      const r = await confirmationDecide(env, kitBridge(env), body);
      // 确认卡采纳也可能写小抄（pinnedSet），同样触发认知档案重建。
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    if (action === "confirmations/adopt-low-risk" && method === "POST") {
      const r = await adoptLowRiskBatch(env, kitBridge(env), body);
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    if (action === "confirmations/undo-batch" && method === "POST") {
      const r = await undoConfirmBatch(env, kitBridge(env), body);
      if (!(r instanceof Response)) { try { await rebuildCognitionDoc(env); } catch {} }
      return ok(r);
    }
    if (action === "confirmations/stats" && method === "GET") {
      return ok(await confirmationsStats(env, kitBridge(env)));
    }
    if (action === "confirmations/dismiss-drop" && method === "POST") {
      return ok(await dismissDropProposals(env, kitBridge(env), body));
    }
    // P1-9：存量结构垃圾清理 + 夜间叙事标签泄漏就地修（均留痕/幂等）
    if (action === "confirmations/purge-junk" && method === "POST") {
      return ok(await purgeStructuralJunk(env, kitBridge(env), body));
    }
    if (action === "confirmations/fix-event-labels" && method === "POST") {
      return ok(await fixEventLabelLeak(env, kitBridge(env)));
    }
    if (action === "confirmations/event-dups" && method === "GET") {
      return ok(await eventDupReport(env, kitBridge(env)));
    }
    // P4 后事件重复合并（Owner 2026-11-24 批准）：默认 dry_run 只报清单，execute 传 dry_run=false
    if (action === "confirmations/event-merge" && method === "POST") {
      return ok(await eventMergeDups(env, kitBridge(env), body));
    }
    // P2-B 影子测试：只读查看双管线对比结论 / 手动触发一班（受夜间窗口与日封顶双重约束）
    if (action === "shadow/summary" && method === "GET") {
      return ok(await shadowSummary(env, Number(q("days")) || 7));
    }
    if (action === "shadow/run" && method === "POST") {
      return ok(await runShadowRound(env, { now: Date.now(), force: body.force === true }));
    }
    if (action === "gaps" && method === "GET") return ok(await gapsList(env, q("kind")));
    if (action === "recall/matrix" && method === "GET") return ok(await syncRecallGaps(env, { maxInsert: Number(q("max")) || 8 }));
    if (action === "timeline/money" && method === "GET") return ok(await moneyCurve(env, q("force") === "1"));
    if (action === "timeline/relation" && method === "GET") return ok(await relationCurve(env, q("person") || null, q("force") === "1"));
    if (action === "timeline/month" && method === "GET") return ok(await timelineMonth(env, q("ym"), q("force") === "1"));
    if (action === "relations" && method === "GET") return ok(await relationsList(env, q("status")));
    if (action === "relations/build" && method === "POST") return ok(await buildRelationCandidates(env, { days: Number(body.days) || 7 }));
    // ================= P1-5 人物↔事件关联回填（2026-11-24） =================
    // 概览：覆盖率 + 候选积压；start：投首批 Queue 任务（链式分批，幂等可重跑）
    if (action === "ep/health" && method === "GET") return ok(await eventPersonHealth(env));
    if (action === "ep/start" && method === "POST") {
      const t = await enqueueTask(env, {
        task_type: "event_person_backfill", payload: { after_id: body.after_id || "", hop: 0 },
        title: "人物↔事件关联回填 · 第 1 批", description: "P1-5 全量扫描；来源同原件直接回填，文本命中只进候选",
        priority: 2
      });
      return ok({ ok: !!t.ok, task_id: t.task_id, enqueued: !!t.enqueued, note: t.note || t.fallback || null });
    }
    if (action === "ep/pending" && method === "GET") {
      const rows = await all(env,
        "SELECT rel_id, person_id, person_name, other_id, other_title, occurred_at, confidence, evidence_json, created_at " +
        "FROM lifeos_relation WHERE batch_id=?1 AND status='pending' ORDER BY CASE confidence WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at DESC LIMIT ?2",
        EP_BATCH_ID, Math.min(60, Number(q("limit")) || 20));
      return ok({ ok: true, relations: (rows || []).map((r) => Object.assign({}, r, {
        evidence: (() => { try { return JSON.parse(r.evidence_json || "{}"); } catch { return {}; } })()
      })) });
    }
    if (action === "ep/decide" && method === "POST") return ok(await decideEventPerson(env, { rel_id: body.rel_id, action: body.action }));
    if (action === "ep/rollback" && method === "POST") {
      // B 类回滚通道：只删 origin='source_doc' 的自动回填行（人工确认的 confirmed_backfill 不动），
      // 必须带 confirm:'ROLLBACK' 才执行。
      if (body.confirm !== "ROLLBACK") return fail("confirm_required", 400, { need: "confirm=ROLLBACK" });
      return ok(await rollbackSourceDocLinks(env, { per_id: body.per_id || null }));
    }
    if (action === "cross/health-life" && method === "GET") return ok(await healthLifeCross(env));
    if (action === "memoir/say" && method === "POST") return ok(await memoirSay(env, body));
    if (action === "memoir/original" && method === "GET") return ok(await memoirOriginal(env, { vol: q("vol") }));
    if (action === "gaps/answer" && method === "POST") return ok(await gapAnswer(env, body));
    if (action === "gaps/dismiss" && method === "POST") return ok(await gapDismiss(env, body));
    // P3 主动访谈：每次只展示一个问题；每天最多 1 问；跳过降权延后；可整体暂停。
    if (action === "interview/next" && method === "GET") return ok(await interviewNext(env, { force: q("force") === "1" }));
    if (action === "interview/shown" && method === "POST") return ok(await interviewShown(env, body));
    if (action === "interview/answer" && method === "POST") return ok(await interviewAnswer(env, body));
    if (action === "interview/decide" && method === "POST") return ok(await interviewDecide(env, body));
    if (action === "interview/snooze" && method === "POST") return ok(await interviewSnooze(env, body));
    if (action === "interview/stats" && method === "GET") return ok(await interviewStats(env));
    if (action === "interview/refresh" && method === "POST") return ok(await refreshInterviewPriority(env, {}));
    // P3-B 数据源统一管理 + 日历只读导入（情境层，绝不当事实）
    if (action === "sources/overview" && method === "GET") return ok(await sourcesOverview(env, {}));
    if (action === "calendar/import" && method === "POST") return ok(await importCalendarIcs(env, body));
    if (action === "calendar/list" && method === "GET") return ok(await calendarList(env, Number(q("days")) || 7));
    // P4 决策历史与复盘闭环（draft→confirmed→tracking→reviewed→终态；历史字段锁定在模块内）
    if (action === "decisions/list" && method === "GET") return ok(await decisionsList(env, q("status")));
    if (action === "decisions/create" && method === "POST") return ok(await decisionCreate(env, body));
    if (action === "decisions/confirm" && method === "POST") return ok(await decisionConfirm(env, body));
    if (action === "decisions/track" && method === "POST") return ok(await decisionTrack(env, body));
    if (action === "decisions/changed" && method === "POST") return ok(await decisionChanged(env, body)); // 被新决策取代：带 superseded_by 指针
    if (action === "decisions/update" && method === "POST") return ok(await decisionUpdate(env, body));
    if (action === "decisions/review" && method === "POST") return ok(await decisionReview(env, body));
    if (action === "decisions/due" && method === "GET") return ok(await decisionDueReviews(env, {}));
    if (action === "decisions/lessons" && method === "GET") return ok(await decisionLessons(env));
    if (action === "decisions/propose" && method === "POST") return ok(await decisionPropose(env, body)); // AI 提议：只进访谈队列
    if (action === "decisions/accept" && method === "POST") return ok(await decisionAcceptPropose(env, body)); // 人点确认 → 才成 draft 卡
    // Owner 防"忘了"：待确认的 AI 决策提议独立可查（不受访谈日锁/冷却影响，只读）
    if (action === "decisions/proposals" && method === "GET") return ok(await decisionPendingProposals(env));
    if (action === "decisions/questions" && method === "GET") return ok({ questions: REVIEW_QUESTIONS });
    // P5-A 可观测性：健康摘要（今天页"系统自己还好吗"数据源）
    // healthSummary 内部已有 D1 快照(600s)，再套 KV 缓存只会多花 KV 写（免费档 1000/天），去掉。
    if (action === "health/summary" && method === "GET") return ok(await makeHealth(env).healthSummary());
    if (action === "events" && method === "GET") return ok(await eventsList(env, q("status")));
    if (action === "events/decide" && method === "POST") return ok(await eventDecide(env, body));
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
    if (action === "facts/seed" && method === "POST") return ok({ ok: true, added: 0, reason: "auto_seed_disabled" });
    if (action === "upload" && method === "POST") return ok(await uploadIntake(env, body));
    // 手机上传统一入口：图片 OCR / 文本 → 待确认 md → 手动确认 → 细分 md。
    // 照片原图永不上传，状态表只存指针；正文只有 md。
    if (action === "intake/create" && method === "POST") return ok(await createIntake(env, body));
    if (action === "intake/status" && method === "GET") return ok(await intakeStatus(env));
    if (action === "intake/preview" && method === "POST") return ok(await intakePreview(env, body));
    if (action === "intake/reanalyze" && method === "POST") return ok(await intakeReanalyze(env, body));
    if (action === "intake/discard" && method === "POST") return ok(await intakeDiscard(env, body));
    if (action === "note/save" && method === "POST") return ok(await saveUnifiedNote(env, body));
    if (action === "intake/confirm" && method === "POST") return ok(await intakeConfirm(env, body));
    if (action === "intake/types" && method === "GET") return ok(intakeTypes());
    // 云端视觉兜底：图片只在本次请求内存里走一程，识别完即丢，不落任何存储。
    if (action === "intake/analyze" && method === "POST") return ok(await analyzeVision(env, body));
    if (action === "intake/vision-model" && method === "GET") return ok({ ok: true, model: visionModelId() });
    // U-047 B方案 Batch 1：OCR 引擎点对点探针——真 Key 直打两个硅基流动 OCR 模型的
    // 放行/形态/耗时/免费状态只有这里能定论。probe:true 不写冷却、不落台账。
    if (action === "intake/ocr-probe" && method === "POST") return ok(await probeOcrEngines(env, body));
    if (action === "intake/ocr-config" && method === "GET") return ok({ ok: true, main_model: ocrModelId(), engines: ocrEngineConfig(env) });
    // 体检指标：一键改（直接生效、不进确认卡，保留原文片段）+ 列表（看板/核对用）
    if (action === "metrics/list" && method === "GET") return ok(await listMetrics(env, { year: q("year"), limit: q("limit") }));
    if (action === "metrics/correct" && method === "POST") return ok(await correctMetric(env, {
      id: body.id, value: body.value, unit: body.unit, metric_label: body.metric_label,
      ref_low: body.ref_low, ref_high: body.ref_high
    }));
    if (action === "tasks" && method === "GET") return ok(await bigTasks(env));
    if (action === "timeline" && method === "GET") return ok(await timelineYears(env));
    if (action === "export" && method === "GET") {
      if (!q("category")) return ok(await exportList(env));
      return await exportZip(env, q("category"));
    }
    return fail("unknown_action", 404, { action });
  } catch (e) {
    // 兜底也要给人话：前端 api() 优先显示 message，只给 kit_error 用户只能看机器码。
    console.warn("kit_error", url.pathname, String(e && e.stack || e).slice(0, 300));
    return fail("kit_error", 500, { message: '云端处理出错，这条没有存上，稍后请重试', detail: String(e).slice(0, 300) });
  }
}
