# LifeOS 工程目录迁移与独立运行验收报告

> 生成时间：2026-10-31 23:20（GMT+8）
> 验收范围：本地工程目录迁移 + 新目录独立运行能力 + Cloudflare 生产资源绑定不变性
> 执行人：WorkBuddy（自动化迁移与校验）
> 结论：**迁移成功，新目录可完全独立运行，生产资源绑定未变，旧目录已保留。**

---

## 一、结论速览

| 问题 | 答案 |
|---|---|
| 工程是否已迁出 Temp？ | ✅ 是。新位置 `C:\Users\13071\Documents\LifeOS-Cloud` |
| 新目录能否独立运行？ | ✅ 能。在**旧目录被临时改名、完全不可见**的条件下，远程 D1 查询与 Wrangler 打包均正常 |
| 生产 Worker / D1 / KV 是否保持原样？ | ✅ 未重建、未替换。Worker 名、D1 库名与 ID、KV namespace ID 全部不变 |
| 旧目录是否保留？ | ✅ 保留，2156 个文件完整，暂不删除 |
| 是否有文件在复制中损坏？ | ✅ 无。490 个非 node_modules 文件逐个 SHA-256 比对，全部一致 |

---

## 二、迁移前盘点

### 2.1 源目录

```
C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test
```

| 项 | 数值 |
|---|---:|
| 顶层条目（含隐藏） | 157 |
| 文件总数（含 node_modules） | 2156 |
| 文件总数（不含 node_modules） | 490 |
| 总体积 | 229 MB |
| 不含 node_modules | 53.35 MB |
| node_modules | 177 MB |

### 2.2 目录结构

| 目录/文件 | 作用 |
|---|---|
| `src/index.js` | Worker 主入口（约 3400 行：REST + MCP + 认证 + Inbox + Ask） |
| `migrations/` | 10 个 D1 迁移（0002 ~ 0011） |
| `Phase4/tools/` | 12 个 Python 工具（审计、导入、KV 构建、测试、验收） |
| `docs/` | 8 份规范与交付报告（与云端 `云端文档/` 对应） |
| `wrangler.jsonc` | 本地开发配置（本地 D1/KV 假 ID） |
| `wrangler.production.jsonc` | **生产配置**（真实 D1/KV ID，已在 .gitignore 中） |
| `*.ps1`（41 个） | 各阶段部署/测试/生成脚本 |
| `*.md`（30+ 份） | 各阶段验收报告与操作手册 |
| `backup*/`、`*_PreBackup/` | 各阶段 D1 快照与文件快照 |
| `.dev.vars*` | 本地开发环境变量（含本地测试令牌，已在 .gitignore 中） |
| `.wrangler/` | Wrangler 本地运行时状态（本地 D1/KV 数据） |

### 2.3 版本控制状态

**没有 Git 仓库**（`fatal: not a git repository`）。因此不存在"未提交代码"问题，但也意味着**迁移前没有版本快照兜底**——这是本次迁移风险最高的点，靠"先复制 + 逐个 SHA256 校验 + 旧目录不删"来弥补。

> 建议：迁移完成后执行 `git init` 并做首次提交，让后续改动有回滚点。
> （本轮未执行，避免在验收阶段引入新的状态变化。）

### 2.4 发现的旧路径硬编码

迁移前扫描发现 **9 个代码/脚本文件**写死了 Temp 绝对路径，另有 20 个 PowerShell 脚本用 `Join-Path $env:TEMP 'LifeOS-Cloud-Test'` 推导根目录：

| 类别 | 文件 | 问题 |
|---|---|---|
| Python | `Phase4/tools/d1q.py` | `cwd=` 写死旧路径 → 所有 D1 查询会跑错目录 |
| Python | `Phase4/tools/p8_backfill.py` | 输出目录写死 |
| Python | `Phase4/tools/p9_*.py`（4 个） | `ROOT` 写死 |
| PowerShell | `rotate-tokens.ps1` | `$ROOT` 写死 |
| PowerShell | 19 个 `run-phase*/gen-*/prep-*` | `$env:TEMP` 推导根目录 |
| 文档 | 3 份操作手册 | 正文里的路径说明 |

**这些如果不修，新目录"看起来能跑"，但一执行脚本就会读写旧目录** —— 正是任务里点名要求排查的"仍引用旧目录"问题。

