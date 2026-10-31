# Phase 4 · 全量与增量同步设计

> 生成时间：2026-10-31
> 适用范围：LifeOS V4（本地权威）→ Cloud D1（云端权威结构化档案）
> 本轮**不执行任何同步**，本文只是设计。

---

## 一、总体思路（三阶段，职责分明）

```
阶段 A · dry-run（只读）
   V4 文件 → 解析 → 映射 → 校验 → 统计
   产出：v4_audit.json / v4_docs.json / v4_events.json / 待写入 SQL（不执行）
        ↓  人工看统计、看冲突、看敏感清单
阶段 B · 首次全量导入（一次性）
   D1 快照 → 分批 SQL → wrangler d1 execute --file（--remote）
   → 逐批校验 → 全量核对 → 重建 KV
        ↓
阶段 C · 增量同步（长期，V4 每轮建档后触发）
   变更检测（manifest 哈希比对）→ 只处理新增/变化 → 批量 upsert
   → 更新 manifest → 按需重建受影响的 KV key
```

**关键决策：导入不经过 Worker API，直接写 D1。**

| 理由 | 说明 |
|---|---|
| 不破坏现有契约 | 任务书要求"不修改现有 MCP 和 REST 的基本契约"。走 CLI 就不必新增 `/api/import` 之类的端点 |
| 天然幂等 | SQL 用 `INSERT ... ON CONFLICT DO UPDATE`，重复执行结果一致 |
| 批量效率 | `wrangler d1 execute --file` 一次提交整个事务，比逐条 HTTP 请求快 2–3 个数量级 |
| 额度友好 | 不消耗 Worker 请求数，不占用 CPU 时间 |

**代价**：写 D1 不会自动更新 KV → **KV 必须单独重建**（这正是《KV 设计》里"KV 可随时从 D1 重建"的原因）。

---

## 二、稳定 ID（不生成新 ID）

| 实体 | 主键来源 | 规则 |
|---|---|---|
| 人物 / 事件 / 地点 / 证据 / 线索 | V4 原 ID | `PER-NNNN` / `EVT-YYYY-NNNN` / `PLC-NNNN` / `EVD-*` / `LEAD-NNNN` |
| 冲突 | 派生复合键 | `event:EVT-2008-0001:1`（实体类型:ID:序号） |
| 关系 | 复合主键 | `(event_id, per_id)` 等 |
| 文档 | 路径派生 | `DOC-` + `sha1(相对路径)[:12]` |
| 原话片段 | 派生 | `SELF-YYYYMMDD-NNN`（按 Raw 日期段 + 段序号） |
| 同步运行 | 时间派生 | `RUN-YYYYMMDDTHHMMSSZ` |
| 同步条目 | 复合 | `<run_id>:<entity_type>:<entity_id>` |

**禁止**：
- 用自增整数当业务主键（`test_people` 那种）—— V4 的 ID 是文本且永不重编号
- 用内容哈希当主键 —— 内容一改主键就变，等于每次同步都"删旧建新"
- 每次同步重新生成 ID —— 会导致 D1 里同一事实出现 N 份

---

## 三、content_hash（识别"真的变了"）

### 3.1 为什么需要

V4 的文件 `mtime` 不可靠（复制、同步盘、编辑器保存都会改 mtime）。用 `mtime` 判断变化会产生大量假变更 → 无意义的 D1 写入与 KV 重建。

### 3.2 归一化规则（决定哈希是否稳定）

```
content_hash = SHA256( 规范化 JSON )
```

规范化要求：

1. **字段排序**：按字段名字母序输出，不依赖 YAML 原始顺序
2. **排除易变字段**：`updated`、`version`、`notes` 里的纯格式差异**不参与**哈希（否则改个错别字就全量重传）
   - 例外：`title`、`date`、`status`、`contradictions`、`confidence` **必须参与**
3. **列表排序**：`aliases`、`people`、`evidence` 等按字典序排序后再哈希（避免顺序变化造成假变更）
4. **空值统一**：`null` / `""` / `[]` 统一成同一表示
5. **正文单独哈希**：`body_md` 用 `body_sha256` 单独算，避免正文小改导致实体行重写

