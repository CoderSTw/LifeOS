// P0-3 文档版本快照（挂在真实权威表 documents 上）。
//
// 为什么单独建一套：原 lifeos_document_version / current_version 整套接在 lifeos_document
// （0 行、未启用）上，等于"版本功能从未对真实档案生效"。真实正文在 documents.content（747 行），
// 而 documents 只有 doc_corrections（截断 diff 片段），无法把整篇回滚到某一版。
//
// 本模块职责单一：在任何「重要正文修改」写入 documents 之前，把「即将被替换掉的完整旧版」
// 追加进 document_versions。只追加、不改不删；原始记录仍是 documents 本身。
// 失败降级：版本快照失败不阻断主写入（主写入更重要），但要让调用方知道并记日志。
//
// 版本语义：
//   - version 从 1 起，同一 doc_id 内递增；
//   - 每一版保存的是「被替换掉的那一版完整正文」；documents 当前行 = 最新态；
//   - 回滚 = 取某版的 content 覆盖回 documents（调用方负责，本模块只提供读取）。
//   - 同一 sha256 不重复记（可重入：重跑、或改回原值都不会堆版本）。

async function sha256Text(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 取某文档已有的最大版本号。
export async function maxDocumentVersion(env, docId) {
  try {
    const r = await env.DB.prepare(
      "SELECT MAX(version) AS v FROM document_versions WHERE doc_id = ?1").bind(docId).first();
    return Number((r && r.v) || 0);
  } catch { return 0; }
}

// 重要正文修改前调用：把「旧的完整正文」存为一版。
// oldRow: { doc_id, path, title, content, sha256 }（即将被覆盖的当前值）。
// 返回 { ok, version?, skipped?, error? }，绝不抛出，交由调用方决定是否降级。
export async function snapshotDocumentVersion(env, oldRow, meta = {}) {
  const docId = String((oldRow && oldRow.doc_id) || "").trim();
  const content = String((oldRow && oldRow.content) || "");
  if (!env || !env.DB || !docId) return { ok: false, error: "bad_args" };
  // 空正文（未启用/占位行）不记版本，避免 0 行版本表里塞空壳。
  if (!content) return { ok: true, skipped: "empty_content" };
  try {
    // 去重：若最新版本 sha 与本次旧值一致，说明没有真实变化，跳过。
    const lastSha = await env.DB.prepare(
      "SELECT sha256 FROM document_versions WHERE doc_id = ?1 ORDER BY version DESC LIMIT 1"
    ).bind(docId).first();
    const oldSha = String((oldRow && oldRow.sha256) || "").toLowerCase();
    const curSha = oldSha && oldSha.length === 64 ? oldSha : await sha256Text(content);
    if (lastSha && String(lastSha.sha256 || "").toLowerCase() === curSha) {
      return { ok: true, skipped: "same_as_latest" };
    }
    const nextVer = (await maxDocumentVersion(env, docId)) + 1;
    const vid = docId + ":v" + nextVer;
    await env.DB.prepare(
      "INSERT OR IGNORE INTO document_versions (version_row_id, doc_id, version, path, title, " +
      "content, sha256, bytes, change_type, change_reason, changed_by, task_id, source_ref, snapshot_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)"
    ).bind(
      vid, docId, nextVer,
      String((oldRow && oldRow.path) || "").slice(0, 500) || null,
      String((oldRow && oldRow.title) || "").slice(0, 200) || null,
      content,
      curSha,
      new TextEncoder().encode(content).length,
      String(meta.change_type || "update").slice(0, 24),
      String(meta.change_reason || "未填写原因").slice(0, 200),
      String(meta.changed_by || "unknown").slice(0, 64),
      meta.task_id ? String(meta.task_id).slice(0, 64) : null,
      meta.source_ref ? String(meta.source_ref).slice(0, 300) : null,
      new Date().toISOString()
    ).run();
    return { ok: true, version: nextVer };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e).slice(0, 160) };
  }
}

// 版本账本（不含正文，避免响应过大）。
export async function listDocumentVersions(env, docId) {
  const r = await env.DB.prepare(
    "SELECT version_row_id, version, path, title, sha256, bytes, change_type, change_reason, " +
    "changed_by, task_id, source_ref, snapshot_at FROM document_versions " +
    "WHERE doc_id = ?1 ORDER BY version DESC").bind(docId).all();
  return (r && r.results) || [];
}

// 指定版本完整行（含正文），供回滚 / 查看。
export async function getDocumentVersion(env, docId, version) {
  return await env.DB.prepare(
    "SELECT * FROM document_versions WHERE doc_id = ?1 AND version = ?2"
  ).bind(docId, Number(version)).first();
}
