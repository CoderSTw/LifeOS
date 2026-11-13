// ============================================================
// LifeOS v3 · 分段索引（chunk-index）
//
// 解决两件事：
//   1) 中文召回。SQLite FTS5 的 unicode61 把连续中文当成一个整 token，
//      「文化宫」是一个词，查「文化」匹配不到；trigram 又要求查询词 >=3 字。
//      成熟做法（多数中文 SQLite 检索项目都用这招）：入库前把正文切成
//      **相邻二字组（bigram）**，用空格分开喂给 unicode61；查询侧同样切 bigram，
//      于是「文化宫」→ 索引 token「文化」「化宫」，查「文化」或「化宫」都能命中。
//   2) 引用粒度。原来只能说「来源：某某.md」，分段后能说
//      「来源：某某.md 第 12 段（第 8,412—9,311 字）」，用户可以当场核对。
//
// 成本控制：这条链路 0 次模型调用。但**它会写 D1，而且写得不便宜**——
// 2026-11-05 实测：4 万段 + FTS 触发器把免费档的 10 万行写/天当天打满，
// 反复 JOIN 这张表找未建文档又把 500 万行读/天打满，全站 503。
// Owner 不升付费档 ⇒ 这套派生索引默认关闭（D1_INDEX_ENABLED=1 才开），
// 引用定位改由 Worker 在已经读到的正文里用 JS 算，见 locateHit()。
// ============================================================

import { quotaState, countBulkWrites, takeBulkWriteBudget } from "./quota.js";

// 索引总开关：默认关
export function indexEnabled(env) {
  return String((env && env.D1_INDEX_ENABLED) || "0") === "1";
}

export const CHUNK_SIZE = 1600;         // 每段目标字数（900 时 4 万段，1600 时约 2.3 万段）
export const CHUNK_TOLERANCE = 160;     // 段落边界容差：宁可长一点也不在句中折断

const CJK_RUN = /[㐀-䶿一-鿿豈-﫿぀-ヿ]+/g;
const WORD_RUN = /[A-Za-z0-9]+/g;

// 把任意文本切成 FTS 可检索的 bigram 串
export function bigramTokens(text) {
  const s = String(text == null ? "" : text);
  if (!s) return "";
  const out = [];
  let last = 0;
  CJK_RUN.lastIndex = 0;
  let m;
  const latin = [];
  while ((m = CJK_RUN.exec(s)) !== null) {
    const mid = s.slice(last, m.index);
    WORD_RUN.lastIndex = 0;
    let w;
    while ((w = WORD_RUN.exec(mid)) !== null) latin.push(w[0].toLowerCase());
    const run = m[0];
    if (run.length === 1) out.push(run);
    else {
      if (run.length <= 4) out.push(run);          // 整词也留一份，短词查询更准
      for (let i = 0; i + 2 <= run.length; i++) out.push(run.slice(i, i + 2));
    }
    last = m.index + run.length;
  }
  const tail = s.slice(last);
  WORD_RUN.lastIndex = 0;
  let w2;
  while ((w2 = WORD_RUN.exec(tail)) !== null) latin.push(w2[0].toLowerCase());
  for (const w of latin) if (w.length >= 2 && w.length <= 20) out.push(w);
  return out.join(" ");
}

// 查询侧：一个词切成 FTS 表达式的一串 token
export function queryTokensOf(term) {
  const t = String(term || "").trim();
  if (!t) return [];
  if (/^[A-Za-z0-9]+$/.test(t)) return t.length >= 2 ? [t.toLowerCase()] : [];
  const cjk = t.replace(/[^\u4e00-\u9fa5㐀-䶿぀-ヿ]/g, "");
  if (!cjk) return [];
  if (cjk.length === 1) return [cjk];
  if (cjk.length === 2) return [cjk];
  const toks = [];
  for (let i = 0; i + 2 <= cjk.length; i++) toks.push(cjk.slice(i, i + 2));
  return toks;
}

