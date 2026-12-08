# LifeOS-Cloud 当前状态快照

> **这份文件是「换设备 / 换 agent / 新会话」的第一读物。**
> 读完这一页，就该知道现在是什么状态、哪些事已经验证过、哪些坑别再踩、
> 下一步该干什么。**不要凭会话记忆回答，也不要重新从头调研。**
>
> 配套阅读顺序（AGENTS.md 规定的）：
> 1. 本文件 `docs/STATE.md` ← 现状快照（你在这里）
> 2. `AGENTS.md` ← 项目铁律与收尾流程
> 3. `docs/BACKLOG.md` ← 未完成想法清单（唯一事实源）
>
> 最后更新：2026-12-08 · 快照对应线上构建 `MOBILE_BUILD = 2026-12-08T05:40:00Z`

---

## 1. 一句话现状

LifeOS 是一个跑在 Cloudflare 上的个人档案系统：**D1 是唯一可写主库**（724 篇文档 / 4052 万字），
Worker 提供 API 与手机页（`lifeos.wangleidejia.asia`），本地 + GitHub 各存一份备份。
2026-12-08 这轮做完了**备份链路改造**与**生产配置入库**，正在往「任何设备一句话开干」推进。

---

## 2. 环境事实（已实测，不要重新调研）

| 组件 | 位置 | 关键事实 |
|---|---|---|
| **D1 主库** | Cloudflare，`lifeos-v2` | 80 张表；724 篇文档 / 4052 万字 / 87 MB；24 小时改 1 篇、7 天改 5 篇（**低频大文档型负载**） |
| **Worker** | Cloudflare Workers | 入口 `src/entry.js`（**不是** `src/index.js`，那是 example 里的历史错误）；绑定 `lifeos.wangleidejia.asia` |
| **KV** | Cloudflare | 精确倒排开关 `DOC_PROFILE_ENABLED=1` |
| **GitHub** | `CoderSTw/LifeOS`（**私有**） | 主分支 `main`；孤儿分支 `backups`（历史密文，只增不减） |
| **NAS** | `nas.wangleidejia.asia` | CasaOS + Docker + Cloudflare 隧道；1 TB / 已用 367 GB；**内存仅 988 MB，剩 373 MB** |
| **本机** | Windows 笔记本 | i7-1065G7 4 核 8 线程 / 7.8 GB 内存；`node_modules` 167 MB |
| **测试** | 本地 `npm test` | **108 个测试文件串行，172 秒**，退出码 0 |

### 凭据位置（关键：哪些东西只在这台机器上）

| 凭据 | 位置 | 换机器后 |
|---|---|---|
| **CF 部署 OAuth** | `C:\Users\13071\AppData\Roaming\xdg.config\.wrangler\config\default.toml` | **失效**，需重新 `wrangler login` |
| **GitHub API token** | Git Credential Manager（不落盘明文） | 需重新授权 |
| **GPG 备份口令** | `C:\Users\13071\.lifeos\backup_pass.txt` | **永久失效 → GitHub 上所有密文变垃圾**（B-005 待 Owner 离线备份） |
| **生产配置** | `wrangler.production.jsonc` | **✅ 2026-12-08 起已入库**，不再缺块 |

---

## 3. 已确认的架构决定（不要再讨论，直接照做）

| 决定 | 内容 | 理由 |
|---|---|---|
| **D1 是唯一可写主库** | agent 的所有写入都走 `wrangler d1 execute --remote` / Worker API，**从不碰本地文件** | Worker 里写死 `storage_roles: { d1: "authoritative", ... }` |
| **NAS 只读，不写** | NAS 是 D1 的下游镜像，每天拉一次 | 双向同步 = 冲突地狱；文档流有派生链，两边同时改会乱 |
| **每天全量拉取，不做增量** | 724 篇全拉 = 724 行读 = 免费额度的 0.014% | 全量无水位线、无差异比对、无冲突可能，两边必然一致 |
| **GitHub 密文不是冗余备份** | 它是**时间维度**的备份（保留"过去某天"）+ 三厂商分散风险 | 前两份都只是"现在"的状态 |
| **NAS 跑不了开发环境** | 988 MB 内存跑 Node+wrangler+167MB 依赖必 OOM | NAS 只做「存文件 + 定时拉数据」 |

