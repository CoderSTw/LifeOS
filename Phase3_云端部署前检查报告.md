# Phase 3：云端部署前检查报告

- **检查时间**：2026-10-30 17:27 – 17:40（GMT+8）
- **检查对象**：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
- **检查性质**：**只读审计**。未登录 Cloudflare、未执行 `wrangler deploy`、未创建远程资源、未修改任何代码或配置
- **前置依据**：Phase 2B/2C/2D/2E 完成，本地 153 项 PASS

> **本报告不含任何密钥或 Token 值**。涉及 `.dev.vars` 的内容仅列变量名与条目数量。

---

## 0. 检查结论（先行）

**结论：必须先修复问题，才能开始部署准备。**

共发现 **14 项必须修复**，其中 **4 项属阻断级**：

| 级别 | 问题 | 不修的后果 |
|---|---|---|
| 🔴 阻断 | `.dev.vars` 未做版本控制排除 | 密钥可能被提交到仓库 |
| 🔴 阻断 | `test_people` 没有 migration | 云端全新库缺表，2C 接口全部 500 |
| 🔴 阻断 | 生产 token 仍是本地静态明文 | 长期有效密钥泄露即全量暴露 |
| 🔴 阻断 | `ALLOW_FAULT_INJECTION=true` | 任何 write token 可主动制造写入失败 |

---

# A. 已满足部署条件（13 项）

## A1. Worker 入口规范

```js
// src/index.js L367
export default {
  async fetch(request, env) { ... }
}
```

- 单一 `export default`，符合 Workers 模块语法
- 无 `scheduled` / `queue` / `email` 等未声明的事件处理器
- 文件 1,493 行 / **54.5 KB**，远低于免费版 1 MB 限制

## A2. 无 Node.js 专用 API

| 检查项 | 命中 |
|---|---|
| `require(` | 0 |
| `process.` | 0 |
| `fs.` | 0 |
| `child_process` | 0 |
| `Buffer.` | 0 |
| `__dirname` | 0 |
| `window.` | 0 |

因此**不需要 `nodejs_compat` 兼容标志**。

## A3. 零运行时依赖

```json
"devDependencies": { "wrangler": "4.156.0" }
```

`dependencies` 为空。部署包只有 `src/index.js` 一个文件，无需打包第三方库。

## A4. 无本地路径 / 本地地址硬编码

