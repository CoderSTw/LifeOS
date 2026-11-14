-- 0035: 每日免费额度批处理的可观测记录
-- 每天用免费模型跑一轮「加强判断/识别」的派生任务，把每次执行写进这张表，
-- 好让「每日额度」页能回答两个问题：今天榨了多少额度、跑了哪些任务。
-- 只记录调用元数据与派生摘要，不存提示词原文、不存档案正文、不含任何凭据。

CREATE TABLE IF NOT EXISTS lifeos_daily_job (
  job_id TEXT PRIMARY KEY,
  day TEXT NOT NULL,               -- 北京时间 YYYY-MM-DD
  job TEXT NOT NULL,               -- insights / record_extract / intent_hardening / doc_digest
  status TEXT NOT NULL,            -- ok / partial / skipped / error
  calls INTEGER NOT NULL DEFAULT 0,        -- 这一步实际打了几次模型
  rows_written INTEGER NOT NULL DEFAULT 0, -- 这一步写了几条派生数据
  detail TEXT,                     -- 结构化小摘要（JSON 字符串）
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_daily_job_day ON lifeos_daily_job(day, started_at);