**参与哈希的字段集（实体级）**：

| 实体 | 参与哈希的字段 |
|---|---|
| person | per_id, canonical_name, display_name, aliases, relation, relation_group, first_seen, first_seen_event, node_only, status, canonical_per_id, provenance, confidence, sensitive, body_sha256 |
| event | event_id, title, date, date_precision, date_text_original, date_hypothesis, life_stage, age, category, status, canonical_event_id, provenance, confidence, confidence_note, physical_observation, source_ref, people(排序), location, evidence(排序), evidence_leads(排序), contradictions(序列化), body_sha256 |
| place | plc_id, name, aliases, location, place_type, period, current_status, spatial_memory, provenance, confidence, sensitive |
| evidence | evd_id, title(脱敏后), evidence_type, date, date_precision, original_location(脱敏后), sha256, related_events, related_people |
| document | path, category, sha256（文件级） |

### 3.3 增量判定

```
for each 实体 in V4:
    h_new = content_hash(entity)
    h_old = manifest[(type, id)].content_hash
    if 不存在 manifest 记录      → action = insert
    elif h_new == h_old          → action = skip
    elif 有冲突（见第七节）        → action = conflict
    else                         → action = update
```

**成本**：仍需读一遍 V4 文件（本地 IO，几乎免费），但**只有变化的行才写 D1**。

---

## 四、operation_id 与幂等

### 4.1 三层幂等

| 层 | 机制 | 保证 |
|---|---|---|
| **SQL 层** | `INSERT ... ON CONFLICT(pk) DO UPDATE ... WHERE excluded.content_hash <> tbl.content_hash` | 重复执行同一批 SQL，结果完全一致 |
| **批次层** | `run_id` 唯一 + `lifeos_sync_run.status` | 同一 run 重复执行不会重复计数 |
| **条目层** | `item_id = <run_id>:<type>:<id>` 主键 | 同一 run 内同一实体只记一次 |

### 4.2 upsert 模板

```sql
INSERT INTO lifeos_event (event_id, title, date, date_precision, /* ... */, content_hash, updated_at)
VALUES ('EVT-2008-0001', '奥运会后去鸟巢拍照，随后离京回河南', '2009-08', 'month', /* ... */, 'a1b2…', '2026-10-31T08:00:00Z')
ON CONFLICT(event_id) DO UPDATE SET
  title            = excluded.title,
  date             = excluded.date,
  date_precision   = excluded.date_precision,
  /* ... 其余字段 ... */
  content_hash     = excluded.content_hash,
  updated_at       = excluded.updated_at
WHERE lifeos_event.content_hash <> excluded.content_hash;
```

`WHERE` 子句保证：**内容没变就不写**（连 `updated_at` 都不动），避免 D1 写入配额被无意义消耗。

### 4.3 与 Phase 3C 的 `operation_id` 关系

`test_operations` 的幂等是"HTTP 请求级"的；本设计的幂等是"**数据级**"的，更强。两者不冲突：
- 同步走 CLI → 不需要 `test_operations`
- 将来若开放 `/api/sync` 端点，再复用 `operation_id` 模式，并写 `lifeos_sync_item`

---

## 五、增量同步的完整流程

### 5.1 触发时机

| 触发方式 | 场景 |
|---|---|
| 手动（推荐起步） | 每次 V4 完成一轮建档（Raw 追加 + Clean 重排 + EVT/PER 更新）后，人工执行一次 |
| 半自动 | 每日 12:30 的现有 automation（`LifeOS 每日中午云端收件箱归档`）结束后追加一步 |
| 全自动 | **暂不设计**。V4 的 `状态.md` 明确"正式归档者仍只有办公电脑上的 WorkBuddy"，且 Raw 四道闸未上云，自动同步风险过高 |

### 5.2 流程

```
1. 读 manifest（D1: lifeos_manifest）
2. 扫描 V4 全部实体源（复用 v4_audit.py 的解析器）
3. 逐个算 content_hash，与 manifest 比对 → 分桶：insert / update / skip / conflict / needs_review
4. 生成 SQL（按 50–100 条语句一个文件，分批次）
5. 每批执行前：wrangler d1 execute --file=batch_NN.sql --remote
6. 每批执行后：SELECT COUNT(*) 核对 + 抽 3 条比对
7. 全部成功后：写 manifest（同一批 SQL 里 upsert）
8. 写 lifeos_sync_run / lifeos_sync_item
9. 按影响范围重建 KV（见《KV 设计》第五节）
```

