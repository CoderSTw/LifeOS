# LifeOS Cloud · 工程首页

> **新会话 / 接手请先读 [`HANDOFF.md`](HANDOFF.md)**：5 分钟讲清项目现状、代码地图、用户规矩、已知坑与验收清单。
> 若从仓库外启动会话，直接读绝对路径 `C:\Users\13071\Documents\LifeOS-Cloud\HANDOFF.md`。
> **详细交接（含 2026-11-21 实测数据与待办）**：[`LifeOS_交接文档_2026-11-21.md`](LifeOS_交接文档_2026-11-21.md) —— 交接快照、接手优先级、数据层实数、模型池真相、未提交改动分析。`HANDOFF.md` 是速览，这份是展开与更新，两者冲突时**以 11-21 这份为准**。

> 工程位置：`C:\Users\13071\Documents\LifeOS-Cloud`
> 生产地址：`https://lifeos-mvp.wanglei-lifeos.workers.dev`
> 最后更新：2026-10-31

---

## 这是什么

个人人生档案库的云端工程。本地 V4 档案（`我的个人数据库/`）已全量上云，
Cloudflare D1 是**唯一权威主库**，本地文件、导出、客户端缓存都不是权威数据。

- 401 份文档（人生档案 251 + 系统档案 53 + 外部文件索引 97）
- 304 份正文入库，307 条版本记录
- 42 人物 / 125 事件 / 21 地点 / 14 证据 / 22 冲突
- 14 个 MCP 工具 + 一套 REST API

---

## 目录结构

```
LifeOS-Cloud/
├── src/index.js                  Worker 主入口（REST + MCP + 认证 + Inbox + Ask）
├── migrations/                   D1 迁移 0002~0011
├── Phase4/tools/                 12 个 Python 工具（审计/导入/测试/验收）
├── Phase4/output/                测试与验收原始结果 JSON
├── Phase4/backup/                D1 快照
├── docs/                         规范与交付报告（与云端 云端文档/ 对应）
├── *.ps1                         部署、令牌轮换、各阶段脚本（41 个）
├── wrangler.jsonc                本地开发配置（假 ID，仅供 wrangler dev）
├── wrangler.production.jsonc     生产配置（真实 ID，勿外传）
├── .dev.vars*                    本地环境变量（含本地测试令牌，勿外传）
└── README.md                     本文件
```

---

## 常用命令

所有命令都在工程根目录执行，**不再依赖任何绝对路径**（脚本用 `$PSScriptRoot` / `__file__` 推导）。

```bash
# 语法检查
node --check src/index.js
python -m py_compile Phase4/tools/*.py

# 打包验证（不部署）
node node_modules/wrangler/bin/wrangler.js deploy --dry-run -c wrangler.production.jsonc

# 真实部署（确认无误后再执行）
.\deploy-cloud-mvp.ps1

# 令牌轮换（新令牌只在终端出现一次）
.\rotate-tokens.ps1

# 查询云端 D1
python Phase4/tools/d1q.py "SELECT COUNT(*) n FROM lifeos_event"
```

---

## 接口速查

| 用途 | 接口 |
|---|---|
| 提交记录 | `POST /api/inbox` |
| 立即整理 | `POST /api/inbox/process?limit=5` |
| 档案问答 | `POST /api/ask`（`factual` / `analysis` / `advice`） |
| 读文档 | `GET /api/documents/:id`（`?body=0` 只取元信息） |
| 改文档 | `PUT /api/documents/:id`（**必须带 `expected_version`**） |
| 版本历史 | `GET /api/documents/:id/versions` |
| MCP | `POST /mcp`（14 个工具） |
| 手机端系统健康 | `GET /m/api/system-health`（三格数字：额度/人物层/待拍板，只读） |
| 手机端个人健康 | `GET /m/api/personal-health`（最近一件值得调整的事，只读、不调模型） |
| 健康检查 | `GET /health`（公开） |

---

## 文档索引

### 规范（`docs/`，同时存在于云端 `云端文档/`）

| 文档 | 内容 |
|---|---|
| `云端统一接入规范.md` | 地址、认证、REST/MCP 用法、ID 规则 |
| `云端文档版本管理规范.md` | 版本表结构、乐观锁、409 语义、恢复 |
| `云端任务与操作追溯规范.md` | 任务表、变更表、双向反查 |
| `云端数据权威性与冲突处理规范.md` | 冲突不裁决原则 |
| `AI Agent 权限与操作规范.md` | Agent 能做什么、不能做什么 |
| `UI设计规范.md` | 界面材质与控件规矩（v1.0）：iOS 27 玻璃只上功能层、原生控件优先清单 + Safari 实测支持版本、安全区与 Duo 外屏、验收清单 |

### 本轮交付（2026-10-31）

| 文档 | 内容 |
|---|---|
| `LifeOS_工程目录迁移与独立运行验收报告.md` | Temp → Documents 迁移全过程与校验 |
| `LifeOS_云端真实使用能力验收报告.md` | 8 项真实场景验收结果 |
| `LifeOS_当前能力清单与未完成事项.md` | 一页看清能干什么、下一步做什么 |
| `第三步收尾_并发安全与追溯验收报告.md` | 乐观锁、任务追溯、版本管理实测 |

### 历史报告

根目录的 `Phase2*/Phase3*/Cloud_*/LifeOS_V4*` 是各阶段的历史记录，
其中的**路径是当时的真实路径**（Temp），刻意不改，以免篡改历史。

---

## 三条铁律

1. **云端 D1 是唯一权威**——不靠复制数据库"同步"，客户端只走 REST/MCP。
2. **改文档必须带版本号**——没有 `expected_version` 的写入一律 400；冲突返回 409，磁盘零变化。
3. **AI 不自动定稿**——所有 AI 产出都是 `draft` / `pending`，必须人确认。

---

## 当前状态

基础设施阶段**已结束**。8 项场景验收通过 8 项（1 项因检索措辞失败，已定位）。

下一阶段：人生数据增量接入与日常使用。三件优先事：

1. 检索层语义化（解决"问乐器查不到竹笛"）
2. 补 74 条无日期事件的日期
3. 人物页补文档与证据关联

详见 `docs/LifeOS_当前能力清单与未完成事项.md`。
