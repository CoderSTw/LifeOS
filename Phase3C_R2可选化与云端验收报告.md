# Phase 3C · R2 可选化 + 真实 Cloudflare 云端验收报告

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 本轮目标：在不重构现有 Cloud MVP 的前提下，把 R2 从**硬依赖**降级为**可选能力**，让 D1 + KV + Worker + REST + MCP + Auth 独立运行，并完成真实云端验收。

---

## 一、当前 Cloud 架构（本轮确立，不再变更）

```
LifeOS V4（本地权威档案库，完整）
        │
        │  ① 结构化信息：人物 / 关系 / 事件 / 时间线 / 地点 / 教育 / 工作
        │     财务 / 健康摘要 / 阅读 / 兴趣 / 知识 / 人格模型 / 决策模式
        │     来源证据索引 / 不确定性标记
        ▼
   Cloud D1  ← 云端权威结构化档案（source of truth，支持 SQL / 关系查询）
        │
        ├──► KV   ← 高频 AI context / 个人核心画像 / 近期时间线摘要 /
        │           高频人物摘要 / 常用索引 / 缓存（只负责"快"）
        ▼
     Worker
        │
        ├──► REST  /api/*
        └──► MCP   /mcp
                   │
                   ▼
                   AI

原始大数据（Apple Health 原始导出 / Google Takeout / 微信数据库 /
照片原图 / 大型扫描件）
        │
        ▼
   本地磁盘 / 移动硬盘 / 离线备份（不上云）

R2：Optional —— 本轮不创建、不要求；未来需要在线保存不可替代的大文件时再接入。
```

存储职责边界（写进代码与 `/health`）：

| 存储 | 职责 | 缺失后果 |
|---|---|---|
| **D1** | 权威、完整的结构化个人档案 | 核心不可用（必需） |
| **KV** | 高频 AI context / 缓存 / 索引 | 核心不可用（必需） |
| **R2** | 可选对象存储 | **无影响**，如实上报 `unavailable_optional` |

---

## 二、本次实际修改了哪些文件

### 2.1 `src/index.js`（核心，2028 → 2100 行）

| 位置 | 修改内容 | 修改原因 |
|---|---|---|
| 文件头注释 | 改为 Phase 3C 架构说明 | 反映 D1+KV 核心、R2 可选 |
| 新增 `r2Available(env)` / `storageCapabilities(env)` | 探测 `env.BUCKET` 是否真的可用 | 所有降级判断的唯一入口，避免各处各写一套 |
| `compareThree()` | 新增 `all_active_equal`（R2 缺失时只看 D1 vs KV） | 让"核心一致性"与"三存储全等"分开表达，不伪造 `all_three_equal` |
| `repairProjections()` | R2 未绑定则跳过，返回 `skipped` | 修复投影不该因可选组件缺失而报错 |
| `r2GetRecord()` | 未绑定时返回 `null` | 读取路径不再抛异常 |
| `r2PutRecord()` | 未绑定时抛 `r2_unavailable` | 让"误用"显式失败，而不是静默 |
| 新增 `r2PutRecordOptional()` | 返回 `{ok, skipped, reason}` | 核心写入路径统一用这个，跳过与失败可区分 |
| `readRecordFromAll()` | 增加 `stores` / `r2_optional`；R2 缺失记 `r2_optional_unavailable` | 如实反映资源状态 |
| `/health` | 增加 `stores` / `r2_optional` / `r2_status` / `storage_roles`；版本 → `0.5.0-cloud-mvp` | 部署后立刻能看出真实绑定状态 |
| `createRecord()` | R2 改为可选写入；**R2 失败不再回滚 D1/KV**；响应增加 `r2` 字段 | 核心事务 = D1 + KV；R2 失败不得导致档案丢失 |
| `updateRecordRoute()` | 同上 | 同上 |
| `safeDelete()` | R2 未绑定时标记 `skipped` | 不伪装成"删除成功/失败" |
| `actualStoreState()` | R2 未绑定时为 `null`（区别于 `false`），并给出 `r2_available` / `r2_status` | `null`=无法判定，`false`=已绑定但对象不存在 |
| `createOp()` | R2 未绑定 → `r2_state=skipped_optional` 且直接 `committed` | D1+KV 即核心事务，不再要求三者同时成功 |
| `compensateOp()` | R2 回滚前判断可用性 | 无绑定则无对象可回滚 |
| `integrationWrite()` / `integrationRead()` | R2 可选；新增 `core_present` | 旧接口语义对齐新原则 |
| `/api/r2/*` 路由 | R2 未启用时返回 **503 `r2_unavailable`（`optional:true`）** | 明确"可选能力不可用"，不 500、不伪造成功 |
| MCP `lifeos_health` | 改用 `storageCapabilities()`，返回真实 R2 状态 | 避免云端误报"三存储都可用" |
| MCP `lifeos_create_test_record` | R2 可选写入，返回 `r2` / `all_active_equal` | 同 createRecord |
| MCP `lifeos_get_test_record` | 增加 `stores` / `r2_optional` / `all_active_equal` | 让 AI 能看出哪些存储真实存在 |
| MCP `initialize` / `server/discover` | 版本统一为 `0.5.0-cloud-mvp`，说明文案更新 | 修掉 `/health` 与 MCP 版本号不一致 |
| `/api/records/{id}/consistency` | 增加 `stores` / `r2_optional` / `all_active_equal` | 一致性端点同样区分核心与可选 |

