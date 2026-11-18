# LifeOS 系统状态档案

> 最后更新：2026-11-05
> 更新内容：手机三模块修复、检索密度排序、确认卡只写结构化索引、脏数据清理、
> 0026 生产基线执行、姓名小抄修复、额度图标品牌色、指南弹窗、确认卡只收口述原话、
> 模型原生下拉、底部工具条重排、对话记录本机保留、一页小抄管理重做与成熟方案路线、
> 待确认上下文与三动作、液态玻璃控件、五按钮底栏、小抄弹窗、任务对话入池、读写优化、
> 事实版本与历史。

## 1. 总体架构

- **云端**：Cloudflare Workers (API 调度) + D1 数据库 (纯文本存储)。
- **本地**：Agent 打工池 (Qoder/WorkBuddy 等)，负责领取重算力任务。
- **免费模型**：优先走免费池（智谱 GLM-4-Flash → 硅基流动 Qwen → Groq Llama），失败自动降级到付费通道。详见第 6 节。

## 2. 数据库表结构 (D1)

- `documents`：已存 405 个人生档案文件 (正文、哈希、分类)。
- `chat_logs`：日常对话与随口记录流水。
- `system_tasks`：算力悬赏池 (pending / processing / completed / failed)；其中 `failed` 由本地报错或领取后超时写入。
- `entity_aliases`：跨平台身份合并 (如大春 = 袁春)。
- `daily_cost`：DeepSeek 每日成本监控。

## 3. 已上线的 API 接口

- `POST /api/upload`：上传 Markdown 档案 (带鉴权与 1.5MB 限制)。
- `POST /api/tasks/create`：创建新悬赏任务。
- `POST /api/tasks/poll`：本地 Agent 领任务 (防抢单)。
- `POST /api/tasks/submit`：本地 Agent 交任务。
- `GET /api/tasks/list`：获取任务队列 (支持 `?fields=lite` 轻量模式)。
- `POST /api/tasks/delete`：删除任务，入参 `{ task_id }`，返回 `{ ok: true, msg: "任务已删除" }` (需要 write 权限的 Bearer Token)。
- `GET /api/search`：全局档案检索 (LIKE + 拆字兜底)。
- `POST /api/chat`：保存用户聊天记录到 `chat_logs` (需要 write 权限的 Bearer Token)。
- `POST /api/ai-chat`：智能对话。先用 GLM-4-Flash 判断意图——`RECORD` 存进 `chat_logs`，`QUERY` 走档案检索 + 模型作答，返回 `answer` 与 `sources` (需要 write 权限的 Bearer Token)。

> **前端交互（`src/mobile-page.js`，2026-11-04 重写为极简单页）**
>
> 页面只有一条主链路：**说一句就存，问一句就查**。旧版四栏导航（记一笔 / AI 助理 / 档案库 / 我的）、档案浏览、模型页、手册页已全部移除。
>
> - **顶栏**：左 ⚙️ 设置、中 LifeOS、右 📋 任务看板。
> - **对话区**：居中提示"欢迎回来，你的云端大脑已就绪"；用户消息右侧灰底气泡，AI 消息左侧无底（带 LifeOS 标签）。
> - **底部**：模型胶囊 `自动路由 / GLM-5.3-Flash / GLM-5.3-FlashX / DeepSeek`（选中态 `#4D6BFE`）+ 输入框 + 蓝色圆形发送键。选择存本机 `localStorage`，随请求以 `model_preference` 上传。
> - **任务抽屉**：点 📋 滑出，拉 `GET /m/api/tasks/list?fields=lite`，每条带红/黄/绿级别点 + 🗑️（二次确认后调 `/m/api/tasks/delete` 并移出列表）。
> - **设置抽屉**：访问密钥输入（存本机 `localStorage`，云端只存指纹）、连接状态。
> - 样式：系统字体、白/极浅灰底、蓝色 `#4D6BFE` 作为唯一强调色；无任何旧版样式残留。
> - 手机端用独立访问密钥（`MOBILE_ACCESS_KEY_SHA256`），只授权 `/m/api/*`。前端走 `/m/api/ai-chat`、`/m/api/tasks/list`、`/m/api/tasks/delete`，与 `/api/*` 同一份实现——**不把 write 权限的 token 塞进浏览器**。

## 4. 本地生态

- 打工脚本：`fetch_task.py` 和 `submit_result.py`。
- 触发口令：用户发送"领任务"或"完成任务"。

## 5. 待开发模块

- 前端 UI (DeepSeek 风格对话与看板)。
- 夜间 Cron 自动化合并时间线。
- 外部数据接入 (健康、邮箱账单)。

## 6. 模型路由策略

实现：`src/model-router.js`（`callModel()`）。与 `ai-gateway.js` 的分工：网关服务 AI 助理（带预算、健康度、工具调用），调度器服务 `/api/ai-chat`（固定优先级链、轻量、不碰预算）。

### 6.1 优先级（从高到低）

| 顺序 | 通道 | 模型 | 计费 | 状态（2026-11-04 实测） |
|---|---|---|---|---|
| 1 | 智谱 | `glm-4-flash-250414` | 免费 | ✅ 200 / 1.1s |
| 2 | 硅基流动 | `Qwen/Qwen3-8B` | 免费 | ✅ 200 / 5.5s（长上下文慢，约 10s） |
| 3 | 魔搭 ModelScope | `Qwen/Qwen3.8-Flash-Next` | 免费 | ✅ 200 / 1.9s |
| 4 | OpenRouter | `openrouter/free` | 免费 | ✅ 200 / 0.9s |
| 5 | 腾讯混元（TokenHub） | `hy4-flash` | 免费额度（账号级 100 万 token） | ✅ 200 / 28.9s（思考型，慢；2026-11-18 新 key 实测通） |
| 6 | 智谱 | `glm-5.3-flash` | 付费（资源包） | ✅ 200 / 1.4s |
| 7 | 智谱 | `glm-5.3-flashx` | 付费 | ✅ 200 / 2.1s |
| 8 | DeepSeek | `deepseek-chat` | 付费（闲时） | ✅ 200 / 1.0s |

**8 个通道全部配置成功。** Google Gemini 已于 2026-11-04 移除（`gemini-2.5-flash` 对新用户下线，3.8-flash 可用但账号无预付款额度），代码与 Secret 一并删除。

模型名会下线改名，所以每个 provider 都支持用环境变量覆盖，不必改代码：

| 提供商 | 覆盖变量 | 当前默认 |
|---|---|---|
| 硅基流动 | `SILICONFLOW_MODEL` | `Qwen/Qwen3-8B` |
| 魔搭 | `MODELSCOPE_MODEL` | `Qwen/Qwen3.8-Flash-Next` |
| OpenRouter | `OPENROUTER_MODEL` | `openrouter/free` |
| 腾讯混元 | `TENCENT_MIMO_MODEL` | `hy4-flash`（modelPin 钉住，2026-11-18 起腾讯线只接这一款） |
| DeepSeek | `AI_MODEL` | `deepseek-flash` |

（智谱刻意不接 `ZHIPU_MODEL`——那是 `ai-gateway` 给 AI 助理用的槽位，共用会互相牵连。）

任一步失败（超时 / 429 / 5xx / 返回空内容）自动降级到下一个，并把每次尝试记录进响应的 `attempts` 数组。

**Groq 已从链中移除**（2026-11-04 按新的六家清单调整）。`PROVIDERS.groq` 定义仍保留，要恢复只需在 `FREE_CHAIN` 里加回一行。

**注意**：`glm-5.3-flash` 与 `glm-5.3-flashx` 是**推理模型**，会先输出 `reasoning_content`。`max_tokens` 给小了会把额度全花在思考上、`content` 为空——调度器对这两个模型强制把 `max_tokens` 抬到 1400 以上，并把"只有 reasoning 没有 content"判定为失败而不是空答案。

### 6.2 Key 配置

全部通过 Secret 注入，**不写进代码或配置文件**：

```bash
npx wrangler secret put ZHIPU_API_KEY          -c wrangler.production.jsonc   # 已配置
npx wrangler secret put GEMINI_API_KEY         -c wrangler.production.jsonc   # 待配置
npx wrangler secret put SILICONFLOW_API_KEY    -c wrangler.production.jsonc   # 待配置
npx wrangler secret put MODELSCOPE_API_KEY     -c wrangler.production.jsonc   # 待配置
npx wrangler secret put OPENROUTER_API_KEY     -c wrangler.production.jsonc   # 已配置但失效（401）
npx wrangler secret put TENCENT_MIMO_API_KEY   -c wrangler.production.jsonc   # 待配置
# DeepSeek 复用现有付费通道的三个 Secret：
#   AI_API_KEY / AI_API_BASE / AI_MODEL（已配置）
```

可选覆盖：`ZHIPU_API_BASE`、`GEMINI_API_BASE`、`SILICONFLOW_API_BASE`、`MODELSCOPE_API_BASE`、`OPENROUTER_API_BASE`、`TENCENT_MIMO_API_BASE`；模型名可用 `OPENROUTER_MODEL` 覆盖（当前指向 `openrouter/free`）。

**没配 Key 的通道会被自动跳过**，不会报错。查看当前哪些通道可用、缺哪个 Secret：

> **这两个端点都需要 Bearer token**（D1 认证模式下 `lc_` 开头的令牌，见 `scripts/.lifeos_token`）。
> 不带 token 直接 GET 会返回 `401 {"error":"missing_token","action":"read"}`。
> 它们**不是公开调试接口**：响应里含通道配置状态、缺哪个 Secret、以及当日付费预算余额。
> （2026-11-05 线上实测确认：`curl https://…/api/ai/router` 不带 token → HTTP 401）

