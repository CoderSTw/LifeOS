-- 0049：P5-A 备份心跳表（可观测性第 2 条阈值的数据源）
-- 本地备份脚本 backup_full.mjs 成功后上报一条；Workers 只读判定"备份是否超 24h"。
-- 只 INSERT 不 UPDATE 不 DELETE——心跳历史本身就是备份连续性的证据链。
CREATE TABLE IF NOT EXISTS lifeos_backup_heartbeat (
  id          TEXT PRIMARY KEY,      -- "BH-<ts>"
  backup_id   TEXT,                  -- 备份目录名（北京时戳）
  ok          INTEGER NOT NULL DEFAULT 1,  -- 本次备份成功与否
  sql_bytes   INTEGER,
  sql_sha256  TEXT,
  documents   INTEGER,               -- 导出文档数（与 manifest 一致）
  error       TEXT,                  -- 失败原因（成功为 NULL）
  finished_at TEXT NOT NULL          -- ISO8601 UTC
);
CREATE INDEX IF NOT EXISTS idx_bhb_finished ON lifeos_backup_heartbeat (finished_at DESC);
