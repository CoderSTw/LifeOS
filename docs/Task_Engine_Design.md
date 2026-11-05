# Task Engine · 算力悬赏池 设计报告

> 版本：v1.0　　编写日期：2026-11-04　　适用系统：LifeOS Cloud（`lifeos-mvp`）
> 状态：设计已实现并通过闭环验证。本文是这套机制的"出生证明"——记录**为什么这样设计**，
> 而不是复述代码。改动实现前先读本文，改完记得同步更新对应章节。

---

## 1. 目标定位

### 1.1 一句话

**把"要动脑子但不必立刻要答案"的分析任务，从云端付费模型挪到本地免费算力上跑。**

云端 DeepSeek 按 token 计费，本地 Qoder / WorkBuddy 是已经付过钱的闲置算力（夜里电脑空转）。
两者能力有差异，但大量任务并不需要"最聪明的模型"，只需要"能读完 20 万字然后写个摘要"。
这类任务的边际成本在云端是钱，在本地是电。

### 1.2 成本结构对比

| 维度 | 云端 DeepSeek 直接算 | 本地悬赏池 |
|---|---|---|
| 单次成本 | 按 token 计费，长文任务单价高 | 0（已有设备与额度） |
| 延迟 | 秒级～分钟级 | 取决于设备何时上线（可能几小时） |
| 适合的任务 | 用户正在等答案的交互式提问 | 批量归档、深度摘要、跨文档归纳、夜间整理 |
| 失败代价 | 计费了但答案不满意 | 超时退回，重派给下一台设备 |

结论：**不是替代云端模型，而是给任务加一条"便宜但慢"的车道。** 交互式提问永远走云端；
"今晚跑完就行"的任务走悬赏池。

### 1.3 边界（明确不做什么）

- **不做实时性保证。** 任务可能在池子里躺一整夜。需要"现在就要"的，不要投进来。
- **不做算力调度优化。** 当前是"谁先来谁领走"，不评估设备能力、不按任务难度匹配设备。
- **不做结果质量校验。** 本地返回什么就存什么，是否可信由使用者在确认环节判断。
- **不绕过鉴权。** 三个接口全部复用现有 Bearer + D1 凭证体系，没有"本地设备专用后门"。

---

## 2. 状态机流转

### 2.1 四个状态

```
                    ┌──────────────────────────────────────────┐
                    │                                          │
                    ▼                                          │
   create ──▶ 🟡 pending ──poll(原子领取)──▶ 🟢 processing ──submit──▶ 🔵 completed
                    ▲                            │
                    │                            │ 超时（expires_at 已过）
                    │                            ▼
                    └──── 夜间任务退回 ──── 🔴 failed
                                                 │
                                          submit(status=failed)
```

| 状态 | 图标 | 含义 | 谁写入 |
|---|---|---|---|
| `pending` | 🟡 | 已创建，无人领取，等待被 poll 抢到 | `/api/tasks/create` |
| `processing` | 🟢 | 已被某台设备领走，正在算 | `/api/tasks/poll` |
| `completed` | 🔵 | 本地已交差，`result` 有内容 | `/api/tasks/submit` |
| `failed` | 🔴 | 本地明确报错，**或**领取后超时未交差 | `/api/tasks/submit` / 超时回收 |

### 2.2 合法迁移

| 从 | 到 | 触发条件 | 实现位置 |
|---|---|---|---|
| — | `pending` | 创建任务 | `tasksCreate()` |
| `pending` | `processing` | poll 抢到 | `tasksPoll()` 的单条 UPDATE |
| `processing` | `completed` | submit 且 `status=completed`（默认） | `tasksSubmit()` |
| `processing` | `failed` | submit 且 `status=failed` | `tasksSubmit()` |
| `processing` | `failed` | `expires_at < now()` 且仍 processing | poll 开头的回收语句 |

**被禁止的迁移**（代码层面强制）：

- `completed` → 任何状态：`tasksSubmit()` 的 WHERE 条件带 `AND status='processing'`，
  已完成的任务再提交会得到 `409 task_not_processing`，不会覆盖已有结果。
