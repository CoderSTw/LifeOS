# LifeOS Cloud · MVP 部署准备清单

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\Documents\LifeOS-Cloud`
> 适用目标：让符合 Cloudflare 服务条款的授权成年人，按本清单与《首次启动操作手册》完成云端 MVP 启动。

---

## 一、当前代码是否具备云端 MVP 条件（14 项核查）

| # | 检查项 | 状态 | 证据 |
|---|---|---|---|
| 1 | Worker 入口 | ✅ | `src/index.js`，`export default { fetch, scheduled }` |
| 2 | 路由完整 | ✅ | `/health` + `/api/*`（鉴权后）+ `/mcp` |
| 3 | D1 migration | ✅ | 0002 / 0003 / 0004 / 0005，从空库可建出全部 7 张表 |
| 4 | KV 绑定 | ✅ | `env.KV`，`kv_namespaces[0].binding = "KV"` |
| 5 | R2 绑定 | ✅ | `env.BUCKET`，`r2_buckets[0].binding = "BUCKET"` |
| 6 | MCP 接口 | ✅ | `POST /mcp`，JSON-RPC 2.0，4 个工具 |
| 7 | REST API | ✅ | `/api/test-people`、`/api/records`、`/api/kv/*`、`/api/r2/*`、`/api/admin/*` |
| 8 | P1 独立客户端认证 | ✅ | `auth_clients` + `auth_credentials`，48 项专项测试全过 |
| 9 | **生产强制 AUTH_MODE=d1** | ✅ **本轮修复** | 见第四节 |
| 10 | 生产故障注入关闭 | ✅ | `ENVIRONMENT=production` 时代码强制 `injectionEnabled()=false` |
| 11 | 原生限流绑定 | ✅ | `ratelimits`，`env.RATE_LIMITER`，无需创建资源 |
| 12 | 环境变量与 Secrets | ✅ | 生产**不需要任何 Secret**（见第三节） |
| 13 | Wrangler 配置文件 | ✅ | 本地 `wrangler.jsonc` + 生产模板 `wrangler.production.jsonc.example` |
| 14 | dry-run 已执行并有报告 | ✅ | 退出码 0，69.37 KiB / gzip 15.34 KiB |

**结论：代码侧具备云端 MVP 条件。**

---

## 二、最小云端资源方案

### 2.1 必须创建的资源（3 个）

| # | 资源 | 是否必须 | Wrangler 绑定名 | 配置位置 | 需要填写的真实值 |
|---|---|---|---|---|---|
| 1 | **Cloudflare Worker** | 必须 | —（自身） | `wrangler.production.jsonc` 的 `name` | Worker 名称（自己定，如 `lifeos-mvp`） |
| 2 | **D1 数据库** | 必须 | `DB` | `d1_databases[0]` | `database_name`、`database_id`（`d1 create` 返回） |
| 3 | **KV 命名空间** | 必须 | `KV` | `kv_namespaces[0]` | `id`（`kv namespace create` 返回） |
| 4 | **R2 存储桶** | 必须 | `BUCKET` | `r2_buckets[0]` | `bucket_name`（`r2 bucket create` 时自己定） |

> 表中实际是 4 行（Worker + 3 个存储）。Worker 不需要"创建"，`wrangler deploy` 时自动创建。

### 2.2 不需要创建的资源

| 资源 | 为什么不需要 |
|---|---|
| **Rate Limit 命名空间** | `ratelimits.namespace_id` 是你自己起的编号（本配置固定为 `"1001"`），**不是云端资源，没有任何 create 命令** |
| **D1 恢复库**（`DB_RESTORE`） | 仅本地备份恢复测试用，生产模板中已移除 |
| **队列 / Durable Object / Cron 之外的服务** | 代码未使用 |

### 2.3 为什么 KV 和 R2 不能省

MVP 的核心数据模型是「一条记录同时写入 D1 + KV + R2」，并提供三存储逐字段一致性校验。
具体依赖点：

| 功能 | 依赖 |
|---|---|
| `POST /api/records` | D1 + KV + R2（任一失败会补偿回滚） |
| `GET /api/records/{id}` | D1 + KV + R2（返回三者对比） |
| MCP `lifeos_create_test_record` | D1 + KV + R2 |
| MCP `lifeos_get_test_record` | D1 + KV + R2 |

**如果只建 D1**：`/api/records` 与两个 MCP 工具会直接 500。
**如果只建 D1 + KV**：R2 写入失败 → 补偿回滚 → 创建仍然失败。

所以三者都必须建。但请注意：**R2 在免费额度内（10 GB 存储 / 每月 100 万次 A 类操作）足够 MVP 使用**，
只是需要在 Cloudflare 后台**先手动启用 R2**（首次启用可能需要绑定支付方式，这是 Cloudflare 的要求，不是本项目的要求）。

---

## 三、配置项与需人工填写的占位符

### 3.1 需要人工填写的 5 个值

打开 `wrangler.production.jsonc.example`，另存为 `wrangler.production.jsonc`，替换以下占位符：

| 占位符 | 填什么 | 从哪来 |
|---|---|---|
| `<FILL:worker-name>` | 如 `lifeos-mvp` | 自己定，全局在你的账号下唯一 |
| `<FILL:d1-database-name>` | 如 `lifeos-mvp-db` | `wrangler d1 create` 时自己定 |
| `<FILL:d1-database-uuid>` | 形如 `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` | `wrangler d1 create` **输出里复制** |
| `<FILL:kv-namespace-id>` | 32 位十六进制 | `wrangler kv namespace create` **输出里复制** |
| `<FILL:r2-bucket-name>` | 如 `lifeos-mvp-bucket` | `wrangler r2 bucket create` 时自己定 |

> ⚠️ **绝对不要**沿用本地 `wrangler.jsonc` 里的 `11111111-…`、`2222…` 这些值——那是本地虚构值，
> 云端填了会报错或指向不存在的资源。

### 3.2 已固定、无需填写的配置

| 配置 | 值 | 位置 |
|---|---|---|
| `main` | `src/index.js` | 生产模板 |
| `compatibility_date` | `2026-10-30` | 生产模板 |
| `vars.ENVIRONMENT` | `"production"` | 生产模板（决定 `/health` 返回与故障注入关闭） |
| `ratelimits[0].namespace_id` | `"1001"` | 生产模板（自定编号，非资源） |
| `ratelimits[0].simple` | `limit: 120, period: 60` | 生产模板 |
| `observability` | 已开启 logs + traces | 生产模板 |
| `triggers.crons` | `["0 3 * * *"]` | 生产模板（认证日志清理） |

### 3.3 Secrets 清单

**MVP 不需要任何 Secret。**

原因：`ENVIRONMENT=production` 时代码强制走 D1 认证，凭证全部存放在 `auth_clients` / `auth_credentials` 两张表，
环境变量里不放任何 Token。

因此以下命令**不需要执行**：

```
wrangler secret put AUTH_TOKENS     ← 不需要
wrangler secret put AUTH_TOKEN_MODE ← 不需要
wrangler secret put AUTH_MODE       ← 不需要（生产强制 d1）
```

这既是简化，也是安全改进：**生产环境根本不存在可泄露的长期 Token 环境变量**。

---

## 四、本轮修复：生产环境 AUTH_MODE 回退风险

### 4.1 问题

原实现：

```js
function authBackend(env) {
  return String(env.AUTH_MODE || "static").toLowerCase() === "d1" ? "d1" : "static";
}
```

`AUTH_MODE` 缺失时**任何环境**都回退到 `static`。这意味着：

- 如果生产环境忘了配 `AUTH_MODE`，且恰好残留了 `AUTH_TOKENS` → 生产会**静默运行在静态 Token 模式**，
  所有客户端共用长期 Token、**无法单独吊销**，P1 的全部能力失效而没有任何报错。
- 如果 `AUTH_TOKENS` 也没配 → 所有请求 401，但错误码是 `invalid_token`，运维很难判断是"没配认证模式"还是"Token 错了"。

### 4.2 修复（最小改动）

```js
function authBackend(env) {
  // 生产环境强制 d1，不允许回退到 static。
  if (isProduction(env)) return "d1";
  return String(env.AUTH_MODE || "static").toLowerCase() === "d1" ? "d1" : "static";
}
```

同时在 `/health` 增加 `auth_mode` 字段，让"生产是否真的走 d1"可以在部署后**立刻用一条命令确认**：

```json
{"status":"ok","service":"lifeos-cloud-test","version":"0.4.0-cloud-mvp",
 "environment":"production","auth_mode":"d1","request_id":"..."}
```

### 4.3 针对性测试（9 项，全部通过）

| # | 场景 | 预期 | 实测 |
|---|---|---|---|
| P1 | 生产环境 `/health` | 200 | 200 |
| P2 | 环境标识 | `production` | production |
| P3 | **AUTH_MODE 缺失时生效模式** | `d1` | **d1** |
| P4 | 静态 admin Token | 401 | 401 `invalid_token` |
| P5 | 静态 read Token | 401 | 401 |
| P6 | 无凭证 | 401 `missing_token` | 401 |
| P7 | d1 凭证 | 200，`client_id` 正确 | 200 `mvp-prodcheck` |
| P8 | whoami 报告的模式 | `d1` | d1 |
| P9 | 故障注入（`ALLOW_FAULT_INJECTION=true`） | 400 拒绝 | 400 `fault_injection_disabled` |

测试配置刻意构造成**最坏情况**：`ENVIRONMENT=production` + **不含 AUTH_MODE** + **保留完整静态 Token 表**。
结果证明静态表被完全忽略，d1 路径正常工作。

原始日志：`phase3b-log-authmode-prod.txt`

### 4.4 向后兼容

本地模式（`ENVIRONMENT=local`）行为不变，4 项验证通过（`phase3b-log-authmode-local.txt`），
且受影响的两个既有套件重跑通过：

- 2B/2C/2D 回归：31/31
- 认证与权限：37/37
- MCP 协议：22/22

---

## 五、D1 migration 执行顺序

| 顺序 | 文件 | 建什么 |
|---|---|---|
| 1 | `0002_phase2d_create_test_events.sql` | `test_events` |
| 2 | `0003_phase2e_auth_records_ops.sql` | `test_records`、`test_operations`、`test_auth_log` |
| 3 | `0004_phase3a_create_test_people.sql` | `test_people` |
| 4 | `0005_phase3b_auth_clients.sql` | `auth_clients`、`auth_credentials`、审计表两列、2 个索引 |

**必须按顺序执行**，由 `wrangler d1 migrations apply` 自动保证（按文件名排序）。

已本地验证：清空隔离库 → 只跑 migrations → 7 张业务表齐全、`test_auth_log` 含 P1 新列、索引存在。
（`phase3b-log-migration.txt`，11/11 通过）

---

## 六、域名与访问地址方案

| 方案 | 地址形式 | 是否需要额外配置 | MVP 建议 |
|---|---|---|---|
| **workers.dev 默认域名** | `https://<worker-name>.<账号子域>.workers.dev` | 无需配置，`deploy` 后自动可用 | ✅ **推荐先用这个** |
| 自定义域名 | `https://lifeos.example.com` | 需在 Cloudflare 托管该域名的 DNS，加 `routes` 配置 | 暂不需要 |
| Cloudflare Access 前置 | 需配置 Access 应用 | 额外配置 + 可能影响机器调用 | 暂不需要（P1 已做凭证认证） |

**MVP 阶段只用 workers.dev 默认域名。** 它自带 HTTPS，AI 客户端可直接访问。

---

## 七、部署后验收命令（全部已在本地验证语法）

设：

```powershell
$base = 'https://<你的 worker 名>.<你的账号子域>.workers.dev'
```

| # | 验收项 | 命令 | 预期 |
|---|---|---|---|
| 1 | 健康检查 | `Invoke-RestMethod "$base/health"` | `status=ok`、`environment=production`、**`auth_mode=d1`** |
| 2 | 身份识别 | `Invoke-RestMethod "$base/api/whoami" -Headers @{Authorization="Bearer $token"}` | `role=admin`、`client_id=admin-console` |
| 3 | 未授权拒绝 | `Invoke-WebRequest "$base/api/test-people"` | 抛 401 |
| 4 | REST 写入 | `POST "$base/api/records"` | 201，返回三存储写入结果 |
| 5 | REST 读取 | `GET "$base/api/records/mvp-check-001"` | 200，`comparison.all_three_equal=true` |
| 6 | MCP 初始化 | `POST "$base/mcp"` `initialize` | `protocolVersion=2025-11-25` |
| 7 | MCP 工具列表 | `POST "$base/mcp"` `tools/list` | 4 个 `lifeos_*` 工具 |
| 8 | MCP 工具调用 | `POST "$base/mcp"` `tools/call` `lifeos_health` | `isError=false`，`d1/kv/r2` 全 true |

完整可复制的命令见《Cloud_MVP首次启动操作手册.md》第 7 步。

---

## 八、MVP 验收标准

全部满足才算成功：

| # | 验收项 |
|---|---|
| 1 | Worker 可访问（`/health` 返回 200） |
| 2 | `/health` 显示 `environment=production` 且 **`auth_mode=d1`** |
| 3 | D1 migrations 执行成功（4 条记录在 `d1_migrations`） |
| 4 | P1 认证成功（admin 凭证可调用） |
| 5 | 独立客户端身份识别成功（`whoami` 返回 `client_id`） |
| 6 | 单独吊销凭证生效（吊销后立即 401） |
| 7 | REST API 查询与写入成功 |
| 8 | MCP `initialize` 成功 |
| 9 | MCP `tools/list` 成功 |
| 10 | MCP `tools/call` 成功 |
| 11 | 虚构数据可正常读写（D1+KV+R2 一致） |
| 12 | 未授权请求被拒绝（401） |
| 13 | 真实费用可在 Cloudflare 后台查看 |

**本阶段不要求**：真实个人数据导入、多 AI 客户端全接入、Obsidian 同步、24h Agent、管理后台、短期 JWT、多租户。

---

## 九、仍然存在的已知限制（部署前请知悉）

| # | 限制 | 影响 | 是否阻断 MVP |
|---|---|---|---|
| L1 | 表名仍是 `test_*` | 语义上不像生产表，但功能正常 | 否 |
| L2 | `service` 字段仍是 `lifeos-cloud-test` | 仅 `/health` 显示名，不影响功能 | 否 |
| L3 | 认证是长期 API Key，无短期令牌 | 凭证泄露后有效期内可用（可手动吊销） | 否（可接受） |
| L4 | 无自动轮换 | 需手动调 `rotate` | 否 |
| L5 | 云端 D1 读复制下的吊销延迟未验证 | 本地为 0，云端可能非 0 | 否（需实测确认） |
| L6 | 免费版 CPU 10ms/请求 | 三存储串行写入可能超时 | **需实测**，若超限需升级付费（$5/月） |
| L7 | 无告警 | 出错只能靠日志 | 否 |

---

## 十、一句话总结

代码已具备云端 MVP 条件，**只差三件外部资源（D1 / KV / R2）和一个账号**。
生产配置已准备好，不需要任何 Secret，AUTH_MODE 由代码强制为 d1，
拿《首次启动操作手册》即可完成部署。
