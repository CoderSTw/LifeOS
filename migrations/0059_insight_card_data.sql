-- 2026-12-01 本周对照卡重做：卡片生成时同步落结构化数据，
-- 前端按数据渲染精美卡片（主指标大字 + 环比色块 + 小格网格），不再摊一坨纯文本。
-- 旧行 data_json 为 NULL，前端自动回退旧 body 文本渲染，不炸。
ALTER TABLE insight_cards ADD COLUMN data_json TEXT;
