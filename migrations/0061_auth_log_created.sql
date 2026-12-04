-- 0061: 认证日志清理加索引（2026-12-04）
--
-- 问题：cron 每 10 分钟跑一次
--   DELETE FROM test_auth_log WHERE created_at < ?
-- 但 created_at 上没有索引，每次都把整张表扫一遍。生产实测：
--   198 次/天 × 约 1974 行/次 = 39 万行读/天，占全天 D1 读额度的 7%。
-- 加索引后每次只扫要删的那一小段，预期降到几千行/天。
--
-- IF NOT EXISTS：重复执行安全；建索引本身是一次性的写，不进日常额度。
CREATE INDEX IF NOT EXISTS idx_test_auth_log_created ON test_auth_log(created_at);
