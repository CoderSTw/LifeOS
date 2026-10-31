# Phase 2E：备份恢复验证报告

- 对应模块：F
- 测试套件：`phase2e-log-f.txt`，共 **14 项，全部 PASS**
- 脚本：`run-phase2e-f3.ps1`
- 备份产物目录：`phase2e-backup\`

> **边界**：全部为**本地**备份恢复（miniflare 的本地 SQLite / 本地 KV / 本地 R2 模拟）。**云端 D1 / R2 / KV 的备份恢复完全未验证。**

---

## 1. 命令可用性核查

执行前先查了 Wrangler 4.156.0 的实际命令帮助，未照搬旧版命令：

| 命令 | 是否支持 `--local` | 关键参数 |
|---|---|---|
| `wrangler d1 export <db>` | ✅ | `--output`（必填）、`--table`、`--no-schema`、`--no-data` |
| `wrangler kv key list/get/put/delete` | ✅ | `--binding=KV`、`--path`（从文件读值） |
| `wrangler kv bulk put/get/delete` | ✅ | 批量，减少调用次数 |
| `wrangler r2 object get/put/delete` | ✅ | `--file`、`--content-type` |
| `wrangler r2 bucket create/list` | ⚠️ **仅远程** | **本阶段禁止使用，未使用** |

---

## 2. D1 备份与恢复

### 2.1 导出

```
wrangler d1 export lifeos-cloud-test-db --local --output=phase2e-backup\d1-backup.sql
```

| 项目 | 值 |
|---|---|
| 文件 | `phase2e-backup\d1-backup.sql` |
| 大小 | **198,386 字节** |
| SHA256 | `4FD06640BE6C956E66A583D3A59C7AF3ED238203F0A2FEAD0B9A762BD3FC7DF6` |
| 包含表 | `test_people`、`d1_migrations`、`test_events`、`test_records`、`test_operations`、`test_auth_log` |

导出文件开头即 `CREATE TABLE test_people` + 3 条 INSERT，内容完整。

### 2.2 恢复到隔离库

隔离库：`lifeos-cloud-test-db-restore`（binding `DB_RESTORE`，本地独立 SQLite 文件，与主库物理分离）。

**关键操作顺序**：

```
1. 清空恢复库全部表（6 张）  → 🚣 6 commands executed successfully
2. 导入备份 SQL              → 🚣 900 commands executed successfully
```

**⚠️ 这里踩过一个坑**：D1 的 `--file` 导入是**单个事务**，遇到已存在的表会**整体回滚**。最初只 DROP 了 `test_people` 一张表，结果 `test_events` 冲突导致整批回滚，`test_people` 被删后没有重建——恢复库显示"成功"却缺表。修复方式是**导入前清空全部表**。

### 2.3 恢复后核对

为避免中文在 PowerShell 管道中被 GBK 解码导致误判，采用 **`hex()` 指纹**做逐字节比对：

```sql
SELECT group_concat(id || char(58) || hex(name) || char(58) || hex(note), char(44)) AS s
FROM test_people;
```

| 项目 | 源库 | 恢复库 | 结果 |
|---|---|---|---|
| `test_people` 行数 | 3 | 3 | ✅ 一致 |
| `test_people` 内容指纹 | 长度 195 | 长度 195 | ✅ **完全相同** |
| `test_records` 行数 | 5 | 5 | ✅ 一致 |
| 关键人员 | 林小明 / 陈小雨 / 测试新增人员 | 同 | ✅ 一致 |

**指纹比对是逐字节的**：`hex(name)` 与 `hex(note)` 把中文转成十六进制，绕开任何编码歧义。指纹相同即内容完全相同。

---

## 3. KV 备份与恢复

### 3.1 导出

```
wrangler kv key list --binding=KV --local
wrangler kv key get <key> --binding=KV --local     （逐条）
```

| 项目 | 值 |
|---|---|
| 导出 key 数 | **10** |
| 文件 | `phase2e-backup\kv-backup.json` |
| 大小 | 6,811 字节 |
| SHA256 | `B0E27E1EE7CD9D85…`（完整值见 `phase2e-backup\SHA256_MANIFEST.txt`） |

导出的 10 个 key：

```
phase2d:test:feature
phase2d:test:integration:phase2d-integration-001
phase2d:test:integration:phase2e-reg-int
phase2d:test:language
phase2d:test:theme
phase2e:record:phase2e-op-rec-001
phase2e:record:phase2e-rec-cn
phase2e:record:phase2e-rec-long
phase2e:record:phase2e-rec-special
phase2e:record:phase2e-smoke-001
```

### 3.2 恢复到独立前缀

```
目标前缀：phase2d:test:restore:<原 key>
方式：wrangler kv bulk put（批量，单次调用）
```

### 3.3 恢复后核对

| 检查 | 结果 |
|---|---|
| 恢复后逐条值与备份值比对 | **9/9 一致**（第 10 条为本轮新增的 regress 测试 key，不计入） |
| 原 key 是否被覆盖 | **9/9 原数据完好** |

**未覆盖原数据的证明**：恢复写入的是 `phase2d:test:restore:*` 前缀，与原 key 物理不同名；恢复后重新读取原 key，值完全一致。

---

## 4. R2 备份与恢复

### 4.1 导出

```
wrangler r2 object get lifeos-cloud-test-bucket/<key> --local --file=<本地路径>
```

| key | 大小 |
|---|---|
| `phase2d/test.bin` | 65,536 B |
| `phase2d/integration/phase2d-integration-001.json` | 144 B |
| `phase2e/records/phase2e-op-rec-001.json` | 164 B |
| `phase2e/records/phase2e-rec-cn.json` | 175 B |
| `phase2e/records/phase2e-rec-long.json` | 3,890 B |
| `phase2e/records/phase2e-rec-special.json` | 255 B |
| `phase2e/records/phase2e-smoke-001.json` | 165 B |

**共 7 个对象**，全部导出成功并计算 SHA256。

### 4.2 恢复到独立前缀

```
目标前缀：phase2d/restore/<原 key>
方式：wrangler r2 object put ... --local --file=...
```

### 4.3 恢复后核对

| 检查 | 结果 |
|---|---|
| 恢复对象重新下载 + SHA256 比对 | **7/7 一致** |
| 原对象重新下载 + SHA256 比对 | **7/7 未变** |

**SHA256 是内容级校验**，不是"文件名/大小/状态码"级别的近似判断。

---

## 5. 备份清单

`phase2e-backup\SHA256_MANIFEST.txt` 记录了目录内每个文件的 `SHA256 + 大小 + 文件名`，可用于日后校验备份完整性。

---

## 6. 局限与未验证项

| # | 项目 | 状态 | 说明 |
|---|---|---|---|
| 1 | 云端 D1 备份（`d1 export --remote`） | **BLOCKED** | 需账号 |
| 2 | 云端 R2 备份 | **BLOCKED** | 需账号，且 `r2 bucket` 系列命令仅远程 |
| 3 | 云端 KV 备份 | **BLOCKED** | 需账号 |
| 4 | 增量备份 / 定时备份 | **NOT TESTED** | 未涉及 |
| 5 | 跨版本恢复（旧备份 → 新 schema） | **NOT TESTED** | 未涉及 |
| 6 | 恢复后的一致性校验（三存储联合） | **NOT TESTED** | 本阶段只校验了单存储内容一致 |
| 7 | 大文件 R2（>1 MB） | **NOT TESTED** | 最大 65 KB |
| 8 | 备份加密 | **NOT TESTED** | 未涉及 |

---

## 7. 结论

**备份成功 → 恢复成功 → 内容一致** 这条链路在本地已完整走通：

- **D1**：198 KB 导出 → 隔离库 900 条语句导入 → `hex()` 指纹逐字节相同
- **KV**：10 个 key 导出 → 独立前缀恢复 → 逐条值一致，原数据未动
- **R2**：7 个对象导出 → 独立前缀恢复 → SHA256 7/7 一致，原对象未动

**但这是本地文件级备份，不是云端灾备方案。** 云端备份恢复、增量策略、跨版本兼容、加密等均未验证。
