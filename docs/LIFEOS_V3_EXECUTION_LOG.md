# LifeOS v3 执行日志 · Phase 0—3 一次性交付

日期：2026-11-05　执行会话：ce3154e4　范围：Owner 批准的「Phase 0+1+2+3 一口气全做」
原则：遇到问题先跳过并记录，不阻塞其余阶段；每阶段附验收数字。

---

## 一、各阶段做了什么（一句话小结）

| 阶段 | 一句话 | 验收 |
|---|---|---|
| Phase 0 UI | 底部从五枚等权按钮变成「1 个输入框 + 1 枚 AI 模式胶囊 + 1 枚 ＋」，设置页分四组，模型与角色进一个底部面板。 | 线上 DOM 实测：旧 `#modelSel/#maskSel` 已不存在，`#modeChip/#plusChip/#modeSheet/#plusSheet` 存在，分组为 常用 / 档案与数据 / 事实与洞察 / 界面与接入。 |
| Phase 0b 理解层 | 新 `src/intent.js`：规范化 → 规则分类（0 token）→ 低置信才叫免费模型，一次调用同时返回意图 + 检索词 + 复述；四条出路 query/record/ask/task 分别执行；回答上方挂「我理解成…」，点一下可改判重发。 | 线上 10 句 **10/10 正确**（验收线 ≥8；强制重判同样 10/10）；本地 15 句规则层 15/15；5 句因低置信才产生模型调用，平均 1.4s、缓存命中 0.45s。单测 `tests/v3-pipeline.test.mjs` 12 项通过，已并入 `npm test`。 |
| Phase 1 写入流水线 | 记一笔统一走 `recordUtterance()`：规范化文本 → 幂等键（客户端 operation_id 或服务端内容哈希）→ `lifeos_inbox.idempotency_key UNIQUE` 落 L0 → 原话同批写进会话流水；L1 抽取仍由每 10 分钟的 inbox 整理器做。 | 同 operation_id 二次提交返回 `duplicate=true`（HTTP 200，不再新增行）。 |
| Phase 2 混合召回 | 新 `src/chunk-index.js` + migration 0028：正文切成 ≤900 字的段，段内做 bigram 预分词喂 FTS5（external-content + 触发器），BM25 与关键词密度召回合并，并把出处精确到「第 N—M 字」。 | 全库 40,390 段 / 445 篇（100%）建成；MATCH 六组关键词各命中 5 段，300—780ms；实问「金色港湾在哪」返回 5 条带字区间引用；`/api/kit/search` 结果也带上「第 N—M 字」。 |
| Phase 3-A 冲突与回滚 | `facts/conflicts` 找出同义问法指向不同答案的事实组；`facts/rollback` 把 pinned_fact_versions 里任一历史版本重新立为当前值（记新账本，不抹旧账）。 | 冲突组当前 0；回滚不存在的版本正确返回 404（顺带修掉 kit 把 Response 再包一层导致 404→200 的老 bug）。 |
| Phase 3-B 跨设备会话 | `chat_logs` 加 `session_id / msg_key`，手机端每次对话后推 `session/save`，新设备本机没记录时自动 `session/load` 拉回。 | 同一会话二次推送实际新增 0 行，拉回 2 条。 |
| Phase 3-C 成本面板 | `/api/cost` 汇总 `daily_cost` + `lifeos_ai_usage`，预算默认改成 **¥0.50/天**（可用 `MODEL_DAILY_BUDGET_RMB` 覆盖），设置页新增「今日成本」；model-router 现在每次调用（含失败）都写一行用量台账。 | 面板显示 上限 0.50 / 已用 0.03 / 今日 7 次（成功 7）/ 按家拆分，与真实调用一致。 |

改了哪些文件：`src/intent.js`、`src/chunk-index.js`、`src/v3-pipeline.js`（新增）；
`src/index.js`、`src/lifeos-kit.js`、`src/model-router.js`、`src/mobile-page.js`；
`migrations/0028_chunk_index_and_session.sql`（已对生产执行）；
`scripts/test_intent.mjs`、`scripts/v3_acceptance.mjs`、`scripts/build_index_loop.mjs`。

---

## 二、本轮跳过 / 出过问题但已记录的

1. **向量召回没做**。D1 有 ANN/`vectorize()` 能力，但 3.9 万个段意味着 ~2 万次嵌入子请求、
   单次 Worker 调用撞 D1 语句预算，回填要跑一整天，收益不确定。
   先把 bigram + BM25 这条路做扎实，向量列进下一轮，并保留 `doc_chunks` 作为将来的嵌入单位。
