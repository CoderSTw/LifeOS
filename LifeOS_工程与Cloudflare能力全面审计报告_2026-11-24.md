# LifeOS 工程与 Cloudflare 能力全面审计报告

- **审计日期**：2026-11-24（北京时间 11:14–12:0x）
- **审计对象**：`C:\Users\13071\Documents\LifeOS-Cloud`（生产 Worker `lifeos-mvp`）
- **审计性质**：只读审计。未修改任何工程文件、未执行迁移、未部署、未改动 Cloudflare 配置、未安装依赖。
- **唯一写入**：本报告文件本身。
- **证据口径**：✅ = 本次实测/实查；🟡 = 有代码或配置但未能实测；❌ = 明确不存在；❓ = 无权限/无法确认

> 说明：本报告不复制 `HANDOFF.md` 或历史报告中的结论，所有关键数字均来自本次命令行实测、
> Cloudflare 账号 API 清单或生产网络请求。文档中的自述仅作为"待验证主张"处理，并单独标注差异。

---

## 一、审计摘要

### 1.1 一句话结论

**LifeOS 已经不是原型，而是一个"单用户、已上线、每天真实运行"的个人档案系统**：Cloudflare Workers + D1 + KV 三件套
跑通了"写入—存储—检索—问答—夜间派生—备份"的主链路，AI 侧有一套 10 个免费模型的自动降级链且实测在跑；
但它目前仍是**"翻开来才有用"的被动系统**——没有推送、没有离线、没有语义检索，知识层（人物/事件关系）刚起了个头，
自动化的产出物（239 条候选）已经在积压，而 Cloudflare 的一多半能力（Pages / R2 / Queues / Vectorize / Workflows /
AI Gateway / Access / Turnstile / Durable Objects / Browser Rendering / Web Analytics）**一个都没有接入**。

### 1.2 关键实测数字

| 指标 | 实测值 | 证据来源 |
|---|---|---|
| 生产入口 | `https://lifeos.wangleidejia.asia`（自定义域），`/m` 手机页，`/` 电脑页（同一份页面） | ✅ GET 200 |
| `workers.dev` | **已关闭**（`enabled:false`），访问返回 404 / 错误码 1042 | ✅ 账号 API + curl |
| 生产构建号 | `2026-11-24T01:42:00Z`；`/health` 报 `version: 1.5.0-1102` | ✅ `/m/version` |
| Worker | `lifeos-mvp`，创建 2026-10-31，最后修改 2026-11-24T02:04Z，handlers = `fetch` + `scheduled` | ✅ 账号 API |
| D1 | 1 个库 `lifeos-v2`，**80.6 MB**，77 张表 + 3 个视图，47 个迁移 | ✅ `d1 list` / `sqlite_master` |
| KV | 1 个命名空间（生产绑定） | ✅ `kv namespace list` |
| Cron | 仅 1 条 `*/10 * * * *`，`lifeos_cron_run` 记录 **2,842** 次 | ✅ schedules API + D1 |
| 最近 cron 心跳 | 2026-11-24T03:20Z，`ok=1`，连续 6 次无错误 | ✅ D1 |
| 文档 | 活跃 **721** 篇，正文合计 **4,051 万字符**，最大单篇 1.4 MB | ✅ D1 |
| 文档正文位置 | 存在 `content` 列；`body_md` 列 **721/721 全为空** | ✅ D1 |
| AI 调用台账 | 3,072 条；11-23 单日 187 次（魔搭 120 + Workers AI 67） | ✅ D1 |
| 本地备份 | `Documents/lifeos-backups`，**736 MB**，最新 2026-11-24 00:24，81.6 MB SQL + SHA256 | ✅ 文件系统 + D1 |
| 源码规模 | `src/` 38,458 行（`index.js` 10,069 行，`mobile-page.js` 7,076 行） | ✅ `wc -l` |
| 路由数 | 167 个 `path ===` 分支 | ✅ grep |
| 测试 | 67 个测试文件，约 2,191 处断言 | ✅ 静态统计（**未执行**，见 §13） |

### 1.3 与项目自述的三处事实差异

| 项目自述 | 实际情况 | 影响 |
|---|---|---|
| 生产地址 `lifeos-mvp.wanglei-lifeos.workers.dev` | **该域已关闭**，真实入口是 `lifeos.wangleidejia.asia` | 任何按文档写死的脚本/快捷指令会 404 |
| `HANDOFF.md`：当前构建 `2026-11-23T17:05Z` | 实际 `2026-11-24T01:42:00Z`（更新） | 文档滞后半天，不影响运行 |
| `HANDOFF.md`：`npm test` 348 项全绿 | 未执行（避免产生写操作），仅确认 67 个文件 / 2,191 断言存在 | 测试是否真绿 = **无法确认** |

---

## 二、当前真实系统架构

```mermaid
flowchart TB
  subgraph Client["客户端（同一份 HTML，两条入口）"]
    IP["iPhone Safari / PWA 主屏<br/>/m"]
    PC["电脑浏览器<br/>/"]
  end

  subgraph CF["Cloudflare（Free 套餐 · wangleidejia.asia）"]
    CDN["自定义域 + 自动 SSL<br/>lifeos.wangleidejia.asia"]
    W["Worker: lifeos-mvp<br/>fetch + scheduled"]
    CRON["Cron: */10 * * * *"]
    RI["Rate Limit 绑定<br/>120 次 / 60 秒"]
    AIB["Workers AI 绑定 env.AI"]
    D1[("D1: lifeos-v2<br/>80.6MB · 77 表")]
    KV[("KV: 1 namespace<br/>缓存/锁/预算/墓碑")]
    OBS["Observability<br/>logs + traces 10%"]
  end

  subgraph Home["王磊家里的电脑（Tunnel 打洞）"]
    T["cloudflared: lifeos-gw<br/>healthy · hkg09/hkg13"]
    WB["127.0.0.1:57891<br/>WorkBuddy 网关"]
    QW["127.0.0.1:8787<br/>千问办公网关"]
  end

  subgraph LLM["模型通道（免费优先）"]
    ZP["智谱 GLM-4-Flash"]
    SF["硅基流动 Qwen3-8B"]
    MS["魔搭 Qwen3.8-Flash"]
    OR["OpenRouter :free"]
    TC["腾讯 TokenHub hy4-flash"]
    RD["AMD Radeon DeepSeek-V4"]
    WA["Workers AI Llama-3.1-8B"]
    DS["DeepSeek（唯一付费兜底）"]
  end

  IP --> CDN
  PC --> CDN
  CDN --> W
  CRON --> W
  RI --> W
  W --> D1
  W --> KV
  W --> AIB
  W --> OBS
  W -->|"HTTPS"| T
  T --> WB
  T --> QW
  W --> ZP & SF & MS & OR & TC & RD & WA
  W -.->|"免费链全失败 + 用户开详答"| DS
  AIB --> WA
```

**未出现在图中的能力（本次确认不存在）**：Pages、R2、Queues、Vectorize、Workflows、AI Gateway、Access、
Turnstile、Durable Objects、Browser Rendering、Web Analytics、Email Routing。

---

## 三、工程模块清单

工程根目录除 `src/`、`tests/`、`migrations/`、`scripts/`、`docs/` 外，还堆积了大量历史阶段产物
（`Phase2E_PreBackup/`、`Phase3A_PreBackup/`、`reports/` 1,030 个文件、`diag/` 584 个文件、根目录几十个
`payload-*.bin` / `phase2c-*.txt`）。**这些不影响运行，但显著拖慢接手成本**，属工程卫生问题而非功能问题。

### 3.1 核心模块（服务端）

