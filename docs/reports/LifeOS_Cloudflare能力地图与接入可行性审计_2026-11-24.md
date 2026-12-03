# LifeOS × Cloudflare 能力地图与接入可行性审计

- **审计日期**：2026-11-24（北京时间）
- **审计对象**：`C:\Users\13071\Documents\LifeOS-Cloud` + Cloudflare 账号 `w13071238644@gmail.com`（Free 套餐）
- **审计性质**：只读。未修改代码/配置/资源，未部署，未执行费用性测试。
- **核心问题**：还能用 Cloudflare 的哪些能力，把 LifeOS 从"个人档案问答系统"升级为
  "能自主感知、后台执行、持续记忆、主动交付结果的个人 AI 系统"？
- **配套阅读**：同仓库根目录 `LifeOS_工程与Cloudflare能力全面审计报告_2026-11-24.md`（当日工程全景审计）
- **标注口径**：✅ 实测验证 / 🟡 代码或文档存在但未实测 / ❌ 确认不存在 / ❓ 无法确认

---

## 第一部分：LifeOS 现状审计（全部重新验证，不沿用历史结论）

### 1.1 Workers

| 项 | 实测结果 |
|---|---|
| Worker 数量 | **1 个**：`lifeos-mvp`（账号下无其他 Worker） |
| handlers | `fetch` + `scheduled`（账号 API 实测） |
| 职责 | 全部业务：HTTP API（167 条路由）、手机端页面、批处理、鉴权、模型路由 |
| 部署 | 修改于 2026-11-24T02:04Z，构建 `2026-11-24T01:42:00Z` |
| workers.dev | **已关闭**（`enabled:false`），真实入口 `lifeos.wangleidejia.asia` |
| 免费限制对照 | 请求 10 万/天（当前远未触及）；**子请求 50/请求是硬约束**，代码已用 `DAILY_BATCH_MAX_SUBREQUESTS` 刹车 |

### 1.2 D1

- 1 个库 `lifeos-v2`（80.6 MB，77 表 + 3 视图），唯一权威。免费额度：行读 500 万/天、行写 10 万/天、存储 5 GB——**行写额度是最需要先建立监控的**（夜间批量写回 + 每次上传都吃额度，目前无每日行写统计面板）。
- 主要读写入口：`src/index.js`（业务）、`src/authority.js`（写入协议）、`src/daily-batch.js`（派生）、`scripts/*.mjs`（运维）。

### 1.3 KV

- 1 个命名空间，57 处代码调用。用途：限流计数、日锁、预算计数、检索倒排（`pidx:manifest` + 105 分片）、会话墓碑、冷却表。
- **对上次报告结论的修正**：`mobileRateLimit`（每请求 1 次 KV.put）**不是每个请求都触发**，实测挂在 14 个端点上（inbox/ask/assistant/model_test/quota/probe/session_save 等）。读写估算：单用户日请求几百次，写集中在限流与缓存重建，**距 1,000 写/天的免费上限尚有裕量，但缺乏直接用量证据**（KV 用量在 Dashboard 才能看，本次 token 查不到 → ❓ 待用户确认）。

### 1.4 Cron

- 仅 1 条 `*/10 * * * *`（免费账号上限 5 条），`lifeos_cron_run` 累计 2,842 次，最近 6 次全部 ok。
- 12 个 job 共享一个 cron，靠北京时间窗口 + KV 日锁分派；**实测当日仅 3–4 个 job 真正执行**，其余整天空转（`skipped` 占多数）。cron 单次 wall time 上限 15 分钟，`forceNarrative` 同步跑接近此预算。

### 1.5 Workers AI

- 绑定存在（`type:"ai"`，project `<catalog>`）。`/m/api/ai/status` 实测暴露 3 个模型：`@cf/zai-org/glm-4.7-flash`、`@cf/qwen/qwen3-30b-a3b-fp8`、`@cf/meta/llama-3.1-8b-instruct-fp8-fast`。
- 实际运行证据：`lifeos_ai_usage` 11-23 单日 67 次调用（免费链第 10 位 + 夜间批量主力）。额度 10,000 neurons/天（官方文档 2026-11-24 复核，超出后 Free 计划**报错失败而非计费**）。

### 1.6 模型路由是否重复 —— **是，重新确认**

- `src/model-router.js`（1,730 行，`FREE_CHAIN` 10 模型）= 日常主链路，10+ 处调用；
- `src/ai-gateway.js`（591 行）+ `src/ai-providers.js`（313 行）= 第二套 provider 表 + 独立预算/健康键，仅 2 处业务调用 + 状态/探针接口。
- 两套各有 provider 常量、成本估算、冷却机制，长期必然漂移。**合并是纯重构，零云资源成本，应排入近期计划**（详见 P1-5）。

### 1.7 Tunnel

