-- 0063: 读侧热路径补索引（2026-12-04 · D1 调用分析 P1）
--
-- 这几条不是"扫整表"级别的大头（P0 已用汇总表解决），但调用次数高，
-- 每次都多扫几百上千行。加索引后只走需要的那一段。
-- 索引是**一次性写入**，之后每次查询少读很多行；写多读少，净收益为正。

-- 任务流水剩余查询：24h 失败率按 started_at 过滤，明细按 day 取
CREATE INDEX IF NOT EXISTS idx_daily_job_started ON lifeos_daily_job(started_at);
CREATE INDEX IF NOT EXISTS idx_daily_job_day_started ON lifeos_daily_job(day, started_at);

-- 每天汇总按 category='综合' 取文档
CREATE INDEX IF NOT EXISTS idx_documents_category_deleted ON documents(category, deleted_at);

-- 待确认卡片：按状态 + 时间取
CREATE INDEX IF NOT EXISTS idx_pinned_proposal_status_created ON pinned_proposal(status, created_at);

-- 今天汇总里读「最近一次 10 分钟任务」
CREATE INDEX IF NOT EXISTS idx_cron_run_cron_scheduled ON lifeos_cron_run(cron, scheduled_for);