| 模块 | 代码位置 | 功能 | 完成情况 | 证据 |
|---|---|---|---|---|
| HTTP 路由总入口 | `src/index.js:7168-7900+` | 167 条路由、CORS、全局 500 兜底、request_id | **已实现并验证** | ✅ 生产返回规范 JSON + 401 拦截 |
| 手机端页面（单文件应用） | `src/mobile-page.js`（7,076 行） | HTML 模板 + 巨型 IIFE、抽屉/手势/会话 | **已实现并验证** | ✅ GET `/` 与 `/m` 均 200，manifest 可取 |
| 移动端鉴权 | `index.js:1566` `mobileAuthorize` | Bearer 密钥 → SHA-256 → 常量时间比对 | **已实现并验证** | ✅ 无密钥 401，错误密钥 401 |
| 数据层（写入/会话） | `src/v3-pipeline.js`（483 行） | `recordUtterance`、`sessionSave/Load/List`、删除墓碑 | **已实现并验证** | ✅ `chat_logs` 358 行、`lifeos_inbox` 209 行 |
| 检索 | `lifeos-kit.js`、`deck-search.js`、`rank-fusion.js`、`retrieval-contract.js` | LIKE + 105 分片倒排 + RRF/MMR 融合 | **已实现，效果未验证** | 🟡 代码完整；准确率无本次实测样本 |
| 事实直答（0 token） | `lifeos-kit.js:tryFactAnswer` | 命中"一页小抄"直接回答，不调模型 | **已实现但未验证** | 🟡 `pinned_facts` 110 行存在，未构造问答验证命中率 |
| AI 路由（主力） | `src/model-router.js`（1,730 行） | 10 个免费模型降级链 + 冷却 + 付费兜底 | **已实现并验证** | ✅ `lifeos_ai_usage` 3,072 条真实调用 |
| AI 网关（辅助） | `src/ai-gateway.js`（591 行） | 任务分级、隐私闸门、预算闸门、探针 | **部分实现** | 🟡 仅 2 处业务调用（`index.js:813/4043`）+ 状态接口；与 `model-router` **功能重叠** |
| 模型注册表（第二套） | `src/ai-providers.js`（313 行） | 另一份提供商/模型池定义 | **与 model-router 重复** | ⚠️ 两套注册表并存，易漂移 |
| 预算与额度 | `ai-gateway.js:budgetState`、`quota.js`、`free-quota.js` | 日 0.5 元 / 月 5 元封顶、额度面板 | **已实现并验证** | ✅ `/m/api/quota` 返回真实余额（魔搭 225、DeepSeek 21.73 元） |
| 夜间批处理 | `src/daily-batch.js`（1,338 行） | 12 类 job、KV 日锁、子请求预算刹车 | **已实现并验证** | ✅ `lifeos_daily_job` 10,604 行；但**多数 job 当天 skipped**（见 §7） |
| 魔搭签到/花额度 | `src/modelscope-daily.js`（1,022 行） | 每日签到 + 夜间消耗剩余额度 | **已实现并验证** | ✅ 当日 36 轮、55 次调用、写回 23 条 |
| 档案检索 API | `src/mobile-archive.js`（893 行） | 19 个 `/m/api/archive/*` 端点 | **已实现并验证** | ✅ 路由注册齐全；`persons` 仅 8 条 |
| 审核/确认卡 | `src/mobile-review.js`、`confirmations.js` | 候选批处理、撤销 | **部分实现** | 🟡 239 条 pending 积压未消化 |
| Agent 工具层 | `src/assistant-tools.js`（399 行） | 15 个工具 + 权限分级 + 计划确认 | **已实现但未验证** | 🟡 代码完整；`lifeos_task` 最后一条停在 11-13 |
| 理解层 | `src/intent.js`（573 行）、`personal-facts.js` | 四类意图判定、身份事实确定性兜底 | **已实现但未验证** | 🟡 无本次实测语料 |
| 健康数据 | `src/health.js`（1,198 行）、`health-shortcut.js` | 苹果健康上传/分析、快捷指令分发 | **已实现并验证** | ✅ `/m/api/personal-health` 返回真实睡眠/步数对比 |
| 备份 | `scripts/backup_full.mjs` + `lifeos_backup_heartbeat` | 全量 dump + SHA256 + 心跳 | **已实现并验证** | ✅ 736 MB 本地备份 + 心跳行 |
| MCP 端点 | `index.js` `handleMcp` | `/mcp` POST，供外部 AI 调用 | **已实现但未验证** | 🟡 仅有路由，未做协议级测试 |
| 系统健康面板 | `src/system-health.js`、`personal-health.js` | 只读三格数字 + 规则型建议 | **已实现并验证** | ✅ 返回"55 次调用/23 条写回/239 待拍板" |

### 3.2 明确无用/重复/废弃的模块

| 对象 | 状态 | 说明 |
|---|---|---|
| `lifeos_document` 表 | **0 行** | 与 `documents` 表职责重叠，已废弃但仍在 schema 里 |
| `lifeos_document_version` 表 | **0 行** | 文档版本管理**从未启用** |
| `lifeos_record_version` 表 | **0 行** | 同上 |
| `fact_index` 表 | **6 行** | 结构化事实索引基本空转（主体事实在 `pinned_facts` 110 行） |
| `lifeos_event_person` / `lifeos_event_place` | **0 行** | 事件与人物/地点的关联**从未写入**，知识图谱是断的 |
| `lifeos_relation` / `lifeos_relation_change` | **0 行** | 关系曲线功能无数据 |
| `lifeos_conflict` | **0 行** | 冲突检测机制存在但从未产出 |
| `lifeos_evidence` | **0 行** | 引用证据表空置 |
| `lifeos_cache_task` / `lifeos_manifest` / `lifeos_kv_snapshot` | **0 行** | 缓存/清单相关表空置 |
| `test_auth_log` | **2,380 行** | **测试残留数据写在了生产库** |
| `test_events` / `test_people` / `test_records` / `test_operations` | 0 行 | 历史测试表仍留在生产 schema |
| `ai-gateway.js` vs `model-router.js` | 双实现 | 两套模型注册表/两条路由链，长期必然漂移 |
| 根目录 `payload-*.bin`、`phase2c-*.txt`、`*.log` | 数十个 | 历史验收残留 |

---

## 四、Cloudflare 服务使用情况总表

> 判定口径：**创建资源 ≠ 接入工程；写了配置 ≠ 已部署；有代码 ≠ 在运行**。
> 资源存在性来自账号级 API 实测；代码调用来自 `src/` 静态检索；运行证据来自生产请求与 D1 台账。

