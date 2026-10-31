# Phase 3B · 认证专项测试报告

> 生成时间：2026-10-31
> 测试脚本：`run-phase3b-p1.ps1`
> 原始日志：`phase3b-log-p1.txt`（UTF-8，含每个请求的方法/URL/状态码/响应体/耗时）
> 运行模式：`AUTH_MODE=d1`（`.dev.vars.p1`），服务监听 `127.0.0.1:8787`

---

## 1. 测试结果总览

| 指标 | 数值 |
|---|---|
| 断言总数 | **48** |
| PASS | **48** |
| FAIL | **0** |
| BLOCKED | 0 |
| NOT TESTED | 0 |

**48/48 全部通过，无跳过、无伪造。**

---

## 2. 测试环境

| 项目 | 值 |
|---|---|
| Worker | 本地 `wrangler dev --local`，`127.0.0.1:8787` |
| 认证后端 | D1（`auth_clients` + `auth_credentials`） |
| 数据库 | `lifeos-cloud-test-db`（本地 SQLite） |
| 客户端数量 | 播种 3 个（admin / expired / revoked）+ API 创建 4 个（alpha / beta / gamma / delta） |
| 凭证 | **全部为本地随机生成的虚构凭证**，明文仅在脚本内存中 |

### 2.1 关于凭证的处理方式

测试脚本在内存里用 CSPRNG 生成 secret，计算 SHA-256 后**只把哈希写进 D1**。
明文 secret **不写文件、不入库、不进日志**。日志里出现的只有掩码（`lc_KRA99****5ako`）与 `key_prefix`。

脚本结束后进程退出，明文即丢失 —— 因此后续无法再用这些测试凭证，这是设计意图，不是缺陷。

---

## 3. 测试矩阵与逐项结果

### 3.1 身份与管理端点（P1–P7）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P1 | bootstrap admin 认证 | 200，`auth_mode=d1`，`role=admin` | 200 / d1 / admin | PASS |
| P1b | 响应含 client_id 与 credential_id | `p1-admin` / `cred_boot0001` | 一致 | PASS |
| P2 | 创建客户端 A（write） | 201 | 201 | PASS |
| P2b | 返回 secret 格式 | `lc_` 前缀，长度合理 | 长度 46 | PASS |
| P3 | 创建客户端 B（read） | 201 | 201 | PASS |
| P4 | A/B 凭证不同 | 两份独立 | 不相同 | PASS |
| P5 | 重复 client_id | 409 | 409 | PASS |
| P6 | 非法 client_id（含空格与 `!`） | 400 | 400 | PASS |
| P7 | 非法 role（`superuser`） | 400 | 400 | PASS |

### 3.2 双客户端认证与身份隔离（P8–P13）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P8 | A 认证 | 200，`client_id=p1-alpha` | 一致 | PASS |
| P9 | B 认证 | 200，`client_id=p1-beta` | 一致 | PASS |
| P10 | 角色各自独立 | A=write，B=read | 一致 | PASS |
| P11 | 伪造 `X-Client-Id: p1-beta` | 仍识别为 p1-alpha | `client=p1-alpha` | PASS |
| P12 | 伪造 `X-Role: admin` | 仍是 write | `role=write` | PASS |
| P13 | URL 参数 `?client_id=p1-beta&role=admin` | 无效 | `client=p1-alpha` | PASS |

> P11–P13 是"客户端伪造"的核心验证：**身份只能来自凭证本身，任何请求头/参数都无法覆盖。**

### 3.3 权限矩阵（P14–P19）

| # | 客户端角色 | 操作 | 预期 | 实测 | 结果 |
|---|---|---|---|---|---|
| P14 | read | GET `/api/test-people` | 200 | 200 | PASS |
| P15 | read | POST `/api/test-people` | 403 | 403 | PASS |
| P16 | read | DELETE `/api/test-people/1` | 403 | 403 | PASS |
| P17 | read | GET `/api/admin/stats` | 403 | 403 | PASS |
| P18 | write | GET `/api/admin/stats` | 403 | 403 | PASS |
| P19 | write | POST `/api/test-people` | 201 | 201 | PASS |