> 说明：R2 相关代码**没有删除**，`BUCKET` binding 位置、`r2GetRecord/r2PutRecord`、`/api/r2/*` 路由全部保留，未来接 R2 / COS / OSS 只需恢复 binding。

### 2.2 `wrangler.production.jsonc.example`

| 修改 | 原因 |
|---|---|
| R2 段落外包 `// <R2_BINDING_START>` … `// <R2_BINDING_END>` 标记 | 部署脚本在 R2 不可用时按标记整段删除，生成不含 `r2_buckets` 的生产配置 |

### 2.3 `deploy-cloud-mvp.ps1`（19773 → 约 27000 字节）

| 修改 | 原因 |
|---|---|
| 参数新增 `-EnableR2` / `-ReseedAdmin` | 默认**不创建** R2；覆盖管理员凭证需显式开关 |
| `Wr` 函数重写：临时降 `$ErrorActionPreference`，stderr 单独落临时文件 | PS 5.1 在 `Stop` 下会把 wrangler 的「Proxy environment variables detected」警告当成**终止性错误**，脚本在第 0 步就死 |
| 新增 `JsonOf()`：按行定位「独立的 `[` 或 `{`」再解析 | `▲ [WARNING]` 里的 `[` 会干扰 JSON 截取，导致 `d1 list` / `kv list` 解析失败 |
| `[2/8]` R2 段 | 默认跳过并明确提示「R2 为可选组件，当前跳过」；即使 `-EnableR2` 失败也**降级不致命** |
| 配置生成 | R2 未启用时删除 `r2_buckets` 整段；dry-run 校验改为「有条件要求 BUCKET」 |
| KV 段 | 兼容 namespace title 为 `KV` 或 `<worker>-KV`（wrangler 用 binding 名作 title）；`already exists` 判断改用完整文本 |
| 占位符检查 | 忽略注释行里的 `<FILL:...>` 说明文字（否则永远误报） |
| `[8/8]` 播种 | **幂等**：`admin-console` 已存在则跳过播种并跳过验收（不覆盖凭证、不重复写数据）；`-ReseedAdmin` 才覆盖 |
| 验收段 | 13 项 → **23 项**；改用 `HttpClient` 且 `UseProxy=false`；R2 相关断言按"可选"语义重写 |
| 验收末尾 | 自动创建 `ai-readonly` 只读凭证并**只打印一次** secret（验收用的临时客户端 `ai-acceptance` 单独吊销） |

### 2.4 新增文件

| 文件 | 用途 |
|---|---|
| `wrangler.nor2.jsonc` | 本地「无 R2」专项测试配置（刻意不含 `r2_buckets`） |
| `run-phase3c-r2optional.ps1` | 本轮 focused 测试脚本（`-Phase withR2` / `-Phase noR2`） |
| `Phase3C_PreBackup/` | 改动前备份（index.js / deploy 脚本 / 配置模板） |

### 2.5 `.gitignore`

新增 `wrangler.nor2.jsonc`、`Phase3C_PreBackup/`，避免本地 id 与备份入库。

---

## 三、测试结果（只报告本轮 focused tests）

### 3.1 本地 · 有 R2（回归，证明没改坏）

`wrangler dev` + `wrangler.jsonc`（D1 + KV + R2 三绑定），静态认证模式。

```
W1  /health 200                                    PASS
W2  stores.d1 = true                               PASS
W3  stores.kv = true                               PASS
W4  stores.r2 = true（有绑定）                      PASS
W5  r2_status = available                          PASS
W6  创建记录 201 且三步全 ok（ok_steps=3）          PASS
W7  读取 D1/KV/R2 均存在                            PASS
W8  all_three_equal = true                          PASS
W9  更新 200 且仍三存储一致                         PASS
W10 MCP initialize                                  PASS
W11 MCP tools/list = 4                              PASS
W12 MCP tools/call 读取成功                         PASS
W13 无凭证 401                                      PASS
--------------------------------------------------------
TOTAL=13  PASS=13  FAIL=0
```

