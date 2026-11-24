# Phase 2E：认证与权限测试矩阵

- 对应模块：A（身份认证）+ B（权限控制）
- 测试套件：`phase2e-log-ab.txt`，共 **37 项，全部 PASS**
- 实现位置：`src/index.js` 的 `authenticate()` / `requiredAction()` / `hasPermission()` / `guard()`

> **边界**：本阶段验证的是**本地测试环境的认证逻辑**，不构成正式安全审计，也不能证明达到生产级身份认证标准。

---

## 1. 认证设计

### 1.1 Token 来源

Token **不在源码中硬编码**，由 `.dev.vars` 注入为 `env.AUTH_TOKENS`（JSON 数组）。`.dev.vars` 是 Wrangler 本地开发的标准密钥注入文件。

```json
[{"id":"t-read","token":"lct_read_2f8a1c9e4b7d","role":"read","expires_at":"2099-01-01T00:00:00.000Z"}, ...]
```

**全部为虚构 token**（前缀 `lct_`），不含任何真实账号、API Key 或个人凭据。

### 1.2 校验流程

```
Authorization: Bearer <token>
  → 解析头（缺失/格式错 → 401 missing_token）
  → 查表匹配（不匹配 → 401 invalid_token）
  → 校验角色合法（非法 → 401 invalid_role）
  → 校验过期（已过期 → 401 token_expired）
  → 通过，得到 role
```

### 1.3 权限推导

```
DELETE 方法            → admin
/api/admin/*           → admin
/api/kv-batch/read     → read   （读语义的 POST，显式特判）
GET / HEAD             → read
其余 POST / PUT        → write
```

角色等级：`read=1 < write=2 < admin=3`；当 `角色等级 >= 所需等级` 时放行。

### 1.4 日志脱敏

- 响应中的 token 一律输出掩码：`lct_admi****6d3f`
- `test_auth_log` 表只记录掩码 + 角色 + 结果，**不记录完整 token**
- 审计写入失败不影响业务响应（try/catch 包裹）

---

## 2. 认证测试矩阵（Module A，17 项）

| # | 场景 | 构造方式 | 期望 | 实测 | 判定 |
|---|---|---|---|---|---|
| A1 | 无 token | 不带 Authorization 头 | 401 missing_token | 401 `missing_token` | PASS |
| A2 | 非 Bearer 格式 | `Authorization: Token abc` | 401 | 401 | PASS |
| A3 | 空 Bearer | `Authorization: Bearer ` | 401 | 401 | PASS |
| A4 | 错误 token | `totally-wrong-token-xyz` | 401 invalid_token | 401 `invalid_token` | PASS |
| A5 | 过期 token | `lct_read_expired_…`（expires_at=2020） | 401 token_expired | 401 `token_expired` | PASS |
| A6 | 非法角色 | `lct_badrole_…`（role=superuser） | 401 invalid_role | 401 `invalid_role` | PASS |
| A7 | read 合法 | read token GET | 200 | 200 | PASS |
| A8 | write 合法 | write token GET | 200 | 200 | PASS |
| A9 | admin 合法 | admin token GET | 200 | 200 | PASS |
| A10 | token 未硬编码 | 全文检索 `src/index.js` | 0 命中 | 0 命中 | PASS |
| A10b | token 来自 .dev.vars | 文件存在性 | 存在 | 存在 | PASS |
| A11 | 只返回掩码 | `GET /api/whoami` | 含 `****`，不含完整值 | `lct_admi****6d3f` | PASS |
| A12 | 审计日志不含完整 token | `GET /api/admin/auth-log` | 不含任何完整 token | 含完整 token = False | PASS |
| A13 | 401 响应不泄露内部信息 | 扫描 6 个 401 响应 | 0 处命中 | 0 处 | PASS |
| A14 | URL 参数无法提权 | read token `?role=admin` GET | 仍按 read 处理 | 200（GET 本属 read） | PASS |
| A14b | URL 参数无法提权（写） | read token `?role=admin` POST | 403 | 403 | PASS |
| A15 | 自定义头无法提权 | read token + `X-Role: admin` POST | 403 | 403 | PASS |
| A16 | 请求体伪造 role 无效 | read token + body `{"role":"admin"}` | 403 | 403 | PASS |

