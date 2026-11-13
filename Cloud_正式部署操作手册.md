# LifeOS Cloud · 正式部署操作手册

> 生成时间：2026-10-31
> 执行人：**符合 Cloudflare 服务条款的授权成年人**
> 项目目录：`C:\Users\13071\Documents\LifeOS-Cloud`
> 目标：让 Worker 在真实云端运行，并由 AI 通过公网 MCP 读到云端记录

---

## 0. 开始前（5 分钟）

### 0.1 你需要

- 一个 Cloudflare 账号（免费注册：`dash.cloudflare.com/sign-up`）
- 一个密码管理器（保存只显示一次的管理员凭证）
- 能开浏览器的电脑（Windows PowerShell）

### 0.2 唯一需要你手动做的前置：启用 R2

打开 `dash.cloudflare.com` → 左侧 **R2** → 点 **Enable R2**（可能要求绑定支付方式，免费额度内不扣费）。

> 这一步无法用命令代办。不启用的话，后面的 `r2 bucket create` 会失败。

### 0.3 确认本地项目完整

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
Test-Path .\deploy-cloud-mvp.ps1
Test-Path .\wrangler.production.jsonc.example
```

两条都应为 `True`。

---

## 1. 推荐方式：一条命令

### 1.1 登录

```powershell
cd C:\Users\13071\Documents\LifeOS-Cloud
npx wrangler login
```

浏览器会弹出授权页 → 登录 → 点 **Allow**。

**预期**：终端显示 `Successfully logged in.`

**验证**：

```powershell
npx wrangler whoami
```

**预期**：显示你的邮箱与 Account ID。

### 1.2 执行部署

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloud-mvp.ps1
```

这条命令会依次自动完成：

| 步骤 | 内容 | 预期输出 |
|---|---|---|
| 0 | 前置检查（wrangler、登录态、模板） | `[OK] wrangler 4.156.0` / `[OK] 已登录` |
| 1 | 创建 D1（已存在则复用） | `[OK] 已创建: xxxxxxxx-...` |
| 2 | 创建 R2 桶（已存在则复用） | `[OK] 已创建: lifeos-mvp-bucket` |
| 3 | 生成 `wrangler.production.jsonc` | `[OK] 已写入` |
| 4 | 创建 KV（已存在则复用） | `[OK] 已创建: xxxx...` |
| 5 | dry-run 校验绑定 | `[OK] 绑定清单正确` |
| 6 | 执行 4 个 migration | `[OK] 7 张业务表全部存在` |
| 7 | 部署 Worker | `[OK] 访问地址: https://...workers.dev` |
| 8 | 播种管理员凭证 | 打印一次 `lc_...` |
| 验收 | 18 项检查 | `PASS 18 / FAIL 0` |

**全程约 3–6 分钟。**

### 1.3 立刻做的一件事

脚本会打印一段：

```
============================================================
 请立刻把下面这一行存进密码管理器，它只显示这一次：
 lc_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
============================================================
```

**复制它，存进密码管理器。** 服务端只存哈希，丢了只能重新播种。

### 1.4 判断成功

最后一行是：

```
 验收结果: PASS 18 / FAIL 0
```

**这就是云端 MVP 上线了。**

### 1.5 可选参数

```powershell
# 只建资源+迁移，先不部署
.\deploy-cloud-mvp.ps1 -PrepareOnly

# 部署但不跑验收
.\deploy-cloud-mvp.ps1 -SkipAcceptance

# 换名字
.\deploy-cloud-mvp.ps1 -WorkerName my-lifeos -DbName my-db -BucketName my-bucket
```

脚本可重复执行：已存在的 D1/KV/R2 会被复用，不会重复创建。

---

## 2. 兜底方式：手工 15 步

**只在脚本中途失败时使用。** 每步都可单独重跑。

> 变量约定（先设一次，后面都用）：
> ```powershell
> $DB = 'lifeos-mvp-db'; $BUCKET = 'lifeos-mvp-bucket'; $CFG = 'wrangler.production.jsonc'
> ```

### 步骤 1 · 登录

```powershell
npx wrangler login
npx wrangler whoami
```

### 步骤 2 · 创建 D1

```powershell
npx wrangler d1 create $DB
```

**记下输出里的 `database_id`**（形如 `a1b2c3d4-5e6f-7890-abcd-ef1234567890`）。

### 步骤 3 · 创建 KV

```powershell
npx wrangler kv namespace create KV
```

**记下输出里的 `id`**（32 位十六进制）。

### 步骤 4 · 创建 R2 桶

```powershell
npx wrangler r2 bucket create $BUCKET
```

> 报 `enable R2` → 回 §0.2 启用后重试。

### 步骤 5 · 生成生产配置

```powershell
Copy-Item wrangler.production.jsonc.example $CFG
notepad $CFG
```

替换 5 个占位符：

| 占位符 | 填什么 |
|---|---|
| `<FILL:worker-name>` | `lifeos-mvp` |
| `<FILL:d1-database-name>` | `lifeos-mvp-db` |
| `<FILL:d1-database-uuid>` | 步骤 2 的 `database_id` |
| `<FILL:kv-namespace-id>` | 步骤 3 的 `id` |
| `<FILL:r2-bucket-name>` | `lifeos-mvp-bucket` |

