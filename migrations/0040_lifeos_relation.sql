-- 0040: P4 多维联动——人物/事件/微信/账单按时间邻近匹配的候选关系表（2026-11-22）
-- 用户原话："人物档案、时间档案、重要事件档案，然后再去匹配微信、账单等等多维度信息，整合整理"。
-- 以前这些都是"都在库里"、没有真正交叉。本表以 lifeos_person 为锚，
--   把 ±7 天内发生的 lifeos_event / 微信条目 / 账单按时间邻近配成候选关系。
--
-- 红线：
--   · 全部 status='pending'（candidate），模型/规则只做候选，确认权只在本人；
--   · evidence_json 记双方 id 与匹配依据（时间差、来源），可回溯；
--   · 不写 lifeos_relation_change（那是权威层的审计日志，不是候选池）。
--
-- 回滚：DELETE FROM lifeos_relation WHERE batch_id='relation_20261122';
--       或 DROP TABLE lifeos_relation（纯派生，删表不影响任何原始档案）。
CREATE TABLE IF NOT EXISTS lifeos_relation (
  rel_id       TEXT PRIMARY KEY,
  person_id    TEXT NOT NULL,
  person_name  TEXT NOT NULL,
  other_kind   TEXT NOT NULL,     -- event / wechat / bill
  other_id     TEXT NOT NULL,
  other_title  TEXT,
  occurred_at  TEXT,              -- 匹配到的那天（YYYY-MM-DD）
  gap_days     INTEGER NOT NULL DEFAULT 0,
  batch_id     TEXT NOT NULL,
  confidence   TEXT NOT NULL DEFAULT 'low',
  status       TEXT NOT NULL DEFAULT 'pending',  -- pending / confirmed / dismissed
  evidence_json TEXT,
  created_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_relation_person ON lifeos_relation(person_id, status);
CREATE INDEX IF NOT EXISTS idx_relation_status ON lifeos_relation(status, occurred_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_relation_uniq ON lifeos_relation(person_id, other_kind, other_id);
