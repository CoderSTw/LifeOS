-- 0031: 运动微习惯打卡（2026-11-12）
-- 微习惯原则：1 个就算当天达标。只存"组"：北京日期 + 动作 + 次数。
-- 断一天不清零历史、不责备；streak 由查询时按日期连续性算出，不落库。

CREATE TABLE IF NOT EXISTS exercise_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  reps INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_exercise_log_date ON exercise_log(date);