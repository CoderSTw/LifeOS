-- 0043: 人名等价对升级为整名级（P1-10，2026-11-23 Owner 点名逻辑 bug）
-- 旧表 lifeos_name_equiv 学的是单字对（束→王），应用时不检查源名是否真人——
-- 束磊（室友）与王磊（本人）只差一字且都是真人，一旦门槛达成就会把室友改成本人。
-- 新表按「具体姓名→具体姓名」存对，学习时硬拒绝两个都是档案已确认人的更正。
-- 旧表保留不删（留作决策痕迹），代码不再读写。
CREATE TABLE IF NOT EXISTS lifeos_name_pair (
  from_name   TEXT NOT NULL,           -- 被更正掉的错误姓名（必须是档案外的串）
  to_name     TEXT NOT NULL,           -- 更正目标（必须是档案 active 人名）
  hits        INTEGER NOT NULL DEFAULT 1,
  first_seen  TEXT NOT NULL,
  last_seen   TEXT NOT NULL,
  PRIMARY KEY (from_name, to_name)
);
CREATE INDEX IF NOT EXISTS idx_name_pair_to ON lifeos_name_pair(to_name);
