-- LifeOS 云端唯一权威化 · 迁移 0015
--
-- 目标：让云端成为唯一权威数据源，并且让"任何修改都可追溯、可撤销、可同步"。
-- 本迁移全部是增量：只加列、只建新表，不删除任何数据、不覆盖任何正文。
-- 旧字段与旧行为保持不变，读接口继续可用。

-- ---------- 1. 历史事实与当前事实分离 ----------
-- 发生时间/记录时间/生效起止/是否当前有效/被谁取代/时间不确定性/来源等级/是否本人确认。
ALTER TABLE lifeos_event ADD COLUMN valid_from TEXT;
ALTER TABLE lifeos_event ADD COLUMN valid_to TEXT;
ALTER TABLE lifeos_event ADD COLUMN is_current INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lifeos_event ADD COLUMN superseded_by TEXT;
ALTER TABLE lifeos_event ADD COLUMN time_uncertainty TEXT;
ALTER TABLE lifeos_event ADD COLUMN source_grade TEXT;              -- primary|indirect|ai_inferred|unknown
ALTER TABLE lifeos_event ADD COLUMN confirmed_by TEXT;
ALTER TABLE lifeos_event ADD COLUMN confirmed_at TEXT;

ALTER TABLE lifeos_person ADD COLUMN valid_from TEXT;
ALTER TABLE lifeos_person ADD COLUMN valid_to TEXT;
ALTER TABLE lifeos_person ADD COLUMN is_current INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lifeos_person ADD COLUMN superseded_by TEXT;
ALTER TABLE lifeos_person ADD COLUMN time_uncertainty TEXT;
ALTER TABLE lifeos_person ADD COLUMN source_grade TEXT;
ALTER TABLE lifeos_person ADD COLUMN confirmed_by TEXT;
ALTER TABLE lifeos_person ADD COLUMN confirmed_at TEXT;

ALTER TABLE lifeos_document ADD COLUMN is_current INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lifeos_document ADD COLUMN superseded_by TEXT;
ALTER TABLE lifeos_document ADD COLUMN source_grade TEXT;
ALTER TABLE lifeos_document ADD COLUMN confirmed_by TEXT;
ALTER TABLE lifeos_document ADD COLUMN confirmed_at TEXT;
ALTER TABLE lifeos_document ADD COLUMN origin_layer TEXT;           -- raw|clean|analysis|system
ALTER TABLE lifeos_document ADD COLUMN origin_location TEXT;        -- 原件位置/相对路径（可离线保存）

-- ---------- 2. 版本历史：任何重要修改都留快照，可回滚不丢历史 ----------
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
CREATE INDEX IF NOT EXISTS idx_record_version_op ON lifeos_record_version (operation_id);
CREATE INDEX IF NOT EXISTS idx_record_version_time ON lifeos_record_version (created_at);

-- ---------- 3. 操作日志与幂等：每个写操作一个 operation_id ----------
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
CREATE INDEX IF NOT EXISTS idx_operation_time ON lifeos_operation (created_at);
CREATE INDEX IF NOT EXISTS idx_operation_entity ON lifeos_operation (entity_type, entity_id);

-- ---------- 4. 人物身份解析：永久 ID + 别名 + 跨平台标识 + 匹配依据 ----------
-- 禁止只凭姓名相似自动合并：所有合并都必须写 merge_note 且保留原 ID。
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
CREATE INDEX IF NOT EXISTS idx_person_alias_per ON lifeos_person_alias (per_id);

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

-- ---------- 5. 关系变更历史（谁在什么时候把谁改成什么，之前是什么） ----------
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
CREATE INDEX IF NOT EXISTS idx_relation_change_per ON lifeos_relation_change (per_id);

-- ---------- 6. 派生数据失效：原事实被纠正后，谁需要重算 ----------
-- 只标记，不自动改：AI 推断结果不能因为旧事实被纠正就继续当作当前事实。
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
CREATE INDEX IF NOT EXISTS idx_derivation_source ON lifeos_derivation (source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_derivation_stale ON lifeos_derivation (needs_recompute);

-- ---------- 7. 缓存一致性：D1 权威，KV 只是缓存 ----------
-- KV 写失败或需要重建时，落一条待重建任务，由 cron 与自检消费。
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
CREATE INDEX IF NOT EXISTS idx_cache_task_status ON lifeos_cache_task (status, created_at);

-- ---------- 8. 同步游标：客户端增量拉取与断点续传 ----------
CREATE TABLE IF NOT EXISTS lifeos_sync_cursor (
  client_id     TEXT NOT NULL,
  entity_type   TEXT NOT NULL,
  cursor_at     TEXT NOT NULL,           -- 已同步到的最大 created_at
  cursor_seq    INTEGER NOT NULL DEFAULT 0,
  updated_at    TEXT NOT NULL,
  PRIMARY KEY (client_id, entity_type)
);

-- ---------- 9. 导入批次台账：每批成功/失败/跳过都有记录 ----------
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
