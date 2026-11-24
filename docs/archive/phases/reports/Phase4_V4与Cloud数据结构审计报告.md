# Phase 4 · V4 与 Cloud 数据结构审计报告

> 生成时间：2026-10-31
> 审计对象 A（本地权威库）：`C:\Users\13071\WorkBuddy AI\我的个人数据库\`（LifeOS V4 极简架构，2026-10-27）
> 审计对象 B（云端服务层）：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 审计方式：**只读**。脚本 `Phase4/tools/v4_audit.py` 遍历全部 `.md` 解析 frontmatter 与 ```yaml 块，**未写入、未修改、未移动 V4 任何文件**。
> 本轮**未上传任何真实数据**，云端 D1 结构与 Phase 3C 完全一致（未新增迁移）。

---

## 一、审计方法与口径

| 项 | 说明 |
|---|---|
| 扫描范围 | V4 根目录下全部 `.md`，跳过 `.workbuddy-ai/`、`99_系统与AI/历史归档/`、`99_系统与AI/云端接口/{bin,state}/` |
| 跳过原因 | 历史归档约 580 MB 是旧架构备份，非活动事实；`.workbuddy-ai` 是运行状态目录（规范 §9 明确不作证据） |
| 解析方式 | YAML frontmatter + 正文 ```yaml 代码块 + 正文 ID 引用三重提取 |
| 解析失败处理 | 2 个文件 frontmatter 不是严格 YAML → **降级逐行解析**（已成功取出 per_id 等字段），不丢弃 |
| 数字口径 | 所有数字来自脚本实际解析，**没有一项是估算或推测**；无法统计的项在第六节显式标注 |

**实际扫描结果：385 个 `.md` 文件，3,735,999 字节（约 3.56 MB）。**

> 与 `99_系统与AI/云端接口/README_云端接口.md` 记的「全库 650 MB / 1,616 文件」不冲突：那个数字含 PDF/CSV/图片与历史归档；本报告只统计**活动区 Markdown 正文**。

---

## 二、V4 真实目录结构

### 2.1 顶层（14 个目录 + 3 个根文件）

```
我的个人数据库/
├── 00_首页.md                     唯一入口
├── 我的原话Raw.md                  L-Raw 保险箱（只追加，181 KB）
├── 我的回忆录Clean.md              L-Clean 回忆录（47 KB）
├── 00_随手记录收件箱/              微信随手记录（5 个未整理文件）
├── 01_人生时间线/                  41 md（时间线 + EVT + 阶段）
├── 02_人物与关系/                  116 md（PER 42 + 派生 74）
├── 03_健康与运动/                  5 md
├── 04_财务与资产/                  23 md
├── 05_工作与项目/                  1 md
├── 06_成长与生活/                  5 md
├── 07_数字生活/                    56 md
├── 08_照片与回忆/                  2 md
├── 09_自我认识/                    14 md
├── 10_地点与轨迹/                  23 md（PLC 21 + 派生 2）
├── 90_待整理/                      30 md（候选 22 + 收件箱 2 + 碎片 5 + 1 索引）
├── 98_原始数据/                    17 md（EVD 11 + 源索引 3 + 副本 3）
└── 99_系统与AI/                    44 md（规范/状态/日志/结构化数据/云端接口）
```

### 2.2 三层正文（规范 §1，已实际落地）

| 层 | 文件 | 实测 |
|---|---|---|
| L-Raw 原话保险箱 | `我的原话Raw.md` | 181 KB，13 个日期段 + 29 个 `###` 主题段，**无 SELF ID 内联** |
| L-Clean 回忆录 | `我的回忆录Clean.md` | 47 KB，110 个标题 |
| 加工档案 | `01`–`10` | 385 个 md 中的绝大多数 |

### 2.3 ⚠️ 重要澄清：不存在"8 维度 × 4 层次"的数据库结构

历史讨论中的「8 个人生年代 × 8 个维度 × 4 个深度层次」是**访谈提纲的组织方式**，**不是 V4 的物理结构**。

V4 实际的物理组织是 **主题目录（01–10）+ 稳定 ID 实体（PER/EVT/PLC/EVD/LEAD/CON）**。本次审计**以实际文件与字段为准**，未沿用旧提法。

