# Phase 3B · P1 认证升级报告

> 生成时间：2026-10-31
> 范围：**本地实现与本地验证**。未登录 Cloudflare、未创建远程资源、未使用任何真实凭证。
> 本报告描述的所有凭证均为**虚构测试凭证**，仅在本地内存中生成，测试结束即丢弃。

---

## 1. 要解决的问题

Phase 3A 结束时，认证是这样工作的：三个角色（read / write / admin）各自对应**一个长期有效**的静态 Token，写在 `.dev.vars` 的 `AUTH_TOKENS` 里，所有调用方共用。

三个具体缺陷：

| 缺陷 | 后果 |
|---|---|
| 多客户端共用同一 Token | 无法区分「谁」在调用，审计日志只有角色没有身份 |
| 有效期到 2099 年 | 一旦泄露，攻击者可长期使用 |
| 无法单独作废 | 撤销某个 Token 等于撤销该角色下所有客户端 |

Phase 3A 的补救只是把明文换成 SHA-256 哈希 —— 这**只解决"静态文件泄露"，没有解决"身份粒度"和"可吊销"**。
本阶段（P1）要解决的是后两个。

---

## 2. 方案选型

### 2.1 三个候选

| 方案 | 能否满足"独立吊销" | 复杂度 | 结论 |
|---|---|---|---|
| A. 继续用环境变量表，只是拆成多个 Token | ❌ 改环境变量要重新部署，不是运行时吊销 | 低 | 淘汰 |
| B. **D1 存凭证元数据 + 哈希**（本方案） | ✅ UPDATE 一行即吊销 | 中 | **采用** |
| C. 短期 JWT + 刷新令牌 | ✅ 但需要签发端与时钟同步，且无法"立即"吊销（JWT 自包含） | 高 | 留作后续 |

### 2.2 为什么选 D1 而不是 KV

| 维度 | D1 | KV |
|---|---|---|
| 一致性 | 强一致（单主库） | 最终一致，**吊销可能延迟数十秒** |
| 查询方式 | 按唯一索引单行命中 | 只能按 key 精确取 |
| 吊销时效 | 立即 | 有传播窗口 |

**吊销必须立即生效，所以选 D1。** 如果用 KV 存凭证，撤销后攻击者仍可能在整个传播窗口内继续访问——这恰好是 P1 要消除的风险。

### 2.3 为什么不直接用 Cloudflare Access

Cloudflare Access 是**面向人类用户**的零信任网关（浏览器 SSO、服务令牌），适合保护内部 Web 应用。
本项目要保护的是**机器对机器的 API 调用**（AI 客户端），需要"每个客户端一个凭证 + 程序化管理"。
Access 的 Service Token 虽然也能做到，但：

- 凭证生命周期由 Cloudflare 面板管理，无法通过 API 自助轮换
- 无法把"客户端身份"映射到本项目自己的权限模型（read/write/admin）
- 免费版有席位限制

**结论：Access 不适合作为第一阶段主认证方式**，可作为将来"管理后台加一层 SSO"的补充。

---

## 3. 数据模型

新增 migration：`migrations/0005_phase3b_auth_clients.sql`（编号接在已应用的 0004 之后，未修改任何历史 migration）。

### 3.1 `auth_clients` —— 客户端身份

| 列 | 类型 | 说明 |
|---|---|---|
| `client_id` | TEXT PK | 客户端标识，如 `p1-alpha`，正则 `^[a-z0-9][a-z0-9_-]{2,40}$` |
| `name` | TEXT NOT NULL | 显示名 |
| `role` | TEXT NOT NULL | `read` / `write` / `admin`（CHECK 约束） |
| `status` | TEXT NOT NULL | `active` / `revoked`（CHECK 约束） |
| `created_at` / `updated_at` | TEXT NOT NULL | ISO 8601 |
| `revoked_at` | TEXT | 吊销时间 |

### 3.2 `auth_credentials` —— 凭证（一个客户端可有多代）

| 列 | 类型 | 说明 |
|---|---|---|
| `credential_id` | TEXT PK | 如 `cred_7793ed39f7e5e997` |
| `client_id` | TEXT NOT NULL | 外键 → `auth_clients` |
| `key_hash` | TEXT NOT NULL **UNIQUE** | 凭证的 SHA-256 十六进制（64 字符），**唯一索引是认证热路径** |
| `key_prefix` | TEXT NOT NULL | 前 12 字符，仅供运维识别与掩码，**不能用于认证** |
| `generation` | INTEGER | 第几代，轮换时 +1 |
| `status` | TEXT NOT NULL | `active` / `rotated` / `revoked` |
| `created_at` / `expires_at` / `revoked_at` / `rotated_at` | TEXT | 时间戳 |

### 3.3 审计日志扩展

`test_auth_log` 增加两列（`ALTER TABLE ADD COLUMN`，不改动原有列）：