检查：

```powershell
Select-String -Path $CFG -Pattern '<FILL:'
```

**预期：无输出。**

### 步骤 6 · dry-run

```powershell
npx wrangler deploy --dry-run -c $CFG
```

**必须看到 5 个绑定，且没有 `DB_RESTORE`，`ENVIRONMENT ("production")`。**

### 步骤 7 · 执行 migrations（顺序固定）

```powershell
npx wrangler d1 migrations apply $DB --remote -c $CFG
```

**预期**：4 个文件依次 ✅（0002 → 0003 → 0004 → 0005）。

验证：

```powershell
npx wrangler d1 execute $DB --remote -c $CFG --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

**预期 8 张表**：`auth_clients, auth_credentials, d1_migrations, test_auth_log, test_events, test_operations, test_people, test_records`

### 步骤 8 · 初始化管理员凭证

```powershell
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$b = New-Object byte[] 32; $rng.GetBytes($b); $rng.Dispose()
$secret = 'lc_' + [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=')
$sha = [System.Security.Cryptography.SHA256]::Create()
$hash = (($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($secret)) | ForEach-Object { $_.ToString('x2') }) -join '')
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$sql = @"
INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at)
VALUES ('admin-console','Admin Console','admin','active','$now','$now',NULL);
INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at)
VALUES ('cred_admin0001','admin-console','$hash','$($secret.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');
"@
[System.IO.File]::WriteAllText("$PWD\mvp-bootstrap.sql", $sql, (New-Object System.Text.UTF8Encoding($false)))
npx wrangler d1 execute $DB --remote -c $CFG --file=./mvp-bootstrap.sql
Remove-Item .\mvp-bootstrap.sql
"===== 存进密码管理器，只显示一次 ====="
$secret
```

**预期**：`2 commands executed successfully`，然后打印 `lc_...`。

### 步骤 9 · 部署

```powershell
npx wrangler deploy -c $CFG
```

**记下** `https://lifeos-mvp.<你的子域>.workers.dev`：

```powershell
$base = 'https://lifeos-mvp.<你的子域>.workers.dev'
```

### 步骤 10 · 验证 `/health`

```powershell
Invoke-RestMethod "$base/health"
```

**必须看到**：`environment = production`、`auth_mode = d1`。

> 若 `auth_mode` 是 `static` → 部署的是旧代码，重新 deploy。

### 步骤 11 · 验证 REST

```powershell
$h = @{ Authorization = "Bearer $secret" }
Invoke-RestMethod "$base/api/whoami" -Headers $h
Invoke-RestMethod "$base/api/records" -Method Post -Headers $h -ContentType 'application/json' `
  -Body '{"id":"mvp-check-001","name":"云端验收档案","note":"这是一条 LifeOS Cloud 云端验收用的虚构人物档案，不对应任何真实人物。"}'
```

**预期**：`whoami` 返回 `client_id=admin-console`；创建返回 `created=true` 且 3 个 store 全 `ok`。

### 步骤 12 · 验证修改与一致性

```powershell
Invoke-RestMethod "$base/api/records/mvp-check-001" -Method Put -Headers $h -ContentType 'application/json' `
  -Body '{"name":"云端验收档案","note":"已修改：云端验收通过"}'
Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $h
```

**预期**：`updated=true`；再查 `comparison.all_three_equal = true`。

> ⚠️ `PUT` 必须带 `name`（接口按全量替换校验），只发 `note` 会返回 400 `missing_field`。

### 步骤 13 · 验证 MCP

```powershell
$init = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"manual","version":"1"}}}'
Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $init

$list = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
(Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $list).result.tools.name

$call = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_get_test_record","arguments":{"id":"mvp-check-001"}}}'
Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $call
```

**预期**：4 个工具名；`tools/call` 返回 `isError=false`，`present.d1/kv/r2` 全 `true`。

### 步骤 14 · 创建 AI 只读凭证

```powershell
$ai = Invoke-RestMethod "$base/api/admin/clients" -Method Post -Headers $h -ContentType 'application/json' `
  -Body '{"client_id":"ai-readonly","name":"AI Readonly","role":"read","expires_days":90}'
"===== AI 凭证，存进密码管理器 ====="
$ai.secret
```

### 步骤 15 · 验证权限与吊销

```powershell
$hAI = @{ Authorization = "Bearer $($ai.secret)" }

# 可读
Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI

# 不可写（应 403）
try { Invoke-RestMethod "$base/api/records" -Method Post -Headers $hAI -ContentType 'application/json' -Body '{"id":"x","name":"x"}' } catch { "写入: HTTP " + [int]$_.Exception.Response.StatusCode }