---

## 三、V4 实际实体类型与字段

### 3.1 有稳定 ID 的实体（L2 结构化事实）

| 实体 | ID 规则 | 实际数量 | 物理位置 | 存储形态 |
|---|---|---|---|---|
| **事件 EVT** | `EVT-YYYY-NNNN` / `EVT-UNK-NNNN` | **125** | `01_人生时间线/重要事件/` | 110 个正文 ```yaml 块 + 16 个独立 MD 档案（重叠 1 个） |
| **人物 PER** | `PER-NNNN` | **42** | `02_人物与关系/档案/` | 独立 MD + YAML frontmatter |
| **地点 PLC** | `PLC-NNNN` | **21** | `10_地点与轨迹/地点档案/` | 独立 MD + YAML frontmatter |
| **证据 EVD** | `EVD-YYYY-NNNN`（另有 3 个非规范 ID） | **14** | `98_原始数据/EVD-*.md`（11）+ `evidence.csv`（14 行） | 独立 MD（元信息薄）+ CSV（元信息全） |
| **线索 LEAD** | `LEAD-NNNN` | **23** | `99_系统与AI/结构化数据/leads.csv` | 纯 CSV，无 MD |
| **冲突 CON** | `CON-YYYY-NNN` | **0** | — | 规范已定义，**尚无一条实体记录**（冲突目前内嵌在 EVT 的 `contradictions` 字段） |
| **原话批次 SELF** | `SELF-YYYYMMDD-NNN` | 被引用，**未物理标注** | `我的原话Raw.md` | 仅作为 `source` 值出现，Raw 里**没有** SELF ID 标记 |
| **AI 分析 ANA** | `ANA-YYYYMMDD-NNN` | 未使用 | — | 规范预留 |

### 3.2 EVT 的真实字段（110 个 yaml 块的实际并集）

```yaml
event_id, legacy_id, legacy_refs, title, date, date_precision, date_text_original,
date_hypothesis, life_stage, age, location, people, category, source, provenance,
evidence, evidence_leads, physical_observation, confidence, confidence_note,
status, status_note, canonical_event_id, contradictions, conflict_record,
observation_proves, observation_cannot_prove, notes
```

关键实测分布：

| 字段 | 实测情况 |
|---|---|
| `status` | confirmed 112 / draft 7 / duplicate 3 / corrected 3 / disputed 1 |
| `date_precision` | **stage 60**、approximate 16、unknown 10、day 9、range 6、year 6、month 3 → **过半数事件只有"阶段"精度** |
| `confidence` | 两种形态并存：标量 `"C"`（24 条）与字段级对象 `{existence, date, location, people, causality}`（86 条） |
| `people` | 64/110 有值；`location` 79/110 有值 |
| `evidence` | 仅 17/110 有已取得证据 → 大量事件为 C 级本人记忆 |
| `evidence_leads` | 24/110 有待找线索 |
| `contradictions` | **17 个事件各带 1 条冲突记录**（`status: corrected` 的修正链就在里面） |
| `canonical_event_id` | 3 条（`EVT-UNK-0007/0008/0009` → 指向 `EVT-UNK-0003/0001/0002`，`status: duplicate`，**记录保留未删**） |
| `legacy_refs` | 83 条（指向 V1/V2 旧来源文件 + 旧 legacy_id，是跨版本溯源的关键） |

### 3.3 PER 的真实字段（42 个文件的出现频次）

```
per_id 42 | name 41 | aliases 41 | relation 41 | first_seen 41 | first_seen_event 41
events 41 | evidence 41 | confidence 41 | updated 42
node_only 29 | provenance 29 | sensitive 29 | evidence_leads 28
owner 22 | type 21 | version 21 | canonical_name 18 | disambiguation 18
status 17 | canonical_per_id 16
```

### 3.4 PLC 的真实字段（21 个文件全部具备）

```
type, plc_id, name, aliases, location, period, people, events, evidence,
current_status, updated
+ evidence_leads 18 | physical_observation 18 | spatial_memory 18
+ provenance 18 | confidence 18 | owner 18 | sensitive 18 | version 18
```

### 3.5 EVD 的真实字段

frontmatter 极薄：`type, title, evd_id, created, owner, sensitive, legacy_id, updated, version`。

**真正的证据元信息在 `evidence.csv`**（14 行 × 12 列）：

```
evd_id, type, title, date, date_precision, original_location,
derived_files, sha256, related_events, related_people, notes, created
```

另有一份 `98_原始数据/源索引/证据对应表.md`，逐条记录「原始资料 ↔ 分析结果 ↔ V3 正文」的对应关系与备份等级（L1/L2/L3）。**这是 V4 最完整的一条溯源链，映射时必须保留。**

---

## 四、V4 非实体层（派生 / 叙事 / 候选）

### 4.1 文件分类实测（22 类）

| 分类 | 文件数 | 字节 | sensitive=true |
|---|---:|---:|---:|
| 人物派生（主页/专题/总览） | 74 | 460.9 KB | 24 |
| 数字生活档案（07） | 56 | 657.5 KB | 14 |
| 系统文档（99） | 44 | 575.4 KB | 10 |
| PER 档案 | 42 | 160.0 KB | 24 |
| 待整理（候选/未确认） | 30 | 316.0 KB | 14 |
| 财务档案（04） | 23 | 316.3 KB | 22 |
| PLC 档案 | 21 | 43.4 KB | 1 |
| EVD / 源索引 | 17 | 167.5 KB | 10 |
| EVT 独立档案 | 16 | 56.0 KB | 0 |
| 自我认识（人格/决策/情绪/兴趣/性） | 14 | 79.9 KB | 4 |
| 时间线叙事 | 11 | 259.0 KB | 6 |
| EVT 容器（阶段/批次文件） | 10 | 166.5 KB | 9 |
| 健康档案（03） | 5 | 37.7 KB | 5 |
| 成长档案（06） | 5 | 12.0 KB | 0 |
| 收件箱（未整理） | 5 | 5.7 KB | 2 |
| 时间线索引/摘要 | 4 | 47.5 KB | 0 |
| 照片档案（08） | 2 | 7.0 KB | 0 |
| 地点派生（轨迹/总览） | 2 | 38.0 KB | 1 |
| 工作档案（05） | 1 | 8.6 KB | 0 |
| 根目录 Raw | 1 | 181.1 KB | 1 |
| 根目录 Clean | 1 | 47.2 KB | 1 |
| 根目录 首页 | 1 | 5.2 KB | 0 |
| **合计** | **385** | **3.56 MB** | **148** |

### 4.2 派生层与事实层的关系（防漂移，规范 §2.2）

| 层 | 实测内容 | 能否作为事实来源 |
|---|---|---|
| 事实权威 | EVT 档案 / PER 档案 / PLC 档案 / EVD 卡 | ✅ 是 |
| 摘要层（可重生成） | `人生总时间线.md`、`事件总表.md`、`人物总览.md`、30 份 `人物主页.md` | ❌ 落后时以事实为准 |
| 分析层（L4） | `09_自我认识/`（人格/决策/情绪/兴趣/性）、`07_数字生活/`、`04_财务与资产/财务分析/` | ❌ 是 AI 分析，须带 `confidence=F` 标记 |
| 候选层（未确认） | `90_待整理/候选事实/`（22 份）、`*_Candidate.md` | ❌ **不得升级为事实** |
| 原始层（L0/L1） | `98_原始数据/`、`我的原话Raw.md`、各类 PDF/ZIP/图片 | ✅ 证据，但不进 D1 正文 |

### 4.3 候选层实测

- `90_待整理/候选事实/`：**22 份**文件，其中 Gmail 系列最完整（36 个事件候选，自带"建议 ID `EVT-2015-0001`"这类**未采纳的建议编号**）
- `90_待整理/收件箱/`：2 份；`碎片与提问/`：5 份
- `00_随手记录收件箱/`：5 份未整理的微信随手记录

> ⚠️ **这是本轮审计最重要的发现之一**：候选层里出现大量 `EVT-*` 编号，但它们**不是已存在的事件**，只是"建议编号"。如果同步时按 ID 正则盲目导入，会凭空造出 36+ 个空事件。见 5.2 节。

---

## 五、V4 的结构性问题（不回避）

### 5.1 `事件总表.md` 自述 115，实际解析到 125

- `事件总表.md` 写「已分配 EVT 数 **115**」，并注明「已同步至 B6 批次」
- 实际从 yaml 块 + 独立档案解析出 **125 个唯一 event_id**
- 差值 10：后续 B4（健康）/ B5（补漏）/ B7（扫描文档）/ B9（Apple 账号）等批次继续新增，**总表的计数栏未同步更新**

**结论**：总表计数属**索引滞后**，不是数据错误。导入时**以事件实体为准，不读总表计数**；总表只作为"这份文件里出现过哪些 ID"的旁证。

### 5.2 40 个悬空 EVT 引用（候选编号被当成事实引用）

悬空统计（引用过但从未定义）：

| 类型 | 悬空数 | 主要来源 |
|---|---:|---|
| EVT | **40** | `90_待整理/候选事实/` 的"建议 ID"（如 `EVT-2015-0001`、`EVT-2016-0001~0005`、`EVT-2018-0001/0002/0004`） |
| EVD | 6 | 占位符 `EVD-NNNN`/`EVD-UNK`/`EVD-YYYY`，以及非规范 ID `EVD-征信`、`EVD-情书` |
| PER | 5 | 占位符 `PER-0000`、规范里的示例 `PER-0099`、未建档的 `PER-0043/0044/0045` |
| LEAD | 3 | `LEAD-0000` 占位、`LEAD-0009`、`LEAD-0029` |
| PLC | 1 | `PLC-0000` 占位 |
| CON | 1 | `CON-2026-001`（规范里举例，实体未建） |

**处理原则（写进同步设计）**：悬空引用**不创建实体**，只记录为 `unresolved_reference`，供日后核对。占位符（含 `NNNN`/`YYYY`/`0000`）直接跳过。

### 5.3 `sensitive` 标记缺失 180 / 385（47%）

| 状态 | 文件数 |
|---|---:|
| `sensitive: true` | 148 |
| `sensitive: false` | 57 |
| **无该字段** | **180** |

缺失分布（前几名）：人物派生 48、数字生活 39、系统文档 20、EVT 独立档案 **16/16 全部缺失**、PER 档案 13、待整理 13。

**影响**：不能只靠 `sensitive` 字段做上云边界，否则 180 个文件会被当成"未标记 = 不敏感"。必须**叠加目录级规则**（见第七节）。

### 5.4 2 个 PER 文件的 frontmatter 不是严格 YAML

`PER-0035_江河.md`、`PER-0036_徐菲.md`：`first_seen_event: "我是江河 18763372681"（来源…）` —— 引号外还有中文括号，YAML 解析报错。

**已用降级解析取到 `per_id`**，不影响同步；但**建议 V4 后续修正这两处引号**（属 V4 自身的格式修正，本轮不动）。

### 5.5 `SELF-*` 编号在 Raw 中没有物理锚点

- EVT 的 `source` 大量写成 `SELF-20261012-001`
- 但 `我的原话Raw.md` 里**一个 SELF 字样都没有**：只有 `## 2026-10-12` 日期段 + `### 〔主题〕` 段（29 个），且只有第 1 段写了"第 1 段"
- 13 个日期段中还有 `2026-10-13` 重复出现两次、`## 2026-10-18（导入 · …）` 这类带后缀的写法

