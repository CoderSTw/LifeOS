# Phase 3B · 全量回归测试报告

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 所有结果均来自**真实执行**，无一条来自"代码看起来没问题"的推断。

---

## 1. 总览

| 指标 | 数值 |
|---|---|
| 套件数 | 11 |
| 断言总数 | **259** |
| PASS | **259** |
| FAIL | **0** |
| BLOCKED | 0 |
| NOT TESTED | 0（套件内无跳过项） |

| # | 套件 | 项数 | PASS | FAIL | 日志文件 |
|---|---|---|---|---|---|
| 1 | 3B 全新库从零迁移 | 11 | 11 | 0 | `phase3b-log-migration.txt` |
| 2 | **3B P1 认证专项** | 48 | 48 | 0 | `phase3b-log-p1.txt` |
| 3 | 3A 修复项专项 | 21 | 21 | 0 | `phase3a-log-fixes.txt` |
| 4 | 3A 原生限流 | 10 | 10 | 0 | `phase3a-log-ratelimit.txt` |
| 5 | 3A 生产模式（哈希认证） | 16 | 16 | 0 | `phase3a-log-prodmode.txt` |
| 6 | 2E 认证与权限 | 37 | 37 | 0 | `phase2e-log-ab.txt` |
| 7 | 2E 统一模型与失败补偿 | 32 | 32 | 0 | `phase2e-log-cd.txt` |
| 8 | 2E 并发 | 17 | 17 | 0 | `phase2e-log-e.txt` |
| 9 | 2E MCP 协议 | 22 | 22 | 0 | `phase2e-log-g.txt` |
| 10 | 2B/2C/2D 回归 | 31 | 31 | 0 | `phase2e-log-h.txt` |
| 11 | 备份与恢复 | 14 | 14 | 0 | `phase2e-log-f.txt` |

---

## 2. 本轮新增：全新库从零迁移（11 项）

**这是 Phase 3A 最重要的教训在 Phase 3B 的延续**：`test_people` 曾经只靠 `schema.sql` 手工建表、没有 migration，
本地怎么测都发现不了，直到「清空库 + 只跑 migrations」才暴露。

Phase 3B 新增了 0005 迁移，所以必须重新验证这条链路。

| # | 测试项 | 结果 | 证据 |
|---|---|---|---|
| M1 | 隔离库已清空 | PASS | 剩余表数 = 0（drop 输出 `8 commands executed successfully`） |
| M2 | 四个 migration 全部被应用 | PASS | `d1_migrations` 中 0002/0003/0004/0005 四条齐全 |
| M3 | `d1_migrations` 记录 4 条 | PASS | `"c": 4` |
| M4 | 7 张业务表由 migration 建出 | PASS | auth_clients / auth_credentials / test_auth_log / test_events / test_operations / test_people / test_records |
| M5 | `test_people` 结构由 migration 创建 | PASS | 含 `CREATE TABLE` |
| M6 | `test_auth_log` 含 `client_id` | PASS | P1 新增列存在 |
| M7 | `test_auth_log` 含 `credential_id` | PASS | P1 新增列存在 |
| M8 | P1 索引已建立 | PASS | `idx_auth_credentials_client` + `idx_auth_credentials_status` |
| M9 | 全新库 `test_people` 为空 | PASS | 行数 = 0 |
| M10 | 主库 `test_people` 行数不变 | PASS | before=3 after=3 |
| M11 | 主库 `test_records` 行数不变 | PASS | before=5 after=5 |

**结论：从空库开始，只跑 migrations，就能得到一个完整可用的数据库结构。**
这是云端首次部署的必要条件。

### 2.1 过程中发现并修复的一个测试缺陷

第一次运行该套件时，DROP 语句**静默失败**了（库未被清空），但脚本继续执行，
导致 M1/M2/M9 三项误报为 FAIL，而 M3/M4 又因为旧表还在而"碰巧"通过 —— **结论完全不可信**。

根因：清理语句用 `2>$null` 丢弃了 stderr，失败被吞掉。

修复：
1. 破坏性操作用 `2>&1` 捕获 stderr 并写入日志
2. M1 改为**解析实际表数**（`[int]` 比较），不再是文本模糊匹配
3. **M1 失败时直接终止本轮**，不产出"从零迁移成功"的假结论
4. M2 改为直接查 `d1_migrations` 表内容，不再解析 apply 的屏幕输出