### 5.3 批次划分

| 批次 | 内容 | 语句数 | 为什么这样切 |
|---|---|---:|---|
| B1 | `lifeos_person` | 42 | 被引用方先入库（关系表要有目标） |
| B2 | `lifeos_place` | 21 | 同上 |
| B3 | `lifeos_evidence` | 14 | 同上 |
| B4 | `lifeos_lead` | 23 | 独立表 |
| B5–B7 | `lifeos_event`（125 分 3 批） | ~42/批 | 单表最大，拆小便于失败定位 |
| B8 | `lifeos_conflict` | 17 | 依赖 event 已入库 |
| B9 | `lifeos_event_person` | 119 | 关系表，依赖两侧 |
| B10 | `lifeos_event_place` | 94 | 同上 |
| B11 | `lifeos_place_person` | 26 | 同上 |
| B12–B13 | `lifeos_document`（253 分 2 批，含正文） | ~127/批 | 正文体积大，拆批避免单文件过大 |
| B14 | `lifeos_source_segment` | 29 | 索引，无正文 |
| B15 | `lifeos_manifest` + `lifeos_sync_run/item` | 749+ | 最后写，标记完成 |

**共 15 批。** 每批是一个独立事务，失败只回滚该批。

### 5.4 文档改名 / 归档的识别

V4 允许把文件移进 `99_系统与AI/历史归档/`。如果按路径当身份，移动会导致"旧文档消失 + 新文档出现"。

**处理**：

```
新出现的 doc（path 不在 manifest）
    → 用 sha256 在 lifeos_document 里查是否有同哈希、已 tombstone 或路径不同的行
    → 命中：判定为"改名/移动"，UPDATE path（保留 doc_id 与历史）
    → 未命中：判定为"新文档"，INSERT
```

> 注意：`lifeos_document.path` 有 UNIQUE 约束，改名时要在同一事务里先释放旧 path。

---

## 六、删除与归档策略（**永不因文件缺失而删除**）

### 6.1 三种"消失"必须区分

| 情形 | V4 表现 | Cloud 处理 |
|---|---|---|
| **归档** | 文件移到 `99_系统与AI/历史归档/` | 不算删除。按 5.4 识别为改名；若确实在归档区，`lifeos_document` 保留，`v4_path` 更新为归档路径 |
| **合并** | `status: merged` / `canonical_per_id` 指向 | 行保留，`status` 更新，`canonical_*_id` 指向；**不删行** |
| **真删除** | 罕见。规范 §13 规定删除只允许"逐字节相同的冗余副本"等，且必须记 `变更日志.md` | 只有**同时满足**下面三条才标 tombstone |

### 6.2 tombstone 判定（三条件同时满足）

1. 连续 **2 次**全量扫描（间隔 ≥ 24 小时）都找不到该实体
2. `变更日志.md` 里有对应的删除/归档记录（人工核对）
3. 该实体在 D1 里没有其他实体引用它（或引用方也一并处理）

满足后：

```sql
UPDATE lifeos_event SET deleted_at = '2026-11-01T00:00:00Z', updated_at = '...'
WHERE event_id = 'EVT-XXXX-XXXX';
```

**物理删除永不自动执行。** 需要物理清理时，人工跑单独的 `purge` 脚本，并先导出快照。

### 6.3 关系表的删除

关系（`lifeos_event_person` 等）没有 `deleted_at`。V4 里删掉一条关系 → 直接 DELETE 对应行即可（关系是可重建的派生数据，不是事实）。但**同一事务里要记 `lifeos_sync_item.action='delete_relation'`**。

---

## 七、冲突处理（不选边，全部保留）

### 7.1 三类冲突

