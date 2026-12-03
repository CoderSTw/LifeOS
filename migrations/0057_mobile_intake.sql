-- 手机上传入口的轻量状态表（2026-11-29）
-- 铁律：只存状态、指针、类型和短标题；不存照片原图，不存 OCR 大段正文。
-- 正文永远只住 documents 里的 md；本表刷新后用来驱动顶部横幅、批次确认与多端同步。

CREATE TABLE IF NOT EXISTS mobile_intake_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  intake_id TEXT NOT NULL UNIQUE,
  batch_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'file',
  source_kind TEXT NOT NULL DEFAULT 'text',
  content_hash TEXT NOT NULL,
  suggested_type TEXT NOT NULL DEFAULT 'other',
  confirmed_type TEXT,
  status TEXT NOT NULL DEFAULT 'waiting_confirm',
  step_done INTEGER NOT NULL DEFAULT 3,
  step_total INTEGER NOT NULL DEFAULT 3,
  observed_at TEXT NOT NULL,
  pending_doc_id TEXT,
  pending_path TEXT,
  final_doc_id TEXT,
  final_path TEXT,
  error TEXT,
  confirmed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mi_status ON mobile_intake_items(status, created_at);
CREATE INDEX IF NOT EXISTS idx_mi_batch ON mobile_intake_items(batch_id);
CREATE INDEX IF NOT EXISTS idx_mi_hash ON mobile_intake_items(content_hash);
