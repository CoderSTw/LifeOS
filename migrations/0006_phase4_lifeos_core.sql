-- ============================================================
-- LifeOS Phase 4.1 · 正式结构化档案表（核心）
--
-- 只新增 lifeos_* 表；不修改、不删除任何 test_* 或 auth_* 表。
-- 所有 ID 沿用 LifeOS V4 稳定 ID（PER/EVT/PLC/EVD/LEAD）或路径派生（DOC-/SELF-）。
--
-- 本文件在 Phase 4.1 中**仅用于本地隔离库验证**，未应用到生产 D1。
-- ============================================================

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
);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_group  ON lifeos_person (relation_group);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_status ON lifeos_person (status);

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
);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_date   ON lifeos_event (date);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_prec   ON lifeos_event (date_precision);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_cat    ON lifeos_event (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_stage  ON lifeos_event (life_stage);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_status ON lifeos_event (status);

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
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_entity ON lifeos_conflict (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_status ON lifeos_conflict (resolution_status);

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
CREATE INDEX IF NOT EXISTS idx_lifeos_ep_person ON lifeos_event_person (per_id);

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
CREATE INDEX IF NOT EXISTS idx_lifeos_epl_place ON lifeos_event_place (plc_id);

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
);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_cat   ON lifeos_document (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_sha   ON lifeos_document (sha256);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_ent   ON lifeos_document (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_adopt ON lifeos_document (adoption_status);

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
