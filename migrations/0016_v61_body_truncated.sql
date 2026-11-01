-- LifeOS V6.1 · 正文截断必须留痕（对应用户要求"无正文必须标正文未导入"的延伸）
-- body_truncated=1 表示云端只存了单条上限的前 120000 字，完整原文仍在本地原件路径。
ALTER TABLE lifeos_document ADD COLUMN body_truncated INTEGER NOT NULL DEFAULT 0;
