-- ============================================================
-- 0022 · 模型调用日志字段
--
-- 目的：/api/ai-chat 每次调用都要留下"用了哪个模型、耗时多久"。
--   model_used 列已存在（存模型名），本次补耗时与提供商。
-- 原则：只 ALTER 新增列，不动既有数据。
-- ============================================================

-- 本次调用总耗时（毫秒，含降级重试的全部尝试）
ALTER TABLE chat_logs ADD COLUMN elapsed_ms INTEGER;

-- 最终成功的那家提供商（zhipu / siliconflow / groq / deepseek）
ALTER TABLE chat_logs ADD COLUMN provider TEXT;