- `lifeos-gw`，状态 healthy，2 条连接。本地配置 ingress：
  `gw-wb.wangleidejia.asia → 127.0.0.1:57891`（WorkBuddy 网关）、`gw-qw.wangleidejia.asia → 127.0.0.1:8787`（千问办公网关）。
- **两个 hostname 均无 Cloudflare Access 保护**（账号 Access 应用数 0，实测）。裸暴露给公网，仅靠本地网关自身鉴权（实测 `gw-qw` 根路径 403、`gw-wb` 404，不等于可靠鉴权）。

### 1.8 前端 / PWA

- `/m` 与 `/` 共享同一份 7,076 行内联 HTML（`src/mobile-page.js`）。
- ✅ manifest + apple-touch-icon + viewport-fit=cover；
- ❌ **无 Service Worker、无离线缓存、无 Web Push 订阅**（全文件检索零命中）——"只有 Manifest，没有完整离线能力"这一历史结论**仍然成立**。

### 1.9 后台 Agent / 自动化

- 12 类批处理 job 在跑（见 1.4），但**"Agent 自动执行"自 2026-11-13 后无新任务**（`lifeos_task` 最新记录停在 11-13，含 2 条乱码行）。
- 工具层 `assistant-tools.js`（15 工具、三级权限、plan→确认→执行）代码完整，从未有生产端运行证据 → 🟡。

### 1.10 备份

- 每日自动全量 dump（81.6 MB SQL + SHA256 + manifest）→ `C:\Users\13071\Documents\lifeos-backups`，736 MB；心跳 `lifeos_backup_heartbeat` 当日 ok。**无异地副本**（R2 不可用，见 2.F）。

### 1.11 历史线索逐条复核结果

| 线索 | 复核结论 |
|---|---|
| model-router / ai-providers 重复 | **仍重复**（1.6） |
| `lifeos_event_person` 无有效数据 | **仍为 0 行**（208 事件 × 8 人物，关联未写入） |
| `lifeos_document_version` 是否写入版本 | **仍为 0 行**，文档版本管理未启用 |
| `reminders.js` 无实际入口 | **结论修正**：入口存在（`index.js:5918/5934/5958` 解析"提醒我…"并建卡），但 `lifeos_reminder` **0 行** —— 功能从未被用户真实触发过 |
| 候选记忆全流程（提取→审核→确认→入库） | **闭环存在**：pending 239 / accepted 102 / rejected 5 / dismissed 156，`confirm_cards` 95、`lifeos_confirm_batch` 252、`pinned_facts` 110 + 版本 116。提取✅ 审核✅ 确认✅ 入库✅，**卡点在吞吐**（239 条积压） |
| `body_md` vs `content` 不一致 | **仍不一致**：`body_md` 721/721 全空，正文在 `content`（719/721） |
| KV 每请求写入 | **部分修正**：仅 14 个端点触发写（非全部请求）；绝对量距 1,000/天上限有裕量，**真实余量待 Dashboard 确认** ❓ |
| PWA 只有 Manifest 无离线 | **成立**（1.8） |

### 1.12 关于 Tailscale

任务书中提到"是否与现有 Tailscale 使用方式冲突"。**本工程代码、配置与文档中未发现任何 Tailscale 痕迹**（grep 零命中）。若 Tailscale 装在手机上，它与 Cloudflare Access 是两套互不知晓的通道，不冲突但可能重复建设 → ❓ 待用户确认是否存在此用法。

---

## 第二部分：Cloudflare 能力逐项研究与接入判定

> 所有额度数字均来自 Cloudflare 官方文档，查询日期 2026-11-24，来源链接见第十二节。
> "能否使用"按 Free 套餐 + 本账号实测绑定判定，不把"有免费额度"当作"本账号一定能用"。

### A. AI Gateway

**现状**：❌ 未接入。代码零引用 `gateway.ai.cloudflare.com`；账号查询该端点返回认证错误，无权限确认是否曾创建（❓）。`ai-gateway.js` 是自研模块，与 CF 产品无关。

**官方额度（2026-11-24 复核）**：Free 计划每账号 **10 个 gateway**；缓存 TTL 最长 1 个月；2026-09-24 之后新客户的日志按 **Workers Logs** 的限额/定价计（具体行数本次未展开核实 → ❓ 待验证）；BYOK 用自己的 provider key 不经 Unified Billing。

**对 LifeOS 的价值判定**：**低—中**。
- LifeOS 已有 `lifeos_ai_usage` 台账、冷却、预算闸门、10 级降级链——AI Gateway 的日志/限流/缓存功能与现有能力**重叠约 70%**。
- 真正增量价值只有两点：① 免费响应缓存（对重复的固定 prompt 可省额度，但 LifeOS 请求多为长上下文一次性，命中率存疑）；② 把 provider 探活统一到一个面板。
- **不解决任何当前痛点**，接入还要把所有模型流量绕道，违背"保留现有备用链"原则。
- **判定：P3 不接入**。先把两套自研路由合并（见 P1-5），那是 AI Gateway 该做的事的正确版本。