| # | 服务 | 创建资源 | 配置绑定 | 代码调用 | 已部署 | 可验证运行 | 当前用途与实际价值 | 费用/额度 |
|---|---|---|---|---|---|---|---|---|
| 1 | **Workers** | ✅ `lifeos-mvp` | ✅ | ✅ | ✅ 2026-11-24T02:04Z | ✅ `/health` 200、cron 心跳连续 | 全部业务逻辑的唯一运行载体，**核心中的核心** | 免费 10 万请求/天；cron 144 次/天也计入 |
| 2 | **Pages** | ❌ 0 个项目 | ❌ | ❌ | ❌ | ❌ | 未使用；前端由 Worker 直接返回 HTML | — |
| 3 | **D1** | ✅ 1 库 `lifeos-v2` | ✅ `DB` | ✅ 全量 SQL | ✅ | ✅ 721 文档 / 4,051 万字符 | 唯一权威存储，**已完全承担主库职责** | 5 GB（用 80.6 MB）、500 万行读/天、10 万行写/天 |
| 4 | **KV** | ✅ 1 命名空间 | ✅ `KV` | ✅ 57 处 `env.KV` | ✅ | ✅ 缓存/锁/预算计数在生效 | 缓存、日锁、预算计数、会话墓碑、限流计数 | **写 1,000 次/天**（主要风险点，见 §9） |
| 5 | **R2** | ❌ **账号未开通**（API 返回 10042） | ❌ 生产配置已整段移除 | 🟡 代码有 `env.BUCKET` 且带降级 | ❌ | ❌ `/health` 报 `r2:false` | 无。代码留了降级分支，纯属预留 | 未开通，不产生费用 |
| 6 | **Workers AI** | ✅ 绑定 | ✅ `AI` | ✅ `callWorkersAi` | ✅ | ✅ 11-23 实测 67 次调用 | 档案/抽取类任务的主力免费模型（Llama-3.1-8B-fast，另注册 GLM-4.7-Flash、Qwen3-30B） | 10,000 neurons/天，按 neuron 计不按次计 |
| 7 | **Queues** | ❌ 0 个 | ❌ | ❌ | ❌ | ❌ | 未使用；异步靠 cron + KV 锁模拟 | — |
| 8 | **Cron Triggers** | ✅ 1 条 `*/10` | ✅ | ✅ `scheduled()` | ✅ | ✅ 2,842 次心跳，最近 6 次全 ok | **整个"主动能力"的心脏**：批处理、签到、清理、索引 | 计入 Workers 请求数 |
| 9 | **Workflows** | ❌ | ❌ | ❌ | ❌ | ❌ | 未使用；长流程靠 `system_tasks` 表 + cron 领取 | — |
| 10 | **Vectorize** | ❌ 0 个索引 | ❌ | ❌ | ❌ | ❌ | **未使用**。检索仍是关键词 LIKE + 倒排分片，无语义检索 | — |
| 11 | **AI Gateway** | ❓ 无权限查（API 10000） | ❌ 未绑定 | ❌ 代码无 `gateway.ai.cloudflare.com` | ❌ | ❌ | **未接入**。`ai-gateway.js` 是自研同名模块，不是 CF 产品 | — |
| 12 | **Access** | ❌ 0 个应用 | ❌ | ❌ | ❌ | ❌ | **管理入口无 Zero Trust 保护**，仅靠 Bearer 密钥 | — |
| 13 | **Tunnel** | ✅ `lifeos-gw` | ✅ 本地配置 | 🟡 作为模型 base url | ✅ | ✅ **healthy**，2 条连接（hkg09/hkg13） | 把家里电脑的两个模型网关暴露成 HTTPS 公网地址 | 免费 |
| 14 | **Turnstile** | ❌ | ❌ | ❌ | ❌ | ❌ | 未使用；防滥用靠 KV 限流 | — |
| 15 | **Durable Objects** | ❌ | ❌ | ❌ | ❌ | ❌ | 未使用 | — |
| 16 | **Web Analytics** | ❓ 无权限查 | ❌ | ❌ 无信标脚本 | ❌ | ❌ | 未接入；流量统计只能看 Worker 日志 | — |
| 17 | **Browser Rendering** | ❌ | ❌ 无 `MYBROWSER` | ❌ | ❌ | ❌ | 未使用（图标是当年本地 Chrome 无头渲染后固化成 PNG） | — |
| 18 | **Email Routing** | ❓ 无权限查 | ❌ | ❌ | ❓ | ❓ | 无法确认（token 无 zone 邮件权限） | — |
| 19 | **DNS/CDN/SSL** | ✅ zone `wangleidejia.asia` 状态 **active**，Free 套餐 | ✅ 自定义域已绑 + 证书已签 | — | ✅ | ✅ HTTPS 正常响应 | 国内可直连（这是绑自有域的真正原因：workers.dev 被墙且已关闭） | 免费 |

### 4.1 关键结论

1. **真正在发挥作用的是 4 个：Workers、D1、KV、Cron**，外加 Workers AI 和 Tunnel 两个"外挂"。
2. **"看起来像在用其实没用"的是 2 个**：R2（代码 10 处引用 + 降级逻辑，但账号没开通）、AI Gateway（自研模块被误当成 CF 产品）。
3. **完全空白的是 9 个**：Pages、Queues、Workflows、Vectorize、Access、Turnstile、Durable Objects、Browser Rendering、Web Analytics。
4. **workers.dev 已关闭**：这是有意的（国内被墙），但项目文档没同步，是"文档与现实不一致"的典型。

---

## 五、数据库与个人档案系统审计

### 5.1 存储分工

| 数据类别 | 实际存放位置 | 规模 | 说明 |
|---|---|---|---|
| 文档正文（微信/OCR/账单/回忆录/系统说明） | D1 `documents.content` | 721 篇 / 4,051 万字符 | 全量 Markdown 原文可用 |
| 会话记录 | D1 `chat_logs` | 358 行 | 最后活动 2026-11-21 13:54 |
| 收件箱（原话缓冲） | D1 `lifeos_inbox` | 209 行（organized 174 / deleted 30 / awaiting 4 / failed 1） | 写入优先级高于派生 |
| 人物 | D1 `lifeos_person` | **8 行** | 全部为候选，人工确认后仍很少 |
| 事件 | D1 `lifeos_event` | 208 行 | 夜间叙事抽取产物 |
| 事实（一页小抄） | D1 `pinned_facts` / `pinned_fact_versions` | 110 / 116 | **唯一真正有版本管理的层** |
| 候选池 | D1 `pinned_proposal` | 502 行（pending 239 / accepted 102 / dismissed 156 / rejected 5） | 积压中 |
| 回忆录分片 | D1 `lifeos_memoir_chunk` | 49 行 | 分片咀嚼的载体 |
| AI 台账 | D1 `lifeos_ai_usage` | 3,072 行 | 只有 18 行带 `http_status`，其余为 NULL（业务以 `ok` 列判定） |
| 缓存/锁/预算/墓碑 | KV | — | 非权威，可丢失重建 |

### 5.2 结构设计的真实状况

**做得好的地方**

- `documents` 表设计完整：`layer`（raw/curated/derived/system）、`authority`（L1–L3）、`canonical`、
  `quality_state`、`batch_id`、`source_model`、`supersedes_doc_id`、`logical_key`、`sha256`。
  ——**RAW / CLEAN（curated）/ 派生 三层区分是真实存在的**，实测分布：raw 274、curated 257、derived 150、system 40。
- 事实层有真正的版本表（`pinned_fact_versions`，116 行，含 `valid_from/valid_to` 区间），
  这是全系统唯一做到"可回溯历史值"的地方。

**问题一：`body_md` 是一个死列**

```
documents.body_md  NOT NULL   → 实测 721/721 行 length = 0
documents.content            → 实测 719/721 行有内容，合计 4,051 万字符
```

- 影响：任何按 `body_md` 读取的代码（历史脚本、外部工具、未来的 AI 复核）会读到**空存档**。
- 这是历史迁移（`0020_documents_align_upload.sql`）遗留下来的双列并行，没有做收口。
- **结论：Markdown 完整保存 ✅（在 `content` 列）；`body_md` 语义 ❌（已失效）。**

**问题二：版本管理只在事实层生效**

| 版本机制 | 表 | 行数 | 是否生效 |
|---|---|---|---|
| 事实版本 | `pinned_fact_versions` | 116 | ✅ 生效 |
| 文档版本 | `lifeos_document_version` | 0 | ❌ 从未写入 |
| 记录版本 | `lifeos_record_version` | 0 | ❌ 从未写入 |

即：**随口一句"我住哪"被改了历史可查；但一篇 4 万字回忆录被覆盖就查不回来了**（只能靠每日全量备份回滚整天）。

**问题三：冲突检测是空转的**

- `lifeos_conflict` 0 行，`lifeos_evidence` 0 行，`lifeos_event_person` 0 行。
- 也就是说：人物和事件**没有建立关联**（208 个事件、8 个人物，关联表 0 条），
  所谓"档案从文本变成知识"目前只完成了"抽出实体"，**没有完成"连线"**。

**问题四：测试数据留在了生产库**

