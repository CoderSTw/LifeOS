# LifeOS Cloud 日常使用闭环 · 实施结果

> 完成时间：2026-10-31 20:10（GMT+8）
> 生产：`https://lifeos-mvp.wanglei-lifeos.workers.dev`
> 本次只新增能力，未改动任何已有数据（125 事件 / 42 人物 / 255 文档 原样保留）

---

## 一、10 个问题的直接回答

### 1. 是否已经真正部署到生产 Cloudflare Worker？

**是。** 已部署，Version 含 2 个 cron 触发（`0 3 * * *` 清理日志、`*/10 * * * *` 处理 Inbox）。
新增表 `lifeos_inbox` 已在生产 D1 建好（migration 0009）。
**cron 已实测真实触发**：2026-10-31T12:00:19Z 写下心跳 `meta:inbox_worker`。

### 2. iPhone 记录入口是否可以使用？

**可以。** 三种快捷指令建法写在 `LifeOS_日常使用手册.md`：手动输入 / 分享菜单 / 语音口述。
只需填 1 个 URL + 2 个请求头，3 分钟能建好。

### 3. Mac 是否可以通过 HTTP 或 MCP 使用？

**可以，两种都行。**
- HTTP：`POST /api/inbox` 提交、`POST /api/ask` 查询（curl 示例见手册）
- MCP：`https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp`（10 个工具，Claude Desktop 可直接配）

### 4. DeepSeek 是否可以通过快捷指令完成记录和查询？

**可以，但要分两步**（DeepSeek App 本身不能发 HTTP）：
1. 记录 → iPhone 快捷指令提交到 `/api/inbox`
2. 查询 → 快捷指令调 `/api/ask` 拿到 `context`，复制给 DeepSeek，附一句「以上是我的档案，请据此回答」

手册第三节有完整配置表。

### 5. 云端自动整理是否真正运行？多久执行一次？

**队列和定时任务真正运行：每 10 分钟一次，已实测触发。**
但**AI 整理目前不产出结果**，因为没配置模型 Key —— 这是设计好的行为：没 Key 时不伪造整理结果，条目保持 `pending`，心跳里写明原因。

**AI 整理链路本身已经端到端验证过**（本地用 mock 模型跑通）：
提交 → cron 取件 → 调模型 → 落库 `lifeos_event`（`status=draft`、`provenance=云端整理（AI）`、`source_ref=INBOX:<id>`）→ inbox 标记 `organized` 并回填 `linked_entity_id`。

### 6. 是否需要我额外配置 AI API Key？在哪里配置？

**需要。** 三个 Secret，在项目目录执行：

```powershell
cd C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test

node node_modules\wrangler\bin\wrangler.js secret put AI_API_BASE -c wrangler.production.jsonc
# 填：https://api.deepseek.com/v1        （或任何 OpenAI 兼容地址，不要带 /chat/completions）

node node_modules\wrangler\bin\wrangler.js secret put AI_API_KEY -c wrangler.production.jsonc
# 填：你的 API Key

node node_modules\wrangler\bin\wrangler.js secret put AI_MODEL -c wrangler.production.jsonc
# 填：deepseek-chat（或你账号可用的模型名）
```

配完**不需要重新部署**，下一个 10 分钟 tick 就会开始整理。用 `GET /api/inbox/stats` 看 `ai_configured` 是否变 `true`。

> Key 只存 Cloudflare Secret，不进 D1、不进 KV、不进代码、不返回给客户端。

### 7. 新增的接口地址

| 方法 | 路径 | 权限 | 作用 |
|---|---|---|---|
| POST | `/api/inbox` | write | 提交一条记录 |
| GET | `/api/inbox?limit=20&status=pending` | read | 列出记录与状态 |
| GET | `/api/inbox/:id` | read | 读单条（含原始内容、整理结果、错误） |
| POST | `/api/inbox/:id/retry` | write | 重置为待处理，重新排队 |
| GET | `/api/inbox/stats` | read | 统计 + 心跳 + 最近 5 条 |
| POST | `/api/ask` | read | 按问题检索档案（factual / analysis / advice） |
| POST | `/mcp` | read | 原有 MCP，10 个工具不变 |

### 8. 如何进行第一次真实记录？

iPhone 建好快捷指令后直接说/打一段话即可。命令行版：

```bash
curl -s https://lifeos-mvp.wanglei-lifeos.workers.dev/api/inbox \
  -H "Authorization: Bearer <写入凭证>" \
  -H "content-type: application/json" \
  -d '{"content":"今天想起高中时的一段经历……","source":"iPhone"}'
```

返回 `inbox_id`，10 分钟内 cron 会处理；用 `/api/inbox/stats` 看进度。

### 9. 如何根据 LifeOS 查询和获得建议？

```bash
curl -s https://lifeos-mvp.wanglei-lifeos.workers.dev/api/ask \
  -H "Authorization: Bearer <只读凭证>" \
  -H "content-type: application/json" \
  -d '{"question":"我最早从什么时候开始学竹笛？","mode":"factual"}'
```

