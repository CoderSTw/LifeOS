# LifeOS 云端唯一权威化 · 全量数据审计报告（2026-11-02）

> **本页第一部分结论已被后续工作推翻，请以 `2026-11-02-LifeOS-云端唯一权威化-审计与对账报告.md` 为准。**
> 本文 §2 写的"这台电脑上找不到 V4 档案库本体（阻断项 B1）"是错的：当时只扫了 Documents / Downloads / Desktop / Pictures，而库一直在 `C:\Users\13071\WorkBuddy AI\我的个人数据库`（669MB、1,664 个文件）。找到库之后，本地↔云端逐条对账才真正跑起来（1,644 条路径+哈希一致、0 条内容冲突）。本文其余的生产查询数字记录的是本轮迁移前的状态，保留作为对比基线。

审计方式：全部为生产环境真实查询（`wrangler d1 execute --remote`、`d1 export`、`kv key list`、本地文件系统扫描），不使用任何旧报告数字。执行前已做全量备份（见 §6）。

## 1. 云端（生产 D1 `lifeos-mvp-db`，HKG 主实例）

数据库文件 9,277,440 B（≈8.8MB）；对象 90 个（31 张 `lifeos_*` 表 + 索引/视图 + `auth_*` + `test_*` + `_cf_KV`）。逐表行数与内容哈希见 `C:\Users\13071\Documents\lifeos-backups\2026-11-02\dump\manifest.json`（manifest sha256 前缀 `349b290ad0e1…`）。

| 表 | 行数 | 说明 |
|---|---:|---|
| lifeos_sync_item | 897 | 早期同步账本（现存唯一"多客户端同步"痕迹，只有 1 次 run） |
| lifeos_document | 405 | 文档索引 + 正文 |
| lifeos_document_version | 315 | 文档版本历史（含本轮姓名更正留档） |
| lifeos_event | 126 | 人生事件 |
| lifeos_event_person | 119 | 事件↔人物关联 |
| lifeos_ai_usage | 98 | 模型调用元数据（无提示词、无密钥） |
| lifeos_event_place | 84 | 事件↔地点 |
| lifeos_task / lifeos_task_change | 70 / 66 | 任务与变更留痕 |
| lifeos_person | 42 | 人物 |
| lifeos_source_segment | 29 | 原始来源分段锚点 |
| lifeos_place_person / lifeos_place | 26 / 21 | 地点层 |
| lifeos_lead | 23 | 待挖掘线索 |
| lifeos_conflict | 22 | 同一事实两版并存（**22 条全部 open**） |
| lifeos_evidence | 14 | 证据卡 |
| lifeos_action_log | 11 | 本轮新增的确认/更正操作日志 |
| lifeos_ai_resource / lifeos_inbox | 8 / 6 | 资源目录、手机原话 |
| 其余 11 张 V6 新表 | 0 | 刚建，等待写入（operation/record_version/derivation/cache_task/import_batch/alias/merge/relation_change/sync_cursor 等） |

正文与来源覆盖（全部实测）：

- 文档：308 篇有正文（合计 1,850,172 字）；97 篇 `doc_kind='asset'` 无正文，`adoption_status='local_only'`，但 **405/405 都有 sha256**，即原件指纹在册可核对。
- 事件：116/126 有 `source_ref`（10 条没有）；仅 27/126 有 `evidence_json` 关联证据卡；**74 条无日期**。
- 人物：31/42 有别名；4 条 `canonical_name='unknown'` 占位。
- 证据：14/14 有 `original_location`，仅 10/14 有 sha256。
- 冲突：22 条全 open，等待本人定夺（系统未自动取舍）。
- `lifeos_manifest` **0 行**：云端从来没有导入台账，无法证明"哪些本地内容已进云端"。这是唯一权威化的核心缺口，本轮已用 `lifeos_import_batch` + 导出 manifest 补上机制。

