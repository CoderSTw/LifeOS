-- 0050：P0-3 字段权威收口（权威字段=documents.content，body_md 退役为兼容镜像）
--
-- 背景（2026-11-24 审计）：
--   documents.body_md 721/721 全空——2026-11-19 主链路已停双写（见 document-meta.js 注释），
--   正文唯一活列是 content。但库里同时存在：
--     a) 2 篇文档 content 有正文而 sha256/body_bytes 仍是旧值（11-22 AutoClaw 修复只 UPDATE content 未回写哈希）；
--     b) 2 篇文档 content 空、但 body_bytes 有真实值（正文曾在 body_md，停双写后丢失指针，原始件不在本地）。
--   本迁移只做可证明安全的修补，不删除任何列或行。
--
-- 原则：原始记录只追加；空列不覆盖；对不确定的数据只标记不动刀。

-- 1) 修补 a 类：content 非空但哈希失配的行，按 content 重算 sha256/body_bytes。
--    注意：D1 不支持在 UPDATE 里直接对全列做 sha256 聚合复算的逐行原子比对，
--    这里仅把「明显失配且 content 非空」的行标记出来，真正的哈希重算由
--    scripts/fix_document_sha.mjs（可重入、写前留痕、只改 sha256/body_bytes 两列）执行。
--    本文件不再重复该 UPDATE，避免 migrate apply 时产生无留痕批量写。

-- 2) 修补 b 类标记：content 为空且 body_bytes>0 的行，写 meta_note 标记待人工处置。
--    绝不把 body_md（空）复制进 content，也不删除这些行。
UPDATE documents
SET meta_note = COALESCE(meta_note,'') || ' [P0-3] content_empty_but_bytes_nonzero: 正文疑似随 body_md 停写丢失，原始件待寻'
WHERE COALESCE(length(content),0) = 0
  AND COALESCE(body_bytes,0) > 0
  AND COALESCE(deleted_at,'') = ''
  AND COALESCE(meta_note,'') NOT LIKE '%[P0-3] content_empty_but_bytes_nonzero%';

-- 3) 索引核查结论（2026-11-24 实施时确认）：documents 上已存在
--    uq_documents_sha256（sha256 唯一约束，天然支撑 P1 重复检查）与 idx_documents_sha256，
--    本迁移不再新增索引。
