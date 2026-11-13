# Phase 4 · 正式数据映射字典（V4 → Cloud D1）

> 生成时间：2026-10-31
> 依据：《Phase4_V4与Cloud数据结构审计报告.md》实测结果
> 性质：**方案**。本轮不执行任何 D1 结构变更、不上传任何数据。
> 配套：《Phase4_全量与增量同步设计.md》《Phase4_KV_AIContext设计.md》

---

## 一、总则（先定规则，再定表）

### 1.1 五条硬规则

1. **稳定 ID 直接沿用 V4**：`PER-NNNN` / `EVT-YYYY-NNNN` / `PLC-NNNN` / `EVD-*` / `LEAD-NNNN` 原样作主键，**不生成新 ID、不重编号**。V4 已声明"ID 永不复用"，Cloud 必须遵守同一条。
2. **不为省表把内容塞进一个 JSON 字段**：实体主属性一律独立列；只有"天然多值且不需要单独查询"的才用 JSON（`aliases`、`people` 数组、`legacy_refs`、字段级 `confidence`）。
3. **不为规范化过度拆表**：V4 里没有独立实体的领域（教育、工作、财务、健康、阅读、兴趣）**不新建表**，用「事件 + 地点 + 文档」组合表达（见第六节）。
4. **来源与不确定性是一等公民**：每条实体记录都带 `v4_path` / `content_hash` / `sync_level` / `confidence`，冲突单独成行。
5. **D1 只增不改语义**：同步只做 `insert` / `update`（更新的是投影，不是事实）；V4 才是事实源。D1 里任何"看起来像新事实"的字段都不允许出现。

### 1.2 三层公共字段（所有实体表都有）

| 字段 | 作用 | 为什么必须有 |
|---|---|---|
| `v4_path` | V4 相对路径 | 从 Cloud 一条记录回到原始档案文件 |
| `v4_anchor` | 文件内定位（行号或 yaml 块序号） | yaml 块事件必须能定位到容器文件里的第几块 |
| `content_hash` | 实体归一化内容的 SHA-256 | 增量同步只比对哈希，不重读全文 |
| `v4_updated` | V4 frontmatter 的 `updated` | 快速判断是否需要重算 |
| `sync_level` | 0/1/2/3 上云分级（见第七节） | 与 `sensitive` 解耦，`sensitive` 缺失时用它兜底 |
| `sensitive` | V4 原值（0/1，缺失时按目录规则推断） | 保留原意，同时补全缺失 |
| `created_at` / `updated_at` | **Cloud 侧**写入时间 | 与 V4 的 `created/updated` 区分开 |
| `deleted_at` | 软删除时间 | V4 归档 ≠ Cloud 删除 |

> ⚠️ 关键区分：V4 的 `created`/`updated` 是**档案时间**，Cloud 的 `created_at`/`updated_at` 是**同步时间**。两者不能混用，否则无法判断"这条是 V4 改的，还是 Cloud 自己改的"。

### 1.3 上云分级（`sync_level`）

> ⚠️ **本节已被 `Phase4.1_同步规则.md` 取代并细化。** 下表保留为速览；冲突时以 Phase 4.1 为准。

| 级别 | 含义 | 处理 |
|---|---|---|
| 0 | 可直接同步 | 原样入库，可写正文 |
| 1 | 可同步，需字段级脱敏 | 脱敏后入库，可写正文 |
| 2 | 未审核不得同步 | 进人工审核队列（`review_status='pending'`），不写入 |
| 3 | 排除 | 只登记路径与哈希 + 排除原因，正文不入库 |

定级为 `max(目录规则, sensitive 字段, 内容命中)`，**只升不降**；`sensitive` 缺失时不得判 0 级；路径未分类时默认 2 级。

---

## 二、实体映射总表

| # | V4 实体 | V4 数量 | D1 目标表 | 同步方式 | sync_level 默认 |
|---:|---|---:|---|---|---|
| 1 | 人物 PER | 42 | `lifeos_person` | 全量 + 增量 | 1（家人/亲密关系为 2） |
| 2 | 事件 EVT | 125 | `lifeos_event` | 全量 + 增量 | 1（含性/健康/财务为 2） |
| 3 | 地点 PLC | 21 | `lifeos_place` | 全量 + 增量 | 1 |
| 4 | 证据 EVD | 14 | `lifeos_evidence` | 全量 + 增量 | 1（含证件号为 1 脱敏） |
| 5 | 线索 LEAD | 23 | `lifeos_lead` | 全量 + 增量 | 0 |
| 6 | 冲突（EVT 内嵌） | 17 | `lifeos_conflict` | 全量 + 增量 | 1 |
| 7 | 事件↔人物 | 119 对 | `lifeos_event_person` | 全量重建 | 跟随两侧 |
| 8 | 事件↔地点 | 94 对 | `lifeos_event_place` | 全量重建 | 跟随两侧 |
| 9 | 地点↔人物 | 26 对 | `lifeos_place_person` | 全量重建 | 跟随两侧 |
| 10 | 叙事/分析文档 | 253 | `lifeos_document` | 全量 + 增量 | 按目录（见 7.2） |
| 11 | 原话批次 SELF | 29 段 | `lifeos_source_segment` | 全量重建 | 3（只存索引，不存原文） |
| 12 | 同步清单 | — | `lifeos_manifest` | 系统维护 | — |
| 13 | 同步日志 | — | `lifeos_sync_run` / `lifeos_sync_item` | 系统维护 | — |
| 14 | KV 派生快照 | — | `lifeos_kv_snapshot` | 系统维护 | — |

