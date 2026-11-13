-- ============================================================
-- LifeOS Phase 6 · 统一记录入口 Inbox
--
-- 目标：任何设备（iPhone 快捷指令 / Mac Agent / 其他 AI）都能把新经历丢进来，
--       云端定时任务再异步整理成 D1 里的正式档案。
--
-- 设计约束：
--   * 原始内容永不被整理结果覆盖（content 只增不改）
--   * 幂等：idempotency_key 唯一，重复提交不产生新记录
--   * 可重试：status + attempts + last_attempt_at
--   * 与现有表完全兼容，不修改任何已有表
-- ============================================================

CREATE TABLE IF NOT EXISTS lifeos_inbox (
  inbox_id           TEXT PRIMARY KEY,
  -- 原始内容：提交时的原样文本，永不覆盖
  content            TEXT NOT NULL,
  -- 调用方附带的整理文本（可选，同样不覆盖 content）
  ai_summary         TEXT,
  -- 来源平台：DeepSeek / ChatGPT / iPhone快捷指令 / Mac Agent / manual …
  source_platform    TEXT,
  -- 调用方声明的发生时间（可选）
  client_created_at  TEXT,
  -- 服务端接收时间
  received_at        TEXT NOT NULL,
  -- pending | processing | organized | needs_review | failed | awaiting_ai
  status             TEXT NOT NULL DEFAULT 'pending',
  attempts           INTEGER NOT NULL DEFAULT 0,
  last_attempt_at    TEXT,
  processed_at       TEXT,
  -- 整理结果指向的实体
  linked_entity_type TEXT,
  linked_entity_id   TEXT,
  -- 整理结果原文（JSON），便于回溯 AI 做了什么
  organized_json     TEXT,
  error              TEXT,
  -- 幂等键：客户端可传，缺省由 content+source+created_at 派生
  idempotency_key    TEXT NOT NULL UNIQUE,
  content_hash       TEXT NOT NULL,
  reviewed_by        TEXT,
  reviewed_at        TEXT
);

CREATE INDEX IF NOT EXISTS idx_lifeos_inbox_status ON lifeos_inbox (status, received_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_inbox_received ON lifeos_inbox (received_at);