- `client_id` —— 谁
- `credential_id` —— 用哪一代凭证

**只记标识，不记任何凭证材料。**

---

## 4. 凭证格式与生成

```
lc_ + base64url(32 字节 CSPRNG 随机数)   →  共 46 字符
```

生成实现（Worker 内，`crypto.getRandomValues`）：

```js
function generateCredentialSecret() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  // → base64url，前缀 lc_
  return "lc_" + b64;
}
```

- **熵**：256 位，暴力枚举不可行
- **前缀 `lc_`**：便于密钥扫描工具（如 GitHub secret scanning 自定义规则）识别
- **明文只在创建/轮换的 HTTP 响应里出现一次**，服务端只存哈希，之后**无法取回**

---

## 5. 认证流程

```
Authorization: Bearer lc_xxxxx
        │
        ├─ 无 header / 非 Bearer 格式  → 401 missing_token（不查 D1）
        │
        ├─ SHA-256(secret) = hash
        │
        ├─ SELECT c.client_id, c.role, c.status, k.credential_id, k.status, k.expires_at
        │    FROM auth_credentials k JOIN auth_clients c ON c.client_id = k.client_id
        │   WHERE k.key_hash = ?              ← 唯一索引，单行命中
        │
        ├─ 无记录                       → 401 invalid_token
        ├─ client.status != active      → 401 client_revoked
        ├─ cred.status == rotated       → 401 credential_rotated
        ├─ cred.status == revoked       → 401 credential_revoked
        ├─ expires_at 已过期            → 401 token_expired
        ├─ role 不在 read/write/admin   → 401 invalid_role
        │
        └─ 通过 → { role, clientId, credentialId }
                        │
                        └─ 交给既有三级权限模型（read < write < admin）
```

**权限模型完全未改动**，仍是 Phase 2E 的 `ROLE_RANK` / `ACTION_RANK` 比较，`guard()` 是唯一入口。

### 5.1 两种模式并存

新增环境变量 `AUTH_MODE`：

| 值 | 行为 | 用途 |
|---|---|---|
| `static`（**默认**） | 走 `AUTH_TOKENS` 环境变量表，即 Phase 2E/3A 原逻辑 | 本地开发、回归测试向后兼容 |
| `d1` | 走 `auth_clients` + `auth_credentials` | P1 新体系 |

**默认值是 `static`**，这是刻意选择：保证 Phase 2B–2E、3A 的全部既有测试在不改一行的情况下继续通过（见回归报告）。

---

## 6. 吊销与轮换

### 6.1 三种粒度的吊销

| 操作 | 端点 | 语义 | 生效范围 |
|---|---|---|---|
| 吊销**单个凭证** | `DELETE /api/admin/clients/{id}/credentials/{credId}` | 该代凭证作废，客户端其他代不受影响 | 立即 |
| 吊销**整个客户端** | `DELETE /api/admin/clients/{id}` | 客户端 + 其全部凭证作废 | 立即 |
| 轮换（隐式吊销旧代） | `POST /api/admin/clients/{id}/rotate` | 新代生效，旧代转 `rotated` | 立即 |

### 6.2 轮换的原子性

轮换由**两条语句组成一个 D1 batch**（D1 batch 是单事务，Phase 2D 已实测验证）：

```sql
-- ① 插入新代：仅当该客户端还存在 active 凭证时才插入
INSERT INTO auth_credentials (...)
SELECT ?, ?, ?, ?, (SELECT MAX(generation)+1 FROM auth_credentials WHERE client_id=?), 'active', ?, ?
WHERE EXISTS (SELECT 1 FROM auth_credentials WHERE client_id=? AND status='active');

-- ② 把旧代标记为 rotated（排除刚插入的那条）
UPDATE auth_credentials SET status='rotated', rotated_at=?
 WHERE client_id=? AND status='active' AND credential_id<>?;
```

关键点：**① 的 `WHERE EXISTS` 让"没有可轮换凭证"的情况不会产生任何副作用**（插入 0 行 → 直接返回 409 `no_active_credential`），
避免并发轮换时产生两个 active 凭证。

### 6.3 自吊销保护

`DELETE /api/admin/clients/{自己}` 返回 `400 self_revoke_forbidden`，防止管理员误操作把自己锁在门外。

---

## 7. 缓存窗口与一致性（必须说清）

### 7.1 本地实测：**吊销窗口 = 0**

本实现**没有任何缓存层**。每个请求都实时查 D1。
实测证据（P26 / P39 / P40）：

```
吊销 alpha 后立刻请求          → 401 client_revoked
吊销前并发 10 请求             → 200:10
吊销后并发 10 请求             → 401:10
```

**结论：本地环境下吊销是立即生效的，窗口为 0。**

### 7.2 云端可能存在的延迟（待实测）

