-- ============================================================
-- LifeOS V5 第 1 步 · AI 调用用量与成本记录
--
-- 只新增表与索引，不改任何既有表、不动任何既有数据。
-- 设计约束：本表只存元数据，绝不存提示词、回答原文或个人档案内容。
-- ============================================================

CREATE TABLE IF NOT EXISTS lifeos_ai_usage (
  id                 TEXT PRIMARY KEY,
  -- 调用时间（ISO8601 UTC）
  ts                 TEXT NOT NULL,
  -- 提供商：workersai / deepseek / groq / openrouter ...
  provider           TEXT NOT NULL,
  -- 实际使用的模型 ID（以响应里的 model 为准，缺失则记请求值）
  model              TEXT NOT NULL,
  -- 任务类型：light / deep / classify
  task               TEXT NOT NULL,
  -- 是否成功
  ok                 INTEGER NOT NULL DEFAULT 0,
  http_status        INTEGER,
  -- 失败分类：timeout / rate_limited / auth / provider_error / empty_response /
  --          ai_not_configured / key_not_configured / binding_missing / network_error
  error_code         TEXT,
  -- Token：拿不到就留 NULL，不估算冒充真实值
  prompt_tokens      INTEGER,
  completion_tokens  INTEGER,
  cache_hit_tokens   INTEGER,
  cache_miss_tokens  INTEGER,
  -- api=供应商返回；estimated=本地估算；unavailable=拿不到
  token_source       TEXT NOT NULL DEFAULT 'unavailable',
  -- 是否免费模型（免费模型永远记 0 成本，不冒充付费）
  free               INTEGER NOT NULL DEFAULT 0,
  cost_usd           REAL NOT NULL DEFAULT 0,
  cost_cny           REAL NOT NULL DEFAULT 0,
  -- api_usage=按 usage 实算；estimated=按字符估算；free=零成本；not_called=未真正发出；unknown=拿不到依据
  cost_basis         TEXT NOT NULL DEFAULT 'unknown',
  -- 是否由免费池兜底到付费池
  fell_back          INTEGER NOT NULL DEFAULT 0,
  attempts           INTEGER NOT NULL DEFAULT 1,
  latency_ms         INTEGER
);

CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_ts ON lifeos_ai_usage (ts);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_provider ON lifeos_ai_usage (provider, ts);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_day ON lifeos_ai_usage (substr(ts, 1, 10));
