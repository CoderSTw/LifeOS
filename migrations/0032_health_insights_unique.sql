-- 0032: 健康日报一天一条
-- 先删重复，只保留每个 (date, kind) 的最后一行；再建唯一索引。
-- 这样重跑 analyze 不会把同一天的日报写成 11 行。

DELETE FROM health_insights
WHERE rowid NOT IN (
  SELECT MAX(rowid) FROM health_insights GROUP BY date, kind
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_health_insights_date_kind
  ON health_insights(date, kind);
