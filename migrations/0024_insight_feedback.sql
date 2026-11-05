-- 0024 每周洞察的反馈与推送节流
ALTER TABLE insight_cards ADD COLUMN feedback TEXT;
ALTER TABLE insight_cards ADD COLUMN shown_at TEXT;
