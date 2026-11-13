# 存储分层、容量预算与备份恢复（2026-11-10）

> 前提：**不升 D1/R2，严格免费**。所以 D1 只能放 canonical/必要证据；
> 原始层和大批量草稿留本地。备份是本地冷备，不买云存储。

## 1. 容量预算

| 项 | 当前 | 预算 |
|---|---:|---:|
| D1 `lifeos-v2` | 约 126.6 MiB | 目标 ≤ 350 MB，红线 500 MB |
| 原始层 `桌面\原始数据` | 约 491 MB | 永久只读，不进 D1 |
| 本地工作区 `桌面\本地库` | 约 187 MB | 转换区，可清理 |
| 全量备份 SQL | 约 128 MB / 代 | 保留最近 2 代，人工确认后删旧 |
| KV 当前索引 | 约 2.5 MB / 252 篇 | 只保留当前 + 1 个回滚版本 |

判定：

- D1 ≤ 350 MB：绿色；350–425 MB：黄色；> 425 MB：红色
- 全量备份 > 8 天：黄色；> 30 天：红色
- 恢复演练 > 45 天：黄色；缺失/失败：红色
- 备份目录与原始层同盘：**永远提示“无法抵御整盘损坏”**，这不是脚本能解决的，需要外置盘

当前机器只有 C 盘可见（M/N 与 C 同容量，疑似映射），所以现在的备份是**同盘冷备**。
有移动硬盘/另一块盘后，把 `LIFEOS_BACKUP_DIR` 指过去即可，不需要改代码。

2026-11-10 首次全量备份 `20261110-191442`：128.1 MB，491 篇 / 3,738 万字，
`restore_drill` 通过（491/491 `body_md` 哈希一致）。

## 2. 分层规则

- **原始层**：`桌面\原始数据`，只读，不进 D1；用 `raw_manifest.mjs` 记录逐文件 SHA-256。
- **D1 权威层**：只放 `canonical=1` 的提纯文档 + 必要的一手证据。
- **本地工作层**：`reports/_staging`、`qwen_*`、候选包、条目表，默认留本地。
- **派生层**：`supplement / archived` 留库但不进默认检索；清理只动派生层。

D1 接近 350 MB 时的顺序：先归档 noncanonical → 再压缩/拆分超大文档 → 最后才讨论是否删原始流水。
**不通过升级存储解决。**

## 3. 每周备份

```bash
npm run backup:weekly
```

实际执行：

1. `backup_full.mjs`：`wrangler d1 export lifeos-v2 --remote` → `lifeos-v2.sql`
2. 导出 `schema.sql`（DDL）
3. 校验导出里的 `INSERT INTO "documents"` 数 == D1 文档数
4. 写 `manifest.json`：文件哈希、文档数、canonical 数、字符数、pinned/卡片/迁移数、content_digest
5. 更新 `latest.json`
6. `raw_manifest.mjs`：为 `原始数据` 497 个文件生成逐文件 SHA-256 清单

产物目录：

```
C:\Users\13071\Documents\lifeos-backups\
├── latest.json
├── raw-manifest.json
├── storage-report.json
└── 20261110-183000\
    ├── lifeos-v2.sql
    ├── schema.sql
    ├── manifest.json
    └── restore_report.json   ← 演练后生成
```

### 定时任务

默认只预演，不改系统：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1
```

确认后安装：

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1 -Install
```

会注册：

- 每周日 08:00：`scripts\backup_weekly.mjs`
- 每 4 周周日 09:00：`scripts\restore_drill.mjs`

## 4. 恢复演练

```bash
npm run restore:drill
# 指定某代
node scripts/restore_drill.mjs C:\Users\13071\Documents\lifeos-backups\20261110-183000
```

演练只恢复到一个临时本地 SQLite，不碰生产：

1. 校验备份大小 + SHA-256 与 manifest 一致
2. 把 SQL 恢复进临时 SQLite
3. `PRAGMA integrity_check`
4. 对账：文档数、canonical、字符数、pinned、卡片、fact_index、迁移数
5. 逐篇重算 `body_md` 的 SHA-256，与 `documents.sha256` 比对
6. 重算 `content_digest`，与 manifest 比对
7. 写 `restore_report.json`，并把结果回写 manifest

默认演练完删除临时 SQLite；要保留加 `--keep`。

## 5. 存储体检

```bash
npm run storage:report
npm run storage:gate     # 红项 exit 1
```

输出：D1 用量/目标/红线、分层占比、KV 版本、备份年龄、恢复演练结果、原始层清单、同盘警告。
JSON 落在 `lifeos-backups/storage-report.json`。

## 6. 保留与删除

脚本**不自动删任何备份**。建议：

1. 新备份 `restore_drill` 通过；
2. `storage_report` 显示最新备份绿色；
3. 至少保留最近 2 代（1 代当前 + 1 代上一周）；
4. 人工确认后再删更老的目录。

禁止：用删除备份来“腾空间”；先确认新备份能恢复。

## 7. 真正的灾难恢复（换库/换机器）

1. 新建一个空 D1（如 `lifeos-v2-restore`）；
2. 用 `wrangler d1 execute <new> --remote --file lifeos-v2.sql` 导入；
3. 跑 `restore_drill` 同口径对账（或临时把 Worker 指向新库）；
4. 确认 491 篇 + hash + 小抄 + 卡片都对；
5. 再切换生产绑定；
6. 旧库保留至少一周再退役。

不要直接在生产库上“覆盖恢复”。
