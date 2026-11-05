# LifeOS 数据写入 / 查询能力（2026-11-05 实测）

> 本文只写「实测过什么」，不写「设计上应该能做什么」。
> 测试数据全部用唯一标记写入，测完已删除；关键计数已回读核对。

## 1. 写入能力

| 能力 | 接口 | 实测结果 | 保护 / 限制 |
|---|---|---|---|
| 档案上传 | `POST /api/upload` | 201；写入 67 字测试文档，随后能被搜索、能按 id 读回 | sha256 查重（重复返回 `skipped`）；path 唯一冲突返回 409；单篇 1.5MB 上限；正文原样保存 |
| 起居注 | `POST /api/chat` | 200 `已保存`，`chat_logs` 可查 | 只存用户原话，不存模型回答；重复内容不去重 |
| 一页小抄 | `POST /api/kit/facts` | 新增/改值/改名/停用全部成功；`remove` 返回 `changes:1`；每次写一版历史 | 按 `fact_key` upsert；停用是 `active=0` 可恢复；`pinned_fact_versions` 记录 `valid_from/valid_to`；审计日志留 before/after |
| 确认卡 | `POST /api/kit/cards` | 补充动作写入 `原值（补充：…）`，`occurred_at=NULL`，卡片 accepted | 按 kind 解析「对」；只写 `fact_index`，不写小抄；`original_text` 去重 |
| 任务悬赏 | `POST /m/api/tasks/plan` | DeepSeek 4.5s 生成四段方案；写入 `system_tasks`（type=`mobile_task`, pending） | 6 次/分钟/IP；任务标题取原话前 60 字；方案存 payload.plan |
| 任务领取/交差 | `POST /api/tasks/poll` / `submit` | 领到测试任务；交差后 completed；结果回读正确 | 原子领取；processing→completed/failed；超时回收 failed |
| 任务删除 | `POST /api/tasks/delete` | 删除成功，列表消失 | 直接删 `system_tasks` 行 |
| 更正留痕 | `POST /api/kit/correct` | 追加 `doc_corrections`，原文不改 | 只追加，不覆盖原 Markdown |

**写入侧仍缺的成熟能力**：所有写操作的通用 `operation_id` 幂等键（目前只有上传 sha256、确认卡原文去重）、事实版本/有效期、文档级版本号。

## 2. 查询能力

| 能力 | 接口 | 实测结果 | 说明 |
|---|---|---|---|
| 全文检索 | `GET /api/search?q=` | 5 条；`母亲/庄谨瑜/金色港湾` 结果符合预期，1.0–1.4s | 整词次数×100 + 单字命中，长度归一化 + 层级权重 + 标题/路径 8000 加权 |
| 手机档案检索 | `GET /m/api/kit/search?q=` | 40 条；`母亲` 597ms | 与桌面共用 `contentSearch`，不另写一套 |
| 文档正文 | `GET /m/api/kit/doc?id=` | 12873 字完整返回 | 4MB 上限；原文不改 |
| 档案树/统计 | `GET /m/api/kit/tree` / `stats` | 443 篇 / 35,673,320 字 | 排除 `deleted_at` 非空 |
| 一页小抄 | `GET /m/api/kit/facts` | 10 条 active | 按最近确认排序 |
| 确认卡 | `GET /m/api/kit/cards?status=pending` | 8 条，全部来自回忆录索引 | 上下文 128–179 字，claim 高亮 |
| 任务列表 | `GET /m/api/tasks/list` | 3 条历史任务（已完成的真实任务） | 待完成可看 DeepSeek 方案，已完成可看结果 |
| 系统状态 | `GET /api/status` | 34,799 字 | 最新版本按 updated DESC |
| 0 token 事实 | `/m/api/ai-chat` 内部先查小抄 | `我叫什么→王磊`、`我妈叫什么→张莉`，`model_used=none` | 命中即不调模型 |
| 关系兜底 | 同上 | `我老婆叫什么/我姐叫什么` 返回「档案里没有记录…」，0 token | 小抄没有对应关系时不让模型拿别的名字填空 |

**查询侧仍缺的成熟能力**：语义召回（向量/同义词扩展）、chunk 级引用、FTS5 自定义分词。
当前是「词法检索 + 字段加权 + 来源多样性」，对已知词很稳，对同义表达仍会漏。

## 3. 本轮新增的两个查询改进

1. **标题/路径加权**：`buildSearchScoreSql()` 增加 8000 分固定加权，标题/路径命中优先。
2. **来源多样性**：`queryDocs` 先捞 24 篇，按系列（`_清洗版/_分析报告/_partNN`）最多取 2 篇，
   再交给精排；防止一个 79 万字的会话用 12 个 part 占满上下文。

## 4. 本轮新增的写入改进

1. **事实审计**：`pinnedSet` 的新增/改名/停用写 `lifeos_action_log`（before/after JSON）。
2. **关系兜底**：小抄没有配偶/子女/兄弟姐妹条目时，0 token 直接说「未记录」；
   这条是测试中真实抓到「你老婆叫张莉」的幻觉后加的，不是纸面设计。
3. **任务方案入池**：DeepSeek 方案写入 `system_tasks.payload.plan`，手机可看、可删，
   桌面 `fetch_task.py` 领到后能直接读到完整方案。

## 5. 当前实测边界

- 检索仍是词法，不是语义；`老婆` 这类词在原始聊天里高频时，纯内容搜索仍会被聊天记录占据。
- RAG 只取精排后的 3 篇上下文；候选池 24 篇，超出部分不进入回答。
- 对话记录只存本机 localStorage 最近 80 条；服务端只存用户原话，不存回答。
- 上传单篇 1.5MB；超大文件走「数据增补」分片任务。
- 事实层已有 `valid_from/valid_to` 版本与历史查看；但还没有「一键回滚到某一版」的 UI/接口。
- 写入仍缺通用 `operation_id` 幂等；目前靠上传 sha256、确认卡原文去重。
