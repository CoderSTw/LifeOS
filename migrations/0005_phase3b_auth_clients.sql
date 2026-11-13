-- Phase 3B / P1：每客户端独立凭证体系
-- 只新增表与列，不修改、不删除任何既有表或数据。
--
-- 设计要点：
--   1) auth_clients     —— 客户端身份（谁），含角色与吊销状态
--   2) auth_credentials —— 凭证（凭据），一个客户端可有多代凭证，支持轮换与单独吊销
--   3) 凭证只存 SHA-256 哈希，永不存明文
--   4) 认证按 key_hash 唯一索引单行命中，O(1) 查询

CREATE TABLE IF NOT EXISTS auth_clients (
  client_id   TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('read', 'write', 'admin')),
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,
  revoked_at  TEXT
);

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

CREATE INDEX IF NOT EXISTS idx_auth_credentials_client ON auth_credentials (client_id);
CREATE INDEX IF NOT EXISTS idx_auth_credentials_status ON auth_credentials (status);

-- 审计日志补记客户端与凭证标识（仅标识，不含任何凭证材料）
ALTER TABLE test_auth_log ADD COLUMN client_id TEXT;
ALTER TABLE test_auth_log ADD COLUMN credential_id TEXT;
