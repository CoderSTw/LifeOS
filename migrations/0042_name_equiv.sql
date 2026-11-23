-- 0042: 人名纠错等价表（P1-6 名字自动归一的学习库，2026-11-23）
-- 背景：语音输入常把同一个人名打成同音错字（王磊→王蕾/王来），前后不一致但明显是同一人。
--       用户拍板：这类"形近/同音、同语境、档案唯一候选"的错字自动处理。
-- 学习机制：等价对不硬编码。用户每人工更正一次「X字→Y字」（doc_corrections 里
--       等长、仅一位差、且命中档案 canonical_name 的更正），就累计一条 (from_char,to_char)；
--       之后抽取到的 who 命中反向或同型错字时自动归一。表为空 → 零自动行为（安全起步）。
-- 红线：自动归一只改**派生候选字段**（proposals/events 的 who），L0 原文一字不动；
--       每次自动处理都在 lifeos_confirm_batch 记 action='auto_normalize'，确认中心可见、可撤销。
CREATE TABLE IF NOT EXISTS lifeos_name_equiv (
  from_char     TEXT NOT NULL,
  to_char       TEXT NOT NULL,
  canonical_name TEXT NOT NULL,        -- 学到的目标人名（档案 canonical_name）
  hits          INTEGER NOT NULL DEFAULT 1,
  first_seen    TEXT NOT NULL,
  last_seen     TEXT NOT NULL,
  PRIMARY KEY (from_char, to_char)
);
CREATE INDEX IF NOT EXISTS idx_name_equiv_canon ON lifeos_name_equiv(canonical_name);
