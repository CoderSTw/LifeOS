-- ============================================================
-- LifeOS Phase 4.2 · 覆盖率与冲突可见性视图
--
-- 目的：让任何 AI / 客户端在查询 D1 时，能立刻看出
--       「V4 有多少、云端有多少、还差哪些、为什么差」
--       从而不会把"不完整的云端档案"误认为"完整的个人档案"。
--
-- 设计约束：
--   * 只建 VIEW，不建表 —— 不复制数据、不增加维护面。
--   * 完全复用已有 lifeos_sync_item / lifeos_sync_run / lifeos_conflict。
--   * 不修改任何 test_* / auth_* 表，也不修改生产 schema（本文件仅在隔离库验证）。
-- ============================================================

-- ------------------------------------------------------------
-- 1) 按实体类型的覆盖率
--    统计口径：最近一次同步运行（run）内，每个实体类型的四种处置
--      synced         = action 'insert'
--      pending_review = action 'needs_review'
--      conflict_blocked = action 'conflict_blocked'
--      blocked        = action 'blocked'
--      excluded       = action 'excluded'
--    v4_total = 四者之和 = V4 中该类型的真实条数
-- ------------------------------------------------------------
DROP VIEW IF EXISTS lifeos_coverage;
CREATE VIEW lifeos_coverage AS
SELECT
  entity_type,
  COUNT(*)                                                          AS v4_total,
  SUM(CASE WHEN action = 'insert'          THEN 1 ELSE 0 END)        AS synced,
  SUM(CASE WHEN action = 'needs_review'    THEN 1 ELSE 0 END)        AS pending_review,
  SUM(CASE WHEN action = 'conflict_blocked' THEN 1 ELSE 0 END)       AS conflict_blocked,
  SUM(CASE WHEN action = 'blocked'         THEN 1 ELSE 0 END)        AS blocked,
  SUM(CASE WHEN action = 'excluded'        THEN 1 ELSE 0 END)        AS excluded,
  SUM(CASE WHEN action = 'insert'          THEN 0 ELSE 1 END)        AS not_synced,
  ROUND(100.0 * SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END) / COUNT(*), 1) AS coverage_pct
FROM lifeos_sync_item
WHERE run_id = (SELECT run_id FROM lifeos_sync_run ORDER BY started_at DESC LIMIT 1)
  AND entity_type IN ('person','event','place','evidence','lead','document')
GROUP BY entity_type;

-- ------------------------------------------------------------
-- 2) 全局覆盖率（一行汇总）
-- ------------------------------------------------------------
DROP VIEW IF EXISTS lifeos_coverage_all;
CREATE VIEW lifeos_coverage_all AS
SELECT
  COUNT(*)                                                   AS v4_total,
  SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END)          AS synced,
  SUM(CASE WHEN action = 'needs_review' THEN 1 ELSE 0 END)    AS pending_review,
  SUM(CASE WHEN action = 'conflict_blocked' THEN 1 ELSE 0 END) AS conflict_blocked,
  SUM(CASE WHEN action = 'blocked' THEN 1 ELSE 0 END)         AS blocked,
  SUM(CASE WHEN action = 'excluded' THEN 1 ELSE 0 END)        AS excluded,
  SUM(CASE WHEN action = 'insert' THEN 0 ELSE 1 END)          AS not_synced,
  ROUND(100.0 * SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END) / COUNT(*), 1) AS coverage_pct
FROM lifeos_sync_item
WHERE run_id = (SELECT run_id FROM lifeos_sync_run ORDER BY started_at DESC LIMIT 1)
  AND entity_type IN ('person','event','place','evidence','lead','document');

-- ------------------------------------------------------------
-- 3) 事件 + 未解决冲突计数
--    任何读取事件的查询都应带上 open_conflicts；
--    open_conflicts > 0 表示"该事实有多个版本，不得自行裁定"。
-- ------------------------------------------------------------
DROP VIEW IF EXISTS lifeos_event_with_conflicts;
CREATE VIEW lifeos_event_with_conflicts AS
SELECT
  e.*,
  (SELECT COUNT(*) FROM lifeos_conflict c
     WHERE c.entity_type = 'event' AND c.entity_id = e.event_id
       AND c.resolution_status = 'open')                       AS open_conflicts,
  CASE WHEN (SELECT COUNT(*) FROM lifeos_conflict c
               WHERE c.entity_type = 'event' AND c.entity_id = e.event_id
                 AND c.resolution_status = 'open') > 0
       THEN 'HAS_OPEN_CONFLICT' ELSE 'CLEAR' END                AS conflict_flag
FROM lifeos_event e;
