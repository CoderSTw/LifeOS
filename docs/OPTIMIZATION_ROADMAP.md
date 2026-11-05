# LifeOS 成熟方案对照与优化路线

> 建立：2026-11-05。起因：Owner 要求「以后所有改动先参照网上成熟方案」，
> 且自评当前可用度不足 60%。本文是差距清单 + 优先级 + 验收口径，不是一次性重构承诺。
> 原则：一次只落地一件事，每件都带线上验证和可回滚路径。

## 1. 参照的成熟方案

| 方案 | 它做对了什么 | 对 LifeOS 的启示 |
|---|---|---|
| [ChatGPT Memory](https://help.openai.com/en/articles/8590148-memory-in-chatgpt) | 设置 → 个性化 → 管理记忆；可查看、编辑、逐条删除；记忆与聊天记录分开 | 小抄/事实必须有「查看 + 编辑 + 停用 + 撤销」，不能只有一个 ✕ |
| [Mem0](https://github.com/mem0ai/mem0) | 独立记忆层，add/update/delete/consolidation；但 v3 改 ADD-only 后出现[陈旧矛盾](https://github.com/mem0ai/mem0/issues/4956)与[97.8% 垃圾](https://github.com/mem0ai/mem0/issues/4573)的教训 | 自动抽取不能只增不改；必须有来源、置信度、人工确认与冲突处理 |
| [Zep / Graphiti](https://github.com/getzep/graphiti) | 时序知识图谱：每条事实有 `valid_at` / `invalid_at` 和来源，支持事实随时间变化 | 事实层不能只有「当前值」；要能回答「当时是什么」和「谁说的」 |
| [Letta / MemGPT](https://github.com/letta-ai/letta) | Core memory（常驻上下文、可见可改）与 archival memory（检索）分层 | 小抄就是 core memory；档案检索是 archival memory，两者边界要清楚 |
| [Hybrid Search RAG](https://github.com/chatterjeesaurabh/Contextual-RAG-System-with-Hybrid-Search-and-Reranking) / [Hybrid + rerank](https://ubuntu.com/blog/hybrid-search-and-reranking-a-deeper-look-at-rag) | 关键词（BM25）+ 向量语义召回 + reranker 精排 | 只靠 LIKE 频次会漏同义表达；需要「关键词召回 + 语义召回 + 精排」 |

## 2. 当前差距（按优先级）

### P0：决定「能不能用」的三件事

**P0-1 检索仍缺语义召回**

- 现状：LIKE 整词/单字 + 密度 + 层级权重；「我老婆叫什么」仍会被「团团」的高频「老婆」压住。
- 成熟做法：BM25 + 向量混合召回，再 rerank 取前 3。
- 最简落地：D1 内建 bigram 影子列 + LIKE/BM25 打分（先不引入向量），再评估 Cloudflare Vectorize；
  改动仍集中在 `contentSearch` 与 `queryDocs`，必须同步。
- 验收：`母亲 / 庄谨瑜 / 金色港湾 / 我老婆叫什么` 四个查询，top-3 至少 3 个符合人工判断；
  延迟 < 1.5s；无 500。

**P0-2 事实层没有生命周期（已完成 2026-11-05）**

- 现状：`pinned_facts` 只有 `fact_key/value/source/confirmed_at/active`；
  没有版本、没有 valid_at、没有冲突检测；改名/改值直接覆盖。
- 成熟做法：事实 = 主体 + 谓词 + 值 + 来源 + 有效时间 + 状态（active/superseded）；
  新事实与旧事实冲突时保留两版并请人确认（参考 Graphiti 的时序、Mem0 的 consolidation 教训）。
- 已落地：migration `0027_fact_versions.sql` + `pinned_fact_versions`
  （event / valid_from / valid_to / source）；新增/改值/改名/停用都留一版，
  一页小抄每条事实有「历史」入口。当前值仍在 `pinned_facts`。
- 待补：一键回滚到某一版；冲突检测（新旧值矛盾时主动提示）。
- 验收：改一条事实的值后，旧值仍可查；`我老婆叫什么` 只命中当前有效版本。

**P0-3 写入链路缺少幂等与去重**

- 现状：上传按 sha256 查重已有；`pinned_facts`、`confirm_cards`、`chat_logs` 没有统一的幂等键；
  重复点击/重试会产生重复行（确认卡已用 original_text 去重，但不是通用机制）。
- 成熟做法：写操作携带 `operation_id`，服务端唯一约束 + 结果复用；派生层写入加 `source_ref`。
- 最简落地：先给 `pinned_facts`/`confirm_cards` 写操作加 `operation_id`（可选列 + UNIQUE 索引），
  前端重试复用同一个 id。
- 验收：同一次保存连点 3 次只产生 1 行；网络重试不产生重复卡。

### P1：跨设备与可运营

**P1-1 会话只在单机**

- 现状：对话记录存 `localStorage` 最近 80 条；换设备/清缓存即丢；服务端只存用户原话。
- 成熟做法：会话表（session + message），服务端存问答，客户端本地缓存做离线回显。
- 最简落地：新增 `chat_sessions` / `chat_messages`，`/m/api/chat/*` 读写；本地仍保留缓存。
- 验收：两台设备登录同一密钥能看到同一会话；删除会话不影响 `documents`。

**P1-2 事实/更正缺少审计**

- 现状：`doc_corrections` 有留痕；`pinned_facts` 的增删改没有审计（姓名小抄被误停用后无法追责）。
- 成熟做法：所有人工写操作进 `lifeos_action_log`（actor/action/before/after）。
- 最简落地：`pinnedSet` 的 save/remove 都写一条 action log；前端「历史」可查。
- 验收：停用姓名小抄后能查到时间与前后值；可一键恢复。

**P1-3 检索结果没有 chunk 级引用**

- 现状：给模型的是整篇文档的多个窗口，来源只到文件名。
- 成熟做法：chunk + metadata（标题/时间/实体）+ 引用定位；回答带可点来源。
- 最简落地：按标题层级切 chunk，存 `doc_chunks`，检索返回 chunk_id 与偏移。
- 验收：回答里的每条依据能定位到原文段落。

### P2：体验与成本

- 设置 IA：小抄已改为「查看/编辑/停用/撤销 + 说明」；下一步把「档案库 / 任务 / 洞察」也按同一套管理界面收口。
- 空状态与错误恢复：每个面板都要有「为什么是空的 + 下一步做什么」，不要只显示「加载中」。
- 成本与延迟：检索缓存、rerank 只对 top-20 做、免费模型失败降级已有；补每次回答的 token/耗时面板。
- 备份与恢复：D1 定时导出 + 恢复演练（已有 0026 基线与 schema_diff，补数据级演练）。

## 3. 可用度评分表（把「60%」变成可核对）

每次大改后按 10 项打分（0/1），低于 8 分不算收尾：

1. 问「我叫什么 / 我母亲叫什么 / 我父亲叫什么」→ 0 token 正确
2. 问「我哪年出生 / 我住哪 / 我在哪上班」→ 0 token 正确
3. 问「我老婆叫什么」→ 能给出经确认的配偶事实，或明确说未记录（不能张冠李戴）
4. 问「青岛买房」→ 正确驳斥并引用纠正
5. 档案库搜「母亲 / 庄谨瑜 / 金色港湾」→ top-3 相关
6. 打开一篇 1 万字以上文档 → 正文完整渲染
7. 上传一个文件 → 入库、可检索、原文不改
8. 说一句日记 → 存进 `chat_logs`，不被打断
9. 确认卡 → 只出现自己的原话/经历，点「对」只进索引
10. 退出重进 → 上次问答还在，密钥仍有效

## 3.1 本轮实测得分（2026-11-05，Phase 0—3 之后）

自动可测 7 项全部通过（`node scripts/score_v3.mjs`）：

| 项 | 得分 | 依据 |
|---|---|---|
| 1 姓名/父母 0-token | 1 | 你叫王磊 / 母亲张莉 / 父亲王天云，`model_used=none` |
| 2 出生/住址/单位 | 1 | 1995-08-11 / 现居青岛 / 青岛市工人文化宫 |
| 3 配偶不张冠李戴 | 1 | 「档案里没有记录你配偶的信息，可在一页小抄添加」 |
| 4 青岛买房被驳斥 | 1 | 2019 武汉金色港湾，总价 426,000 |
| 5 搜索 top-3 相关 | 1 | 母亲 / 庄谨瑜 / 金色港湾 各 5 条，742—1,460ms |
| 8 说一句日记被存下 | 1 | `type=record` + `inbox_id`，幂等键可查 |
| 10 会话可推可拉 | 1 | save saved=1 → load count=1，重复推送不新增 |

需要人工在界面里核对的 3 项（本轮没打分的理由）：
6 长文档正文渲染、7 上传入库后可检索、9 确认卡只出自自己的口述——
这三项功能未受本轮改动影响，但既然改了 UI 骨架，下一次上手机时要重新点一遍再计分。

意图分类：线上 10 句 **10/10**（验收线 ≥8）。

## 4. 执行进度

- P0-2 事实版本与历史：**已完成 2026-11-05**（0027 + 历史入口）；
  同日补 `facts/rollback`（把任意历史版本重新立为当前值）与 `facts/conflicts`（同义问法指向不同答案）。
- P0-1 检索：标题/路径字段加权、来源多样性、关系兜底已完成；
  **混合召回已完成 2026-11-05**——`doc_chunks` + FTS5 bigram + BM25 与关键词密度合并，
  出处精确到「第 N—M 字」；已索引 40,390 段 / 445 篇（100%），MATCH 300—780ms。
  **向量召回仍未做**（3.9 万段的嵌入成本过高，见执行日志第 2.1 条）。
- P0-3 写入幂等：**已完成 2026-11-05**——`recordUtterance()` 用 `lifeos_inbox.idempotency_key UNIQUE`
  做 Stripe 式幂等；`taskIntake()` 用 KV 存「规范化原文哈希 → 任务号」一天；会话推送用 `msg_key` 唯一索引。
- P1-1 会话跨设备：**已完成 2026-11-05**——`chat_logs.session_id / msg_key` + `/api(+/m/api)/session/save|load|list`，
  手机端每次对话后推云端，新设备本机没记录时自动拉回最近 40 条。
- P1-3 chunk 级引用：**已完成 2026-11-05**（与 P0-1 同一批）。
- P2 体验与成本：**部分完成**——`/api/cost` 面板 + 每日付费上限收到 ¥0.50（`MODEL_DAILY_BUDGET_RMB` 可覆盖）+
  model-router 每次调用（含失败）写 `lifeos_ai_usage`；真实 token 计费、按回答显示本次成本仍未做。
- 新增的理解层（Phase 0b）：`src/intent.js` 四分类 query/record/ask/task + 「我理解成…」改判，
  线上 10 句 9/10（规则层本地 15/15）。
- 下一步：把手册文案（`manual-content.js` V1.4）对齐到 v3 界面；给 `documents` 写入口挂 `indexDropDoc()`；
  把成本从「按次估算」改成按 usage 实算。

## 5. 原始建议顺序（保留）

1. **P0-1 检索混合召回**（最影响「问一句就查」的准确率）
2. **P0-2 事实层生命周期**（最影响「答错人」的风险）——已完成
3. **P0-3 写入幂等**（防止重复与脏数据）
4. **P1-2 事实审计**（可与 P0-2 同一批）
5. **P1-1 会话跨设备**
6. **P1-3 chunk 引用**
7. P2 体验与成本

每项开始前先给「参照的成熟方案 + 最简实现 + 验收数字」，Owner 确认后再动代码。


## 6. 容量红线（2026-11-05 起，不升付费档）

D1 免费档：写 10 万行/天、读 500 万行/天、库 5GB。**任何设计都不许再突破它。**

- 禁止在 D1 里长期存放"派生全文索引"：倒排表在免费档上既是写入放大器也是读取放大器。
- 批量任务（回填 / 重算 / 重建）一律先 `takeBulkWriteBudget()` 申请，默认每天 5,000 段当量；被拒就等明天。
- 引用定位、上下文窗口这类活，优先在**已经读到的正文**上用 JS 算，不要为它再发一次查询。
- 状态类聚合查询（COUNT 扫全表）必须带缓存，不许挂在"打开设置"这种高频动作上。
- 验收脚本里不许出现"循环 JOIN 大表找差集"的写法——今天就是这样把读额度跑没的。