---

## 三、实体 1 · 人物（PER → `lifeos_person`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `02_人物与关系/档案/PER-NNNN_*.md` |
| V4 实体 | 人物（canonical 人物档案） |
| V4 ID | `PER-NNNN`（4 位，全局唯一，永不重编号） |
| D1 目标表 | `lifeos_person` |
| 关联关系 | 与 `lifeos_event` 通过 `lifeos_event_person`；与 `lifeos_place` 通过 `lifeos_place_person`；`canonical_per_id` 自关联（合并/重复） |
| 来源追溯 | `v4_path` + `provenance` + `evidence`/`evidence_leads`（存 JSON）+ `confidence` |
| 同步方式 | 首次全量 42 行；之后按 `content_hash` 增量 |
| 风险 | ① 2 个文件 frontmatter 非严格 YAML（PER-0035/0036）；② `sensitive` 13 个缺失；③ 人物主页（30 份）与 PER 是两套内容，不能混写 |

### 3.1 字段映射

| V4 字段 | D1 列 | 类型 | 说明 |
|---|---|---|---|
| `per_id` | `per_id` | TEXT PK | 主键 |
| `canonical_name`（18 个有）/ `name`（41 个有） | `canonical_name` | TEXT NOT NULL | 优先 `canonical_name`，缺失回退 `name` |
| `name` | `display_name` | TEXT | 显示名（多数与 canonical 相同） |
| `aliases` | `aliases_json` | TEXT | JSON 数组，如 `["道路","道璐"]` |
| `relation` | `relation` | TEXT | 关系描述原文 |
| （来自 `人物总览.md` 的分组） | `relation_group` | TEXT | 家人与亲属/朋友与同学/恋爱与亲密关系/工作关系/其他人物 |
| `first_seen` | `first_seen` | TEXT | 原文（可能是"小学"这类非日期） |
| `first_seen_event` | `first_seen_event` | TEXT | 可能是事件 ID，也可能是描述句 |
| `events` | → `lifeos_event_person.origin='person_declared'` | — | 不存本表 |
| `evidence` / `evidence_leads` | `evidence_json` / `evidence_leads_json` | TEXT | JSON 数组 |
| `node_only` | `node_only` | INTEGER | 0/1 |
| `disambiguation` | `disambiguation` | TEXT | 易混说明 |
| `status` | `status` | TEXT | active/merged/duplicate |
| `canonical_per_id` | `canonical_per_id` | TEXT | 合并指向 |
| `provenance` | `provenance` | TEXT | 来源类型 |
| `confidence` | `confidence` + `confidence_json` | TEXT | 标量进前者，对象进后者 |
| `sensitive` | `sensitive` + `sync_level` | INTEGER | 缺失时按目录/关系推断 |
| `version` | `v4_version` | TEXT | 保留 V4 版本号 |
| `updated` | `v4_updated` | TEXT | |
| 正文 | `body_md` | TEXT | 档案正文（`sync_level<=1` 时入库） |

---

## 四、实体 2 · 事件（EVT → `lifeos_event`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `01_人生时间线/重要事件/*.md`（110 个正文 yaml 块 + 16 个独立档案） |
| V4 实体 | 事件（人生事实的最小单元） |
| V4 ID | `EVT-YYYY-NNNN` / `EVT-UNK-NNNN` |
| D1 目标表 | `lifeos_event` |
| 关联关系 | `people` → `lifeos_event_person`；`location` → `lifeos_event_place`；`contradictions` → `lifeos_conflict`；`evidence` → `lifeos_evidence`（软关联，不建外键） |
| 来源追溯 | `v4_path` + `v4_anchor`（yaml 块序号）+ `source`（SELF/EVD）+ `provenance` + `legacy_refs` |
| 同步方式 | 首次全量 125 行；之后增量 |
| 风险 | ① 同一 event 可能既有 yaml 块又有独立档案（`EVT-2001-0003`）→ **独立档案优先**，yaml 块作补充；② 3 条 `status: duplicate` 必须保留不删；③ 40 个悬空 EVT 引用不得导入 |

### 4.1 字段映射