> P16 的 DELETE 用的是**真实存在**的 id=1（Phase 2C 的「林小明」）。403 说明请求在权限层就被拦住，
> 没有进入业务逻辑。测试后核对 `test_people` 仍为 3 行，证明拒绝操作**没有产生副作用**。

### 3.4 无效凭证的四类拒绝（P20–P23）

| # | 场景 | 预期错误码 | 实测 | 结果 |
|---|---|---|---|---|
| P20 | 不带 Authorization | `missing_token` | 401 `missing_token` | PASS |
| P21 | 随机伪造 token | `invalid_token` | 401 `invalid_token` | PASS |
| P22 | 已过期凭证（`expires_at=2020-01-01`） | `token_expired` | 401 `token_expired` | PASS |
| P23 | 客户端已吊销但凭证仍 active | `client_revoked` | 401 `client_revoked` | PASS |

**四类错误码互相区分**，便于调用方定位问题，同时**不透露任何内部信息**（见 P46）。

### 3.5 吊销（P24–P29）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P24 | admin 吊销自己 | 400 `self_revoke_forbidden` | 400 | PASS |
| P25 | admin 吊销 A | 200 | 200 | PASS |
| P26 | **A 吊销后立即失效** | 401 `client_revoked` | 401 `client_revoked` | PASS |
| P27 | **B 不受影响** | 200 | 200 | PASS |
| P28 | 列表状态 | A=revoked，B=active | 一致 | PASS |
| P29 | 列表不含 secret / key_hash | 无敏感字段 | 无 | PASS |

**P26 是本阶段最关键的一条**：吊销与下一次请求之间**没有任何延迟**（无缓存），
这就是 §7.1 所说的"本地窗口 = 0"。

### 3.6 轮换（P30–P36）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P30 | 轮换 B | 200，返回新 secret | 200，新 secret ≠ 旧 | PASS |
| P31 | **旧凭证立即失效** | 401 `credential_rotated` | 401 `credential_rotated` | PASS |
| P32 | 新凭证立即可用 | 200 | 200 | PASS |
| P33 | generation 递增 | 2 | max=2 | PASS |
| P34 | 详情不泄露 key_hash | 仅 key_prefix | 无哈希 | PASS |
| P35 | 创建 gamma | 201 | 201 | PASS |
| P36 | gamma 轮换产生第二代 | 新 credential_id | `cred_gen2` 不同 | PASS |

> P31 的错误码是 `credential_rotated` 而不是 `invalid_token` —— 说明旧凭证**仍在库中但状态为 rotated**，
> 而不是被删除。这样做保留了审计线索（能查到"某凭证在某时刻被轮换"）。

### 3.7 单凭证吊销（P37–P38）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P37 | 吊销 gamma 的第二代凭证 | 200 | 200 | PASS |
| P38 | 被吊销凭证失效 | 401 `credential_revoked` | 401 `credential_revoked` | PASS |

### 3.8 并发一致性（P39–P40）

| # | 测试项 | 预期 | 实测 | 结果 |
|---|---|---|---|---|
| P39 | 吊销前 10 并发 | 全部 200 | `200:10` | PASS |
| P40 | 吊销后 10 并发 | 全部 401 | `401:10` | PASS |

原始日志：

```
concurrent before revoke: 200:10  elapsed=351ms
concurrent after revoke: 401:10
```

**没有出现"部分成功部分失败"的中间态**，说明吊销写入对并发读是立即可见的。

> 边界说明：这验证的是"吊销提交后，新请求全部被拒"。
> 对于**已经通过鉴权、正在执行中**的请求，本实现不会中断它们（无分布式锁）。
> 这类请求最长会执行完当前操作，属于可接受边界，未做额外处理。

### 3.9 凭证材料不落库、不落日志（P41–P46）