### B. Queues

**现状**：❌ 账号 0 队列（实测），代码无引用。

**官方额度（Free）**：**10,000 操作/天**（1 条消息 ≈ 写+读+删 3 操作 → **约 3,300 任务/天**）；消息保留 **24 小时不可配**；重试最多 100 次、支持退避与**死信队列（DLQ）**；消费者批最多 100 条、batch 等待最长 60s；消费者单次 wall time 15 分钟；消费者就是 Worker，**无需绑卡**。

**与 LifeOS 的匹配度**：**高**。当前 `*/10` cron 轮询 `lifeos_daily_job` + KV 日锁模拟队列，存在三个真问题，恰好是 Queues 的原生能力：

| 现状问题 | Queues 对应能力 |
|---|---|
| 12 个 job 挤一条 cron，互相抢 15 分钟预算，8 个整天空转 | 消息解耦：产生即入队，消费者独立运行 |
| 失败只记 status，靠下一轮碰运气重来 | 自动重试 + DLQ（垃圾候选落 DLQ 而非无限重扫） |
| 子请求 50/请求限制靠手工刹车 | 消费者天然每条消息一个新预算，批量拆细 |

**八个候选任务的入队判定**：

| 任务 | 入队? | 理由 |
|---|---|---|
| 1 新增档案解析 | ✅ | 每次上传后 fan-out 解析消息 |
| 2 人物/地点/事件提取 | ✅ | 最适合：按 chunk 一条消息，天然并行+重试 |
| 3 候选记忆生成 | ✅ | 同上 |
| 4 档案重复检查 | ✅（低优先） | 数据量小，cron 也够 |
| 5 档案矛盾检查 | ✅（低优先） | 同上 |
| 6 摘要生成 | ✅ | 长文档切片摘要 |
| 7 记忆关联更新 | ⚠️ 暂缓 | 需要事件↔人物先有数据 |
| 8 周报/定期分析 | ❌ 保持 cron | 定时语义用 Cron 更直白 |

**关键提醒（任务书已点到）**：队列**不能替代 D1 任务记录**。消息 24 小时即过期，
所以必须保留"消息只携带 `job_id`，状态真相在 D1"的模式——现有 `lifeos_daily_job` 表就是现成的真相源，改造是**加法不是替换**。幂等已有 `content_hash`/`ai_marker`/日锁，重复消费风险可控。

**预计用量**：按当前每天几百条消息级任务，约 1,000–2,000 操作/天，**免费额度内**。

### C. Workflows

**现状**：❌ 未使用。

**官方额度（Free，2026-11-24 复核）**：步骤 **3,000/天**；状态存储 1 GB-month；单实例最多 1,024 步；**`step.sleep` 最长 365 天**；**`waitForEvent` 支持等待外部事件**（等待中的实例不占并发额度）；重试 10,000 次/步；wall time 每步不限、**CPU 每步仅 10 ms（Free）**；并发实例 100。2026-08-10 起开始计量计费，但 Free 额度不变。

**三个重点场景判定**：

| 场景 | 适配度 | 设计要点 |
|---|---|---|
| 场景一：新增个人记忆（接收→提取→查重→冲突→**等确认**→入库） | **极高** | `waitForEvent("user_confirm")` 正对 LifeOS"模型只做候选、确认权在人"的红线；等待期 sleep 不计 CPU、不占并发，等几天都行 |
| 场景二：每周档案整理 | 中 | 步骤少、顺序固定，cron + 队列表已能做；用 Workflows 收益是失败续跑 |
| 场景三：复杂任务拆分执行（Agent） | **高** | 正是 Agent 停摆（11-13 后无任务）缺的持久执行引擎；子任务失败自动续，状态可查 |

**风险与边界**：Free 每步 CPU 10 ms——**每步只做"取数据/调模型/落库"这类 I/O，解析和打分放 step 内 fetch/D1 侧**（网络等待不计 CPU）；单实例 1,024 步对单用户足够；实例完成态只保 3 天，重要结论必须落 D1。
**它适合承担"长流程 + 等确认"的编排骨架；普通短任务继续走 Worker+D1，不要过度迁移。**

**预计用量**：单用户场景每天几十实例 × 5–10 步 ≈ 数百步/天，**免费额度内**。

### D. Browser Rendering / Browser Run

**现状**：❌ 未使用（代码无 `MYBROWSER`/browser-run 引用；历史图标是当年本地 Chrome 渲染的产物）。

**官方（2026-11-24 复核）**：产品已更名 **Browser Run**。Free：**10 分钟浏览器时间/天**；Quick Actions（截图/内容/markdown 提取等）1 请求/10 秒；`/crawl` 每天 5 个任务、每个最多 100 页；浏览器超时 60s（`keep_alive` 可延至 20 分钟）。**无需绑卡**。

