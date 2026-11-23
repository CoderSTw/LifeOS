-- 0046：P3-B 数据源统一管理 + 日历只读导入
-- lifeos_data_source：Owner 方案「新增 data_sources 统一管理与首页展示同步状态」。
-- 每个来源一行：同步运行状态（成功/失败/连续失败）、最后同步时间、期望节奏（超期即"数据可能过期"）。
-- 健康数据不重做摄入——这里只补"运行状态/失败日志/完整性提示"，原 healthIngest 链路不动。
CREATE TABLE IF NOT EXISTS lifeos_data_source (
  key            TEXT PRIMARY KEY,           -- health_shortcuts / calendar_ics / manual / ...
  name           TEXT NOT NULL,              -- 展示名（手表健康/日历ICS/…）
  kind           TEXT NOT NULL DEFAULT 'sync', -- sync=定时同步 / manual=手动 / derived=派生
  enabled        INTEGER NOT NULL DEFAULT 1,
  expected_days  INTEGER,                    -- 期望最长间隔（天）；超过即 stale；NULL=无固定节奏
  last_sync_at   TEXT,                       -- 最后一次成功同步
  last_attempt_at TEXT,                      -- 最后一次尝试（含失败）
  last_status    TEXT,                       -- ok / fail / partial
  last_error     TEXT,                       -- 失败摘要（截断）
  fail_streak    INTEGER NOT NULL DEFAULT 0, -- 连续失败次数（≥3 进异常阈值告警）
  sync_count     INTEGER NOT NULL DEFAULT 0, -- 历史成功次数
  created_at     TEXT NOT NULL
);

-- 日历只读导入（ICS 解析后逐事件入表）。
-- 铁律（Owner 方案原文）：情境数据不当事实——日历事件只进这张表和"我最近怎么样"的语境，
-- 绝不写 documents/lifeos_event，绝不被叙事抽取当档案原文。
CREATE TABLE IF NOT EXISTS lifeos_calendar_event (
  event_uid      TEXT PRIMARY KEY,           -- ICS UID（重复导入按此去重覆盖）
  source_key     TEXT NOT NULL DEFAULT 'calendar_ics',
  title          TEXT NOT NULL,
  start_at       TEXT,                       -- ISO8601
  end_at         TEXT,
  all_day        INTEGER NOT NULL DEFAULT 0,
  location       TEXT,
  note           TEXT,                       -- DESCRIPTION 截断
  imported_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cal_start ON lifeos_calendar_event (start_at);
