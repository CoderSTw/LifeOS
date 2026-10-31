-- ============================================================
-- LifeOS 第三步收尾 · 任务追溯字段补齐
--
-- 只新增列与索引，不改已有数据。
-- ============================================================

-- 任务类型与 Inbox 关联（Agent 逐条整理时用）
ALTER TABLE lifeos_task ADD COLUMN task_type TEXT;
ALTER TABLE lifeos_task ADD COLUMN source_inbox_id TEXT;
ALTER TABLE lifeos_task ADD COLUMN input_reference TEXT;
ALTER TABLE lifeos_task ADD COLUMN output_reference TEXT;
ALTER TABLE lifeos_task ADD COLUMN result_summary TEXT;

CREATE INDEX IF NOT EXISTS idx_lifeos_task_inbox ON lifeos_task (source_inbox_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_task_type ON lifeos_task (task_type, started_at);

-- 变更摘要（与既有 detail 并存：detail 保留原始描述，change_summary 存一句话摘要）
ALTER TABLE lifeos_task_change ADD COLUMN change_summary TEXT;