| 类型 | 判定 | 处理 |
|---|---|---|
| **A. 同 ID 内容变化但 V4 未声明修正** | `content_hash` 变了，但 V4 的 `status` 仍是 `confirmed`，且没有新增 `contradictions` | **不覆盖**。写入 `lifeos_sync_item.action='conflict'`，等人工确认。D1 保持旧值 |
| **B. 同 ID 在 V4 内部两处不一致** | `EVT-2001-0003` 的独立档案与 yaml 块内容不同 | 独立档案入库，差异写 `lifeos_conflict`（`resolution_status='open'`） |
| **C. 两条记录指向同一事实** | V4 已标 `status: duplicate` + `canonical_event_id` | 两行都入库，`status='duplicate'`，`canonical_event_id` 指向。**查询默认排除 duplicate，但数据保留** |

### 7.2 为什么 A 类不自动覆盖

V4 规范 §2.2 明确："摘要与事实冲突时先改摘要，不改事实。事实要改必须有新证据。"

如果 Cloud 自动用"新内容"覆盖"旧内容"，就等于 Cloud 替 V4 做了裁决 —— 违反 V4 的红线。

**唯一例外**：V4 的 `status` 从 `confirmed` 变成 `corrected` 且 `contradictions` 新增了对应条目 → 这是 V4 **明确声明了修正**，可以按新值更新（旧值已在 `lifeos_conflict` 里留档）。

### 7.3 冲突可见性

```sql
-- AI 查询时默认过滤掉未解决的冲突实体（可选）
SELECT * FROM lifeos_event WHERE status <> 'disputed';
-- 但冲突本身必须能查
SELECT * FROM lifeos_conflict WHERE resolution_status = 'open';
```

---

## 八、批量、额度与性能

### 8.1 Cloudflare 免费额度（2026-10 口径）

| 资源 | 免费额度 | 本方案消耗 |
|---|---|---|
| D1 存储 | 5 GB | 约 3 MB（千分之一） |
| D1 行读 | 500 万/天 | 同步时读 manifest 749 行 + 校验查询，**< 1 万/次** |
| D1 行写 | 10 万/天 | 首次全量约 2,258 行；增量通常 < 50 行/次 |
| KV 读 | 10 万/天 | AI 查询用，非同步用 |
| KV 写 | **1,000/天** | **首次重建 10 次写；增量按需重建，通常 0–3 次** |

> ⚠️ KV 写是唯一的紧约束。**绝不允许"每同步一条 D1 记录就写一次 KV"** —— 那会在第 1000 条时撞墙。

### 8.2 批大小

| 项 | 取值 | 依据 |
|---|---|---|
| 每批 SQL 语句数 | **50–100** | 单文件体积可控（< 1 MB），失败重试成本低 |
| 每批行数上限 | **150** | 文档批含正文，按字节再拆 |
| 单文件大小上限 | **2 MB** | 超过则拆分（`wrangler d1 execute --file` 对大文件不友好） |
| 并发 | **串行** | D1 写入不并发；并发反而增加锁竞争 |

### 8.3 KV 写入预算表

| 操作 | KV 写次数 |
|---|---|
| 首次全量导入后重建全部 10 个 key | 10 |
| 增量：只有 EVT 变化 | 重建 `timeline:recent`、`ai:context`、`index:events` = 3 |
| 增量：只有 PER 变化 | 重建 `people:important`、`index:people`、`ai:context` = 3 |
| 增量：只有文档变化 | 重建 `ai:context`、`index:docs` = 2 |
| 增量：无变化 | **0** |

最坏情况一天跑 10 次增量 = 30 次写，**远低于 1,000 上限**。

### 8.4 单次同步耗时预估

| 阶段 | 预估 |
|---|---|
| 解析 385 个 md | 3–5 秒（本地） |
| 生成 SQL | < 1 秒 |
| 15 批 `d1 execute --remote` | 每批 2–5 秒（含网络）→ **30–75 秒** |
| 核对查询 | 5–10 秒 |
| KV 重建 | 5–10 秒 |
| **合计** | **约 1–2 分钟** |

---

## 九、失败与重试（部分成功）

### 9.1 失败分类

