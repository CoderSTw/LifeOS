-- 0060: 展示型数据的快照层（2026-12-03）
--
-- 为什么要有这张表：
--   额度弹窗、首页「一眼」、成本面板、档案库首页这些「看一眼」的接口，
--   每次打开都把整表或 48 小时明细重算一遍。D1 免费档 500 万行读/天，
--   点得越勤烧得越快，页面也越卡。实测口径见 docs/BACKLOG.md U-064。
--
-- 做法：算一次，把结果存成 1 行，之后只读这 1 行（读 1 行 vs 读几千行）。
--   - TTL 到期才重算；
--   - 关键写入点调 markDirty()，下次打开立刻重算（「刚记的要立刻看到」）；
--   - 表不存在 / 读写失败一律静默降级为直接算，绝不让页面挂。
--
-- 只存派生结果，不存提示词、回答原文或个人档案正文。

CREATE TABLE IF NOT EXISTS lifeos_snapshot (
  key      TEXT PRIMARY KEY,          -- daily:2026-12-03 / glance:... / cost:... / archive_overview
  body     TEXT NOT NULL,             -- JSON 字符串
  built_at TEXT NOT NULL,             -- 算出来的时刻（UTC ISO）
  dirty    INTEGER NOT NULL DEFAULT 0 -- 1 = 有人动过，下次打开必须重算
);

CREATE INDEX IF NOT EXISTS idx_lifeos_snapshot_built ON lifeos_snapshot(built_at);