- `failed` → 任何状态：同上，失败是终态，重试应**新建任务**而不是复活旧任务。
  （这样失败次数、失败原因都留在历史里，不会被"重试成功"抹掉。）

### 2.3 超时设计：为什么是 2 小时

领取时 `expires_at = datetime('now', '+2 hours')`。选择依据：

- **太短**（如 10 分钟）：本地模型读长文 + 生成，20 万字级别的任务经常超过 10 分钟，
  会造成"还在算就被判超时"，然后两台设备算同一件事，浪费算力。
- **太长**（如 24 小时）：设备领了任务后关机，任务要卡一整天才能被重新派发，
  悬赏池吞吐量归零。
- **2 小时**：覆盖绝大多数长文分析任务的正常耗时，同时保证"设备挂掉"最坏情况下
  当天内能自动恢复。这个值写在 SQL 里，要调直接改 `'+2 hours'`。

### 2.4 超时回收放在哪里

回收逻辑写在 `tasksPoll()` 的**最前面**，每次轮询先扫一遍过期任务。理由：

- 不需要额外的 Cron（虽然项目已有 `*/10 * * * *` 定时器，但悬赏池的回收精度跟着轮询走更自然：
  没有设备轮询时，回收了也没人领，扫了白扫）。
- 回收是**幂等**的：`WHERE status='processing' AND expires_at < now()` 反复执行结果一致。

**当前实现的缺口（如实记录）**：回收把超时任务直接置为 `failed`，**不会自动重新投回 `pending`**。
任务需求里写的是"超时后由夜间任务退回 pending"，但"退回 pending"存在风险——如果某个 payload
本身就会让本地模型崩溃，退回后会无限循环重试。所以当前先落到 `failed`（可见、可查、不会死循环），
重投需要人工或后续加 `retry_count` 字段后再做。见 §6.2。

---

## 3. 数据结构

### 3.1 `system_tasks` 字段说明（升级后）

| 字段 | 类型 | 约束 | 作用 |
|---|---|---|---|
| `id` | INTEGER | PK AUTOINCREMENT | 任务主键。客户端提交时用它定位记录。用自增而非 UUID，因为它是单库内部标识，不需要跨系统唯一。 |
| `type` | TEXT | NOT NULL | 任务类型，如 `analysis` / `memoir` / `extract` / `summary`。本地脚本据此决定用哪个 prompt。**自由字符串**，不设 CHECK——加新类型不该要改表。 |
| `level` | TEXT | NOT NULL DEFAULT `'green'`，CHECK IN (`red`,`yellow`,`green`) | 优先级 / 风险等级。`red` 表示涉及敏感判断或不可逆操作，本地不得自动执行；`green` 可放心批处理。 |
| `title` | TEXT | NOT NULL | 一句话任务名，终端打印给人看的那行。 |
| `description` | TEXT | 可空 | 详细要求。与 `payload` 的分工：**description 给人看，payload 给机器读**。 |
| `status` | TEXT | NOT NULL DEFAULT `'pending'` | 状态机字段，见 §2。**没有 CHECK 约束**（见下方说明）。 |
| `payload` | TEXT | 可空 | **交给本地处理的核心数据**，见 §3.2。 |
| `result` | TEXT | 可空 | 本地交差写回的产出，见 §3.3。 |
| `claimed_by` | TEXT | 可空 | 接单设备名，如 `Windows-Office`、`Mac-Home`。用于追责与"哪台设备老超时"的统计。 |
| `claimed_at` | TEXT | 可空 | 领取时间（UTC，`datetime('now')`）。用于算实际耗时。 |
| `expires_at` | TEXT | 可空 | 超时时间 = `claimed_at + 2 小时`。**只有 processing 状态才有值**，pending 时为 NULL。 |
| `created_at` | TEXT | NOT NULL DEFAULT `datetime('now')` | 创建时间。**poll 的排序依据**（先创建先被领，近似 FIFO）。 |

**为什么 `status` 不加 CHECK 约束**：SQLite 的 CHECK 无法通过 `ALTER TABLE` 追加（只能重建表）。
现有 `system_tasks` 表已有数据与索引，重建成本与风险都高于收益。状态合法性改由**接口层**
（`tasksSubmit` 白名单校验 `completed`/`failed`）和**代码层**（只写这四个值）共同保证。
如果将来重建表，可以补上 CHECK。

