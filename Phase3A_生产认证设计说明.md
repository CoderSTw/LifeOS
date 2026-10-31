# Phase 3A：生产认证设计说明

- 对应问题：审计报告 B3（生产 token 方案未就绪）
- 状态：**最小可行方案已实现并测试；完整生产体系仅完成设计**
- 边界：本文所有凭证均为**虚构测试凭证**，未生成任何真实生产密钥

> **重要声明**：把 token 换成 SHA-256 哈希，**不等于**建立了完整的生产认证体系。
> 哈希只解决"静态存储泄露"这一个问题。身份生命周期、吊销、轮换、审计告警、
> 多客户端隔离、速率防护等仍是独立且必须的工程问题。

---

## 一、现状评估（修复前）

| 维度 | 修复前状态 | 问题 |
|---|---|---|
| 存储位置 | `.dev.vars` 明文文件 | 任何能读文件的人都能拿到 |
| 凭证形式 | 明文 token（`lct_*`，21 字符） | 强度尚可，但明文存储 |
| 有效期 | 至 `2099-01-01` | **长期有效，泄露即永久可用** |
| 轮换 | 无 | 只能整体替换 |
| 吊销 | 无 | 无法单独作废某个客户端 |
| 比较方式 | `t.token === token` | **非常量时间**，理论时序侧信道 |
| 多客户端 | 5 个固定角色 token | 无法按客户端隔离与追溯 |
| 审计 | 有 `test_auth_log`（掩码） | 无告警、无保留策略（已由 B13 补） |
| 限流 | 无 | 已由 B10 补 |

---

## 二、本次实现的最小可行方案

### 2.1 常量时间比较

```js
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}
```

**边界**：JavaScript 无法保证编译器/JIT 不优化循环，因此在 Workers 运行时里只能做到"**接近**常量时间"。真正的恒定时间需要底层原语支持。

### 2.2 遍历全表不提前退出

```js
for (const t of table) {
  const hit = ...;
  if (hit && entry === null) entry = t;   // 不 break
}
```

**目的**：避免"命中越早返回越快"的时序差异。

### 2.3 哈希凭证模式

| 项目 | 取值 |
|---|---|
| 开关 | `AUTH_TOKEN_MODE=hashed`（默认 `plain`） |
| 算法 | **SHA-256**（`crypto.subtle.digest`，WebCrypto） |
| 编码 | 十六进制小写，64 字符 |
| 存储字段 | `token_sha256` |
| 比较 | 计算待验证 token 的 SHA-256，再与存储值做常量时间比较 |
| 凭证结构 | `{"id","token_sha256","role","expires_at"}` |

**为什么选 SHA-256 而不是 bcrypt/argon2**：

| 考虑 | 说明 |
|---|---|
| 可行性 | Workers 的 WebCrypto 只有 SHA 系列；bcrypt/argon2 需要 WASM 或纯 JS 实现，增加体积与延迟 |
| 必要性 | 这里保护的是**高熵随机 token**（21+ 字符），不是人类密码。高熵值不需要慢哈希 |
| 若将来支持用户密码 | **必须**改用慢哈希（bcrypt/scrypt/argon2），SHA-256 绝不可用于密码 |

**SHA-256 的实际安全边界**：

- ✅ 防止"数据库/配置文件泄露后直接拿到明文 token"
- ❌ **不防**暴力破解（对高熵 token 本来也不需要）
- ❌ **不解决**过期、吊销、轮换、多客户端隔离
- ❌ **不防**内存转储、日志误打印、传输层窃听（后者靠 HTTPS）

### 2.4 实测结果

生产模式套件 16/16 PASS，其中认证相关 7 项：

| 测试 | 结果 |
|---|---|
| hashed 模式 read token 认证成功 | ✅ 200 role=read |
| 拒绝错误 token | ✅ 401 invalid_token |
| 校验过期 | ✅ 401 token_expired |
| 校验非法角色 | ✅ 401 invalid_role |
| admin token 可用 | ✅ role=admin |
| 响应不含完整 token | ✅ 仅掩码 |
| 响应不含哈希 | ✅ 无 64 位十六进制 |

---

## 三、完整生产方案设计（未实现）

### 3.1 目标模型：每客户端独立凭证

```
┌─────────────┐
│ 客户端 A     │──token A──┐
│ (个人助手)   │           │
├─────────────┤           ├──→ Worker ──→ D1/KV/R2
│ 客户端 B     │──token B──┤      │
│ (数据分析)   │           │      └──→ auth_log（按 client_id 记录）
├─────────────┤           │
│ 客户端 C     │──token C──┘
│ (只读查询)   │
└─────────────┘
```

**每个客户端独立凭证的要素**：

| 字段 | 说明 |
|---|---|
| `client_id` | 唯一标识（如 `cli-personal-assistant`） |
| `token_sha256` | 凭证哈希 |
| `role` | read / write / admin |
| `scopes` | 可访问的数据域（如 `["records","events"]`） |
| `issued_at` / `expires_at` | 生命周期 |
| `rotated_from` | 轮换血缘（可选） |
| `revoked_at` | 吊销时间（null 表示有效） |
| `last_used_at` | 最近使用时间（用于识别僵尸凭证） |

**存储位置**：D1 表 `auth_clients`（不是 KV——需要强一致与可查询）。

### 3.2 吊销设计

