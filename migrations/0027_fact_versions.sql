-- 0027_fact_versions.sql
-- 事实层生命周期：每次新增 / 改名 / 改值 / 停用都留一版，支持回答「当时是什么」。
-- 参照 Zep/Graphiti 的时序事实：valid_from / valid_to + 来源，不物理覆盖历史。
-- pinned_facts 仍是「当前值」；本表是只追加的版本账本。

CREATE TABLE IF NOT EXISTS pinned_fact_versions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  fact_key    TEXT NOT NULL,
  value       TEXT,
  source      TEXT,
  event       TEXT NOT NULL,      -- add / update / rename / remove
  valid_from  TEXT NOT NULL,
  valid_to    TEXT,               -- NULL = 当前有效
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fact_versions_key
  ON pinned_fact_versions(fact_key, id);

-- 首次运行给现有 active 事实补一条基线版本；表里已有数据就跳过，保证可重复执行。
INSERT INTO pinned_fact_versions (fact_key, value, source, event, valid_from, valid_to, created_at)
SELECT fact_key, value, source, 'add',
       COALESCE(confirmed_at, datetime('now')), NULL, datetime('now')
FROM pinned_facts
WHERE active = 1
  AND NOT EXISTS (SELECT 1 FROM pinned_fact_versions);