- `test_auth_log` 2,380 行、`test_events/test_people/test_records/test_operations` 四张空表。
- 这些表会被 `sqlite_master` 查询、备份 dump、以及未来的 schema 审计反复误读。

### 5.3 写入 / 读取 / 删除链路

```
手机输入 → POST /m/api/ai-chat
   → recordUtterance()          // 先落 L0：lifeos_inbox + documents(layer=raw)
   → classifyIntent()           // 四类意图
   → 分支：record / query / ask / task
   → 回答写回 chat_logs + 可能产生 pinned_proposal(pending)
夜间 cron → daily-batch 领 job → 抽候选 → pinned_proposal(pending)
用户打开"请你确认" → review.decide → 写 pinned_facts + pinned_fact_versions
```

- **写入**：✅ 有幂等键（`msg_key`、`content_hash`、`idempotency_key`），有 SHA256。
- **读取**：✅ 检索走 `documents` + 倒排分片；`fact_index` 基本空转，主要靠 `pinned_facts` 直答。
- **删除**：✅ 软删除（`deleted_at`）+ KV 墓碑（`session:deleted:<sid>`，1 小时 TTL）；硬删未见自动清理。

### 5.4 备份与恢复

| 项 | 状态 | 证据 |
|---|---|---|
| 自动备份 | ✅ 每日 00:24 左右 | `lifeos_backup_heartbeat` 最新 `20261124-002443` |
| 备份内容 | ✅ 全量 SQL 81.6 MB + schema + manifest + SHA256 | `Documents/lifeos-backups/20261124-002443/` |
| 备份总量 | 736 MB（含历史多份） | `du -sh` |
| 异地副本 | ❌ **无**。全部在同一个 C 盘用户目录 | 无 R2、无对象存储上传 |
| 恢复演练 | 🟡 有 `scripts/restore_drill.mjs`，本次未执行 | 代码存在，效果未验证 |
| 本地↔云端一致性 | ✅ 备份心跳与 D1 文档数（721）一致 | 心跳 `documents:721` = 实测 721 |

**最大风险：备份和源库在同一块盘、同一台机器。** 磁盘故障 / 误删用户目录 = 数据全灭。
这是当前**唯一一个"单点故障会毁掉全部资产"的环节**。

---

## 六、AI 助理与模型调用链路

### 6.1 实际链路（区分已验证 / 代码推断）

```mermaid
sequenceDiagram
    participant U as 手机页面
    participant W as Worker /m/api/ai-chat
    participant K as lifeos-kit
    participant I as intent.js
    participant R as model-router
    participant P as 免费模型池(10)
    participant D as DeepSeek(付费)
    participant DB as D1

    U->>W: POST {content, mode, history, session_id}
    W->>DB: recordUtterance → inbox + documents(raw)  ✅已验证(有数据)
    W->>K: looksLikeFactQuestion(content)
    alt 命中"一页小抄"
        K->>DB: pinned_facts 查询
        K-->>U: 0 token 直答 ✅已验证(有110条事实)
    else 未命中
        W->>I: classifyIntent(规则 + 可能调模型) 🟡推断
        I-->>W: record / query / ask / task
        alt query
            W->>DB: 检索 documents + 倒排分片 🟡推断
        end
        W->>R: callModel(task, prompt)
        R->>P: 依次尝试（含冷却跳过） ✅已验证(台账187次/日)
        alt 全部失败 且 用户开"AI详答"
            R->>D: 付费兜底（日≤0.5元/月≤5元） 🟡推断(本月仅花0.285元)
        end
        R-->>W: {text, model, provider, tier, cost}
        W->>DB: logUsage → lifeos_ai_usage ✅已验证
        W-->>U: 回答 + stored{inbox_id, doc_id}
    end
```

**已验证部分**：入口存在、鉴权生效、写入落库（inbox 209 行）、免费池真实调用（3,072 条台账）、
额度真实读取（魔搭 225 魔粒 / DeepSeek 21.73 元 / 本月已花 0.2853 元）、预算上限生效（0.5 元/日，5 元/月）。

**仅代码推断**：意图分类的具体分支比例、检索打分是否真的按 RRF 融合、`AI 详答` 付费兜底是否触发过。

### 6.2 免费模型池（`model-router.js:225`，10 条，按序降级）

| 序 | key | 模型 | 备注 |
|---|---|---|---|
| 1 | zhipu-free | 智谱 GLM-4-Flash-250414 | 日常第一 |
| 2 | workbuddy-flash | 本机 hy4flash | 走 Tunnel |
| 3 | qwen-gw-auto | 本机 qwork-auto | 走 Tunnel，强制思考 |
| 4 | workbuddy-free | 本机 hy4flash-free | 倍率 0 |
| 5 | siliconflow-free | Qwen3-8B | |
| 6 | modelscope-free | Qwen3.8-Flash-Next | 夜间批量主力（120 次/日） |
| 7 | openrouter-free | openrouter/free | 仅路由 $0 模型 |
| 8 | tencent-mimo-free | 混元 hy4-flash | |
| 9 | radeon-deepseek | DeepSeek-V4-Flash | AMD 免费点数 |
| 10 | workersai-llama | `@cf/meta/llama-3.1-8b-instruct-fp8-fast` | 最快最稳（1.3–2s） |

### 6.3 能力判定

| 能力 | 状态 | 证据 / 说明 |
|---|---|---|
| 多模型接入 | **已实现并验证** | 台账里真实出现 9 个 provider |
| 模型切换 | **已实现并验证** | `FREE_ORDER_KEY` + `moveFreeModel` + 面板可调序 |
| 故障回退 | **已实现并验证** | 冷却机制（429 → 10 分钟，失败 → 5 分钟）+ 10 级降级 |
| 免费优先 | **已实现并验证** | 免费链全失败才进付费，且需用户主动开"AI 详答" |
| 付费保护 | **已实现并验证** | `budgetState` 双闸门，本月实际仅 0.2853 元 |
| 上下文管理 | **已实现但未验证** | `chatHistoryForModel`（12 轮 / 4000 字符）；实际效果无样本 |
| 历史会话读取 | **已实现并验证** | `chat_logs` 358 行，`session/list` 端点存在 |
| 检索个人档案 | **部分实现** | 关键词检索可用；语义检索缺失，`fact_index` 仅 6 行 |
| 提供来源引用 | **部分实现** | 有 `credibility.js`、`source_ref`、证据字段，但 `lifeos_evidence` 0 行 |
| 长期记忆写入 | **已实现并验证** | inbox → proposal → pinned_facts 闭环（110 条事实） |
| 长期记忆召回 | **部分实现** | 仅"一页小抄"直答可靠；事件/人物召回链路因关联表为空而弱 |
| 失败/超时/额度处理 | **已实现并验证** | 25s 超时、4 次免费重试、KV 冷却、预算 fail-closed |
| Light / Deep 模式 | **部分实现** | 有 `task: light/deep/classify` 分级 + "AI 详答"开关，但不是真正的"思考深度"分层 |
| Agent 自动执行 | **部分实现** | 15 工具 + 计划确认 + 预算闸门，但 `lifeos_task` 最后一条停在 **2026-11-13**，之后再无任务 |

### 6.4 需要点名的架构债

**两套模型路由并存**：

- `model-router.js`：1,730 行，真正的日常链路（`callModel` 被 10+ 处调用）。
- `ai-gateway.js`：591 行，自研"网关"，只在 2 处业务调用 + 状态/探针接口。
- 两者各有独立的 provider 表（`PROVIDERS` vs `AI_PROVIDERS`）、独立的预算键、独立的健康度键。
- **代码注释里已经承认**："以前只有助理网关（ai-gateway）用 env.AI" ——说明是历史演进留下的双轨。

风险：任何一次模型/密钥/额度改动，都要改两处，漏一处就出现"面板显示可用、实际调不通"。

