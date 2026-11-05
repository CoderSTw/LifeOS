-- ============================================================
-- 0019_lifeos_cloud_core.sql
-- LifeOS 云端基建：D1 核心表（标准 SQLite，全部 IF NOT EXISTS）
-- 数据库：lifeos-v2   绑定：DB
--
-- 说明：
--   documents 在本库中已由 0006_phase4_lifeos_core.sql 建过（V6 权威写入协议
--   在用表，含 doc_id/body_md/body_bytes/created/updated/deleted_at）。
--   因此本文件的 documents 定义是"完整超集"，仅在全新库上生效；
--   已存在的库由 0020_documents_align_upload.sql 原地补列升级。
--   documents 的索引一律放在 0020，避免在旧库上引用尚不存在的列。
-- ============================================================

-- ------------------------------------------------------------
-- 1. documents：文档主表
--    全新库：按此超集定义创建
--    已有库：跳过（由 0020 补 source/time_range/content/status/created_at/updated_at）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  doc_id      TEXT    PRIMARY KEY,
  path        TEXT    NOT NULL UNIQUE,
  title       TEXT,
  category    TEXT    NOT NULL,
  source      TEXT,
  time_range  TEXT,
  content     TEXT,
  body_md     TEXT    NOT NULL,
  body_bytes  INTEGER NOT NULL,
  sha256      TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'active',
  created     TEXT    NOT NULL,
  updated     TEXT    NOT NULL,
  created_at  TEXT,
  updated_at  TEXT,
  deleted_at  TEXT
);

-- ------------------------------------------------------------
-- 2. chat_logs：对话日志（is_archived 用 0/1 整数）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  role        TEXT    NOT NULL,
  content     TEXT,
  model_used  TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_chat_logs_created_at ON chat_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_logs_archived   ON chat_logs(is_archived);
CREATE INDEX IF NOT EXISTS idx_chat_logs_role       ON chat_logs(role);

-- ------------------------------------------------------------
-- 3. daily_cost：每日费用汇总（date 为主键，YYYY-MM-DD）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS daily_cost (
  date      TEXT PRIMARY KEY,
  cost_rmb  REAL NOT NULL DEFAULT 0
);

-- ------------------------------------------------------------
-- 4. entity_aliases：实体别名映射（platform + alias 唯一）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS entity_aliases (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  platform        TEXT NOT NULL,
  alias_name      TEXT NOT NULL,
  canonical_name  TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_entity_aliases_platform_alias
  ON entity_aliases(platform, alias_name);
CREATE INDEX IF NOT EXISTS idx_entity_aliases_canonical
  ON entity_aliases(canonical_name);

-- ------------------------------------------------------------
-- 5. system_tasks：系统任务（level 限定 red/yellow/green）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS system_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'green'
                CHECK (level IN ('red', 'yellow', 'green')),
  title       TEXT NOT NULL,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_system_tasks_status     ON system_tasks(status);
CREATE INDEX IF NOT EXISTS idx_system_tasks_level      ON system_tasks(level);
CREATE INDEX IF NOT EXISTS idx_system_tasks_created_at ON system_tasks(created_at DESC);
