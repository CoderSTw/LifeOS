-- 0030: 健康日聚合、运动、天气与日报
-- 只存日聚合和运动事件；原始 Health 导出留在手机/本地，不进 D1。

CREATE TABLE IF NOT EXISTS health_daily (
  date TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'shortcuts',
  steps INTEGER,
  distance_km REAL,
  active_energy_kcal REAL,
  exercise_minutes INTEGER,
  stand_hours INTEGER,
  sleep_total_min INTEGER,
  sleep_deep_min INTEGER,
  sleep_rem_min INTEGER,
  sleep_core_min INTEGER,
  resting_hr REAL,
  hrv_ms REAL,
  respiratory_rate REAL,
  spo2 REAL,
  weight_kg REAL,
  workouts_count INTEGER,
  raw_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS health_workouts (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  type TEXT,
  start_at TEXT,
  duration_min INTEGER,
  avg_hr REAL,
  max_hr REAL,
  energy_kcal REAL,
  raw_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_health_workouts_date ON health_workouts(date);

CREATE TABLE IF NOT EXISTS weather_daily (
  date TEXT PRIMARY KEY,
  temp_max_c REAL,
  temp_min_c REAL,
  precipitation_mm REAL,
  humidity_avg REAL,
  pm25 REAL,
  pollen REAL,
  raw_json TEXT,
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS health_insights (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  summary TEXT,
  bullets_json TEXT,
  flag TEXT,
  evidence_json TEXT,
  model TEXT,
  provider TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_health_insights_date ON health_insights(date, kind);
