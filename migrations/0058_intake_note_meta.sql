-- 随手记摘要与自由关键词（2026-11-30）
-- 云端识别时顺手产出，不额外调模型；写进 md 块头，人能看懂、机器能检索。
ALTER TABLE mobile_intake_items ADD COLUMN summary TEXT NOT NULL DEFAULT '';
ALTER TABLE mobile_intake_items ADD COLUMN keywords TEXT NOT NULL DEFAULT '';
