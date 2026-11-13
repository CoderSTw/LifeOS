-- LifeOS Cloud Test - Phase 2D migration
-- 只创建新表 test_events，不触碰 Phase 2C 的 test_people 及其数据。
-- 所有数据均为虚构测试数据。

CREATE TABLE IF NOT EXISTS test_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_name TEXT NOT NULL,
  event_type TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