| V4 字段 | D1 列 | 类型 | 说明 |
|---|---|---|---|
| `event_id` | `event_id` | TEXT PK | |
| `title` | `title` | TEXT NOT NULL | |
| `date` | `date` | TEXT | 只写有依据的值；可为空 |
| `date_precision` | `date_precision` | TEXT | 8 档：exact/day/month/year/range/approximate/stage/unknown |
| `date_text_original` | `date_text_original` | TEXT | 本人原始时间措辞，只增不改 |
| `date_hypothesis` | `date_hypothesis` | TEXT | AI 推断值（与 `date` 互斥，规范 §6） |
| `life_stage` | `life_stage` | TEXT | `date_precision=stage` 时必填 |
| `age` | `age` | INTEGER | |
| `category` | `category` | TEXT | 自由文本（实测 20+ 值），**不做枚举约束** |
| `notes` | `notes` | TEXT | |
| `status` | `status` | TEXT | confirmed/draft/corrected/disputed/duplicate |
| `status_note` | `status_note` | TEXT | |
| `canonical_event_id` | `canonical_event_id` | TEXT | duplicate 指向 canonical |
| `provenance` | `provenance` | TEXT | |
| `confidence` | `confidence` + `confidence_json` | TEXT | **双形态必须都支持**：标量 24 条 / 对象 86 条 |
| `confidence_note` | `confidence_note` | TEXT | |
| `physical_observation` | `physical_observation` | TEXT | |
| `observation_proves` / `observation_cannot_prove` | 同名两列 | TEXT | **证据只证明它证明的范围**（规范 §5） |
| `source` | `source_ref` | TEXT | SELF-* 或 EVD-* |
| `legacy_id` / `legacy_refs` | `legacy_id` / `legacy_refs_json` | TEXT | 旧版本溯源 |
| `people` | → `lifeos_event_person` | — | |
| `location` | → `lifeos_event_place` | — | |
| `evidence` / `evidence_leads` | `evidence_json` / `evidence_leads_json` | TEXT | |
| `contradictions` | → `lifeos_conflict` | — | 17 条各拆 1 行 |
| — | `v4_path` / `v4_anchor` | TEXT | 定位 |
| 独立档案正文 | `body_md` | TEXT | 仅 16 个独立档案有 |

### 4.2 特殊处理：独立档案 vs yaml 块

| 情形 | 处理 |
|---|---|
| 只有 yaml 块（110 条中的 109 条） | `v4_path` = 容器文件，`v4_anchor` = `yaml_block#N`，`body_md` 为空 |
| 只有独立档案（16 条中的 15 条） | `v4_path` = 档案文件，`v4_anchor` = `frontmatter`，`body_md` = 正文 |
| 两者都有（`EVT-2001-0003`） | **以独立档案为准**，yaml 块作为 `secondary_source` 记入 `legacy_refs_json`；两处内容若不一致 → 写一条 `lifeos_conflict` |

---

## 五、实体 3–6 · 地点 / 证据 / 线索 / 冲突

### 5.1 地点（PLC → `lifeos_place`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `10_地点与轨迹/地点档案/PLC-NNNN_*.md`（21 个） |
| V4 ID | `PLC-NNNN` |
| D1 目标表 | `lifeos_place` |
| 关联 | `people` → `lifeos_place_person`；`events` → `lifeos_event_place`（origin=`place_declared`） |
| 同步 | 全量 21 行 + 增量 |
| 风险 | ⚠️ **PLC frontmatter 有重复 key `type`**（`type: 地点` 与 `type: 居住`），PyYAML 取后者，导致**文档类型被地点类型覆盖**。映射时必须区分：`doc_type='地点'`（常量）+ `place_type`（取 YAML 实际值） |

| V4 字段 | D1 列 | 说明 |
|---|---|---|
| `plc_id` | `plc_id` PK | |
| `name` | `name` | |
| `aliases` | `aliases_json` | |
| `location` | `location` | 行政区/地址（可能是"北京市海淀区（阜石路 67 号）"） |
| `type`（实际值） | `place_type` | 居住/学校/… |
| `period` | `period` | 原文，如"约 1995-2008" |
| `current_status` | `current_status` | 现状（如"2025-07 完成腾退"） |
| `spatial_memory` | `spatial_memory` | 空间记忆长文本 |
| `physical_observation` | `physical_observation` | |
| `provenance` / `confidence` | 同名 + `confidence_json` | |
| `sensitive` | `sensitive` + `sync_level` | |

### 5.2 证据（EVD → `lifeos_evidence`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `98_原始数据/EVD-*.md`（11）+ `99_系统与AI/结构化数据/evidence.csv`（14 行）**合并** |
| V4 ID | `EVD-YYYY-NNNN`（11 个）+ 3 个非规范 ID（`EVD-身份证信息`、`EVD-体检报告`、`EVD-眼科验光单`） |
| D1 目标表 | `lifeos_evidence` |
| 关联 | `related_events` / `related_people` 存 JSON；不建外键（V4 里也是文本） |
| 同步 | 全量 14 行 + 增量 |
| 风险 | ① frontmatter 极薄，**真正的元信息在 CSV**，必须按 `evd_id` 合并；② `original_location` 含本机绝对路径 → 需脱敏；③ `EVD-身份证信息` 的 title 里**直接含身份证号** → 必须掩码 |

| V4 字段 | 来源 | D1 列 | 脱敏 |
|---|---|---|---|
| `evd_id` | MD/CSV | `evd_id` PK | — |
| `title` | MD/CSV | `title` | **档 1：正则掩码身份证号/手机号** |
| `type` | CSV | `evidence_type` | — |
| `date` / `date_precision` | CSV | 同名 | — |
| `original_location` | CSV | `original_location` | **档 1：只保留 `…/目录名/`，去掉用户名与盘符** |
| `derived_files` | CSV | `derived_files` | — |
| `sha256` | CSV | `sha256` | — |
| 备份等级（来自 `证据对应表.md`） | 正文表格 | `backup_level` | — |
| `related_events` / `related_people` | CSV | `related_events_json` / `related_people_json` | — |
| `notes` | CSV | `notes` | — |
| `sensitive` | MD | `sensitive` + `sync_level` | — |