| 类型 | 表现 | 处理 |
|---|---|---|
| **批级失败** | `d1 execute` 非 0 退出 | 该批整体回滚（D1 单文件是一个事务）；记 `lifeos_sync_run.status='partial'`；**后续批次不执行** |
| **条目级失败** | 单条 SQL 违反约束（如外键缺失） | 该批整体失败（同一事务），定位到具体语句后修正重跑 |
| **解析失败** | 某文件 frontmatter 异常 | 降级解析；仍失败则跳过并记 `action='fail'`，**不阻断其他文件** |
| **网络中断** | 请求超时 | 重试 3 次（指数退避 2/4/8 秒）；仍失败 → 停止 |

### 9.2 部分成功的处理

```
status = partial
  → 已成功的批次保留（数据是对的，upsert 幂等）
  → 失败批次修正后，用同一个 run_id 重跑该批（item_id 主键会覆盖，不会重复计数）
  → 全部补齐后把 run.status 改为 completed
```

**关键：因为 upsert 幂等，"重跑"永远安全。** 不需要"撤销已成功批次"。

### 9.3 禁止的做法

- ❌ 失败后自动删表重建（会丢历史）
- ❌ 失败后跳过校验直接标 completed
- ❌ 用 `DELETE FROM ... WHERE 1=1` 做"重置"

---

## 十、回滚

### 10.1 主方案：D1 快照 + 重导

```
导入前：
  wrangler d1 export lifeos-mvp-db --remote --output=snapshot_before_p4_YYYYMMDD.sql

需要回滚时：
  wrangler d1 execute lifeos-mvp-db --remote --file=snapshot_before_p4_YYYYMMDD.sql
```

**为什么不用"反向 SQL"**：`UPDATE` 的旧值没有完整留档（只留了 `prev_hash`，不留旧内容）。反向重建不可靠。快照是最诚实的回滚手段。

**成本**：首次导入前 D1 只有测试数据 + 认证数据，快照 < 1 MB，成本可忽略。

### 10.2 辅助方案：按 run_id 清除

如果只是"这批导入的数据不要了"（D1 之前没有同类数据）：

```sql
-- 仅适用于首次导入（此前 lifeos_* 为空）
DELETE FROM lifeos_sync_item WHERE run_id = 'RUN-20261101T000000Z';
DELETE FROM lifeos_sync_run  WHERE run_id = 'RUN-20261101T000000Z';
DELETE FROM lifeos_manifest;                 -- 首次导入时全部清空
DELETE FROM lifeos_event_person;
DELETE FROM lifeos_event_place;
DELETE FROM lifeos_place_person;
DELETE FROM lifeos_conflict;
DELETE FROM lifeos_document;
DELETE FROM lifeos_source_segment;
DELETE FROM lifeos_lead;
DELETE FROM lifeos_evidence;
DELETE FROM lifeos_place;
DELETE FROM lifeos_event;
DELETE FROM lifeos_person;
```

**只允许在"首次导入、此前 lifeos_* 为空"时使用**，且必须先导出快照。

### 10.3 KV 回滚

KV 是可重建的派生数据 → 回滚 D1 后**直接重建 KV**，不需要单独回滚。

---

## 十一、同步日志（可审计）

每次同步必须能回答："这次改了什么、为什么、结果如何"。

### 11.1 `lifeos_sync_run`

| 列 | 示例 |
|---|---|
| `run_id` | `RUN-20261101T083000Z` |
| `mode` | `full` / `incremental` / `dry_run` |
| `status` | `completed` / `partial` / `failed` / `rolled_back` |
| `stats_json` | `{"insert":749,"update":0,"skip":0,"conflict":0,"fail":0,"needs_review":12}` |
| `v4_snapshot_hash` | 所有实体 `content_hash` 排序后的总哈希（用于判断"V4 整体是否变过"） |

### 11.2 `lifeos_sync_item`

逐条记录，`action` 六种（与任务书要求一致）：

| action | 含义 |
|---|---|
| `insert` | 新增 |
| `update` | 更新 |
| `skip` | 未变化，跳过 |
| `conflict` | 冲突，未写入，待人工 |
| `fail` | 失败 |
| `needs_review` | 需人工确认（sync_level=2，`review_status='pending'`） |
| `blocked` | 硬阻断（解析失败 / 缺 ID / 缺来源 / 未分类），原因写入 `detail` |
| `tombstone` | 标记删除 |

