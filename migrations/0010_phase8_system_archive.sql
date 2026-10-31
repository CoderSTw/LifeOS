-- ============================================================
-- LifeOS 第三步 · 系统档案接入 + 版本管理 + 任务追溯
--
-- 只新增表与列，不改动任何已有数据行；所有 ALTER 都带默认值，老数据自动兼容。
-- ============================================================

-- ------------------------------------------------------------
-- 1) 文档表扩展：区分人生档案 / 系统档案，标记存储位置与解析状态
-- ------------------------------------------------------------
ALTER TABLE lifeos_document ADD COLUMN doc_kind TEXT NOT NULL DEFAULT 'human';
ALTER TABLE lifeos_document ADD COLUMN storage_location TEXT NOT NULL DEFAULT 'cloud_d1';
ALTER TABLE lifeos_document ADD COLUMN is_external INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lifeos_document ADD COLUMN parsed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lifeos_document ADD COLUMN parse_result_path TEXT;
ALTER TABLE lifeos_document ADD COLUMN current_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lifeos_document ADD COLUMN source_kind TEXT;

CREATE INDEX IF NOT EXISTS idx_lifeos_doc_kind ON lifeos_document (doc_kind);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_storage ON lifeos_document (storage_location);

-- ------------------------------------------------------------
-- 2) 文档版本：每次正文变更留一份快照，历史版本永不被覆盖
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lifeos_document_version (
  version_id    TEXT PRIMARY KEY,          -- <doc_id>:v<N>
  doc_id        TEXT NOT NULL,
  version       INTEGER NOT NULL,
  path          TEXT,
  title         TEXT,
  body_md       TEXT,
  sha256        TEXT NOT NULL,
  bytes         INTEGER,
  change_type   TEXT NOT NULL DEFAULT 'create',   -- create|update|restore
  change_reason TEXT,
  changed_by    TEXT,                      -- 客户端 / Agent 标识
  task_id       TEXT,
  created_at    TEXT NOT NULL,
  UNIQUE (doc_id, version)
);
CREATE INDEX IF NOT EXISTS idx_lifeos_docver_doc ON lifeos_document_version (doc_id, version);

-- ------------------------------------------------------------
-- 3) 任务记录：每次 Agent / 人工操作留痕，可从档案反查任务
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lifeos_task (
  task_id      TEXT PRIMARY KEY,           -- TASK-YYYYMMDDTHHMMSSZ-XXXX
  name         TEXT NOT NULL,
  goal         TEXT,
  source       TEXT,                       -- user_instruction | cron | client
  client       TEXT,                       -- 发起客户端（iPhone/Mac/WorkBuddy/…）
  agent        TEXT,                       -- 执行者（cloud-agent / human / script）
  model        TEXT,                       -- 使用的模型（如有）
  started_at   TEXT,
  finished_at  TEXT,
  status       TEXT NOT NULL DEFAULT 'running',  -- running|completed|failed|partial|needs_review
  scope        TEXT,                       -- 读取的数据范围
  produced     TEXT,                       -- 产出的文件 / 记录
  error        TEXT,
  needs_review INTEGER NOT NULL DEFAULT 0,
  result       TEXT,                       -- 验收结论
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_task_status ON lifeos_task (status, started_at);

-- ------------------------------------------------------------
-- 4) 任务 ↔ 档案变更：双向可查（某档案被哪些任务改过 / 某任务改了哪些档案）
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS lifeos_task_change (
  change_id      TEXT PRIMARY KEY,
  task_id        TEXT NOT NULL,
  entity_type    TEXT NOT NULL,            -- document|event|person|place|conflict|inbox
  entity_id      TEXT NOT NULL,
  action         TEXT NOT NULL,            -- create|update|delete|restore|skip
  before_version TEXT,
  after_version  TEXT,
  detail         TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_taskchg_task ON lifeos_task_change (task_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_taskchg_entity ON lifeos_task_change (entity_type, entity_id);