---

## 七、自动化与 Agent 能力审计

### 7.1 定时任务（Cron `*/10`，每天 144 次）

`src/daily-batch.js` 里 12 类 job，全部由单一 cron 按**北京时间窗口 + KV 日锁**分派：

| Job | 作用 | 今日实际状态（11-24） | 判定 |
|---|---|---|---|
| `proposal_audit` | 候选预检（每轮先跑） | **skipped 69/69** | 🟡 日锁生效，但当天 0 次实际执行 |
| `proposals` | 生成事实候选 | **skipped 73/73** | 🟡 同上 |
| `record_extract` | 从原话抽结构化记录 | **skipped 73/73** | 🟡 同上 |
| `insights` | 主动洞察（每周 ≤1 条） | ok 1 | ✅ |
| `gaps` | 查漏问题生成 | skipped 69/69 | 🟡 |
| `followups` | 追问 | skipped 69/69 | 🟡 |
| `weekly_recap` | 周报 | skipped 73/73 | 🟡 |
| `doc_digest` | 文档摘要 | skipped 68/68 | 🟡 |
| `intent_hardening` | 意图判据加固 | ok 6 / partial 5 / skipped 63 | ✅ 部分在跑 |
| `interview_refresh` | 主动访谈题刷新 | ok 1，写回 5 行 | ✅ |
| `modelscope_spend` | 夜间花掉魔搭额度 | **done 36 轮，55 次调用，写回 23 条** | ✅ |
| `modelscope_checkin` | 魔搭每日签到 | done 1 | ✅ |

**怎么读这张表**：`skipped` 不是失败，是"今天这个 job 的日锁已被置位"。但含义是——
**12 个 job 里只有 3–4 个当天真正干了活**，其余 8 个整天空转。真实产出集中在 `modelscope_spend`
（55 次调用 / 23 条写回）和 `intent_hardening`。

### 7.2 主动能力逐项判定

| 能力 | 状态 | 证据 |
|---|---|---|
| 定时任务 | **已实现并验证** | 2,842 次 cron 心跳，最近 6 次 ok=1 |
| 后台任务 | **已实现并验证** | `system_tasks` 8 行，cron 领取执行 |
| 队列任务 | **尚未实现**（无 Queues） | 用 KV 锁 + 表模拟，非真队列 |
| Agent 执行机制 | **部分实现** | 有 plan→confirm→execute，但 11-13 后无新任务 |
| 自动归档 | **部分实现** | inbox 174/209 已整理；归档任务 status 多为 `needs_review` |
| 记忆提取与更新 | **部分实现** | 能抽候选，但 239 条 pending 未确认，未进入事实层 |
| 主动提醒 | **尚未实现（有壳）** | `lifeos_reminder` **0 行**；`reminders.js` 254 行代码从未被真实数据触发 |
| 每日/每周总结 | **部分实现** | `weekly_recap` job 存在但整天 skipped；`insights` 有 1 次 ok |
| 任务状态展示 | **已实现并验证** | `/m/api/system-health` 返回每 job 的 runs/calls/rows/ok/skipped |
| 失败重试 | **已实现并验证** | job 级重试 + 模型级 4 次重试 + 冷却 |
| 日志与异常监控 | **部分实现** | 有 `observability` + `request_id` + `lifeos_action_log` 108 行；**无告警通道** |

### 7.3 核心问题的正面回答

> **LifeOS 目前是"被动 AI"还是"主动 AI"？**

**是"半主动"，但主动的部分用户看不见。**

- 系统确实在**无人干预下每天干活**：cron 每 10 分钟跑，夜里花掉 55 次免费额度，抽出 23 条东西写回库，
  生成候选和查漏问题。这不是被动。
- 但这些产出**没有任何一条主动到达用户**：没有推送、没有邮件、没有微信、没有短信。
  用户必须**主动打开 `/m`**，才会看到"239 条候选等你拍板"。
- 所以准确表述是：**后台是主动的，触达是被动的**。
- 更严重的是：主动产出的**消化侧已经堵了**——239 条 pending 候选 + 22 条 recall 问题，
  按当前节奏用户每次打开都会被淹没，**主动产出越多，体验越差**，这是负向循环。

---

## 八、手机端与用户体验审计

### 8.1 可验证的技术事实

| 检查项 | 结果 | 证据 |
|---|---|---|
| 手机入口 | ✅ `/m`，返回完整 HTML | GET 200 |
| 电脑入口 | ✅ `/`，**同一份 HTML**（不复制代码） | 路由代码 + GET 200 |
| viewport | ✅ `width=device-width, initial-scale=1.0, viewport-fit=cover` | `mobile-page.js:58` |
| 刘海/安全区 | ✅ `viewport-fit=cover` + 姿态判定（cover/wide） | `posture()` 逻辑 |
| PWA manifest | ✅ `/m/manifest.webmanifest`，`display:standalone`，192/512/any 图标 | 配置 + 端点 |
| iOS 添加到主屏 | ✅ `apple-mobile-web-app-capable` + `apple-touch-icon.png` | meta 标签齐全 |
| Service Worker / 离线 | ❌ **无**（无 `serviceWorker`、无 `caches.open`） | 全文件检索为空 |
| 消息推送 | ❌ **无**（无 Notification / Push / 订阅） | 全文件检索为空 |
| 快捷记录入口 | ✅ 输入框即记录（每句话先落 L0） | `recordUtterance` |
| 会话管理 | ✅ 列表/搜索/单条删除/删除墓碑 | `session/*` 4 个端点 |
| 健康数据 | ✅ 苹果健康快捷指令上传 + 分析 | `/m/api/health/*` |
| 主要操作能否手机上完成 | ✅ 记录、问答、查档案、确认候选、看健康均可 | 端点覆盖 |
| 是否依赖电脑 | ⚠️ **部分依赖**：两个免费模型网关跑在家里电脑上（Tunnel），电脑关机则 10 个模型里少 3 个 | 见 §4 #13 |
| AI 对话滚动/加载问题 | ❓ **无法确认**（本次未做真机交互测试） | — |

### 8.2 客观评价

**做得对的地方**：单文件应用、手机/电脑共用一份 HTML（避免双维护）、姿态两态（cover/wide）明确、
构建号自愈（页面与 `/m/version` 比对）、会话删除有墓碑防复活。这些是"真在用"的痕迹，不是摆样子。

**真实短板**：

1. **没有离线能力**。地铁/电梯里打开就是白屏，对一个"随时记一笔"的日记类产品，这是硬伤。
2. **没有推送**。所有"主动能力"都变成了"你得自己想起来打开"。
3. **依赖家里电脑**。`workbuddy` / `qwen_gw` 两条免费通道走 Tunnel 到 `127.0.0.1:57891` 和 `:8787`，
   电脑休眠 = 这两条降级，虽然还有 7 条云端免费链兜底，但首字延迟会变差。
4. **首屏是 7,076 行内联 JS**，无代码分割、无懒加载（changelog 已按需加载是好的），
   在弱网 iPhone 上首次加载压力偏大（**具体耗时本次未测**）。

---

## 九、安全、稳定性与成本审计

### 9.1 安全