### 3.2 本地 · 无 R2（本轮核心验证）

`wrangler dev -c wrangler.nor2.jsonc`（**无 BUCKET 绑定**），d1 认证模式。

```
N1  /health 200（R2 缺失不影响启动）                PASS
N2  auth_mode = d1                                  PASS
N3  stores.d1 = true                                PASS
N4  stores.kv = true                                PASS
N5  stores.r2 = false（如实上报）                    PASS
N6  r2_status = unavailable_optional                PASS
N7  创建 201（D1+KV 成功）                           PASS
N8  R2 步骤标记为 skipped                            PASS
N9  读取 200 且 D1/KV 存在                           PASS
N10 present.r2 = false                              PASS
N11 all_active_equal = true（D1=KV）                PASS
N12 更新 200                                        PASS
N13 更新已生效（D1）                                 PASS
N14 MCP initialize                                  PASS
N15 MCP tools/list = 4                              PASS
N16 MCP tools/call 读取成功                          PASS
N17 MCP lifeos_health 如实报 r2=false                PASS
N18 d1 凭证认证成功                                  PASS
N19 无凭证 401                                       PASS
N20 创建只读客户端                                   PASS
N21 只读可读 200                                     PASS
N22 只读写入 403                                     PASS
N23 rotate 生效（旧 401 / 新 200）                   PASS
N24 revoke 生效（401）                               PASS
N25 R2 路由返回 503 r2_unavailable                   PASS
N26 consistency 返回 r2_optional=true                PASS
--------------------------------------------------------
TOTAL=26  PASS=26  FAIL=0
```

### 3.3 既有回归（选择性重跑，非全量）

| 套件 | 结果 | 说明 |
|---|---|---|
| `run-phase2e-cd.ps1`（记录 CRUD + 跨存储补偿） | **31 / 32** | C 段 16 项全过；D 段仅 `D0` 失败 |
| `run-phase2e-g.ps1`（MCP 协议 22 项） | **22 / 22** | 全过 |

关于唯一失败项 `D0 操作表预清理完成 remaining=-1`（**不回避**）：
该检查用 `& node wrangler d1 execute ... | Out-String` 解析 CLI 输出计数，在 PS 5.1 + wrangler 4.156 下输出被截断（单独复现：`$o.Length=157`，JSON 部分丢失），导致正则取不到 `c`。
**与 Worker 代码无关**——同一命令手工执行返回 `1 command executed successfully`。
预清理失效会让上一轮遗留的 `operation_id` 触发幂等分支，从而连锁导致 D1/D2/D3/D4b/D6b/D11 失败；手工清表后重跑，**这 6 项全部 PASS**（D1 三存储 committed、D2 KV 失败后 D1 回滚、D3 R2 失败后 D1+KV 回滚、D6b 残留识别、D11 注入被接受）。
结论：R2 存在时的补偿语义**未被破坏**。

---

## 四、真实 Cloudflare 部署结果

必须区分两件事：

| 层次 | 状态 |
|---|---|
| 本地测试通过 | ✅ 见第三节 |
| **真实 Cloudflare 已验证通过** | ✅ **本节以下均为真实云端实测** |

### 4.1 部署过程

```
[0/8] 前置检查          OK   wrangler 4.156.0，已登录（OAuth，Account 3f95c58e…）
[1/8] D1               OK   已存在，复用 775662a3-e7d6-4a1c-bb83-cfcb216e4b8c（未删除、未重建）
[2/8] R2               WARN 可选组件，本次跳过（未创建 bucket，未要求支付方式）
[3/8] 生产配置          OK   生成 wrangler.production.jsonc，不含 r2_buckets
[4/8] KV               OK   已存在，复用 e2e555d63e894f40b7c45788b31158ff
[5/8] dry-run          OK   env.DB / env.KV / env.RATE_LIMITER / env.ENVIRONMENT=production
                            无 env.BUCKET、无 DB_RESTORE
[6/8] D1 migration     OK   7 张业务表全部存在
[7/8] 部署 Worker       OK   https://lifeos-mvp.wanglei-lifeos.workers.dev
[8/8] 播种管理员        OK   数据库只存哈希（第二次运行已验证幂等：跳过播种、不覆盖）
```

### 4.2 云端验收 23 项（真实 HTTPS 请求）

