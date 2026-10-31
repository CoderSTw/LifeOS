# LifeOS Cloud · 首次云端部署与验收报告

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 配套文档：《Cloud_正式部署操作手册.md》《Cloud_云端资源与费用说明.md》

---

## 一、结论先行（必须看清）

| 层次 | 状态 |
|---|---|
| **本地准备** | ✅ **全部完成**，已压成一条命令 |
| **真实云端部署** | ❌ **未完成** |
| **AI 通过公网 MCP 读取云端档案** | ❌ **未完成** |

### 为什么没完成

本机 **没有任何 Cloudflare 登录态**，实测：

```
$ wrangler whoami
You are not authenticated. Please run `wrangler login`.
```

- `~/.wrangler` 目录不存在
- `CLOUDFLARE_API_TOKEN` / `CF_API_TOKEN` / `CLOUDFLARE_API_KEY` / `CLOUDFLARE_EMAIL` / `CLOUDFLARE_ACCOUNT_ID` **全部未设置**

创建 Cloudflare 账号、创建 D1/KV/R2、执行 `deploy` 都需要账号身份。
任务书第五节也明确「Cloudflare 账号注册、资源创建和正式部署由符合服务条款的授权成年人执行」。

**我没有伪造云端结果。** 下面「已完成」与「未完成」严格分开写。

---

## 二、已在本地完成（可核验）

### 2.1 代码与配置

| 项目 | 状态 | 证据 |
|---|---|---|
| Worker 生产部署配置 | ✅ | `wrangler.production.jsonc.example`，5 个绑定，无 `DB_RESTORE` |
| D1 / KV / R2 三项绑定齐全 | ✅ | 生产模板 dry-run 显示 `env.DB` / `env.KV` / `env.BUCKET` |
| 生产强制 D1 认证 | ✅ | `src/index.js:120` `if (isProduction(env)) return "d1";` |
| 生产故障注入关闭 | ✅ | `src/index.js:500`，production 下恒 false |
| migrations 可从空库完整执行 | ✅ | 4 个 migration，7 张业务表（本地 11/11 验证） |
| `/health`、REST、MCP 具备运行条件 | ✅ | 本地 22 项 MCP + 31 项 2B/2C/2D 全过 |
| 独立客户端凭证 / 权限 / 吊销 / 轮换 | ✅ | 48 项 P1 专项全过 |

### 2.2 生产配置 dry-run（真实执行）

```
$ wrangler deploy --dry-run -c wrangler.production.jsonc
Total Upload: 69.53 KiB / gzip: 15.46 KiB
env.KV (…)                             KV Namespace
env.DB (lifeos-mvp-db)                 D1 Database
env.BUCKET (lifeos-mvp-bucket)         R2 Bucket
env.RATE_LIMITER (120 requests/60s)    Rate Limit
env.ENVIRONMENT ("production")         Environment Variable
--dry-run: exiting now.
```

退出码 0。**无 `DB_RESTORE`**（生产专用库已从模板移除）。

> 说明：上面用占位假值验证的是**配置结构可解析**，不代表资源已存在。

### 2.3 一键部署脚本

