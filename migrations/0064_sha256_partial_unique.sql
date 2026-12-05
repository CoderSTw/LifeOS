-- 0064: sha256 唯一索引改为「非空才唯一」（2026-12-05 手机上传删除横幅 bug）
--
-- 根因：待确认 md 被摘空后整篇软删，写入的是 sha256=''（列 NOT NULL，没法写 NULL）。
-- 0020 建的是全列唯一索引，所有空壳行的 '' 互相撞——2026-11-30 的旧空壳
-- （手机上传/待确认/2026-11.md）让 12-05 的删除 UPDATE 必炸
-- `UNIQUE constraint failed: documents.sha256`，条目永远删不掉，横幅反复出现。
--
-- 查重语义不受影响：上传去重的 sha256 来自真实内容，永远是非空哈希；
-- 空串只是「已清空」的占位，本来就不该参与唯一性。
DROP INDEX IF EXISTS uq_documents_sha256;

CREATE UNIQUE INDEX IF NOT EXISTS uq_documents_sha256
  ON documents(sha256) WHERE COALESCE(sha256, '') <> '';
