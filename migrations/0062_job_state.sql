-- 0062: 任务状态汇总表（2026-12-04 · D1 额度治理 P0）
--
-- 问题：glance / observability / daily-batch 三个模块共 7 条查询反复扫
--       lifeos_daily_job。这张表 20 天 25,340 行，但 day / job 上都没有索引，
--       每次查都读 2.5 万行（等于全表）。实测 7 条合计 359 万行/24h，占全部读取 65%。
--
-- 做法：每个任务一行汇总，写入 lifeos_daily_job 时由触发器顺手更新这一行。
--       读侧从「扫两万行」变成「读 14 行」。
--
-- 口径：
--   - day 是北京时间日（与 lifeos_daily_job.day 一致），跨天时当日计数清零；
--   - last1/2/3 是最近三次**非 skipped** 的状态（新→旧），用于连续失败告警。
--     skipped 不算一次"执行"，原来的 SQL 把 skipped 也算进去，导致最近三次几乎
--     永远是 skipped，"连续失败 3 次"实际上从未触发过——这里顺手修正。
--   - last_ok_day 跨天保留，是历史上最后一次成功日。

CREATE TABLE IF NOT EXISTS lifeos_job_state (
  job           TEXT PRIMARY KEY,
  day           TEXT NOT NULL,
  last_status   TEXT NOT NULL DEFAULT '',
  last_started  TEXT NOT NULL DEFAULT '',
  last1         TEXT NOT NULL DEFAULT '',
  last2         TEXT NOT NULL DEFAULT '',
  last3         TEXT NOT NULL DEFAULT '',
  last_ok_day   TEXT NOT NULL DEFAULT '',
  runs          INTEGER NOT NULL DEFAULT 0,   -- 当日总记录数
  skipped       INTEGER NOT NULL DEFAULT 0,   -- 当日 skipped 数
  ok_runs       INTEGER NOT NULL DEFAULT 0,   -- ok/partial
  ok_plus_done  INTEGER NOT NULL DEFAULT 0,   -- ok/partial/done
  errors        INTEGER NOT NULL DEFAULT 0,
  calls         INTEGER NOT NULL DEFAULT 0,
  rows_written  INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL DEFAULT ''
);