KV（namespace `e2e555…58ff`）：15 个键。其中 `ai:calls/ai:spend×2/ai:health` 与 `meta:*`、`assistant:plan:*`、`phase2e:record:*` 是在用的运行时数据；`index:events`、`index:people`、`index:places`、`people:important`、`profile:core`、`profile:current`、`timeline:recent`、`projects:active`、`ai:context` 这 9 个是**当前代码既不读也不写的历史遗留派生键**（已核对于 `grep KV.get/put` 全量结果）。它们构成"第二份说法"的风险，已纳入 V6 一致性自检（`/api/authority/cache-rebuild` 与 cron）：与 D1 无法建立生成关系的派生键按作废处理，不冒充当前事实。

## 2. 办公电脑侧（真实扫描，Documents/Downloads/Desktop/Pictures，D:/E: 不存在）

扫描结果：34,068 个文件、10,013 个目录，完整扫完（未超时）。

存在的原始数据（本地仍是唯一存放处的部分）：

- 微信本地库：`Documents\WeChat Files\wxid_gv28…\Msg\*.db`，含 `Multi\MSG0.db` 50MB、`PublicMsg.db` 50MB、`MicroMsg.db` 14.9MB、`Emotion.db` 59.4MB 等（加密库，未导入云端）。
- 知乎收藏导出：`Downloads\全部数据\知乎\{我的收藏,new,有用}\articles`，合计 201 个 md。
- Apple 健康：`Downloads\全部数据\AppleHealth_完整Markdown档案` 51 个 md（另有 1.9GB 级原始导出未纳入云端，符合"大型原始数据留在本地"的策略）。
- Google Takeout：`Downloads\全部数据\GOOGLE数据\LifeOS_Google_Migration\{00_RAW_GOOGLE_DATA,01_INVENTORY,02_ANALYSIS,03_EXTRACTED_KNOWLEDGE,04_IMPORT_TO_LIFEOS}`（03 层 23 个 md 是提炼成果）。
- 照片/视频/文档原件：12,895 jpg（4.4GB）、2,642 mp4（25GB）、960 pdf（3GB）、2,350 docx、1,793 xlsx、1,708 xls、1,295 doc、405 heic、297 zip（18GB）。

**关键发现（阻断项 B1）**：这台电脑上**找不到 V4 档案库本体**。按云端 `lifeos_document.path` 的分层命名（`02_人物与关系/…`、`03_健康与运动/体检/…`、`98_原始数据/…`）在四根主目录全深度扫描后无任何匹配目录；`C:\Users\13071\.lifeos` 只有访问密钥一个文件；无第二台盘的挂载（D:/E: 不存在）。因此本轮**无法完成"本地总量 vs 云端已有量"的逐条对账**——不是对账方法缺失（下面给出可执行方案），而是对账的另一半不在这台机器上。任何声称"本地已完整迁移"的结论在此都无法验证，我按任务要求如实标注，而不是宣布完成。

## 3. 对账方法（已实现，等待本地库接入后即可跑出结果）

1. 稳定 ID + `content_hash`/`sha256` 比对，而非数量比对：`lifeos_document` 已有 405 条 sha256（含 97 条原件指纹），事件/人物有 `content_hash`。
2. 导出清单：`scripts/v60-dump.mjs` 逐表分页导出 JSONL + `manifest.json`（每表行数、列清单、内容 sha256）。
3. 云端权威状态：`GET /api/authority/manifest` 返回每实体 live 数、最新版本、待重建缓存、待重算派生数。
4. 增量对账：`GET /api/authority/changes?since=` 拉变更记录；客户端持 `lifeos_sync_cursor` 断点续传。
5. 批量导入：`POST /api/authority/import-batch`（幂等，同 `batch_id` 重跑只产生 duplicate，并落 `lifeos_import_batch` 台账含输入清单哈希）。
6. 本地库接入后的动作顺序：本地生成同样格式的清单（路径+sha256+ID）→ `import-batch` 干跑（`dry_run`）→ 差异表（云端缺失/云端多余/内容不一致/关系不一致/待确认）→ 只补不删 → 复核。

## 4. 本轮已消除的架构缺陷（实测）