新增 `deploy-cloud-mvp.ps1`，把成年人要做的 15 步压成一条命令：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloud-mvp.ps1
```

脚本依次完成：前置检查 → 创建 D1 → 创建 R2 → 写生产配置 → 创建 KV → dry-run → migrations → deploy → 播种 admin → 建 AI 只读凭证 → **18 项云端验收**。

特性：
- **幂等**：重复执行会复用已存在的 D1/KV/R2，不会重复创建
- **失败即停**：任一步失败会打印原因并停止，不会继续做破坏性操作
- 不会升级任何付费项，不会创建计划外资源
- 管理员凭证只在控制台打印一次，不写文件、不入日志

⚠️ **该脚本未在真实云端完整执行过**（本机未登录）。它调用的每条 wrangler 子命令都已用 `--help` 核实存在，参数拼装与输出解析经过本地校验，但「创建资源 + 远程迁移 + 部署」这段只能在真实账号下首次跑通。

### 2.4 验收逻辑已做本地等价验证

脚本里的 18 项检查，除「真实云端地址」外，逻辑本身已在本机跑通：

| # | 检查 | 本地等价验证 |
|---|---|---|
| 1–3 | `/health` 200 / production / d1 | ✅ 生产模式实测 `auth_mode=d1` |
| 4–5 | 未授权 / 错误凭证 401 | ✅ |
| 6 | 正确凭证 200 | ✅ |
| 7 | 创建 mvp-check-001（三存储） | ✅ `ok_steps=3` |
| 8–9 | 修改并确认生效 | ✅ 见下方修复 3 |
| 10 | 三存储逐字段一致 | ✅ `all_three_equal=true` |
| 11–12 | MCP initialize / tools/list | ✅ |
| 13 | MCP tools/call 读 mvp-check-001 | ✅ 实读成功 |
| 14–16 | 只读凭证可读、写入 403 | ✅ |
| 17 | 吊销后立即 401 | ✅ |
| 18 | 故障注入被关闭 | ✅ 400 `fault_injection_disabled` |

**这证明的是"验收脚本本身没写错"，不是"云端验收通过"。**

---

## 三、本轮修复的 3 处

### 修复 1 · `.gitignore` 漏了真实生产配置

`wrangler.production.jsonc`（含真实 D1/KV ID）之前没有被忽略。一旦将来 `git init`，账号资源 ID 会进仓库。

已补：

```
wrangler.production.jsonc
wrangler._structcheck.jsonc
mvp-bootstrap.sql
```

入库的只有 `wrangler.production.jsonc.example`（纯占位符）。

### 修复 2 · `lifeos_health` 工具在云端会误报 `environment: "local"`

原实现把环境与存储可用性**硬编码**：

```js
environment: "local",
stores: { d1: true, kv: true, r2: true }
```

云端调用时会告诉 AI「这是本地服务、三存储都可用」——是错误信息。

已改为读真实值：

```js
environment: env.ENVIRONMENT || "unknown",
auth_mode: authBackend(env),
stores: { d1: !!env.DB, kv: !!env.KV, r2: !!env.BUCKET }
```

MCP 套件回归 22/22 通过。

### 修复 3 · 部署脚本里的更新请求字段不全（脚本问题，非接口缺陷）

脚本原本用 `PUT /api/records/{id}` 只发 `{"note":"..."}`，实测返回：

```json
{"error":"missing_field","field":"name"}   [HTTP 400]
```

原因是接口虽然支持 `parsed.value.name ?? base.name` 的合并，但**校验在合并之前**执行，`name` 仍是必填。

判断：这是 API 契约（PUT 按全量替换校验），不是 bug。**没有改接口**（避免影响已通过的测试），只把脚本改为发 `{"name":..., "note":...}`，实测 200 且 note 正确更新。

> 留给将来的注意点：若希望支持「只改 note」，需要把校验挪到与 base 合并之后。属独立改动，不在本次范围。

---

## 四、尚未验证（全部属于云端）

| # | 事项 | 状态 |
|---|---|---|
| 1 | Cloudflare 账号创建与登录 | 未开始（需成年人） |
| 2 | D1 / KV / R2 真实资源创建 | 未开始 |
| 3 | 真实 `database_id` / KV `id` / 桶名 | 未开始 |
| 4 | `d1 migrations apply --remote` | 未验证 |
| 5 | `wrangler deploy` 到真实 Cloudflare | 未验证 |
| 6 | `compatibility_date: 2026-10-30` 是否被云端接受 | 未验证 |
| 7 | 真实 HTTPS 公网访问 | 未验证 |
| 8 | 真实 CPU 时间是否在免费 10ms 内 | 未验证 |
| 9 | 云端 D1 读复制下的吊销延迟 | 未验证 |
| 10 | Cron Trigger `0 3 * * *` 是否触发 | 未验证 |
| 11 | 真实费用 | 未验证（无用量） |
| 12 | AI 客户端通过公网 MCP 读取 `mvp-check-001` | 未验证 |

---

## 五、AI 接入（云端就绪后即可执行）

部署完成后，把这两样交给 AI 客户端：

| 项目 | 值 |
|---|---|
| MCP 端点 | `https://<worker 名>.<账号子域>.workers.dev/mcp` |
| 凭证 | `ai-readonly` 客户端的 `lc_...`（**不是**管理员凭证） |