| 模式 | 命中 |
|---|---|
| `C:\Users` | 0 |
| `.wrangler` | 0 |
| `127.0.0.1` | 0 |
| `localhost` | 0 |
| `:8787` | 0 |
| `AppData` / `Temp\` | 0 |

## A5. 无 Token 硬编码

| 检查项 | 结果 |
|---|---|
| `lct_` 前缀在源码中出现 | **0 次** |
| `env.AUTH_TOKENS` 引用 | 1 次（仅读取，不写死） |

Token 全部来自运行时环境变量。

## A6. 所有 `/api/*` 在路由分发前统一鉴权

```js
if (path === "/health") { ... }              // 公开
if (path === "/mcp") { return handleMcp(...) } // 内部自带鉴权
if (path.startsWith("/api/")) {
  const denied = await guard(env, request, path);
  if (denied) return denied;                  // ← 先鉴权，再进业务路由
} else {
  return err("not_found", 404);
}
```

**鉴权在业务路由之前执行**，不存在"先执行再检查"的绕过路径。

## A7. 管理接口归 admin

```js
if (path.startsWith("/api/admin")) return "admin";
```

`/api/admin/stats`、`/api/admin/auth-log` 均要求 admin 角色，write 角色访问返回 403（Phase 2E B9 已实测）。

## A8. 错误响应不泄露内部信息

- 源码中 `.message` 引用次数：**0**
- 统一返回 `{error: "internal_error"}`，不含堆栈、SQL、env、路径
- Phase 2E 已对 17 个错误响应做过 15 关键词扫描，命中 0 处

## A9. `AUTH_TOKENS` 缺失时 fail-closed

```js
function parseTokenTable(env) {
  const raw = env.AUTH_TOKENS;
  if (!raw) return [];          // ← 无密钥 → 空表
  ...
}
```

密钥未注入时，所有请求返回 401，**不会变成"无鉴权"**。这是正确的失败方向。

## A10. 故障注入缺失时 fail-safe

```js
function injectionEnabled(env) {
  return String(env.ALLOW_FAULT_INJECTION || "").toLowerCase() === "true";
}
```

变量不存在 → `false` → 注入被拒绝。默认安全。

## A11. Migration 幂等、无破坏性语句

| 检查项 | 结果 |
|---|---|
| 建表语句 | 全部 `CREATE TABLE IF NOT EXISTS` |
| 索引 | `CREATE INDEX IF NOT EXISTS` |
| `DROP TABLE` | **0 处** |
| `DELETE` / `TRUNCATE` | **0 处** |
| 依赖关系 | 0003 不依赖 0002 的数据，可独立执行 |

## A12. 配置无远程凭据

`wrangler.jsonc` 中：无 `account_id`、无 `remote: true`、无 `preview_id`、无任何 token 字段。

## A13. 命名符合 Cloudflare 要求

Worker 名 `lifeos-cloud-test`：小写、连字符、无非法字符，符合 Worker 命名规则。

---

# B. 必须修复的问题（14 项）

## 🔴 B1【阻断】`.dev.vars` 未做版本控制排除

**现状**

| 检查 | 结果 |
|---|---|
| 是否存在 `.git` 仓库 | **否** |
| 是否存在 `.gitignore` | **否** |
| `.dev.vars` 是否存在 | **是**（998 字节） |

**问题**：项目当前没有版本控制，也没有 `.gitignore`。一旦有人执行 `git init && git add .`，`.dev.vars` 会**连同明文 token 一起被提交**。

`.dev.vars` 内含 2 个变量：
- `AUTH_TOKENS`（含 **5 个** token 条目，此处不列值）
- `ALLOW_FAULT_INJECTION`

**修复要求**
1. 立即创建 `.gitignore`，至少包含：
   ```
   .dev.vars
   .wrangler/
   node_modules/
   phase2e-backup/
   *.log
   ```
2. 若未来启用 git，提交前用 `git check-ignore -v .dev.vars` 确认生效
3. 确认 `.dev.vars` 从未进入任何历史提交

---

## 🔴 B2【阻断】`test_people` 表没有 migration

**这是本次检查最重要的发现。**

| 表 | 由谁创建 | 云端 `migrations apply` 后是否存在 |
|---|---|---|
| `test_events` | migration `0002` | ✅ 会创建 |
| `test_records` | migration `0003` | ✅ 会创建 |
| `test_operations` | migration `0003` | ✅ 会创建 |
| `test_auth_log` | migration `0003` | ✅ 会创建 |
| **`test_people`** | **`schema.sql`（不是 migration）** | ❌ **不会创建** |

**证据**：两个 migration 文件里 `test_people` 只出现在**注释**中（"不修改、不删除任何既有表（test_people …）"），没有任何 `CREATE TABLE test_people`。

**后果**：在云端全新 D1 上执行 `wrangler d1 migrations apply` 后，`test_people` 不存在。所有 Phase 2C 接口（`/api/test-people` 系列）会抛 SQL 错误并返回 500。

本地之所以没暴露，是因为本地库的 `test_people` 是早期用 `schema.sql` 手工建的。

**修复要求**
1. 新增 migration（建议 `0001_create_test_people.sql` 或 `0004_...`），用 `CREATE TABLE IF NOT EXISTS test_people (...)`，**结构必须与现有 `schema.sql` 一致**
2. 在本地全新库上验证：删库 → `migrations apply --local` → 5 张表齐全
3. 注意：若本地已应用过 0003，新增 0001 会因序号小于已应用项而**不被执行**，需确认 Wrangler 的排序行为，或改用 0004

---

## 🔴 B3【阻断】生产 token 方案未就绪

**现状**

| 项 | 值 |
|---|---|
| 存储位置 | `.dev.vars`（本地明文文件） |
| token 数量 | 5 个 |
| 有效期 | 至 `2099-01-01`（**长期有效**） |
| 存储形式 | **明文**（非哈希） |
| 轮换机制 | 无 |
| 吊销机制 | 无 |

**问题**：这是本地开发用的静态 token，**不能用于生产**。

- 明文存储：任何能读文件的人都能拿到
- 长期有效：泄露后永久可用
- 无法吊销：改 token 只能整体替换
- 无轮换：没有定期更新机制

**修复要求**
1. 改用 Cloudflare Secrets：`wrangler secret put AUTH_TOKENS`
2. 至少改为**存哈希**（SHA-256 / bcrypt），比对哈希而非明文
3. 引入**短期令牌**（如 24 小时）+ 刷新机制，或接 Cloudflare Access
4. 每个客户端**独立 token**，可单独吊销（不要共用 admin token）

---

## 🔴 B4【阻断】`ALLOW_FAULT_INJECTION=true` 已开启

**现状**：`.dev.vars` 中该值为 `true`。

**问题**：故障注入是测试专用能力。若云端沿用，任何持有 **write** token 的人都能对 `POST /api/integration/ops` 传 `_inject` 参数，主动制造 KV/R2 写入失败，把记录打成 `needs_manual` 残留状态。这是一条**可被滥用制造数据损坏**的路径。

**修复要求**
1. 云端**不设置**该变量（默认即 false）
2. 或显式设为 `false`
3. 部署后立即验证：带 `_inject` 的请求应返回 400 `fault_injection_disabled`

---

## 🟠 B5 D1 `database_id` 是虚构 UUID

```jsonc
{ "binding": "DB",         "database_id": "11111111-1111-4111-8111-111111111111" }
{ "binding": "DB_RESTORE", "database_id": "33333333-3333-4333-8333-333333333333" }
```

**问题**：两个 ID 都是本地占位符，云端不存在对应数据库。

**修复**：执行 `wrangler d1 create` 取得真实 ID 并替换。**不要用同一个库同时充当 DB 和 DB_RESTORE。**

---

## 🟠 B6 KV namespace id 是虚构值

```jsonc
"kv_namespaces": [{ "binding": "KV", "id": "22222222222222222222222222222222" }]
```

**修复**：`wrangler kv namespace create KV` 取得真实 32 位 ID。

---

## 🟠 B7 R2 bucket 名是测试名

```jsonc
"r2_buckets": [{ "binding": "BUCKET", "bucket_name": "lifeos-cloud-test-bucket" }]
```

**问题**：R2 bucket 名在账号内全局唯一。若该名已被占用，创建会失败。

**修复**：确认云端 bucket 名可用，或改为带唯一后缀的名字（如 `lifeos-prod-cn-2026`）。

---

## 🟠 B8 `DB_RESTORE` 是死绑定（代码零引用）

| 检查 | 结果 |
|---|---|
| `env.DB_RESTORE` 在源码中引用 | **0 次** |
| 配置中是否存在 | 存在 |

**问题**：这个绑定是 Phase 2E 为备份恢复测试加的，**业务代码完全没用到**。部署到云端会白建一个 D1 数据库并持续占用配额。

**修复**：云端配置中**删除该绑定**，或仅在测试环境保留（用 `env` 分环境配置）。

---

## 🟠 B9 `/health` 硬编码 `environment: "local"`

```js
// src/index.js L377-379
return json({
  service: "lifeos-cloud-test",
  version: "0.2.0-phase2e",
  environment: "local"      // ← 硬编码
});
```

**问题**：云端部署后 `/health` 仍会返回 `environment: "local"`，会误导监控与排查。

**修复**：改为从 `env.ENVIRONMENT` 读取（默认 `"unknown"`），或至少改成不依赖部署环境的固定值。

---

## 🟠 B10 无速率限制

| 检查 | 命中 |
|---|---|
| `rateLimit` / `RateLimit` | 0 |
| 请求计数 / 滑动窗口 | 无 |

**问题**：token 可被无限次暴力尝试。虽然 token 是 24 字符随机串，暴力破解不现实，但**没有限流仍意味着**：单个 token 泄露后可被无限次调用，产生无上限的请求量（直接关联费用）。

**修复**：加基于 KV 或 Durable Object 的滑动窗口限流（如每 token 每分钟 60 次）。

---

## 🟡 B11 表名与服务名仍是测试语义

| 位置 | 当前值 |
|---|---|
| 4 张表 | `test_people` / `test_events` / `test_records` / `test_operations` |
| 审计表 | `test_auth_log` |
| 服务名 | `lifeos-cloud-test` |
| 源码中 `test_*` 表引用 | **32 处** |

**问题**：正式数据入库后，"test" 前缀会造成严重误解，也不利于后续迁移。

**建议**：正式化时统一改为 `lifeos_*`。**注意这是 32 处代码 + 4 个 migration 的联动改动，建议在 B2 修 migration 时一并进行。**

---

## 🟡 B12 无 observability / 日志配置

`wrangler.jsonc` 中缺失项：

| 配置项 | 状态 |
|---|---|
| `observability` | 缺失 |
| `tail_consumers` | 缺失 |
| `limits` | 缺失 |
| `routes` / `workers_dev` | 缺失 |
| `compatibility_flags` | 缺失（当前不需要） |

**问题**：部署后没有结构化日志与指标，出问题无法排查。`routes` 缺失意味着默认走 `*.workers.dev` 子域（这本身可以接受，但应显式确认）。

**修复**：至少加
```jsonc
"observability": { "enabled": true }
```

---

## 🟡 B13 `test_auth_log` 无界增长

| 项 | 值 |
|---|---|
| 本地当前行数 | **848 行** |
| 清理机制 | **无** |

**问题**：每次认证失败与非读操作都会写一行。长期运行会持续膨胀，占用 D1 存储并拖慢查询（虽然已加 `LIMIT 50`）。

**修复**：加 TTL 清理任务（Cron Trigger + 定期删除 30 天前记录），或改为采样记录。

---

## 🟡 B14 `fetch` 无全局异常兜底

```js
async fetch(request, env) {     // ← 没有外层 try/catch
```

**问题**：各业务函数内部都有 `try/catch`，覆盖面较好；但路由分发层本身若有未捕获异常（如 `new URL(request.url)` 抛错），会由 Workers 运行时返回通用 500。

**影响有限**（不会泄露堆栈），但缺少可观测性——无法知道是哪条请求崩的。

**建议**：外层包一层 `try/catch`，返回统一 500 并记录请求 ID。

---

# C. 需要云端实际验证的问题（10 项）

以下问题**只能**在真实 Cloudflare 环境验证，本地无法给出结论：

| # | 待验证项 | 为什么本地测不了 | 建议验证方式 |
|---|---|---|---|
| C1 | `compatibility_date: "2026-10-30"` 是否被云端接受 | 本地 miniflare 与云端支持的日期集可能不同 | 部署后看是否报错；必要时回退到更早日期 |
| C2 | 单请求实际 CPU 时间 | 本地无 CPU 计量 | 部署后看 Metrics，重点看三存储串行写入的 `/api/records` POST |
| C3 | 公网可达性与真实延迟 | 本地只有 127.0.0.1 | 部署后从多地域 curl 测 `/health` |
| C4 | 云端 D1 migration 行为是否与本地一致 | miniflare 的 SQLite 与生产 D1 存在差异 | 部署后 `migrations list --remote` + 实际执行 |
| C5 | 云端 KV / R2 的一致性延迟 | 本地是同步的 | 写入后立即读，观察是否出现短暂不一致 |
| C6 | **实际费用** | 从未产生费用 | 部署后监控账单，重点看请求数与 D1 读行数 |
| C7 | 打包结果是否正确 | 未执行 `deploy --dry-run`（本次被禁止） | 修复 B 组后执行 `wrangler deploy --dry-run --outdir=dist` |
| C8 | 云端 D1 `batch()` 事务语义 | 本地已验证原子回滚，但生产实现可能不同 | 部署后重跑 Phase 2D 的 `batch-fail` 测试 |
| C9 | Secrets 注入后 `env.AUTH_TOKENS` 是否正常解析 | 本地用 `.dev.vars`，机制不同 | 部署后调 `/api/whoami` 验证 |
| C10 | 免费额度下的并发与限流行为 | 本地无限制 | 部署后测 20 并发，观察是否被限流 |

---

# D. 云端需要配置的资源与密钥清单

## D1. 必须创建的资源

| 资源 | 命令 | 数量 | 备注 |
|---|---|---|---|
| D1 数据库 | `wrangler d1 create lifeos-cloud-test-db` | 1 | 需替换 `database_id` |
| D1 数据库（恢复用） | — | 0 或 1 | **建议云端删除 `DB_RESTORE` 绑定**；若保留则需单独创建 |
| KV Namespace | `wrangler kv namespace create KV` | 1 | 需替换 `id` |
| R2 Bucket | `wrangler r2 bucket create <name>` | 1 | 名称需全局唯一 |

## D2. 必须配置的 Secrets / 变量

| 名称 | 类型 | 说明 |
|---|---|---|
| `AUTH_TOKENS` | **Secret** | 建议改存哈希；`wrangler secret put AUTH_TOKENS` |
| `ALLOW_FAULT_INJECTION` | 变量 | **不设置或设 `false`** |
| `ENVIRONMENT` | 变量（建议新增） | 如 `production`，供 `/health` 返回 |

## D3. 配置修改清单（部署前）

| 文件 | 修改项 |
|---|---|
| `wrangler.jsonc` | ① 替换 2 个 `database_id` ② 替换 KV `id` ③ 确认 R2 `bucket_name` ④ **删除 `DB_RESTORE` 绑定** ⑤ 新增 `observability` ⑥ 视需要加 `routes` / `workers_dev` |
| `.dev.vars` | 云端**不使用**此文件；改由 Secrets 注入 |
| 新增 `.gitignore` | 排除 `.dev.vars` / `.wrangler/` / `node_modules/` |
| `migrations/` | **新增 `test_people` 的 migration** |
| `src/index.js` | ① `/health` 去掉硬编码 `environment:"local"` ② 外层 try/catch ③（建议）加限流 |

---

# E. 未发现问题的项目（确认项）

为完整性，以下项目**检查后未发现问题**：

| 检查项 | 结果 |
|---|---|
| 源码中是否硬编码 token | ✅ 0 处 |
| 是否有 `--remote` 调用 | ✅ 0 处 |
| 是否配置 `account_id` | ✅ 无 |
| 是否使用 Node 专用 API | ✅ 0 处 |
| 错误响应是否泄露堆栈 | ✅ 0 处 |
| 是否存在未鉴权的 `/api/*` 路由 | ✅ 无（全部经 `guard`） |
| 是否存在未鉴权的管理接口 | ✅ 无（`/api/admin` 归 admin） |
| migration 是否含破坏性语句 | ✅ 无 |
| 是否存在真实个人数据 | ✅ 无（全部虚构） |
| 是否访问过 LifeOS V4 | ✅ 未访问 |

---

# F. 最终结论

## 结论：**必须先修复问题，才能开始部署准备。**

### 判断依据

| 维度 | 评价 |
|---|---|
| 代码结构 | ✅ 可部署（入口规范、无依赖、无 Node API、无本地硬编码） |
| 安全设计 | ⚠️ 机制成立但**密钥管理不达生产标准** |
| 数据层 | 🔴 **migration 不完整**（缺 `test_people`） |
| 配置 | 🔴 资源 ID 全为占位符，含死绑定 |
| 可观测性 | 🔴 完全缺失 |

### 四项阻断问题（必须最先处理）

1. **B1** 建 `.gitignore`，确保 `.dev.vars` 永不入库
2. **B2** 补 `test_people` 的 migration（否则云端全新库缺表）
3. **B3** token 改 Secrets + 哈希 + 短期有效
4. **B4** 云端关闭 `ALLOW_FAULT_INJECTION`

### 建议的修复顺序

```
第 1 步（10 分钟）：B1 建 .gitignore、B4 关闭故障注入
第 2 步（30 分钟）：B2 补 test_people migration，并在本地全新库验证
第 3 步（1 小时）：B3 改 Secrets + 哈希比对
第 4 步（30 分钟）：B5–B8 替换真实资源 ID、删除死绑定
第 5 步（30 分钟）：B9 / B12 修 /health、加 observability
第 6 步（1 小时）：B10 加限流、B13 加日志清理
第 7 步：执行 wrangler deploy --dry-run 验证打包
第 8 步：进入 C 组云端实测
```

### 一句话

**代码本身可以上云，但"配好资源 + 补齐 migration + 换掉明文 token"这三件事没做完之前，部署上去就是一个缺表、密钥暴露、无监控的半成品。**

建议按上述顺序修复，**修完 B1–B4 后再来找我做第二轮检查**，届时可以进入真正的部署准备。

---

*本报告为只读审计产物。检查期间未登录 Cloudflare、未执行 deploy、未创建远程资源、未修改任何代码或配置文件。*