> **不上传的东西**：`original_location` 指向的**原始文件本身**（Apple Health 1.9 GB、微信 485 MB、Google Takeout 8.5 GB、PDF/ZIP/图片）**一律不上传**。D1 只保留"在哪、多大、哈希多少、有没有备份"。

### 5.3 线索（LEAD → `lifeos_lead`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `99_系统与AI/结构化数据/leads.csv`（23 行），无 MD |
| D1 目标表 | `lifeos_lead` |
| 字段 | `lead_id`, `related_entity`（原 `related_event`，可为 `PLC-0001 / EVT-2003-0001` 这种复合值 → 拆首个 ID + 原文保留）, `possible_source`, `description`, `priority`, `status`, `created` |
| 同步 | 全量 23 行 |
| 风险 | `related_event` 有复合值；`priority` 是中文（高/中）；`status` 是英文（not_searched）→ **两种都保留原文，不做枚举约束** |

### 5.4 冲突（EVT.contradictions → `lifeos_conflict`）

| 项目 | 说明 |
|---|---|
| V4 来源 | 17 个 EVT 的 `contradictions` 字段（每个 1 条） |
| V4 ID | 无独立 CON ID（规范预留 `CON-YYYY-NNN`，实际 0 个） |
| D1 目标表 | `lifeos_conflict` |
| 主键 | `conflict_key = entity_type:entity_id:seq`（如 `event:EVT-2008-0001:1`） |
| 字段 | `con_id`（可空）、`entity_type`、`entity_id`、`seq`、`previous_claim`、`current_claim`、`correction_source`、`resolution_status`（默认 `open`）、`note`、`v4_path` |
| 同步 | 全量 17 行 |
| 风险 | **绝对不允许**同步时"选一个版本"：两个 claim 都要入库，`resolution_status` 保持 `open` 除非 V4 明确写了结论 |

---

## 六、实体 7–9 · 关系表（只建三个，不多不少）

### 6.1 为什么只建三个

V4 的关系是**双向声明**的：EVT 写 `people`/`location`，PLC 写 `people`/`events`，PER 写 `events`。

如果按"声明方向"建 5 张表（event_person / event_place / place_event / place_person / person_event），会出现同一对关系存 2 行、更新时两边不同步的问题。

**方案：按"关系对"建表，用 `origin` 列记录是谁声明的。**

| 表 | 主键 | 实测行数 | origin 取值 |
|---|---|---:|---|
| `lifeos_event_person` | `(event_id, per_id)` | **119** | event_declared / person_declared / both |
| `lifeos_event_place` | `(event_id, plc_id)` | **94** | event_declared / place_declared / both |
| `lifeos_place_person` | `(plc_id, per_id)` | **26** | place_declared / both |

合并规则：两个方向都声明 → 一行，`origin='both'`；只一侧声明 → 一行，`origin` 记明方向。**行数从 121+16=137 降到 119，且不丢信息。**

### 6.2 关系字段

| 列 | 说明 |
|---|---|
| `event_id` / `per_id` / `plc_id` | 双方 ID |
| `origin` | 声明方向 |
| `role` | 可选：事件中的角色（V4 目前写在正文表格里，**首轮不抽取**，留空） |
| `confidence` | 关系可信度（首轮留空，V4 未在关系层标注） |
| `source_ref` | 来自哪个文件 |

> ⚠️ **不建独立"关系实体表"**：V4 的关系性质（`relation` 文本）已经在 PER 上；恋爱/亲密关系线的深度内容在 `02_人物与关系/关系专题/` 的 10 份叙事里 → 归 `lifeos_document`。**凭空造一个 `lifeos_relationship` 表会与 PER.relation 打架。**

---

## 七、实体 10 · 文档（叙事 / 分析 / 摘要 → `lifeos_document`）

| 项目 | 说明 |
|---|---|
| V4 来源 | 253 份非实体 Markdown（385 个 md − 42 个排除 − 90 个实体源文件） |
| V4 ID | **无 ID** → 用 `DOC-` + `sha1(相对路径)[:12]` 派生稳定键 |
| D1 目标表 | `lifeos_document` |
| 关联 | `entity_type`/`entity_id` 可空：人物主页 → 指向 PER；地点报告 → 指向 PLC |
| 同步 | 全量 253 行 + 增量（按 sha256） |
| 风险 | ① 路径即身份，**V4 归档改名会导致 doc_id 变化**（→ 用 sha256 匹配做"改名识别"，见同步设计 §5.4）；② 正文体积 3.56 MB 中约 2.4 MB 进 D1，其余排除 |

### 7.1 字段

| 列 | 说明 |
|---|---|
| `doc_id` | `DOC-<sha1(path)[:12]>` |
| `path` | V4 相对路径（UNIQUE） |
| `category` | 审计报告的 22 类之一 |
| `doc_type` | V4 frontmatter 的 `type`（很多为空） |
| `title` | 首个 H1 或 frontmatter `title` |
| `adoption_status` | `fact` / `analysis` / `candidate`（候选层文件用这个标记，**不另建候选表**） |
| `sensitive` / `sync_level` | 见 7.2 |
| `bytes` / `sha256` | 完整性 |
| `body_md` | 正文（`sync_level<=1` 时写入；2 级待审；3 级为空） |
| `body_included` | 0/1，明确"有没有正文" |
| `entity_type` / `entity_id` | 可选归属 |