| 问题 | 原状态 | 现状 |
|---|---|---|
| 单条 SQL 恢复失败 | `d1 export` 的巨型 INSERT 在本地恢复时报 `SQLITE_TOOBIG` | 改为分页 JSONL 导出 + 按字节贪心分批恢复（600KB/包） |
| 无版本历史 | 档案表只有 `updated_at`，改了就覆盖 | `lifeos_record_version` 每次写入前存整行快照 + 哈希 + 谁改的 |
| 无幂等 | 重复提交会重复写 | `operation_id` 必填，重复提交返回首次结果 |
| 无并发保护 | 后写覆盖先写 | `base_version` 与三方合并；同字段双改 → 409 且两版进 `lifeos_conflict` |
| KV 可能长期返回旧值 | 改 D1 后无失效机制 | 写入即作废派生缓存；KV 失败落 `lifeos_cache_task`，cron 每轮重建 |
| 旧事实继续冒充结论 | 无派生关系登记 | `lifeos_derivation` 标记 `needs_recompute`，只标不改 |
| 删除语义混在一起 | 无分层 | 逻辑删除可回滚；永久删除不在接口内提供（防不可逆误操作） |
| 人物身份 | 只有 `aliases_json` 文本 | `lifeos_person_alias`（跨平台标识+匹配依据+置信+确认）、`lifeos_person_merge`（合并/拆分留痕，必须本人确认） |
| 关系字段与正文不一致 | 确认结果没回写 | 本轮已回写：PER-0001 张莉、PER-0002 王天云；旧值留在正文与版本历史 |

回归测试：`tests/v60-authority.test.mjs` 15 项全绿（幂等、快照先行、版本冲突 409 不覆盖、字段冲突不取舍、三方合并、no-op、dry_run、KV 失败留待重建、派生标记、逻辑/永久删除分层、合并须确认、回滚成为新写入、字段白名单）。

## 5. 尚未完成（明确标注）

1. **B1 本地 V4 库缺失**：无法做本地↔云端逐条对账，也无法验证"97 份 asset 的 sha256 与原件一致"。需要你在真正存放档案库的机器（Mac/移动盘/坚果云？）上跑同一条导出清单，或把库挂载到本机。
2. **B2 97 份原件正文未入云**：R2 未绑定，且开通可能需要支付方式——未经你授权不启用。
3. **B3 74 条无日期事件 / 99 条无证据关联 / 10 条无来源**：属数据补齐，不能靠系统猜。
4. **B4 22 条冲突 open**：等本人逐条定夺（App「待确认」已可用）。
5. **B5 4 个 unknown 占位人物**：需要指认真名后合并，禁止自动合并。
6. **B6 `d1_migrations` 账本 8 行 vs 15 个迁移文件**：账本不一致（历史遗留），我用逐文件 `--file` 方式应用，未擅自改账本；需决定是重建账本还是继续手工模式。
7. **B7 Qoder / WorkBuddy 专属凭证未签发**：机制现成（`auth_clients` 角色 read/write/admin + `auth_credentials` 状态 active/rotated/revoked + `expires_at` + `generation`，现存 9 个客户端、含已撤销的测试客户端），但签发新凭证会产生可用密钥，需你确认后执行。
8. **B8 9 个孤立 KV 派生键**：待一致性自检按策略作废或由新逻辑重建。

## 6. 备份与恢复证据

- `d1_before_v51.sql` 8,845,093 B，sha256 `9c1c1daf5f843d58…`，2,482 条 INSERT。
- `d1_before_v60.sql` sha256 `53d47ec058e49f84…`，2,593 条 INSERT。
- JSONL 全量导出：31 表 2,383 行，8.6MB，位于 `Documents\lifeos-backups\2026-11-02\dump\`（含 `manifest.json`、`schema.sql` 90 个 DDL 对象）。
- 隔离环境恢复演练：本地 D1（miniflare，与生产完全隔离）按 `schema.sql` 重建 + 分批插入 + 逐表回读重算 sha256 对比 manifest，结果见 `dump/restore-verify.json`（本报告交付时结论：见 V6 迁移报告）。

**当前结论：云端已具备"唯一权威"的写入、版本、幂等、冲突、缓存失效与派生重算机制，并已通过单元级验证；但由于 B1（本地库不在这台机器）与 B2/B6/B7，尚不能宣布"云端已是完整、已对账、可恢复验证的唯一权威数据源"。** 达到该结论需要：本地库清单对账通过、恢复演练逐表哈希一致、97 份原件正文的存储决策、凭证隔离落地。