**为什么 `created_at` 不在本次迁移里新增**：`system_tasks` 建表时（`migrations/0011` 之前的
`0010_phase8_system_archive.sql` 阶段）就已包含 `created_at TEXT NOT NULL DEFAULT (datetime('now'))`。
再 `ALTER TABLE ADD COLUMN created_at` 会直接报 `duplicate column name`。任务要求里列了这个字段，
但它的语义已经满足，因此迁移文件里**跳过**并留下注释说明，不重复添加。

### 3.2 `payload` 怎么存

**存字符串，不存"数据库 JSON 类型"**——SQLite 没有原生 JSON 类型，D1 也没有。
约定：`payload` 是**一个 JSON 序列化后的字符串**，不是裸文本。

```json
{
  "input_files": ["C:/Users/13071/Desktop/本地库/工作区/01_转换中/团团_清洗版_part01.md"],
  "instruction": "把这份流水按主题归并，输出每个主题的金额小计",
  "context": { "period": "2024-01 ~ 2024-12", "currency": "CNY" },
  "constraints": { "max_output_chars": 4000, "language": "zh-CN" }
}
```

写入时接口做了归一化：`payload` 传对象 → 自动 `JSON.stringify`；传字符串 → 原样存。
读取时由本地脚本 `json.loads` 解析。**为什么不拆成多列**：payload 结构随任务类型变化，
拆列会导致每加一种任务就要改表；整块存 JSON 让表结构稳定，代价是无法用 SQL 直接按
payload 内部字段筛选（当前不需要，将来需要时用 SQLite 的 `json_extract()`）。

**大小限制**：D1 单行有上限（约 1MB 级），`payload` 不要塞整个文件正文。
正确做法是**塞路径 + 指令**，正文由本地脚本自己读盘。这也是设计意图：云端只传"要做什么"，
不传"原始材料"，既省流量又避免档案正文在库里存两份。

### 3.3 `result` 怎么存

同样是一个字符串。当前 `agent_worker.py` 交的是纯文本（`【本地算力已处理】` + payload）。
建议将来统一为 JSON 字符串：

```json
{ "ok": true, "output": "正文…", "meta": { "model": "local-qwen", "duration_ms": 8300 } }
```

接口对 `result` 也做了同样的归一化（对象自动序列化）。**注意**：`result` 与 `payload`
都不做内容校验，接口只保证"是个字符串"。谁消费谁负责解析失败的情况。

### 3.4 索引

| 索引 | 字段 | 服务于 |
|---|---|---|
| `idx_system_tasks_poll` | `(status, created_at)` | poll 的子查询：`WHERE status='pending' ORDER BY created_at` |
| `idx_system_tasks_claimed` | `(claimed_by, status)` | "某台设备还有几个在跑""哪台设备超时最多" |

没有给 `expires_at` 建索引：回收语句只在 processing 子集上扫，而这个子集天然很小（同时跑的任务数
等于设备数），全表扫可接受。等任务表过万再补。

---

## 4. 防抢单机制

### 4.1 问题

三台电脑同时轮询，同一秒都看到"有一条 pending 任务"，如果实现成
`SELECT` 找出 id → `UPDATE` 按 id 改状态，那么三条 UPDATE 都会成功，
结果是**同一个任务被三台设备领走、算三遍、交三次差**，后交的覆盖先交的。
这是典型的 read-then-write 竞态。

### 4.2 解法：把"选任务"和"占任务"压成一条 SQL

```sql
UPDATE system_tasks
   SET status      = 'processing',
       claimed_by  = ?,
       claimed_at  = datetime('now'),
       expires_at  = datetime('now', '+2 hours')
 WHERE id = (
        SELECT id FROM system_tasks
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 1
       )
RETURNING *;
```

关键在于**没有中间的 SELECT 往返**。子查询与 UPDATE 在同一个语句、同一个事务里执行，
SQLite 保证这条语句的原子性：