### 7.2 文档的 sync_level 规则（目录参与定级，但不是唯一依据）

> ⚠️ **`body_md` 的写入条件已固化**：0 级可写、1 级脱敏后可写、2/3 级**不得写正文**。
> 判定依据是**对象的实际等级**，不是所在目录。详见 `Phase4.1_同步规则.md` 第三节。

| 目录 / 文件 | sync_level | 理由 |
|---|---|---|
| `00_首页.md`、`99_系统与AI/规范.md` | 0 | 导航与规则，本身不敏感 |
| `01_人生时间线/`（叙事 + 阶段 + 索引） | 1 | 人生事实叙述 |
| `02_人物与关系/`（人物主页、关系专题、总览、异性交往登记册） | **1（人物主页/总览）/ 2（异性交往登记册、恋爱与亲密关系专题）** | 后者含性维度与第三方隐私 |
| `03_健康与运动/` | **2** | 医疗信息，需本人确认 |
| `04_财务与资产/` | **2** | 账户、金额、征信 |
| `05_工作与项目/`、`06_成长与生活/` | 1 | |
| `07_数字生活/` | 1（其中 `微信/`、`知乎收藏/` 的原文摘要为 2） | 数字痕迹分析 |
| `08_照片与回忆/` | 1 | 只有元数据摘要，无图片 |
| `09_自我认识/` | **1（性格/决策/情绪/兴趣/关系模式）/ 2（性与亲密偏好、命理）** | 后者极敏感 |
| `10_地点与轨迹/` | 1 | |
| `90_待整理/` | **2** | 未确认候选，避免被 AI 当事实引用 |
| `99_系统与AI/状态.md`、`变更日志.md` | 1 / 3 | 日志 67 KB 无查询价值 → 3 |
| `我的回忆录Clean.md` | **2** | 含第三方隐私与性内容，需本人确认 |
| `我的原话Raw.md` | **3** | **只存 `lifeos_source_segment` 索引，原文不入库** |

> **为什么不直接沿用 `sensitive` 字段**：实测 180/385 文件缺失该字段（含全部 16 个 EVT 独立档案）。只靠字段会让 47% 的文件默认"不敏感"。**目录规则优先，`sensitive:true` 作为升档信号（取两者更严）。**

---

## 八、实体 11 · 原话片段索引（SELF → `lifeos_source_segment`）

| 项目 | 说明 |
|---|---|
| V4 来源 | `我的原话Raw.md`（181 KB，13 个日期段 + 29 个 `###` 段） |
| V4 ID | `SELF-YYYYMMDD-NNN`（**仅在 EVT.source 中被引用，Raw 里没有物理标注**） |
| D1 目标表 | `lifeos_source_segment` |
| 同步 | 全量重建 29 行；**原文不入库** |
| 风险 | `resolvable` 目前只能为 0（见审计 5.5）；日期段有重复（`2026-10-13` 出现两次） |

| 列 | 说明 |
|---|---|
| `self_id` | `SELF-<日期>-<序号>`，序号按该日期下 `###` 出现顺序 |
| `raw_date` | 所属 `## YYYY-MM-DD`（保留原后缀，如 `2026-10-18（续 · 自我修正）`） |
| `segment_ordinal` | 该日期下第几段 |
| `heading` | 段落标题原文（如 `〔竹笛详述〕`） |
| `anchor_line` | 在 Raw 中的起始行号（可定位） |
| `resolvable` | 0 = 无法与引用方精确对齐（当前全部为 0） |
| `char_count` | 段字符数（**不含内容**） |
| `content_hash` | 段内容 SHA-256（可验证"这段没被改过"，但读不到内容） |

> **这就是"不上传原文也能追溯来源"的实现方式**：AI 拿到 `EVT-2008-0001` 时能看到 `source_ref='SELF-20261012-001'`，D1 里能查到"这是 2026-10-12 第 1 段，标题〔童年开场〕，在第 23 行，共 N 字，哈希 xxx"，但**看不到原话内容**。要看原文必须回本地。

---

## 九、不建表的领域（明确决策 + 理由）