**影响**：AI 拿到 `source: SELF-20261012-001` 时，**无法机械定位到 Raw 的哪一行**。

**最小修复建议（不在本轮执行）**：在 Raw 每个段落下加一行只增不改的锚点注释，如 `<!-- SELF-20261012-001 -->`，然后在 D1 的 `lifeos_source_segment` 里存 `anchor_line`。若不修，D1 仍可存 SELF 编号 + 日期 + 段序号，但 `resolvable` 标为 `false`。

### 5.6 `evidence.csv` 与 README 不一致（已核实）

`README_结构化数据说明.md` 说 evidence.csv 有 3 条记录；**实际 14 行**。README 属滞后说明，不影响数据。leads.csv 实际 23 行（README 说 8 条）。

### 5.7 CON（冲突记录）表建了规范但零实体

规范定义了 `CON-YYYY-NNN`，但全库 0 个 CON 文件；17 条冲突全部内嵌在 EVT 的 `contradictions` 字段里。

**映射决策**：D1 建 `lifeos_conflict` 表（保留规范位置），但**首轮导入时把 EVT 内嵌的 17 条 conflicts 拆成行写入**，不强行造 CON ID（`con_id` 留空，用 `(entity_type, entity_id, seq)` 定位）。

---

## 六、Cloud 端真实结构

