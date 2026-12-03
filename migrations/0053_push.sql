-- 0053：P1-3 Web Push 主动交付
--
-- push_subscriptions：浏览器推送订阅（endpoint 唯一）。
--   iOS 要求 App 在主屏幕独立运行（PWA 已安装）才能收推送，桌面 Chrome/安卓
--   走普通浏览器订阅；同一 endpoint 重复订阅只更新不新增（UPSERT）。
--   fail_count>=10 自动置 active=0（端点失效不再打扰，用户可重新订阅）。
-- push_send_log：每次真实外发一条（场景/标题/成功订阅数），供看板与频控审计。
--   频控的「当日总量」走 KV（dq:push:count:<day>），这里留流水便于回溯。

CREATE TABLE IF NOT EXISTS push_subscriptions (
  sub_id       TEXT PRIMARY KEY,            -- endpoint 的 sha256 前 20 位
  endpoint     TEXT NOT NULL UNIQUE,
  p256dh       TEXT NOT NULL,               -- 订阅公钥（base64url）
  auth         TEXT NOT NULL,               -- 订阅 auth secret（base64url）
  user_agent   TEXT,                        -- UA 粗分类：ios/android/desktop
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  last_sent_at TEXT,
  fail_count   INTEGER NOT NULL DEFAULT 0,
  active       INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS push_send_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  scenario   TEXT NOT NULL,                 -- weekly_report|task_done|candidates|insight|admin_test
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  url        TEXT,
  tag        TEXT,
  subs_total  INTEGER NOT NULL DEFAULT 0,
  subs_ok     INTEGER NOT NULL DEFAULT 0,
  subs_fail   INTEGER NOT NULL DEFAULT 0,
  skipped    TEXT,                          -- 非空=因频控/无订阅未发（rate_limited/no_subs/daily_cap）
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pushlog_day ON push_send_log (created_at);
