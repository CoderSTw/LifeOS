# Phase 3B · 修改文件清单

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 备份目录：`Phase3B_PreBackup\`（修改前快照，含 SHA256 清单）

---

## 1. 变更总览

| 类型 | 数量 |
|---|---|
| 修改的既有文件 | **4** |
| 新增的源码/配置/脚本 | **5** |
| 新增的 migration | **1** |
| 新增的测试日志 | **3** |
| 新增的交付物 | **6** |
| 备份文件 | **8** |
| 未改动（仅校验） | `wrangler.jsonc`、`package.json`、`package-lock.json`、`schema.sql`、历史 migration |

**代码规模变化**：`src/index.js` 1,649 行 → 2,018 行（**+369 行**），61,625 B → 75,011 B（+13,386 B）。

---

## 2. 修改的既有文件（4 个）

### 2.1 `src/index.js` —— 主要改动

| 变更点 | 类型 | 说明 |
|---|---|---|
| `AUTH_MODE` 双后端 | 新增 | `static`（默认，原逻辑）/ `d1`（P1 新体系） |
| `authBackend()` | 新增 | 读取并规范化 `AUTH_MODE` |
| `generateCredentialSecret()` | 新增 | CSPRNG 32 字节 → base64url → `lc_` 前缀 |
| `credentialPrefix()` / `randomId()` | 新增 | 前缀提取、凭证 ID 生成 |
| `CLIENT_ID_RE` | 新增 | 客户端 ID 字符集校验（防注入日志/路径） |
| `authenticateD1()` | 新增 | D1 凭证查询 + 六类状态判定 |
| `authenticateStatic()` | 重构 | 原 `authenticate()` 的静态表逻辑**原样搬入**，行为不变 |
| `authenticate()` | 改写 | 改为解析 Bearer 后按模式分派的调度器 |
| `audit()` | 扩展 | 新增 `client_id` / `credential_id` 两列写入 |
| `guard()` | 扩展 | 新增可选 `preAuth` 参数，避免重复认证；审计带客户端标识 |
| `rateLimitKey()` | **重写** | 由 `async (env, request)`（内部再认证一次）改为 `(request, auth)` 复用结果 |
| `handleMcp()` | 扩展 | 新增 `preAuth` 参数，复用已认证结果 |
| `/api/whoami` | 扩展 | 响应新增 `auth_mode` / `client_id` / `credential_id` |
| 客户端管理路由 | 新增 | `/api/admin/clients` 系列 5 个端点 |
| `listClients()` / `getClient()` | 新增 | 列表与详情（**显式不 SELECT `key_hash`**） |
| `createClient()` | 新增 | 创建客户端 + 首代凭证，返回一次性 secret |
| `rotateClient()` | 新增 | D1 batch 原子轮换，generation 递增 |
| `revokeClient()` | 新增 | 吊销客户端及其全部凭证，含自吊销保护 |
| `revokeCredential()` | 新增 | 吊销单个凭证 |

**改动原则**：既有业务逻辑（Phase 2C/2D/2E 的 CRUD、三存储、补偿、MCP 工具）**一行未动**，
只在认证入口与路由表上做加法。

### 2.2 `.gitignore`

新增两行：

```
Phase3B_PreBackup/
phase3b-dryrun-out/
```

原因：本阶段新增了备份目录与 dry-run 产物目录，需一并排除。
（`.dev.vars.*` 规则已存在，`.dev.vars.p1` 自动被覆盖。）

### 2.3 `wrangler.production.jsonc.example`

在文件末尾的 Secrets 说明段落中新增：

- `AUTH_MODE` Secret 的说明（推荐值 `d1`）
- 标注 `AUTH_TOKENS` / `AUTH_TOKEN_MODE` **仅在 `AUTH_MODE=static` 时需要**
- P1 首次部署的「播种 admin 客户端」操作步骤
- 说明播种完成后可删除 `AUTH_TOKENS`

原因：Phase 3A 的模板只描述了静态 Token 方案，P1 之后必须同步更新，否则按模板部署会走错模式。

### 2.4 `run-phase2e-f3.ps1`（备份恢复测试脚本）

第 61 行的 DROP 清单补充两张 P1 新表：

```diff
- 'DROP TABLE IF EXISTS test_people; ... DROP TABLE IF EXISTS test_auth_log; DROP TABLE IF EXISTS d1_migrations;'
+ 'DROP TABLE IF EXISTS test_people; ... DROP TABLE IF EXISTS test_auth_log; DROP TABLE IF EXISTS auth_credentials; DROP TABLE IF EXISTS auth_clients; DROP TABLE IF EXISTS d1_migrations;'
```

原因：0005 迁移新增了 `auth_clients` / `auth_credentials`。恢复库若残留这两张表，
导入时（单事务）会因「表已存在」整体回滚，导致恢复库缺表、测试误报失败。
**这是真实发生的故障**（见全量回归报告 T3），不是预防性改动。

---

## 3. 新增的 migration（1 个）

### `migrations/0005_phase3b_auth_clients.sql`（1,667 B）

| 内容 | 说明 |
|---|---|
| `CREATE TABLE auth_clients` | 客户端身份：client_id / name / role / status / 时间戳 |
| `CREATE TABLE auth_credentials` | 凭证：credential_id / client_id / key_hash(UNIQUE) / key_prefix / generation / status / 时间戳 |
| `CREATE INDEX idx_auth_credentials_client` | 按客户端查凭证 |
| `CREATE INDEX idx_auth_credentials_status` | 按状态统计 |
| `ALTER TABLE test_auth_log ADD COLUMN client_id` | 审计扩展 |
| `ALTER TABLE test_auth_log ADD COLUMN credential_id` | 审计扩展 |

**合规性**：
- 编号 `0005` **大于**已应用的最大编号 `0004` —— 若写成更小编号，Wrangler 会视作"已跳过"而不执行
- 全部使用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`，**幂等**
- **不修改、不删除任何既有表或数据**
- 已在主库与全新隔离库两处验证（主库幂等应用；隔离库从零建出 7 张表）