```
 1  /health 返回 200                          HTTP 200                    PASS
 2  environment=production                    env=production              PASS
 3  auth_mode=d1                              mode=d1                     PASS
 4  D1 绑定可用                                stores.d1=True              PASS
 5  KV 绑定可用                                stores.kv=True              PASS
 6  R2 如实上报为可选不可用                     stores.r2=False             PASS
                                              r2_status=unavailable_optional
 7  未授权被拒绝 401                            HTTP 401                    PASS
 8  错误凭证被拒绝 401                          HTTP 401                    PASS
 9  正确凭证认证成功                            HTTP 200                    PASS
10  创建 mvp-check-001（D1+KV 成功）            HTTP 201 d1=True kv=True    PASS
                                              r2=optional_unavailable
11  修改记录成功                               HTTP 200                    PASS
12  修改已生效（D1 权威值）                     HTTP 200                    PASS
13  D1/KV 核心一致（R2 不参与）                 all_active_equal=True       PASS
14  MCP initialize 成功                        pv=2025-11-25               PASS
15  MCP tools/list 返回 4 个工具                count=4                     PASS
16  MCP tools/call 读取记录                     isError=False               PASS
17  只读客户端创建成功                          client=ai-acceptance        PASS
18  只读凭证可读                                HTTP 200                    PASS
19  只读凭证写入被拒 403                        HTTP 403                    PASS
20  rotate 生效（旧失效/新可用）                rot=200 old=401 new=200     PASS
21  吊销后凭证立即 401                          revoke=200 after=401        PASS
22  生产环境故障注入被关闭                      HTTP 400                    PASS
23  R2 未启用时返回 503 且标注可选              HTTP 503                    PASS
--------------------------------------------------------------------------
验收结果: PASS 23 / FAIL 0
```

### 4.3 独立复核（不经过部署脚本，直接 curl 直连）

```
GET /health
{"status":"ok","service":"lifeos-cloud-test","version":"0.5.0-cloud-mvp",
 "environment":"production","auth_mode":"d1",
 "stores":{"d1":true,"kv":true,"r2":false},
 "r2_optional":true,"r2_status":"unavailable_optional",
 "storage_roles":{"d1":"authoritative","kv":"cache_and_ai_context","r2":"optional_objects"}}

POST /mcp  initialize
{"protocolVersion":"2025-11-25","serverInfo":{"name":"lifeos-cloud-test","version":"0.5.0-cloud-mvp"}}

POST /mcp  tools/list
["lifeos_health","lifeos_search_test","lifeos_get_test_record","lifeos_create_test_record"]

POST /mcp  tools/call lifeos_get_test_record{id:"mvp-check-001"}
present: {d1:true, kv:true, r2:false}
record_d1: {name:"云端验收档案", note:"已修改：云端验收通过",
            created_at:"2026-10-31T08:09:39.534Z", updated_at:"2026-10-31T08:09:40.322Z"}
all_three_equal: false   ← 如实（R2 不存在）
all_active_equal: true   ← D1 与 KV 完全一致
```

**MVP 测试记录确实写入了云端 D1**（可从 MCP 读到完整五字段）。

---

## 五、真实资源状态（不虚构）

| 资源 | 实际状态 |
|---|---|
| **Worker** | `lifeos-mvp`，已部署，`https://lifeos-mvp.wanglei-lifeos.workers.dev` |
| **D1** | `lifeos-mvp-db`，UUID `775662a3-e7d6-4a1c-bb83-cfcb216e4b8c`，**复用既有库**，7 张业务表已迁移 |
| **KV** | namespace id `e2e555d63e894f40b7c45788b31158ff`（title `KV`），已绑定 |
| **R2** | **未创建、未绑定**。Worker 正常上报 `stores.r2=false` / `r2_status=unavailable_optional`；`/api/r2/*` 返回 503 `r2_unavailable`（`optional:true`） |
| **workers.dev 子域** | `wanglei-lifeos`（本轮注册；账号此前无子域，这是首次发布 workers.dev 的硬前置） |

> 补充事实：该账号的 OAuth token 权限里**没有 R2 写入 scope**，且 R2 服务本身未在后台启用（API 返回 `10042 Please enable R2`）。所以 R2 不只是"可选"，在当前账号下**实际上无法创建**——这正好验证了本轮改造的必要性。

---

## 六、MCP

| 项目 | 值 |
|---|---|
| MCP endpoint | `https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp` |
| 传输 | HTTP POST，JSON-RPC 2.0 |
| 协议版本 | `2025-11-25`（同时支持 `2026-07-28` / `2025-06-18` / `2024-11-05`） |
| 工具 | `lifeos_health`（read）、`lifeos_search_test`（read）、`lifeos_get_test_record`（read）、`lifeos_create_test_record`（write） |
| 认证 | `Authorization: Bearer <credential>`，缺失/错误均 401 |