- 第一条到达的语句把某行改成 `processing` 并返回它；
- 后续语句执行时，子查询里那行已经是 `processing`，不再满足 `status='pending'`，
  于是子查询返回空 → `WHERE id = NULL` 匹配不到任何行 → UPDATE 影响 0 行 → `RETURNING` 无结果。

接口据此判断：`RETURNING` 拿到行 → `has_task: true`；拿不到 → `has_task: false`。
**不需要显式事务、不需要乐观锁版本号、不需要 Redis 分布式锁。**

### 4.3 为什么这个方案在当前规模下是够的

D1 是单主（single-primary）SQLite，写操作天然串行化。所有写请求最终落到同一个主库排队，
不存在"两个节点各自提交、最后合并冲突"的情况。所以**单条原子 UPDATE 就是最强保证**，
再加锁是多余复杂度。

### 4.4 已知边界

- **没有 `LIMIT 1` 之外的公平性保证。** 严格 FIFO 只按 `created_at`（秒级精度）排序；
  同一秒创建的多条任务之间顺序不确定。要严格公平需要加 `ORDER BY created_at, id`，
  当前未加（遵循设计任务给定的 SQL 原样）。
- **`RETURNING` 依赖 SQLite ≥ 3.35。** D1 已满足，本地 `wrangler dev` 的 miniflare 也满足。
- **不防"领了不交"。** 设备领走后崩溃，任务靠 `expires_at` 超时回收，不是靠锁释放。
  所以 `expires_at` 是这套机制的必要组成部分，不是可选装饰。

---

## 5. API 协议

三个接口全部是 `POST`，全部需要 `Authorization: Bearer <token>`。
鉴权复用现有全局拦截：`/api/*` 在路由分发前已过 `guard()`，`requiredAction("POST", ...)`
返回 `write`，因此**调用方必须是 write 或 admin 角色**。read 角色调用会得到 `403`。

统一错误格式（沿用现有约定）：

```json
{ "error": "错误码", ...附加字段 }
```

### 5.1 `POST /api/tasks/create`

后台生成任务时调用。**人不直接调这个接口**——它是给云端流程（如"归档完成后自动派生一个深度摘要任务"）用的。

**请求**

```json
{
  "type": "analysis",
  "level": "green",
  "title": "团团 2024 年流水按主题归并",
  "description": "输出每个主题的金额小计，不要评价消费习惯",
  "payload": { "input_files": ["..."], "instruction": "..." }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `type` | 是 | 任务类型字符串，空则 `400 type_required` |
| `title` | 是 | 标题，空则 `400 title_required` |
| `level` | 否 | `red`/`yellow`/`green`，非法值或缺失 → `green` |
| `description` | 否 | 给人看的说明 |
| `payload` | 否 | 对象自动序列化，字符串原样存，缺省 `NULL` |

**成功 `201`**

```json
{
  "ok": true,
  "task": {
    "id": 1, "type": "analysis", "level": "green",
    "title": "…", "description": "…", "status": "pending",
    "payload": "{\"input_files\":[…]}",
    "result": null, "claimed_by": null, "claimed_at": null,
    "expires_at": null, "created_at": "2026-11-04 01:30:00"
  }
}
```

**错误**：`400 invalid_json` / `400 type_required` / `400 title_required` / `403`（read 角色）/ `401`（无 token）

### 5.2 `POST /api/tasks/poll`

本地脚本每 10 秒调一次。**有副作用**：调用即可能领取任务。

**请求**

```json
{ "worker_id": "Windows-Office" }
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `worker_id` | 是 | 设备名，写入 `claimed_by`。空则 `400 worker_id_required` |

**有任务 `200`**

```json
{
  "ok": true,
  "has_task": true,
  "worker_id": "Windows-Office",
  "reaped": 0,
  "task": { "id": 3, "type": "analysis", "status": "processing",
            "payload": "…", "claimed_by": "Windows-Office",
            "claimed_at": "2026-11-04 01:31:02",
            "expires_at": "2026-11-04 03:31:02", "…": "…" }
}
```

**没任务 `200`**（注意：不是 404，也不是 204——空池是正常状态）

```json
{ "ok": true, "has_task": false, "worker_id": "Windows-Office", "reaped": 0 }
```