CREATE TRIGGER IF NOT EXISTS trg_lifeos_job_state AFTER INSERT ON lifeos_daily_job
BEGIN
  INSERT INTO lifeos_job_state
    (job, day, last_status, last_started, last1, last2, last3, last_ok_day,
     runs, skipped, ok_runs, ok_plus_done, errors, calls, rows_written, updated_at)
  VALUES
    (NEW.job, NEW.day, NEW.status, NEW.started_at,
     CASE WHEN NEW.status='skipped' THEN '' ELSE NEW.status END, '', '',
     CASE WHEN NEW.status IN ('ok','partial','done') THEN NEW.day ELSE '' END,
     1,
     CASE WHEN NEW.status='skipped' THEN 1 ELSE 0 END,
     CASE WHEN NEW.status IN ('ok','partial') THEN 1 ELSE 0 END,
     CASE WHEN NEW.status IN ('ok','partial','done') THEN 1 ELSE 0 END,
     CASE WHEN NEW.status='error' THEN 1 ELSE 0 END,
     COALESCE(NEW.calls,0), COALESCE(NEW.rows_written,0), NEW.created_at)
  ON CONFLICT(job) DO UPDATE SET
    day = CASE WHEN lifeos_job_state.day = NEW.day THEN lifeos_job_state.day ELSE NEW.day END,
    last_status = NEW.status,
    last_started = NEW.started_at,
    last1 = CASE WHEN NEW.status='skipped' THEN lifeos_job_state.last1 ELSE NEW.status END,
    last2 = CASE WHEN NEW.status='skipped' THEN lifeos_job_state.last2 ELSE lifeos_job_state.last1 END,
    last3 = CASE WHEN NEW.status='skipped' THEN lifeos_job_state.last3 ELSE lifeos_job_state.last2 END,
    last_ok_day = CASE WHEN NEW.status IN ('ok','partial','done') THEN NEW.day ELSE lifeos_job_state.last_ok_day END,
    runs = CASE WHEN lifeos_job_state.day = NEW.day THEN lifeos_job_state.runs + 1 ELSE 1 END,
    skipped = CASE WHEN lifeos_job_state.day = NEW.day
                   THEN lifeos_job_state.skipped + (NEW.status='skipped')
                   ELSE (NEW.status='skipped') END,
    ok_runs = CASE WHEN lifeos_job_state.day = NEW.day
                   THEN lifeos_job_state.ok_runs + (NEW.status IN ('ok','partial'))
                   ELSE (NEW.status IN ('ok','partial')) END,
    ok_plus_done = CASE WHEN lifeos_job_state.day = NEW.day
                   THEN lifeos_job_state.ok_plus_done + (NEW.status IN ('ok','partial','done'))
                   ELSE (NEW.status IN ('ok','partial','done')) END,
    errors = CASE WHEN lifeos_job_state.day = NEW.day
                  THEN lifeos_job_state.errors + (NEW.status='error')
                  ELSE (NEW.status='error') END,
    calls = CASE WHEN lifeos_job_state.day = NEW.day
                 THEN lifeos_job_state.calls + COALESCE(NEW.calls,0)
                 ELSE COALESCE(NEW.calls,0) END,
    rows_written = CASE WHEN lifeos_job_state.day = NEW.day
                        THEN lifeos_job_state.rows_written + COALESCE(NEW.rows_written,0)
                        ELSE COALESCE(NEW.rows_written,0) END,
    updated_at = NEW.created_at;
END;

-- 历史行回填：只补 last1/2/3 和 last_ok_day；当日计数由下面的 UPDATE 补。
-- 之后新行由触发器维护，不再需要回填。
INSERT INTO lifeos_job_state
  (job, day, last_status, last_started, last1, last2, last3, last_ok_day,
   runs, skipped, ok_runs, ok_plus_done, errors, calls, rows_written, updated_at)
WITH ranked AS (
  SELECT job, status, day, started_at,
         ROW_NUMBER() OVER (PARTITION BY job ORDER BY started_at DESC) AS rn
  FROM lifeos_daily_job
)
SELECT job, date('now','+8 hours'),
  MAX(CASE WHEN rn=1 AND status<>'skipped' THEN status ELSE '' END),
  MAX(CASE WHEN rn=1 THEN started_at ELSE '' END),
  MAX(CASE WHEN rn=1 AND status<>'skipped' THEN status ELSE '' END),
  MAX(CASE WHEN rn=2 AND status<>'skipped' THEN status ELSE '' END),
  MAX(CASE WHEN rn=3 AND status<>'skipped' THEN status ELSE '' END),
  MAX(CASE WHEN status IN ('ok','partial','done') THEN day ELSE '' END),
  0,0,0,0,0,0,0,''
FROM ranked GROUP BY job
ON CONFLICT(job) DO NOTHING;

-- 当日计数回填（北京时间当天）。一次性成本，之后由触发器维护。
UPDATE lifeos_job_state SET
  runs = (SELECT COUNT(*) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours')),
  skipped = (SELECT COUNT(*) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours') AND d.status='skipped'),
  ok_runs = (SELECT COUNT(*) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours') AND d.status IN ('ok','partial')),
  ok_plus_done = (SELECT COUNT(*) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours') AND d.status IN ('ok','partial','done')),
  errors = (SELECT COUNT(*) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours') AND d.status='error'),
  calls = (SELECT COALESCE(SUM(d.calls),0) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours')),
  rows_written = (SELECT COALESCE(SUM(d.rows_written),0) FROM lifeos_daily_job d WHERE d.job=lifeos_job_state.job AND d.day=date('now','+8 hours'));