```bash
GET /api/ai/router      # 需 Bearer token；返回 order（顺序/模型/configured）+ warnings（缺哪个 Key、哪条有风险）
GET /api/ai/probe       # 需 Bearer token；逐个通道发一次最小请求，返回真实状态码与响应体（排查"配了但调不通"）
```

> ⚠️ **Windows 上配 Secret 的坑（2026-11-04 实际踩到）**
>
> 在 cmd 里跑 `wrangler secret put` 后，用 **Ctrl+V 粘贴**会把控制字符 `\x16`（SYN，即 Ctrl+V 本身）
> 存成 Secret 值，长度只有 1 字节。结果：Secret 显示"上传成功"，但每次调用都返回
> `400` 且响应体为空、耗时 0–1ms（边缘侧直接拒绝，请求根本没发出去）。
>
> **正确做法**（任选其一）：
> - PowerShell 管道（推荐，完全绕开隐藏输入框）：
>   ```powershell
>   "<你的Key>" | npx wrangler secret put GEMINI_API_KEY -c wrangler.production.jsonc
>   ```
> - cmd 里在输入框**右键**粘贴，不要用 Ctrl+V。
>
> 代码侧已加兜底：Key 长度 < 16 字符一律当作"未配置"，不会出现"显示 ✅ 但调不通"的假象。

### 6.6 免费平台接入记录（2026-11-04 最终）

| 平台 | baseUrl | 结果 |
|---|---|---|
| 智谱 | `https://open.bigmodel.cn/api/paas/v4` | ✅ 正常 |
| 硅基流动 | `https://api.siliconflow.cn/v1` | ✅ 正常（长上下文约 10s，偏慢） |
| 魔搭 ModelScope | `https://api-inference.modelscope.cn/v1` | ✅ 正常（需账号完成邮箱验证，否则 403） |
| OpenRouter | `https://openrouter.ai/api/v1` | ✅ 正常（`OPENROUTER_MODEL=openrouter/free`） |
| 腾讯 MiMo | `https://tokenhub.tencentmaas.com/v1` | ⚠️ 短 prompt 通，长上下文超时；已单独设 15s 上限快速失败 |
| ~~Google Gemini~~ | — | ❌ 已移除：`gemini-2.5-flash` 对新用户下线，3.8-flash 账号无预付款额度 |

**腾讯 MiMo 的端点已从 `api.lkeap.cloud.tencent.com` 改为官方 curl 给出的 `tokenhub.tencentmaas.com`**——前者返回 `401 not authorized`，后者正常。

### 6.7 额度监控（GET /api/quota）

并发查询各家余额，**能查的自动查，查不到的老实说"手动查看"，绝不编数字**。

| 提供商 | 数据来源 | 单位 | 状态说明 |
|---|---|---|---|
| OpenRouter | `/api/v1/credits` + `/api/v1/key` | credits | 余额 + 今日用量；用免费模型时不标红 |
| 魔搭 ModelScope | `modelscope.cn/openapi/v1/magicubes/balance` | 魔粒 | 绿 ≥1000 / 黄 ≥100 / 红 <100 |
| DeepSeek | `/user/balance` | CNY | 绿 ≥10 / 黄 ≥3 / 红 <3 |
| 智谱 / 硅基流动 / 腾讯 | 无官方余额 API | — | `manual_check` + 控制台链接 |

返回：

```json
{ "ok": true, "quotas": [
  { "provider": "OpenRouter", "available": 0, "unit": "credits", "status": "green",
    "note": "当前模型 openrouter/free 为免费模型，不消耗 credits" },
  { "provider": "魔搭 ModelScope", "available": 298, "unit": "魔粒", "status": "yellow" },
  { "provider": "DeepSeek", "available": 21.9, "unit": "CNY", "status": "green" },
  { "provider": "智谱 BigModel", "available": null, "status": "manual_check",
    "url": "https://open.bigmodel.cn/usercenter/resourcepack" }
] }
```

两个容易踩的点（已修）：
1. OpenRouter 的 `cfg.base` 本身已是 `.../api/v1`，**不能再拼 `/api/v1`**，否则变成 `/api/api/v1/credits`（404）。
2. DeepSeek 的 `total_balance` 是**字符串** `"21.90"`，不是数字，必须 `Number()` 转换。
3. 魔搭余额在 `modelscope.cn` 主站，**不在** `api-inference` 推理域名下（后者 404）。

### 6.8 纠错任务机制（type=correction）

模型把档案内容读错时，**不改原始 Markdown**，而是往 `system_tasks` 插一条 `type='correction'` 的任务：

- `level`：`red`（涉及事实性错误，需要人工确认）
- `status`：`pending`，在 App「任务队列」里可见
- `payload`：记录错误说法、真实事实、来源、用户是否否认，便于结案时核对

任务由人手动结案——**系统不自动改档案**，因为"模型读错了"和"档案本身写错了"是两件事，需要人来判断。

已登记：`#7 模型误读纠正：青岛买房`（2026-11-04）。

### 6.29 事实层生命周期：版本与历史（2026-11-05 下午）

- 新增 `migrations/0027_fact_versions.sql`，用标准 `wrangler d1 migrations apply` 应用：
  只执行 0027，其余 25 个已登记；`pinned_fact_versions` 建表并回填 10 条基线版本。
- `pinnedSet` 的新增 / 改值 / 改名 / 停用都写版本：
  先关闭当前版本（`valid_to=now`），再插一条 `add/update/rename/reactivate/remove`；
  `pinned_facts` 仍保存当前值，历史在版本表。
- 新增 `GET /m/api/kit/facts/history?key=`，一页小抄每条事实多一个「历史」按钮，
  显示时间、事件（新增/改值/改名/停用）、值、来源。
- 实测：新增「值1」→ 改「值2」→ 改名「值3」→ 停用；
  旧键历史两条、新键历史两条（rename + remove）；测试数据已清理，active 10 / versions 10。
- 构建号 `2026-11-05T04:58Z`，Worker `5462c738`。

### 6.28 五按钮底栏 + 小抄弹窗 + 任务对话入池 + 读写优化（2026-11-05 下午）

**A. 底部五按钮**

一排五枚，和 Owner 指定一致：
**免费接口（原生选择器）｜默契老友（原生选择器）｜增补文件｜上一条不对｜任务对话**。
模型不再铺四个胶囊，而是一个按钮显示当前选择，点开是原生列表（免费接口 / GLM-5.3-Flash /
GLM-5.3-FlashX / DeepSeek）；角色同理。按钮用 DeepSeek 风格的浅色圆角，不用玻璃材质。

**B. 一页小抄改弹窗**

设置里的「一页小抄」不再就地展开列表，点开直接弹独立管理窗：
顶部「＋ 添加」、说明、最近确认排序的事实列表；列表不再撑长设置页。
新增/编辑/停用/撤销仍在，数据与接口不变。

**C. 任务对话 → 悬赏池**

- 底部「任务对话」打开发布窗：描述任务 → DeepSeek 生成四段方案
  （任务理解 / 执行步骤 / 产出 / 风险）→ 写入 `system_tasks`（type=`mobile_task`, pending）。
- 待完成列表点任务可看「任务说明 + DeepSeek 方案」，已完成可看执行结果；
  右上删除可整条移除（不满意直接删）。
- 桌面端沿用 `fetch_task.py` 领任务（payload.plan 完整打印）→ `submit_result.py` 回传；
  实测 poll → submit → delete 全链路通过。

**D. 读写优化与实测**

- 查询：标题/路径 8000 分加权；`queryDocs` 先捞 24 篇、按系列最多 2 篇再做精排，
  防止一个会话的 12 个 part 占满上下文。
- 写入：一页小抄的新增/改名/停用写 `lifeos_action_log`（before/after），
  误停用可追；任务方案写 `payload.plan`，手机/电脑都能读。
- **测试中抓到的真实幻觉**：`我老婆叫什么` 曾被 glm-4-flash 答成「你老婆叫张莉」
  （拿母亲的名字填空）。已加 `relation_guard`：小抄没有配偶/子女/兄弟姐妹条目时，
  0 token 直接回「档案里没有记录…」，不再交给模型。
- 详细能力矩阵与实测数字见 [DATA_CAPABILITIES.md](DATA_CAPABILITIES.md)。
  实测：上传 201→可搜→可读→删除；小抄新增/列表/停用；任务 DeepSeek 4.5s 出方案；
  poll/submit/delete 全通过；档案 443 篇 / 35,673,320 字；测试数据已清理。

**E. 版本**：构建号 `2026-11-05T04:24Z`，Worker `977ceafc`。

### 6.27 待确认卡片上下文 + 三动作 + 液态玻璃控件（2026-11-05 下午）

**A. 待确认卡片：给上下文，不再只有一句**

- 根因：段落索引切片原来 `original_text = 原话本身`，卡片里「原文」和「AI 挑出的那句」
  是同一句，人分不清哪句是哪句。
- 修：口述索引切片改为**前后各 2 行上下文**（实测 128–179 字），
  卡片里把 AI 挑出的那句用浅蓝高亮；上方标注「原文上下文（高亮的是 AI 挑出的那句）」，
  下方单独给「AI 挑出的这句」，并显示来源文件。
- 卡片顶部保留一个很轻的「忽略」，不占底部三个按钮的位置。

**B. 三个动作：确认 / 补充 / 修改**

- **确认**：原逻辑，写入结构化索引，不写小抄。
- **补充**：弹窗输入一句背景，保存后把「原值（补充：…）」写入 `fact_index`，
  `occurred_at` 仍为 NULL，并标记卡片已确认。实测写入值与状态正确。
