-- 0052：P1-1 Queues 异步任务系统——D1 保存任务真相，Queues 只负责传递消息
--
-- 背景（2026-11-24 全阶段实施指令·第二阶段）：
--   Queues 消息保留期只有 24 小时，不能当永久任务数据库；任务状态与执行结果
--   必须始终以 D1 为准。本迁移把现有 system_tasks 升级为「事件驱动任务表」，
--   复用已有表与已有列（不新建平行体系），并与 src/queue.js 的
--   生产端（enqueueTask）/消费端（queue handler）配套。
--
-- 设计口径：
--   1. 幂等：message_id 唯一。Queue 至少一次投递，同一消息重复投递时
--      INSERT OR IGNORE / UNIQUE 冲突即跳过，不会重复执行、不会重复写候选。
--   2. 优先级：数字越小越先跑（0=高，5=低）。旧 Cron 链路仍按 created_at 轮转。
--   3. 暂停/恢复：queue_paused=1 时消费端只读不领（消息 ACK 丢弃前先查此开关；
--      暂停开关同时用于免费额度保护：日发/日消费超限即熔断暂停并告警）。
--   4. 重试与 DLQ：Cloudflare 侧 max_retries=3、retry_delay=60s、DLQ=lifeos-jobs-dlq；
--      D1 这边用 attempts 记账，attempts>=1 且最终失败标 failed 并把 error 存进 result。
--   5. 任务类型（task_type 列，与 type 列并存，type 保留旧值不破坏旧链路）：
--      doc_ingest（首个试点：新档案解析）/ doc_dedupe / doc_digest /
--      candidate_generate / entity_extract / contradiction_check（后续分批迁移）。

-- ---- system_tasks 扩展列（全部可空，旧链路零影响） ----
ALTER TABLE system_tasks ADD COLUMN task_type TEXT;               -- 队列任务类型（新链路）
ALTER TABLE system_tasks ADD COLUMN priority  INTEGER NOT NULL DEFAULT 3; -- 0-5，越小越先执行
ALTER TABLE system_tasks ADD COLUMN attempts  INTEGER NOT NULL DEFAULT 0; -- 消费端每领一次 +1
ALTER TABLE system_tasks ADD COLUMN message_id TEXT;              -- 最近一次消费的消息 id（幂等键）
ALTER TABLE system_tasks ADD COLUMN last_error TEXT;              -- 最近一次失败原因（截断 500）

-- message_id 只给非空值建唯一约束：SQLite 的 UNIQUE 允许多个 NULL，
-- 旧行（无 message_id）不受影响，新链路每行带唯一消息 id 防重复消费。
CREATE UNIQUE INDEX IF NOT EXISTS uq_tasks_message_id ON system_tasks (message_id) WHERE message_id IS NOT NULL;
-- 消费端领取与面板按 task_type+status 查询；积压监控按 status+priority 排序。
CREATE INDEX IF NOT EXISTS idx_tasks_type_status ON system_tasks (task_type, status, id);
CREATE INDEX IF NOT EXISTS idx_tasks_backlog ON system_tasks (status, priority, created_at);

-- ---- 队列日账（免费额度保护：Queues 免费 10,000 操作/天 ≈ 3,300 任务/天） ----
-- day 为北京日期。sent=已发（produce 计 1 操作），consumed=已消费（consume 计 1 操作），
-- failed=进重试的次数，dlq=进死信的次数。消费端在额度刹车里读这张表。
CREATE TABLE IF NOT EXISTS lifeos_queue_ledger (
  day        TEXT PRIMARY KEY,            -- YYYY-MM-DD（北京）
  sent       INTEGER NOT NULL DEFAULT 0,
  consumed   INTEGER NOT NULL DEFAULT 0,
  failed     INTEGER NOT NULL DEFAULT 0,
  dlq        INTEGER NOT NULL DEFAULT 0,
  paused     INTEGER NOT NULL DEFAULT 0,  -- 1=额度熔断暂停消费（自动恢复：次日 00:00 后首轮）
  updated_at TEXT NOT NULL
);