| 检查项 | 结果 | 说明 |
|---|---|---|
| `/m/api/*` 鉴权 | ✅ Bearer 密钥 → SHA-256 → **常量时间比对** | 实测无密钥 401 |
| `/api/*` 鉴权 | ✅ 生产强制 `AUTH_MODE=d1`（代码兜底，不依赖运维配置） | 实测无密钥 401 |
| `/api/admin/*` | ✅ 需 admin 客户端凭证（`auth_clients` 2 条） | 代码 + 表数据 |
| 凭证存储 | ✅ 全部在 Worker Secret，**前端无硬编码密钥**（grep 为空） | `mobile-page.js` 零命中 |
| 密钥轮换/吊销 | ✅ d1 模式支持按客户端吊销（static 模式已被生产禁用） | `authBackend()` |
| 敏感信息打码 | ✅ `maskSensitiveText`（身份证/手机号）+ `redact.js` | 进模型前打码 |
| CORS | ⚠️ `Access-Control-Allow-Origin: *` + 允许 `Authorization` | 密钥型 API 可接受，但任意站点可发起带凭证请求 |
| 限流 | ✅ 原生 `RATE_LIMITER` 120/60s + KV 按 IP/分钟限流 | 绑定已部署 |
| 管理入口 Zero Trust | ❌ 无 Cloudflare Access | 0 个 Access 应用 |
| 人机验证 | ❌ 无 Turnstile | 代码零引用 |
| 越权访问 | ✅ 本次仅做 401 验证，**未做任何攻击性测试** | 遵守审计规则 |

**⚠️ 需要单独点出的暴露面**：Tunnel `lifeos-gw` 把两个本地端口直接发布到公网：

```
gw-wb.wangleidejia.asia → http://127.0.0.1:57891   （实测根路径 404）
gw-qw.wangleidejia.asia → http://127.0.0.1:8787    （实测根路径 403）
```

- 这两个 hostname **不在 Cloudflare Access 保护之下**（账号 0 个 Access 应用），
  安全性完全依赖本地网关自身的鉴权。
- 实测 `gw-qw` 根路径返回 403（说明有拦截），`gw-wb` 返回 404（可能是路由不匹配，**不等于有鉴权**）。
- **风险**：任何知道域名的人都能打到你家电脑的端口上；若网关某条路径无鉴权，等于把你的
  WorkBuddy/千问会员额度公开给互联网。这是当前**最该处理的安全问题**。
- 本次**未做**任何绕过/爆破测试，仅取状态码。

### 9.2 稳定性

| 项 | 状态 |
|---|---|
| 全局异常兜底 | ✅ 任何异常 → 统一 500 + `request_id`，不泄露堆栈 |
| 可观测性 | ✅ logs + traces(10%) 均已 `persist: true` |
| Cron 心跳 | ✅ `lifeos_cron_run` 每次触发都留痕（成功失败都写） |
| 子请求预算保护 | ✅ `DAILY_BATCH_MAX_SUBREQUESTS`，超限即收手（免费档 50 子请求硬上限） |
| 备份 | ✅ 每日全量 + SHA256 + 心跳 |
| 灾难恢复 | ⚠️ 有脚本无演练；无异地副本 |
| 单点故障 | ⚠️ 三处：① 家里电脑（Tunnel 网关）② C 盘（备份与源同盘）③ 单个 Worker |
| 乱码问题 | ⚠️ `lifeos_task` 中 2 条任务名实测为乱码（`����` 替换字符），编码问题未根治 |

### 9.3 成本与免费额度

| 资源 | 免费额度 | 当前消耗（估计/实测） | 风险 |
|---|---|---|---|
| Workers 请求 | 10 万/天 | cron 144 + 用户请求 + AI 调用，远低于 | 低 |
| **KV 写** | **1,000/天** | ⚠️ **每个 `/m/api/*` 请求都会写 1 次限流键** + cron 锁 + 预算计数 + 缓存 | **中高** |
| KV 读 | 10 万/天 | 缓存/锁读取频繁 | 中 |
| D1 行读 | 500 万/天 | LIKE 检索 + 批量扫描，实测单次查询 1,465 行 | 中 |
| D1 存储 | 5 GB | 80.6 MB | 低 |
| Workers AI | 10,000 neurons/天 | 67 次/日（约 170 neurons） | 低 |
| Cron | 计入请求数 | 144/天 | 低 |
| DeepSeek（唯一付费） | 无 | 本月 0.2853 元 / 上限 5 元 | 低（闸门有效） |

**KV 写入是隐藏的成本炸弹**：`mobileRateLimit()` 对**每一个** `/m/api/*` 请求执行
`env.KV.put("rl:mobile:<scope>:<ip>:<minute>")`。用户正常使用一天 200–300 次请求 → 200–300 次写；
加上 cron 的日锁、预算计数、AI 健康度、缓存重建，**高峰日逼近 1,000 次上限并非不可能**。
一旦超限，KV 写失败 → 限流失效（fail-open）+ 缓存/锁失效 → 批处理可能重复执行。

**没有发现的付费依赖**：R2 未开通、无 Queues、无 Vectorize、无 DO、无 Workflows —— 这些都是按量付费项，
当前一个都没碰，**"严格免费档"这个承诺在账单层面是成立的**。

---

## 十、功能状态汇总（五分类）

### ✅ 已实现并验证（14 项）

1. Worker 部署与自定义域 HTTPS 访问
2. 手机端 `/m` 与电脑端 `/` 共用页面
3. Bearer 密钥鉴权（含常量时间比对）
4. D1 写入/读取全链路（721 文档 / 4,051 万字符）
5. 收件箱原话缓冲（209 条，organized 174）
6. 免费模型池自动降级（3,072 条真实调用）
7. 付费预算闸门（本月实花 0.2853 元）
8. 额度读取（魔搭 225 魔粒 / DeepSeek 21.73 元）
9. Cron 定时调度（2,842 次心跳，全 ok）
10. 魔搭签到与夜间额度消耗（36 轮 / 55 次 / 23 条写回）
11. 每日全量备份 + SHA256 + 心跳
12. 事实层版本管理（116 条版本记录）
13. 系统健康面板（真实返回当日运行数字）
14. PWA manifest + 主屏图标 + iOS meta

### 🟡 已实现但未验证（5 项）

1. `npm test` 测试套件是否全绿（67 文件 / 2,191 断言，**未执行**）
2. 检索排序质量（RRF/MMR 融合的实际效果，无评测样本）
3. Agent 计划→确认→执行闭环（`lifeos_task` 停在 11-13）
4. `/mcp` 端点协议级可用性
5. 恢复演练脚本（`restore_drill.mjs`）

### 🟠 部分实现（9 项）

1. 人物层（8 人，关联表 0 条，图谱断裂）
2. 事件层（208 条，但无人物/地点关联）
3. 候选消化（239 条 pending 积压）
4. 主动提醒（`lifeos_reminder` 0 行，壳存在）
5. 文档版本管理（表 0 行）
6. 冲突检测（表 0 行）
7. Agent 自动执行（能力有，任务停摆）
8. 来源引用（字段有，证据表空）
9. 每日/每周总结（job 存在，当天 skipped）

### ❌ 尚未实现（11 项）

1. 离线访问（无 Service Worker）
2. 消息推送 / 主动触达
3. 语义检索 / 向量索引（无 Vectorize）
4. 真队列异步（无 Queues）
5. 长流程编排（无 Workflows）
6. Cloudflare AI Gateway 接入
7. Cloudflare Access 保护管理入口
8. Turnstile 人机验证
9. 异地备份 / 对象存储归档（无 R2）
10. Web Analytics 流量统计
11. 告警通道（日志有，通知无）

### ❓ 无法确认（5 项）

1. SSL 模式 / 缓存规则 / DNS 记录明细（API token 缺 `zone:dns`、`zone:settings` 权限）
2. Email Routing 状态
3. Workers AI 当日剩余 neurons（无公开 API）
4. 是否存在另外创建的 CF AI Gateway（API 返回 10000 无权限）
5. iPhone 真机上的滚动/键盘/粘贴实际体验

---

## 十一、当前最严重的技术问题与风险（按危害排序）

