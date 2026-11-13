-- 0018 · Cron 运行心跳（2026-11-02，全量档案建设计划 §8.4）
-- 目的：让"定时任务是否真的在跑、跑了什么、成功还是失败"有可查询的证据，
--       而不是靠部署配置推断。只新增表，不改任何既有数据。

CREATE TABLE IF NOT EXISTS lifeos_cron_run (
  run_id        TEXT PRIMARY KEY,          -- cron_<触发时间>_<cron>
  cron          TEXT NOT NULL,             -- 触发表达式，如 */10 * * * *
  scheduled_for TEXT NOT NULL,             -- Cloudflare 给的计划时间
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  ok            INTEGER NOT NULL DEFAULT 0,
  cache_rebuilt   INTEGER NOT NULL DEFAULT 0,
  cache_pending   INTEGER NOT NULL DEFAULT 0,
  inbox_picked    INTEGER NOT NULL DEFAULT 0,
  inbox_done      INTEGER NOT NULL DEFAULT 0,
  inbox_failed    INTEGER NOT NULL DEFAULT 0,
  auth_log_purged INTEGER NOT NULL DEFAULT 0,
  error         TEXT,                      -- 失败原因（成功为 NULL）
  cursor        TEXT,                      -- 本次处理到的最后一个游标/位置
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cron_run_started ON lifeos_cron_run(started_at DESC);
