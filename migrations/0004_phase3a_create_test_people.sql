-- LifeOS Cloud Test - Phase 3A migration
-- 目的：把 Phase 2C 用 schema.sql 手工创建的表纳入 migration 体系。
--
-- 背景：Phase 2C 的 test_people 是直接用 schema.sql 建的，从未进入 migration，
--       导致在全新 D1 上执行 migrations 后缺少该表（Phase 3 审计 B2）。
--
-- 设计要点：
--   1. 使用 IF NOT EXISTS —— 在已有该表的本地库上是幂等的 no-op，不破坏任何现有数据。
--   2. 编号 0004 —— 必须排在已执行的 0002/0003 之后；若编号更小会被 Wrangler 视为
--      已跳过项而不执行（这正是审计报告里提醒的坑）。
--   3. 表结构与 schema.sql 完全一致（字段、类型、约束、默认值）。
--   4. 只建表，不插入任何数据 —— 初始数据属于测试夹具，不属于 schema。
--
-- 全部为虚构测试表，不含任何真实个人数据。

CREATE TABLE IF NOT EXISTS test_people (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  occupation TEXT,
  note       TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
