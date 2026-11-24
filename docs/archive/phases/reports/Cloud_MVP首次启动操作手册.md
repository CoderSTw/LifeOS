# LifeOS Cloud · MVP 首次启动操作手册

> 生成时间：2026-10-31
> 读者：**符合 Cloudflare 服务条款的授权成年人**（需要能注册账号、能绑支付方式）
> 目标：从零到「AI 能通过 HTTPS 读写 LifeOS」的完整云端 MVP
> 预计耗时：**30–45 分钟**（不含注册审核等待）

---

## 开始之前：你需要准备什么

| 项目 | 说明 |
|---|---|
| 一个 Cloudflare 账号 | 免费注册，`dash.cloudflare.com/sign-up` |
| 能接收验证码的邮箱 | — |
| 一台能上网的电脑 | Windows / macOS 都可以，本手册以 Windows PowerShell 为例 |
| 项目目录 | `C:\Users\13071\Documents\LifeOS-Cloud` |
| 一个密码管理器 | 用来保存第 6 步生成的 admin 凭证（**只显示一次**） |

> ⚠️ **本手册全程不涉及任何真实个人数据。** 验收只用虚构记录。
> 真实 LifeOS 数据的导入不在此阶段范围内。

---

## 第 0 步：确认本地项目可用（2 分钟）

打开 PowerShell，执行：

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
node --version
```

**预期**：显示 `v22.x.x`。

```powershell
node node_modules\wrangler\bin\wrangler.js --version
```

**预期**：显示 `4.156.0`。

如果报错找不到 wrangler，执行一次：

```powershell
npm install
```

---

## 第 1 步：登录 Cloudflare（5 分钟）

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
npx wrangler login
```

**会发生什么**：自动打开浏览器 → 用你的 Cloudflare 账号登录 → 点击 **Allow**。

**预期输出**：

```
Successfully logged in.
```

**验证登录状态**：

```powershell
npx wrangler whoami
```

**预期**：显示你的邮箱、Account ID，以及账号子域（形如 `your-name.workers.dev`）。

> 📌 **记下这个子域**，第 7 步验收要用。

---

## 第 2 步：创建三个云端资源（10 分钟）

### 2.1 创建 D1 数据库

```powershell
npx wrangler d1 create lifeos-mvp-db
```

**预期输出**（关键部分）：

```
✅ Successfully created DB 'lifeos-mvp-db' in region APAC
Created your new D1 Database.

[[d1_databases]]
binding = "DB"
database_name = "lifeos-mvp-db"
database_id = "a1b2c3d4-5e6f-7890-abcd-ef1234567890"
```

> 📌 **复制 `database_id` 那一整串 UUID**（你的和上面示例不同）。第 3 步要填。
> 如果提示名称已存在，换一个名字，例如 `lifeos-mvp-db-2`，并记住它。

### 2.2 创建 KV 命名空间

```powershell
npx wrangler kv namespace create KV
```

**预期输出**：

```
🌀 Creating namespace with title "lifeos-mvp-db-KV"
✨ Success!
Add the following to your configuration file in your kv_namespaces array:
{ "binding": "KV", "id": "0123456789abcdef0123456789abcdef" }
```

> 📌 **复制 `id`**（32 位十六进制）。第 3 步要填。

### 2.3 创建 R2 存储桶

**先确认 R2 已启用**：打开 `dash.cloudflare.com` → 左侧菜单 **R2**。
如果是第一次进入，会要求你 **Enable R2**（可能需要绑定支付方式，免费额度内不扣费）。

启用后执行：

```powershell
npx wrangler r2 bucket create lifeos-mvp-bucket
```

**预期输出**：

```
Creating bucket 'lifeos-mvp-bucket'.
✅ Done
```

> 📌 如果报错 `You must enable R2 before creating buckets`，回上一步在网页里启用。
> 如果提示桶名被占用（R2 桶名全局唯一），换一个，如 `lifeos-mvp-bucket-2026`，并记住它。

---

## 第 3 步：填写生产配置（5 分钟）