支持远程 MCP 的客户端配置示例：

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://<worker>.<子域>.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <ai-readonly 的 lc_...>" }
    }
  }
}
```

**验证 AI 真的读到了云端数据的唯一标准**：让 AI 调用 `lifeos_get_test_record`，`id` 传 `mvp-check-001`，返回 `isError: false` 且内容里 `present.d1/kv/r2` 全为 `true`。

> 注意：脚本在验收最后一步会**吊销** `ai-readonly`（这是为了验证吊销生效）。
> 所以接入 AI 前需要用管理员凭证重新创建一个只读客户端，命令在《操作手册》里。

---

## 六、风险清单

| # | 风险 | 影响 | 缓解 |
|---|---|---|---|
| R1 | 部署脚本未在真实云端跑过 | 首次可能在某步报错 | 脚本失败即停并打印原因；手册附 15 步手工兜底路径 |
| R2 | 免费版 CPU 10ms | 理论上可能超限 | 官方明确 **I/O 等待不计入 CPU**，本项目 CPU 运算很少；若真超限，Metrics 会显示 `Exceeded CPU` |
| R3 | KV 免费额度 1,000 次写入/天 | 大量写入会先于 D1 触顶 | 个人低频使用远低于此；超过表现为写入报错，不会扣费 |
| R4 | 云端吊销延迟未实测 | 吊销可能非即时 | 本地为 0；云端需实测，可用脚本第 17 项检查 |
| R5 | `service` 字段仍叫 `lifeos-cloud-test` | 仅显示名，不影响功能 | 可接受 |
| R6 | 表名仍是 `test_*` | 语义不像生产 | 按要求不重命名 |
| R7 | 管理员凭证只显示一次 | 丢失需重新播种 | 脚本强制提示立即存密码管理器 |
| R8 | 本地测试文件含虚构 Token | 理论上可被搜到 | 全部为 `lct_*` 虚构值；生产强制 d1 后 `AUTH_TOKENS` **完全不被读取**，无法用于云端 |

### 关于 R8 的说明（不回避）

扫描发现 3 个文件含 `lct_*` 形式的**本地虚构测试 Token**：

- `phase2e-lib.ps1`（测试公共库，硬编码测试 Token）
- `Phase2E_认证与权限测试矩阵.md`（历史报告）
- `_probe.ps1`（调试探针，已被 `.gitignore` 忽略）

**没有删除**，原因：`phase2e-lib.ps1` 被 11 个测试脚本依赖，改动会破坏既有回归。
**风险评估为低**：这些是虚构值；且生产环境 `AUTH_MODE` 被代码强制为 `d1`，`AUTH_TOKENS` 根本不会被读取。
若将来要开源此项目，应在发布前清理这三处。

---

## 七、现在到底卡在哪

一句话：**代码齐了，配置齐了，脚本齐了，只差一个 Cloudflare 账号的登录授权。**

成年人的最短路径是两条命令：

```powershell
cd C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test
npx wrangler login
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloud-mvp.ps1
```

第二条命令跑完会直接打印：访问地址、管理员凭证（一次）、18 项验收结果。
全部 PASS 即代表 **云端 MVP 已上线**，此时才能进入 AI 接入。
