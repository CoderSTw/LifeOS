# LifeOS 备份恢复指引

> 场景：手边没有 D1 了 / 要把本地库搬到新机器 / 要证明"备份真的能恢复"。
> 写于 2026-12-08，对应改造：本地明文只留最近 3 份 + 远端双通道（Release 主 / git 分支兼容）。

---

## 0. 备份现在有几份，分别是什么

| 位置 | 内容 | 加密 | 保留 | 作用 |
|---|---|---|---|---|
| `C:\Users\13071\Documents\lifeos-backups\<时间戳>\` | D1 全量导出明文 SQL | ❌ 明文 | 最近 3 份 + 每月首份 3 份 | 日常快速恢复、恢复演练素材 |
| GitHub **Release 资产**（`CoderSTw/LifeOS`） | `.sql.gpg` + `.meta.gpg` | ✅ AES256 | 14 份日备 + 8 份月备 | **异地主副本**，可 API 精确删除，不占 git 历史 |
| GitHub **分支 `backups`** | 同上（旧格式） | ✅ AES256 | 14 天 + 8 份 | 兼容读取路径，保留历史数据 |
| `C:\Users\13071\.lifeos\backup_pass.txt` | 解密口令 | — | 唯一一份 | **丢了上面所有密文就永久不可解** |

---

## 1. 最常见的场景：从 GitHub 恢复到本地（异地副本 → 可用明文）

```bash
cd C:/Users/13071/Documents/LifeOS-Cloud

# 1.1 从 GitHub 下载密文并解密，自动校验 sha256
node scripts/fetch_remote_backup.mjs --source=release
# 输出形如：
#   { "ok": true, "backup_id": "20261208-033002",
#     "out_dir": "C:/Users/13071/Documents/lifeos-backups/remote-fetch-20261208-033002",
#     "sha_match_meta": true }
# ok=false 说明密文与清单对不上，别用，去查原因。

# 1.2 验证恢复出来的库能跑通、逐项对账
node scripts/restore_drill.mjs "C:/Users/13071/Documents/lifeos-backups/remote-fetch-20261208-033002"
# 通过时最后一行是「结果：通过」
```

`fetch_remote_backup.mjs` 默认 `--source=auto`：优先 Release 通道，没有资产或出错就自动回退 git 分支。
想指定通道：`--source=release` 或 `--source=git`。看远端有什么：`--list`。

---

## 2. 恢复到生产 D1（真要覆盖线上库时）

**先演练，后动手。** 演练步骤就是上面第 1 节，`ok=true` 且「结果：通过」之后才做这一步。

```bash
# 2.1 确认演练产物完整
node scripts/fetch_remote_backup.mjs --source=release --out C:/temp/lifeos-restore

# 2.2 看这份备份的统计，和 manifest 对一遍
cat C:/temp/lifeos-restore/manifest.json

# 2.3 导入生产 D1（会覆盖 documents 表，先确认目标库名与 wrangler.production.jsonc 一致）
node node_modules/wrangler/bin/wrangler.js d1 execute lifeos-v2 \
  -c wrangler.production.jsonc --remote --file C:/temp/lifeos-restore/lifeos-v2.sql

# 2.4 回读校验
node node_modules/wrangler/bin/wrangler.js d1 execute lifeos-v2 \
  -c wrangler.production.jsonc --remote --command "SELECT COUNT(*) AS n FROM documents"
```

> 导出的 SQL 里含 `PRAGMA defer_foreign_keys=TRUE;`，导入前先确认目标库没有正在写入的请求。

---

## 3. 口令丢了怎么办

**没有救。** 这不是吓唬你：

- GitHub 上全是 AES256 密文，没有口令等于没有备份；
- 本地明文备份（最近 3 份）虽然能直接用，但只有 3 份，且只能恢复到"最近 3 天"这个时间点；
- `.lifeos/backup_pass.txt` 是 2026-11-24 生成的 32 字节随机 base64，脚本不会重新生成覆盖它。

所以口令必须**离线另存一份**。推荐做法（任选其一或多个）：

1. 打印出来，锁进抽屉/保险箱；
2. 存一个 U 盘，物理放置在**和这台电脑不同的位置**；
3. 存进密码管理器（1Password / Bitwarden / KeePass）的**安全备注**；
4. 抄在纸上，和 U 盘放一起。

**不要**放到 OneDrive / 坚果云 / 微信收藏等同步或云端工具里——那等于把钥匙和锁放在同一个柜子里。
更不要贴进任何聊天窗口或代码仓库。

---

## 4. 日常运维

```bash
# 4.1 看远端 Release 资产清单
node scripts/backup_github_release.mjs --list

# 4.2 只跑远端保留策略（删过期资产，释放存储）
node scripts/backup_github_release.mjs --prune

# 4.3 只看本地清理会删什么（不真删）
node scripts/prune_local_backups.mjs --dry-run

# 4.4 本地清理：保留最近 3 份 + 每月首份 3 份，删除走回收站可还原
node scripts/prune_local_backups.mjs

# 4.5 本地存储与备份健康报告
node scripts/storage_report.mjs
```

每日自动流程由 Windows 计划任务 **LifeOS Daily Encrypted Backup Push** 驱动（每天 03:30），
依次跑 `backup_full` → `backup_remote`（git 分支）→ `backup_github_release`（Release 主通道）→ `prune_local_backups`。

---

## 5. 改造前后的关键差异（2026-12-08）

**改之前**
- 本地无限堆积：23 个目录 / 2.1 GB，全是未加密明文；
- 远端 git 分支的 prune 只删目录树不删历史，pack 353 MB 且只增不减（历史上推过 14 份，树里剩 13 份，pack 里 30 个 blob 一个没少），约 1.3 年后撞 GitHub 10 GB 上限；
- 从没做过恢复演练，manifest 里 `restore_drill` 一直是 `null`。

**改之后**
- 本地只留 3 份 + 每月首份，删除走回收站；
- 远端 Release 资产为主通道，删资产即释放存储，不再撑 git 历史；
- git 分支保留为兼容读取路径，历史数据一条不丢；
- 恢复链路已实测跑通（从 GitHub 下载 → 解密 → 恢复 → 逐项对账通过）。
