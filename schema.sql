-- LifeOS Cloud Test - Phase 2C
-- 纯本地 D1 测试表，全部数据均为虚构，与任何真实个人资料无关

DROP TABLE IF EXISTS test_people;

CREATE TABLE test_people (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  occupation TEXT,
  note       TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO test_people (name, occupation, note) VALUES
  ('林小明', '工程师', '虚构测试记录 A'),
  ('陈小雨', '教师',   '虚构测试记录 B'),
  ('周大海', '设计师', '虚构测试记录 C');