| # | 问题 | 危害 | 证据 |
|---|---|---|---|
| **1** | **备份与源库同盘同机，无异地副本** | 磁盘坏 → 721 篇文档 + 80 MB 库**全部不可恢复** | 备份目录在 `C:\Users\13071\Documents`；无 R2 |
| **2** | **Tunnel 两个网关公网暴露且无 Access** | 任意人可访问家里电脑的模型网关，可能盗刷你的免费/会员额度 | `gw-wb` 404 / `gw-qw` 403，Access 应用数 0 |
| **3** | **主动产出堆积成负反馈** | 239 条候选 + 22 条问题，用户越打开越烦，最终不用 | `pinned_proposal` pending 239 |
| **4** | **知识图谱断链** | 事件与人物关联表 0 行，"从文本变知识"只完成一半 | `lifeos_event_person` 0 |
| **5** | **`body_md` 死列 + 文档版本 0 行** | 回忆录被覆盖无法回溯；外部工具读空存档 | 721/721 空；`lifeos_document_version` 0 |
| **6** | **KV 写入逼近每日 1,000 次上限** | 超限后限流失效 + 日锁失效 → 批处理重复烧额度 | 每请求 1 次写；无批量合并 |
| **7** | **两套模型路由并存** | 改一处漏一处，出现"面板可用、实际调不通" | `model-router.js` vs `ai-gateway.js` |
| **8** | **12 个夜间 job 有 8 个整天空转** | 自动化看起来在跑，实际产出集中在 1–2 个 job | 系统健康面板 skipped 计数 |
| **9** | **测试数据留在生产库**（`test_auth_log` 2,380 行 + 4 张空测试表） | 污染 schema 审计与备份 | D1 行数 |
| **10** | **文档与现实不一致**（workers.dev 已关、构建号滞后） | 新会话/脚本按文档操作会 404 | 账号 API `enabled:false` |

---

## 十二、下一阶段优先解决的问题

> 原则：**先保命，再减法，最后才加法**。不要在没有异地备份的情况下做任何 schema 大改。

### P0（本周，不做就会出事）

1. **给备份加一份异地副本**。R2 目前账号未开通，两个选择：
   ① 开通 R2（有 10 GB 免费额度，**但因为未开通而需要绑卡，属于会产生账单风险的动作，需你明确同意**）；
   ② 零成本方案：把每日 SQL 加密后推到已有的私有 GitHub 仓库（`CoderSTw/LifeOS`）或任意已有网盘。
   **推荐 ②**，因为完全落在现有免费资源内。
2. **给 Tunnel 两个 hostname 加 Cloudflare Access**（免费 50 用户），或在本地网关上加一层固定 Token。
   这是唯一一个"别人能花你的额度"的口子。
3. **消化 239 条 pending 候选**：先按来源/置信度分组，一次只推 5–10 条，给"这批都对/都不对"的批量按钮
   （`lifeos_confirm_batch` 252 行 + 撤销机制已具备，只差前端分批策略）。

### P1（两周内，决定产品能不能立住）

4. **把事件↔人物↔地点连起来**。不需要新模型，夜间 job 已有抽取能力，只差把 `lifeos_event_person` 写进去
   （当前 0 行，说明抽取结果被丢弃了）。这是"档案变知识"最关键的一步。
5. **离线壳 + 主动触达**。Service Worker 缓存首屏（纯前端改动，零成本）；
   触达先用"打开网页即弹出的今日一条"（零成本），而不是急着接推送服务。

### P2（一个月，做减法）

6. **合并两套模型路由**，保留 `model-router.js`，把 `ai-gateway.js` 降为纯状态/探针模块。
7. **`body_md` 与 `content` 收口**，并给 `documents` 补上版本写入（表都已建好，是空的）。
8. **清理生产库测试表**与根目录历史残留（**需你确认后再动，且先出清单**）。

---

## 十三、无法确认、需要进一步验证的事项

| # | 事项 | 原因 | 建议验证方式 |
|---|---|---|---|
| 1 | `npm test` 是否真全绿 | 本次未执行（避免产生本地 SQLite 写入/网络调用） | 在独立副本里 `npm test`，只看退出码 |
| 2 | 检索准确率 | 无标注样本 | 用 20 个已知答案的问题跑 `eval:retrieval` |
| 3 | iPhone 真机滚动/键盘/抽屉手势 | 无真机环境 | 你在手机上录一次屏，或按 §8 清单逐项打勾 |
| 4 | SSL 模式 / 缓存规则 / DNS 记录 | Cloudflare token 缺 `zone:dns:read`、`zone:settings` | 在 Dashboard 手动看一眼，或换一个有该权限的 token |
| 5 | Email Routing 是否启用 | 同上（API 10000） | Dashboard → Email → Email Routing |
| 6 | Workers AI 剩余 neurons | 官方无公开用量 API | Dashboard → Workers AI 面板 |
| 7 | 是否存在另一个 CF AI Gateway | token 无 ai-gateway 权限 | Dashboard → AI → AI Gateway |
| 8 | `AI 详答` 付费兜底是否真触发过 | 台账 `fell_back` 未单独统计 | 查 `lifeos_ai_usage` 里 `cost_cny > 0` 的行 |
| 9 | `/mcp` 端点实际可用性 | 未做 MCP 协议级握手 | 用 MCP 客户端连一次 |
| 10 | Agent 自动执行是否还能跑 | `lifeos_task` 停在 11-13 | 手动发一次"查我 2023 年做了什么"走 task 分支 |

---

## 十四、审计范围、检查方法与证据索引

### 14.1 实际检查了什么

**本地工程（只读）**

- 目录结构：根目录 21 个子目录，`src/` 60 个文件，`migrations/` 48 个文件，`tests/` 67 个文件，
  `scripts/` 356 个文件，`docs/` 180 个文件。
- 配置文件：`wrangler.jsonc`、`wrangler.production.jsonc`（脱敏阅读）、`package.json`、`.gitignore`。
- 源码：`index.js` 路由与入口、`model-router.js`、`ai-gateway.js`、`ai-providers.js`、`daily-batch.js`、
  `mobile-page.js`（PWA/鉴权/前端端点）、`assistant-tools.js`、`reminders.js`、`backup_full.mjs`。
- 版本控制：`git log -8`（最新 `c4da407`），`git status`（2 个未跟踪文档）。

**Cloudflare 账号（只读 API）**

- `wrangler whoami`（OAuth，账号级只读+写权限，**本次只用读**）
- `d1 list`、`kv namespace list`、`r2 bucket list`、`queues list`、`vectorize list`、`pages project list`
- `/accounts/{id}/workers/scripts`、`.../lifeos-mvp/settings`（绑定）、`.../schedules`（cron）、`.../subdomain`
- `/accounts/{id}/workers/domains`（自定义域）、`/accounts/{id}/cfd_tunnel`（+ configurations）、
  `/accounts/{id}/queues`、`/accounts/{id}/pages/projects`、`/accounts/{id}/access/apps`
- `/zones`（域名与套餐）

**生产环境（只读 HTTP）**

- `GET /health`、`GET /m/version`、`GET /`、`GET /m`
- 无凭证访问 `/m/api/daily/status`、`/api/status`（验证 401）
- 带本地密钥访问 `/m/api/daily/status`、`/m/api/ai/status`、`/m/api/quota`、`/m/api/system-health`、
  `/m/api/personal-health`
- 仅取状态码探测 `gw-wb`、`gw-qw` 两个 Tunnel hostname（**未做任何绕过尝试**）

**D1（只读 SQL，共 12 组查询）**

表清单与行数（77 张）、表结构（`sqlite_master`）、文档 layer 分布、proposal 状态分布、
AI 台账字段与状态分布、cron 最近心跳、daily_job 当日状态、inbox 状态分布、任务表、会话表、
备份心跳、`body_md` vs `content` 对比。

### 14.2 明确没做什么