### 3.1 复制模板

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
Copy-Item wrangler.production.jsonc.example wrangler.production.jsonc
```

### 3.2 用记事本打开并替换 5 个占位符

```powershell
notepad wrangler.production.jsonc
```

把下面 5 个 `<FILL:...>` 替换成你在第 2 步拿到的真实值：

| 占位符 | 替换为 | 示例 |
|---|---|---|
| `<FILL:worker-name>` | 你给 Worker 起的名字 | `lifeos-mvp` |
| `<FILL:d1-database-name>` | 2.1 里的 `database_name` | `lifeos-mvp-db` |
| `<FILL:d1-database-uuid>` | 2.1 复制的 `database_id` | `a1b2c3d4-5e6f-7890-abcd-ef1234567890` |
| `<FILL:kv-namespace-id>` | 2.2 复制的 `id` | `0123456789abcdef0123456789abcdef` |
| `<FILL:r2-bucket-name>` | 2.3 里的桶名 | `lifeos-mvp-bucket` |

### 3.3 检查有没有漏填

```powershell
Select-String -Path wrangler.production.jsonc -Pattern '<FILL:'
```

**预期**：**没有任何输出**（说明 5 个都填了）。
如果还有输出，回到 3.2 补上。

> ⚠️ **不要**把本地 `wrangler.jsonc` 里的 `11111111-1111-4111-8111-111111111111`
> 或 `22222222222222222222222222222222` 填进来——那是本地虚构值。

---

## 第 4 步：本地预检（1 分钟）

在真正部署前，先用 dry-run 确认配置能被解析：

```powershell
npx wrangler deploy --dry-run -c wrangler.production.jsonc
```

**预期输出**：

```
Total Upload: 69.37 KiB / gzip: 15.34 KiB
Your Worker has access to the following bindings:
env.KV (<你的 kv id>)            KV Namespace
env.DB (<你的库名>)               D1 Database
env.BUCKET (<你的桶名>)           R2 Bucket
env.RATE_LIMITER (120 requests/60s)  Rate Limit
env.ENVIRONMENT ("production")   Environment Variable

--dry-run: exiting now.
```

**必须确认三点**：

1. **没有** `env.DB_RESTORE`（生产配置已移除）
2. `RATE_LIMITER` 是 **120 requests/60s**（不是本地的 100/10s）
3. `ENVIRONMENT` 是 **"production"**

**如果报 JSON 解析错误**：说明第 3 步替换时删掉了逗号或引号，用记事本重新检查。

---

## 第 5 步：执行 D1 migration（2 分钟）

```powershell
npx wrangler d1 migrations apply lifeos-mvp-db --remote -c wrangler.production.jsonc
```

> 把 `lifeos-mvp-db` 换成你 2.1 里的实际库名。

**预期输出**：

```
Migrations to be applied:
┌──────────────────────────────────────┬────────────┐
│ 0002_phase2d_create_test_events.sql  │            │
│ 0003_phase2e_auth_records_ops.sql    │            │
│ 0004_phase3a_create_test_people.sql  │            │
│ 0005_phase3b_auth_clients.sql        │            │
└──────────────────────────────────────┴────────────┘
🚣 4 migrations applied successfully
```

**验证表已建好**：

```powershell
npx wrangler d1 execute lifeos-mvp-db --remote -c wrangler.production.jsonc --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

**预期**：列出 7 张表 + `d1_migrations`：

```
auth_clients, auth_credentials, d1_migrations, test_auth_log,
test_events, test_operations, test_people, test_records
```

> ⚠️ 如果只看到 4 张表或报错，**不要继续**，回到第 5 步重跑。
> 表不齐的情况下部署，后面所有接口都会 500。

---

## 第 6 步：部署 Worker（2 分钟）

```powershell
npx wrangler deploy -c wrangler.production.jsonc
```

**预期输出**：

