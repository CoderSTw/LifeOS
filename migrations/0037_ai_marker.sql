-- 0037: AI 批处理的逐文档标记
-- 之前用 KV 键 dq:propdoc:<doc_id> 记住"这篇已提过候选"，但 SQL 无法据此过滤，
-- 只能每次取"最长的 30 篇"再在内存里跳过——一旦前 30 篇都处理过，就再也走不到第 31 篇。
-- 换成一张小表，让取数 SQL 直接 NOT IN 未处理文档，存量分析才能真正被逐篇榨干。
CREATE TABLE IF NOT EXISTS ai_marker (
  doc_id     TEXT NOT NULL,
  kind       TEXT NOT NULL,          -- propose / digest / ...
  created_at TEXT NOT NULL,
  PRIMARY KEY (doc_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_ai_marker_kind ON ai_marker(kind);