### 6.1 已部署的 D1（7 张表，与 Phase 3C 一致）

| 表 | 性质 | 行数 | 说明 |
|---|---|---|---|
| `test_people` | 测试 | 3 | 虚构（林小明/陈小雨/周大海） |
| `test_events` | 测试 | ~331 | 虚构事件 |
| `test_records` | 测试 | 若干 | 统一模型 CRUD 测试 |
| `test_operations` | 测试 | 若干 | 幂等 + 补偿状态机 |
| `test_auth_log` | 系统 | — | 认证审计（只存 token 掩码） |
| `auth_clients` | **生产** | 3（admin-console / ai-readonly / 已吊销的 ai-acceptance） | 客户端身份 + 角色 |
| `auth_credentials` | **生产** | 对应 | 凭证哈希（SHA-256），支持轮换/吊销 |

### 6.2 关键判定：`test_*` 不能承担正式 LifeOS 模型

| 理由 | 说明 |
|---|---|
| 结构完全不同 | `test_records` 只有 `id/name/note` 三字段，无日期精度、无置信度、无来源、无冲突 |
| 语义冲突 | `test_people` 是 `INTEGER AUTOINCREMENT` 主键，而 PER 是 `PER-NNNN` 文本 ID |
| 测试会被清空 | `schema.sql` 里有 `DROP TABLE test_people`，测试脚本会 DELETE |
| 混用会污染验收 | Phase 3C 的 23 项云端验收依赖这些表的现有数据 |