---

## 三、迁移执行

采用 **复制 → 校验 → 切换** 三步，全程不删源目录。

### 3.1 复制

```powershell
robocopy "C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test" `
         "C:\Users\13071\Documents\LifeOS-Cloud" `
         /E /COPY:DAT /DCOPY:DAT /R:2 /W:2
```

- `/E` 含空目录；`/COPY:DAT` 保留数据、属性、时间戳；`/DCOPY:DAT` 保留目录时间戳
- 退出码 `1`（= 有文件成功复制，正常）
- 结果：2156 个文件、223.9 MB

### 3.2 校验

对 490 个非 node_modules 文件逐个比对 **文件大小 + SHA-256**：

| 项 | 结果 |
|---|---|
| 源文件数 | 490 |
| 目标文件数 | 491（多出的是本次生成的清单文件本身） |
| 缺失 | **0** |
| 大小或哈希不一致 | **0** |
| 额外文件 | 1（`Phase4/output/_migrate_src_manifest.json`，迁移清单） |

隐藏文件与隐藏目录（`.dev.vars*`、`.gitignore`、`.wrangler/`）均已复制。

### 3.3 修复旧路径引用

原则：**不再写死任何绝对路径，改为从脚本自身位置推导**。这样工程以后再搬也不会坏。

| 文件 | 修改 |
|---|---|
| `Phase4/tools/d1q.py` | 新增 `PROJECT_ROOT = 上溯三级(__file__)`，`cwd=PROJECT_ROOT` |
| `Phase4/tools/p8_backfill.py` | `OUT` 改为从 `__file__` 推导 |
| `Phase4/tools/p9_doc_version_test.py` 等 4 个 | `ROOT` 改为从 `__file__` 推导 |
| 20 个 `.ps1` | `Join-Path $env:TEMP 'LifeOS-Cloud-Test'` → `$PSScriptRoot` |
| `deploy-cloud-mvp.ps1` | 提示语里的目录名同步更正 |

清理 `.wrangler/tmp/` 下的陈旧打包缓存（里面的 middleware 文件仍指向旧绝对路径），`.wrangler/state`（本地 D1/KV 数据）保留。

**复查结果：`*.py` / `*.ps1` / `*.js` / `*.jsonc` 中已无任何 `LifeOS-Cloud-Test` 残留。**

关于历史文档：根目录下 `Phase2*/Phase3*/Cloud_*/LifeOS_V4*` 等历史报告里仍然写着旧路径。
**这是刻意保留的**——它们记录的是当时真实发生了什么，改掉等于篡改历史。
只有"现在还要照着做"的操作手册（部署准备清单、首次启动手册、正式部署手册）才更新路径。

---

## 四、新目录独立运行验证

### 4.1 静态检查

| 检查 | 结果 |
|---|---|
| `node --check src/index.js` | ✅ 通过 |
| 12 个 Python 工具 `py_compile` | ✅ 全部通过 |
| 41 个 PowerShell 脚本语法解析 | ✅ 41/41 通过，0 失败 |
| 迁移文件完整性 | ✅ `migrations/` 10 个 SQL 齐全（0002~0011） |

### 4.2 打包验证（不部署）

```
wrangler deploy --dry-run -c wrangler.production.jsonc
```

```
Total Upload: 128.90 KiB / gzip: 31.15 KiB
env.KV (e2e555d63e894f40b7c45788b31158ff)   KV Namespace
env.DB (lifeos-mvp-db)                      D1 Database
env.RATE_LIMITER (120 requests/60s)         Rate Limit
env.ENVIRONMENT ("production")              Environment Variable
--dry-run: exiting now.
```

**没有执行真实部署**（本轮任务明确不要求）。`--dry-run` 只做打包与绑定校验。

### 4.3 关键一步：旧目录缺席测试

把旧目录临时改名 `LifeOS-Cloud-Test__MIGRATED_BAK`，使其**完全不可见**，再在新目录执行：

| 操作 | 结果 |
|---|---|
| `from d1q import q, PROJECT_ROOT` | `PROJECT_ROOT = C:\Users\13071\Documents\LifeOS-Cloud` |
| `SELECT 1`（真实远程 D1 查询） | ✅ `[{'ok': 1}]` |
| `wrangler deploy --dry-run` | ✅ 打包成功，绑定同上 |

