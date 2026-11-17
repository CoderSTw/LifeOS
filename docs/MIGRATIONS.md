# LifeOS Cloud — 迁移（migrations）现状与操作规范

> 建立时间：2026-11-05。起因是一次审计发现「仓库 schema 与生产 schema 各自漂移」，
> 而根因不是某个文件写错了，是**迁移台账根本不存在**。本文把现状、雷区和正确姿势一次说清。

## 1. 现状（实测，不是推测）

| 项 | 实测结果 | 怎么测的 |
|---|---|---|
| `migrations/` 目录 | 26 个文件，`0002` … `0027` | `ls migrations/` |
| 生产 D1 的 `d1_migrations` 表 | 2026-11-05 之前**不存在**；现已建立，25 行（`0002`–`0026`） | `SELECT COUNT(*) FROM d1_migrations` → 25 |
| 生产表/视图/索引 | 50 张业务表 + `_cf_KV`（Cloudflare 内部表）/ 3 视图 / 68 索引，125.44 MB | `sqlite_master` 全量导出 |
| 迁移声明了但生产没有的表 | **0 张** | `scripts/schema_diff.mjs` 的【A】段 |
| 生产有但迁移里查不到声明的表 | 1 张：`_cf_KV`（Cloudflare 内部表，不是我们的） | 同上【B】段 |

**结论：表级已经完全对齐。** 2026-11-04 手工补建 32 张 `lifeos_*` 表之后，
`0002`–`0025` 声明的每一张表在生产都存在。剩下的问题不是「缺表」，是「没人记得应用到哪了」。

2026-11-05 之前生产库没有 `d1_migrations`，说明 `wrangler d1 migrations apply`
**一次都没跑过**——生产 schema 是历次手工 `d1 execute --command` 建起来的。
现在基线台账已补建：`wrangler d1 migrations list` 返回 `No migrations to apply`，
今后不会再把 `0002`…`0026` 当未应用重放。

## 2. 埋着的雷：不要直接跑 `migrations apply`

如果现在有人在生产上第一次执行：

```bash
npx wrangler d1 migrations apply lifeos-v2 --remote -c wrangler.production.jsonc
```

D1 会发现没有 `d1_migrations` 表，于是**新建它并把 `0002`…`0026` 全部当作未应用、从头重放**。
建表语句都是 `CREATE TABLE IF NOT EXISTS`，重放是安全的 no-op；
但那批历史文件里有 **43 条 `ALTER TABLE … ADD COLUMN`**
（`lifeos_document` 16 条、`lifeos_person` 8 条、`lifeos_inbox` 8 条、`lifeos_event` 8 条、`lifeos_task` 5 条…），
而 **SQLite 没有 `ADD COLUMN IF NOT EXISTS`**——列已存在就报错，整个 apply 中断在半路，
台账只记到中断点，状态比现在更难收拾。

`Phase10_PreBackup/apply_missing_lifeos_layer.sql`（上次那份手工补建脚本）就是这批 ALTER 的拼接产物，
它的文件头自己写着「剔除 0021 中 5 条打在已存在表 `system_tasks` 上的 ALTER（列已存在，重放必失败）」——
**同一个坑上次已经踩过一次了**，只是当时靠人工剔除绕过去，没有从机制上解决。

## 3. 正确姿势

### 3.1 全新库（本地开发、演练、灾备重建）

一条命令建成，不需要按顺序跑 26 个文件：

```bash
npx wrangler d1 execute <dbname> --local -c wrangler.production.jsonc \
  --file migrations/0026_production_baseline.sql
```

`0026` 是从生产 `sqlite_master` **逐字导出**的真实 DDL（50 张业务表 + 3 视图 + 68 索引，
已排除 `_cf_KV`），全部带 `IF NOT EXISTS`，末尾还会建好 `d1_migrations`
并把 `0002`…`0026` 全部登记为已应用。纯 DDL、**不含任何数据行**，所以不含个人档案，可以入库。

> **2026-11-05 实测踩坑**：导出时带上了 `_cf_KV`，首次对生产执行报
> `not authorized: SQLITE_AUTH`——D1 禁止 `CREATE TABLE _cf_KV`，即使有 `IF NOT EXISTS`。
> 已从基线删除该表，`gen_baseline_migration.mjs` 同步排除 `substr(name,1,4)='_cf_'`。
> 失败时 D1 整体回滚（实测 `d1_migrations` 仍未创建、表数不变），修掉后可安全重跑。

> **2026-11-05 后续**：`0027_fact_versions.sql` 已用标准
> `npx wrangler d1 migrations apply lifeos-v2 --remote -c wrangler.production.jsonc` 应用，
> 台账显示只执行 0027、其余 25 个已登记；`pinned_fact_versions` 建表并回填 10 条基线版本。

重新生成（生产 schema 变了之后）：

```bash
node scripts/gen_baseline_migration.mjs
```

### 3.2 已有库（生产）

**不要重放历史文件。** 只做两件事：

1. 用 `0026` 末尾那段台账引导，把 `d1_migrations` 建起来并登记 25 个文件名。
   这段是 `CREATE TABLE IF NOT EXISTS` + `INSERT OR IGNORE`，在现有生产库上跑是安全的。
2. 之后的每次结构变更，都写成**新的** `00NN_xxx.sql`，并且：
   - 建表用 `CREATE TABLE IF NOT EXISTS`；
   - 加列**先查再加**，或接受它只能跑一次并在文件头注明「不可重放」；
   - 提交进 git（见 §5）。

### 3.3 每次改完怎么核对

```bash
node scripts/schema_diff.mjs
```

