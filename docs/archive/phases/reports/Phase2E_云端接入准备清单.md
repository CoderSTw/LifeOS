# Phase 2E：云端接入准备清单

- 生成日期：2026-10-30
- 依据：Phase 2B–2E 的**实际代码与测试结果**，非推测
- 状态标记：`就绪` / `需改造` / `待云端实测` / `阻塞`

> 本清单不创建任何云端资源，不登录、不部署。所有涉及云端的判断均为**待验证**。

---

## 一、15 项评估

### 1. Worker 代码是否具备云端运行条件

**状态：就绪（结构上），待云端实测（行为上）**

| 检查 | 结论 |
|---|---|
| 入口 | 单一 `export default { fetch }`，符合 Workers 模块语法 |
| 依赖 | **零运行时依赖**（只有 wrangler 作为 devDependency），无需打包第三方库 |
| Node API | 未使用 `fs` / `path` / `process` / `child_process` 等 workerd 不支持的 API |
| 全局对象 | 只用 `Request` / `Response` / `Headers` / `URL` / `JSON` / `crypto`（如需） |
| 文件大小 | `src/index.js` 约 30 KB，远低于 1 MB（免费版）/ 10 MB（付费版）限制 |
| 兼容日期 | `2026-10-30`，为未来日期，云端部署时需确认该日期已被支持 |

**风险点**：从未在真实 workerd 边缘环境跑过，本地 miniflare 与生产 workerd 存在细微差异（尤其 `crypto`、`Date`、流处理）。

---

### 2. D1 migration 是否适合云端执行

**状态：就绪，待云端实测**

| 检查 | 结论 |
|---|---|
| 目录结构 | `migrations/0002_*.sql`、`0003_*.sql`，命名规范符合 Wrangler 要求 |
| 幂等性 | 全部使用 `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS` |
| 破坏性语句 | 无 `DROP TABLE` / `DROP COLUMN` / 数据删除 |
| 依赖顺序 | 0003 不依赖 0002 的具体数据，可独立执行 |
| 本地验证 | `migrations apply --local` 已成功执行 2 次，`d1_migrations` 表记录正确 |

**待办**：云端首次执行前，先 `migrations list --remote` 确认状态；**云端 migration 不可回滚**，建议先备份。

---

### 3. R2、KV binding 是否清晰

**状态：就绪**

```jsonc
"kv_namespaces": [{ "binding": "KV",     "id": "2222…2222" }],
"r2_buckets":    [{ "binding": "BUCKET", "bucket_name": "lifeos-cloud-test-bucket" }]
```

| 检查 | 结论 |
|---|---|
| binding 命名 | `DB` / `KV` / `BUCKET`，语义清晰 |
| 代码引用 | 全部通过 `env.XXX`，无硬编码 |
| 是否允许调用方指定资源 | **否**，只使用固定的三个 binding |
| 本地 id 是否可复用 | **否**。KV 的 `id` 与 R2 的 `bucket_name` 必须换成云端真实资源 ID |

**待办**：云端需执行 `wrangler kv namespace create` / `wrangler r2 bucket create`，把返回的真实 ID 写回配置。

---

### 4. 是否存在本地专用路径或本地专用逻辑

**状态：需改造（有 3 处）**

| # | 本地专用内容 | 位置 | 处理方式 |
|---|---|---|---|
| 1 | `.dev.vars` 注入 token | 本地密钥文件 | 云端改用 `wrangler secret put` |
| 2 | `ALLOW_FAULT_INJECTION=true` | `.dev.vars` | **云端必须设为 false 或不设置** |
| 3 | `DB_RESTORE` 恢复库绑定 | `wrangler.jsonc` | 云端可移除，或建独立测试库 |

**故障注入是最大的风险点**：如果云端误开 `ALLOW_FAULT_INJECTION`，任何持有 write token 的人都能主动制造 KV/R2 写失败，把记录打成 `needs_manual` 状态。**部署前必须确认该变量不存在或为 false。**

---

### 5. 环境变量和密钥管理是否合理

**状态：需改造**

| 现状 | 问题 | 建议 |
|---|---|---|
| Token 明文存于 `.dev.vars` | 本地文件，且 token 长期有效（2099） | 云端用 `wrangler secret put AUTH_TOKENS` |
| Token 静态不变 | 泄露即长期可用 | 改短期令牌 + 刷新，或接 Cloudflare Access |
| 无密钥轮换机制 | 无法定期换 | 设计轮换流程 |
| `AUTH_TOKENS` 是 JSON 数组字符串 | 明文可读 | 至少存哈希（bcrypt/argon2），比对哈希 |

**最小可行改造**：把 `AUTH_TOKENS` 换成 Cloudflare Secrets + 存 token 的 SHA-256 而非明文。

---

### 6. 身份认证和权限控制是否需要进一步强化

**状态：需改造（差距较大）**

本地实现只验证了"机制成立"，生产要求差得远：