```
Total Upload: 69.37 KiB / gzip: 15.34 KiB
Uploaded lifeos-mvp (x.xx sec)
Deployed lifeos-mvp triggers
  https://lifeos-mvp.<你的子域>.workers.dev
Current Version ID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

> 📌 **复制这个 URL**，后面全部验收都用它。

### 6.1 立刻验证认证模式（重要）

```powershell
Invoke-RestMethod "https://lifeos-mvp.<你的子域>.workers.dev/health"
```

**预期**：

```json
{
  "status": "ok",
  "service": "lifeos-cloud-test",
  "version": "0.4.0-cloud-mvp",
  "environment": "production",
  "auth_mode": "d1",
  "request_id": "..."
}
```

**必须确认 `auth_mode` 是 `d1`、`environment` 是 `production`。**

> 如果 `auth_mode` 显示 `static`，说明代码版本不对（应是 0.4.0-cloud-mvp 或更新），重新部署。
> 生产环境下代码会强制 `d1`，正常情况不可能出现 `static`。

---

## 第 7 步：创建首个 admin 凭证（bootstrap，3 分钟）

**这一步是唯一需要"手工"的地方**：新库里没有任何客户端，必须先播种一个 admin。

在 PowerShell 里**逐段执行**（不要一次全贴，中间要确认输出）：

### 7.1 生成凭证并计算哈希

```powershell
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$b = New-Object byte[] 32
$rng.GetBytes($b); $rng.Dispose()
$secret = 'lc_' + [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=')

$sha = [System.Security.Cryptography.SHA256]::Create()
$hash = (($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($secret)) | ForEach-Object { $_.ToString('x2') }) -join '')

"secret 长度: $($secret.Length)  (应为 46)"
"hash  长度: $($hash.Length)    (应为 64)"
```

**预期**：46 和 64。

### 7.2 生成播种 SQL（只含哈希，不含明文）

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$prefix = $secret.Substring(0,12)

$sql = @"
INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at)
VALUES ('admin-console','Admin Console','admin','active','$now','$now',NULL);
INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at)
VALUES ('cred_admin0001','admin-console','$hash','$prefix',1,'active','$now','2099-01-01T00:00:00.000Z');
"@
[System.IO.File]::WriteAllText("$PWD\mvp-bootstrap.sql", $sql, (New-Object System.Text.UTF8Encoding($false)))
"已写入 mvp-bootstrap.sql（不含明文凭证）"
```

### 7.3 写入远程 D1

```powershell
npx wrangler d1 execute lifeos-mvp-db --remote -c wrangler.production.jsonc --file=./mvp-bootstrap.sql
```

**预期**：

```
🚣 2 commands executed successfully
```

### 7.4 **立刻保存凭证**

```powershell
"===== 请把下面这一整行存进密码管理器，它只显示这一次 ====="
$secret
"========================================================="
```

> ⚠️ **复制上面输出的 `lc_...` 字符串，存进密码管理器。**
> 服务端只存了它的哈希，**丢了就找不回来**，只能重新播种。

### 7.5 删除临时 SQL 文件

```powershell
Remove-Item .\mvp-bootstrap.sql
```

### 7.6 验证凭证可用

```powershell
$base = "https://lifeos-mvp.<你的子域>.workers.dev"   # 换成你的 URL
Invoke-RestMethod "$base/api/whoami" -Headers @{ Authorization = "Bearer $secret" }
```

**预期**：

```json
{
  "role": "admin",
  "token_id": "admin-console",
  "token_mask": "lc_xxxxxxxx****xxxx",
  "auth_mode": "d1",
  "client_id": "admin-console",
  "credential_id": "cred_admin0001"
}
```

✅ 到这里，**云端认证已经跑通**。

---

## 第 8 步：验收（10 分钟）

下面的命令都在同一个 PowerShell 窗口执行（`$base` 和 `$secret` 已经在变量里）。

### 8.1 未授权请求必须被拒绝

```powershell
try { Invoke-WebRequest "$base/api/test-people" -UseBasicParsing } catch { "HTTP " + [int]$_.Exception.Response.StatusCode }
```

**预期**：`HTTP 401`

### 8.2 REST 写入（虚构数据）