- **修改**：弹窗预填 AI 挑出的那句，改成用户说法后写入索引。
- 三个按钮顺序按 Owner 要求：确认、补充、修改；确认是主按钮。

**C. 底部控件改回按钮形式（iOS 26 Liquid Glass）**

- 取消上一版的原生下拉外观。模型恢复成四个胶囊按钮：
  **免费接口 / GLM-5.3-Flash / GLM-5.3-FlashX / DeepSeek**，选中态为蓝色玻璃。
- 角色改为玻璃按钮外观的 select（保留 iOS 原生选择器，点开仍是系统列表），
  与「增补文件 / 上一条不对」并排一行；下面是输入框。
- 材质参照 Apple Liquid Glass：
  [Apple Newsroom](https://www.apple.com/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design/)、
  [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass)
  ——半透明渐变、backdrop blur、内侧高光、轻微投影；选中态用蓝色玻璃而不是实心色块。

**D. 验收**

- 线上 8 张待确认卡全部来自回忆录索引（C / E 两篇），上下文 128–179 字，高亮命中。
- 卡片按钮实测为「确认 / 补充 / 修改」，补充/修改弹窗标题、提示、预填值正确。
- 补充动作实测：写入 `测试原话B（补充：这是补充的上下文）`，`occurred_at=null`，
  卡片状态 accepted；测试数据已删除。
- 构建号 `2026-11-05T03:57Z`，Worker `1f383156`。

### 6.26 一页小抄管理界面重做 + 成熟方案路线（2026-11-05 中午）

**A. 一页小抄到底干什么**

它是「核心事实」，不是聊天记录：问到相关内容时先查这里，命中就 **0 token 直接回答**，
不调模型、不检索。适合放「我叫什么」「母亲叫什么」「我住哪」这类已经确认的硬事实。
之前只有一个 ✕，看起来像「确认」，实际是停用；没有编辑入口，也没有说明——这是设计缺陷。

**B. 现在的交互**

- 顶部说明：它是核心事实、命中 0 token、多个问法用 `|` 分隔。
- 「＋ 添加一条事实」打开独立弹窗：问题/关键词 + 答案/事实，带示例与边界说明。
- 每条事实显示：答案（主行）、问法、来源、确认时间。
- 操作从「一个 ✕」改成两个明确按钮：**编辑** / **停用**。
- 编辑支持改问法和答案；改问法时服务端用 `old_key` 原地换主键，若新问法已被占用返回 409，不覆盖。
- 停用二次确认；停用后底部出现 8 秒「撤销」，可一键恢复。
- 列表按最近确认排序。

参照的成熟方案：ChatGPT「Manage memories」的查看/编辑/删除、
Letta 的 core memory（常驻上下文、可见可改）、Mem0 的 add/update/delete 生命周期。
完整对照与后续优先级见 [OPTIMIZATION_ROADMAP.md](OPTIMIZATION_ROADMAP.md)。

**C. 验收**

- 线上 10 条事实全部渲染：答案、问法、来源、时间、编辑/停用按钮。
- 新增测试事实 → 编辑（同时改问法）→ 停用 → 撤销，四步全部通过；测试行已删除，active 恢复 10。
- 构建号 `2026-11-05T03:51Z`，Worker `4e289632`。

**D. 下一步路线**

`docs/OPTIMIZATION_ROADMAP.md` 已列出成熟方案对照、P0/P1/P2 差距和 10 项可用度评分。
第一优先是检索混合召回（P0-1），第二是事实层生命周期（P0-2），第三是写入幂等（P0-3）。
Owner 确认顺序后再动代码。

### 6.25 模型改原生下拉 + 底部工具条重排 + 对话记录本机保留（2026-11-05 中午）

**A. 模型选择改成原生下拉**

- 旧的四个胶囊按钮（自动路由 / GLM-5.3-Flash / FlashX / DeepSeek）全部移除。
- 换成和「角色」同款的原生 `<select id="modelSel">`，选项从上到下：
  **免费接口（值 auto）→ GLM-5.3-Flash → GLM-5.3-FlashX → DeepSeek**。
- 选择存 `lifeos_model_pref_v1`；刷新后保持。非法旧值回落 `auto`。

**B. 底部工具条重排（iOS 选择器 / 动作条结构）**

- 第一行：模型下拉 + 角色下拉，两枚等宽并排。
- 第二行：「＋ 增补文件」「↺ 上一条不对」两枚等宽低存在感按钮。
- 下面是原来的输入框与发送键。实测截图：两行控件对齐、无横向溢出。

**C. 对话记录本机保留（DeepSeek 客户端那种）**

- 新增 `localStorage['lifeos_chat_v1']`，保存最近 **80 条**用户/LifeOS 消息
  （单条正文最多 8000 字）。只存问答，不存「已存入起居注」这类系统提示。
- 每次发送、每次回答后立即落盘；页面启动时恢复并滚到底部，空状态自动隐藏。
- 刷新/退出重进实测：先问「我叫什么」→「你叫王磊。」，刷新后两条消息仍在，
  `#empty` 已移除。
- 说明：这是**本机**记录，换设备/清站点数据会丢；服务端 `chat_logs` 目前只存用户原话，
  不存回答，所以不能靠云端恢复完整问答。

**D. 版本**：构建号 `2026-11-05T03:48Z`，Worker `64cc14fe`。

### 6.24 额度图标原色 + 使用指南改弹窗 + 确认卡只收口述原话（2026-11-05 中午）

**A. 模型额度图标恢复品牌色**

- 原因：`.q-icon svg{fill:var(--ink3)}` 把所有 logo 强制压成统一灰色。
- 修：改为 `fill:currentColor`，每家单独给品牌色（simple-icons 元数据 + 官网取样）：

| 通道 | 颜色 | 依据 |
|---|---|---|
| 智谱 | `#2D2D2D` | 官网 favicon 实测主色 |
| 魔搭 | `#624AFF` | simple-icons ModelScope |
| 硅基流动 | `#6E29F6` | 官网主色采样 |
| OpenRouter | `#94A3B8` | simple-icons 官方色（本身是灰蓝） |
| 腾讯 MiMo | `#0052D9` | 腾讯品牌蓝 |
| DeepSeek | `#5786FE` | simple-icons DeepSeek |

线上逐项读取 `getComputedStyle`，六项 fill 与上表完全一致。

**B. 「怎么用」改成独立弹窗**

- 原来在设置抽屉里就地展开 1956 字、61 个节点，滚动很长。
- 修：点「怎么用」不再展开抽屉，直接打开全屏阅读弹窗（`guideModal`，最大 85vh、内部滚动），
  行尾图标从折叠箭头改为 ↗。
- 实测：`guideFold` 不展开、`guideModal` 打开、正文 1956 字 / 61 节点。

**C. 确认卡只收「用户自己的话」**

- 旧逻辑从全库随机抽日期/金额行，结果 9 张待确认里 8 张是微信聊天、OCR 扫描、足迹数据。
- 新源：`category='回忆录' AND title NOT LIKE '%分析报告%'`——
  口述原话的段落索引 + 后来补记的经历；微信、账单、足迹、健康、Apple、OCR、
  便签里的论文/党建/工资方案一律不进确认池。
- 段落索引按 `P001 L14-L14 45字 原话` 解析，只留中文 ≥12 字的口语叙事；
  跳过锚点、标题、文件头元数据、表格、纯 ASCII 和账单型数字行。
- 移除自动 `random_audit` 卡：随机窗口会把「文件夹/修改时间」这类元数据当原话
  （2026-11-05 实测）。要抽检用「上一条不对」主动报。
- 清理后重新播种 4 张，全部来自 `C_2009-2013_初三至高中毕业经历_原始口述记录_段落索引`，
  内容是校园暴力、吉他、统考、恋爱等口述原话；线上任务抽屉复核无「微信 / 账单 / 足迹」。
- 卡片标题改为「我的原话切片 · 点「对」只进结构化索引」。

**D. 版本**：构建号 `2026-11-05T03:43Z`，Worker `e19e0ddf`。

### 6.23 「我叫什么」答错 + 姓名小抄被误停用（2026-11-05 上午）

**现象**：手机问「我叫什么」「我叫什么名字」返回「档案里没有记录」；DeepSeek 兜底那次
甚至答「你叫庄。」——把微信聊天对象当成了用户姓名。

**根因（三层）**

1. **数据**：`pinned_facts` 的姓名条目被置为 `active=0`。该条目创建于 2026-11-04 20:41，
   值为「你叫王磊。」，原键「姓名|叫什么|我叫什么」。手机「一页小抄」列表的 ✕
   **没有二次确认**，误触即停用；停用后问题掉进 RAG。
2. **代码**：没有姓名小抄时 `tryFactAnswer()` 直接放行给模型，模型从
   「庄_清洗版_part02.md」「对方 = 导出联系人『庄』」推断出「你叫庄」。
3. **提示词**：只禁止了「拿关键事实里的名字填空」，没有禁止
   「拿联系人名 / 文件名 / 发送者标签当用户姓名」。

**修法**

- 恢复姓名小抄（`active=1`），键扩为
  `姓名|名字|我叫什么|我叫什么名字|我的名字|我是谁|我叫啥`，值不变。
- 手机小抄删除加 `window.confirm` 二次确认。
- `tryFactAnswer()` 增加 `self_name_guard`：问题含「我叫什么 / 我的名字 / 我是谁 /
  我叫啥」且没有姓名小抄时，0 token 直接回「档案里没有记录你的名字。」，不交给模型。
- 流式与非流式两处 RAG 系统提示词加一条：联系人名、文件名、发送者标签不是用户本人，
  问「我是谁 / 我叫什么」时只有核心背景或片段明确写出姓名才能回答，否则直说没有记录。

**验收**

- 「我叫什么 / 我叫什么名字 / 我的名字是什么 / 我是谁」→「你叫王磊。」，
  `model_used=none`，`retrieval=pinned_fact`
- 临时停用姓名小抄后同一问题 →「档案里没有记录你的名字。」，
  `retrieval=self_name_guard`，0 token（验完已恢复 `active=1`）
- 「我妈叫什么」「我爸叫什么」仍分别答张莉、王天云，0 token
- 手机小抄实测 10 条、姓名条目在列；确认框取消后条目数不变
- 构建号 `2026-11-05T03:22Z`，Worker `34e24376`

### 6.22 手机三模块修复 + 检索密度排序 + 确认卡收口（2026-11-05 凌晨）

**A. 手册 / 模型额度 / 档案库正文三处“不能用”**

根因不在缓存，也不在后端：

1. `renderMd()` 使用了 `BT`（反引号），但 `BT` 只定义在 `mdInline()` 内部；
   严格模式下读取未声明变量直接 `ReferenceError`，而 `box.textContent=''` 已先执行，
   所以手册和档案库正文都变成空白。
   修：`BT` 提升到 Markdown 渲染器的共享作用域。
2. 设置抽屉的折叠点击监听只绑了 9 个 fold，`quotaFold` / `uploadFold` / `keyFold`
   不在列表里，**根本没有点击处理器**，面板永远打不开。
   修：`#setDrawer .fold` 统一绑定展开/收起；联网内容按 `FOLD_LOADERS` 懒加载。

构建号 `2026-11-05T00:33Z`。线上实测：手册 1956 字 / 61 节点；额度 6 行
（DeepSeek 余额 21.9 CNY）；档案库 436 篇 / 3545.3 万字；正文 11247 字 / 107 节点；
控制台 0 错误。

**B. 检索密度排序（任务 #19）**

旧打分是纯频次（整词次数×100 + 单字命中），不看长度、不看层级，导致 91 万字账单
压住 3.3 万字分析报告。新公式：

```
score = (整词出现次数 × 100 + 单字命中) / (1 + 字数 / 100000) × 层级权重
```

层级权重：画像 / 时间线 / 回忆录 / correction / 标题含分析报告或总时间线 = 1.8；
清洗版 = 1.3；账单 / 逐笔 = 0.85；其余 = 1.0。

实现单点在 `lifeos-kit.js` 的 `buildSearchScoreSql()` 与 `docLayerWeight()`，
`contentSearch()`、`queryDocs()`、`rankDocs()` 三处共用，不再各自漂。
`rankDocs()` 同时修了一个旧 bug：SQL 从未 SELECT `len`，导致密度判断一直拿不到长度。

线上实测：

- `母亲`：回忆录分析报告 > 总时间线 > 口述回忆 > 人物画像 > 庄_分析报告
- `庄谨瑜`：总时间线 > 交易数据_清洗版 > 庄_分析报告；农业银行/支付宝逐笔沉出前十
- `金色港湾`：Apple 清洗版 > Apple 分析报告 > 《误读纠正_青岛买房》

**已知边界**：`我老婆叫什么` 属于实体/事实层问题，排序解决不了——团团会话里
“老婆”出现 2916 次，密度归一也压不住；需要人物/事实层给出配偶关系（且必须本人确认）。

**C. 确认卡收口（任务 #16 A–H）**

- `factSliceSeed()` 跳过文件头元数据行、表格行、纯 ASCII 行和“证据/特征/置信度”自述行
- `random_audit` 改为从正文随机取 400 字窗，不再固定 `substr(content,1,180)`
- `claimFromLine()` 找不到具体日期就返回 null，去掉「这」兜底
- `confirmDecide()` 按 kind 解析「对」到底断言了什么，绝不把 `ai_claim` 的界面文案当事实值
- `fact_index.occurred_at` 一律 NULL（年份不可自行推算入档）
- **确认卡不再写 `pinned_facts`，只写 `fact_index`**（小抄会被整表注入每次系统提示词，
  一条脏事实就是永久噪声；fact_index 可重建）
- `pinnedSet()` 的 remove 分支如实返回 `changes`；实测不存在键返回
  `{"removed":false,"changes":0}`
- 生产垃圾 pending 卡已 shelved（可逆），重新播种后留下 9 张干净卡

**D. 脏数据清理**

- `chat_logs` 删除 57 行测试噪声：乱码 28（112–140，含 116）、
  “我老婆叫什么”6（146–149/151/153）、部署验证 2（154/155）、
  qa_sweep 测试块 14（98–111）、“回复两个字：收到”6（17–22）
- `fact_index` 删除 2 行垃圾（表头元数据 + “这条还准吗？”）
- 复核：`chat_logs` 98 行、乱码/qa 关键词 0、`fact_index` 0、active 小抄 10、pending 卡 9

**E. 版本**

- Worker `b97494bf`，git `d12bce6`
- `migrations/0026` **已于 2026-11-05 01:11 UTC 对生产执行**：`d1_migrations` 建立并登记
  25 行（`0002`–`0026`），`wrangler d1 migrations list` 返回 `No migrations to apply`；
  表 53（原 52 + `d1_migrations`）、视图 3、索引 68，`documents` 437 篇 /
  35,481,394 字与执行前逐字一致。
  首次执行因基线里带了 `_cf_KV` 报 `SQLITE_AUTH`，D1 整体回滚；剔除该表后重跑成功，
  `gen_baseline_migration.mjs` 已同步排除 `_cf_*`。
- 泄漏过的 D1 令牌仍建议轮换（不在 git 提交中，但曾随 HANDOFF 离开本机）

### 6.21 高定 UI 规范 + 两个线上问题修复（2026-11-04 深夜）

**A. 10 条 UI 规范（已写入用户长期记忆，以后所有界面默认遵守）**

| # | 规范 | 落地方式 |
|---|---|---|
| 1 | 禁黑框与 #000，1–3% 微明度 4 层背景 | `--bg #F6F7F9` / `--card #FFF` / `--raise #FBFBFC` / `--float #FFF`；`--line` 改 `rgba(20,22,28,.06)`；文字最深 `#15171C` |
| 2 | 输入框聚焦禁描边，加深双环 | `outline:none;border-color:transparent` + `0 0 0 1px rgba(77,107,254,.26), 0 0 0 4px rgba(77,107,254,.09)` |
| 3 | 暗色字重全降 40 | 字重全部走 `--fw-strong/--fw-body`；`prefers-color-scheme:dark` 下 500→300、400→300，并切深底浅字 |
| 4 | 流式 blur(6px) 渐显 120ms、字间 30ms | `.tk{animation:tkIn .12s}`；JS 逐字入队，积压 >24 字降到 14ms、>80 字降到 6ms |
| 5 | 图标下移 0.125em | `.icon svg,.upbtn svg,.mini-btn svg{transform:translateY(.125em)}` |
| 6 | 数字 tabular-nums | `.knum/.q-state/.docmeta/.meta/.ver/.badge/.md td/.tm` |
| 7 | 折叠 Grid 0fr→1fr | **原生 `<details>` 全部换成 `div.fold + button.fold-h + div.fold-body > div.fold-inner`**，`.fold-body{display:grid;grid-template-rows:0fr}`，`.fold.open` 时 `1fr` |
| 8 | 正文 text-wrap:pretty | `.md p/.md li/.bubble/.cc-quote/.cc-claim/.docbody` |
| 9 | 弹簧 1200/80 零回弹、380/18 微弹 | Python 按 ζ 公式采样 27 点生成 `linear()`，写入 `--spring-sheet`（峰值 0.998）与 `--spring-tap`（峰值 1.195）；抽屉与点击反馈使用 |
| 10 | 复制对勾 2.5s 自隐 | AI 气泡下加「复制」，成功后变「✓ 已复制」并 2.5s 还原；带 `execCommand` 兜底 |

> 6.14 里"用原生 `<details>/<summary>`"的描述**已过时**，以本节为准。

**B. 「待完成」看不到新建任务 —— 根因与修法**

1. `setTaskTab()` 只做本地渲染，切到「待完成」不重拉数据 → 数据是打开抽屉那一刻的快照。
   修：切页签时若距上次拉取超过 8 秒，重新拉一次。
2. 上传完成后只刷新了档案库与后台任务，**没刷新任务池**。
   修：上传结束补 `loadTasks()`。
3. `loadTasks()` 用 `Promise.all` 包两个请求，**任一失败整块显示"加载失败"**。
   修：两个请求各自 catch，只有一个成功就照常渲染。

**C. 「手册不好用」—— 根因与修法**

1. 入口太深：藏在 设置 →「怎么用」，新用户找不到。
   修：**空对话页加"第一次用？看怎么用 →"**，点开直接弹全屏指南。
2. 没填密钥时 `kit('guide')` 返回 401，指南完全看不到。
   修：**页面内置兜底指南**（约 700 字），接口失败或未登录时直接显示内置版。
3. 表格 `white-space:nowrap` + 横向滚动，手机上难读。
   修：表格单元格改 `white-space:normal`，最小宽度 88px，可自然换行。

**验收**：`/m` 200 / 83,450 bytes；`<details>` 标签 0 个、`fold-inner` 12 个、div 开闭平衡；线上 JS 过 `node --check`；
`npm test` 全绿；任务接口实测新建 #9 为 `pending` 且能被列表查到；纯黑颜色值 0 处。

### 6.20 界面改动走确认卡 + 云端使用指南（2026-11-04）

**1. 改界面不再一点就落库**

`ui_config.panels` 是云端配置（顺序 / 显隐 / 默认展开）。之前「界面编排」点一下就直接写云端，
顺序改乱了不好找回。现在改成两步：

1. 点击只做**本地预览**（`applyPanels()` 立即重排，但只在本机）
2. 点「保存到云端（需确认）」→ `POST /api/kit/ui-config/pending` → 生成一张 `kind='ui_change'` 确认卡，
   卡上写明「现在：… → 改成：…」
3. 在 📋「待确认」点「对」才真正写 `ui_config`；点「不对」界面保持原样
4. 「撤销」= 从云端重拉配置

`confirmDecide` 里 `ui_change` 分支：accept → `uiConfigSet('panels', JSON.parse(context_text))`；
reject → 只标记，不写配置。

**2. 使用指南存在云端，改完即生效**

- 源文件：`docs/USER_GUIDE.md`
- 上传为 `documents` 里 `category='manual'`、`path='系统说明/使用指南.md'`
- `GET /api/kit/guide` 取最新一条；设置里「怎么用」面板用现有 Markdown 渲染器显示
- 以后改指南：改 md → 上传 → 立即生效，**不用改代码、不用部署**

**3. 确认卡不抽使用指南与系统说明书**

`confirmSeed` 的三处取样都排除 `category IN ('system_status','correction','manual')`，
避免把"提示词禁止把补录日期当事件日期"这类元文档当成你的生活记录。

**验收**：`/api/kit/guide` 返回 2,421 字；`ui-config/pending` 返回 `{ok:true,pending:true}`；
确认卡 accept 后 `ui_config` 真的变成「第一项默认展开、第二项隐藏」；测试卡已清理；
配置已恢复为 12 个面板全部可见、全部折叠；`/m` 200 / 74,659 bytes；线上 JS 过 `node --check`。

### 6.19 四批一次性落地（2026-11-04 晚）

**总原则**：`documents` 是唯一真相；其余各表都是可丢弃重建的派生层。
"数据分析"一律用 SQL / 正则算，不让便宜小模型做事实提炼（前人实测小模型提炼是最差办法）。

**新增文件**

| 文件 | 作用 |
|---|---|
| `src/lifeos-kit.js` | 档案库 / 小抄 / 确认卡 / 更正留痕 / 洞察卡 / 上传与大任务 / ZIP 导出 / 界面配置 |
| `migrations/0023_knowledge_layer.sql` | 两个时间字段 + `pinned_facts` / `confirm_cards` / `doc_corrections` / `insight_cards` |
| `migrations/0024_insight_feedback.sql` | 洞察卡反馈与推送节流 |
| `migrations/0025_fact_index_ui_config.sql` | `fact_index`（人工确认沉淀的索引）、`ui_config`（云端界面配置） |
| `scripts/init_pinned_facts.sql` | 10 条逐条核对过原文的人工钉住事实 |

**统一接口**：所有新能力走 `/api/kit/*` 与 `/m/api/kit/*`，由 `handleKit` 分发；主文件只加两行挂载。

**第 1 批 · 数据地基**
- `documents` 新增 `occurred_at`（事发）/ `recorded_at`（写下），`/api/upload` 与 `/api/kit/upload` 均写入。
- 档案库：`stats` / `tree` / `doc` / `search` / `correct`。目录树直接解析 `path`，不建表；
  原文一字不改，改错只追加 `doc_corrections` 留痕；AI 生成的文件（文件名含「分析报告」）打标。
- 一页小抄：运行时从 `pinned_facts` 读，替代写死在源码里的 `IMPORTANT_FACTS`（会过期）。
  事实类疑问句先查小抄，命中即 **0 token 直答**；疑问词不能压过实体词。
- 确认卡：三页签「待确认 / 待完成 / 已完成」，池子最多 10 张、点掉才补、7 天没碰自动收起；
  卡片先给原话再给猜测，三按钮「不对 / 改成… / 对，记住」。
- 上传入口：选文件即入库，大文件自动按 80 万字切片并挂 `system_tasks` 大任务，云端进度可见。

**第 2 批 · 洞察卡生成器 + 面具**
- 一个生成器出 9 种卡片（每周洞察 / 金钱 / 八字流年 / 关系风控 / 历史重演 / 词频 / 精力曲线 / 语言样本 / 盘问），
  全部由统计与规则生成，**0 次模型调用**，实测全量生成 3.5s。
- 建议类问题（"给我点建议 / 帮我复盘"）直读预计算卡片，**0 token**。
- 五张面具 + 「我的口吻」，作为同一份档案的不同提示词注入，不新建表。敏感模块默认关。

**第 3 批 · 六件独立工程**
- 一键搬家：`/api/kit/export?category=…` 用自写 store 模式 ZIP（无依赖），实测可解压。
- 每周洞察：Cron 一周最多一条，用户回「别烦我」后 30 天不主动生成。
- 后台执行器：`/api/kit/tasks/run` 由 `cloud_cron` 领任务、规则整理、写回结果（实测 #8 完成）。
  **云端自己就能干，电脑不是必需**；真音频转写仍需外部 ASR。
- 折叠流时间线（19 个年份）、语言克隆面具、精力曲线。

**第 4 批 · 打字机（不用 Durable Objects）**
- 判断：Worker 等待上游网络 I/O 时不消耗 CPU 时间，10ms CPU 预算不影响流式转发。
  因此用 `callModelStream` + SSE 代理即可，**不引入 DO**，少一个组件、少一份配置、少一类故障。
- `POST /api/ai-chat/stream`、`/m/api/ai-chat/stream`；实测一次回答 **134 个逐字块**。
- 前端 `streamOrApi` 逐字写进等待气泡，链路失败自动回退普通 `/m/api/ai-chat`，用户无感。
- 事实 / 建议快速路径仍是一个 SSE 事件直接结束，不浪费流。

**补充优化（用户中途提出）**
- **切片确认建索引**：随机挑信息密度高的片段（带前后各两行上下文），人点「对」后
  同时写 `pinned_facts` 与 `fact_index`（带事发时间、出处、原文证据）。索引越点越全，
  事实查询可走 SQL；**把结构化索引这个大工程变成每天顺手点几下的副产品**。
- **云端界面配置**：`ui_config` 存面板顺序与可见性，设置里「界面编排」上下移/隐藏，
  改样子不用改代码、不用部署、不用电脑。
- **Markdown 阅读器**：自写零依赖渲染器（标题/表格/引用/代码块/列表），纯 DOM 构建不用 innerHTML；
  默认全折叠；保留「原文」一键切回，不让排版藏起原话。
  注意：页面是 `String.raw` 模板字符串，内联 JS 里**不能出现裸反引号**，代码围栏用 `String.fromCharCode(96)` 构造。

**验收**：`npm test` 全绿；`/m` 200 / 72,841 bytes；线上 JS 过 `node --check`；
事实直答、建议直读、流式生成、普通接口回归、ZIP、切片确认→索引、界面配置读写全部实测通过。

### 6.18 对话区两处调整（2026-11-04）

**1. 来源卡片暂时不显示**

回答下面原本会挂 3 张 md 文件卡片（标题 + 摘要）。现在前端用 `SHOW_SOURCES = false` 关掉了渲染，
**后端仍照常返回 `sources`**，随时可以开回来（改一个布尔值即可，不用动接口）。

**2. 等待时的三点动画**

提问后到答案回来之间，会在对话区插入一条 LifeOS 消息，内容是三个灰色圆点做上下跳动 +
透明度呼吸，节奏错开 0.18s，与整体极简风格一致（6px 圆点、`--ink3` 灰、无气泡底色）。

实现：`showTyping()` 插入临时节点，`hideTyping()` 在成功/失败回调里移除，
所以无论成功还是报错都不会留下"永远在加载"的僵尸气泡。

### 6.17 RAG 重构：核心事实注入 + 查询扩写（2026-11-04）

**问题**：问"母亲叫什么""哪年考公"一律返回"档案里没有记录"。根因是纯 LIKE 字面匹配，
"妈妈/母亲/张莉"、"考公/考编/省考"之间没有桥梁，且没有兜底事实。

**1. 核心事实注入（`USER_PROFILE` / `IMPORTANT_FACTS` / `CORE_PREFIX`）**

`src/index.js` 顶部三个常量，**每次模型调用（意图识别 + 问答）的 system prompt 都以它开头**：

- `USER_PROFILE`：王磊，男，1995-08-11，北京海淀出生，现居青岛，青岛市工人文化宫。
- `IMPORTANT_FACTS`：父母（王天云 1952 开搅拌罐车 / 张莉 1971）、考编 2020-12-19→2022-07-09 共 15 场、
  2021-12 首次参保、2022 河南省考+青岛面试入职、房产 2019 武汉金色港湾 426,000。
- `CORE_PREFIX` 里写明：**关键事实优先于检索片段**，冲突时以事实为准；问及这些基础信息直接答。

> 所有事实逐条核对过 D1 原文，没有一条是凭印象写的。

**2. 查询扩写（Query Rewrite）**

问答前先让极速模型把问题改写成 3-5 个同义词/实体：

```
我母亲叫什么  → 母亲 妈妈 王丽          （王丽是模型猜的，无害）
哪一年考公的  → 考公 公务员 报考年份 通过考试
```

扩写词与本地抽取的实体合并后一起做整词 LIKE，召回明显变好。

**3. 检索为空也不再直接认输**

以前 `!found` 就返回"档案中未找到"。现在改成给模型一个占位上下文，
让它靠 `CORE_PREFIX` 里的事实回答——基础信息类问题从此不会落空。

**实测（生产 057e4e55）**

| 问题 | 回答 | |
|---|---|---|
| 我母亲叫什么 | 母亲叫张莉 | ✅ |
| 哪一年考公的 | 2020年（2020-12-19 起） | ✅ |
| 我叫什么 | 王磊 | ✅ |
| 我父亲是做什么的 | 父亲王天云（1952），开搅拌罐车 | ✅ |
| 我什么时候买的房 | 2019年 | ✅ |
| 今天好累啊 | record（正确判为记录） | ✅ |

### 6.16 抽屉方向与线框图标（2026-11-04）

**抽屉方向**

| 抽屉 | 位置 | 初始 | 打开 |
|---|---|---|---|
| 设置 ⚙️ | 左侧 | `left:0; translateX(-102%)` | `translateX(0)` |
| 任务 📋 | 右侧 | `right:0; translateX(102%)` | `translateX(0)` |

实现：基础 `.drawer` 是右侧，`.drawer.left` 覆盖为左侧并把阴影方向翻到右边。
`.drawer.on` 写在两者之后，同权重后定义者生效，所以打开态对左右都成立。

**顶栏图标**（不再用 Emoji）

- 左：两条水平线（菜单），`<path d="M4 9h16M4 15h16"/>`
- 右：三行列表 + 圆点，`M9 7h11…` + 三个 `fill:currentColor` 小圆

统一：`viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"`，尺寸 22×22，颜色随文字。

**额度面板图标**：各家官方 logo（矢量），统一化处理

| 平台 | 图形来源 |
|---|---|
| 智谱 | `zhipuai.cn/logo.svg` 裁出 x 0–31.5 的三角组 |
| 魔搭 | simple-icons `modelscope` |
| 硅基流动 | `siliconflow.cn/logo-new.svg` 裁出 x 0–53 的图形 |
| OpenRouter | simple-icons `openrouter` |
| 腾讯 MiMo | simple-icons `tencenthy`（腾讯混元） |
| DeepSeek | simple-icons `deepseek` |

统一化：实心填充 `#9AA0AE`、固定 **13×13** 槽位居中（原 18 太大，缩到约 70%）、
viewBox 紧贴图形本身（裁掉字标留白）。

> 硅基流动的 mark 本身是 2:1 宽图形（53×25.35），在方形槽位里会显矮，
> 这是原 logo 比例决定的。

**状态点必须是真实状态（2026-11-04 修正）**

之前智谱 / 硅基流动 / OpenRouter 显示**灰点**但文字写"免费可用"，原因是：
这三家没有余额查询接口 → `status: manual_check` → 前端把非绿状态一律画成灰点。
**这是假的**——灰点并不代表"不通"，只是"没查余额"。

现在改为真实探测：

- 有余额接口的三家（OpenRouter / 魔搭 / DeepSeek）：余额查得到 → `reachable: true`
- 没有余额接口的三家（智谱 / 硅基流动 / 腾讯）：额外发一次 `GET /models`，
  200 就说明 **Key 有效 + 端点可达** → `reachable: true`
- 前端：`reachable === true` → **绿点 + 免费可用**；`false` → **红点 + 不可用**

所以 Key 失效、额度耗尽被停用、端点不通时，那一行会立刻变红并写"不可用"。

**折叠面板顶部那条线已去掉**（`.fold` 不再画 `border-top`），靠标题间距分隔。

**懒加载：先铺绿点，回来一个刷一个（2026-11-04 定稿）**

不做"等全部查完再渲染"，改成**乐观渲染 + 逐个刷新**：

1. 打开设置 → 立刻铺出 6 行：默认 **绿点 + 免费可用**；
   DeepSeek 显示**上次存下的余额**（`localStorage['lifeos_quota_p_v1']`）
2. 同时并行发 6 个请求 `GET /m/api/quota?provider=<id>`
3. 哪个先回来就先刷新哪一行：通 → 绿点；不通 → **红点 + 不可用**
4. DeepSeek 的余额随请求回来即时更新

因此**页面永远不卡**：最慢的那家不影响其他行，也不阻塞抽屉打开。

后端配合：

- `/api/quota?provider=zhipu|modelscope|siliconflow|openrouter|tencent|deepseek`
  返回单家结果（`{ ok, quota }`）
- 每家有**独立 KV 缓存键** `quota:p:v1:<id>`，TTL 90 秒，互不影响
- 不带 `provider` 时仍返回聚合结果（兼容旧调用）

> 代价：刚打开的一瞬间，连不上的那家会先显示绿色再翻红。
> 这是"乐观渲染"的固有取舍——用一次短暂的乐观换永远不转圈。

**性能：点开即见，不消耗额度**

| 问题 | 答案 |
|---|---|
| 探测会消耗模型额度吗？ | **不会。** 用的是 `GET /models`（模型列表接口），不生成 token、不计费。 |
| 会卡吗？ | 优化前首次约 **2.7s**；现在 **0.4s**，且前端先渲染本地缓存，观感零等待。 |

两层缓存：

1. **服务端 KV 缓存**：`quota:report:v1`，TTL **90 秒**。
   90 秒内重复打开直接返回缓存（响应带 `cached: true`、`age_s`），不重复探测。
   想强制刷新：`GET /api/quota?refresh=1`。
2. **前端本地缓存**：`localStorage['lifeos_quota_v1']`。
   点开设置先用上次结果渲染（立即可见），再后台请求刷新并重画。
   请求失败时保留旧数据，不会把已有内容清空。

实测（生产）：

```
第一次 refresh=1  → 2.73s（真实探测 6 家）
之后             → 0.41s / 0.45s / 0.45s（cached=true）
```

### 6.15 任务队列双 Tab 改造（2026-11-04）

**抽屉头部**：原来的「查看历史已完成任务」单按钮 → 两个并排 Tab

- `待完成`（默认选中）/ `已完成`
- 选中态：字体加粗 + 底部 2px `#4D6BFE` 横线；未选中：灰色

**状态色规范**

| 状态 | 颜色 | CSS |
|---|---|---|
| `pending` 待领取 | 🟡 黄 | `.dot.pending` |
| `processing` 处理中 | 🔵 蓝 | `.dot.processing` |
| `completed` 已完成 | 🟢 绿 | `.dot.completed` |
| `failed` 失败 | 🔴 红 | `.dot.failed` |

**过滤规则**（纯前端 `Array.filter`，切 Tab 不重复请求）

- 待完成 → `pending` + `processing`；空列表显示「太棒了，当前没有需要处理的待办任务。」
- 已完成 → `completed` + `failed`；空列表显示「历史空空如也。」

**任务卡片**

```
● #7  模型误读纠正：青岛买房          🗑️
  领取人 文化宫培训部 · 2026-11-04 09:06:24
```

- 左侧状态点，中间标题 + 小字（领取人 / 生成时间），右侧 🗑️
- 删除：二次确认 → `/m/api/tasks/delete` → 从本地数组移除并重渲染
- **已完成 Tab 下点卡片** → 弹出结果预览，只截前 500 字（超出部分标「仅预览前 500 字」）

**数据拉取**

打开抽屉时调 `GET /m/api/tasks/list`（**不带 `fields=lite`**，否则拿不到 `result`，弹窗会是空的），
结果存进 `allTasks`，切 Tab 只做本地过滤。

### 6.14 设置面板折叠化（2026-11-04）

参照 Grok 的折叠面板，用原生 `<details>` / `<summary>`，零 JS 交互。

**结构（自上而下）**

1. `模型额度`（默认折叠）
2. `访问密钥`（默认折叠，**在最下方**）
3. 连接状态 + 版本号（合并到页脚两行，不单独占顶部）

**倒三角**：纯 CSS 三角（`border-left` 向右），`details[open]` 时 `rotate(90deg)` 变向下。

**额度行布局**（Flexbox 两端对齐）

```
[图标]  [名称]  …………  [绿点] [状态]
```

排序按调用顺序，**DeepSeek 放最后**（付费、兜底）：

| # | 图标 | 名称 | 状态文案 |
|---|---|---|---|
| 1 | 智谱 | 智谱 GLM-4-Flash | 免费可用 |
| 2 | 魔搭 | 魔搭 Qwen | 免费可用 |
| 3 | 硅基流动 | 硅基流动 Qwen | 免费可用 |
| 4 | OpenRouter | OpenRouter | 免费可用 |
| 5 | 腾讯 | 腾讯 MiMo | 免费可用 |
| 6 | DeepSeek | DeepSeek | 余额: 21.9 CNY |

**图标**：全部为官方矢量 SVG，统一填充 `#9AA0AE`（`--ink3`），20×22 容器内等比缩放。

- ModelScope / OpenRouter / DeepSeek / 腾讯混元：取自 `simple-icons`（24×24 单路径）
- 智谱、硅基流动：`simple-icons` 没有收录，从各自官网 logo 中裁出图形部分
  - 智谱 `zhipuai.cn/logo.svg` → 取 x 0–31.5 的三角组，`viewBox="0 0 31.5 27"`
  - 硅基流动 `siliconflow.cn/logo-new.svg` → 取 x 0–53 的图形，`viewBox="0 0 53.02 25.35"`

> 注意：这两个官网给的是**整条字标**（含文字），必须裁 viewBox 才能当图标用。
> 图标为内联 SVG 字符串，不走外链，也不受 CSP `img-src` 限制。

- 状态文案：DeepSeek 显示真实余额，其余「免费可用」；`not_configured` 显示「未配置」+ 灰点
- 每行 `border-bottom: 1px solid var(--line)`，最后一行去掉
- 面板内字号统一 14px

### 6.13 移动端体验优化（2026-11-04）

**1. 锁死缩放**

```html
<meta name="viewport" content="width=device-width, initial-scale=1.0,
      maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
```

配套：
- `*{touch-action:manipulation}` —— 禁止双击缩放
- `html{-webkit-text-size-adjust:100%}` —— 禁止横屏自动放大字号
- 所有输入框 `font-size:16px` —— **低于 16px 时 iOS 会在聚焦瞬间自动放大页面**，这是"缩放乱跳"的主因

**2. 设置抽屉升级为功能面板**

| 区块 | 内容 |
|---|---|
| 密钥 | 输入 + 保存并连接 + 清除（原有功能） |
| 额度 | 打开抽屉时拉 `GET /m/api/quota`，逐平台显示余额 |
| 版本 | `v2.0 · 2026-11-04T17:50Z` |

额度行的渲染规则：

- 能查到数值 → 显示 `数值 + 单位`，按 green/yellow/red 着色
- 查不到但给了控制台地址 → 显示「跳转控制台」链接（新窗口打开）
- 两者都没有 → 显示「不可查」

> ⚠️ 手机端只有访问密钥（只授权 `/m/api/*`），**不能直接调 `/api/quota`**（那是 D1 Bearer token 的范围）。
> 所以新增了 `/m/api/quota` 别名，与 `/api/quota` 同一份实现。

**3. 键盘遮挡**

- 页面高度用 `100dvh`（不是 `100vh`），随键盘伸缩
- 输入框 `focus` 时延迟 250ms 把聊天区滚到底部，等键盘动画结束再滚，否则滚不到底

### 6.12 更正闭环与任务抽屉优化（2026-11-04）

**1. 更正写入档案**

任务 #7 的 `result`（1024 字）已通过 `scripts/apply_correction.py` 落盘：

| 字段 | 值 |
|---|---|
| doc_id | `doc_2954da7b-a8f7-4741-a520-0c8b41dd4cf2` |
| path | `系统说明/误读纠正_青岛买房.md` |
| category | `correction` |
| source | `system_task` |
| 大小 | 2,716 字节（含脚本加的来源头） |

脚本用法：

```bash
python scripts/apply_correction.py --task-id 7
python scripts/apply_correction.py --task-id 7 --dry-run      # 只看不上传
python scripts/apply_correction.py --task-id 7 --path "..."   # 换路径避开 409
```

它按任务 id 取 `result`，加一段来源头（任务号/标题/执行人/状态），再走 `/api/upload`。

**2. 任务抽屉默认只看待办**

- 默认只展示 `pending` / `processing`
- 没有待办时显示「当前无待办任务。」，并提示"还有 N 条已完成"
- 顶部小胶囊「查看历史已完成任务」切换全量，再点变回「只看待办」
- 删除逻辑不变，仍是从库里 `DELETE`

**3. ⚠️ 观察到的副作用（重要）**

更正文档入库后，「我什么时候买的房」的答案从"2023年9月14日"变成了**"档案里没有记录"**。

原因：这份文档的核心句是**否定式**（"更正后表述：无此购房行为。本人从未在青岛购房。"），
模型读到后把"没在青岛买过"泛化成了"没买过房"，而文档里"2019 武汉"那条正面事实被忽略。

**教训**：写更正文档时，**正面事实要放在最前面**，否定句必须限定范围（"仅限青岛"），
否则会从一种幻觉变成另一种错误。

### 6.11 意图识别与检索精度修复（2026-11-04）

**1. 意图提示词重写**

旧提示词只有三行，模型把"今天天气不错，想吃点好的"判成 QUERY 去查库。新提示词明确：

- `RECORD`：分享生活、碎碎念、发感慨、陈述事实计划；**带问号但在聊天也算 RECORD**
- `QUERY`：明确索取档案里的历史事实（时间/地点/金额/人物身份）
- 判据一句话：**是不是在向系统索取档案里的既有事实**
- 拿不准一律 RECORD（多存一条没损失，误判成查询会白跑检索）

**2. 废弃单字拆解**

旧实现把"母亲"拆成 `LIKE '%母%' OR LIKE '%亲%'`，405 篇里几乎每篇都有这两个字，检索等于随机。现在：

- 纯正则抽**整词实体**（最小 2 字，绝不拆单字）：先删虚词（的/了/我/叫…），再把疑问词当切分边界
- 整词匹配 → 同义词扩充（买房→购房/房产/不动产）→ 2 字词组兜底 → 都没有就返回"档案中未找到"
- 排序：标题命中 > 词频 > 词频密度；大文档里只提一两次的"顺带提及"直接剔除

**3. 清理无效证据卡片**

- 检索为空 → 不调模型，直接 `sources: []`
- 模型回答含"没有记录/未找到"且答案很短 → `sources: []`

**4. 温度降为 0**

同一问题三次出现"张莉 / 档案里没有记录 / 母亲叫张莉"三种答案。事实类问答不该有随机性，答案生成温度从 0.3 改为 0，三次稳定一致。

**实测结果（2026-11-04）**

| 输入 | 预期 | 实际 | |
|---|---|---|---|
| 今天好累啊 | record | record，已存入 | ✅ |
| 我母亲叫什么 | 命中人物画像 | "张莉"，来源含人物画像/总时间线 | ✅ |
| 我什么时候买的房 | 准确时间地点 | "2023年9月14日" | ❌ 见下 |

**已知缺陷：时间类问题会答错**

根因（已定位到字符位置）：`总时间线_全量版_v2.md` 里"买房"出现在第 12176 字（2023-06-06 庄母反对），
而真实购房事实"2019-07-22 武汉金色港湾不动产登记"在第 **8025 字**——差 4000 字，关键词窗口盖不到。
模型只能看见 2023-09-14 的"便签补录"行，于是把补录日期当成购房日期。

试过但**无效**的手段（都已回滚或保留但不起作用）：
- 提示词禁止把补录日期当事件日期 → 模型不遵守
- 按日期升序补窗 → 抓到的是"租房/房子"这类同字噪声（2009 租房、2017 租房）

**真正的解法**（尚未实施）：把时间线文档做成**结构化日期索引**（解析 `YYYY-MM-DD | 事件 | 证据` 表行入库），
按实体查行而不是按关键词找窗口。或者做分块索引 + 向量检索。这不是调提示词能解决的。

### 6.9 手机页面缓存与版本自愈

**现象**：手机上打开 `/m` 看到旧版页面。

**已排查并排除的原因（2026-11-04）**：

- 项目里**没有** `public/` / `dist/` / `static/` 目录，两个 wrangler 配置里也**没有** `assets` 字段；
- 部署输出里没有 `ASSETS` 绑定（只有 KV / DB / AI / RATE_LIMITER / ENVIRONMENT）；
- `/m`、`/m/`、`/m/index.html` 三个路径返回的是**同一份**新版 HTML；
- 没有注册任何 Service Worker。

所以**不需要** `assets.run_worker_first`——那套配置在纯 Worker 项目里没有作用对象。

**真正的原因**：iOS「添加到主屏幕」的独立应用（`display: standalone`）会忽略 `Cache-Control: no-store`，长期留住首次加载的快照。

**已实施的修复**：

1. **构建号**：`src/mobile-page.js` 的 `MOBILE_BUILD`，渲染时注入 HTML 的 `<meta name="lifeos-build">` 与页面脚本。
2. **公开比对端点**：`GET /m/version` → `{ ok: true, build: "..." }`（不含敏感信息，未登录也能访问）。
3. **页面自愈**：页面加载时比对自身构建号与服务端构建号，不一致就 `location.replace('/m?b=<新版本>')` 强制换一次。
   用 `sessionStorage` 记录"这个旧版本已尝试过"，**不会无限重载**。
4. **缓存头加固**：`Cache-Control: no-store, no-cache, must-revalidate, max-age=0` + `CDN-Cache-Control: no-store` + `Pragma: no-cache` + `Expires: 0`。

**以后改了页面要怎么做**：把 `MOBILE_BUILD` 改成新的时间戳，重新部署。手机下次打开会自动换新，不用手动清缓存。

### 6.10 排查工具

**三个端点都是 GET，都需要 Bearer token**（`lc_` 开头的令牌，见 `scripts/.lifeos_token`）。

> 2026-11-05 线上实测：三个端点不带 token 全部返回 `401`，带 token 全部 `200`；
> 用 POST 打 `/api/ai/probe` 返回 `405 method_not_allowed`（代码里三者都是 `method !== "GET" → 405`）。
> 早期 `scripts/qa_sweep.mjs` 把 probe 写成 POST，所以那份巡检输出里的 probe 失败是脚本自己的错，不是服务的问题。

```bash
GET /api/ai/router     # 通道清单 + configured + 缺哪个 Secret + 预算余额
GET /api/ai/models     # 各账号当前可用的模型 id（模型名报错时对照这个）
GET /api/ai/probe      # 逐通道发最小请求，返回真实状态码与响应体
```

**这三个不是公开调试接口**：响应里含通道配置状态、缺哪个 Secret、当日付费预算余额。
`probe` 尤其重——它会对**每个**配好的通道真发一次最小请求。2026-11-05 线上实测耗时：
`router` 0.6s、`models` 3.6s、`probe` **18.5s**（8 条通道全配好时）。
既慢又真扣各家配额，别拿它做健康检查轮询；日常只看 `router` 就够。

> 注意别和 `POST /m/api/ai/probe` 混了：那个是手机端的**单通道**连通性探针，
> 走完整调度链只发一次合成请求（`archiveContext:false`，不含个人档案），实测 9s 量级。
> 两者名字像，做的事不一样。

**判断口诀**：`401` = Key 不对；`402` = 账号没钱；`403` = 账号没验证/没权限；`404` = 模型名不对（去看 `/api/ai/models`）；`400` + 空 body + 0ms = Secret 存进去的是垃圾值（见 6.2 的 Ctrl+V 坑）；`405` = 方法用错了（这三个只认 GET）。

**两个必须知道的风险：**

1. `openrouter/auto` 在 OpenRouter 官方模型表里的 pricing 是 `-1 / -1`，意思是**按实际路由到的模型计费，不是免费**。当前 `OPENROUTER_MODEL` Secret 指向 `openrouter/free`（真免费），所以暂时没问题；但如果有人把它改回 `openrouter/auto`，这条通道会绕过每日 1 元护栏产生真实费用。
2. 腾讯线（2026-11-18 更新）：旧 key 配 `mimo-v2.6-flash` / `minimax-m3.1-flash` 历史 25/34 次全降级，根因是旧 key 失效。新 key 已写入 `TENCENT_MIMO_API_KEY` 与 `TENCENT_MINIMAX_API_KEY`，模型统一改为 `hy4-flash`（modelPin 钉住），线上实测命中 `tencent/hy4-flash`、免费 0 元。若将来再失效，先查 TokenHub 控制台的真实模型 id，别照旧名字猜。

### 6.3 前端指定模型

`POST /api/ai-chat` 的 `model_preference`：

- `auto`（默认）：走完整 6 级链；
- 具体模型（如 `glm-5.3-flash`、`deepseek`）：**先试它**，失败再降级到 auto 链。

响应里会带回 `model_used`、`model_label`、`elapsed_ms`、`degraded`、`attempts`，前端底部状态栏显示"用了哪个模型 · 耗时"。

### 6.4 调用日志

每次调用都写一行 `chat_logs`：

| 字段 | 含义 |
|---|---|
| `model_used` | 最终成功的模型名（记录路径存的是判意图用的模型） |
| `provider` | 提供商（zhipu / siliconflow / groq / deepseek） |
| `elapsed_ms` | 总耗时，含降级重试的全部尝试 |

`role='user'` 行存用户原话，`role='assistant'` 行存问答产出。

### 6.5 每日付费预算护栏（2026-11-04 上线，2026-11-05 按 Owner 口径从 1.0 收到 0.5）

**规则：每天付费模型最多花 1.00 元，超了只走免费池。**

| 项 | 值 |
|---|---|
| 上限 | `DAILY_BUDGET_RMB = 1.0` |
| 单次计费 | 每次成功调用付费模型固定记 `0.01` 元（不解析 token，保守估算） |
| 记账表 | `daily_cost (date TEXT PK, cost_rmb REAL)` |
| 记账语句 | `INSERT ... ON CONFLICT(date) DO UPDATE SET cost_rmb = cost_rmb + excluded.cost_rmb`（原子 upsert） |
| 检查时机 | 链里存在付费候选时，先读当天花费，再决定是否跳过付费档位 |

行为：

- `cost_rmb < 0.5`：正常调用，付费成功后立即记账。
- `cost_rmb >= 0.5`：**所有付费模型被跳过**，只走免费池；响应里的 `attempts` 会显示 `skipped_budget_exhausted`。
- 付费被跳过且免费池也全挂：返回 `code=budget_exhausted`，提示「今日付费预算已用完，请明天再试」，同时仍返回命中的原文摘录，不让用户空手而归。
- `daily_cost` 读不出来（表缺失/DB 异常）时按**已用完**处理（fail-closed）：宁可降级到免费池，也不在数据库异常时放开付费。

查看当前额度：

```bash
GET /api/ai/router     # 需 Bearer token；返回 budget: { limit_rmb, spent_today_rmb, remaining_rmb, paid_allowed }
```

**注意**：这道护栏只管 `/api/ai-chat` 的调度链。AI 助理走的是 `ai-gateway.js` 自己那套预算（`budgetState`），两套独立，互不影响。


### 6.30 v3 理解层 + 分段索引 + 会话/成本（2026-11-05，Phase 0—3）

主矛盾定死在这一轮：**他的输入是自然语言，而系统的操作是数据库式的**。
所以先加一层「理解」，再让四类意图各走各的链路，而不是把所有话都塞进同一个问答接口。

新增模块：

| 文件 | 职责 | 参照的成熟方案 |
|---|---|---|
| `src/intent.js` | 规范化 → 规则分类 → 低置信才调免费模型，同时产出检索词与「我理解成…」 | RouteLLM / FrugalGPT（便宜优先）、Semantic Router（能确定性判定就不花钱）、LlamaIndex router（分类与扩写合并成一次调用） |
| `src/v3-pipeline.js` | 记一笔（幂等 L0）、派任务（方案→悬赏池）、跨设备会话、成本面板、分段召回合并 | Stripe Idempotency Keys、Letta/MemGPT（先存原文再加工）、ChatML 会话三元组 |
| `src/chunk-index.js` | ≤900 字分段 + bigram 预分词 + FTS5 BM25 + 字区间引用 | SQLite FTS5 external-content + 触发器（官方推荐）、中文 bigram 分词（多数中文 SQLite 检索项目的通用做法） |

四类意图与执行：`query` 检索后作答并给出处；`record` 落 inbox 等后台整理；`ask` 只聊天不检索；
`task` 直接生成四段方案进「待完成」悬赏池，不在手机上硬答。
每条回答上方带「我理解成：…」，点一下可改判重发（`force_intent`）。

手机端界面（Phase 0）：底部由五枚等权按钮改成 **1 个输入框 + 1 枚 AI 模式胶囊 + 1 枚 ＋**；
模型与角色合并进同一个底部面板；设置分成 常用 / 档案与数据 / 事实与洞察 / 界面与接入 四组；
新增「今日成本」面板（含分段索引进度与「再建一批」）。

数据库（migration 0028，已对生产执行）：`doc_chunks` + `doc_chunks_fts`（FTS5，含三个同步触发器）、
`chat_logs.session_id / msg_key` 及唯一索引。写入幂等不新建表，复用 `lifeos_inbox.idempotency_key UNIQUE`。

补做（同一天）：分段命中之外，标题命中的文档把「【开头】前 700 字」顶到上下文最前；答「没有记录」而手里有片段时自动换更强模型重答一次（流式与桌面两条路，meta 行明说）；fact_index 兜底移到亲属守卫之前，先给有证据的答案再说「没记录」。

验收数字：意图分类线上 **10/10**（规则层本地 15/15，单测 12 项并入 `npm test`）；
分段索引 **40,390 段 / 445 篇（100%）**，MATCH 300—780ms；
幂等重发返回 `duplicate=true` 且不新增行；会话二次推送实际新增 0 行；
成本面板 ¥0.03 / ¥0.50、今日 7 次调用（含按家拆分）。

细节与遗留（向量召回、14 篇超大文档未建完、手册文案过期、12 条改进点）见
`docs/LIFEOS_V3_EXECUTION_LOG.md`。


### 6.31 升级记录板块 + 全局北京时间（2026-11-05 下午）

Owner 两条要求：**手册里要能看到历次升级变动**；**时间全部按北京时间显示**。

升级记录（参照 Keep a Changelog + App 内 What's new 的做法）：

- 权威源文件 `docs/CHANGELOG.md`，用大白话按天写，每条标 **界面 / 数据 / 架构 / 修复 / 事故**，
  写"改了什么 + 对你有什么用"，不写技术黑话。历史（11-01 至 11-05）已经回补进去。
- `scripts/build-changelog.mjs` 把它构建进 `src/changelog-content.js`，与 `build-manual.mjs` 同一套路；
  `scripts/manual-check.mjs` 会核对源文件指纹，改了 md 忘了构建 → `npm test` 直接红。
- 内容**随页面一起下发**（`<script type="application/json" id="changelogData">`），
  所以不联网、不鉴权、不占后端额度也能看——今天 D1 读额度打满、问答全 503，这个板块照样能打开。
- 入口两处：设置 → 常用 → 「升级记录」；使用指南标题栏的「升级记录」按钮。
  入口上有未读小红点（`data-latest` 与 localStorage 里已读日期比较，不联网判定）。
- 接口 `GET /m/api/changelog` 与 `GET /api/changelog` 保留，供其它客户端取同一份。

北京时间（成熟做法：存 UTC，按用户时区渲染）：

- `src/time.js` 是唯一口径模块：`utcMs / bjLabel / bjDay / bjToday / BJ_DAY_SQL / BJ_TODAY_SQL`；
  手机端因为是内联脚本，另有一份等价的 `utcMs/bjText`，`tests/time.test.mjs` 7 项钉住行为。
- 库里仍存 UTC，不改历史数据；显示层一律 +8：任务时间、档案存入/写下时间、更正时间、
  事实版本历史、一页小抄确认时间、成本面板构建时间，近一两天直接显示「今天 15:20」「昨天 09:03」。
- **按天聚合的日界也改成北京零点**：`daily_cost`、成本面板今日花费/调用、近 7 天曲线、
  每日付费上限判定（`model-router` 的 `date('now','+8 hours')`）。
  原来 UTC 零点等于北京 08:00，会让"今日额度"每早被莫名清零、夜间花费算到前一天。
- 一个踩过的坑：`time.js` 里的 `\d` 被写成含 `]` 的坏字符类，导致所有时间走 `Date.parse` 的本地时区分支，
  整整差 8 小时；现在正则一律用 `[0-9]`，并由单测覆盖。
