-- 0044：影子测试（P2-B）新旧双管线对比结果表
-- 用途：夜间低峰 01:00-05:00 独立队列（每 30 分钟一班），在同一份语料上并行跑
--       「旧管线」（P1-9 之前：4 行旧提示词 + 旧四条 junkVerdict，无质量闸口）与
--       「新管线」（生产现行提示词 + junk-rules 全量闸口），量化质量修复的净收益与回归风险。
-- 铁律：本表是**只读对比台账**。影子产出绝不写进生产档案
--       （pinned_proposal / lifeos_person / lifeos_event / documents 一律不碰）；
--       真实流量不双跑（Owner 拍板：只回放历史语料，freeOnly 硬口径，KV 封顶 dq:shadow 80 次/天）。
CREATE TABLE IF NOT EXISTS lifeos_shadow_run (
  id            TEXT PRIMARY KEY,           -- "SH-<day>-<时间戳>"
  day           TEXT NOT NULL,              -- 北京时间 YYYY-MM-DD
  fact_doc      TEXT,                       -- 事实链回放的语料文档 id
  narr_doc      TEXT,                       -- 叙事链回放的语料文档 id
  fact_old_raw  INTEGER NOT NULL DEFAULT 0, -- 旧提示词模型返回原始条数
  fact_new_raw  INTEGER NOT NULL DEFAULT 0, -- 新提示词模型返回原始条数
  fact_old_kept INTEGER NOT NULL DEFAULT 0, -- 旧管线（旧提示词+旧四条闸口）产出条数
  fact_new_kept INTEGER NOT NULL DEFAULT 0, -- 新管线（生产提示词+全量闸口）产出条数
  narr_old_kept INTEGER NOT NULL DEFAULT 0, -- 叙事链：旧闸口（仅 quote 溯源）通过条数
  narr_new_kept INTEGER NOT NULL DEFAULT 0, -- 叙事链：新闸口（verifyNarrativeItems）通过条数
  caught        INTEGER NOT NULL DEFAULT 0, -- 旧放行、新拦截的条数合计（净拦截=收益，含待复核误杀）
  suspect       INTEGER NOT NULL DEFAULT 0, -- caught 里疑似真事实的（含日期/人名样 token，需人工抽查）
  samples_json  TEXT,                       -- 被拦截条的 value/title 样本（≤8 条），供 Owner 人工核对误杀
  calls         INTEGER NOT NULL DEFAULT 0, -- 本次影子消耗模型调用次数（计入 dq:shadow 封顶）
  status        TEXT NOT NULL DEFAULT 'ok', -- ok / model_fail / capped / no_corpus
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shadow_day ON lifeos_shadow_run (day);