只读生产，输出三段：【A】迁移声明了但生产没有的表、【B】生产有但迁移没声明的表、【C】列级差异。

> **【C】段目前不可信，只看【A】【B】。** 它的列名解析器有假阳性：
> 实测报 `documents` 缺 `content`/`source`，而 `/api/search` 就是靠 `documents.content` 跑的，
> 显然列是在的。表级比对逻辑简单可靠，列级解析没修好之前不要拿【C】当结论。

## 4. `0026` 与那份手工补建脚本的关系

| | `Phase10_PreBackup/apply_missing_lifeos_layer.sql` | `migrations/0026_production_baseline.sql` |
|---|---|---|
| 性质 | 一次性抢救脚本 | 正式迁移文件 |
| 来源 | 16 个未应用迁移文件按编号拼接 | 生产 `sqlite_master` 逐字导出 |
| 可重放 | **否**（含 43 条裸 ALTER，重放必失败） | **是**（全部 `IF NOT EXISTS`） |
| 含台账引导 | 否 | 是（建 `d1_migrations` 并登记 25 个文件） |
| 入库 | 否（已被 .gitignore 排除，同目录还有 121 MB 档案全量导出） | 是（纯 DDL，无数据行） |

所以 **`0026` 不是那份脚本的改名副本**，是替代它的那份能重放、能入库、能固定台账的基线。
那份抢救脚本已经完成使命，留在 `Phase10_PreBackup/` 里作为历史记录，不再使用。

## 5. 这次漂移的根因，以及防再犯

根因不是「0026 缺失」，是 **`src/lifeos-kit.js`、`src/model-router.js` 和 `migrations/0017`–`0025` 从来没有进过 git**。
迁移文件从 `0016` 之后就停止提交，仓库里的 schema 描述停在半年前，生产靠手工往前走，两边自然对不上。

防再犯三条：

1. **迁移文件必须随代码一起提交**。新增 `00NN_*.sql` 而不提交，等于这次事故重演。
2. **改完生产 schema 立刻重跑 `gen_baseline_migration.mjs`**，让 `0026` 跟上，并提交。
3. **`scripts/schema_diff.mjs` 的【A】【B】两段必须为 0**（`_cf_KV` 除外）。把它加进部署后体检。

待办（需 Owner 点头，本轮未做）：把 `src/lifeos-kit.js`、`src/model-router.js`、
`migrations/0017`–`0026`、`docs/SYSTEM_STATUS.md`、`docs/HANDOFF_2026-11-04.md`、
`docs/USER_GUIDE.md`、`docs/Task_Engine_Design.md`、`docs/MIGRATIONS.md` 一并 `git add` 提交。
建议**先轮换那枚明文泄漏过的 D1 令牌再提交**（详见 HANDOFF 第 10.1 节）。

| 0028 | 2026-11-05 | 已对生产执行（表已于 11-06 DROP 回收 207 MB） | `doc_chunks` + `doc_chunks_fts`（FTS5 external-content + 三个同步触发器）；`chat_logs.session_id / msg_key` + 唯一索引。分段索引解决中文 2 字召回与「引用精确到第几字」；两个列支撑跨设备会话与幂等写入。 |
| 0029 | 2026-11-10 | 已对生产执行 | `documents` 增加 `logical_key / layer / authority / canonical / quality_state / batch_id / source_model / supersedes_doc_id / meta_note`；回填 491 篇（432 canonical / 39 archived / 20 supplement）；唯一 canonical 索引。口径见 `docs/DOCUMENT_IDENTITY.md`。 |

## 6. 0030 之后的补登（2026-11-18）

上面那张表停在 0029，而生产早就走到 0037：`d1_migrations` 台账里最后一条是
`0030_health_daily.sql`，`0031`–`0037` **在生产早已逐个手工执行、但一条都没进台账**。
这正是本文第 2 节写的雷——谁要是照第 3 节的命令跑一次 `migrations apply --remote`，
Wrangler 会把 0031–0037 当"待应用"重放（`ALTER TABLE … ADD COLUMN` 撞上已有列直接报错，
`0026` 那段基线重建更是毁灭性的）。

2026-11-18 逐对象核对后补登（核对方式：`sqlite_master` 查表/索引、`pragma_table_info` 查列，
不是照文件名猜）：

| 编号 | 补登时状态 | 核对到的对象 |
|---|---|---|
| 0031 | 生产已存在 | `exercise_log` 表 + `idx_exercise_log_date` |
| 0032 | 生产已存在 | `uq_health_insights_date_kind` 唯一索引（健康日报一天一条） |
| 0033 | 生产已存在 | `lifeos_reminder` / `lifeos_quote` + 两个 reminder 索引 |
| 0034 | 生产已存在 | `lifeos_inbox.record_kind` / `record_date`、`confirm_cards.source_inbox_id`、`lifeos_idea` |
| 0035 | 生产已存在 | `lifeos_daily_job` + `idx_daily_job_day` |
| 0036 | 生产已存在 | `pinned_proposal` + `lifeos_gap` 及各自状态索引 |
| 0037 | 生产已存在 | `ai_marker(doc_id, kind)` + `idx_ai_marker_kind` |
| 0038 | 本次新执行 | `pinned_proposal.audit_json`（小抄候选预检结论，D1 计 1 行写） |

`applied_at` 记的是**补登时间**，不是当初应用时间——原始应用时间已经查不到了，
这一点必须留痕，不能拿补登时间冒充当时就登了。

防再犯加一条：**每执行一个迁移，同一条命令链里就把 `d1_migrations` 写上**，
不要攒到审计时才发现台账比生产慢七步。

