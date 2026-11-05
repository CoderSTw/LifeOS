-- ============================================================
-- 0021 · 算力悬赏池（Task Engine）表结构升级
--
-- 目标：让 system_tasks 能承载"云端派单 → 本地算力接单 → 交差"的完整闭环。
-- 原则：只 ALTER 新增列与索引，不修改、不删除任何既有列与数据。
--
-- 既有 system_tasks 结构（建表于 0010 阶段）：
--   id, type, level, title, description, status, created_at
--
-- 注意：created_at 已经存在（TEXT NOT NULL DEFAULT (datetime('now'))），
--       语义已满足需求，因此本次**不重复添加**——重复 ADD COLUMN 会直接
--       报 "duplicate column name: created_at" 导致整个迁移中断。
-- ============================================================

-- 1) 交给本地处理的核心数据（JSON 字符串，不是裸文本）
--    约定：存"要做什么 + 输入文件路径"，不存文件正文本身。
ALTER TABLE system_tasks ADD COLUMN payload TEXT;

-- 2) 本地交差写回的产出（字符串；建议将来统一为 JSON 字符串）
ALTER TABLE system_tasks ADD COLUMN result TEXT;

-- 3) 接单设备名，如 "Windows-Office" / "Mac-Home"
ALTER TABLE system_tasks ADD COLUMN claimed_by TEXT;

-- 4) 领取时间（UTC，datetime('now')）
ALTER TABLE system_tasks ADD COLUMN claimed_at TEXT;

-- 5) 超时时间 = 领取时间 + 2 小时；仅 processing 状态有值
--    超时后由 poll 开头的回收语句置为 failed（见 docs/Task_Engine_Design.md §2.4）
ALTER TABLE system_tasks ADD COLUMN expires_at TEXT;

-- 6) poll 的子查询按 (status, created_at) 取最早的一条 pending
CREATE INDEX IF NOT EXISTS idx_system_tasks_poll
  ON system_tasks (status, created_at);

-- 7) 观测：某台设备还有几个在跑 / 哪台设备超时最多
CREATE INDEX IF NOT EXISTS idx_system_tasks_claimed
  ON system_tasks (claimed_by, status);
