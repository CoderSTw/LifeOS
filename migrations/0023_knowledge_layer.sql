-- 0023 知识层：两个时间 / 一页小抄 / 确认卡 / 更正留痕 / 洞察卡
-- 设计原则：documents 是唯一真相；以下各表都是可丢弃重建的派生层。

-- 事件发生时间 vs 记录写入时间：必须在写入时分开，事后无法补救。
-- "青岛买房"幻觉的根因就是补录日 2023-09-14 被读成了购房日。
ALTER TABLE documents ADD COLUMN occurred_at TEXT;
ALTER TABLE documents ADD COLUMN recorded_at TEXT;

-- 一页小抄：人工钉住的、优先级最高的事实。auto 抽取永远压不过它。
CREATE TABLE IF NOT EXISTS pinned_facts (
  fact_key     TEXT PRIMARY KEY,
  value        TEXT NOT NULL,
  source       TEXT,
  confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
  active       INTEGER NOT NULL DEFAULT 1
);

-- 确认卡：先给原话、再给 AI 的猜测；人点头才进小抄。
CREATE TABLE IF NOT EXISTS confirm_cards (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL DEFAULT 'conflict',
  original_text TEXT NOT NULL,
  ai_claim      TEXT,
  context_text  TEXT,
  doc_id        TEXT,
  doc_path      TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',
  decided_at    TEXT,
  user_edit     TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_confirm_status ON confirm_cards(status, created_at);

-- 更正留痕：可以改，但不能"改掉"。旧字保留可展开，注明改动时间。
CREATE TABLE IF NOT EXISTS doc_corrections (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     TEXT NOT NULL,
  old_text   TEXT NOT NULL,
  new_text   TEXT NOT NULL,
  edited_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_corr_doc ON doc_corrections(doc_id, id);

-- 洞察卡：一个生成器出多种卡片，预计算，问的时候直接读。
CREATE TABLE IF NOT EXISTS insight_cards (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  evidence   TEXT,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_insight_kind ON insight_cards(kind, created_at);
