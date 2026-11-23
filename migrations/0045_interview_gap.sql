-- 0045：P3 主动访谈——lifeos_gap 升级为访谈队列（Owner 已认可的"加列复用"路线，
-- 不新建 interview_tasks：P1-5 已拍板同类实体走逻辑视图，一套缺口一个入口）。
-- status 语义扩展为访谈状态机：candidate→pending→shown→answered/skipped/deferred/dismissed
--（历史值 pending/answered/dismissed 原样兼容，skipped 是"跳过后再问"、dismissed 是"别再问"）。
-- 每次只展示一个问题：next_ask_at 到期 + 每天最多 1 问（KV 日锁 dq:interview:day）+
-- 连续跳过降优先级（skip_count 进 priority 衰减）+ 可暂停（snooze_until）。
ALTER TABLE lifeos_gap ADD COLUMN source_kind TEXT NOT NULL DEFAULT 'goal'; -- timeline/event/relation/decision/cognition/goal
ALTER TABLE lifeos_gap ADD COLUMN priority REAL NOT NULL DEFAULT 0;          -- 四因子乘积，生成/刷新时重算
ALTER TABLE lifeos_gap ADD COLUMN last_shown_at TEXT;                        -- 最近一次展示时间
ALTER TABLE lifeos_gap ADD COLUMN next_ask_at TEXT;                          -- 到期才允许再次展示
ALTER TABLE lifeos_gap ADD COLUMN skip_count INTEGER NOT NULL DEFAULT 0;     -- 连续跳过次数（降权+延后）
ALTER TABLE lifeos_gap ADD COLUMN snooze_until TEXT;                         -- 整体暂停到的时间（可暂停）
CREATE INDEX IF NOT EXISTS idx_gap_ask ON lifeos_gap (status, next_ask_at);
