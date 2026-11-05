-- 0026_production_baseline.sql
-- 生产 D1（lifeos-v2）真实 schema 基线，2026-11-04 由 scripts/gen_baseline_migration.mjs 逐字导出。
--
-- 这份文件存在的理由：生产库里没有 d1_migrations 表，migrations apply 从未跑过，
-- 「哪些迁移已应用」在 D1 侧无从查起。本文件把生产当下的真实结构固定成一份可重放的基线：
-- 全部 CREATE 都带 IF NOT EXISTS，在已有库上重放是 no-op，在全新库上一次建成。
--
-- 只有 DDL，不含任何数据行，因此不含个人档案，可以入库。
--
-- ⚠ 不要单独重放 0002..0025：那批文件里有 43 条 ALTER TABLE ADD COLUMN，
--   SQLite 没有 ADD COLUMN IF NOT EXISTS，在已有列的库上重放必失败并中断。
--   正确姿势见 docs/MIGRATIONS.md。

-- 统计：50 张业务表 + d1_migrations / 3 个视图 / 68 个索引 / 0 个触发器
-- 不含 Cloudflare 内部表 _cf_KV：D1 对 CREATE TABLE _cf_KV 一律返回 SQLITE_AUTH，
-- 即使带 IF NOT EXISTS。2026-11-05 首次执行实测。

-- ==================== 表 ====================

-- auth_clients
CREATE TABLE IF NOT EXISTS auth_clients (
  client_id   TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('read', 'write', 'admin')),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  revoked_at  TEXT
);

-- auth_credentials
CREATE TABLE IF NOT EXISTS auth_credentials (
  credential_id TEXT PRIMARY KEY,
  client_id     TEXT NOT NULL,
  key_hash      TEXT NOT NULL UNIQUE,
  key_prefix    TEXT NOT NULL,
  generation    INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'rotated', 'revoked')),
  created_at    TEXT NOT NULL,
  expires_at    TEXT,
  revoked_at    TEXT,
  rotated_at    TEXT,
  FOREIGN KEY (client_id) REFERENCES auth_clients (client_id)
);

-- chat_logs
CREATE TABLE IF NOT EXISTS chat_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  role        TEXT    NOT NULL,
  content     TEXT,
  model_used  TEXT,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
, elapsed_ms INTEGER, provider TEXT);