**结论：正式模型必须通过新 migration（0006+）建立 `lifeos_*` 表，`test_*` 原样保留继续做测试与验收。**

### 6.3 现有 API 与 MCP 能力（本轮不改契约）

| 类型 | 端点 | 权限 |
|---|---|---|
| REST | `/health`（公开） | — |
| REST | `/api/whoami`、`/api/records*`、`/api/test-people*`、`/api/kv/*`、`/api/r2/*` | read / write / admin 按方法 |
| REST | `/api/admin/clients*`、`/api/admin/stats`、`/api/admin/auth-log` | admin |
| MCP | `initialize`、`tools/list`、`tools/call`、`server/discover`、`ping` | Bearer |
| MCP 工具 | `lifeos_health`、`lifeos_search_test`、`lifeos_get_test_record`、`lifeos_create_test_record` | read / write |

### 6.4 KV 当前用法

| key 前缀 | 用途 |
|---|---|
| `phase2d:test:` | 早期测试键 |
| `phase2e:record:` | 统一模型记录投影（当前 KV 的实际角色：**记录缓存**） |

**现状**：KV 目前是 `test_records` 的投影缓存，**尚无任何 LifeOS 语义的 key**。Phase 4 要设计的 `profile:core` 等 key 全部是新增。

### 6.5 幂等机制（可直接复用）

`test_operations` 已实现：`operation_id` 主键 + `status`（committed/compensating/needs_manual）+ 三存储状态列 + 重复提交返回 `idempotent: true`。

**Phase 4 复用它，但不写进 `test_operations`**（避免与测试数据混淆），而是建同构的 `lifeos_sync_item`。

---

## 七、V4 ↔ Cloud 差异总表

| 维度 | V4 | Cloud（现状） | 差距 |
|---|---|---|---|
| 数据形态 | Markdown + YAML frontmatter + 表格 | SQLite（D1） | 需 ETL 抽取 |
| ID | `PER/EVT/PLC/EVD/LEAD/CON/SELF` | 仅 `test_records.id`（任意字符串） | 需建正式表 |
| 日期 | `date` + `date_precision` 八档 + `date_text_original` + `date_hypothesis` | 无 | 需完整保留四件套 |
| 置信度 | 标量 + 字段级对象两种形态 | 无 | 需双列（`confidence` + `confidence_json`） |
| 冲突 | EVT.contradictions 内嵌（17 条） | 无 | 需 `lifeos_conflict` 表 |
| 来源 | `source` / `provenance` / `evidence` / `evidence_leads` / `legacy_refs` / `v4_path` | 无 | 需统一来源模型 |
| 敏感度 | `sensitive: true/false`（47% 缺失） | 无 | 需三级分类 + 目录级兜底 |
| 叙事文档 | 253 份 | 无 | 需 `lifeos_document` |
| 候选 | 22 份 + 36 个建议编号 | 无 | 需 `lifeos_candidate`，**不得进事件表** |
| KV | 无 | 仅测试投影 | 需全新 AI context 层 |