---

## 十二、导入前校验清单（14 项，全部可机械判定）

| # | 检查 | 方法 | 不通过时 |
|---:|---|---|---|
| 1 | V4 记录总数统计 | `v4_audit.py` | 与上次比对，差异 > 10% 需人工确认 |
| 2 | 按实体类型统计 | 同上 | 同上 |
| 3 | D1 目标行数预估 | 映射字典第十一节 | 与实际插入数比对 |
| 4 | ID 重复检查 | 同一 ID 出现多次且内容不同 | 阻断，人工裁决 |
| 5 | 关联完整性 | 关系表两侧 ID 是否都存在 | 悬空的不导入，记 `unresolved_reference` |
| 6 | 来源引用完整性 | `source_ref` 指向的 SELF/EVD 是否存在 | 悬空标 `resolvable=0`，不阻断 |
| 7 | 不确定性标记完整性 | `date_precision` 为空、`date` 与 `date_hypothesis` 同时非空 | 阻断（V4 规范 §6 明令禁止） |
| 8 | 敏感数据筛查 | 正则扫身份证/银行卡/手机号/密码 | 命中则强制脱敏或转 `needs_review` |
| 9 | content_hash 去重 | 不同 ID 但哈希完全相同 | 提示（可能是真重复） |
| 10 | 同步批次记录 | 每批都有 `run_id` | 阻断 |
| 11 | 导入后数量核对 | `SELECT COUNT(*)` 与预估比对 | 差异 > 0 需解释 |
| 12 | 抽样内容核对 | 随机 5 条逐字段比对 V4 原文 | 任一不符则阻断 |
| 13 | 失败批次重试 | 重跑失败批，确认幂等 | — |
| 14 | 回滚可用性 | 快照文件存在且可解析 | 阻断 |

> **Phase 4.1 固化**：下列情形一律阻断，**不得因字段缺失或规则不明确而放行** ——
> 解析失败、缺稳定 ID、缺来源、未裁决冲突、路径未分类、`sensitive` 缺失且无法定级。
> 每条阻断记录必须写明原因，并保留在 `lifeos_sync_item` / `lifeos_document.exclusion_reason`。

### 12.1 硬阻断项（必须修好才能继续）

- #4 ID 重复且内容冲突
- #7 `date` 与 `date_hypothesis` 同时非空
- #8 敏感正则命中且未脱敏
- #12 抽样比对不符
- #14 无快照

---

## 十三、dry-run 与真实写入的区别（明确标记）

dry-run **只做**：读取、解析、映射、校验、统计、生成 SQL 文件（存本地，不执行）。

dry-run **不做**：任何 `d1 execute`、任何 KV 写、任何 V4 修改。

输出的每一条记录都带 `action`，未来真实写入时严格按此执行：

| action | 含义 | 首次全量预计 |
|---|---|---:|
| `insert` | 新增 | 749 |
| `update` | 更新 | 0 |
| `skip` | 跳过（无变化） | 0 |
| `conflict` | 冲突待裁决 | 0（首次无旧值） |
| `needs_review` | 需人工确认（sync_level=2，`review_status='pending'`） |
| `blocked` | 硬阻断（解析失败 / 缺 ID / 缺来源 / 未分类），原因写入 `detail` | 待统计，见 dry-run 报告 |
| `fail` | 失败 | 0 |

---

## 十四、与现有 Cloud 的兼容性

| 现有能力 | 是否受影响 | 说明 |
|---|---|---|
| `/health` | 否 | 不改 |
| REST `/api/records*` | 否 | 不动 `test_records` |
| MCP 4 个工具 | 否 | 不改契约 |
| `auth_clients` / `auth_credentials` | 否 | 不动 |
| `test_*` 表 | 否 | 不读写 |
| Phase 3C 的 23 项云端验收 | 否 | 全部依赖 `test_*` 与认证表，不受新表影响 |

**唯一需要后续决策的**：是否新增 MCP 只读工具（如 `lifeos_query_events`）让 AI 查真实档案。**本轮不设计、不实施**，等数据真正进 D1 之后再单独评估 —— 因为工具设计应由真实查询需求驱动，而不是先造工具。
