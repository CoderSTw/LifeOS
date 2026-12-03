-- 0055: P2-3 Agent 长任务执行引擎 · 任务与步骤镜像
-- 为什么单独两张表（不塞进 system_tasks）：
--   system_tasks 是 Queue 的真相（短任务、消息驱动、失败重投）；
--   Agent 长任务要给人看「计划→逐步→等确认→汇总」，步骤级进度与
--   确认对象是安全边界，必须有一张独立的、可审计的镜像。
-- 红线：
--   · Workflow 只编排，绝不执行写操作；写步骤由 Worker 侧确认接口
--     走既有 15 工具路径（confirm card 同款），裁决先落地再发信令。
--   · 用户确认必须关联具体 task_id + step_id + operation + target，
--     本表结构里每一步都存了 target/args_json，就是为了让确认卡有对象可核。
--   · 过期 ≠ 接受；终态不可迁移（状态机在 agent-tasks-core.js）。

CREATE TABLE IF NOT EXISTS agent_tasks (
  id TEXT PRIMARY KEY,                 -- AT-<base36 时间戳>-<随机>，应用生成幂等键
  kind TEXT NOT NULL,                  -- archive_research / material_organize / ...（7 类）
  goal TEXT NOT NULL,                  -- 用户目标原文（截断 400）
  status TEXT NOT NULL DEFAULT 'pending',
  plan_json TEXT NOT NULL DEFAULT '[]',-- 步骤计划快照（JSON 数组）
  step_total INTEGER NOT NULL DEFAULT 0,
  step_done INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,                    -- 汇总结果（只写一次，终态冻结）
  notes TEXT,
  workflow_instance_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL             -- 默认 +7 天，与 waitForEvent 超时同口径
);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_status ON agent_tasks(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_agent_tasks_kind ON agent_tasks(kind, created_at);

CREATE TABLE IF NOT EXISTS agent_task_steps (
  id TEXT PRIMARY KEY,                 -- "<task_id>:<seq>"，重放幂等
  task_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  tool TEXT NOT NULL,                  -- 工具名（必须来自 TOOL_DEFS）
  args_json TEXT NOT NULL DEFAULT '{}',-- 工具参数（确认卡展示用）
  permission TEXT NOT NULL,            -- read / write_direct / write_confirm
  risk TEXT NOT NULL DEFAULT 'low',    -- low / high
  reason TEXT,                         -- 为什么做这一步（用户可见）
  target TEXT,                         -- 目标对象（用户可见；确认必须指向它）
  status TEXT NOT NULL DEFAULT 'pending',
  result_json TEXT,                    -- 中间结果（D1 持久化，失败可恢复）
  error TEXT,
  queue_task_id INTEGER,               -- 走了 Queue 的子任务 id（可追溯）
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agent_steps_task ON agent_task_steps(task_id, seq);
CREATE INDEX IF NOT EXISTS idx_agent_steps_status ON agent_task_steps(status);
