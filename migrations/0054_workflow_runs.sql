-- 0054: P2-2 记忆入库 Workflow 的运行镜像表
-- 目的：Workflows 引擎自身有实例状态，但手机端面板不能每个 tick 去调
-- Workflows REST API（子请求预算 + 鉴权复杂度）。这里由 Workflow 自己的步骤
-- 顺手写一行镜像：进度可在 D1 里直接查，失败续跑也按这张表认领未完成的批。
--
-- 口径（Owner 2026-11-24 P2 指令）：
--   · 只承载"复杂记忆入库审核"这一类多步骤、要等人确认的流水线；
--     普通记录仍走 Worker+D1，简单提取仍走 Queue。
--   · workflow 不直接裁决业务：status 由 memory-intake-core.js 共享模块写，
--     与 Queue/Cron 通道同一词表（pending / auditing / awaiting_confirm /
--     accepted / rejected / expired / failed / cancelled）。
--   · 过期 ≠ 接受（红线）：expire_pending 只把 pending/auditing/awaiting_confirm
--     标 expired，accepted/rejected 绝不改写。

CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,                -- "MI-<时间戳36>-<条数>"：应用生成的幂等键
                                      -- （Workflow 重放/续跑按同一 id 认领同一条运行，
                                      --  AUTOINCREMENT 给不了这种"重放不新建"语义）
  kind TEXT NOT NULL,                 -- memory_intake（预留其它长流程）
  workflow_instance_id TEXT,          -- Workflows 实例 id（Queue 通道为 queue:<task_id>）
  status TEXT NOT NULL DEFAULT 'pending',
  subject TEXT,                       -- 人话摘要："7 条候选待预检"
  items_json TEXT,                    -- 本批 pinned_proposal id 清单
  audit_done INTEGER NOT NULL DEFAULT 0,
  audit_total INTEGER NOT NULL DEFAULT 0,
  notes TEXT,                         -- 失败原因 / 续跑痕迹 / 确认结果
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL            -- 创建 + 7 天（2026-11-24 P2-2 规则）
);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_status ON workflow_runs(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_kind ON workflow_runs(kind, created_at);