2. **超大文档要小批切**：一次 300—600 段会撞 Worker CPU 预算，返回 503；改成每次 60 段 + KV 游标续跑后，最终 445 篇全部建完（40,390 段）。这条经验写进了 `scripts/build_index_loop.mjs`。
   现象：单篇一次切完会撞 Worker CPU 预算，返回 503。
   处理：改成 KV 游标续跑（`chunk_index:cursor`），每次 120 段；回填脚本遇到非 200 立即停，不再空转烧额度。
3. **手机端 `/m/api/ai-chat/stream` 没用手机密钥实测**。本会话的浏览器里没有存手机访问密钥，
   而密钥只有 Owner 设备上有。桌面侧 `/api/ai-chat`（同一套分类与执行分支）已实测通过；
   流式接口复用同一批函数，但「改判按钮 + 出处行」在真机上的观感还需要 Owner 打开一次确认。
4. **`chat_logs` 会话表是复用的，不是新建的**。它原本只有 role/content/model_used，
   本轮加了两个列；因此「会话」目前等于「按 session_id 过滤的流水」，没有会话标题、置顶、归档这些概念。
5. **手册文案过期**。`src/manual-content.js`（V1.4，2026-11-02）还在写「底部四个入口：记一笔、AI 助理、档案库、我的」，
   和现在的界面已经不一致。属于文档债，不改动功能。

---

## 三、发现的可以继续提升的点（体验 / 优化，留给下一轮）

体验类

1. 「我老婆叫什么」现在诚实回答「档案里没有记录你配偶的信息」，但一页小抄里确实没有配偶条目。
   更好的做法：答完之后直接把「＋ 添加：配偶」这条快捷入口递到他手上（一次点击就补上）。
2. 理解条上的「改成查档案 / 聊观点 / 记一笔 / 派任务」四个标签是点了才出现。
   可以在分类置信 < 0.7 时直接展开，让他一眼看到「系统也没把握」。
3. 出处行只写了「第 N—M 字」。他的习惯是看场景与班级名，不记数字——
   下一轮把引用改成「回忆录 · 谈父亲那一段（约 4,132 字处）」这类可读锚点，点进去直接滚到那一屏。
4. 成本面板在设置抽屉里，但他最关心的其实是「这次回答花了多少」。
   可以在每条回答的 meta 行直接带上本次成本（模型标签已经有了，加一个 ¥0.01 就够）。
5. 手机端聊天目前是本机 80 条 + 云端同步，但没有「清空本机 / 换设备」的显式说明。
   在设置里加一行「这台设备看到的对话 = 云端最近 40 条」，能省掉一次困惑。
6. 任务对话提交后只说「已收进 #13」。他真正想知道的是「什么时候能做完、谁领了」。
   建议待完成列表里显示领取端与心跳时间（`system_tasks.claimed_by/claimed_at` 已经有字段）。
7. inbox 整理是每 10 分钟一次，所以他刚记的事 10 分钟内查不到。
   要么在记一笔时顺手做一次轻量抽取（免费模型，约 +1s），要么在回答「没有记录」时提示「这条可能还在整理队列里」。

技术类

8. 写入幂等目前覆盖 record 与 task 两条链，`documents` 正文的重复上传仍走 sha256 唯一键那一套，
   两件事口径不同；下一轮统一成一个 operation 概念。
9. 检索合并是「LIKE 分数 + BM25 段命中」的粗合并，还没做真正的 rerank（交叉熵或 LTR）。
   现成做法：`sentence-transformers` 类的 cross-encoder 不适合当前预算，先用「标题命中 × 段命中数 × 层级权重」的规则 rerank 收口。
10. 确认卡目前只从回忆录口述里长出来（这是 Owner 明确要求的），
    但模型洞察与时间线还没有「这条我认 / 不认」的入口，长期会积灰。
11. 用量台账刚补上，`cost_basis` 仍是 `estimated`（按次 0.01 元），没有真实 token。
    智谱/DeepSeek 的 usage 字段能拿到，下一步改成按 usage 实算，面板才有意义。
12. FTS5 触发器在 D1 上工作正常，但 `documents` 更新（更正、重传）时还没有自动 `indexDropDoc()`，
    正文改了段落不会重建——需要在写入口挂一次 drop。

---

## 四、生产状态快照（本轮结束时）

- Worker：`lifeos-mvp`，本轮最后一次部署后 `MOBILE_BUILD = 2026-11-05T06:20Z`。
- D1：migration 0028 已执行；`doc_chunks` 40,390 行 / 445 篇（全覆盖）；`documents` 445 篇、3,574 万字；库体积约 330 MB。
- 付费预算：¥0.50/天（代码默认，可用 `MODEL_DAILY_BUDGET_RMB` 覆盖），当日已用 ¥0.03。
- 测试数据已清理：acceptance 写入的 inbox / chat_logs / system_tasks 行全部删除。
