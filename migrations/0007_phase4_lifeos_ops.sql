-- ============================================================
-- LifeOS Phase 4.1 · 同步运维表
--
-- 与 test_operations 同构但独立，避免与测试/验收数据混淆。
-- 本文件在 Phase 4.1 中仅用于本地隔离库验证，未应用到生产 D1。
-- ============================================================

-- 同步清单：每条实体/关系/文档一条哈希记录，供增量比对
CREATE TABLE IF NOT EXISTS lifeos_manifest (
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  v4_path      TEXT,
  v4_mtime     TEXT,
  synced_at    TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

-- 同步运行：一次导入/增量一条
CREATE TABLE IF NOT EXISTS lifeos_sync_run (
  run_id            TEXT PRIMARY KEY,
  mode              TEXT NOT NULL,          -- dry_run / full / incremental
  started_at        TEXT NOT NULL,
  finished_at       TEXT,
  status            TEXT NOT NULL,          -- running / completed / partial / failed / rolled_back
  stats_json        TEXT,
  v4_snapshot_hash  TEXT,
  notes             TEXT                    -- 记录 D1 备份快照路径
);

-- 同步条目：逐条结果（幂等键 item_id）
CREATE TABLE IF NOT EXISTS lifeos_sync_item (
  item_id      TEXT PRIMARY KEY,            -- <run_id>:<entity_type>:<entity_id>
  run_id       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  action       TEXT NOT NULL,               -- insert/update/skip/conflict/fail/needs_review/blocked/tombstone
  content_hash TEXT,
  prev_hash    TEXT,
  detail       TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_sync_item_run ON lifeos_sync_item (run_id, action);

-- KV 派生快照：哪个 key 基于哪些 D1 行生成
CREATE TABLE IF NOT EXISTS lifeos_kv_snapshot (
  kv_key           TEXT PRIMARY KEY,
  generated_at     TEXT NOT NULL,
  source_query     TEXT,
  source_row_count INTEGER,
  content_hash     TEXT NOT NULL,
  ttl_hint         INTEGER,
  stale            INTEGER NOT NULL DEFAULT 0
);