---

## 4. 已验证的事实（踩过的坑，别再踩）

### 4.1 备份链

- **`git rm --cached` 不是删除**——只从目录树摘掉，blob 永久留在 git 历史里。远端 pack 曾经 353 MB 只增不减。要真正释放存储得用 GitHub Release 资产（可 API 精确删除）。
- **月度锚点必须取"每月最早"那份**（ascending）。取成最新的会让每月首份因日龄超 14 天被判过期，**刚上传就被自己删掉**。
- **删本地备份前必须先确认远端有密文兜底**，否则"清理"就是"销毁"。
- **恢复演练不能只当形式**——它当场抓出了校验口径 bug（`doc_cognition_main` 在库里本来就没写 sha256，被误判成"哈希不符"误报 1 篇）。
- **演练结果要写固定位置**（`BASE/last-restore-drill.json`）。只扫 manifest 的话，演练跑在"从远端取回的副本目录"里永远显示"演练：无"。
- 演练性能：4.7 万条 INSERT 逐条 fsync 要 17 分钟；改 `journal_mode=OFF` + `synchronous=OFF` + 单事务后 **6 秒**。

### 4.2 部署与配置

- **`.example` 里 `"main": "src/index.js"` 是错的**，真实入口是 `src/entry.js`。照模板配出来的环境部署出来是坏的。**2026-12-08 已修。**
- **生产配置不含密钥**——只有资源标识（D1 UUID / KV ID / Queue 名）和公开值（VAPID 公钥）。真凭证走 `wrangler secret put` 存在 Cloudflare Secret Store。
- **那些资源 ID 早就在已跟踪文件里了**（`docs/HANDOFF_2026-11-04.md`、`src/cloudflare-usage.js`、`scripts/build_deck.mjs`、`scripts/storage_report.mjs`）——原先 `.gitignore` 里"真实配置不入库"这条对它们本就是空文。
- **`wrangler.production.jsonc` 无任何脚本写入**（29 处引用全是只读），入库后 git 不会脏。

### 4.3 D1 额度

- **rows read 按"扫过的行数"算，跟行多大无关**。单篇 5 万字也是 1 行。全量拉 724 篇 = 724 行 = 免费额度（500 万/天）的 0.014%。
- **写也按行算**，INSERT 一篇 5 万字文档算 1 行写入。
- **真正会写爆 D1 的不是文档操作，是高频小操作**（每分钟轮询、每次开页全表扫）。

---

## 5. 常用命令

```bash
# 部署（改完即部署是已授权流程，不必再问一轮）
node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.production.jsonc

# 迁移
node node_modules/wrangler/bin/wrangler.js d1 migrations apply lifeos-v2 --remote -c wrangler.production.jsonc

# 测试（108 个文件，172 秒）
npm test

# 部署后必须回读验收
#   /m/version 的 build == 本地 MOBILE_BUILD（src/mobile-page.js）
#   /health 返回 200 / ok

# 备份链（每日 03:30 计划任务自动跑）
node scripts/backup_daily_chain.mjs
node scripts/storage_report.mjs          # 存储健康报告
node scripts/restore_drill.mjs           # 恢复演练（6 秒）

# 生产配置校验（新增，入库安全网）
node scripts/check-production-config.mjs

# 打印备份口令卡（B-005，Owner 手工执行，口令本体不入库不入云）
node scripts/print_passphrase_card.mjs
```

---

## 6. 待做（Owner 2026-12-08 拍板：先记录，想清楚了再做）

以下三件事已登记在 `docs/BACKLOG.md`，**动手前先读那份文件**。

### 6.1 GitHub Actions 自动部署（CI/CD）