**这是"不再依赖 Temp"的硬证据**——旧目录不存在时，新目录照样能连生产库、照样能打包。

测试完成后立即把旧目录改回原名，2156 个文件完整无损。

### 4.4 关于 `npm install` / `npm test`

| 命令 | 说明 |
|---|---|
| `npm.cmd install` | **未执行**。`node_modules`（177 MB，wrangler 4.156.0）已随迁移完整复制并通过 dry-run 验证，无需重装；重装反而要联网，增加不确定性 |
| `npm.cmd test` | **未执行**。`package.json` 里 `test` 是脚手架默认的 `echo "Error: no test specified" && exit 1`，跑了必然失败，无验证意义 |
| `npm.cmd run build` | **不存在**。本项目没有构建步骤，Worker 由 wrangler 直接打包（已用 `--dry-run` 覆盖） |

替代的真实检查：`node --check` + `wrangler --dry-run` + `py_compile` + PowerShell 语法解析，见 4.1/4.2。

> 建议（未实施）：把 `package.json` 的 `test` 换成真实检查链
> （`node --check src/index.js && python -m py_compile Phase4/tools/*.py`），让 `npm test` 有意义。

---

## 五、生产资源绑定不变性

| 资源 | 迁移前 | 迁移后 | 是否变化 |
|---|---|---|---|
| Worker 名 | `lifeos-mvp` | `lifeos-mvp` | 不变 |
| Worker 地址 | `https://lifeos-mvp.wanglei-lifeos.workers.dev` | 同 | 不变 |
| D1 库名 | `lifeos-mvp-db` | 同 | 不变 |
| D1 database_id | `775662a3-…-cfcb216e4b8c` | 同 | 不变 |
| KV namespace id | `e2e555d6…31158ff` | 同 | 不变 |
| R2 | 未绑定（可选组件） | 未绑定 | 不变 |
| Cron | `0 3 * * *`、`*/10 * * * *` | 同 | 不变 |
| Secrets | 由 Cloudflare 管理 | 同 | **未读取、未改写** |

迁移过程中**没有执行任何 `wrangler d1 create` / `kv namespace create` / `deploy`**，因此不存在重建或替换生产资源的可能。

---

## 六、迁移完成标准核对

| 标准 | 结果 |
|---|---|
| 1. 新目录存在完整工程 | ✅ 2156 文件 / 223.9 MB |
| 2. 核心文件 SHA256 校验通过 | ✅ 490/490 一致，0 差异 |
| 3. 新目录可独立完成构建和检查 | ✅ 语法检查 + dry-run 打包全通 |
| 4. 不再依赖 Temp 中的工程文件 | ✅ 旧目录改名后仍正常工作 |
| 5. Cloudflare 生产资源绑定没有改变 | ✅ 见第五节 |
| 6. 旧目录仍然保留，暂不删除 | ✅ 2156 文件完整 |

**六条全部满足。**

---

## 七、遗留与建议

| 项 | 说明 | 建议 |
|---|---|---|
| 无版本控制 | 工程从未 `git init`，迁移前后都没有快照兜底 | 尽快 `git init` + 首次提交；`.gitignore` 已就绪 |
| 旧目录仍在 Temp | 按任务要求保留，但 Temp 可能被系统清理 | 观察 1~2 周无问题后再手动删除 |
| `npm test` 是空壳 | 跑了必失败 | 换成真实检查链 |
| `.dev.vars` 含本地令牌 | 已随迁移复制（同机同用户，无新增暴露面） | 不要提交到任何远端仓库 |
| 迁移测试用的 `.tmp_p9` | 是临时验收凭证，仍在工程根目录 | 本轮验收结束后已计划吊销并删除 |

---

## 八、目录速查（新位置）

```
C:\Users\13071\Documents\LifeOS-Cloud\
├── src\index.js                  Worker 主入口
├── migrations\                   D1 迁移 0002~0011
├── Phase4\tools\                 12 个 Python 工具
├── Phase4\output\                测试与验收原始结果 JSON
├── Phase4\backup\                D1 快照
├── docs\                         规范与交付报告（对应云端 云端文档/）
├── wrangler.production.jsonc     生产配置（真实 ID，勿外传）
├── rotate-tokens.ps1             令牌轮换
├── deploy-cloud-mvp.ps1          部署脚本
└── README.md                     项目首页（本次新增）
```
