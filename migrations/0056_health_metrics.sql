-- 0056：体检指标结构化事实层（2026-11-27）
--
-- 背景：
--   Owner 上传 2022–2026 体检报告（自己转 md、文件名带「体检报告」、同一家医院），
--   要的是「2025 尿酸多少」「今年和去年尿酸对比」这类**数值直答**，不是看板、不是让
--   模型从全文片段里猜数字。全文原文仍留在 documents（L1 不可改），本表是从原文
--   抽取出来的 L2 观察事实——一行一个指标，供代码精确查表、算差值。
--
-- 红线：
--   · 原文不可改：本表只由抽取器写，不改 documents.content；source_snippet 保留原文片段，
--     抽错了保留片段 + 一键改（走 metrics/correct），不进确认卡。
--   · 模型只抽取不算数：差值、百分比、趋势全部由代码算，模型不碰数字运算。
--   · 同一指标多次（复查）都留：不设 (doc_id,metric_key) 唯一约束，用 row_key 做幂等键；
--     问答取最新（year DESC, observed_at DESC, id DESC）。
--   · metric_key 是归一 key（尿酸/UA/血尿酸 → uric_acid），metric_label 保留原文写法。
--   · D1 额度：查询走 (metric_key, year) 索引只读几行，绝不 SUM(LENGTH(content))。

CREATE TABLE IF NOT EXISTS health_metrics (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  row_key         TEXT NOT NULL UNIQUE,        -- doc_id + ':' + 序号，抽取重放幂等
  doc_id          TEXT NOT NULL,               -- 来源报告 documents.doc_id
  title           TEXT,                        -- 来源报告标题
  year            INTEGER NOT NULL,            -- 体检年份（2025/2026），从报告日期抽
  observed_at     TEXT,                        -- 报告上的检查日期（能抽到才填）
  metric_key      TEXT NOT NULL,               -- 归一 key：uric_acid / fasting_glucose
  metric_label    TEXT NOT NULL,               -- 原文写法：尿酸 / GLU
  value           REAL NOT NULL,               -- 数值（代码算差值用）
  unit            TEXT,                        -- μmol/L / mmol/L
  ref_low         REAL,                        -- 参考区间下限（同一家医院，可留）
  ref_high        REAL,                        -- 参考区间上限
  flag            TEXT,                        -- 报告自带标记：↑ ↓ H L N（保留，不重新判）
  source_snippet  TEXT,                        -- 原文片段（可溯源、可一键改时对照）
  confidence      REAL DEFAULT 1,              -- 抽取置信：规则 1 / 模型 0.9 / 人工确认 1
  source_kind     TEXT DEFAULT 'model',        -- model / rule / manual
  layer           TEXT DEFAULT 'L2',           -- 事实层：L2 观察事实
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hm_lookup ON health_metrics(metric_key, year);
CREATE INDEX IF NOT EXISTS idx_hm_doc ON health_metrics(doc_id);
CREATE INDEX IF NOT EXISTS idx_hm_year ON health_metrics(year);