**能力区分**（按任务书要求明确）：
- 普通 HTTP fetch：静态页可以，**LifeOS 现在走 Tavily/InstaBox 做的就是这层**；
- Quick Actions `/content`、`/markdown`：**动态 JS 页渲染后提取正文**——正对"知乎导入、网页收藏"这类 JS 重度站点；
- Puppeteer/Playwright 会话：登录态、点击、翻页，10 分钟/天只够轻量交互。

**判定**：对"网页收藏→档案"链路有**明确价值**（知乎这类页面普通 fetch 拿不到正文），但**先确认 InstaBox/Tavily 现有链路覆盖率**再决定。若近期有网页导入需求 → P2 试点（每天 10 分钟 ≈ 30–60 页，个人规模够用）；无需求 → P3。

### E. Vectorize

**现状**：❌ 账号 0 索引（实测）。项目历史文档明确记载曾评估后放弃（`docs/CHANGELOG.md`："向量检索放弃"；`LIFEOS_V3_EXECUTION_LOG.md` 记录放弃原因是 3.9 万段 × 嵌入 = 约 2 万次子请求，撞 50 子请求/请求限制）。

**官方额度（Free）**：100 索引/账号；**存储 500 万维度**；查询 3,000 万维度/月；命名空间 1,000。嵌入用 Workers AI（bge 类模型），共享 10,000 neurons/天。

**规模测算（以实测数据为准）**：721 篇文档 / 4,051 万字符。
- 按 1,000 字/片 ≈ **4 万片**。bge-m3 1024 维 → 4,000 万维度，**超免费存储额度 8 倍**；
- 按 768 维小模型 + 3,000 字/片 ≈ 1.4 万片 × 768 ≈ 1,070 万维度，仍超 500 万；
- 若只对**curated 257 篇 + 事件 208 条 + 事实 110 条**建索引（约 2,000–3,000 片 × 768 维 ≈ 230 万维度）→ **免费额度内**，且正是问答最常命中的层。
- 嵌入子请求问题：4 万次嵌入需拆成 **800+ 轮 cron** 或队列消费者串行批处理（50 子请求/请求限制仍在）——Workflows/Queues 恰好解决预算问题，**这三项是组合拳不是单选**。

**判定（按任务书要求做小验证方案，不为用而用）**：

| 方案 | 做法 | 通过标准 |
|---|---|---|
| 基线 | 现有 LIKE + deck 倒排 | 记录 20 个"语义问题"命中率 |
| 改进 A（零新组件） | 中文 bigram 影子列（`OPTIMIZATION_ROADMAP.md` 已有此思路）+ 现有融合打分 | 命中率提升 ≥50% → **可以不引 Vectorize** |
| 改进 B | curated 层 768 维小索引 + hybrid 融合 | A+B 明显优于 A 才转正 |
| 结论规则 | **改进 A 达标则 Vectorize 定为 P3 封存** | 避免 4 万片全量向量化的额度与子请求泥潭 |

### F. R2

**现状**：❌ **账号未开通**（API 实测错误码 10042 "Please enable R2 through the Cloudflare Dashboard"）。生产配置已整段移除 r2_buckets，代码有降级分支（10 处 `env.BUCKET` 引用不报错）。

**官方额度**：10 GB-month 存储 / Class A 100 万 / Class B 1,000 万 / **egress 免费**。超出的备份需求测算：81.6 MB/天 × 保留 7 份日备 + 4 份周备 ≈ **0.9 GB**，免费额度绰绰有余——**R2 本是最干净的异地备份方案**。

**但**：开通 R2 需要在 Dashboard 添加支付方式，**用户此前无法完成支付验证，这是硬约束。本报告不得也不将"绑卡成功"作为任何方案的前提。**

**异地备份替代方案（不依赖 R2）**：

| 方案 | 成本 | 隐私处理 | 评价 |
|---|---|---|---|
| **私有 GitHub 仓库 + age/GPG 加密推送** | 0 | 加密后推送，密钥只在本地 | **推荐 P0**：仓库已有（`CoderSTw/LifeOS`），复用现有凭据 |
| D1 官方导出 + 任意网盘 | 0 | 网盘可见明文，需先本地加密 | 可行，但多一个账号体系 |
| 家里第二块硬盘（Tunnel 机器上 rsync） | 0 | 本地加密 | 防误删不防火灾/偷盗 |
| R2 | 0（免费内） | 服务端再加密 | 支付验证解决后可无缝升级（代码已预留） |

### G. Access

**现状**：❌ 0 应用（实测），而 Tunnel 两个模型网关 hostname 正在公网裸奔（1.7）。

**官方额度**：Zero Trust **Free 计划 50 用户永久免费**（官方定价页 2026-11-24 复核）。