```powershell
$h = @{ Authorization = "Bearer $secret" }
$body = '{"id":"mvp-check-001","name":"云端冒烟记录","note":"仅用于 MVP 验收，虚构内容"}'
Invoke-RestMethod "$base/api/records" -Method Post -Headers $h -ContentType 'application/json' -Body $body
```

**预期**：返回 `created: true`，且 `steps` 里 `d1` / `kv` / `r2` 都是 `ok: true`。

### 8.3 REST 读取 + 三存储一致性

```powershell
Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $h
```

**预期**：返回记录内容，且 `comparison.all_three_equal` 为 `true`（说明 D1 / KV / R2 三处数据完全一致）。

### 8.4 MCP initialize

```powershell
$mcpBody = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"manual-check","version":"1"}}}'
Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $mcpBody
```

**预期**：

```json
{"jsonrpc":"2.0","id":1,"result":{
  "protocolVersion":"2025-11-25",
  "capabilities":{"tools":{"listChanged":false}},
  "serverInfo":{"name":"lifeos-cloud-test","version":"0.4.0-cloud-mvp"}
}}
```

### 8.5 MCP tools/list

```powershell
$listBody = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
(Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $listBody).result.tools.name
```

**预期**：

```
lifeos_health
lifeos_search_test
lifeos_get_test_record
lifeos_create_test_record
```

### 8.6 MCP tools/call

```powershell
$callBody = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_health","arguments":{}}}'
Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $callBody
```

**预期**：`isError` 为 `false`，内容里 `d1` / `kv` / `r2` 都是 `true`。

### 8.7 创建只读客户端（给 AI 用）

```powershell
$aiBody = '{"client_id":"ai-readonly","name":"AI Readonly","role":"read","expires_days":90}'
$ai = Invoke-RestMethod "$base/api/admin/clients" -Method Post -Headers $h -ContentType 'application/json' -Body $aiBody
"===== AI 客户端凭证（只显示一次，请保存）====="
$ai.secret
"============================================="
```

**预期**：返回 `secret`（`lc_...`）与 `credential_id`。

**验证它只能读不能写**：

```powershell
$hAI = @{ Authorization = "Bearer $($ai.secret)" }
Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI      # 应成功
try { Invoke-RestMethod "$base/api/records" -Method Post -Headers $hAI -ContentType 'application/json' -Body '{"id":"x","name":"x"}' } catch { "写入被拒: HTTP " + [int]$_.Exception.Response.StatusCode }   # 应为 403
```

**预期**：读取成功；写入返回 `HTTP 403`。

### 8.8 验证单独吊销生效

```powershell
Invoke-RestMethod "$base/api/admin/clients/ai-readonly" -Method Delete -Headers $h
try { Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI } catch { "吊销后: HTTP " + [int]$_.Exception.Response.StatusCode }
```

**预期**：吊销返回 200；之后用旧凭证访问返回 `HTTP 401`。

> 这一条是 MVP 的核心安全能力：**吊销立即生效，且只影响这一个客户端。**

---

## 第 9 步：查看真实费用（2 分钟）

打开 `dash.cloudflare.com` → 左侧 **Workers & Pages** → 选中你的 Worker → **Metrics**，
或顶部 **Account Home → Billing**。

**MVP 用量参考（免费额度内）**：

| 资源 | 免费额度 | MVP 预估用量 |
|---|---|---|
| Workers 请求 | 100,000 次/天 | 每天几十到几百次 |
| Workers CPU | 10 ms/请求 | ⚠️ 三存储串行写入可能接近上限，需实测 |
| D1 行读 | 5,000,000 行/天 | 每请求约 2 行 |
| D1 行写 | 100,000 行/天 | 每次写入约 1–3 行 |
| D1 存储 | 5 GB | 远低于 |
| KV 读/写 | 100,000 / 1,000 次/天 | 远低于 |
| R2 存储 | 10 GB | 远低于 |

> ⚠️ **唯一可能超免费额度的是 Workers CPU 时间**（三存储串行写入）。
> 如果 Metrics 里出现 `Exceeded CPU` 错误，升级 Workers Paid（$5/月）即可，其余仍在免费额度内。

---