返回 `context`（真实档案片段）+ `sources`（每条可回溯到 V4 文件）+ `conflicts` + `coverage_note`。
把 `context` 交给任何 AI 就能得到分析；`mode=analysis/advice` 时若配了 AI Key，服务端也会直接给归纳。

### 10. 哪些功能因平台限制暂时无法完成？

| 项 | 状态 | 原因 |
|---|---|---|
| AI 自动整理 | ⏸ 待配置 | 缺 `AI_API_KEY`（你只需填 3 个 Secret） |
| DeepSeek App 原生调用 | ❌ 不可行 | DeepSeek 手机 App 不支持自定义 HTTP 工具，只能走快捷指令 |
| 全文索引加速 | ⏸ 未做 | 当前用 `LIKE` 检索，520 条量级完全够用；上万条时再上 FTS5 |
| 语义检索（向量） | ⏸ 未做 | 需 Vectorize（免费额度有限），当前关键词检索够用 |
| R2 原件存储 | ⏸ 未启用 | 你的账号 R2 未开通；97 个原始文件目前只建索引 |

---

## 二、验证记录（都是真实执行的）

| # | 测试 | 结果 |
|---|---|---|
| 1 | 提交测试 Inbox | ✅ 201，返回 `INB-C30DD7097526AFBC` |
| 2 | 同内容重放 | ✅ 200 `duplicate:true`，未产生第二条 |
| 3 | D1 收到内容 | ✅ 内容与 preview 一致 |
| 4 | 触发云端整理（生产） | ✅ cron 12:00:19Z 写心跳，`ai:not_configured` |
| 5 | 触发云端整理（本地+mock 模型） | ✅ `organized`，生成 `EVT-2026-0001`（draft） |
| 6 | factual 查询「竹笛」 | ✅ 14 条来源，首条为 EVT-2004-0022 拜师学竹笛 |
| 7 | factual 查询「考公务员」 | ✅ 2 条来源（入职体检事件 + 考公成绩单报告） |
| 8 | analysis 查询 | ✅ 6 条来源，返回 `synthesis_note` 说明未配 AI |
| 9 | 只读凭证写入 `/api/inbox` | ✅ 403 |
| 10 | 原有 MCP | ✅ 10 工具，`lifeos_search` 正常 |
| 11 | 测试数据清理 | ✅ inbox 0 条，事件仍 125 条 |

---

## 三、两个凭证

| 用途 | client_id | role | 权限 |
|---|---|---|---|
| **记录**（iPhone/Mac 提交） | `inbox-writer` | write | 可提交 Inbox、可重试；**不能改档案、不能删** |
| **查询**（AI 读取） | `ai-readonly` | read | 只能读；写任何东西都 403 |

两个 secret 已在上一条消息里给过，**没有写进任何文件**。丢了就用管理员凭证吊销重建。

---

## 四、实现要点（供以后维护）

### 4.1 数据表

`lifeos_inbox`：`content`（原始，永不覆盖）、`ai_summary`、`source_platform`、`client_created_at`、`received_at`、`status`、`attempts`、`last_attempt_at`、`processed_at`、`linked_entity_type/id`、`organized_json`、`error`、`idempotency_key`（UNIQUE）、`content_hash`。

状态机：`pending → processing → organized / needs_review / failed / awaiting_ai`。

### 4.2 归档规则落实

| 规则 | 实现 |
|---|---|
| 原始内容不被覆盖 | `content` 只插入不更新；整理结果写 `organized_json` |
| 不编造时间 | 提示词明令"日期不确定就留空 + unknown"，代码强制校验 precision 枚举 |
| 不硬匹配人物 | 提示词要求"不确定就留空 + needs_review" |
| 不覆盖冲突 | AI 只新增，不改已有行；冲突仍走 `lifeos_conflict` |
| 新记录标 draft | 云端生成的事件 `status='draft'`，等本人确认 |
| 来源可追溯 | `source_ref=INBOX:<id>`、`v4_path=inbox:<id>` |
| 不重复归档 | 幂等键 + `status` 判断 + `attempts` 上限 |
| 失败可重试 | `POST /api/inbox/:id/retry` 重置计数 |

### 4.3 查询不整库塞上下文

`/api/ask` 先抽关键词（剥停用字 → 连续片段 → 2-gram 兜底），最多 8 个词，**每个词一个独立占位符**做 `LIKE`，三类各查一次，按命中词数打分取前 8/5/6 条，再拼上下文。

> 这里踩过一个坑：最初所有列共用同一个 `?n`，导致只搜到最后一个词（问"考公务员考了几次"返回 0 条）。改成每个词独立占位符后正常。

---

## 五、下一步（按顺序做就行）

1. **配 3 个 AI Secret**（上面第 6 条命令），然后 `GET /api/inbox/stats` 看 `ai_configured:true`
2. **建 iPhone 快捷指令**（手册第一节，3 分钟）
3. **说一段话试试**，10 分钟后用 `/api/inbox/stats` 看它变成 `organized` 或 `needs_review`
4. **在 Mac 上问一句**「我最早从什么时候开始学竹笛？」，看返回的 `context` 是不是真的来自你的档案

第 3、4 步都通了，这套东西就算真正跑起来了。
