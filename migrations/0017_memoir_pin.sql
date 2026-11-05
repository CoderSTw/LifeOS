-- 0017 · 核心档案置顶（2026-11-02，1102 任务书 §2.3 / §8.2）
-- 目的：两份核心回忆录必须在云端档案库最上层、相邻、固定顺序展示，
--       不再依赖 updated_at（否则任何一次改写顺序都会把它们冲走）。
-- 说明：只新增可空列 + 索引，不动任何既有数据；pin_rank 为 NULL 即未置顶。

ALTER TABLE lifeos_document ADD COLUMN pin_rank INTEGER;

CREATE INDEX IF NOT EXISTS idx_lifeos_document_pin
  ON lifeos_document(pin_rank, updated_at DESC);