## 第 10 步：让 AI 真正用上 LifeOS

云端启动后，把下面三样东西交给 AI 客户端：

| 项目 | 值 |
|---|---|
| 服务地址 | `https://lifeos-mvp.<你的子域>.workers.dev` |
| MCP 端点 | `https://lifeos-mvp.<你的子域>.workers.dev/mcp` |
| 凭证 | 第 8.7 步生成的 `ai-readonly` 的 `lc_...`（存密码管理器） |

### 10.1 支持 MCP 的客户端（如 WorkBuddy / Claude Desktop / Cursor）

在客户端的 MCP 配置里添加一个 **HTTP 类型**的服务器：

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://lifeos-mvp.<你的子域>.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer <ai-readonly 的 lc_...>"
      }
    }
  }
}
```

> 具体字段名各客户端略有差异（有的叫 `transport`、有的叫 `type`）。
> 核心是：**URL 指向 `/mcp`，并带上 `Authorization: Bearer` 头。**

### 10.2 只能调 REST 的客户端

直接给地址 + 头即可，例如：

```
GET https://lifeos-mvp.<你的子域>.workers.dev/api/records
Authorization: Bearer <ai-readonly 的 lc_...>
```

### 10.3 怎么确认 AI 真的读到了数据

让 AI 执行一次 `lifeos_health` 或 `lifeos_search_test`（query 传空字符串），
如果它返回了 `mvp-check-001` 这条记录，就说明**AI 已经真正通过云端读到了 LifeOS 的数据**。

> ⚠️ 当前 MCP 工具名带 `_test`，操作的是 `test_records` 表。
> 真实个人数据的接入是下一阶段的事，本阶段不要往里放真实信息。

---

## 故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `wrangler login` 打不开浏览器 | 默认浏览器问题 | 复制终端里的 URL 手动打开 |
| `d1 create` 报 `name already exists` | 库名重复 | 换个名字并同步改配置 |
| `r2 bucket create` 报 `enable R2` | R2 未启用 | 网页后台 R2 → Enable |
| dry-run 报 `Unexpected token` | 配置里逗号/引号被改坏 | 重新复制模板重填 |
| deploy 报 `binding not found` | 资源 ID 填错或资源在别的账号 | 核对第 2 步的 ID 与 `wrangler whoami` 的账号 |
| `/health` 返回 500 | migration 没执行 | 回第 5 步 |
| `/health` 的 `auth_mode` 是 `static` | 部署了旧代码 | 重新 `deploy`，确认版本 0.4.0-cloud-mvp |
| 所有请求 401 `invalid_token` | 凭证错 / 未播种 | 回第 7 步重新播种 |
| 所有请求 401 `auth_backend_error` | D1 表不存在 | 回第 5 步 |
| `POST /api/records` 返回 500 | KV 或 R2 绑定错 | 检查 `wrangler deploy` 输出里的绑定清单 |
| 写入报 `Exceeded CPU` | 免费版 CPU 限制 | 升级 Workers Paid（$5/月） |
| 429 `rate_limited` | 触发 120 次/分钟限流 | 等 60 秒，或减少调用频率 |

---

## 完成检查表

全部打勾即 MVP 启动完成：

- [ ] 第 6.1 步 `/health` 显示 `environment=production` 且 `auth_mode=d1`
- [ ] 第 7.6 步 `whoami` 返回 `client_id=admin-console`
- [ ] 第 8.1 步 未授权返回 401
- [ ] 第 8.2 步 REST 写入成功（d1/kv/r2 全 ok）
- [ ] 第 8.3 步 读取成功且 `comparison.all_three_equal=true`
- [ ] 第 8.4 步 MCP `initialize` 成功
- [ ] 第 8.5 步 `tools/list` 返回 4 个工具
- [ ] 第 8.6 步 `tools/call` 成功
- [ ] 第 8.7 步 只读客户端能读、写入被 403
- [ ] 第 8.8 步 吊销后立即 401
- [ ] 第 9 步 在后台能看到用量
- [ ] admin 与 ai-readonly 两个凭证都已存进密码管理器