**对 LifeOS 的判定**：
- **适合保护对象**：`gw-wb`/`gw-qw` 两个网关 hostname（挡公网扫描与盗刷），以及可选的管理路径。
- **不影响手机访问**：`lifeos.wangleidejia.asia` 主站**不加** Access（手机 Bearer 密钥体系已验证可用）；网关 hostname 用 **Service Token** 方式让 Worker 的 fetch 带凭证通过，人不需要登录——**手机端体验零感知**。
- **与现有 Bearer 认证不重复**：Bearer 管"谁能用 LifeOS 功能"，Access 管"谁能连到你家电脑的模型 API"，是两个不同的门。
- **与 Tailscale**：项目中未发现 Tailscale（1.12）；即便存在也不冲突。
- 代价：wrangler 配置 + 一次性登录 Google 身份 + Worker fetch 加两个 secret（`CF_ACCESS_CLIENT_ID/SECRET`），难度低。
- **判定：P0，本次审计中性价比最高的安全项。**

### H. Durable Objects

**现状**：❌ 未使用。

**官方**：Free 计划**只开放 SQLite 后端** DO（KV 后端仅 Paid 保留）；账号 100 个类、5 GB 存储。

**需求判定**：LifeOS 是单用户系统，现有 KV 锁 + D1 任务表已覆盖协调需求；项目文档自己也写过"流式明确不引入 DO"。**唯一潜在场景是 Web Push 的订阅管理 + 定时器（Alarm）**，但推送订阅直接存 D1 即可，Alarm 的定时能力已由 `*/10` cron 覆盖。**无明确需求 → P3 暂缓，不为架构复杂化增加组件。**

### I. Hyperdrive

**官方**：Free 10 万查询/天，用于给**外部 Postgres/MySQL 做连接池/缓存**。LifeOS 数据在 D1，**没有可加速的对象。判定：完全不适用，P3（永久搁置直至迁库）。**

### J. Workers AI（增量的部分）

已接入（1.5）。**增量价值点**：embedding 模型（bge-m3 等）是 Vectorize 验证方案的前提能力；`@cf/zai-org/glm-4.7-flash` 已在目录但日常链只用 llama-fast——可参与路由调优。无需新接入动作。

### K. Cron Triggers

已用满核心场景（1.4）。免费账号 5 条上限，当前 1 条。**若 Queues/Workflows 接入，部分时间窗口逻辑可以归还给更直白的 2–3 条 cron**（如 06:00 签到、21:00 索引），无需担心预算。

### L. 其他发现的能力（任务书要求主动搜索）

| 能力 | 免费性 | 对 LifeOS 的价值 | 判定 |
|---|---|---|---|
| **Workers Web Push API**（PushSubscription + 苹果/谷歌推送端点） | 免费（计入 Workers 请求） | **补上"主动交付"最后一米**：iOS 16.4+ 要求 PWA 已安装到主屏——LifeOS 恰好引导添加主屏，条件吻合。批处理产出后 Worker 直接推一条 | **P1，本次审计最重要的发现之一**（❓ 需 iPhone 真机验证订阅存活） |
| Email Routing + Workers 邮件发送（Beta） | 邮件路由免费；发送 Beta 需验证 | "每日晨报发邮件"是推送之外的第二触达；域名现成（wangleidejia.asia） | P2，Beta 状态先观察 |
| **Analytics Engine** | Free 1,000 万行写入/月 | 把 `lifeos_ai_usage` 的时序部分（延迟、token、成本曲线）搬过去，给 KV 写入压力松绑 + 免费 Grafana 面板 | P2 可选项 |
| Workers 静态资源绑定 | 免费 | manifest/图标外移，减小 Worker 体积 | P3（收益太小） |
| Service Bindings | 免费 | 拆分 10,069 行的 index.js 为多 Worker | P3 架构远期 |
| Agents SDK（DO 之上） | 依赖 DO | 官方 Agent 编排框架 | P3 观察（与 Workflows 二选一即可） |
| Turnstile / Web Analytics / Pages | — | 单用户私有系统无此需求 | P3 |

---

## 第三部分：LifeOS 目标架构设计

原则：**不是增加服务数量，是让每层各司其职**。现状 6 项能力保留，新增最多 3 项（Queues、Workflows、Access），全部 Free 额度内。