| 领域 | V4 实际形态 | 决策 | 理由 |
|---|---|---|---|
| **教育经历** | `06_成长与生活/教育经历.md`（叙事 + 时间线），无 EDU 实体、无 ID | **不建 `lifeos_education`** | V4 没有该实体。教育事实已由 `EVT(category=教育)` + `PLC(学校)` + 文档三路覆盖。**凭空建表会造出第二套事实源** |
| **工作经历** | `05_工作与项目/工作与项目总览.md`，无 WKG 实体 | 不建表 | 同上；工作事件已在 EVT（`category=职业`） |
| **财务重要信息** | `04_财务与资产/` 23 份分析报告 + `EVT(category=经济)` | 不建表（文档 + 事件覆盖） | 原始流水 24,595 条**留在本地**；D1 只存结论性分析（sync_level=2） |
| **健康摘要** | `03_健康与运动/` 5 份 + `EVT(category=健康)` | 不建表（文档 + 事件覆盖） | Apple Health 1.9 GB 原始数据不上云；体检结论在文档里 |
| **运动记录** | Apple Health 原始 369 万条 | **永不进 D1** | 原始大数据，本地保存 |
| **阅读记录** | `07_数字生活/知乎收藏/`（收藏行为，非阅读） | 不建表（文档 + `adoption_status=analysis`） | V4 明确"收藏行为不推断信念/性格"，不是事实实体 |
| **兴趣偏好** | `09_自我认识/兴趣与偏好/`、`06_成长与生活/兴趣与爱好.md` | 不建表（文档） | 分析层，L4 |
| **知识** | `07_数字生活/知乎收藏/知识卡片/` | 不建表（文档） | 外部知识 ≠ 个人事实 |
| **人格模型 / 决策模式** | `09_自我认识/` 14 份 | 不建表（文档）→ **KV 派生** | 是 L4 分析产物，适合进 KV 的 `profile:core`，不适合当实体行 |
| **来源与证据** | EVD + evidence.csv + 证据对应表 | **建表**（见 5.2） | 有稳定 ID，是事实层 |
| **待确认事项** | `90_待整理/` 30 份 + LEAD 23 条 | LEAD 建表；其余 → `lifeos_document(adoption_status='candidate')` | 候选未结构化，不硬拆 |
| **冲突记录** | EVT.contradictions | **建表**（见 5.4） | 有明确结构 |

---

## 十、D1 建表草案（migration 0006 / 0007）

> **本轮不执行。** 以下 SQL 是方案，用于评审与后续落地。

### 10.1 `0006_phase4_lifeos_core.sql`（实体 + 关系）