`reaped` 是本次轮询顺带回收的超时任务数，方便观测"有设备在偷偷挂掉"。

**错误**：`400 invalid_json` / `400 worker_id_required` / `401` / `403`

### 5.3 `POST /api/tasks/submit`

**请求**

```json
{ "task_id": 3, "result": "【本地算力已处理】…", "status": "completed" }
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `task_id` | 是 | 整数，非法则 `400 task_id_invalid` |
| `result` | 否 | 字符串或对象（对象自动序列化） |
| `status` | 否 | 只能是 `completed`（默认）或 `failed`，其他值 `400 status_invalid` |

**成功 `200`**：返回更新后的整行 `{ "ok": true, "task": { … } }`

**错误**

| 状态码 | 错误码 | 含义 |
|---|---|---|
| `400` | `task_id_invalid` / `status_invalid` / `invalid_json` | 入参不合法 |
| `404` | `task_not_found` | 该 id 不存在 |
| `409` | `task_not_processing` | 任务不是 processing（已完成/已失败/还没被领），附 `current_status` |

`409` 是有意的：它让"重复交差"和"抢别人的任务交差"都失败，而不是静默覆盖。

### 5.4 完整时序

```
云端流程                Worker(CF)                    本地 agent_worker.py
   │                       │                                  │
   ├─ create ─────────────▶│ INSERT pending                   │
   │                       │                                  │
   │                       │◀────── poll(worker_id) ──────────┤ 每 10s
   │                       ├─ 回收超时 → failed               │
   │                       ├─ 原子 UPDATE pending→processing  │
   │                       ├──── has_task + task ────────────▶│ 打印 [🟢 接单]
   │                       │                                  ├─ 干活（当前模拟 3s）
   │                       │◀────── submit(task_id, result) ──┤
   │                       ├─ UPDATE processing→completed     │
   │                       ├──── task ───────────────────────▶│ 打印 [🔵 交差]
```

---

## 6. 未来扩展指引

### 6.1 接"本地模型自动调用"要改哪里

当前 `agent_worker.py` 的 `do_the_work()` 是模拟（`sleep(3)` + 加前缀）。替换点**只有一个函数**：

```python
def do_the_work(task: dict) -> str:
    payload = json.loads(task["payload"] or "{}")
    # ← 在这里调本地模型
    return "..."