| 缺口 | 严重度 | 说明 |
|---|---|---|
| 静态长期 token | 高 | 无过期、无刷新、无吊销 |
| 无速率限制 | 高 | 可暴力枚举 token |
| 非常量时间比较 | 中 | 理论时序侧信道 |
| 仅 3 个粗粒度角色 | 中 | 无法做"这个 AI 只能读某几张表" |
| 无审计告警 | 中 | 异常访问无法及时发现 |
| 无 IP / 来源限制 | 中 | token 泄露后任意来源可用 |

**建议路径**：Cloudflare Access（零信任）+ 短期 JWT + 资源级 ACL + 限流。

---

### 7. 三存储失败补偿是否存在已知风险

**状态：需改造（已知风险明确）**

| 风险 | 影响 | 缓解 |
|---|---|---|
| **无跨服务事务** | 极端故障下残留不一致 | 只能补偿 + 人工，无法根除 |
| 补偿自身可能失败 | 停在 `needs_manual` | 需人工介入，无自动重试 |
| 进程在补偿前崩溃 | 停在 `compensating` | 需扫描任务 |
| 并发更新为最后写入者胜 | 短窗口临时不一致 | `repairProjections` 收敛，但非原子 |
| `test_operations` 无 TTL | 表持续增长 | 需定期清理 |

**结论**：当前补偿机制是"尽力而为"，**不能承诺最终一致**。若 LifeOS 的数据不允许任何残留，需要引入 Durable Objects 做单写者，或改为"先写 D1，KV/R2 作为可重建的缓存"。

---

### 8. 数据备份和恢复方案是否可用于云端

**状态：待云端实测**

| 存储 | 本地已验证 | 云端可用性 |
|---|---|---|
| D1 | `d1 export --local` → 隔离库导入 → 指纹一致 | 云端有 `d1 export --remote`，**未验证** |
| KV | `kv key list/get` → 独立前缀恢复 | 云端有 `kv bulk get/put`，**未验证** |
| R2 | `r2 object get/put` → SHA256 一致 | 云端可用，**未验证** |

**缺口**：无定时备份、无增量、无跨版本恢复、无加密。生产需要独立的备份 Job + 异地存储。

---

### 9. API 路由和数据结构是否稳定

**状态：就绪（但未定版）**

| 检查 | 结论 |
|---|---|
| 路由风格 | REST 语义清晰：`/api/records`、`/api/records/:id`、`/api/records/:id/consistency` |
| 版本前缀 | **无**（没有 `/v1`）。建议云端前加版本前缀 |
| 数据结构 | 5 字段规范化模型，字段类型与空值规则明确 |
| 错误格式 | 统一 `{error, ...}`，状态码语义正确（400/401/403/404/409/413/500） |
| 兼容性 | Phase 2C/2D 的旧接口仍保留，未破坏 |

**待办**：加 `/v1` 前缀；把 `test_*` 表名改成业务语义名（如 `lifeos_records`）。

---

### 10. MCP 协议是否具备进一步接入条件

**状态：就绪（协议层），待云端实测**

| 检查 | 结论 |
|---|---|
| 协议实现 | JSON-RPC 2.0，`initialize` / `tools/list` / `tools/call` 全部可用 |
| 传输 | 单次 HTTP POST，无 SSE |
| 认证 | Bearer token，贯穿到工具级权限 |
| 工具映射 | 真实读写后端，非模拟 |

**缺口**：未用官方 SDK 验证；未实现 Streamable HTTP 的完整语义（会话、SSE、`MCP-Protocol-Version` 头）；未与真实客户端联调。

---

### 11. 不同 AI 客户端接入时需要什么接口

**状态：就绪（接口形态已定）**

客户端需要三样东西：

| 需求 | 提供方式 |
|---|---|
| 服务地址 | `https://<worker>.workers.dev/mcp` |
| 认证 | `Authorization: Bearer <token>` |
| 协议 | MCP over HTTP POST，JSON-RPC 2.0 |

不同客户端的差异主要在传输层：

| 客户端类型 | 需要的传输 | 当前支持 |
|---|---|---|
| 支持 MCP 的桌面客户端（Claude Desktop 等） | stdio 或 Streamable HTTP | ❌ 仅单次 HTTP POST |
| 支持自定义 HTTP 工具的平台 | 任意 HTTP | ✅ 可直接用 |
| 自建 Agent | 任意 HTTP | ✅ |

**结论**：对"能发 HTTP 请求"的客户端已就绪；对"只支持标准 MCP 传输"的客户端**还需补 Streamable HTTP / SSE**。

---

### 12. 如何防止未经授权的 AI 读取或修改个人数据

**状态：需改造**

| 措施 | 当前 | 生产要求 |
|---|---|---|
| 强认证 | 静态 token | 短期 JWT + 强制过期 |
| 最小权限 | 3 个粗粒度角色 | 每个 AI 客户端独立 token + 资源级 scope |
| 可吊销 | ❌ 无 | token 版本号 / 黑名单 |
| 可审计 | ✅ 有 `test_auth_log` | 加告警、留存期、不可篡改 |
| 限流 | ❌ 无 | 按 token / IP 限速 |
| 写操作二次确认 | ❌ 无 | 高危操作需人工确认 |

**核心原则**：**每个 AI 客户端一个独立 token，权限最小化，可单独吊销。** 绝不能让多个客户端共用一个 admin token。