---

## 4. 新增的配置文件（1 个）

### `.dev.vars.p1`（P1 测试模式）

```
ENVIRONMENT=local
AUTH_MODE=d1
ALLOW_FAULT_INJECTION=true
```

**不含 `AUTH_TOKENS`** —— 这是刻意的：证明 `d1` 模式完全不依赖静态 Token 表。

用途：切换到 P1 模式测试时复制为 `.dev.vars`，测试后从 `.dev.vars.local.bak` 恢复。
已被 `.gitignore` 的 `.dev.vars.*` 规则覆盖。

---

## 5. 新增的脚本（3 个）

| 文件 | 大小 | 用途 |
|---|---|---|
| `run-phase3b-p1.ps1` | ~19 KB | P1 认证专项 48 项测试。自行播种虚构凭证（明文只在内存） |
| `run-phase3b-migration.ps1` | ~6 KB | 全新隔离库从零执行 migrations，11 项验证 |
| `gen-phase3b-manifest.ps1` | ~3 KB | 生成 SHA256 清单与修改前后对照 |

所有脚本均保存为 **UTF-8 with BOM**（PowerShell 5.1 在无 BOM 时按 GBK 解析，中文会吞掉引号导致语法错误——这是 Phase 2D 起反复踩到的坑）。

---

## 6. 新增的测试证据（3 个日志 + 2 个 dry-run 产物）

| 文件 | 内容 |
|---|---|
| `phase3b-log-p1.txt` | P1 48 项完整日志（含每个请求方法/URL/状态码/响应体/耗时） |
| `phase3b-log-migration.txt` | 迁移 11 项日志（含 DROP 输出、apply 输出、表清单） |
| `phase3b-dryrun-final.txt` | dry-run 原始输出 |
| `phase3b-dryrun-out/index.js` | 打包产物 70,649 B |
| `phase3b-dryrun-out/index.js.map` | sourcemap 134,797 B（本地，不上传） |

