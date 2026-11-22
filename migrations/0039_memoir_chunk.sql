-- 0039: P0-B 通读式咀嚼——回忆录 L0 原文分片表（2026-11-22）
-- 背景：夜间叙事段每天只对 38 万字看 6 个关键词各 1200 字（约 2%），
--       98% 原文从没被针对性抽过人物/时间/事件。改为把原文按字符切片，
--       每轮取 1-2 片全文送模型，啃完一片推进一片，真正 100% 覆盖。
--
-- 设计：
--   · 一行一片，body 存该片原文全文（不是 bigram token，doc_chunks 那张表是检索用的，不复用）。
--   · status: pending 未嚼 / done 已嚼 / skipped 空片；游标按 (doc_id, seq) 推进。
--   · chunk_id = doc_id + '#' + seq（三位），与 doc_chunks 命名保持一致。
--   · status='done' 由夜间派生段写，可重跑（重跑只处理 pending）。
--   · 红线：本表只存原文切片与处理状态，模型抽出的条目仍进 lifeos_person/lifeos_event
--     (candidate/draft/pending)，quote 必须逐字回原文校验，确认权只在本人。
--
-- 回滚：DELETE FROM lifeos_memoir_chunk WHERE batch_id='memoir_l0_20261122';
--       （本表为纯派生，删表 DROP TABLE lifeos_memoir_chunk 亦不影响原文 documents。）
CREATE TABLE IF NOT EXISTS lifeos_memoir_chunk (
  chunk_id    TEXT PRIMARY KEY,
  doc_id      TEXT NOT NULL,
  batch_id    TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  char_start  INTEGER NOT NULL,
  char_end    INTEGER NOT NULL,
  body        TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'pending',   -- pending / done / skipped
  created_at  TEXT NOT NULL,
  done_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_memoir_chunk_status ON lifeos_memoir_chunk(status, doc_id, seq);
CREATE INDEX IF NOT EXISTS idx_memoir_chunk_doc ON lifeos_memoir_chunk(doc_id, seq);
CREATE UNIQUE INDEX IF NOT EXISTS idx_memoir_chunk_uniq ON lifeos_memoir_chunk(doc_id, seq);