// bigram 之间用 OR：命中越多，BM25 自然排得越前；用 AND 会把只写了一种称呼的记录判死。
export function buildMatchExpr(terms) {
  const set = new Set();
  for (const t of terms || []) for (const x of queryTokensOf(t)) set.add(x);
  const list = Array.from(set).slice(0, 24);
  if (!list.length) return "";
  return list.map((x) => '"' + x.replace(/"/g, "") + '"').join(" OR ");
}

// 按自然段切块：先在空行处断开，太长的再硬切，保证 char_start/char_end 可信。
export function splitChunks(text, size = CHUNK_SIZE) {
  const s = String(text || "");
  const chunks = [];
  if (!s) return chunks;
  let pos = 0;
  while (pos < s.length) {
    let end = Math.min(s.length, pos + size);
    if (end < s.length) {
      // 在窗口内找最后一个段落/句子边界，容差范围内就在那儿断
      const window = s.slice(pos, end);
      let cut = -1;
      for (const br of ["\n\n", "\n", "。", "！", "？", "；"]) {
        const i = window.lastIndexOf(br);
        if (i >= size - CHUNK_TOLERANCE) { cut = i + br.length; break; }
      }
      if (cut > 0) end = pos + cut;
    }
    const body = s.slice(pos, end);
    if (body.trim()) chunks.push({ start: pos, end, body });
    pos = end;
  }
  return chunks;
}

// 分段定位（不查库、不写库）：在已经读进内存的正文里算出"命中的那一段"。
// 这是把 FTS 索引拿掉之后仍然能给出「第 N—M 字」引用的办法——
// 反正检索阶段本来就要把候选文档的正文读出来，再算一次偏移是 0 成本。
export function locateHit(content, terms, size = CHUNK_SIZE) {
  const text = String(content || "");
  if (!text) return null;
  const list = (terms || []).map((t) => String(t || "").trim()).filter((t) => t.length >= 2);
  if (!list.length) return null;
  // 候选段 = 每个查询词第一次出现所在的段；哪一段同时含有的查询词最多，哪一段就是答案段。
  // 平手取更靠前的（档案里"这个人是谁"的说明往往写在开头）。
  const candidates = new Set();
  for (const t of list) {
    const i = text.indexOf(t);
    if (i >= 0) candidates.add(Math.floor(i / size));
  }
  if (!candidates.size) return null;
  let bestIdx = -1;
  let bestHits = -1;
  for (const idx of Array.from(candidates).sort((a, b) => a - b)) {
    const seg = text.slice(idx * size, idx * size + size);
    let hits = 0;
    let longest = "";
    for (const t of list) if (seg.indexOf(t) >= 0) { hits++; if (t.length > longest.length) longest = t; }
    if (hits > bestHits) { bestHits = hits; bestIdx = idx; }
  }
  const start = bestIdx * size;
  const end = Math.min(text.length, start + size);
  const seg = text.slice(start, end);
  let term = "";
  for (const t of list) if (seg.indexOf(t) >= 0 && t.length > term.length) term = t;
  return {
    index: bestIdx, start, end, term, hits: bestHits,
    total: Math.ceil(text.length / size),
    label: "第 " + (start + 1) + "—" + end + " 字",
    body: seg
  };
}


function chunkIdOf(docId, seq) {
  return docId + "#" + String(seq).padStart(3, "0");
}

// ---------------- 建索引 ----------------
// 一次调用只做有限段数，用 KV 记游标（哪篇、读到第几个 chunk），可反复调用直到 done。
// 为什么不能在 Worker 里一口气全建完：
//   · 库里最大一篇 916,201 字 → 1000+ 个 chunk，D1 单次调用的语句预算先撞墙。
//   · 游标存 KV 不存新表：这是可重建的派生层进度，不是业务事实，不该进权威库。
const CURSOR_KEY = "chunk_index:cursor";
const ROWS_PER_STMT = 10;    // × 9 变量 = 90：实测 25 行 ×4 条一批会撞 D1 的变量上限
const STMTS_PER_BATCH = 4;

// 每天允许索引链路占用的行数（一段 = doc_chunks 一行 + FTS 索引若干行，按 4 倍保守计）。
// D1 免费档是 100,000 行写/天；2026-11-05 回填 4 万段直接把当天额度吃光，
// 导致他后面「记一笔」报 400。默认上限 20,000 段/天 ≈ 8 万行，给交互式写入留足余量。
async function writeBudgetLeft(env) {
  // 统一走 quota 模块：一段 ≈ doc_chunks 1 行 + FTS 触发器若干行，按 4 行保守估
  const capSeg = Math.max(0, Number(env.CHUNK_INDEX_DAILY_SEGMENTS || 5000));
  const st = await quotaState(env);
  const usedSeg = Math.floor(Math.min(st.bulk_rows_written, capSeg * 4) / 4);
  return { cap: capSeg, used: usedSeg, left: Math.max(0, capSeg - usedSeg), day: st.day };
}

async function addWriteBudget(env, day, segments) {
  // 记账口径和申请预算一致：一段按 4 行算
  await countBulkWrites(env, segments * 4);
}

async function readCursor(env) {
  try {
    const raw = await env.KV.get(CURSOR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
async function writeCursor(env, c) {
  try {
    if (c) await env.KV.put(CURSOR_KEY, JSON.stringify(c));
    else await env.KV.delete(CURSOR_KEY);
  } catch { /* 游标写不进去最多是重复建一段，INSERT OR REPLACE 兜住 */ }
}

export async function indexBuildStep(env, opts = {}) {
  if (!indexEnabled(env)) {
    return { ok: false, disabled: true, chunks_written: 0,
      note: "分段索引默认关闭：它曾经一天内把 D1 免费档读写额度打满。" +
        "要重开请设 D1_INDEX_ENABLED=1，并分批跑（默认每天只允许 5,000 段）。" };
  }
  const maxChunks = Math.max(40, Math.min(1200, Number(opts.maxChunks) || 600));

  // 写入预算护栏（2026-11-05 实测教训）：
  // 回填 4 万段把 D1 免费档的「每天 10 万行写入」额度吃光，当天记一笔直接 400。
  // 索引是可重建的派生层，交互式写入（他说的话）才是不可失的——预算永远先留给后者。
  const budget = await writeBudgetLeft(env);
  if (budget.left <= 0) {
    return {
      ok: true, skipped: "daily_write_budget", chunks_written: 0,
      used: budget.used, cap: budget.cap,
      note: "今天给索引用的写入额度用完，明天自动继续；他的原话优先。",
      status: await indexStatus(env)
    };
  }

  const done = [];
  let remaining = Math.min(maxChunks, budget.left), written = 0, hitWall = null;

  while (remaining > 0) {
    let cursor = await readCursor(env);
    if (!cursor || !cursor.doc_id) {
      const next = await env.DB.prepare(
        "SELECT d.doc_id FROM documents d LEFT JOIN doc_chunks c ON c.doc_id = d.doc_id " +
        "WHERE COALESCE(d.deleted_at,'') = '' AND d.canonical = 1 " +
        "AND d.quality_state IN ('verified','canonical') AND d.content IS NOT NULL AND c.doc_id IS NULL " +
        "GROUP BY d.doc_id ORDER BY LENGTH(d.content) ASC LIMIT 1"
      ).first();
      if (!next) return { ok: true, done: true, chunks_written: written, docs: done, status: await indexStatus(env) };
      cursor = { doc_id: next.doc_id, offset: 0 };
    }

    const step = await buildOneSlice(env, cursor, remaining);
    if (step.error) { hitWall = step; break; }
    written += step.chunks;
    remaining -= step.chunks || 0;
    if (step.doc) done.push(step.doc);
    if (!step.more) continue;      // 这篇建完了，回到循环取下一篇
    break;                        // 这篇还没建完（超长文档），下次调用从游标继续
  }

  const status = await indexStatus(env);
  if (hitWall) return { ...hitWall, chunks_written: written, status };
  return { ok: true, done: false, chunks_written: written, docs: done, status };
}

// 处理「一篇文档的一段」：建完就清游标，没建完就把 offset 写回去。
// 以整篇为单位推进，避免"半篇文档算已建"这种假完成。
async function buildOneSlice(env, cursor, cap) {
  const doc = await env.DB.prepare(
    "SELECT doc_id, title, path, category, content FROM documents WHERE doc_id = ?1"
  ).bind(cursor.doc_id).first();
  if (!doc) {
    await writeCursor(env, null);
    return { chunks: 0, more: false, skipped: cursor.doc_id };
  }
  const pieces = splitChunks(String(doc.content || ""));
  const startIdx = Number(cursor.offset) || 0;
  if (!pieces.length) {
    await writeCursor(env, null);
    return { chunks: 0, more: false, doc: { doc_id: doc.doc_id, title: doc.title, chunks: 0 } };
  }
  const take = pieces.slice(startIdx, startIdx + Math.max(ROWS_PER_STMT, cap));

  const statements = [];
  for (let i = 0; i < take.length; i += ROWS_PER_STMT) {
    const group = take.slice(i, i + ROWS_PER_STMT);
    const cols = "(chunk_id, doc_id, seq, char_start, char_end, tokens, title, path, category)";
    const values = group.map(() => "(?,?,?,?,?,?,?,?,?)").join(",");
    const binds = [];
    for (const p of group) {
      binds.push(
        chunkIdOf(doc.doc_id, p.start), doc.doc_id, p.start,
        p.start, p.end, bigramTokens(p.body),
        doc.title || "", doc.path || "", doc.category || ""
      );
    }
    statements.push(env.DB.prepare("INSERT OR REPLACE INTO doc_chunks " + cols + " VALUES " + values)
      .bind(...binds));
  }
  for (let i = 0; i < statements.length; i += STMTS_PER_BATCH) {
    try { await env.DB.batch(statements.slice(i, i + STMTS_PER_BATCH)); }
    catch (e) {
      const msg = String(e).slice(0, 240);
      if (/free tier daily row write limit/i.test(msg)) {
        // 今天 D1 的写入额度已经见底：直接打满预算，后面几次调用不必再来撞。
        try { await env.KV.put("chunk_index:writes:" + new Date().toISOString().slice(0, 10),
          String(1e9), { expirationTtl: 60 * 60 * 30 }); } catch {}
      }
      return { error: "batch_failed", detail: msg,
        doc_id: doc.doc_id, offset: startIdx + (i * ROWS_PER_STMT), chunks: 0, more: false };
    }
  }

  const day = new Date().toISOString().slice(0, 10);
  await addWriteBudget(env, day, take.length);
  const nextOffset = startIdx + take.length;
  const more = nextOffset < pieces.length;
  await writeCursor(env, more ? { doc_id: doc.doc_id, offset: nextOffset } : null);
  return {
    chunks: take.length, more,
    doc: { doc_id: doc.doc_id, title: doc.title, chunks: take.length, total: pieces.length, next: nextOffset }
  };
}

const STATUS_KEY = "chunk_index:status";
// 状态查询会扫 doc_chunks 全部行（4 万行）。以前每次打开手机设置都算一遍，
// 一天下来光"看看状态"就能啃掉一块读额度。改成 12 小时算一次，其余时间用缓存。
export async function indexStatusCached(env, force) {
  if (!indexEnabled(env)) {
    return { ok: true, enabled: false, chunks: 0, indexed_docs: 0, total_docs: 0,
      pending_docs: 0, coverage: 0, fts_ready: false,
      note: "分段索引未启用（默认）。检索走关键词密度 + 已读正文里的分段定位，不额外占 D1 额度。" };
  }
  if (!force && env.KV) {
    try {
      const hit = await env.KV.get(STATUS_KEY);
      if (hit) return JSON.parse(hit);
    } catch {}
  }
  const st = await indexStatus(env);
  try { if (env.KV) await env.KV.put(STATUS_KEY, JSON.stringify(st), { expirationTtl: 43200 }); } catch {}
  return st;
}

export async function indexStatus(env) {
  const a = await env.DB.prepare(
    "SELECT COUNT(*) AS chunks, COUNT(DISTINCT doc_id) AS docs FROM doc_chunks"
  ).first().catch(() => null);
  const b = await env.DB.prepare(
    "SELECT COUNT(*) AS docs, SUM(LENGTH(content)) AS chars FROM documents WHERE COALESCE(deleted_at,'')='' " +
    "AND canonical = 1 AND quality_state IN ('verified','canonical') AND content IS NOT NULL"
  ).first().catch(() => null);
  const indexed = a ? Number(a.chunks) || 0 : 0;
  const totalDocs = b ? Number(b.docs) || 0 : 0;
  const doneDocs = a ? Number(a.docs) || 0 : 0;
  // 两条查询都读不出来时必须说实话：报 0% 会被理解成"索引没了"，
  // 实际多半只是 D1 当日读额度用尽（2026-11-05 实测）。
  const unreadable = !a && !b;
  return {
    ok: !unreadable,
    ...(unreadable ? { error: "read_unavailable", note: "今天读不出来（多半是 D1 额度用尽），不代表索引丢失。" } : {}),
    chunks: indexed,
    indexed_docs: doneDocs,
    total_docs: totalDocs,
    pending_docs: Math.max(0, totalDocs - doneDocs),
    coverage: totalDocs ? Math.round(doneDocs / totalDocs * 100) : 0,
    fts_ready: indexed > 0
  };
}

// 文档正文改了：把它旧的分段整批删掉，下次 step 重建。
// 回收索引占用的空间（可选运维）。
// 分两步走，避免一条 DROP 把当天额度打满：
//   1) 先删触发器 —— 否则每删一段都会触发 FTS 内部写入，等于删一行付两倍额度；
//   2) 再按批删行 / 最后删表。每批都要先申请 quota 预算，申请不到就停下等明天。
export async function purgeChunks(env, opts = {}) {
  const limit = Math.max(1, Math.min(20000, Number(opts.limit) || 4000));
  const wantDrop = !!opts.drop;
  // 删一段 = doc_chunks 1 行 + FTS 内部若干行，预算按 2 倍申请，宁可多留余量
  const budget = await takeBulkWriteBudget(env, limit * 2);
  if (!budget.ok) return { ok: false, reason: budget.reason, budget };

  const del = env.DB.prepare(
    "DELETE FROM doc_chunks WHERE rowid IN (SELECT rowid FROM doc_chunks LIMIT " + limit + ")"
  );
  let rs;
  try {
    rs = await env.DB.batch([
      env.DB.prepare("DROP TRIGGER IF EXISTS doc_chunks_ai"),
      env.DB.prepare("DROP TRIGGER IF EXISTS doc_chunks_ad"),
      env.DB.prepare("DROP TRIGGER IF EXISTS doc_chunks_au"),
      env.DB.prepare("DROP TABLE IF EXISTS doc_chunks_fts"),
      del,
      ...(wantDrop ? [env.DB.prepare("DROP TABLE IF EXISTS doc_chunks")] : [])
    ]);
  } catch (e) {
    return { ok: false, error: "purge_failed", detail: String(e).slice(0, 200), budget };
  }
  const deleted = Number((rs[4] && rs[4].meta && rs[4].meta.changes) || 0);
  if (env.KV) { try { await env.KV.delete(STATUS_KEY); } catch {} }
  let remaining = 0;
  if (!wantDrop) {
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM doc_chunks").first().catch(() => null);
    remaining = left ? Number(left.n) || 0 : 0;
  }
  return {
    ok: true, dropped: wantDrop, deleted, remaining,
    budget: { used: budget.used, cap: budget.cap, left: budget.left }
  };
}

export async function indexDropDoc(env, docId) {
  const r = await env.DB.prepare("DELETE FROM doc_chunks WHERE doc_id = ?1").bind(docId).run();
  return { ok: true, removed: (r && r.meta && r.meta.changes) || 0 };
}

// ---------------- 检索 ----------------
// 返回按 BM25 排好序的 chunk 候选；rank 越小（负得越多）越相关。
// 结果缓存（KV，6 小时）：一次 MATCH 在大表上读的行数远大于其它查询，
// 2026-11-05 实测当天 500 万行读额度就是被 FTS 探测打满的。
// 同一个问题短期内重复问，绝不再扫一遍索引——这是成熟 RAG 系统的标配前置缓存。
export async function chunkSearch(env, terms, limit = 12) {
  if (!indexEnabled(env)) return { rows: [], expr: "", disabled: true };
  const expr = buildMatchExpr(terms);
  if (!expr) return { rows: [], expr: "" };
  const cacheKey = "fts:" + expr.length + ":" + expr;
  if (env.KV) {
    try {
      const hit = await env.KV.get(cacheKey, "json");
      if (hit) return { rows: (hit && hit.rows) || [], expr, cached: true };
    } catch { /* 缓存不可用就直查 */ }
  }
  const sql =
    "SELECT f.rowid AS rid, bm25(doc_chunks_fts) AS rank, " +
    "c.chunk_id, c.doc_id, c.seq, c.char_start, c.char_end, c.title, c.path, c.category " +
    "FROM doc_chunks_fts f JOIN doc_chunks c ON c.rowid = f.rowid " +
    "WHERE doc_chunks_fts MATCH ?1 ORDER BY rank LIMIT ?2";
  const r = await env.DB.prepare(sql).bind(expr, Math.max(1, Math.min(40, limit))).all();
  const rows = (r && r.results) || [];
  if (env.KV && rows.length) {
    try { await env.KV.put(cacheKey, JSON.stringify({ rows }), { expirationTtl: 21600 }); } catch {}
  }
  return { rows, expr };
}

// 取分段正文：只取选中的几条，避免一次拉几十万字
export async function chunkBodies(env, chunkIds) {
  if (!chunkIds || !chunkIds.length) return {};
  const q = chunkIds.map(() => "?").join(",");
  const r = await env.DB.prepare(
    "SELECT chunk_id, doc_id, seq, char_start, char_end, title, category, " +
    "substr((SELECT content FROM documents WHERE doc_id = doc_chunks.doc_id), char_start + 1, char_end - char_start) AS body " +
    "FROM doc_chunks WHERE chunk_id IN (" + q + ")"
  ).bind(...chunkIds).all();
  const map = {};
  for (const row of (r && r.results) || []) map[row.chunk_id] = row;
  return map;
}
