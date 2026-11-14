-- 0036: 每日额度批处理的两张产出表
-- 1) pinned_proposal：AI 从档案里抽、且至少被 2 份独立来源对照的「简短事实」候选。
--    绝不自动进 active 小抄；只在你点「采纳」后才写进 pinned_facts（小抄会整表注入每次提示词，必须人来把关）。
-- 2) lifeos_gap：系统主动想问你的问题。kind=timeline 是经历时间线的缺口；kind=followup 是
--    你以前随口说要做、却没下文的事。你回答后写回记录/待办，问题标 answered。

CREATE TABLE IF NOT EXISTS pinned_proposal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fact_key TEXT NOT NULL,
  value TEXT NOT NULL,
  evidence_json TEXT,            -- 对照来源清单 [{doc,title,path}]
  sources INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending / accepted / rejected
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pinned_proposal_status ON pinned_proposal(status, created_at);

CREATE TABLE IF NOT EXISTS lifeos_gap (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,            -- timeline / followup
  domain TEXT,                   -- 教育/职业/感情/居住/健康/财务/其它
  question TEXT NOT NULL,
  hint TEXT,                     -- 触发它的那句原话或线索
  status TEXT NOT NULL DEFAULT 'pending',  -- pending / answered / dismissed
  answer_inbox_id TEXT,
  created_at TEXT NOT NULL,
  answered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_lifeos_gap_status ON lifeos_gap(status, created_at);
