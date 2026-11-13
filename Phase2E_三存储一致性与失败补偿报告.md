# Phase 2E：三存储一致性与失败补偿报告

- 对应模块：C（统一数据模型）+ D（跨存储补偿）
- 测试套件：`phase2e-log-cd.txt`，共 **32 项，全部 PASS**
- 实现位置：`src/index.js` 的 `normalizeRecord()` / `compareThree()` / `createOp()` / `compensateOp()`

> **核心事实**：D1、KV、R2 是三个独立服务，**它们之间不存在任何原子事务**。本报告中的"一致"指"正常情况下逐字段相同"和"故障后按 D1 为准修复"，**不是分布式事务**。

---

## 1. 统一数据模型

### 1.1 规范化结构（5 个固定字段）

| 字段 | 类型 | 规则 |
|---|---|---|
| `id` | string | 必填，`^[A-Za-z0-9_-]{1,64}$`，主键 |
| `name` | string | 必填，1–200 字符，任意 Unicode |
| `note` | string | 可选；**缺失或 null 统一为 `""`（永不为 null）**，≤4000 字符 |
| `created_at` | string | ISO 8601 UTC，`YYYY-MM-DDTHH:mm:ss.sssZ`，创建后不变 |
| `updated_at` | string | 同上，每次写入刷新 |

**未知字段一律丢弃**（防止客户端注入 `__proto__` 等）。字段顺序固定，序列化使用同一份 `JSON.stringify(canonical)`。

### 1.2 三存储落地方式

| 存储 | 物理形态 | key / 定位 |
|---|---|---|
| D1 | `test_records` 表的 5 个独立列 | `id` 主键 |
| KV | 单条 JSON 字符串 | `phase2e:record:<id>` |
| R2 | JSON 文件 | `phase2e/records/<id>.json` |

三者存储的是**同一个规范化对象**，因此可逐字段比较。

---

## 2. 逐字段一致性验证（Module C）

### 2.1 测试内容

| # | 测试项 | 判定 |
|---|---|---|
| C1 | 中文记录创建后三存储一致 | PASS |
| C2 | 特殊字符记录（`<>&"'\/`、换行、制表符、emoji）一致 | PASS |
| C3 | 空字符串备注一致 | PASS |
| C4 | 长文本备注（约 1200 中文）一致 | PASS |
| C5 | **5 个字段 × 4 条记录全部逐字段相等** | PASS |
| C6 | 特殊字符 note 完全还原（逐字符） | PASS |
| C7 | 长文本 note 完全还原 | PASS |
| C8 | 空备注统一为 `""` 而非 null | PASS |
| C9 | 更新后三存储仍一致 | PASS |
| C9b | 更新后五字段仍全等，mismatched 为空 | PASS |
| C10 | 时间字段统一 ISO 8601 | PASS |
| C11 | 未知字段被规范化丢弃（字段数=5） | PASS |
| C12 | 删除后三存储均无残留 | PASS |
| C13 | Phase 2C `test_people` 3 条完好 | PASS |
| C14 | `test_events` 旧表数据保留 | PASS |

### 2.2 逐字段比较的实际输出（示例）

以 `phase2e-rec-special` 为例：

```
id          d1=phase2e-rec-special | kv=phase2e-rec-special | r2=phase2e-rec-special | equal=True
name        d1=特殊字符 <>&"'\/ 中文·标点 | kv=同 | r2=同 | equal=True
note        d1=（含换行/制表符/emoji 原文） | kv=同 | r2=同 | equal=True
created_at  d1=2026-10-30T08:0x:xx.xxxZ | kv=同 | r2=同 | equal=True
updated_at  d1=2026-10-30T08:0x:xx.xxxZ | kv=同 | r2=同 | equal=True
```

**不是只比 ID 或名称**，而是 5 个字段逐一比对，且比对的是规范化后的完整字符串。

### 2.3 关于 Phase 2D 遗留问题的说明

Phase 2D 的联合接口（`/api/integration/test-record`）存的是**各自的简化结构**（KV 存 `{id,name,note,status}`，R2 存 `{id,name,note,phase,source}`），字段并不统一，因此当时只能做"ID 和 name 一致"的弱校验。

本阶段新增的 `/api/records` 系列接口改用**统一规范化模型**，三处存同一份 5 字段对象，才能做到真正的逐字段比对。Phase 2D 的旧接口保留未动（回归测试 H19/H20 仍通过）。

---

## 3. 跨存储失败补偿（Module D）

### 3.1 操作状态机

```
pending → d1_ok → d1kv_ok → committed
              ↘         ↘
            compensating → compensated | needs_manual
```

每步状态写入 `test_operations` 表（`d1_state` / `kv_state` / `r2_state` / `status` / `detail`），可随时查询。

### 3.2 幂等设计

- `operation_id` 为主键，重复提交同一 ID：
  - 已 `committed` → 返回 200 `{idempotent:true}`，**不产生任何写入**
  - 未完成 → 返回 409，提示需人工介入
- 同一 `operation_id` 携带不同 `record_id` → 409 `operation_conflict`

### 3.3 补偿逻辑

只清理**本记录专属**的三处数据（`d1_row_id` / 该 KV key / 该 R2 key），**绝不扫描或批量删除其他测试数据**。

---

## 4. 故障注入测试结果（5 类场景）