**泄露扫描关键词（15 个）**：`sqlite`、`D1_ERROR`、`at Object`、`at fetch`、`stack`、`env.DB`、`env.KV`、`env.BUCKET`、`C:\Users`、`.wrangler`、`password`、`secret`、`account_id`、`AUTH_TOKENS`、`lct_`。

---

## 3. 权限测试矩阵（Module B，19 项）

### 3.1 角色 × 操作矩阵

| 角色 | GET（read） | POST（write） | PUT（write） | DELETE（admin） | /api/admin（admin） |
|---|---|---|---|---|---|
| **read** | ✅ 200 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 |
| **write** | ✅ 200 | ✅ 201 | ✅ 200 | ❌ 403 | ❌ 403 |
| **admin** | ✅ 200 | ✅ 201 | ✅ 200 | ✅ 200 | ✅ 200 |
| **无 token** | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 |
| **过期 token** | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 |
| **伪造 token** | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 | ❌ 401 |

**以上 6 × 5 = 30 种组合中，实际逐项执行了 19 项关键组合**，其余组合由同一 `hasPermission()` 逻辑覆盖。

### 3.2 逐项结果

| # | 场景 | 期望 | 实测 | 判定 |
|---|---|---|---|---|
| B1 | read 读取 | 允许 200 | 200 | PASS |
| B2 | read 创建 | 拒绝 403 | 403 | PASS |
| B3 | read 更新 | 拒绝 403 | 403 | PASS |
| B4 | read 删除 | 拒绝 403 | 403 | PASS |
| B5 | write 读取 | 允许 200 | 200 | PASS |
| B6 | write 创建 | 允许 201 | 201（id=11） | PASS |
| B7 | write 更新 | 允许 200 | 200 | PASS |
| B8 | write 删除（管理操作） | 拒绝 403 | 403 | PASS |
| B9 | write 访问管理端点 | 拒绝 403 | 403 | PASS |
| B10 | admin 读取管理端点 | 允许 200 | 200 | PASS |
| B11 | admin 创建 | 允许 201 | 201 | PASS |
| B12 | admin 删除 | 允许 200 | 200 | PASS |
| B13 | admin 访问管理端点 | 允许 200 | 200 | PASS |
| B14 | 伪造 admin token | 拒绝 401 | 401 | PASS |
| B15 | 缺失权限 | 拒绝 401 | 401 | PASS |
| B16 | 拒绝操作后数量不变 | before == after | 3 == 3 | PASS |
| B17 | 被拒绝的创建未落库 | 不含非法记录 | False（未落库） | PASS |
| B18 | 被拒绝的更新未生效 | note 未变 | `UPDATE 修改成功`（原值） | PASS |
| B19 | 被拒绝的删除未生效 | id=2 仍存在 | 200 | PASS |

**B16–B19 是"拒绝必须无副作用"的核心证据**：不仅看返回码，还回到数据库核对实际状态。

---

## 4. 已知不足（如实列出）

| # | 不足 | 风险 | 生产前必须处理 |
|---|---|---|---|
| 1 | Token 为**静态长期有效**（expires_at=2099） | 泄露即长期可用 | 换成短期令牌 + 刷新机制 |
| 2 | Token 比较使用 `===`，**非常量时间** | 理论上的时序侧信道 | 改用常量时间比较 |
| 3 | Token 明文存于 `.dev.vars` | 本地文件泄露风险 | 云端改用 Cloudflare Secrets |
| 4 | **无速率限制** | 可被暴力枚举 | 加限流 / 锁定 |
| 5 | **无 IP 白名单 / 来源校验** | 任何持有 token 者均可访问 | 按需加来源限制 |
| 6 | 权限模型仅 3 个粗粒度角色 | 无法做细粒度授权 | 引入资源级 ACL |
| 7 | 审计日志无告警 | 异常访问无法及时发现 | 接监控告警 |
| 8 | `/health` 完全公开 | 信息暴露极低，但仍是公开端点 | 可接受，需知悉 |

---

## 5. 结论

- **认证**：5 类 token 场景（无 / 格式错 / 错值 / 过期 / 非法角色）全部按预期拒绝；3 类客户端伪造（URL 参数、自定义头、请求体）全部无效。**服务端强制校验成立。**
- **权限**：read / write / admin 三级权限在服务端生效，**不依赖任何前端隐藏**。拒绝操作经数据库核对确认无副作用。

**但这是本地测试级认证，不是生产级身份体系。** 上表第 4 节的 8 项不足，在真正对外开放前必须逐项处理。