```

具体接入时要注意三件事：

1. **模型选择按 `type` 分流。** 建议加一个 `MODEL_ROUTES = {"analysis": "qwen2.5:14b", "extract": "qwen2.5:7b"}`
   的映射，而不是所有任务都用最大的模型——小任务用大模型是纯浪费，而悬赏池的收益本来就来自"用对档位的算力"。
2. **`level == "red"` 的任务不要自动执行。** 设计要求里 `red` 代表敏感或不可逆。自动执行前应
   落地到人工确认队列，而不是直接跑。这条要在 `do_the_work()` 入口处硬拦。
3. **超时要自己算。** 本地模型可能跑超过 2 小时。应该在开始前读 `expires_at`，剩余时间不足
   （比如 < 10 分钟）就**主动 submit(failed)** 并说明原因，让任务尽快回到池子里，
   而不是等 Worker 端回收——否则设备白算一场，结果还被判超时丢弃。

**不需要改的地方**：Worker 侧三个接口、表结构、防抢单逻辑。它们对"谁在算、用什么算"完全无感。
这是刻意的：算力是可替换的，协议要稳定。

### 6.2 接"多台设备并发"要改哪里

**当前已经支持多设备并发**（防抢单机制就是为此设计的），不需要改代码。要让多台设备真正高效协作，
需要补的是**运维与观测**，不是协议：

1. **设备身份要稳定。** `worker_id` 现在是自由字符串，两台设备起同一个名字会导致统计混淆。
   建议约定 `主机名-场景` 格式（`Windows-Office`、`Mac-Home`），并在启动时打印确认。
2. **加 `retry_count` 字段（推荐的第一步改动）。**
   ```sql
   ALTER TABLE system_tasks ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
   ```
   超时回收时 `retry_count = retry_count + 1`，并在 `retry_count >= 3` 时不再退回 pending 而是终态 failed。
   这样既实现了"退回 pending"，又避免了"毒任务"无限循环。**这是当前设计最主要的待补项。**
3. **加设备能力标签（可选）。** 如果要按任务难度派给不同设备，需要给 `claimed_by` 配套一张
   `workers` 表（设备名、能力标签、最近心跳），poll 时按标签过滤。
   在那之前，不要引入这套——单机场景下它是纯负担。
4. **心跳接口（可选）。** 长任务（>30 分钟）建议每 5 分钟 POST 一次 `/api/tasks/heartbeat`
   续 `expires_at`，避免"正在算但被判超时"。这需要一个新接口和一条 `UPDATE … SET expires_at = datetime('now','+2 hours') WHERE id=? AND claimed_by=?`。
   当前 2 小时窗口对多数任务够用，暂不实现。

### 6.3 改动的分层原则

| 层 | 稳定度 | 改它的代价 |
|---|---|---|
| 表结构（`system_tasks` 字段） | 中 | 要写迁移、要考虑已有数据 |
| API 协议（三个接口的入参/返回） | **高** | 所有客户端要同步改，尽量避免 |
| 本地脚本（`agent_worker.py`） | 低 | 随时可改，改坏了不影响云端 |

加能力时优先改最下层。只有当"本地脚本无法表达"时才动协议——例如心跳续期就必须加接口，
因为它需要服务端状态变更。

### 6.4 成本核算怎么接进来

悬赏池的卖点是省钱，但省钱要能算出来。建议在 `result` 里固定带上：

```json
{ "meta": { "est_cloud_cost_cny": 0.42, "local_duration_ms": 8300 } }
```

`est_cloud_cost_cny` 用"如果这个任务交给 DeepSeek 要花多少"估算（按输入字符数 × 单价）。
本地脚本交差时打印累计节省额——这是这套系统唯一的正反馈，没有它，没人知道池子有没有在工作。

---

## 附录：本次实现清单

| 项 | 位置 |
|---|---|
| 表结构升级 | `migrations/0021_task_engine_upgrade.sql` |
| 三个接口 | `src/index.js` → `tasksCreate()` / `tasksPoll()` / `tasksSubmit()`，路由在 `/api/upload` 附近 |
| 本地打工脚本 | `scripts/agent_worker.py` |
| 鉴权 | 复用现有 Bearer + D1 凭证（`client_id=workbuddy-batch`，`role=write`） |

**闭环验证结果**（2026-11-04，生产环境 `lifeos-mvp`，版本 `0b253a69`）：

| 验证项 | 方法 | 结果 |
|---|---|---|
| 建单 | `POST /api/tasks/create`（analysis / green / 含嵌套 payload） | `201`，`id=1`，`status=pending`，payload 正确序列化为字符串 |
| 领单+交差 | `python agent_worker.py --worker-id Windows-Office --once` | 打印 `[🟢 接单] 任务ID: 1` → `[🔵 交差]`，统计「接单 1｜完成 1｜失败 0」 |
| 落库 | D1 查询 `system_tasks` | `status=completed`，`claimed_by=Windows-Office`，`claimed_at=01:31:02`，`expires_at=03:31:02`（正好 +2h），`result` 长度 168 |
| 防抢单 | 建 1 条任务，3 台设备（Windows-Office / Mac-Home / Linux-Study）并发 poll | **仅 1 台** `has_task=true` 拿到 `id=2`，另 2 台 `has_task=false` |
| 幂等保护 | 对已 completed 的 `id=2` 再交差一次 | `409 task_not_processing`，`current_status=completed`，已有结果未被覆盖 |

**踩到的坑（值得记住）**：用裸 `urllib`（默认 UA `Python-urllib/3.x`）直接请求会被
Cloudflare 以 `error code: 1010` 挡在 Worker 之前，返回 403，与鉴权无关。
所有脚本必须带自定义 `User-Agent`（`agent_worker.py` 用的是 `LifeOS-agent-worker/1.0`）。
排障时若见到 403 + `1010`，先查 UA，不要去怀疑 token。

