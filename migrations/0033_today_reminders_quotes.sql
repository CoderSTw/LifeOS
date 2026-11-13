-- 0033: 今日待办 + 今日一句
-- 只存一次性待办；不做通知、不做重复、不显示逾期。
-- 今日一句按北京日期轮换；句子可后续追加。

CREATE TABLE IF NOT EXISTS lifeos_reminder (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  due_time TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  source_inbox_id TEXT,
  raw_text TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_lifeos_reminder_due
  ON lifeos_reminder(due_date, status);
CREATE INDEX IF NOT EXISTS idx_lifeos_reminder_title
  ON lifeos_reminder(status, title);

CREATE TABLE IF NOT EXISTS lifeos_quote (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  text TEXT NOT NULL,
  source TEXT,
  tags TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_lifeos_quote_text ON lifeos_quote(text);

INSERT OR IGNORE INTO lifeos_quote (text, source, tags, enabled, created_at)
VALUES ('少抽一根，也是赢。', '自订', '戒烟', 1, datetime('now'));

INSERT OR IGNORE INTO lifeos_quote (text, source, tags, enabled, created_at)
VALUES ('今天少喝一杯，明天清醒一点。', '自订', '戒酒', 1, datetime('now'));
