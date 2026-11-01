-- LifeOS V5.1 · 迁移 0014：把"原话保存 / AI 清洗 / 待用户确认"三件事拆开
--
-- 背景（生产实测）：
--   lifeos_inbox 只有一个 status 字段，同时承担同步、整理、审核三种语义。
--   organizeInboxItem 里 kind 不是 event 的记录一律落 status='needs_review'，
--   即使 AI 明确返回 "needs_review":false,"confidence":"high"
--   （INB-DF3892887B94CE1C / INB-A104014FBABA7EF4 就是这种情况），
--   于是用户看到"待你确认"却没有任何确认入口。
--
-- 本迁移只做加列 + 状态归位 + 审计表，不改写任何 content（原话）与既有实体记录。
-- 原话永远视为已保存：raw_state 恒为 'saved'，它是给读层显示用的显式声明。

ALTER TABLE lifeos_inbox ADD COLUMN raw_state TEXT NOT NULL DEFAULT 'saved';
ALTER TABLE lifeos_inbox ADD COLUMN clean_json TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN clean_at TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN clean_model TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN needs_user_action INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lifeos_inbox ADD COLUMN user_action TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN user_action_at TEXT;
ALTER TABLE lifeos_inbox ADD COLUMN user_action_by TEXT;

CREATE INDEX IF NOT EXISTS idx_inbox_user_action
  ON lifeos_inbox (needs_user_action, received_at DESC);

-- 用户确认/AI 执行操作的审计表：确认、拒绝、修改后确认、字段更正都写这里。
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
CREATE INDEX IF NOT EXISTS idx_action_log_entity ON lifeos_action_log (entity_type, entity_id);

-- ---- 状态归位（先留审计，再改状态）----

-- AI 判定"不需要人确认"的：原话就是记录本身，清洗结果只是分类说明。
INSERT INTO lifeos_action_log
  (log_id, actor, action, entity_type, entity_id, before_json, after_json, reason, created_at)
SELECT 'LOG-V51-' || inbox_id, 'system', 'normalize', 'inbox', inbox_id,
       json_object('status', status, 'needs_user_action', needs_user_action),
       json_object('status', 'organized', 'needs_user_action', 0),
       'V5.1：AI 明确返回 needs_review=false 且非低置信；原话无需用户确认，状态由 needs_review 归位为 organized',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM lifeos_inbox
WHERE status = 'needs_review'
  AND organized_json IS NOT NULL AND json_valid(organized_json)
  AND COALESCE(json_extract(organized_json, '$.needs_review'), 1) = 0
  AND COALESCE(json_extract(organized_json, '$.confidence'), '') <> 'low'
  AND COALESCE(json_extract(organized_json, '$.kind'), '') NOT IN ('person', 'place')
  AND (linked_entity_id IS NULL OR linked_entity_id = '');

UPDATE lifeos_inbox
SET clean_json = organized_json,
    clean_at = COALESCE(processed_at, received_at),
    needs_user_action = 0,
    status = 'organized'
WHERE status = 'needs_review'
  AND organized_json IS NOT NULL AND json_valid(organized_json)
  AND COALESCE(json_extract(organized_json, '$.needs_review'), 1) = 0
  AND COALESCE(json_extract(organized_json, '$.confidence'), '') <> 'low'
  AND COALESCE(json_extract(organized_json, '$.kind'), '') NOT IN ('person', 'place')
  AND (linked_entity_id IS NULL OR linked_entity_id = '');

-- 其余 needs_review：确实是"AI 加工结果待审"，改成不会被误读成"原话待保存"的独立状态。
INSERT INTO lifeos_action_log
  (log_id, actor, action, entity_type, entity_id, before_json, after_json, reason, created_at)
SELECT 'LOG-V51R-' || inbox_id, 'system', 'normalize', 'inbox', inbox_id,
       json_object('status', status),
       json_object('status', 'awaiting_user', 'needs_user_action', 1),
       'V5.1：AI 建议需要本人确认（低置信/人物地点判定/无整理结果），状态改为 awaiting_user 并进入确认队列',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM lifeos_inbox
WHERE status = 'needs_review';

UPDATE lifeos_inbox
SET clean_json = CASE WHEN organized_json IS NOT NULL AND json_valid(organized_json)
                      THEN organized_json ELSE clean_json END,
    clean_at = COALESCE(processed_at, received_at),
    needs_user_action = 1,
    status = 'awaiting_user'
WHERE status = 'needs_review';

-- 已经生成草稿事件的 Inbox：草稿本身需要本人确认才算入档。
INSERT INTO lifeos_action_log
  (log_id, actor, action, entity_type, entity_id, before_json, after_json, reason, created_at)
SELECT 'LOG-V51D-' || i.inbox_id, 'system', 'normalize', 'inbox', i.inbox_id,
       json_object('status', i.status, 'needs_user_action', i.needs_user_action),
       json_object('status', 'awaiting_user', 'needs_user_action', 1, 'draft_event', i.linked_entity_id),
       'V5.1：该 Inbox 生成了未确认草稿事件，需要本人在确认队列里定夺',
       strftime('%Y-%m-%dT%H:%M:%SZ','now')
FROM lifeos_inbox i
JOIN lifeos_event e ON e.event_id = i.linked_entity_id
WHERE i.status = 'organized' AND i.linked_entity_type = 'event'
  AND e.status = 'draft' AND i.needs_user_action = 0;

UPDATE lifeos_inbox
SET needs_user_action = 1, status = 'awaiting_user'
WHERE status = 'organized' AND linked_entity_type = 'event'
  AND linked_entity_id IN (SELECT event_id FROM lifeos_event WHERE status = 'draft');