```mermaid
flowchart LR
  subgraph 端["手机 / 电脑（PWA，待加 SW 离线壳）"]
    M["/m 记录·问答·确认卡·今日"]
  end
  subgraph 同步["同步路径（保持现状，不排队）"]
    W["Workers: lifeos-mvp<br/>统一 API + 业务入口"]
    D1[("D1<br/>长期记忆·档案·任务真相")]
    KV[("KV<br/>缓存·日锁·预算")]
    WAI["Workers AI"]
    LLM["外部免费模型池 ×9<br/>（智谱/本机网关/魔搭…）"]
    PAY["DeepSeek 付费兜底<br/>日 0.5 元闸门"]
  end
  subgraph 异步["异步路径（新增）"]
    Q[("Queues<br/>任务消息：chunk_id/job_id")]
    WF["Workflows<br/>记忆入库流水线 / Agent 长任务"]
    CRON["Cron */10<br/>触发与巡检"]
  end
  subgraph 交付["主动交付（新增）"]
    PUSH["Web Push<br/>今日一句 / 待确认提醒"]
    DIG["今日页 / 简报"]
  end
  ACC{{"Access：只挡 gw-wb / gw-qw<br/>（Service Token 放行 Worker）"}}

  M --> W
  W --> D1 & KV & WAI & LLM
  W -.-> PAY
  W -->|上传/记录后 fan-out| Q
  Q --> WF
  WF -->|提取/查重/冲突| D1
  WF -->|waitForEvent 等确认| D1
  M -->|确认卡点击 → 发事件| WF
  CRON --> W
  CRON -->|巡检超时实例| WF
  WF & W -->|产出交付| PUSH --> M
  W -->|fetch 模型| ACC --> GW["家里电脑模型网关"]
```

**职责表**：

| 组件 | 负责 | 不负责 |
|---|---|---|
| Worker（同步） | 记录、问答、检索、确认卡 API——**用户在线等的都在这** | 超过 15 分钟的批处理 |
| D1 | 一切**真相**：档案、记忆、任务状态、队列消息的落库镜像 | 队列缓冲（易失数据） |
| KV | 缓存、锁、预算计数（现状不变） | 长期存储 |
| Queues | 把"该干的活"从 cron 轮询里解耦：chunk 抽取、摘要、查重 | 任务状态（消息只带 id） |
| Workflows | 多步骤 + **要等人**的流程：入库流水线、Agent 任务 | 高频小任务 |
| Access | 家庭网关的公网门禁 | 手机端登录（保持 Bearer） |
| Web Push | 主动交付的最后一米 | 数据同步 |

**关键规则**：

- **同步 vs 异步边界**：用户等回应的 ≤ 免费链一次模型调用时长（约 25s）→ 同步；其余入队。
- **必须等用户确认的**：一切写 `pinned_facts` / 修改档案正文 / 删除——走 Workflow 的 `waitForEvent`，超时（如 7 天）自动落"过期候选"状态，绝不自动生效。
- **低风险可自动**：inbox 落库、清洗层生成、索引构建、每日备份。
- **防重复**：沿用 `content_hash`/`ai_marker`/`msg_key` 幂等三件套；队列消费者开工前查 D1 状态，完成才 ack；DLQ 兜底。
- **失败恢复**：Queue 重试退避（100 次上限）+ DLQ；Workflow 步骤自动续跑 + D1 `system_tasks` 镜像可人工重放；cron 巡检"卡死实例"。
- **日志**：D1 台账（现有）+ Workers Logs（已开）+ 队列/工作流 Dashboard 指标。
- **额度控制**：沿用 KV 计数器 + `DAILY_BATCH_MAX_SUBREQUESTS` 刹车；新增"队列积压超 200 条暂停生产"软阈值。

---

## 第四部分：主动能力 → 产品体验映射

| # | 主动能力 | 现有缺口 | 目标实现（组件） | 用户看到什么 | 风险分级 |
|---|---|---|---|---|---|
| 1 | 主动整理 | job 全挤一条 cron，当天多空转 | 上传即发 Queue 消息 → 消费者抽事实/摘要 | "刚说完就被整理好了"，今日页显示处理进度 | 自动、低风险（只产候选） |
| 2 | 主动发现（重复/矛盾/缺失） | `lifeos_conflict` 0 行，检测从未产出 | Workflow 步骤：比对→差异落 `lifeos_conflict`→生成差异卡 | "发现两处记录矛盾，点击查看" | 自动检测，**修改需确认** |
| 3 | 主动关联 | 事件↔人物 0 关联 | Queue 批量：对 208 事件跑人物匹配，写 `lifeos_event_person`（先验证再写） | 人物页出现"TA 的 12 个事件"时间线 | 候选关联，确认后转正 |
| 4 | 主动提醒 | 代码全有、数据 0 行、无出口 | 保持现入口 + Web Push 到点推送 | 手机通知："该喝水了" | 用户明确说"提醒我"即授权 |
| 5 | 主动分析（周期总结） | weekly_recap 整月 skipped | 周日 21:00 定时 Workflow 产出周报草稿 | 推送"你的本周回忆录已写好" | 草稿制，阅读无需确认 |
| 6 | 主动研究（复杂任务） | Agent 11-13 后停摆 | Agent 任务 = Workflow 实例：拆解→子步骤(可入队)→汇总 | "帮我研究 X" → 完成后推送结果 | 只读研究自动；**产生档案写入需确认** |
| 7 | 主动交付 | 全部产出等用户打开 | Web Push + 今日页聚合（现有） | 待确认数、新洞察、异常一次触达 | 触达频率自控（每天 ≤3 条） |