# 吊销后失效（应 401）
Invoke-RestMethod "$base/api/admin/clients/ai-readonly" -Method Delete -Headers $h
try { Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI } catch { "吊销后: HTTP " + [int]$_.Exception.Response.StatusCode }
```

**预期**：读取 200 / 写入 403 / 吊销后 401。

> 吊销后 AI 就用不了这个凭证了。**接入 AI 前需要重新创建一个只读客户端**（重复步骤 14，换个 client_id）。

---

## 3. AI 接入

### 3.1 你需要的三样东西

| 项目 | 值 |
|---|---|
| MCP 端点 | `https://<worker>.<子域>.workers.dev/mcp` |
| 凭证 | 只读客户端的 `lc_...`（**不是**管理员凭证） |
| 传输方式 | HTTP（远程 MCP） |

### 3.2 配置示例（支持远程 MCP 的客户端）

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://<worker>.<子域>.workers.dev/mcp",
      "headers": {
        "Authorization": "Bearer <只读客户端的 lc_...>"
      }
    }
  }
}
```

> 字段名各客户端略有差异（有的用 `transport` 而非 `type`）。
> 关键是：**URL 指向 `/mcp`，并带上 `Authorization: Bearer` 头。**

### 3.3 确认 AI 真的读到了云端数据

让 AI 调用：

```
工具：lifeos_get_test_record
参数：{"id": "mvp-check-001"}
```

**判定标准**（缺一不可）：

1. `isError` 为 `false`
2. 返回内容里 `present.d1`、`present.kv`、`present.r2` **全为 `true`**
3. `record_d1.note` 是 `已修改：云端验收通过`

满足这三条，才说明 **AI 不依赖本地电脑、通过公网读到了云端档案**。

> ⚠️ 如果客户端不支持远程 MCP（只支持本地 stdio），那就是**接入不了**，
> 不要用"协议层测过"冒充"已接入"。这种情况需要客户端支持 HTTP 传输。

---

## 4. 回滚与清理

### 4.1 回滚到上一个版本

```powershell
npx wrangler deployments list -c $CFG
npx wrangler rollback -c $CFG
```

### 4.2 完全下线（谨慎）

```powershell
# 删 Worker（保留数据）
npx wrangler delete -c $CFG

# 删数据（不可恢复，确认后再执行）
npx wrangler d1 delete lifeos-mvp-db
npx wrangler kv namespace delete --namespace-id <kv id>
npx wrangler r2 bucket delete lifeos-mvp-bucket
```

> D1 有 7 天 Time Travel（免费计划），删库前可先导出：
> `npx wrangler d1 export lifeos-mvp-db --remote --output backup.sql`

---

## 5. 故障排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `wrangler login` 不弹浏览器 | 默认浏览器问题 | 复制终端里的 URL 手动打开 |
| `d1 create` 报已存在 | 重名 | 脚本会自动复用；手工方式换个名字 |
| `r2 bucket create` 报 `enable R2` | R2 未启用 | 后台 Enable R2 |
| dry-run 报 `Unexpected token` | 配置被改坏 | 重新复制模板 |
| deploy 报 `binding not found` | ID 填错或账号不符 | 核对 ID 与 `wrangler whoami` |
| `/health` 500 | migration 没跑 | 重跑步骤 7 |
| `auth_mode` 显示 `static` | 部署了旧代码 | 重新 deploy |
| 所有请求 401 `invalid_token` | 凭证错/未播种 | 重跑步骤 8 |
| 所有请求 401 `auth_backend_error` | D1 表缺失 | 重跑步骤 7 |
| `POST /api/records` 500 | KV/R2 绑定错 | 看 deploy 输出的绑定清单 |
| `PUT /api/records` 400 `missing_field` | 漏了 `name` | PUT 要带 `name` |
| 429 `rate_limited` | 触发 120 次/分钟 | 等 60 秒 |
| `Exceeded CPU` | 免费版 CPU 限制 | 少见；确认后考虑升级 |

---

## 6. 验收清单（逐项打勾）

- [ ] `/health` 200 且 `environment=production`
- [ ] `/health` 的 `auth_mode=d1`
- [ ] migrations 4 条全部 ✅，8 张表存在
- [ ] `whoami` 返回 `client_id=admin-console`
- [ ] 未授权访问返回 401
- [ ] 错误凭证返回 401
- [ ] 创建 `mvp-check-001` 成功，三存储全 ok
- [ ] 修改成功，再查 note 已变
- [ ] `all_three_equal = true`
- [ ] MCP `initialize` 返回 `2025-11-25`
- [ ] MCP `tools/list` 返回 4 个工具
- [ ] MCP `tools/call` 读到 `mvp-check-001`
- [ ] 只读凭证可读、写入 403
- [ ] 吊销后旧凭证 401
- [ ] 故障注入返回 400
- [ ] 后台能看到用量，费用为 0
- [ ] 管理员凭证与 AI 凭证都已存进密码管理器

---

## 7. 安全红线（务必遵守）

1. **管理员凭证只由你保管，不要交给 AI。** AI 只用 `read` 角色凭证。
2. 不要把任何 `lc_...` 写进 Markdown、聊天记录、截图或 Git。
3. 不要把真实个人数据放进云端——当前所有表都是 `test_*`，只用于虚构数据。
4. 定期轮换：`POST /api/admin/clients/{id}/rotate` 会作废旧凭证并返回新凭证。
5. 不再需要的客户端立刻吊销：`DELETE /api/admin/clients/{id}`。