```sql
-- LifeOS Phase 4 · 正式结构化档案表
-- 只新增 lifeos_* 表；不修改、不删除任何 test_* 或 auth_* 表。
-- 所有 ID 沿用 LifeOS V4 稳定 ID。

CREATE TABLE IF NOT EXISTS lifeos_person (
  per_id            TEXT PRIMARY KEY,
  canonical_name    TEXT NOT NULL,
  display_name      TEXT,
  aliases_json      TEXT NOT NULL DEFAULT '[]',
  relation          TEXT,
  relation_group    TEXT,
  first_seen        TEXT,
  first_seen_event  TEXT,
  node_only         INTEGER NOT NULL DEFAULT 0,
  disambiguation    TEXT,
  status            TEXT NOT NULL DEFAULT 'active',
  canonical_per_id  TEXT,
  provenance        TEXT,
  confidence        TEXT,
  confidence_json   TEXT,
  evidence_json     TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json TEXT NOT NULL DEFAULT '[]',
  sensitive         INTEGER NOT NULL DEFAULT 0,
  sync_level        INTEGER NOT NULL DEFAULT 1,
  body_md           TEXT,
  body_included     INTEGER NOT NULL DEFAULT 0,
  v4_path           TEXT,
  v4_anchor         TEXT,
  v4_version        TEXT,
  v4_updated        TEXT,
  content_hash      TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  deleted_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_group ON lifeos_person (relation_group);
CREATE INDEX IF NOT EXISTS idx_lifeos_person_status ON lifeos_person (status);

CREATE TABLE IF NOT EXISTS lifeos_event (
  event_id               TEXT PRIMARY KEY,
  title                  TEXT NOT NULL,
  date                   TEXT,
  date_precision         TEXT,
  date_text_original     TEXT,
  date_hypothesis        TEXT,
  life_stage             TEXT,
  age                    INTEGER,
  category               TEXT,
  notes                  TEXT,
  status                 TEXT,
  status_note            TEXT,
  canonical_event_id     TEXT,
  provenance             TEXT,
  confidence             TEXT,
  confidence_json        TEXT,
  confidence_note        TEXT,
  physical_observation   TEXT,
  observation_proves     TEXT,
  observation_cannot_prove TEXT,
  source_ref             TEXT,
  evidence_json          TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json    TEXT NOT NULL DEFAULT '[]',
  legacy_id              TEXT,
  legacy_refs_json       TEXT NOT NULL DEFAULT '[]',
  sensitive              INTEGER NOT NULL DEFAULT 0,
  sync_level             INTEGER NOT NULL DEFAULT 1,
  body_md                TEXT,
  body_included          INTEGER NOT NULL DEFAULT 0,
  review_status          TEXT NOT NULL DEFAULT 'pending',
  reviewed_by            TEXT,
  reviewed_at            TEXT,
  v4_path                TEXT,
  v4_anchor              TEXT,
  v4_updated             TEXT,
  content_hash           TEXT NOT NULL,
  created_at             TEXT NOT NULL,
  updated_at             TEXT NOT NULL,
  deleted_at             TEXT
);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_date  ON lifeos_event (date);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_prec  ON lifeos_event (date_precision);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_cat   ON lifeos_event (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_stage ON lifeos_event (life_stage);
CREATE INDEX IF NOT EXISTS idx_lifeos_event_status ON lifeos_event (status);

CREATE TABLE IF NOT EXISTS lifeos_place (
  plc_id               TEXT PRIMARY KEY,
  name                 TEXT NOT NULL,
  aliases_json         TEXT NOT NULL DEFAULT '[]',
  location             TEXT,
  place_type           TEXT,
  period               TEXT,
  current_status       TEXT,
  spatial_memory       TEXT,
  physical_observation TEXT,
  provenance           TEXT,
  confidence           TEXT,
  confidence_json      TEXT,
  evidence_json        TEXT NOT NULL DEFAULT '[]',
  evidence_leads_json  TEXT NOT NULL DEFAULT '[]',
  sensitive            INTEGER NOT NULL DEFAULT 0,
  sync_level           INTEGER NOT NULL DEFAULT 1,
  body_md              TEXT,
  body_included        INTEGER NOT NULL DEFAULT 0,
  v4_path              TEXT,
  v4_updated           TEXT,
  content_hash         TEXT NOT NULL,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT
);

CREATE TABLE IF NOT EXISTS lifeos_evidence (
  evd_id             TEXT PRIMARY KEY,
  title              TEXT,
  evidence_type      TEXT,
  date               TEXT,
  date_precision     TEXT,
  original_location  TEXT,
  derived_files      TEXT,
  sha256             TEXT,
  backup_level       TEXT,
  related_events_json  TEXT NOT NULL DEFAULT '[]',
  related_people_json  TEXT NOT NULL DEFAULT '[]',
  notes              TEXT,
  provenance         TEXT,
  confidence         TEXT,
  sensitive          INTEGER NOT NULL DEFAULT 0,
  sync_level         INTEGER NOT NULL DEFAULT 1,
  v4_path            TEXT,
  v4_updated         TEXT,
  content_hash       TEXT NOT NULL,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  deleted_at         TEXT
);

CREATE TABLE IF NOT EXISTS lifeos_lead (
  lead_id         TEXT PRIMARY KEY,
  related_entity  TEXT,
  related_raw     TEXT,
  possible_source TEXT,
  description     TEXT,
  priority        TEXT,
  status          TEXT,
  created         TEXT,
  sync_level      INTEGER NOT NULL DEFAULT 0,
  v4_path         TEXT,
  content_hash    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);

CREATE TABLE IF NOT EXISTS lifeos_conflict (
  conflict_key      TEXT PRIMARY KEY,
  con_id            TEXT,
  entity_type       TEXT NOT NULL,
  entity_id         TEXT NOT NULL,
  seq               INTEGER NOT NULL,
  previous_claim    TEXT,
  current_claim     TEXT,
  correction_source TEXT,
  resolution_status TEXT NOT NULL DEFAULT 'open',
  note              TEXT,
  v4_path           TEXT,
  content_hash      TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_entity ON lifeos_conflict (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_conflict_status ON lifeos_conflict (resolution_status);

CREATE TABLE IF NOT EXISTS lifeos_event_person (
  event_id   TEXT NOT NULL,
  per_id     TEXT NOT NULL,
  origin     TEXT NOT NULL,
  role       TEXT,
  confidence TEXT,
  source_ref TEXT,
  PRIMARY KEY (event_id, per_id)
);
CREATE INDEX IF NOT EXISTS idx_lifeos_ep_person ON lifeos_event_person (per_id);

CREATE TABLE IF NOT EXISTS lifeos_event_place (
  event_id   TEXT NOT NULL,
  plc_id     TEXT NOT NULL,
  origin     TEXT NOT NULL,
  confidence TEXT,
  source_ref TEXT,
  PRIMARY KEY (event_id, plc_id)
);
CREATE INDEX IF NOT EXISTS idx_lifeos_epl_place ON lifeos_event_place (plc_id);

CREATE TABLE IF NOT EXISTS lifeos_place_person (
  plc_id     TEXT NOT NULL,
  per_id     TEXT NOT NULL,
  origin     TEXT NOT NULL,
  confidence TEXT,
  PRIMARY KEY (plc_id, per_id)
);

CREATE TABLE IF NOT EXISTS lifeos_document (
  doc_id          TEXT PRIMARY KEY,
  path            TEXT NOT NULL UNIQUE,
  category        TEXT NOT NULL,
  doc_type        TEXT,
  title           TEXT,
  adoption_status TEXT NOT NULL DEFAULT 'fact',
  sensitive       INTEGER NOT NULL DEFAULT 0,
  sync_level      INTEGER NOT NULL DEFAULT 1,
  bytes           INTEGER,
  sha256          TEXT NOT NULL,
  body_md         TEXT,
  body_included   INTEGER NOT NULL DEFAULT 0,
  -- Phase 4.1：审核状态与排除原因（2 级必须 pending 才能留档，3 级必须写原因）
  review_status   TEXT NOT NULL DEFAULT 'pending',
  reviewed_by     TEXT,
  reviewed_at     TEXT,
  review_note     TEXT,
  exclusion_reason TEXT,
  entity_type     TEXT,
  entity_id       TEXT,
  v4_updated      TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT
);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_cat   ON lifeos_document (category);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_sha   ON lifeos_document (sha256);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_ent   ON lifeos_document (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_lifeos_doc_adopt ON lifeos_document (adoption_status);

CREATE TABLE IF NOT EXISTS lifeos_source_segment (
  self_id         TEXT PRIMARY KEY,
  raw_date        TEXT,
  segment_ordinal INTEGER,
  heading         TEXT,
  anchor_line     INTEGER,
  resolvable      INTEGER NOT NULL DEFAULT 0,
  char_count      INTEGER,
  content_hash    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
```

### 10.2 `0007_phase4_lifeos_ops.sql`（同步与 KV 运维表）