D1 在云端有读复制（read replication）机制。若生产环境启用读复制且请求被路由到只读副本，**吊销写入到副本可见之间可能存在延迟**。

本项目当前**未使用** `withSession()` 等会话一致性 API，默认读写走主库，理论上仍是强一致。但这一点**只能在真实云端验证**，本地 miniflare 无读复制，无法模拟。

**因此本报告不声称"云端吊销窗口为 0"**，标记为：`云端待实测`。

### 7.3 为什么不做缓存

加一层内存缓存（比如 30 秒 TTL）能把 D1 读量降一个量级，但代价是**吊销延迟 30 秒**——正好抵消 P1 的核心目标。本阶段选择**正确性优先**。

若将来确实需要降本，可考虑：
- 只缓存"通过"结果、不缓存"拒绝"结果（缩小风险面）
- 缓存 TTL 设为 5 秒以内
- 任一凭证被吊销时，通过 Durable Object 广播失效信号

以上均未实现，属后续优化。

---

## 8. D1 查询开销与费用

### 8.1 每请求查询次数（本阶段做过一次优化）

| 场景 | 优化前 | 优化后 |
|---|---|---|
| `/api/*` 已认证请求 | **2 次** D1 读（限流取 key 一次 + 鉴权一次） | **1 次** |
| `/mcp` 已认证请求 | 2 次 | **1 次** |
| 无 Token 请求 | 0 次 | 0 次 |
| `/health` | 0 次（豁免鉴权与限流） | 0 次 |

优化方式：在 `handleRequest` 里**只认证一次**，把结果传给限流 key 计算和 `guard()`，不再各自重复认证。

这是本阶段自查发现的真实开销问题——原实现在 `rateLimitKey()` 里又调了一次 `authenticate()`，
在 `static` 模式下无感（纯内存比较），但切到 `d1` 模式后**每个请求白多一次 D1 读**，直接翻倍计费。

### 8.2 量级估算

D1 免费额度：**5,000,000 行读 / 天**，**100,000 行写 / 天**。

- 认证查询走唯一索引，命中 1 行（JOIN 2 表，计约 1–2 行读）
- 按 1.5 行/请求保守估算 → **约 330 万次认证请求/天** 才触及免费上限
- 而生产限流是 120 次/分钟/客户端 → 单客户端理论上限 172,800 次/天

**结论：正常使用下，认证查询不是费用瓶颈。** 真正的费用风险在别处（见 §8.3）。

### 8.3 真正的费用风险（不在认证）

| 风险点 | 说明 |
|---|---|
| 三存储串行写入 | 一次联合写入 = D1 写 + KV 写 + R2 写，免费版 CPU 10ms/请求可能吃紧 |
| 审计日志 | 每个非读操作插一行，`test_auth_log` 已累积 1,544 行；靠 Cron 每日清理 |
| 失败认证的 D1 读 | 无效 Token 也会触发 1 次索引查询，可被用于刷读量——由全局限流兜底 |

---

## 9. 安全边界

### 9.1 为什么用 SHA-256 而不是 bcrypt / Argon2

| 前提 | 结论 |
|---|---|
| 凭证是 **256 位真随机**，不是人类密码 | 不存在字典/彩虹表攻击面，无需慢哈希 |
| 慢哈希（bcrypt 迭代 10+ 轮） | 在 Worker 里会吃掉几十毫秒 CPU，**直接违反 Workers CPU 限制** |
| 认证需按哈希查索引 | 慢哈希会引入随机盐 → 无法按哈希建唯一索引查询 |

**因此 SHA-256 是这类"高熵 API Key"的正确选择**，与密码存储场景不同。
但必须说明：**它不等同于"完整的生产认证体系"**（见 §10）。

### 9.2 已实现的防护

| 防护 | 实现 |
|---|---|
| 不存明文 | D1 只有 `key_hash` 与 `key_prefix` |
| 响应不返回哈希 | 所有管理接口显式不 SELECT `key_hash` |
| 明文只出现一次 | 创建/轮换响应中的 `secret` 字段，附 `warning: secret_shown_once` |
| 日志脱敏 | `maskToken()` 输出 `lc_KRA99****5ako` 形式 |
| 错误不泄露内部 | 认证失败统一返回 `{error: <code>}`，不含 SQL/堆栈/表名 |
| 时间侧信道 | `static` 模式用常量时间比较 + 遍历不提前退出；`d1` 模式先算哈希再查索引，比较过程不涉及明文 |
| 客户端 ID 校验 | 正则限制字符集，防止注入日志/路径 |

### 9.3 未实现（明确列出）

