-- 0051：P0-3 文档版本快照（挂在真实权威表 documents 上，替代建在空表 lifeos_document 上的旧版本机制）
--
-- 背景（2026-11-24 实施）：
--   原 lifeos_document_version 与 current_version 整套接在 lifeos_document（0 行、未启用）上，
--   等于"版本功能从未对真实档案生效"。真实正文在 documents.content（747 行）。
--   doc_corrections 只存截断 diff 片段（old/new 各 500~2000 字），不足以回滚整篇。
--   本表为 documents 提供「每次重要正文修改前，保存被替换掉的完整旧版」的能力（只追加、不覆盖）。
--
-- 规则对齐：
--   - 原始记录只追加（本表只 INSERT，不改不删）
--   - 修改重要记忆必须保留版本（change_type + change_reason + changed_by + task_id + source_ref）
--   - version 语义：documents 当前行 = 最新态；本表保存的是「历史上被替换掉的某一版完整正文」。
--     首次重要修改前，先把当时的 content 记为 v1；此后每改一次记一版。回滚 = 用某版覆盖回 documents。
CREATE TABLE IF NOT EXISTS document_versions (
  version_row_id TEXT PRIMARY KEY,          -- <doc_id>:v<N>
  doc_id         TEXT NOT NULL,
  version        INTEGER NOT NULL,          -- 被保存的这一版的序号（从 1 起）
  path           TEXT,
  title          TEXT,
  content        TEXT NOT NULL,             -- 被替换掉（或初始）的完整正文
  sha256         TEXT,                      -- 该版正文哈希（与 documents.sha256 同口径）
  bytes          INTEGER,
  change_type    TEXT NOT NULL DEFAULT 'update', -- update|correct|restore|delete|merge
  change_reason  TEXT,
  changed_by     TEXT,                      -- 客户端 / Agent / 脚本标识
  task_id        TEXT,                      -- 关联 lifeos_task / 队列任务
  source_ref     TEXT,                      -- 该版内容的出处（logical_key / 原始文件名等）
  snapshot_at    TEXT NOT NULL,             -- 快照时间 ISO8601 UTC
  UNIQUE (doc_id, version)
);
CREATE INDEX IF NOT EXISTS idx_docver_doc ON document_versions (doc_id, version DESC);
