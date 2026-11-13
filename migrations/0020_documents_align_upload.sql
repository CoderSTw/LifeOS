-- ============================================================
-- 0020_documents_align_upload.sql
-- 目的：在不破坏 V6 权威写入协议（doc_id/body_md/body_bytes/created/updated）
--       的前提下，为既有 documents 表补齐上传接口所需字段。
-- 说明：
--   SQLite 的 ADD COLUMN 不支持非恒定默认值（如 datetime('now')），
--   故 created_at / updated_at 不带默认值，由写入方显式赋值。
--   本文件只适用于"documents 已存在且为旧结构"的库。
-- ============================================================

ALTER TABLE documents ADD COLUMN source     TEXT;
ALTER TABLE documents ADD COLUMN time_range TEXT;
ALTER TABLE documents ADD COLUMN content    TEXT;
ALTER TABLE documents ADD COLUMN status     TEXT NOT NULL DEFAULT 'active';
ALTER TABLE documents ADD COLUMN created_at TEXT;
ALTER TABLE documents ADD COLUMN updated_at TEXT;

-- 上传去重的强约束：sha256 唯一（原 idx_documents_sha256 为非唯一索引，保留不动）
CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_sha256 ON documents(sha256);

CREATE INDEX IF NOT EXISTS idx_documents_source     ON documents(source);
CREATE INDEX IF NOT EXISTS idx_documents_status     ON documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_updated_at ON documents(updated_at DESC);