---

## 7. 新增的交付物（6 个）

| # | 文件 |
|---|---|
| 1 | `Phase3B_DryRun打包验证报告.md` |
| 2 | `Phase3B_P1认证升级报告.md` |
| 3 | `Phase3B_认证专项测试报告.md` |
| 4 | `Phase3B_全量回归测试报告.md` |
| 5 | `Phase3B_修改文件清单.md`（本文件） |
| 6 | `Phase3B_SHA256清单.txt` |

---

## 8. 备份目录 `Phase3B_PreBackup\`（8 个文件）

| 文件 | 原始大小 |
|---|---|
| `index.js` | 61,625 B |
| `wrangler.jsonc` | 2,011 B |
| `.dev.vars` | 1,120 B |
| `.gitignore` | 1,277 B |
| `migrations\0002_phase2d_create_test_events.sql` | 353 B |
| `migrations\0003_phase2e_auth_records_ops.sql` | 1,307 B |
| `migrations\0004_phase3a_create_test_people.sql` | 1,121 B |
| `migrations\0005_phase3b_auth_clients.sql` | 1,667 B |

> 说明：`0005` 是在修改代码**之前**创建的，因此它也在备份里（备份时尚未被任何代码引用），
> 这样备份能完整反映"改代码前的仓库状态"。

---

## 9. 未改动的文件（重要）

以下文件**完全未修改**，仅读取校验：

| 文件 | SHA256（前 16 位） | 说明 |
|---|---|---|
| `wrangler.jsonc` | `FA3114DBC3094CD0` | 与备份**完全一致**（限流阈值临时改 3 后已精确还原，字节级相同） |
| `package.json` | 未变 | 依赖未增加 |
| `package-lock.json` | 未变 | 未安装任何新依赖 |
| `schema.sql` | 未变 | 历史建表脚本保留原样 |
| `migrations/0002` / `0003` / `0004` | 未变 | 已应用的 migration 一律不改 |

**特别说明**：本阶段**没有新增任何第三方依赖**。P1 只用 Web Crypto API（`crypto.getRandomValues`、`crypto.subtle.digest`），
这是 Workers 运行时内置能力，不需要 npm 包。

---

## 10. 修改前后 SHA256 对照

完整对照见 `phase3b-file-diff.txt`，摘要：

| 文件 | 修改前 | 修改后 | 是否变更 |
|---|---|---|---|
| `wrangler.jsonc` | `FA3114DB…FB712` | `FA3114DB…FB712` | **NO** |
| `src/index.js` | `B338FF78…38D51` | `0A61F973…B7784` | **YES** |
| `.gitignore` | `6242CBFE…13527` | `6E60BBD0…BE069` | **YES** |
| `migrations/0005…sql` | `040578D5…30E4A` | `040578D5…30E4A` | **NO**（创建后未再改） |

---

## 11. 未做的改动（明确边界）

| 事项 | 为什么没做 |
|---|---|
| `test_*` 表重命名 | 任务明确要求"不擅自进行 test_* 全局重命名"；源码 32 处引用，属独立重构 |
| 删除 `DB_RESTORE` 绑定 | 本地恢复测试仍在用；生产模板已移除，云端按模板部署即可 |
| 真实资源 ID 替换 | 禁止创建远程资源，无真实 ID 可用 |
| 短期令牌 / 刷新流程 | 需要签发端与状态层，属架构级改动，本阶段只做最小可行方案 |
| 自动轮换 Cron | 需先确定轮换策略，属后续工作 |
| 删除 `AUTH_TOKENS` | `static` 模式仍需要它做回归测试；云端播种完成后可删 |
