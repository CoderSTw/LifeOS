-- ============================================================
-- 0028 · LifeOS v3 流水线（Phase 1/2/3）
--
-- 只加三件必需的东西，不加"看起来完整"的表：
--   1) doc_chunks + doc_chunks_fts —— 分段索引，同时解决两件老问题：
--      · 中文 2 字词在 FTS5 unicode61 下召回不到（预先切成 bigram 就能召回）
--      · 引用只能到"整篇文档"，切片后能精确到"第几段"
--   2) chat_logs.session_id / msg_key —— 跨设备会话与幂等写入的载体
--   3) 相应索引
--
-- 写入幂等不建新表：lifeos_inbox 早就有 idempotency_key UNIQUE + content_hash
-- （Stripe 式幂等键），补录链路直接复用它。
-- FTS5 用 external content 模式（content='doc_chunks'），不复制正文，
-- 文档更新时按 rowid 同步；这是 SQLite 官方推荐的 FTS 用法。
-- ============================================================

CREATE TABLE IF NOT EXISTS doc_chunks (
  chunk_id   TEXT PRIMARY KEY,            -- doc_id + '#' + 三位序号
  doc_id     TEXT NOT NULL,
  seq        INTEGER NOT NULL,
  char_start INTEGER NOT NULL,            -- 在 documents.content 里的起始偏移
  char_end   INTEGER NOT NULL,
  tokens     TEXT NOT NULL,               -- bigram 预分词结果（供 FTS 索引，不给人看）
  title      TEXT,
  path       TEXT,
  category   TEXT,
  indexed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_doc_chunks_doc ON doc_chunks(doc_id);
CREATE INDEX IF NOT EXISTS idx_doc_chunks_cat ON doc_chunks(category);

CREATE VIRTUAL TABLE IF NOT EXISTS doc_chunks_fts USING fts5(
  tokens,
  content='doc_chunks',
  content_rowid='rowid',
  tokenize='unicode61'
);

-- external content 表不会自动同步，官方做法是三个触发器。
-- 没有它们，doc_chunks 写得再多，MATCH 永远查不到东西。
CREATE TRIGGER IF NOT EXISTS doc_chunks_ai AFTER INSERT ON doc_chunks BEGIN
  INSERT INTO doc_chunks_fts(rowid, tokens) VALUES (new.rowid, new.tokens);
END;

CREATE TRIGGER IF NOT EXISTS doc_chunks_ad AFTER DELETE ON doc_chunks BEGIN
  INSERT INTO doc_chunks_fts(doc_chunks_fts, rowid, tokens)
  VALUES ('delete', old.rowid, old.tokens);
END;

CREATE TRIGGER IF NOT EXISTS doc_chunks_au AFTER UPDATE ON doc_chunks BEGIN
  INSERT INTO doc_chunks_fts(doc_chunks_fts, rowid, tokens)
  VALUES ('delete', old.rowid, old.tokens);
  INSERT INTO doc_chunks_fts(rowid, tokens) VALUES (new.rowid, new.tokens);
END;

ALTER TABLE chat_logs ADD COLUMN session_id TEXT;
ALTER TABLE chat_logs ADD COLUMN msg_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_msgkey
  ON chat_logs(msg_key) WHERE msg_key IS NOT NULL AND msg_key <> '';
CREATE INDEX IF NOT EXISTS idx_chat_session
  ON chat_logs(session_id, created_at);