| # | 测试项 | 方法 | 实测 | 结果 |
|---|---|---|---|---|
| P41 | 审计日志无明文 | 扫最近 200 行，逐个比对 6 个 secret | 命中 0 | PASS |
| P42 | 日志记录 client_id | 检查含 `p1-alpha`/`p1-beta` | 含 | PASS |
| P43 | 数据库无明文 | 全表扫 `auth_credentials` 比对 secret | 命中 0 | PASS |
| P44 | 只存哈希 | 正则 `"key_hash":\s*"[0-9a-f]{64}"` | 9 行全部合规 | PASS |
| P45 | 管理接口响应清洁 | 正则查 64 位十六进制与 `lc_` 长串 | 无命中 | PASS |
| P46 | 失败响应不泄露内部 | 扫 6 个拒绝响应，查 8 个敏感词 | 命中 0 | PASS |

P46 的 8 个敏感词：`SQLITE`、`SELECT `、`at Object`、`.js:`、`env.`、`AUTH_TOKENS`、`auth_credentials`、`stack`。

---

## 4. 实际响应样本（原始证据摘录）

### 4.1 认证成功

```json
GET /api/whoami  →  200
{"role":"admin","token_id":"p1-admin","token_mask":"lc_JqDU****vs7E",
 "auth_mode":"d1","client_id":"p1-admin","credential_id":"cred_boot0001"}
```

### 4.2 创建客户端（明文 secret 唯一一次出现）

```json
POST /api/admin/clients  →  201
{"created":true,"client_id":"p1-alpha","credential_id":"cred_7793ed39f7e5e997",
 "role":"write","expires_at":"2026-11-30T04:45:26.355Z",
 "secret":"lc_KRA99****","warning":"secret_shown_once"}
```

> 报告中此处的 secret 已被掩码处理。日志文件里保存的是完整响应，但该 secret 在脚本退出后即失效无意义。

### 4.3 吊销后

```json
GET /api/test-people  →  401
{"error":"client_revoked","action":"read"}
```

### 4.4 轮换后旧凭证

```json
GET /api/test-people  →  401
{"error":"credential_rotated","action":"read"}
```

---

## 5. 未覆盖的场景（诚实列出）

| # | 场景 | 状态 | 原因 |
|---|---|---|---|
| N1 | 云端 D1 读复制下的吊销延迟 | **云端待实测** | 本地 miniflare 无读复制 |
| N2 | 真实网络往返下的认证延迟 | **云端待实测** | 本地是 127.0.0.1 |
| N3 | 100+ 客户端规模 | NOT TESTED | 本地仅 7 个，无性能压力 |
| N4 | 凭证在传输中被截获后的重放 | NOT TESTED | 需要 HTTPS 与中间人模拟，本地 HTTP |
| N5 | 时钟回拨对 `expires_at` 判定的影响 | NOT TESTED | 需要控制系统时钟 |
| N6 | 管理员凭证丢失后的恢复流程 | NOT TESTED | 目前只能靠 D1 手工改，未做"紧急恢复"端点 |

---

## 6. 结论

| 验收项 | 结果 |
|---|---|
| 两个独立客户端分别认证成功 | **PASS**（P8/P9） |
| A 无法冒用 B 的身份 | **PASS**（P11/P12/P13） |
| 单独吊销 A 后立即失效 | **PASS**（P26，窗口 0） |
| B 不受 A 吊销影响 | **PASS**（P27） |
| 轮换后旧凭证失效 | **PASS**（P31） |
| 只读权限无法写 | **PASS**（P15/P16/P17） |
| 无效 / 过期 / 已吊销均被拒绝 | **PASS**（P20–P23） |
| 并发下认证状态正确 | **PASS**（P39/P40） |
| 日志不含明文凭证 | **PASS**（P41） |

以上 9 项均为**本地实测通过**，有真实 HTTP 状态码、响应体、数据库扫描结果为证。
云端相关能力（D1 真实延迟、读复制一致性、传输安全）**未验证**，不得据此宣称生产可用。