```sql
-- Phase 4 · 同步运维表（与 test_operations 同构，但独立，避免与测试数据混淆）

CREATE TABLE IF NOT EXISTS lifeos_manifest (
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  v4_path     TEXT,
  v4_mtime    TEXT,
  synced_at   TEXT NOT NULL,
  PRIMARY KEY (entity_type, entity_id)
);

CREATE TABLE IF NOT EXISTS lifeos_sync_run (
  run_id      TEXT PRIMARY KEY,
  mode        TEXT NOT NULL,          -- dry_run / full / incremental
  started_at  TEXT NOT NULL,
  finished_at TEXT,
  status      TEXT NOT NULL,          -- running / completed / partial / failed / rolled_back
  stats_json  TEXT,
  v4_snapshot_hash TEXT,
  notes       TEXT
);

CREATE TABLE IF NOT EXISTS lifeos_sync_item (
  item_id     TEXT PRIMARY KEY,       -- <run_id>:<entity_type>:<entity_id>
  run_id      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  action      TEXT NOT NULL,          -- insert/update/skip/conflict/fail/needs_review/tombstone
  content_hash TEXT,
  prev_hash   TEXT,
  detail      TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lifeos_sync_item_run ON lifeos_sync_item (run_id, action);

CREATE TABLE IF NOT EXISTS lifeos_kv_snapshot (
  kv_key          TEXT PRIMARY KEY,
  generated_at    TEXT NOT NULL,
  source_query    TEXT,
  source_row_count INTEGER,
  content_hash    TEXT NOT NULL,
  ttl_hint        INTEGER,
  stale           INTEGER NOT NULL DEFAULT 0
);
```

### 10.3 为什么不复用 `test_operations`

| 理由 |
|---|
| `test_operations` 的 `record_id` 语义是测试记录，混入真实 ID 会让 Phase 3C 验收数据失真 |
| 测试脚本会 `DELETE FROM test_operations WHERE operation_id LIKE 'phase2e-op-%'`，误删风险 |
| 同步项需要 `entity_type`/`prev_hash`/`action` 三类测试表没有的列 |

---

## 十一、预计数据规模（与 dry-run 对齐）

| 表 | 行数 | 依据 |
|---|---:|---|
| `lifeos_person` | 42 | 实际 PER 文件数 |
| `lifeos_event` | 125 | yaml 块 110 + 独立档案 16 − 重叠 1 |
| `lifeos_place` | 21 | 实际 PLC 文件数 |
| `lifeos_evidence` | 14 | 11 个 MD + 3 个仅 CSV |
| `lifeos_lead` | 23 | leads.csv 实际行数 |
| `lifeos_conflict` | 17 | 17 个事件各 1 条 |
| `lifeos_event_person` | 119 | 去重后的关系对 |
| `lifeos_event_place` | 94 | 去重后的关系对 |
| `lifeos_place_person` | 26 | 去重后的关系对 |
| `lifeos_document` | 253 | 可同步文档 343 − 90 个实体源文件（EVT 16 / PER 42 / PLC 21 / EVD 11） |
| `lifeos_source_segment` | 29 | Raw 的 `###` 段数 |
| **业务数据小计** | **763** | |
| `lifeos_manifest` | 763 | 每条实体/关系/文档一条哈希记录 |
| `lifeos_kv_snapshot` | 10 | KV key 数 |
| `lifeos_sync_run` | 1 | 首次全量 1 次 |
| `lifeos_sync_item` | 763 | 首次全量逐条结果 |
| **系统表小计** | **1537** | |
| **合计** | **2300** | 约 2.3 千行 |

> D1 免费额度 5 GB / 500 万行读/天。2.3 千行 + 约 3 MB 文本，**占用不到千分之一**，完全无压力。

---

## 十二、映射层风险清单

| # | 风险 | 影响 | 缓解 |
|---:|---|---|---|
| 1 | `EVT-2001-0003` 双来源内容不一致 | 同一事件两个版本 | 独立档案优先，差异写 `lifeos_conflict` |
| 2 | 3 条 `status: duplicate` 被误当正式事件 | 时间线重复 | 保留行，`status='duplicate'`，查询默认排除但可查 |
| 3 | 40 个悬空 EVT 引用被导入 | 凭空多出空事件 | 只记录不建行；占位符（`NNNN`/`YYYY`/`0000`）直接跳过 |
| 4 | PLC 的 `type` 重复 key | 地点类型与文档类型混淆 | `doc_type` 常量 + `place_type` 取实际值 |
| 5 | `sensitive` 47% 缺失 | 敏感内容误上云 | 目录级 `sync_level` 兜底，取更严者 |
| 6 | EVD title 含身份证号 | 泄露 | 正则掩码，入库前脱敏 |
| 7 | `original_location` 含本机绝对路径 | 泄露用户名/盘符 | 只保留目录名 |
| 8 | 人物主页与 PER 内容不一致 | 两套事实 | 人物主页只进 `lifeos_document`，`entity_id` 指向 PER，**不合并** |
| 9 | 文档改名导致 `doc_id` 变化 | 重复文档 | 用 `sha256` 做改名识别（见同步设计 5.4） |
| 10 | Raw 原文被误入库 | 最严重隐私泄露 | `sync_level=3`，代码层硬拦截 + 同步前断言 |