**背景**：现在部署依赖本机的 wrangler OAuth 登录态 + 167 MB 依赖。换电脑/换 agent 要重配环境。
**要做**：`.github/workflows/deploy.yml` —— push 到 main 自动装依赖 → 跑 108 个测试 → 全绿才部署 → 回读 `/m/version` + `/health`。
**Owner 需要做**：在 GitHub 仓库 Settings → Secrets 加 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`。
**额度**：GitHub Free 每月含 $12 计算额度 ≈ 2000 分钟 2 核 Linux runner，一次完整流水线约 5–8 分钟，**够用几百次**。
**注意**：2026-03-01 起 GitHub 另收 $0.002/分钟「云平台服务费」，自托管 runner 也照收。
**边界**：**GHA 不等于"手机上一句话开干"**——Copilot Free 不含 coding agent（2026-10-28 起云端体验需付费计划），私有仓库更不可用。没有付费订阅时，"云端 agent 改代码"这条路是断的。

### 6.2 只读 API 与 agent 说明书

**背景**：现有 `/m/api/inbox`（存）和 `/m/api/ask`（查）只能"存和查"，**没有"列出全部文档""读某个分类""导出全部 md"**。新 agent 拿到网址+令牌也摸不到全貌。
**要做**：
- `docs/AGENT_API.md` —— 接口清单、令牌怎么给、返回结构长什么样（可独立于仓库分发）
- 补只读接口 —— 列出文档 / 读分类 / 导出 md
- `/m/api/agent-manifest` —— 机器可读的 API 自描述（类似 OpenAPI），agent 自己读了就懂

### 6.3 NAS 每日同步（D1 → NAS）

**背景**：Owner 目标——CF 是唯一更新点，NAS 每天半夜拉一次，两边一模一样。
**要做**：NAS 上跑 Docker 容器（方向 D1 → NAS，CF 侧不改代码，只暴露只读导出接口），每天 00:00 拉取落地成 md 文件。
**格式建议**：md 文件为主（带 front-matter：`doc_id` / `sha256` / `layer` / `updated`）+ 可选一份 .sqlite 兜底。
**表范围建议**：同步"有语义的表"（约 15–20 张），跳过 `lifeos_ai_usage`（6964 行）、`lifeos_action_log`、`chat_logs`、各种 `test_*` 等日志/调试表。
**可行性已验证**：988 MB 内存跑"每天拉 724 篇写成 md"绰绰有余（几十 MB），**跑不了的是开发环境不是同步任务**。
**阻塞点**：本机 SSH 被代理 fake IP 挡住，**需要 Owner 在 CasaOS 界面手动做一步**（建目录 + 部署容器）。

---

## 7. 换设备 / 换 agent 的最短路径

新会话或新 agent 接手时：

1. `git clone https://github.com/CoderSTw/LifeOS.git` —— 私有库需要 PAT 或 SSH key
2. `npm install`（167 MB）
3. 读本文件 → 读 `AGENTS.md` → 读 `docs/BACKLOG.md` 的相关段
4. 改代码 → `npm test`（172 秒，退出码必须 0）→ 部署 → 回读验收

**已不需要手工做的事**（2026-12-08 起）：拷贝生产配置、填真实 ID。
**仍需要手工做的事**：`wrangler login`（或用 API token）、GitHub 授权。

---

## 8. 相关文档索引

| 文件 | 内容 |
|---|---|
| `AGENTS.md` | 项目铁律、部署流程、收尾要求（**所有 agent 必读**） |
| `docs/BACKLOG.md` | 未完成想法清单（唯一事实源，含触发短语） |
| `docs/BACKUP_RECOVERY.md` | 备份恢复步骤（解密、恢复演练） |
| `docs/AI Agent 权限与操作规范.md` | 详细操作规范 |
| `docs/MIGRATIONS.md` | 数据库迁移 |
| `docs/RETRIEVAL_CONTRACT.md` | 检索契约 |
| `docs/HANDOFF_*.md` | 各功能域的交接手册（按日期） |
| `docs/CHANGELOG.md` | 变更日志（手机端「更新」读它） |

---

## 9. 立即待办（优先级从高到低）

| 优先级 | 事项 | 谁能做 |
|---|---|---|
| **P0** | **B-005 口令离线备份** —— GitHub 上 486 MB 密文，钥匙只有本机一份。本机一坏全部永久不可解 | **Owner 亲手**（5 分钟） |
| P1 | B-007 原始层清单过期 27.7 天，需重跑 `raw_manifest.mjs` 复核 | agent 可做 |
| P1 | B-006 备份目录与原始层同在 C 盘，需 Owner 指定外置盘路径 | Owner 给出路径 |
| P2 | 上面 6.1 / 6.2 / 6.3 三项 | Owner 拍板后开工 |