---

## 八、审计结论（回答任务书第二节 10 问）

| # | 问题 | 答案 |
|---|---|---|
| 1 | V4 实际目录结构？ | 主题目录 `01`–`10` + `00/90/98/99` + 根目录三件套（Raw/Clean/首页），见 2.1 |
| 2 | 现有实体类型？ | EVT / PER / PLC / EVD / LEAD / CON（空）/ SELF（逻辑）/ ANA（未用），见 3.1 |
| 3 | 每种实体实际字段？ | 见 3.2–3.5，全部来自实际解析 |
| 4 | ID 命名规则？ | `EVT-YYYY-NNNN`、`PER-NNNN`、`PLC-NNNN`、`EVD-YYYY-NNNN`、`LEAD-NNNN`、`CON-YYYY-NNN`、`SELF-YYYYMMDD-NNN`；**永不重编号、不回收** |
| 5 | 人物/事件/关系/地点如何关联？ | 事件 ↔ 人物/地点是**事件侧 `people`/`location` + 地点侧 `people`/`events` 双向声明**；人物侧另有 `events`。关系性质写在 `relation` 与 `人物主页` 正文里，**没有独立的关系实体** |
| 6 | 时间线如何记录？ | 三层：`人生总时间线.md`（年度仪表盘，摘要）→ `阶段与年度/`（叙述）→ `重要事件/`（EVT 事实）。另有 4 份 `数据提取时间线/`（微信/足迹/考试/Apple 账号） |
| 7 | 来源证据如何追溯？ | `source`（SELF/EVD/路径）+ `provenance`（来源类型）+ `evidence`（EVD）+ `evidence_leads`（LEAD）+ `legacy_refs`（旧版本）+ `v4_path`（文件路径）+ `证据对应表.md`（三方对应 + 备份等级） |
| 8 | 不确定性/冲突/待确认如何表达？ | `date_precision` 八档 + `date_text_original` + `date_hypothesis`；`confidence` 字段级；`status`（draft/disputed/corrected/duplicate）；`contradictions`（旧说法/新说法/来源）；`90_待整理/候选事实`（候选层） |
| 9 | 是否有重复记录/不同版本/特殊格式？ | 有。3 条 `status: duplicate`（保留未删，`canonical_event_id` 指向）；1 个 event 同时有 yaml 块与独立档案（`EVT-2001-0003`）；2 个 PER frontmatter 非严格 YAML；Raw 有重复日期段与带后缀日期段 |
| 10 | 哪些是完整档案、哪些是索引/摘要/派生？ | 见 4.2 五层表。事实权威 = EVT/PER/PLC/EVD；摘要 = 总表/总览/人物主页；分析 = 09 与 07；候选 = 90；原始 = 98 与 Raw |

---

## 九、Cloud 是否需要新增正式业务表

**需要，且只新增 `lifeos_*` 表，不动 `test_*` 与 `auth_*`。**

预计 migration：`0006_phase4_lifeos_core.sql`（正式实体 + 关系）、`0007_phase4_lifeos_ops.sql`（同步日志/候选/KV 快照）。

具体表结构见《Phase4_正式数据映射字典.md》第七节。

---

## 十、本轮未做的事（明确边界）

| 未做 | 原因 |
|---|---|
| 未写任何 D1 migration | 任务书禁止修改云端结构，本轮只出方案 |
| 未上传任何 V4 数据 | 任务书禁止 |
| 未修改 V4 任何文件 | 只读审计 |
| 未修正 V4 的 2 处 YAML、SELF 锚点、sensitive 缺失 | 属 V4 自身变更，需单独授权 |
| 未执行真实同步 | 等本人确认 |