客户端配置示例（把 `<AI只读凭证>` 换成你自己的 `lc_...`）：

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <AI只读凭证>" }
    }
  }
}
```

---

## 七、AI 只读凭证

| 项目 | 值 |
|---|---|
| 是否创建成功 | ✅ 是（云端实测：可读 200、写入 403） |
| `client_id` | `ai-readonly` |
| `role` | `read` |
| 权限范围 | 只读：`GET /api/*`、`/api/records/{id}`、`/api/records`、MCP 只读工具。**不能**写入、不能删除、不能访问 `/api/admin/*` |
| 有效期 | 90 天（到期需 rotate） |
| 存储方式 | 数据库只保存 `key_hash`（SHA-256），**明文 secret 不落库、不落文件** |
| 状态 | active |

**关于 secret**：完整明文只在部署脚本控制台输出**一次**（本轮输出已按安全要求从项目文件/日志中清除，未写入任何报告）。
如果你没有拿到，用管理员凭证调用一次 rotate 即可重新获得：

```
POST /api/admin/clients/ai-readonly/rotate
Authorization: Bearer <管理员凭证>
Body: {"expires_days":90}
```

安全约定（已实现并验证）：
- 管理员凭证（`admin-console` / `admin`）**绝不交给 AI**
- 所有响应都不返回 `key_hash`
- 列表/详情只暴露 `key_prefix`（前 12 字符）
- `revoke` 立即生效（实测 `after=401`）；`rotate` 后旧凭证立即失效（实测 `old=401 / new=200`）
- 生产环境强制 `AUTH_MODE=d1`，静态 token 表在云端**根本不被读取**
- 生产环境故障注入强制关闭（实测 400 `fault_injection_disabled`）

---

## 八、当前还剩什么（只列真正阻塞下一步的）

**没有阻塞项。** Cloud 基础设施、D1、KV、Worker、REST、MCP、认证、R2 可选化、真实云端验收**全部完成**。

以下属于"已知但不阻塞"的事实，列出来避免误判：

1. **R2 在本账号不可用**（无 scope + 服务未启用）。已按设计降级，未来要接 R2 需先在后台 Enable R2 并重新授权带 `r2` scope 的 token。
2. **`/api/r2/*` 在云端恒返回 503** —— 这是**预期行为**，不是缺陷。
3. **表名仍是 `test_*`、`service` 仍叫 `lifeos-cloud-test`** —— 按"不重构"要求未改，仅显示名问题。
4. **`D0` 测试项在 PS 5.1 下解析 wrangler CLI 输出失败** —— 测试脚本的环境问题，不影响 Worker。
5. **本机代理（127.0.0.1:57262）会破坏 `*.workers.dev` 的 TLS 握手**（SSL alert 40）。验收脚本已改为绕过代理直连；**你自己的客户端如果也走这个代理，需要把 workers.dev 加进直连规则**，否则会以为是"云端挂了"。
6. **未接入任何真实 LifeOS V4 数据**（本轮按要求只写入了虚构验收档案 `mvp-check-001`）。

---

## 九、下一步建议

Cloud 侧到此为止，**不要再动 Cloud 架构**。

下一步直接进入：

> **「LifeOS V4 → Cloud D1/KV 的正式数据同步 / 导入方案设计」**

该方案需要回答的问题（建议作为下一轮任务书）：

1. **实体映射**：V4 的 8 维度 × 4 层次结构如何落到 D1 表（人物 / 关系 / 事件 / 时间线 / 地点 / 教育 / 工作 / 财务 / 健康 / 阅读 / 兴趣 / 知识 / 人格模型 / 决策模式）。
2. **来源与不确定性**：`source_ref` / `confidence` / `contradiction_flag` 如何入库，保证"矛盾不擅自定论"。
3. **同步方式**：一次性全量导入 vs 增量（V4 每次建档轮次后增量推送）；是否需要 `content_hash` 去重与幂等 operation_id。
4. **KV 派生策略**：哪些摘要进 KV（个人核心画像 / 近期时间线 / 高频人物 / 常用索引），以什么触发重建。
5. **隐私边界**：哪些字段不进 Cloud（高敏标记 `sensitive:true` 的处理方式），凭证与访问审计如何配合。
6. **回滚**：导入失败时的补偿与校验（可复用现有 `test_operations` 模式）。

本轮**不执行**任何真实数据上传。