**红线（保持现有承诺）**：原始记录只追加不覆盖；重要记忆修改保留 `source_ref` + 版本；外部操作（花钱/联网写数据）必须用户显式授权；模型永远只产候选。

---

## 第五部分：成本与用量预测总表

| 功能 | 免费额度 | 当前账户能否用 | 当前用量 | 接入后预计 | 超额行为（Free） | 超额成本 | 接入难度 |
|---|---|---|---|---|---|---|---|
| Workers | 10 万请求/天 | ✅ | 约几百 + 144 cron/天 | 基本不变 | 报错 1027 | 不可用升级 $5/月 | — |
| D1 | 读 500 万行/天；**写 10 万行/天**；5 GB | ✅ | 80.6 MB；读约 5–15 万/天；**写量未监控 ❓** | +队列镜像行 <5% | 报错拒查询 | $0.001/$1.00 每百万行(Paid) | — |
| KV | 读 10 万/天；**写 1,000/天** | ✅ | 限流+锁+缓存，余量待 Dashboard 确认 ❓ | 微增 | 报错 | — | — |
| Workers AI | 10,000 neurons/天 | ✅ | 约 170/天 | +嵌入 POC 峰值 | 报错 | $0.011/1k neurons(Paid) | — |
| Cron | 5 条/账号 | ✅ 1 条 | — | 保持 1–3 条 | — | — | 低 |
| **Access** | 50 用户免费 | ✅（zone 已具备） | 0 | 2 条策略 | — | 0 | **低** |
| **Queues** | 1 万操作/天 | ✅（Workers Free 原生） | 0 | 1–3 千/天 | 报错，消息不丢（重试） | 0.4$/百万(Paid) | 中 |
| **Workflows** | 3,000 步/天 | ✅ | 0 | 300–800 步/天 | 报错 | $0.8/10 万步(Paid) | 中高 |
| Browser Run | 10 分钟/天 | ✅ | 0 | 按需 5–10 分钟/天 | 429 当日停 | $5/浏览器小时(Paid) | 中 |
| Vectorize | 存 500 万维；查 3,000 万维/月 | ✅（0 索引已确认） | 0 | POC ≈ 230 万维 | 报错 | $0.01/百万维(Paid) | 高 |
| R2 | 10 GB/月 | ❌ **未开通，支付验证受阻（用户硬约束）** | — | 备份 ~1 GB | — | — | 被阻塞 |
| GitHub 加密备份 | 私库免费 | ✅ 仓库已存在 | 0 | 81 MB/天(密文更小) | — | 0 | **低** |
| Web Push | 计入 Workers 请求 | ✅（未验证 iOS 存活 ❓） | 0 | 每天 ≤3 次 | — | 0 | 中 |
| Hyperdrive / DO | — | 不适用 / 无需求 | — | — | — | — | 不接 |

**结论：本方案全部动作的边际成本为 0 元，不新增任何付费依赖；唯一既有付费敞口（DeepSeek 兜底，月上限 5 元）不变。**
Free 计划的统一超额行为是**报错而不是扣费**——这是"严格免费"承诺在平台层面的保障。

---

## 第六部分：P0–P3 实施路线图（评分制）

> 评分：体验 / 自主能力 / 免费可用性 / 实施难度（越高越易），满分各 5。

### P0 —— 必须先解决的基础问题（全免费、本周可做）

| # | 事项 | 体验 | 自主 | 免费 | 难度 | 风险 | 一句话理由 |
|---|---|---|---|---|---|---|---|
| P0-1 | **加密备份推私有 GitHub 仓库**（补异地副本） | 3 | 2 | 5 | 5 | 低 | 唯一"全盘故障=数据全灭"的洞 |
| P0-2 | **Access 保护 gw-wb/gw-qw**（Service Token 放行 Worker） | 2 | 2 | 5 | 4 | 低 | 免费、半小时工作量、堵公网盗刷 |
| P0-3 | **`body_md`/`content` 收口 + 备份回读演练** | 2 | 1 | 5 | 4 | 中(需先出清单) | 死列不封，迟早读空档 |

### P1 —— 最值得优先接入的能力

