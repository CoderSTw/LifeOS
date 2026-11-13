-- 0034: 记录四类（往事 / 当下 / 妙想 / 待办）与候选事实
-- 只加列/表，不改旧数据。旧记录 record_kind 为空，按原逻辑处理。

ALTER TABLE lifeos_inbox ADD COLUMN record_kind TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN record_date TEXT;

ALTER TABLE confirm_cards ADD COLUMN source_inbox_id TEXT;
CREATE INDEX IF NOT EXISTS idx_confirm_cards_source
  ON confirm_cards(source_inbox_id);

CREATE TABLE IF NOT EXISTS lifeos_idea (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  record_date TEXT,
  source_inbox_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_idea_date ON lifeos_idea(record_date, created_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_idea_source ON lifeos_idea(source_inbox_id);

CREATE TABLE IF NOT EXISTS lifeos_observation (
  id TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  record_date TEXT,
  source_inbox_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_observation_date ON lifeos_observation(record_date, created_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_observation_source ON lifeos_observation(source_inbox_id);
