-- 0025 人工确认沉淀的结构化索引 + 云端界面配置
CREATE TABLE IF NOT EXISTS fact_index (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  subject      TEXT,
  predicate    TEXT,
  value        TEXT NOT NULL,
  occurred_at  TEXT,
  recorded_at  TEXT,
  doc_id       TEXT,
  evidence     TEXT,
  source       TEXT NOT NULL DEFAULT 'human_confirmed',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_fact_index_subject ON fact_index(subject);
CREATE INDEX IF NOT EXISTS idx_fact_index_date ON fact_index(occurred_at);

CREATE TABLE IF NOT EXISTS ui_config (
  cfg_key    TEXT PRIMARY KEY,
  cfg_value  TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
