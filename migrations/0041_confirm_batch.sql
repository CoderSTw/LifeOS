-- 0041: 确认中心逻辑视图的批量处置留痕表（P1-5，2026-11-23）
-- 背景：低风险「批量采纳」一次最多动 20 条候选。用户拍板一步到位开通批量采纳，
--       代价是必须能一键撤销整批。本表按 batch_id 记每一条处置的 before/after，
--       undo-batch 逐行回滚：候选状态还原 + 若已进小抄则记 pinned_fact_versions 回滚。
--
-- 红线：
--   · 纯审计台账，不存权威事实本体（本体仍在 pinned_proposal/lifeos_event/confirm_cards/pinned_facts）。
--   · before_json/after_json 只存脱敏的定位字段（id、fact_key、status），不复制正文。
--   · 表可整批 DROP 不影响任何档案；误操作靠它回滚，正常处置不依赖它读写。
--
-- 建表：生产走 wrangler d1 execute --remote --command（与 0039/0040 同策略，只建表+登记，不重放历史）。
CREATE TABLE IF NOT EXISTS lifeos_confirm_batch (
  batch_id    TEXT NOT NULL,
  item_type   TEXT NOT NULL,          -- fact / event / correction
  target_ref  TEXT NOT NULL,          -- pinned_proposal.id / lifeos_event.event_id / confirm_cards.id
  fact_key    TEXT,                   -- fact 类：进小抄的键，undo 时拿它 remove
  action      TEXT NOT NULL,          -- accept / reject / dismiss / auto_normalize
  before_status TEXT NOT NULL,        -- 处置前的 status，回滚时写回它
  wrote_fact  INTEGER NOT NULL DEFAULT 0,  -- 1=本次触发了 pinned_facts 写入（accept fact 类）
  created_at  TEXT NOT NULL,
  undone_at   TEXT,
  PRIMARY KEY (batch_id, item_type, target_ref)
);
CREATE INDEX IF NOT EXISTS idx_confirm_batch_time ON lifeos_confirm_batch(created_at);
CREATE INDEX IF NOT EXISTS idx_confirm_batch_undone ON lifeos_confirm_batch(undone_at, batch_id);