修复后重跑：11/11 通过，日志中可见 `drop output: ... 8 commands executed successfully` 与 `after drop, table count: "c": 0`。

---

## 3. P1 认证专项（48 项）

完整明细见 `Phase3B_认证专项测试报告.md`。摘要：

| 分组 | 项数 | 结果 |
|---|---|---|
| 管理端点与客户端创建 | 7 | 全 PASS |
| 双客户端认证与身份隔离 | 6 | 全 PASS |
| 权限矩阵 | 6 | 全 PASS |
| 无效/过期/已吊销凭证 | 4 | 全 PASS |
| 吊销 | 6 | 全 PASS |
| 轮换 | 7 | 全 PASS |
| 单凭证吊销 | 2 | 全 PASS |
| 并发一致性 | 2 | 全 PASS |
| 凭证不落库不落日志 | 6 | 全 PASS |
| 内部信息泄露扫描 | 2 | 全 PASS |

---

## 4. 向后兼容性验证（关键）

P1 改动了认证模块，最需要回答的问题是：**Phase 2B–2E、3A 的既有功能有没有被破坏？**

验证方式：不改任何测试脚本，直接重跑 9 个既有套件，**全部在 `AUTH_MODE=static`（默认值）下运行**。

| 阶段 | 覆盖内容 | 项数 | 结果 |
|---|---|---|---|
| 2B | Worker 启动、`/health`、404、连续请求、端口释放 | 含在 31 项内 | PASS |
| 2C | D1 CRUD、HTTP API、CLI 核对、重启持久化 | 含在 31 项内 | PASS |
| 2D | R2 CRUD、KV CRUD、migration、batch、三存储联合、SHA256、错误处理 | 含在 31 项内 | PASS |
| 2E-A/B | 认证矩阵 37 项、权限矩阵 | 37 | PASS |
| 2E-C/D | 统一模型逐字段一致、5 类故障注入补偿 | 32 | PASS |
| 2E-E | 5/10/20 并发、6 种场景 | 17 | PASS |
| 2E-G | MCP initialize / tools/list / tools/call / 错误码 | 22 | PASS |
| 2E-F | D1/KV/R2 备份恢复与 SHA256 核对 | 14 | PASS |
| 3A | 21 项修复项（.gitignore、迁移、故障注入、observability 等） | 21 | PASS |
| 3A | 原生限流确定性验证（阈值临时 3/10s） | 10 | PASS |
| 3A | 生产模式（hashed 认证 + 故障注入强制关闭） | 16 | PASS |

**结论：P1 未破坏任何既有功能。** 原因是新逻辑被 `AUTH_MODE` 开关隔离，默认 `static` 走原路径。

---

## 5. 测试执行顺序（可复现）

由于不同套件需要不同的环境变量与配置，本轮共重启 Worker 6 次：

| 步骤 | 环境 | 执行套件 |
|---|---|---|
| 1 | 静态模式（`.dev.vars.local.bak`） | ab / cd / e / g / h / 3a-fixes / f3 |
| 2 | 静态模式 + `limit=3` | 3a-ratelimit |
| 3 | 静态模式 + `limit=100` | —（恢复配置） |
| 4 | 生产模式（`.dev.vars.prod`，hashed） | 3a-prodmode |
| 5 | P1 模式（`.dev.vars.p1`，`AUTH_MODE=d1`） | **3b-p1** |
| 6 | 恢复本地配置 | — |

迁移套件（3b-migration）不依赖 Worker，全程可独立执行。

**最终状态：`.dev.vars` 已恢复为本地开发配置（静态模式），服务已停止。**

---

## 6. 本轮代码改动对测试的影响

P1 实现过程中，除新增功能外还做了 1 处**性能修复**，它同样影响回归范围：

| 改动 | 影响 | 是否重跑 |
|---|---|---|
| `rateLimitKey()` 不再内部调用 `authenticate()`，改为接收已算好的 auth | 每个请求的 D1 读从 2 次降到 1 次 | 是，全部 259 项均在改动后重跑 |