| 缺口 | 影响 | 建议 |
|---|---|---|
| 无"最近使用时间"记录 | 无法识别僵尸凭证 | 加 `last_used_at`（需权衡写放大） |
| 无自动轮换 | 需人工调用 rotate | 用 Cron 每月提醒或自动轮换 |
| 无 IP / UA 绑定 | 凭证泄露后可在任意位置使用 | 可选加 `allowed_origins` |
| 无认证失败专项限流 | 靠全局限流兜底（120/分钟/IP） | 加"每 IP 每分钟失败次数"阈值 |
| 无短期令牌 + 刷新 | 仍是长期 API Key 模型 | 如需"15 分钟有效期"需引入签发端 |
| 无 pepper（服务端密钥） | D1 若整体泄露，哈希仍不可逆（256 位随机），风险低 | 可选 `HMAC(secret, PEPPER)` |

---

## 10. 引导（bootstrap）问题

**新部署的库是空的，没有任何客户端，怎么创建第一个 admin？**

本阶段采用的方案（本地已验证，云端同理）：

1. 本地用 `crypto` 生成随机 secret
2. 计算 SHA-256
3. 通过 `wrangler d1 execute <db> --command="INSERT INTO auth_clients ...; INSERT INTO auth_credentials ..."` 写入
4. 用这个 admin 客户端调用 `POST /api/admin/clients` 创建其余客户端
5. 播种完成后，`AUTH_TOKENS` 环境变量可以彻底删除

**明文 secret 全程不落盘、不入库、不进日志**——测试脚本只在内存里持有它。

> 这是本阶段唯一需要"带外"操作的一步。云端部署时必须由人工执行一次，之后即可全 API 化。
> 已在 `wrangler.production.jsonc.example` 中写入说明。

---

## 11. 本地验证结论

| 能力 | 状态 | 证据 |
|---|---|---|
| 每个客户端独立凭证 | **已实现并验证** | P2/P3/P4：alpha 与 beta 各自 secret 不同 |
| 独立身份 | **已实现并验证** | P8/P9/P10：whoami 返回各自 client_id 与 role |
| 不可冒用他人身份 | **已实现并验证** | P11/P12/P13：伪造 `X-Client-Id`/`X-Role`/URL 参数均无效 |
| 单独吊销某一客户端 | **已实现并验证** | P25/P26/P27：吊销 A，A 立刻 401，B 不受影响 |
| 凭证轮换，旧凭证失效 | **已实现并验证** | P30/P31/P32/P33：旧 401 `credential_rotated`，新 200，generation=2 |
| 单凭证吊销不影响同客户端其他代 | **已实现并验证** | P37/P38 |
| 不存明文 | **已实现并验证** | P41/P43：日志 200 行、DB 全表扫描，0 命中 |
| 只存哈希 | **已实现并验证** | P44：5+ 行均为 64 位十六进制 |
| 响应不泄露哈希/明文 | **已实现并验证** | P29/P34/P45 |
| 三级权限模型保持 | **已实现并验证** | P14–P19：read 读通、写/删/管理全 403；write 可写不可管理 |
| 并发下认证状态正确 | **已实现并验证** | P39/P40：10 并发全 200 → 吊销后 10 并发全 401 |
| 吊销窗口 | **本地 0**，云端待实测 | 见 §7 |

---

## 12. 云端待实测清单

| # | 事项 | 为什么本地测不了 |
|---|---|---|
| D1 | 真实 D1 上的索引查询延迟 | 本地 SQLite 无网络往返 |
| D2 | 吊销在读复制场景下的传播延迟 | miniflare 无读复制 |
| D3 | `crypto.getRandomValues` 在云端 runtime 的熵源质量 | 本地由操作系统提供，云端 runtime 需实测 |
| D4 | 播种 SQL 在 `--remote` 下的行为 | 未执行任何远程命令 |
| D5 | 大量客户端（>100）时的查询性能 | 本地只有 7 个 |
| D6 | D1 免费额度在真实流量下的消耗 | 无真实流量 |

---

## 13. 结论

**P1 认证已在本地真正实现，不是"给三个 Token 做哈希"。**

判断依据（可复核）：

1. 凭证存放在 **D1 表**里，不是环境变量 —— 所以能运行时增删改
2. 每个客户端有**独立的 client_id + 独立哈希** —— 所以能区分身份
3. 吊销是**一条 UPDATE**，不是重新部署 —— 所以能立即生效
4. 轮换产生**新一代凭证**并原子地把旧代转 `rotated` —— 所以旧凭证真正失效
5. 有 48 项自动化断言覆盖上述行为，全部有真实 HTTP 状态码与响应体为证

**同时必须明确：这不是一个完整的企业级认证系统。**
它没有短期令牌、没有自动轮换、没有 IP 绑定、没有独立的失败限流。
它是「每客户端独立、可吊销、可轮换、不存明文」的**最小可行方案**，
足以支撑「少量 AI 客户端接入个人数据」的场景，但**不足以支撑多租户或对外商业服务**。