-- confirm_cards
CREATE TABLE IF NOT EXISTS confirm_cards (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL DEFAULT 'conflict',
  original_text TEXT NOT NULL,
  ai_claim      TEXT,
  context_text  TEXT,
  doc_id        TEXT,
  doc_path      TEXT,
  status        TEXT NOT NULL DEFAULT 'pending',
  decided_at    TEXT,
  user_edit     TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- daily_cost
CREATE TABLE IF NOT EXISTS daily_cost (
  date      TEXT PRIMARY KEY,
  cost_rmb  REAL NOT NULL DEFAULT 0
);

-- doc_corrections
CREATE TABLE IF NOT EXISTS doc_corrections (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id     TEXT NOT NULL,
  old_text   TEXT NOT NULL,
  new_text   TEXT NOT NULL,
  edited_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- documents
CREATE TABLE IF NOT EXISTS documents (
  doc_id      TEXT PRIMARY KEY,
  path        TEXT NOT NULL UNIQUE,
  title       TEXT,
  category    TEXT NOT NULL,
  sha256      TEXT NOT NULL,
  body_md     TEXT NOT NULL,
  body_bytes  INTEGER NOT NULL,
  created     TEXT NOT NULL,
  updated     TEXT NOT NULL,
  deleted_at  TEXT
, source     TEXT, time_range TEXT, content    TEXT, status     TEXT NOT NULL DEFAULT 'active', created_at TEXT, updated_at TEXT, occurred_at TEXT, recorded_at TEXT);

-- entity_aliases
CREATE TABLE IF NOT EXISTS entity_aliases (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  platform        TEXT NOT NULL,
  alias_name      TEXT NOT NULL,
  canonical_name  TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- fact_index
CREATE TABLE IF NOT EXISTS fact_index (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  subject      TEXT,
  predicate    TEXT,
  value        TEXT NOT NULL,
  occurred_at  TEXT,
  recorded_at  TEXT,
  doc_id       TEXT,
  evidence     TEXT,
  source       TEXT NOT NULL DEFAULT 'human_confirmed',
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- insight_cards
CREATE TABLE IF NOT EXISTS insight_cards (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  evidence   TEXT,
  pinned     INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
, feedback TEXT, shown_at TEXT);

-- lifeos_action_log
CREATE TABLE IF NOT EXISTS lifeos_action_log (
  log_id      TEXT PRIMARY KEY,
  actor       TEXT NOT NULL,              -- mobile / assistant / system
  action      TEXT NOT NULL,              -- confirm|reject|revise_confirm|normalize|correct_name
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  before_json TEXT,
  after_json  TEXT,
  reason      TEXT,
  task_id     TEXT,
  created_at  TEXT NOT NULL
);

-- lifeos_ai_resource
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

-- lifeos_ai_usage
CREATE TABLE IF NOT EXISTS lifeos_ai_usage (
  id                 TEXT PRIMARY KEY,
  -- 调用时间（ISO8601 UTC）
  ts                 TEXT NOT NULL,
  -- 提供商：workersai / deepseek / groq / openrouter ...
  provider           TEXT NOT NULL,
  -- 实际使用的模型 ID（以响应里的 model 为准，缺失则记请求值）
  model              TEXT NOT NULL,
  -- 任务类型：light / deep / classify
  task               TEXT NOT NULL,
  -- 是否成功
  ok                 INTEGER NOT NULL DEFAULT 0,
  http_status        INTEGER,
  -- 失败分类：timeout / rate_limited / auth / provider_error / empty_response /
  --          ai_not_configured / key_not_configured / binding_missing / network_error
  error_code         TEXT,
  -- Token：拿不到就留 NULL，不估算冒充真实值
  prompt_tokens      INTEGER,
  completion_tokens  INTEGER,
  cache_hit_tokens   INTEGER,
  cache_miss_tokens  INTEGER,
  -- api=供应商返回；estimated=本地估算；unavailable=拿不到
  token_source       TEXT NOT NULL DEFAULT 'unavailable',
  -- 是否免费模型（免费模型永远记 0 成本，不冒充付费）
  free               INTEGER NOT NULL DEFAULT 0,
  cost_usd           REAL NOT NULL DEFAULT 0,
  cost_cny           REAL NOT NULL DEFAULT 0,
  -- api_usage=按 usage 实算；estimated=按字符估算；free=零成本；not_called=未真正发出；unknown=拿不到依据
  cost_basis         TEXT NOT NULL DEFAULT 'unknown',
  -- 是否由免费池兜底到付费池
  fell_back          INTEGER NOT NULL DEFAULT 0,
  attempts           INTEGER NOT NULL DEFAULT 1,
  latency_ms         INTEGER
);

-- lifeos_cache_task
CREATE TABLE IF NOT EXISTS lifeos_cache_task (
  cache_key     TEXT PRIMARY KEY,
  entity_type   TEXT,
  entity_id     TEXT,
  reason        TEXT,
  status        TEXT NOT NULL,           -- pending|done|failed
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_error    TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT
);

-- lifeos_conflict
CREATE TABLE IF NOT EXISTS lifeos_conflict (
  conflict_key      TEXT PRIMARY KEY,
  con_id            TEXT,
  entity_type       TEXT NOT NULL,
  entity_id         TEXT NOT NULL,
  seq               INTEGER NOT NULL,
  previous_claim    TEXT,
  current_claim     TEXT,
  correction_source TEXT,
  resolution_status TEXT NOT NULL DEFAULT 'open',
  note              TEXT,
  v4_path           TEXT,
  content_hash      TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

-- lifeos_cron_run
CREATE TABLE IF NOT EXISTS lifeos_cron_run (
  run_id        TEXT PRIMARY KEY,          -- cron_<触发时间>_<cron>
  cron          TEXT NOT NULL,             -- 触发表达式，如 */10 * * * *
  scheduled_for TEXT NOT NULL,             -- Cloudflare 给的计划时间
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  ok            INTEGER NOT NULL DEFAULT 0,
  cache_rebuilt   INTEGER NOT NULL DEFAULT 0,
  cache_pending   INTEGER NOT NULL DEFAULT 0,
  inbox_picked    INTEGER NOT NULL DEFAULT 0,
  inbox_done      INTEGER NOT NULL DEFAULT 0,
  inbox_failed    INTEGER NOT NULL DEFAULT 0,
  auth_log_purged INTEGER NOT NULL DEFAULT 0,
  error         TEXT,                      -- 失败原因（成功为 NULL）
  cursor        TEXT,                      -- 本次处理到的最后一个游标/位置
  created_at    TEXT NOT NULL
);

-- lifeos_derivation
CREATE TABLE IF NOT EXISTS lifeos_derivation (
  derived_type  TEXT NOT NULL,           -- document|event|person|profile
  derived_id    TEXT NOT NULL,
  source_type   TEXT NOT NULL,           -- event|person|document|inbox|evidence
  source_id     TEXT NOT NULL,
  relation      TEXT NOT NULL,           -- derived_from|supports
  needs_recompute INTEGER NOT NULL DEFAULT 0,
  stale_reason  TEXT,
  marked_at     TEXT,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (derived_type, derived_id, source_type, source_id)
);

-- lifeos_document
CREATE TABLE IF NOT EXISTS lifeos_document (
  doc_id           TEXT PRIMARY KEY,
  path             TEXT NOT NULL UNIQUE,
  category         TEXT NOT NULL DEFAULT 'unknown',
  doc_type         TEXT,
  title            TEXT,
  adoption_status  TEXT NOT NULL DEFAULT 'fact',
  sensitive        INTEGER NOT NULL DEFAULT 0,
  sync_level       INTEGER NOT NULL DEFAULT 1,
  bytes            INTEGER,
  sha256           TEXT NOT NULL,
  body_md          TEXT,
  body_included    INTEGER NOT NULL DEFAULT 0,
  review_status    TEXT NOT NULL DEFAULT 'pending',
  reviewed_by      TEXT,
  reviewed_at      TEXT,
  review_note      TEXT,
  exclusion_reason TEXT,
  entity_type      TEXT,
  entity_id        TEXT,
  v4_updated       TEXT,
  content_hash     TEXT NOT NULL,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  deleted_at       TEXT
, doc_kind TEXT NOT NULL DEFAULT 'human', storage_location TEXT NOT NULL DEFAULT 'cloud_d1', is_external INTEGER NOT NULL DEFAULT 0, parsed INTEGER NOT NULL DEFAULT 0, parse_result_path TEXT, current_version INTEGER NOT NULL DEFAULT 1, source_kind TEXT, is_current INTEGER NOT NULL DEFAULT 1, superseded_by TEXT, source_grade TEXT, confirmed_by TEXT, confirmed_at TEXT, origin_layer TEXT, origin_location TEXT, body_truncated INTEGER NOT NULL DEFAULT 0, pin_rank INTEGER);

-- lifeos_document_version
CREATE TABLE IF NOT EXISTS lifeos_document_version (
  version_id    TEXT PRIMARY KEY,          -- <doc_id>:v<N>
  doc_id        TEXT NOT NULL,
  version       INTEGER NOT NULL,
  path          TEXT,
  title         TEXT,
  body_md       TEXT,
  sha256        TEXT NOT NULL,
  bytes         INTEGER,
  change_type   TEXT NOT NULL DEFAULT 'create',   -- create|update|restore
  change_reason TEXT,
  changed_by    TEXT,                      -- 客户端 / Agent 标识
  task_id       TEXT,
  created_at    TEXT NOT NULL,
  UNIQUE (doc_id, version)
);

-- lifeos_event
CREATE TABLE IF NOT EXISTS lifeos_event (
  event_id                 TEXT PRIMARY KEY,
  title                    TEXT NOT NULL,
  date                     TEXT,
  date_precision           TEXT,
  date_text_original       TEXT,
  date_hypothesis          TEXT,
  life_stage               TEXT,
  age                      INTEGER,
  category                 TEXT,
  notes                    TEXT,
  status                   TEXT,
  status_note              TEXT,
  canonical_event_id       TEXT,
  provenance               TEXT,
  confidence               TEXT,
  confidence_json          TEXT,
  confidence_note          TEXT,
  physical_observation     TEXT,
  observation_proves       TEXT,
  observation_cannot_prove TEXT,
  source_ref               TEXT,
  evidence_json            TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json      TEXT NOT NULL DEFAULT '[]',
  legacy_id                TEXT,
  legacy_refs_json         TEXT NOT NULL DEFAULT '[]',
  sensitive                INTEGER NOT NULL DEFAULT 0,
  sync_level               INTEGER NOT NULL DEFAULT 1,
  body_md                  TEXT,
  body_included            INTEGER NOT NULL DEFAULT 0,
  review_status            TEXT NOT NULL DEFAULT 'pending',
  reviewed_by              TEXT,
  reviewed_at              TEXT,
  v4_path                  TEXT,
  v4_anchor                TEXT,
  v4_updated               TEXT,
  content_hash             TEXT NOT NULL,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  deleted_at               TEXT
, valid_from TEXT, valid_to TEXT, is_current INTEGER NOT NULL DEFAULT 1, superseded_by TEXT, time_uncertainty TEXT, source_grade TEXT, confirmed_by TEXT, confirmed_at TEXT);

-- lifeos_event_person
CREATE TABLE IF NOT EXISTS lifeos_event_person (
  event_id     TEXT NOT NULL,
  per_id       TEXT NOT NULL,
  origin       TEXT NOT NULL,
  role         TEXT,
  confidence   TEXT,
  source_ref   TEXT,
  content_hash TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (event_id, per_id)
);

-- lifeos_event_place
CREATE TABLE IF NOT EXISTS lifeos_event_place (
  event_id     TEXT NOT NULL,
  plc_id       TEXT NOT NULL,
  origin       TEXT NOT NULL,
  confidence   TEXT,
  source_ref   TEXT,
  content_hash TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (event_id, plc_id)
);

-- lifeos_evidence
CREATE TABLE IF NOT EXISTS lifeos_evidence (
  evd_id             TEXT PRIMARY KEY,
  title              TEXT,
  evidence_type      TEXT,
  date               TEXT,
  date_precision     TEXT,
  original_location  TEXT,
  derived_files      TEXT,
  sha256             TEXT,
  backup_level       TEXT,
  related_events_json TEXT NOT NULL DEFAULT '[]',
  related_people_json TEXT NOT NULL DEFAULT '[]',
  notes              TEXT,
  provenance         TEXT,
  confidence         TEXT,
  sensitive          INTEGER NOT NULL DEFAULT 0,
  sync_level         INTEGER NOT NULL DEFAULT 1,
  v4_path            TEXT,
  v4_updated         TEXT,
  content_hash       TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT
);

-- lifeos_import_batch
CREATE TABLE IF NOT EXISTS lifeos_import_batch (
  batch_id      TEXT PRIMARY KEY,
  source        TEXT NOT NULL,           -- 本地库路径或客户端名
  entity_type   TEXT NOT NULL,
  total         INTEGER NOT NULL DEFAULT 0,
  applied       INTEGER NOT NULL DEFAULT 0,
  duplicate     INTEGER NOT NULL DEFAULT 0,
  conflict      INTEGER NOT NULL DEFAULT 0,
  skipped       INTEGER NOT NULL DEFAULT 0,
  failed        INTEGER NOT NULL DEFAULT 0,
  manifest_sha  TEXT,                    -- 本批输入清单的 sha256，可对账
  note          TEXT,
  started_at    TEXT NOT NULL,
  finished_at   TEXT
);

-- lifeos_inbox
CREATE TABLE IF NOT EXISTS lifeos_inbox (
  inbox_id           TEXT PRIMARY KEY,
  -- 原始内容：提交时的原样文本，永不覆盖
  content            TEXT NOT NULL,
  -- 调用方附带的整理文本（可选，同样不覆盖 content）
  ai_summary         TEXT,
  -- 来源平台：DeepSeek / ChatGPT / iPhone快捷指令 / Mac Agent / manual …
  source_platform    TEXT,
  -- 调用方声明的发生时间（可选）
  client_created_at  TEXT,
  -- 服务端接收时间
  received_at        TEXT NOT NULL,
  -- pending | processing | organized | needs_review | failed | awaiting_ai
  status             TEXT NOT NULL DEFAULT 'pending',
  attempts           INTEGER NOT NULL DEFAULT 0,
  last_attempt_at    TEXT,
  processed_at       TEXT,
  -- 整理结果指向的实体
  linked_entity_type TEXT,
  linked_entity_id   TEXT,
  -- 整理结果原文（JSON），便于回溯 AI 做了什么
  organized_json     TEXT,
  error              TEXT,
  -- 幂等键：客户端可传，缺省由 content+source+created_at 派生
  idempotency_key    TEXT NOT NULL UNIQUE,
  content_hash       TEXT NOT NULL,
  reviewed_by        TEXT,
  reviewed_at        TEXT
, raw_state TEXT NOT NULL DEFAULT 'saved', clean_json TEXT, clean_at TEXT, clean_model TEXT, needs_user_action INTEGER NOT NULL DEFAULT 0, user_action TEXT, user_action_at TEXT, user_action_by TEXT);

-- lifeos_kv_snapshot
CREATE TABLE IF NOT EXISTS lifeos_kv_snapshot (
  kv_key           TEXT PRIMARY KEY,
  generated_at     TEXT NOT NULL,
  source_query     TEXT,
  source_row_count INTEGER,
  content_hash     TEXT NOT NULL,
  ttl_hint         INTEGER,
  stale            INTEGER NOT NULL DEFAULT 0
);

-- lifeos_lead
CREATE TABLE IF NOT EXISTS lifeos_lead (
  lead_id         TEXT PRIMARY KEY,
  related_entity  TEXT,
  related_raw     TEXT,
  possible_source TEXT,
  description     TEXT,
  priority        TEXT,
  status          TEXT,
  created         TEXT,
  sync_level      INTEGER NOT NULL DEFAULT 0,
  v4_path         TEXT,
  content_hash    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

-- lifeos_manifest
CREATE TABLE IF NOT EXISTS lifeos_manifest (
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  v4_path      TEXT,
  v4_mtime     TEXT,
  synced_at    TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

-- lifeos_operation
CREATE TABLE IF NOT EXISTS lifeos_operation (
  operation_id  TEXT PRIMARY KEY,
  actor         TEXT NOT NULL,
  client        TEXT,
  action        TEXT NOT NULL,           -- upsert|revert|supersede|delete_mark|confirm|reject|import_batch
  entity_type   TEXT,
  entity_id     TEXT,
  status        TEXT NOT NULL,           -- applied|duplicate|conflict|rejected|failed
  result_json   TEXT,                    -- 首次执行的结果，重复提交时原样返回
  base_version  INTEGER,                 -- 客户端提交时依据的版本号
  detail        TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT
);

-- lifeos_person
CREATE TABLE IF NOT EXISTS lifeos_person (
  per_id              TEXT PRIMARY KEY,
  canonical_name      TEXT NOT NULL,
  display_name        TEXT,
  aliases_json        TEXT NOT NULL DEFAULT '[]',
  relation            TEXT,
  relation_group      TEXT,
  first_seen          TEXT,
  first_seen_event    TEXT,
  node_only           INTEGER NOT NULL DEFAULT 0,
  disambiguation      TEXT,
  status              TEXT NOT NULL DEFAULT 'active',
  canonical_per_id    TEXT,
  provenance          TEXT,
  confidence          TEXT,
  confidence_json     TEXT,
  evidence_json       TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json TEXT NOT NULL DEFAULT '[]',
  sensitive           INTEGER NOT NULL DEFAULT 0,
  sync_level          INTEGER NOT NULL DEFAULT 1,
  body_md             TEXT,
  body_included       INTEGER NOT NULL DEFAULT 0,
  review_status       TEXT NOT NULL DEFAULT 'pending',
  reviewed_by         TEXT,
  reviewed_at         TEXT,
  v4_path             TEXT,
  v4_anchor           TEXT,
  v4_version          TEXT,
  v4_updated          TEXT,
  content_hash        TEXT NOT NULL,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  deleted_at          TEXT
, valid_from TEXT, valid_to TEXT, is_current INTEGER NOT NULL DEFAULT 1, superseded_by TEXT, time_uncertainty TEXT, source_grade TEXT, confirmed_by TEXT, confirmed_at TEXT);

-- lifeos_person_alias
CREATE TABLE IF NOT EXISTS lifeos_person_alias (
  alias         TEXT NOT NULL,
  alias_kind    TEXT NOT NULL,           -- name|nickname|former_name|platform_id|remark
  platform      TEXT,                    -- weixin / 通讯录 / 足迹 …
  per_id        TEXT NOT NULL,
  match_basis   TEXT,                    -- 匹配依据（本人确认/同一手机号/同一备注…）
  confidence    TEXT,                    -- high|medium|low
  confirmed     INTEGER NOT NULL DEFAULT 0,
  confirmed_by  TEXT,
  confirmed_at  TEXT,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (alias, alias_kind, per_id)
);

-- lifeos_person_merge
CREATE TABLE IF NOT EXISTS lifeos_person_merge (
  merge_id      TEXT PRIMARY KEY,
  from_per_id   TEXT NOT NULL,           -- 被并入方（不删除，只标 superseded_by）
  to_per_id     TEXT NOT NULL,           -- 保留方
  decision      TEXT NOT NULL,           -- merge|split
  basis         TEXT,                    -- 为什么会认为是同一人/为什么判定要拆开
  evidence_json TEXT,
  confirmed_by  TEXT,
  created_at    TEXT NOT NULL
);

-- lifeos_place
CREATE TABLE IF NOT EXISTS lifeos_place (
  plc_id               TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  aliases_json         TEXT NOT NULL DEFAULT '[]',
  location             TEXT,
  place_type           TEXT,
  period               TEXT,
  current_status       TEXT,
  spatial_memory       TEXT,
  physical_observation TEXT,
  provenance           TEXT,
  confidence           TEXT,
  confidence_json      TEXT,
  evidence_json        TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json  TEXT NOT NULL DEFAULT '[]',
  sensitive            INTEGER NOT NULL DEFAULT 0,
  sync_level           INTEGER NOT NULL DEFAULT 1,
  body_md              TEXT,
  body_included        INTEGER NOT NULL DEFAULT 0,
  v4_path              TEXT,
  v4_updated           TEXT,
  content_hash         TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT
);

-- lifeos_place_person
CREATE TABLE IF NOT EXISTS lifeos_place_person (
  plc_id       TEXT NOT NULL,
  per_id       TEXT NOT NULL,
  origin       TEXT NOT NULL,
  confidence   TEXT,
  content_hash TEXT NOT NULL,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (plc_id, per_id)
);

-- lifeos_record_version
CREATE TABLE IF NOT EXISTS lifeos_record_version (
  entity_type   TEXT NOT NULL,
  entity_id     TEXT NOT NULL,
  version       INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,           -- 变更前的整行快照（不含二进制）
  content_hash  TEXT,                    -- 快照内容 sha256，可用于校验备份完整性
  change_kind   TEXT NOT NULL,           -- create|update|correct|supersede|revert|delete_mark|restore
  change_reason TEXT,
  actor         TEXT,                    -- qoder / workbuddy / mobile / assistant / system
  client        TEXT,                    -- 哪个客户端发起
  operation_id  TEXT,                    -- 幂等键：同一操作重复提交只会落一个版本
  task_id       TEXT,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id, version)
);

-- lifeos_relation_change
CREATE TABLE IF NOT EXISTS lifeos_relation_change (
  change_id     TEXT PRIMARY KEY,
  per_id        TEXT NOT NULL,
  related_per_id TEXT,
  field         TEXT NOT NULL,           -- relation|relation_group|event_person.role
  before_value  TEXT,
  after_value   TEXT,
  actor         TEXT,
  operation_id  TEXT,
  reason        TEXT,
  created_at    TEXT NOT NULL
);

-- lifeos_source_segment
CREATE TABLE IF NOT EXISTS lifeos_source_segment (
  self_id         TEXT PRIMARY KEY,
  raw_date        TEXT,
  segment_ordinal INTEGER,
  heading         TEXT,
  anchor_line     INTEGER,
  resolvable      INTEGER NOT NULL DEFAULT 0,
  char_count      INTEGER,
  content_hash    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- lifeos_sync_cursor
CREATE TABLE IF NOT EXISTS lifeos_sync_cursor (
  client_id     TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  cursor_at     TEXT NOT NULL,           -- 已同步到的最大 created_at
  cursor_seq    INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (client_id, entity_type)
);

-- lifeos_sync_item
CREATE TABLE IF NOT EXISTS lifeos_sync_item (
  item_id      TEXT PRIMARY KEY,            -- <run_id>:<entity_type>:<entity_id>
  run_id       TEXT NOT NULL,
  entity_type  TEXT NOT NULL,
  entity_id    TEXT NOT NULL,
  action       TEXT NOT NULL,               -- insert/update/skip/conflict/fail/needs_review/blocked/tombstone
  content_hash TEXT,
  prev_hash    TEXT,
  detail       TEXT,
  created_at   TEXT NOT NULL
);

-- lifeos_sync_run
CREATE TABLE IF NOT EXISTS lifeos_sync_run (
  run_id            TEXT PRIMARY KEY,
  mode              TEXT NOT NULL,          -- dry_run / full / incremental
  started_at        TEXT NOT NULL,
  finished_at       TEXT,
  status            TEXT NOT NULL,          -- running / completed / partial / failed / rolled_back
  stats_json        TEXT,
  v4_snapshot_hash  TEXT,
  notes             TEXT                    -- 记录 D1 备份快照路径
);

-- lifeos_task
CREATE TABLE IF NOT EXISTS lifeos_task (
  task_id      TEXT PRIMARY KEY,           -- TASK-YYYYMMDDTHHMMSSZ-XXXX
  name         TEXT NOT NULL,
  goal         TEXT,
  source       TEXT,                       -- user_instruction | cron | client
  client       TEXT,                       -- 发起客户端（iPhone/Mac/WorkBuddy/…）
  agent        TEXT,                       -- 执行者（cloud-agent / human / script）
  model        TEXT,                       -- 使用的模型（如有）
  started_at   TEXT,
  finished_at  TEXT,
  status       TEXT NOT NULL DEFAULT 'running',  -- running|completed|failed|partial|needs_review
  scope        TEXT,                       -- 读取的数据范围
  produced     TEXT,                       -- 产出的文件 / 记录
  error        TEXT,
  needs_review INTEGER NOT NULL DEFAULT 0,
  result       TEXT,                       -- 验收结论
  created_at   TEXT NOT NULL
, task_type TEXT, source_inbox_id TEXT, input_reference TEXT, output_reference TEXT, result_summary TEXT);

-- lifeos_task_change
CREATE TABLE IF NOT EXISTS lifeos_task_change (
  change_id      TEXT PRIMARY KEY,
  task_id        TEXT NOT NULL,
  entity_type    TEXT NOT NULL,            -- document|event|person|place|conflict|inbox
  entity_id      TEXT NOT NULL,
  action         TEXT NOT NULL,            -- create|update|delete|restore|skip
  before_version TEXT,
  after_version  TEXT,
  detail         TEXT,
  created_at     TEXT NOT NULL
, change_summary TEXT);

-- pinned_facts
CREATE TABLE IF NOT EXISTS pinned_facts (
  fact_key     TEXT PRIMARY KEY,
  value        TEXT NOT NULL,
  source       TEXT,
  confirmed_at TEXT NOT NULL DEFAULT (datetime('now')),
  active       INTEGER NOT NULL DEFAULT 1
);

-- system_tasks
CREATE TABLE IF NOT EXISTS system_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  level       TEXT NOT NULL DEFAULT 'green'
                CHECK (level IN ('red', 'yellow', 'green')),
  title       TEXT NOT NULL,
  description TEXT,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
, payload TEXT, result TEXT, claimed_by TEXT, claimed_at TEXT, expires_at TEXT);

-- test_auth_log
CREATE TABLE IF NOT EXISTS test_auth_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token_mask TEXT NOT NULL,
  role       TEXT,
  action     TEXT NOT NULL,
  path       TEXT NOT NULL,
  method     TEXT NOT NULL,
  result     TEXT NOT NULL,
  created_at TEXT NOT NULL
, client_id TEXT, credential_id TEXT);

-- test_events
CREATE TABLE IF NOT EXISTS test_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_name TEXT NOT NULL,
  event_type TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- test_operations
CREATE TABLE IF NOT EXISTS test_operations (
  operation_id TEXT PRIMARY KEY,
  record_id    TEXT NOT NULL,
  status       TEXT NOT NULL,
  d1_state     TEXT NOT NULL DEFAULT 'none',
  kv_state     TEXT NOT NULL DEFAULT 'none',
  r2_state     TEXT NOT NULL DEFAULT 'none',
  detail       TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

-- test_people
CREATE TABLE IF NOT EXISTS test_people (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  occupation TEXT,
  note       TEXT,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- test_records
CREATE TABLE IF NOT EXISTS test_records (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- ui_config
CREATE TABLE IF NOT EXISTS ui_config (
  cfg_key    TEXT PRIMARY KEY,
  cfg_value  TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ==================== 视图 ====================

-- lifeos_coverage
CREATE VIEW IF NOT EXISTS lifeos_coverage AS
SELECT
  entity_type,
  COUNT(*)                                                          AS v4_total,
  SUM(CASE WHEN action = 'insert'          THEN 1 ELSE 0 END)        AS synced,
  SUM(CASE WHEN action = 'needs_review'    THEN 1 ELSE 0 END)        AS pending_review,
  SUM(CASE WHEN action = 'conflict_blocked' THEN 1 ELSE 0 END)       AS conflict_blocked,
  SUM(CASE WHEN action = 'blocked'         THEN 1 ELSE 0 END)        AS blocked,
  SUM(CASE WHEN action = 'excluded'        THEN 1 ELSE 0 END)        AS excluded,
  SUM(CASE WHEN action = 'insert'          THEN 0 ELSE 1 END)        AS not_synced,
  ROUND(100.0 * SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END) / COUNT(*), 1) AS coverage_pct
FROM lifeos_sync_item
WHERE run_id = (SELECT run_id FROM lifeos_sync_run ORDER BY started_at DESC LIMIT 1)
  AND entity_type IN ('person','event','place','evidence','lead','document')
GROUP BY entity_type;

-- lifeos_coverage_all
CREATE VIEW IF NOT EXISTS lifeos_coverage_all AS
SELECT
  COUNT(*)                                                   AS v4_total,
  SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END)          AS synced,
  SUM(CASE WHEN action = 'needs_review' THEN 1 ELSE 0 END)    AS pending_review,
  SUM(CASE WHEN action = 'conflict_blocked' THEN 1 ELSE 0 END) AS conflict_blocked,
  SUM(CASE WHEN action = 'blocked' THEN 1 ELSE 0 END)         AS blocked,
  SUM(CASE WHEN action = 'excluded' THEN 1 ELSE 0 END)        AS excluded,
  SUM(CASE WHEN action = 'insert' THEN 0 ELSE 1 END)          AS not_synced,
  ROUND(100.0 * SUM(CASE WHEN action = 'insert' THEN 1 ELSE 0 END) / COUNT(*), 1) AS coverage_pct
FROM lifeos_sync_item
WHERE run_id = (SELECT run_id FROM lifeos_sync_run ORDER BY started_at DESC LIMIT 1)
  AND entity_type IN ('person','event','place','evidence','lead','document');

-- lifeos_event_with_conflicts
CREATE VIEW IF NOT EXISTS lifeos_event_with_conflicts AS
SELECT
  e.*,
  (SELECT COUNT(*) FROM lifeos_conflict c
     WHERE c.entity_type = 'event' AND c.entity_id = e.event_id
       AND c.resolution_status = 'open')                       AS open_conflicts,
  CASE WHEN (SELECT COUNT(*) FROM lifeos_conflict c
               WHERE c.entity_type = 'event' AND c.entity_id = e.event_id
                 AND c.resolution_status = 'open') > 0
       THEN 'HAS_OPEN_CONFLICT' ELSE 'CLEAR' END                AS conflict_flag
FROM lifeos_event e;

-- ==================== 索引 ====================
CREATE INDEX IF NOT EXISTS idx_action_log_entity ON lifeos_action_log (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_auth_credentials_client ON auth_credentials (client_id);
CREATE INDEX IF NOT EXISTS idx_auth_credentials_status ON auth_credentials (status);
CREATE INDEX IF NOT EXISTS idx_cache_task_status ON lifeos_cache_task (status, created_at);
CREATE INDEX IF NOT EXISTS idx_chat_logs_archived   ON chat_logs(is_archived);
CREATE INDEX IF NOT EXISTS idx_chat_logs_created_at ON chat_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_logs_role       ON chat_logs(role);
CREATE INDEX IF NOT EXISTS idx_confirm_status ON confirm_cards(status, created_at);
CREATE INDEX IF NOT EXISTS idx_corr_doc ON doc_corrections(doc_id, id);
CREATE INDEX IF NOT EXISTS idx_cron_run_started ON lifeos_cron_run(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_derivation_source ON lifeos_derivation (source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_derivation_stale ON lifeos_derivation (needs_recompute);
CREATE INDEX IF NOT EXISTS idx_documents_sha256 ON documents(sha256);
CREATE INDEX IF NOT EXISTS idx_documents_source     ON documents(source);
CREATE INDEX IF NOT EXISTS idx_documents_status     ON documents(status);
CREATE INDEX IF NOT EXISTS idx_documents_updated_at ON documents(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_entity_aliases_canonical
  ON entity_aliases(canonical_name);
CREATE INDEX IF NOT EXISTS idx_fact_index_date ON fact_index(occurred_at);
CREATE INDEX IF NOT EXISTS idx_fact_index_subject ON fact_index(subject);
CREATE INDEX IF NOT EXISTS idx_inbox_user_action
  ON lifeos_inbox (needs_user_action, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_insight_kind ON insight_cards(kind, created_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_claim ON lifeos_ai_resource (next_claim_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_cls ON lifeos_ai_resource (cls, status);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_resource_expiry ON lifeos_ai_resource (expires_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_day ON lifeos_ai_usage (substr(ts, 1, 10));
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_provider ON lifeos_ai_usage (provider, ts);
CREATE INDEX IF NOT EXISTS idx_lifeos_ai_usage_ts ON lifeos_ai_usage (ts);
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_entity ON lifeos_conflict (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_status ON lifeos_conflict (resolution_status);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_adopt ON lifeos_document (adoption_status);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_cat   ON lifeos_document (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_ent   ON lifeos_document (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_kind ON lifeos_document (doc_kind);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_sha   ON lifeos_document (sha256);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_storage ON lifeos_document (storage_location);
CREATE INDEX IF NOT EXISTS idx_lifeos_document_pin
  ON lifeos_document(pin_rank, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_lifeos_docver_doc ON lifeos_document_version (doc_id, version);
CREATE INDEX IF NOT EXISTS idx_lifeos_ep_person ON lifeos_event_person (per_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_epl_place ON lifeos_event_place (plc_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_cat    ON lifeos_event (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_date   ON lifeos_event (date);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_prec   ON lifeos_event (date_precision);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_stage  ON lifeos_event (life_stage);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_status ON lifeos_event (status);
CREATE INDEX IF NOT EXISTS idx_lifeos_inbox_received ON lifeos_inbox (received_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_inbox_status ON lifeos_inbox (status, received_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_group  ON lifeos_person (relation_group);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_status ON lifeos_person (status);
CREATE INDEX IF NOT EXISTS idx_lifeos_sync_item_run ON lifeos_sync_item (run_id, action);
CREATE INDEX IF NOT EXISTS idx_lifeos_task_inbox ON lifeos_task (source_inbox_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_task_status ON lifeos_task (status, started_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_task_type ON lifeos_task (task_type, started_at);
CREATE INDEX IF NOT EXISTS idx_lifeos_taskchg_entity ON lifeos_task_change (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_taskchg_task ON lifeos_task_change (task_id);
CREATE INDEX IF NOT EXISTS idx_operation_entity ON lifeos_operation (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_operation_time ON lifeos_operation (created_at);
CREATE INDEX IF NOT EXISTS idx_person_alias_per ON lifeos_person_alias (per_id);
CREATE INDEX IF NOT EXISTS idx_record_version_op ON lifeos_record_version (operation_id);
CREATE INDEX IF NOT EXISTS idx_record_version_time ON lifeos_record_version (created_at);
CREATE INDEX IF NOT EXISTS idx_relation_change_per ON lifeos_relation_change (per_id);
CREATE INDEX IF NOT EXISTS idx_system_tasks_claimed
  ON system_tasks (claimed_by, status);
CREATE INDEX IF NOT EXISTS idx_system_tasks_created_at ON system_tasks(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_system_tasks_level      ON system_tasks(level);
CREATE INDEX IF NOT EXISTS idx_system_tasks_poll
  ON system_tasks (status, created_at);
CREATE INDEX IF NOT EXISTS idx_system_tasks_status     ON system_tasks(status);
CREATE INDEX IF NOT EXISTS idx_test_operations_record ON test_operations (record_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_sha256 ON documents(sha256);
CREATE UNIQUE INDEX IF NOT EXISTS uq_entity_aliases_platform_alias
  ON entity_aliases(platform, alias_name);

-- ==================== 迁移台账引导 ====================
-- 生产库没有 d1_migrations。下面把 0002..0026 全部登记为「已应用」，
-- 这样将来第一次跑 wrangler d1 migrations apply --remote 时不会重放历史文件。
-- 只在表不存在时建，已存在则逐条 INSERT OR IGNORE，重放安全。
CREATE TABLE IF NOT EXISTS d1_migrations (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0002_phase2d_create_test_events.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0003_phase2e_auth_records_ops.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0004_phase3a_create_test_people.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0005_phase3b_auth_clients.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0006_phase4_lifeos_core.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0007_phase4_lifeos_ops.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0008_phase4_coverage_views.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0009_lifeos_inbox.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0010_phase8_system_archive.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0011_phase9_task_trace.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0012_v5_ai_usage.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0013_v5_ai_resource.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0014_v51_raw_confirm_layers.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0015_v60_authority_write_protocol.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0016_v61_body_truncated.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0017_memoir_pin.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0018_cron_run_heartbeat.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0019_lifeos_cloud_core.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0020_documents_align_upload.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0021_task_engine_upgrade.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0022_chat_logs_model_meta.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0023_knowledge_layer.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0024_insight_feedback.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0025_fact_index_ui_config.sql');
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0026_production_baseline.sql');