| 方案 | 机制 | 延迟 | 复杂度 |
|---|---|---|---|
| **A. 数据库查表**（推荐起步） | 每次请求查 `auth_clients.revoked_at IS NULL` | 立即 | 低（但每请求一次 D1 读） |
| **B. 版本号 + 缓存** | 凭证带 `ver`，Worker 缓存 `client_id→ver`，版本不符即拒绝 | ≤ 缓存 TTL | 中 |
| **C. KV 黑名单** | 吊销时写入 KV，请求时查 | 最终一致（最长 60s） | 中 |

**建议**：起步用 A（简单、立即生效）；流量上来后用 B（缓存 + 版本号）。

**必须提供**：`wrangler d1 execute --command="UPDATE auth_clients SET revoked_at=... WHERE client_id=..."` 的一键吊销流程。

### 3.3 轮换设计

```
1. 生成新 token（32 字节随机，base32/hex）
2. 在 auth_clients 插入新行，rotated_from = 旧 client_id
3. 旧凭证进入"宽限期"（如 7 天），期间两者都可用
4. 宽限期结束，旧凭证 revoked_at 置为当前时间
5. 客户端切换到新 token
```

**为什么需要宽限期**：避免轮换瞬间所有客户端中断。

### 3.4 短期令牌方案（可选，未实现）

如果未来需要"短时授权"（如临时给某个 AI 会话开 1 小时权限）：

**签发流程**

```
POST /api/admin/tokens   (admin only)
  { client_id, role, scopes, ttl_seconds }
  → 生成随机 secret
  → 存 SHA-256(secret) + expires_at 到 D1
  → 返回明文 secret（仅此一次）
```

**验证流程**

```
请求 → 取 Bearer → SHA-256 → 查 D1 → 校验 expires_at/revoked_at/scopes → 放行
```

**过期与刷新**

| 项 | 设计 |
|---|---|
| 过期判定 | `Date.now() > expires_at` → 401 `token_expired`（当前已实现） |
| 刷新 | 不支持自动续期；到期前用 admin 签发新 token |
| 时钟偏移 | 允许 ±60 秒容差 |

**为什么不建议第一版就做短期令牌**：

1. Worker 无状态，每次请求都要查 D1，增加延迟与读配额消耗
2. 个人自用场景下，长期凭证 + 严格隔离 + 可吊销，风险已可控
3. 短期令牌需要签发端点，本身成为新的攻击面
4. **先做对"每客户端独立 + 可吊销"，比追求"短期"更重要**

---

## 四、Cloudflare Access 评估

### 4.1 它是什么

Cloudflare Access 是零信任访问代理：在 Worker 之前做身份验证（Google/GitHub/OTP 等），通过后注入 `Cf-Access-Jwt-Assertion` 头。

### 4.2 适用性对比

| 维度 | 自建 Token | Cloudflare Access |
|---|---|---|
| 适用对象 | **机器/API 客户端** | **人类用户 + 浏览器** |
| 与 MCP 客户端兼容 | ✅ 直接支持 Bearer | ❌ AI 客户端通常不会走 OAuth 登录流程 |
| 配置复杂度 | 低 | 中（需配置 IdP、应用、策略） |
| 吊销粒度 | 按 token | 按用户/组 |
| 额外成本 | 无 | Access 免费版有用户数限制 |
| 依赖 | 无 | 绑定 Cloudflare 账号体系 |

### 4.3 结论

**第一阶段不建议用 Cloudflare Access 作为主认证方式。**

原因：LifeOS 的核心使用场景是 **AI 客户端通过 MCP 调用 API**，这类客户端不会执行浏览器 OAuth 登录。Access 更适合"你自己用浏览器访问管理后台"。

**建议的分层**：

| 入口 | 认证方式 |
|---|---|
| `/mcp`（AI 客户端） | 自建 Bearer token（每客户端独立） |
| 未来的管理后台（人类） | Cloudflare Access |
| 运维命令 | Cloudflare Access + Wrangler 登录 |

---

## 五、分阶段实施建议

| 阶段 | 内容 | 前置条件 |
|---|---|---|
| **P0（本次已完成）** | 常量时间比较 + 哈希存储 + 环境隔离 | 无 |
| **P1（部署前必做）** | token 移入 Secrets；建 `auth_clients` 表；实现按客户端独立凭证 + 吊销 | 云端账号 |
| **P2（上线后）** | 轮换流程 + `last_used_at` 追踪 + 僵尸凭证清理 | P1 |
| **P3（可选）** | 短期令牌签发端点；资源级 scopes | P2 |
| **P4（可选）** | 管理后台接 Cloudflare Access | P3 |

---

## 六、安全边界声明（必须如实告知）

### 已解决

- ✅ 静态文件泄露后无法直接拿到明文 token
- ✅ 比较过程接近常量时间
- ✅ 生产环境强制关闭故障注入
- ✅ 有认证审计日志（掩码）+ 保留策略
- ✅ 有原生限流

### 未解决（部署前必须处理）

| # | 问题 | 风险等级 |
|---|---|---|
| 1 | token 仍为**长期有效**（无短期/轮换） | 高 |
| 2 | **无吊销机制** | 高 |
| 3 | 所有客户端**共用 3 个角色 token**，无法按客户端隔离 | 高 |
| 4 | 无 `scopes`，任何 write token 可写所有数据 | 中 |
| 5 | 无 IP / 来源限制 | 中 |
| 6 | 无异常访问告警 | 中 |
| 7 | 常量时间仅为"接近"，非严格保证 | 低 |

### 一句话

> **当前方案适合"部署前先跑通链路"，不适合承载真实个人数据。**
> 在 P1（每客户端独立凭证 + 可吊销）完成之前，不应把真实 LifeOS 数据接入。

---

*本文档为设计说明，未生成任何真实生产密钥。所有示例凭证均为虚构。*