---

### 13. 如何限制数据访问范围

**状态：需改造**

当前所有 API 都能访问全部测试数据，没有"范围"概念。生产需要：

| 维度 | 建议 |
|---|---|
| 表级 | token 绑定可访问的表（`test_records` vs `lifeos_finance`） |
| 行级 | 按 `owner_id` 或 `domain` 过滤（财务 / 健康 / 日记各自隔离） |
| 操作级 | 只读 token 无法写；写 token 无法删 |
| 字段级 | 敏感字段（如金额）对某些客户端不返回 |
| MCP 工具级 | 不同客户端看到不同工具列表 |

**最小可行方案**：给 `test_records` 加 `domain` 字段，token 绑定 `allowed_domains`，SQL 层强制加 `WHERE domain IN (...)`。

---

### 14. 如何控制云端存储、请求和流量成本

**状态：待云端实测（无数据）**

**当前完全没有任何成本数据**，因为从未部署。

需要关注的计费维度：

| 项目 | Workers 免费额度（参考，需核实） | 本项目风险 |
|---|---|---|
| 请求数 | 10 万/天 | 低（个人使用） |
| CPU 时间 | 10 ms/请求 | **中**：三存储串行写入可能超时 |
| D1 存储 | 5 GB | 低 |
| D1 读行数 | 500 万/天 | 低 |
| KV 读 | 10 万/天 | 低 |
| R2 存储 | 10 GB | 低 |
| R2 Class A/B 操作 | 100 万/月 | 低 |

**建议措施**：
1. 给 D1 查询加 `LIMIT`（已有 `LIMIT 100`）
2. 三存储写入改为并行 `Promise.all`（当前串行，CPU 时间更高）
3. 加响应缓存（`Cache-Control`）
4. 设置 Cloudflare 账单告警

**待办**：部署后实测单次请求的 CPU 时间与费用，再决定是否需要优化。

---

### 15. 如何避免把真实 LifeOS 数据直接暴露给测试环境

**状态：就绪（本阶段已严格执行）**

| 措施 | 执行情况 |
|---|---|
| 测试库与正式库物理隔离 | ✅ 独立项目目录、独立 `.wrangler/state`、独立 database_id |
| 全部虚构数据 | ✅ 林小明 / 陈小雨 / 测试新增人员 等 |
| 未读取正式库 | ✅ 全程未访问 LifeOS V4 |
| 无真实凭据 | ✅ 全部 `lct_*` 虚构 token |
| 独立 Cloudflare 账号（建议） | ⬜ 未做（本阶段不注册账号） |

**上云时的关键规则**：
1. **测试 Worker 与正式 Worker 用不同的 D1 数据库、不同的 R2 bucket**
2. **测试环境绝不配置正式库的 binding**
3. 迁移真实数据前，先在测试环境跑通全链路
4. 真实数据导入必须走一次性脚本 + 人工复核，不能直接复制库文件

---

## 二、部署前置条件清单

### 必须满足（否则不能上线）

- [ ] 注册 Cloudflare 账号（**需用户授权**）
- [ ] `ALLOW_FAULT_INJECTION` 确认关闭
- [ ] `AUTH_TOKENS` 移入 Cloudflare Secrets，且不再是明文长期 token
- [ ] 加速率限制
- [ ] 加访问日志与告警
- [ ] API 加 `/v1` 版本前缀
- [ ] 表名去 `test_` 前缀
- [ ] 独立 D1 / R2 / KV 资源，与任何正式数据物理隔离

### 强烈建议

- [ ] 三存储写入改并行
- [ ] 加 D1 备份定时任务
- [ ] 加 `test_operations` 未完成操作扫描
- [ ] 补 Streamable HTTP 传输（若要接标准 MCP 客户端）
- [ ] 用官方 MCP SDK 做一次兼容性验证

### 可延后

- [ ] 资源级 ACL / 字段级脱敏
- [ ] 多环境（staging / production）
- [ ] 成本监控面板

---

## 三、建议的推进顺序

| 步骤 | 内容 | 风险 | 需授权 |
|---|---|---|---|
| 1 | 注册账号，仅创建资源不部署 | 低 | ✅ 需要 |
| 2 | `wrangler dev` 保持本地，先跑 `wrangler deploy --dry-run` 验证打包 | 低 | ✅ 需要 |
| 3 | 部署到 `*.workers.dev`，仅暴露 `/health` | 低 | ✅ 需要 |
| 4 | 实测公网延迟、CPU 时间、费用 | 低 | — |
| 5 | 部署完整 API，但只连测试库 | 中 | — |
| 6 | 加固认证（Secrets + 短期令牌 + 限流） | 中 | — |
| 7 | 真实 MCP 客户端联调 | 中 | — |
| 8 | 考虑真实数据迁移 | **高** | ✅ 必须 |

---

## 四、一句话结论

**代码结构已经具备上云条件，但认证、限流、成本控制、备份策略这四块离生产要求还有明显差距。**

技术上可以开始云端接入；**但不建议在补齐认证与限流之前，把任何真实个人数据放上去。**