之所以必须全跑：`rateLimitKey` 与 `guard` 在**每个请求**的执行路径上，改它等于改了所有端点的入口。

**所有 259 项断言都是在最终代码上执行的**（日志时间戳 13:19–13:42 连续，无跨版本混用）。

---

## 7. 过程中修正的 4 个测试脚本问题

这些问题**不是产品缺陷**，但会影响证据可信度，如实记录：

| # | 问题 | 现象 | 处理 |
|---|---|---|---|
| T1 | `V` 函数用空格分隔传参 | 48 项全部误报 FAIL（实际 API 全部返回正确） | 改为显式三参数包装 `Check` |
| T2 | P1 测试用 `(J ...).id` 取创建结果 | 响应是 `{created, item:{id}}`，`.id` 为 null，清理请求打到 `/api/test-people/` 导致 404，`test_people` 累积 3 条残留 | 改为 `.item.id`，并清理残留 |
| T3 | 备份恢复脚本的 DROP 清单未含 P1 新表 | 导入遇「表已存在」整体回滚，恢复库缺表 | 清单补 `auth_clients` / `auth_credentials` |
| T4 | 迁移脚本 DROP 静默失败 | 见 §2.1 | 加 stderr 捕获 + 失败即终止 |

T2 和 T3 是**真实发生过并被发现**的，如果不修，回归报告里的"通过"就是假的。

---

## 8. 环境与边界确认

| 检查项 | 实测结果 |
|---|---|
| 端口 8787 | RELEASED |
| 残留 `workerd` 进程 | NONE |
| `~/.wrangler`（登录态） | **不存在** → 全程未登录 Cloudflare |
| `.git` 仓库 | **不存在** → 未初始化版本控制 |
| `.wrangler/state` | **完整保留**（未删除） |
| 远程资源 | 0 个（未执行任何 `create` / `--remote`） |
| `wrangler deploy` | 未执行（仅 `--dry-run`） |

### 8.1 数据状态（测试后）

| 表 | 行数 | 说明 |
|---|---|---|
| `test_people` | 3 | 与 Phase 2C 最终状态一致（未被 P1 测试污染） |
| `test_records` | 5 | 与 Phase 2E 一致 |
| `test_events` | 28 | 含 Phase 2D/2E 事件与 P1 测试期间产生的测试事件 |
| `auth_clients` | 7 | P1 新增：3 个播种 + 4 个 API 创建（均为虚构） |
| `auth_credentials` | 9 | P1 新增：含 active / rotated / revoked 三种状态 |
| `test_auth_log` | 1,544 | 审计日志，靠 Cron 每日清理 30 天前记录 |

已应用的 migration：`0002` / `0003` / `0004` / `0005`（4 条，顺序正确）。

> 说明：`auth_clients` 中 p1-* 测试客户端的明文 secret 从未落盘，脚本退出后即失效，
> 这些行现在只是"不可用的测试残留"，不影响任何功能，作为 P1 验证证据保留。

---

## 9. 结论

| 验收项 | 结果 |
|---|---|
| 原有 Phase 2B / 2C / 2D 回归通过 | **PASS**（31/31） |
| Phase 2E 全部模块回归通过 | **PASS**（108/108，含 A/B/C/D/E/F/G） |
| Phase 3A 修复项回归通过 | **PASS**（47/47，含限流与生产模式） |
| Phase 3B 全新库从零迁移 | **PASS**（11/11） |
| Phase 3B P1 认证专项 | **PASS**（48/48） |
| 三存储逐字段一致性 | **PASS**（含在 2E-C 32 项内） |
| 失败补偿与幂等 | **PASS**（含在 2E-C/D 内） |
| 并发 | **PASS**（17/17 + P1 的 2 项） |
| 备份恢复 | **PASS**（14/14） |
| MCP 协议层 | **PASS**（22/22） |

**259/259 全通过。**

但请注意：**"测试全部通过"不等于"可以上线"。**
本报告只覆盖**本地环境**。云端 Worker 部署、真实 D1/KV/R2、公网访问、真实延迟与费用
**全部未验证**，见 `Phase3B_DryRun打包验证报告.md` §8 与 `Phase3B_P1认证升级报告.md` §12。