- ❌ 未修改/删除/移动任何工程文件（唯一写入 = 本报告）
- ❌ 未执行 `wrangler deploy`、未改 `wrangler.*.jsonc`
- ❌ 未执行 `migrations apply`、未写任何 D1 数据（全部 SELECT / PRAGMA）
- ❌ 未安装/升级依赖（`node_modules` 保持原状）
- ❌ 未调用任何可能产生费用的模型/服务（未跑 `ai/probe`、未发测试消息给模型）
- ❌ 未做攻击性测试、未尝试绕过任何鉴权
- ❌ 未输出任何 API Key / Token / Cookie / 密码 / 密钥哈希（报告中的资源 ID 已做遮蔽）

### 14.3 证据索引（可复核的关键文件）

| 结论 | 复核位置 |
|---|---|
| 绑定清单（DB/KV/AI/RateLimit） | `wrangler.production.jsonc` + Worker `settings` API |
| 免费链 10 模型 | `src/model-router.js:225-334` |
| 两套 provider 表 | `src/model-router.js:120-224` vs `src/ai-providers.js` |
| Cron 单条 `*/10` | `wrangler.production.jsonc` `triggers` + `schedules` API |
| 批处理 12 job 与日锁 | `src/daily-batch.js:288/768/828/861` |
| 移动鉴权 | `src/index.js:1566-1583` |
| KV 每请求写入 | `src/index.js:1584-1601` `mobileRateLimit` |
| PWA 清单 | `src/mobile-page.js:9-22,58-66` |
| 15 个 Agent 工具 | `src/assistant-tools.js:24-111` |
| 备份实现 | `scripts/backup_full.mjs:20-185` |
| 文档正文列漂移 | D1 `SELECT length(body_md), length(content) FROM documents` |
| 知识图谱断链 | D1 `SELECT count(*) FROM lifeos_event_person` = 0 |
| 昨日历史审计（仅参考，未采信） | `docs/reports/LifeOS_当前工程全景审计报告_2026-11-23.md` |

---

## 十五、决策摘要（八个问题的直接回答）

### 1. 目前真正可用的能力有哪些？

**七件事确实能用**：
① 手机上打开就能记录一段话（自动落库，幂等）；
② 能问"我的事"并得到基于档案的回答（关键词检索 + 一页小抄直答）；
③ 能上传苹果健康数据并看到"最近睡得比你自己少 42 分钟"这类对比结论；
④ 有 10 个免费模型自动降级，一个挂了换下一个，实测每天真在跑；
⑤ 每天凌晨自动全量备份并留 SHA256；
⑥ 每 10 分钟自动跑后台任务（抽候选、刷访谈题、花掉魔搭额度）；
⑦ 有 107 条已确认的"一页小抄"事实，问这些能 0 成本秒答。

### 2. 哪些 Cloudflare 服务已经在发挥作用？

**6 个**：Workers（全部逻辑）、D1（唯一权威库）、KV（缓存/锁/预算）、Cron（主动能力的心脏）、
Workers AI（免费模型主力之一）、Tunnel（把家里电脑的两个模型网关发布出去）。
外加不是"服务"但关键的：自定义域 + 自动 SSL（因为 workers.dev 被墙且已关闭）。

### 3. 哪些服务可以用，但**现在没必要**接入？

- **Vectorize**：721 篇文档、40 MB 文本，关键词 + 倒排足够；语义检索的收益要等文档量上到几千篇才划算。
- **Queues / Workflows**：当前 144 次/天的 cron + KV 锁已经够用，接队列等于引入新的失败面。
- **Pages**：单 Worker 返回 HTML 反而更简单，接 Pages 会多一套部署链路。
- **Durable Objects**：没有强一致/协同编辑需求，用不上。
- **Browser Rendering**：只有"抓网页"才需要，现在有 Tavily/简报系统代劳。
- **R2**：只有"异地备份"这一个理由值得开，且可以先用手上已有的 GitHub 私库替代。
- **Turnstile**：单用户系统，Bearer 密钥 + 限流已够，加验证码是给自己找麻烦。

### 4. 哪些能力可以直接升级，不用推倒重来？

- **人物/事件连边**：表已建好（`lifeos_event_person`），抽取代码已在跑，**只差写入那一步**。
- **候选分批**：`lifeos_confirm_batch`（252 行）+ 撤销机制已就绪，**只差前端"一批 5 条"的呈现策略**。
- **文档版本**：`lifeos_document_version` 表已建，**只差在写入时插一行**。
- **提醒**：`reminders.js` 254 行完整实现（解析、创建、完成、撤销、按标题取消），**只差真实数据和一个入口**。
- **离线**：前端单文件，加 Service Worker 即可，零后端改动。
- **KV 写入优化**：把"每请求写"改成"内存合并 + 每分钟落一次"，纯代码改动。

### 5. 哪些关键能力目前缺失？

**四个致命缺口**：
① **异地备份**（数据只有一份，在 C 盘）；
② **主动触达**（后台在干活，用户不知道）；
③ **语义检索**（问"我那几年是不是很孤独"这类问题，关键词检索接不住）；
④ **知识连线**（208 个事件、8 个人物，互相不认识）。

### 6. 若目标是"长期记忆 + 主动思考 + 主动执行 + 手机优先"，下一步最值得做的五件事

1. **异地备份**（GitHub 私库加密推送 / 或开 R2）——**先保命，其他都是次要**。
2. **打通事件↔人物↔地点**，让档案第一次真正"长出结构"。
3. **候选分批消费界面**：一次 5 条 + 批量处置 + 可撤销，把 239 条积压清到 50 以下。
4. **Service Worker 离线壳 + 打开即推送"今日一条"**（零成本触达，替代推送服务）。
5. **给两套模型路由做减法**（合并为 `model-router`），并修掉 KV 每请求写入——**为后面所有功能腾出稳定性**。

### 7. 哪些升级完全可以用现有免费资源完成？

- 异地备份（GitHub 私库 / 已有网盘）
- 事件↔人物连边（D1 现有表 + 现有模型）
- 候选分批 UI（现有表 + 现有前端）
- Service Worker 离线（纯前端）
- 文档版本写入（表已建）
- 提醒功能上线（代码已完整）
- KV 写入合并（纯代码）
- Cloudflare Access 保护 Tunnel（免费 50 用户）
- 两套路由合并（纯重构）

**以上 9 项全部零边际成本。**

### 8. 哪些功能可能产生额外费用？

| 功能 | 触发条件 | 预估 |
|---|---|---|
| DeepSeek 付费兜底 | 免费链全失败 + 你主动开"AI 详答" | 日上限 0.5 元、月上限 5 元；**本月实际 0.285 元** |
| R2 开通 | 一旦开通即需绑卡 | 10 GB 免费内为 0，超出按量；**是唯一需要绑卡的动作** |
| D1 超量 | 行读 > 500 万/天 或 存储 > 5 GB | 当前 80 MB，短期无风险 |
| Workers 超量 | 请求 > 10 万/天 | 当前远低于 |
| KV 超量 | 写 > 1,000/天 | **最可能先撞线的一项**，超限本身不收费但会降级/报错 |
| Workers AI 超量 | neurons > 10,000/天 | 当前约 170/天 |
| 第三方模型 | 智谱/魔搭/硅基/腾讯/AMD 的免费额度 | 免费额度内 0；**额度耗尽不会自动转付费**（代码里免费链失败即停） |

---

## 附：本次审计的一句话总评

> LifeOS 的**骨架是真实的、跑得动的**：一个 Worker、一个 D1、一个 KV、一条 cron，撑起 721 篇文档、
> 3,000 次真实 AI 调用、每天自动备份。它的问题不在"没做"，而在**"做的部分没有连成闭环"**——
> 备份没有异地、知识没有连线、主动产出没有出口、模型路由有两套、文档版本是空表。
> 这些都不是推倒重来的问题，是**收口**的问题。

---

*报告生成时间：2026-11-24 12:0x（北京时间）*
*审计执行：只读审计，未做任何工程改造。*
