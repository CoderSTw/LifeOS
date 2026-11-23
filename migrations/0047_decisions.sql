-- 0047：P4 决策历史与结果反馈闭环
-- lifeos_decisions：保存"当时的判断"，禁止事后美化——修改走版本表留痕。
-- status 状态机：draft→confirmed→tracking→reviewed→completed（+ abandoned/changed/unresolved 终态）
-- 决策经验须可回溯：source_refs 存来源（哪次讨论/哪些档案），经验库展示历史来源不把一次决策当普遍规律。
CREATE TABLE IF NOT EXISTS lifeos_decisions (
  decision_id     TEXT PRIMARY KEY,          -- "DC-<ts>"
  background      TEXT,                      -- 背景：当时处境
  problem         TEXT NOT NULL,             -- 要决的问题
  options_json    TEXT NOT NULL DEFAULT '[]',-- 备选项数组（[{name,pros,cons}]）
  chosen_option   TEXT,                      -- 选了哪个（confirmed 后必填）
  reasons         TEXT,                      -- 当时的理由（必须存原样）
  constraints     TEXT,                      -- 当时约束（钱/时间/人）
  expected_outcome TEXT,                     -- 预期结果（复盘时对读）
  risks           TEXT,                      -- 当时识别的风险
  confidence      INTEGER,                   -- 当时把握 0-100
  decided_at      TEXT,                      -- 决策日期
  review_at       TEXT,                      -- 计划复盘日期
  status          TEXT NOT NULL DEFAULT 'draft',
  source_refs     TEXT,                      -- 来源引用 JSON（讨论/档案/记忆层）
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dec_status ON lifeos_decisions (status, review_at);

-- 修改留版本（"必须保存当时的判断，不得事后美化"的唯一保障）
CREATE TABLE IF NOT EXISTS lifeos_decision_versions (
  version_id      TEXT PRIMARY KEY,
  decision_id     TEXT NOT NULL,
  snapshot_json   TEXT NOT NULL,             -- 修改前的完整快照
  change_note     TEXT,                      -- 为什么改（可选）
  changed_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decver ON lifeos_decision_versions (decision_id);

-- 复盘：expected vs actual，学的是"判断方法"不是"选对选错"。
-- outcome_rating 四种判定：better_than_expected / as_expected / worse_than_expected / too_early_to_tell
CREATE TABLE IF NOT EXISTS lifeos_decision_reviews (
  review_id       TEXT PRIMARY KEY,
  decision_id     TEXT NOT NULL,
  expected        TEXT,                      -- 当时预期（从 decisions 快照）
  actual          TEXT NOT NULL,             -- 实际结果
  outcome_rating  TEXT NOT NULL,             -- 四种判定之一
  unexpected_events TEXT,                    -- 意料之外的变量
  user_reflection TEXT,                      -- 本人反思原话（AI 不代写）
  evidence_refs   TEXT,                      -- 佐证引用
  cognition_update_candidate TEXT,           -- 认知更新候选（进 L2/L3 前须人确认）
  reviewed_at     TEXT NOT NULL,
  created_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_decreview ON lifeos_decision_reviews (decision_id);