| # | 事项 | 体验 | 自主 | 免费 | 难度 | 风险 | 一句话理由 |
|---|---|---|---|---|---|---|---|
| P1-1 | **Queues 接管 chunk 级批处理**（D1 保持真相） | 4 | 5 | 5 | 3 | 低 | 把 8 个空转 job 变成可重试的事件流，自主能力的地基 |
| P1-2 | **Web Push 主动交付**（先做 iOS 真机验证） | 5 | 4 | 5 | 3 | 中 | 后台在干活、用户看不见——只差这最后一米 |
| P1-3 | **事件↔人物关联回填**（配合 Queue 跑 208 事件） | 4 | 5 | 5 | 3 | 低 | 知识图谱从 0 到 1，表建好等数据 |
| P1-4 | **候选积压分批消费**（一次 5 条 + 批量处置） | 5 | 2 | 5 | 4 | 低 | 239 条不消化，所有主动能力都是负资产 |
| P1-5 | **两套模型路由合并**（保 model-router） | 2 | 3 | 5 | 3 | 中 | 不做这个，后面任何 AI 改动都双份风险 |

### P2 —— 验证后再接入

| # | 事项 | 前置验证 |
|---|---|---|
| P2-1 | Workflows 承载"记忆入库流水线 + Agent 长任务" | 用 1 条 workflow 跑 50 条候选的端到端；确认 waitForEvent 与手机确认卡联通；Free 每步 CPU 10 ms 实测够用 |
| P2-2 | 检索升级：先 bigram 影子列（A 案），达标则**跳过 Vectorize**（B 案） | 20 个语义问题命中率基线测试 |
| P2-3 | Browser Run 网页导入 | 先确认知乎类页面现有 Tavily/InstaBox 链路拿不到正文 |
| P2-4 | 冲突检测真实化（`lifeos_conflict`） | 依赖 P1-3 关联数据 |
| P2-5 | Email 晨报 / Analytics Engine 用量面板 | Beta 状态与额度确认 |

### P3 —— 当前没有必要接入

AI Gateway（与自研重叠 70%）、Durable Objects（无协调需求，官方 Free 也只有 SQLite 后端）、Hyperdrive（无外部库）、Vectors 全量向量化（超免费额度 8 倍）、Pages、Turnstile、Web Analytics、Service Bindings 拆分、Agents SDK（与 Workflows 二选一，先不动）、R2（支付验证阻塞，代码已留升级口，开通即无缝启用）。

---

## 第七部分：尚未验证的问题（明确标注，不编造）

1. **KV / D1 行写的真实日用量** —— 需 Dashboard 读数（本次 token 不可查）。
2. **iOS 已安装 PWA 的 Web Push 订阅存活率** —— 必须 iPhone 真机验证（后台 3 天/7 天后还能不能收到）。
3. **Free Workflows 每步 CPU 10 ms** 是否够 JSON 解析类步骤（可能要拆步）。
4. **Access 加在 Tunnel hostname 上后，现有本地网关工具（AI网关一键启动.lnk 等）是否受影响** —— 属家里那台机器的运维视角，未审计。
5. 账号内是否曾创建 CF AI Gateway 资源（API 无权限）。
6. Email Routing 状态（API 无权限）。
7. Tailscale 是否存在于用户手机端使用习惯（项目内零痕迹）。
8. `waitForEvent` 事件负载与现有确认卡 API 的对接细节（仅文档级判断）。

---

## 第八部分：官方资料来源（查询日期：2026-11-24）

| 产品 | 来源 |
|---|---|
| Workers 限额 | developers.cloudflare.com/workers/platform/limits/（2026-11-19 更新） |
| D1 定价 | developers.cloudflare.com/d1/platform/pricing/（2026-10-30 更新） |
| KV 限额 | developers.cloudflare.com/kv/platform/limits/（2026-10-30 更新） |
| Workers AI 定价 | developers.cloudflare.com/workers-ai/platform/pricing/ |
| Queues 限额/定价 | developers.cloudflare.com/queues/platform/limits/ · /pricing/（2026-10-30 更新） |
| Workflows 限额/定价 | developers.cloudflare.com/workflows/reference/limits/（2026-11-10 更新） · /pricing/（2026-11-04 更新） |
| AI Gateway 限额 | developers.cloudflare.com/ai-gateway/reference/limits/（2026-11-05 更新） |
| Vectorize 限额/定价 | developers.cloudflare.com/vectorize/platform/limits/ · /pricing/（2026-10-30 更新） |
| R2 定价 | developers.cloudflare.com/r2/pricing/（2026-10-30 更新） |
| Browser Run 限额 | developers.cloudflare.com/browser-run/limits/（2026-10-14 更新；原名 Browser Rendering） |
| Durable Objects 限额 | developers.cloudflare.com/durable-objects/platform/limits/（2026-11-13 更新） |
| Hyperdrive 定价 | developers.cloudflare.com/hyperdrive/platform/pricing/（2026-06-18 更新） |
| Zero Trust/Access 免费计划 | cloudflare.com/zh-cn/plans/zero-trust-services/（50 用户，$0） |

---

*只读审计。等待用户审阅并决定是否进入实施阶段；本报告任何建议在本轮均未实施。*