| # | 场景 | 注入方式 | 期望 | 实测 | 判定 |
|---|---|---|---|---|---|
| D1 | 三存储全成功 | 无 | committed，三处均有数据 | 201，`d1/kv/r2` 全 true | PASS |
| D2 | **D1 成功，KV 失败** | `_inject:"kv_fail"` | 500，D1 回滚 | `compensated`，actual 全 false | PASS |
| D3 | **D1+KV 成功，R2 失败** | `_inject:"r2_fail"` | 500，D1+KV 回滚 | `compensated`，actual 全 false | PASS |
| D4 | 重复提交同一 op id | 重复 POST | 200 幂等，不重复写入 | `idempotent:true` | PASS |
| D4b | 未产生重复记录 | 查询 records | id 只出现 1 次 | 1 次 | PASS |
| D5 | 同 op id 不同 record | 改 record_id | 409 冲突 | 409 | PASS |
| D6 | **补偿过程中再次失败** | `_inject:"compensate_fail"` | `needs_manual`，残留可识别 | `needs_manual`，KV 残留 true | PASS |
| D6b | 残留被正确识别 | 查 actual_state | kv=true, d1=false, r2=false | 一致 | PASS |
| D7 | 操作状态可查询 | GET op | compensated | compensated | PASS |
| D8 | 操作列表可查询 | GET ops-list | ≥4 条 | 10 条 | PASS |
| D9 | needs_manual 可识别 | 过滤 status | ≥1 条 | 1 条 | PASS |
| D10 | 人工介入后残留可清除 | admin DELETE | 404 | 404 | PASS |
| D11 | 注入开关生效 | 带 `_inject` | 按注入执行 | 500 | PASS |

**关键点：每项都核验了三存储的"真实最终状态"（`actual_state`），不是只看 HTTP 返回码。**

### 4.1 D6 的完整过程（补偿再失败）

```
1. D1 写入      → ok
2. KV 写入      → ok
3. R2 写入      → 注入失败
4. 补偿 D1 删除 → ok        （d1_state = rolled_back）
5. 补偿 KV 删除 → 注入失败   （kv 残留！）
6. 状态         → needs_manual
7. actual_state → { d1:false, kv:true, r2:false }
```

这条残留**必须人工介入**。本阶段验证了「人工介入路径可用」：用 admin token 调 `DELETE /api/records/<id>` 可清除。

---

## 5. 修复的真实缺陷

### 5.1 补偿注入设计错误（已修）

**现象**：`compensate_fail` 最初实现为"KV 写失败 + KV 补偿失败"，但 KV 既然没写成功，补偿时就没有残留可留，`needs_manual` 永远不会出现。

**修复**：改为「R2 写失败 + KV 补偿失败」，此时 KV 确实写入了，补偿失败才会留下真实残留。

### 5.2 残留记录无法删除（已修）

**现象**：`deleteRecordRoute` 原本以 D1 是否存在为判断依据。当记录只残留在 KV/R2（D1 已回滚）时，删除接口返回 404，**人工介入无从下手**。

**修复**：改为检查三存储，任一存在即执行全量清理，并返回 `presence_before` / `presence_after`。

### 5.3 并发创建导致三存储不一致（已修，E5c 真实复现）

**现象**：10 个并发请求同时 POST 同一 id，全部通过"记录不存在"检查，随后交错写入 D1/KV/R2：

```
请求A: 写 D1(note-3) → [请求B 插入] 写 D1(note-7) → 写 KV(note-7) → 请求A 写 KV(note-3)
最终：D1=note-7，KV=note-3  ← 不一致
```

**修复**（两层）：
1. **D1 严格插入**：`INSERT OR IGNORE`，并发下只有一个 `changes=1`，其余返回 409。从根上保证"创建"只有一个赢家。
2. **投影修复**：写入完成后调用 `repairProjections()`，以 D1 为唯一事实源，发现 KV/R2 与 D1 不一致就重写。

**修复后 E5c 结果**：`201=1, 409=9, 5xx=0`，三存储一致。

---

## 6. 已知边界（未解决，如实说明）

| # | 边界 | 影响 | 说明 |
|---|---|---|---|
| 1 | **无跨服务事务** | 极端故障下会残留 | 只能靠补偿 + 人工介入 |
| 2 | 补偿本身可能失败 | 已用 `needs_manual` 标记，但需人工 | 无自动重试 |
| 3 | 并发**更新**同一记录仍是最后写入者胜 | 极短窗口内可能临时不一致 | `repairProjections` 会收敛到 D1，但非原子 |
| 4 | 补偿无重试、无对账任务 | 残留需人工发现 | 生产需加对账 Job |
| 5 | 无幂等键表持久化清理 | `test_operations` 会持续增长 | 生产需加 TTL |
| 6 | 进程在补偿前崩溃 | 操作停在 `compensating` | 需扫描未完成操作的任务 |

---

## 7. 结论

- **统一数据模型成立**：D1 / KV / R2 存同一份 5 字段对象，逐字段比对全部相等，覆盖中文、特殊字符、空串、长文本、时间格式。
- **失败补偿可用**：5 类故障场景全部按预期处理，成功路径提交、失败路径回滚、补偿失败标记人工介入，且每项都核验了真实存储状态。
- **一致性有明确边界**：这是"按序写入 + 失败补偿 + 以 D1 为准修复"，**不是分布式事务**。任何需要强一致性的场景，都不能依赖当前实现。
