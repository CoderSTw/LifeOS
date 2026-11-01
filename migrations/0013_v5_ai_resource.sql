-- ============================================================
-- LifeOS V5 第 2 步 · AI 资源目录与额度/签到追踪
--
-- 只新增表与索引，不改任何既有表、不动任何既有数据。
-- 本表存的是"资源管理元数据"，不存账号密码、Cookie、访问令牌，
-- 也不存任何个人档案内容。
-- ============================================================

CREATE TABLE IF NOT EXISTS lifeos_ai_resource (
  resource_key       TEXT PRIMARY KEY,          -- 与代码注册表一致的稳定键
  provider           TEXT NOT NULL,
  name               TEXT NOT NULL,
  -- A 官方免费 API / B 官方签到赠送 / C 第三方中转 / D 社区资源情报
  cls                TEXT NOT NULL,
  official           INTEGER NOT NULL DEFAULT 0,
  has_api            INTEGER NOT NULL DEFAULT 0,
  needs_key          INTEGER NOT NULL DEFAULT 1,
  free               INTEGER NOT NULL DEFAULT 0,
  -- available / needs_key / unverified / expired / unavailable / info_only
  status             TEXT NOT NULL DEFAULT 'unverified',

  -- 额度（分级来源，绝不把估算冒充供应商实际数据）
  -- provider_api / local_usage / manual / estimated / unknown
  quota_source       TEXT NOT NULL DEFAULT 'unknown',
  quota_total        REAL,
  quota_used         REAL,
  quota_remaining    REAL,
  quota_unit         TEXT,                      -- Tokens / Requests / Neurons / USD / Credits
  quota_period       TEXT,                      -- day / month / total / trial
  reset_at           TEXT,
  expires_at         TEXT,
  last_verified_at   TEXT,
  verified_source    TEXT,                      -- 核实依据（官方页面 URL 或"人工录入"）

  -- 签到 / 领取
  checkin_supported  TEXT,                      -- yes / no / 待核实
  checkin_cycle      TEXT,                      -- daily / 每周 / 待核实
  checkin_method     TEXT,                      -- manual / provider_api / 待核实
  auto_claim_allowed INTEGER NOT NULL DEFAULT 0,
  claim_url          TEXT,
  last_claim_at      TEXT,
  next_claim_at      TEXT,
  claim_state        TEXT NOT NULL DEFAULT 'none',  -- none / claimed / pending_manual / failed

  -- 隐私与权限（强制）
  archive_allowed    INTEGER NOT NULL DEFAULT 0,
  kv_context_allowed INTEGER NOT NULL DEFAULT 0,
  privacy_risk       TEXT NOT NULL DEFAULT 'high',  -- low / medium / high

  notes              TEXT,
  source_url         TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_cls ON lifeos_ai_resource (cls, status);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_claim ON lifeos_ai_resource (next_claim_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_expiry ON lifeos_ai_resource (expires_at);
