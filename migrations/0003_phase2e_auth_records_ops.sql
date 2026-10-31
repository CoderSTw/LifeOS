-- LifeOS Cloud Test - Phase 2E migration
-- 只新增三张表，不修改、不删除任何既有表（test_people / test_events 原样保留）。
-- 所有数据均为虚构测试数据。

-- 1) 统一数据模型的规范化记录
CREATE TABLE IF NOT EXISTS test_records (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 2) 跨存储操作日志（幂等 + 补偿状态机）
CREATE TABLE IF NOT EXISTS test_operations (
  operation_id TEXT PRIMARY KEY,
  record_id    TEXT NOT NULL,
  status       TEXT NOT NULL,
  d1_state     TEXT NOT NULL DEFAULT 'none',
  kv_state     TEXT NOT NULL DEFAULT 'none',
  r2_state     TEXT NOT NULL DEFAULT 'none',
  detail       TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_test_operations_record ON test_operations (record_id);

-- 3) 认证审计日志（只记录 token 掩码与结果，绝不记录完整 token）
CREATE TABLE IF NOT EXISTS test_auth_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token_mask TEXT NOT NULL,
  role       TEXT,
  action     TEXT NOT NULL,
  path       TEXT NOT NULL,
  method     TEXT NOT NULL,
  result     TEXT NOT NULL,
  created_at TEXT NOT NULL
);
