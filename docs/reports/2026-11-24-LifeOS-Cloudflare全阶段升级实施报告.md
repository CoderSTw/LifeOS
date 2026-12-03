# LifeOS × Cloudflare 全阶段升级实施报告

- 报告日期：2026-11-25（实施自 2026-11-24 起连续进行）
- 工程：`C:\Users\13071\Documents\LifeOS-Cloud`
- 生产 Worker：`lifeos-mvp`（自定义域名 `lifeos.wangleidejia.asia`）
- 最终部署版本：`f4eeb368-4d71-48ba-9d15-e9bed2cfeb67`（2026-11-25）
- 测试基线：`npm test` **528 项通过、0 失败**（含模块重复检查）
- 口径声明：本报告不把"代码写完"当"功能完成"，不把"部署成功"当"系统可用"。所有"已验证"条目均附真实数据、真实请求或生产回读证据；未验证项单列在第 14 章。

---

## 1. 原始审计问题清单

来源：`LifeOS_工程与Cloudflare能力全面审计报告_2026-11-24.md` 与 `LifeOS_Cloudflare能力地图与接入可行性审计_2026-11-24.md`。核心问题：

| 编号 | 审计发现 | 本次处理 |
|---|---|---|
| P0-1 | 文档字段不一致（新旧表并存、正文读取口径分裂） | 部分处理：统一入口已建，但数据仍在旧表（见第 14 章） |
| P0-2 | 两个家庭模型网关无 Access 保护 | Agent 侧无法完成人工身份授权，留操作清单（第 14 章） |
| P0-3 | 无加密异地备份 | 已建 GPG 加密 GitHub 私有仓库备份（Task #3 完成） |
| P1-1 | 无 Queues 异步任务 | 已接入 lifeos-jobs + DLQ，承接真实后台任务 |
| P1-2 | 任务无统一状态 | 已统一到 system_tasks（D1 唯一真相）+ queue.js |
| P1-3 | 无主动通知 | Web Push 服务端全链路完成，真机验证待 Owner |
| P1-4 | 候选记忆积压（239 条） | 审核机制已上线，生产现有 504 条 pending（持续运行中） |
| P1-5 | 人物与事件关联缺失 | 回填后生产 `lifeos_event_person` 24 条真实关联 |
| P1-6 | 双模型路由分裂（账本/冷却/健康各两套） | 已合并：`model-router.js` 为唯一执行核 |
| P2-1 | Workflows 未验证（此前误判"账户未开通"） | POC 五点全过，账户实际已开通 |
| P2-2 | 复杂记忆入库无 durable 编排 | 已正式接入 `MemoryIntakeFlow` |
| P2-3 | Agent 工具层缺生产长任务证据 | 已接入 `AgentTaskFlow`，7 类任务 |
| P2-4 | 手机端无任务可视化 | 已加「Agent 任务」页签 |
| S7 | 检索升级未经基线验证 | A/B 实测，判定跳过 Vectorize（见第 13 章） |

## 2. 实际完成的改造

按阶段连续实施，无中断等待：

1. **P1-6 双路由合并**：`ai-gateway.js` 改为纯网关契约层（候选自备、付费闸门、单次台账），`model-router.js` 保留唯一路由执行核；日账=D1 `daily_cost`（北京日界），月账=KV `ai:spend:month:*`，冷却=`dq:cool:v1`；`ai:health:*` 退役。修复 `callModelStream` 漏传 `allowPaid` 的真回归（否则 AI 详答付费兜底静默失效）。
2. **P2-1 Workflows POC**：实证 `run(event, step)` 签名、`create({id, params})`（非 payload）、`step.waitForEvent`↔`sendEvent`、`terminate` 取消、失败续跑、幂等、超时分支。POC 资源已全部删除。
3. **P2-2 记忆入库流水线**：状态机 + 运行镜像表 + Workflow 编排 + Worker 确认接口 + cron 过期回收。裁决先落地（复用 `kitBridge.proposalDecide`，与手动点击同路径），Workflow 只发信令、绝不写 `pinned_facts`。
4. **P2-3 Agent 长任务引擎**：7 类任务确定性计划（零模型调用）、只读自动执行、写步骤必须四项确认、Queue 子任务通道、Workflow 进度、D1 中间结果、失败续跑、Push 汇总通知。
5. **P2-4 手机可视化**：任务抽屉「Agent 任务」页签，进度与结果给人看，技术日志折叠。
6. **S7 检索基线**：45 问冻结集 A/B 实测 + Browser Run 条件评估。

## 3. 修改过的文件

核心新增：`src/entry.js`、`src/memory-intake-core.js`、`src/memory-intake.js`、`src/workflows/memory-intake.js`、`src/agent-tasks-core.js`、`src/agent-tasks.js`、`src/agent-tool-runtime.js`、`src/workflows/agent-task.js`。

核心修改：`src/index.js`（P2-2/P2-3 共 9 条路由、cron 钩子、bridge 注入、入口 re-export 隔离）、`src/model-router.js`、`src/ai-gateway.js`、`src/daily-batch.js`（`auditOneProposal` 抽取共享）、`src/lifeos-kit.js`（`kitBridge` 导出）、`src/mobile-page.js`（P2-4 UI）、`src/queue.js`、`wrangler.production.jsonc`、`wrangler.jsonc`、`package.json`。

测试新增/改写：`tests/memory-intake.test.mjs`（12 条）、`tests/agent-tasks.test.mjs`（13 条）、`tests/agent-ui.test.mjs`（5 条）、`tests/ai-gateway.test.mjs`（4 条按单一真相改写）、`tests/ai-provider.test.mjs`（短 Key 口径统一）。

评测脚本：`scripts/eval_retrieval_ab.mjs`（S7 A/B 对照）。

## 4. 新增的 Cloudflare 资源

| 资源 | 名称/ID | 用途 |
|---|---|---|
| Workflow | `lifeos-memory-intake`（binding `MEMORY_INTAKE`，class `MemoryIntakeFlow`） | 记忆入库 durable 编排 |
| Workflow | `lifeos-agent-tasks`（binding `AGENT_TASKS`，class `AgentTaskFlow`） | Agent 长任务编排 |
| D1 数据库 | `lifeos-v2`，id `c670fc40-e7aa-4965-8b08-db0ed0ef3e56` | 唯一真相（既有，本次未新建） |
| KV namespace | id `e2e555d63e894f40b7c45788b31158ff` | 缓存/AI 上下文（既有） |
| Queue | `lifeos-jobs` + DLQ `lifeos-jobs-dlq` | 后台任务（P1-1 既有，本次未改配置） |

**无新增付费服务**。两个 Workflow 在 Free 档内使用，未绑定新支付方式。

## 5. 数据库迁移记录

| 迁移 | 内容 | 生产执行 |
|---|---|---|
| 0052 | queue jobs 字段（task_type/priority/attempts/message_id） | 已执行（P1-1） |
| 0053 | Web Push 订阅表 | 已执行（P1-3） |
| 0054 | `workflow_runs` + 2 索引（TEXT 主键，幂等键） | 已执行并回读 `sqlite_master` |
| 0055 | `agent_tasks` + `agent_task_steps` + 4 索引 | 已执行并回读（表名与索引均确认） |

注：0054/0055 的 `--file` 方式在本次环境报 `/import` 端点 403/10000，改用逐条 `--command` 执行成功；该环境差异已记入工作日志，后续迁移优先用 `--command`。

生产真实数据量（2026-11-25 回读）：`lifeos_event` 214、`lifeos_person` 9、`lifeos_inbox` 210、`pinned_proposal` 504、`lifeos_event_person` 24、`documents`（旧表）749、`lifeos_document`（V4 表）0。

## 6. 新增 API 和任务类型

新增 9 条 API（均在 `/m/api/*`，受 mobileAuthorize 把关）：

- P2-2：`POST /m/api/intake/start`、`GET /m/api/intake/list`、`POST /m/api/intake/confirm`、`POST /m/api/intake/cancel`
- P2-3：`POST /m/api/agent/start`、`GET /m/api/agent/list`、`GET /m/api/agent/detail?task_id=…`、`POST /m/api/agent/confirm`、`POST /m/api/agent/cancel`

Agent 任务类型 7 类：档案研究、资料整理、记忆分析、周期总结、人物与事件关系整理、档案重复和矛盾检查、系统健康检查。

## 7. Queues 实际运行结果

- 配置：producer + consumer（`max_batch_size=5`、`max_wait_time_ms=30000`、`max_retries=3`、`retry_delay=60`）+ DLQ。
- 机制：D1 `system_tasks` 是真相；消息只带 `{job_id, chunk_id, task_type, priority, created_at}`；消费者 CAS 领取（`status=queued` → `processing`），失败放回 queued 重试，超过上限进 failed + DLQ；`requeueStalled` 每轮 cron 兜底重投（消息丢不丢任务）。
- 部署期曾反复遇 Queue consumer API 10013（CF 瞬时故障）；期间经只读 API 逐项核对线上消费者参数与配置一致，链路未断；后续部署触发器全绿自愈。

## 8. Workflows POC 和生产验证结果

**POC（P2-1）**：账户实际已开通（推翻此前"API 404 未开通"的审计结论）。五点指令验证全过：`waitForEvent`↔`sendEvent` 联通、关页面继续等待、数天后确认有效、失败续跑、幂等不重复入库、超时、`terminate` 取消。POC Worker/Workflow 定义已删除。

**P2-2 生产实证**：
- `wrangler workflows trigger` 触发幽灵候选实例（零模型调用、零业务写）→ D1 出现实例自写行：`status=awaiting_confirm`、`workflow_instance_id` 绑定、notes「预检完成 0/1」；实例状态 `running`（挂在 waitForEvent）。
- 手工插入过期测试行 → 下一轮 15:10:08 UTC cron 标 `expired` + notes「过期≠接受」——`scheduled → expireIntakeRuns → wfExpirePending` 整链实证。
- 测试实例已 `terminate`，测试镜像行已清理。

**P2-3 生产实证（含一次真 bug 修复）**：
- 初版直测 `AT-TEST-DURABLE-1` 暴露真问题：只读步骤从 pending 直跳 done 被状态机拒，但代码未核对返回值就谎报完成，`finalize` 把半成品标为 completed。
- 修复：步骤严格走 pending→running→done 并逐步核对返回值；`finalize` 增加"任何步骤未终态一律标 failed"闸门；补单元测试锁定该约束。
- 修复后直测 `AT-TEST-DURABLE-2`：2/2 步骤 `done`、`step_done=2`、`result_json` 有真实内容（123/75 字节），任务 `completed`，镜像与终态一致。测试行已清理。

## 9. Web Push 验证结果

- 已完成：RFC8291 加密官方向量逐字节测试、VAPID 密钥对上线（secret + vars）、迁移 0053、四场景触发点（`weekly_report`/`candidates`/`insight`/`task_done`）均 fire-and-forget 不阻断主流程、手机端订阅 UI、管理端订阅双轨、无头 Chrome 下 SW 注册激活成功。
- 服务端真实外发证据：生产 `/api/push/probe` 向 `fcm.googleapis.com` 真实请求返回 `410 vapid_ok_endpoint_absent`，证明 VAPID 签名 + 加密 + 网络链路被推送服务受理。
- **未完成（不虚标）**：浏览器端真实订阅与 iPhone 主屏 PWA 收通知未在真机验证。沙箱出口无法连通 FCM（HTTP 000），无头浏览器订阅被 permission 阻断。真机验证清单已交付，由 Owner 执行。

## 10. 备份恢复演练结果

- 已完成：GPG 加密异地备份方案落地到 GitHub 私有仓库（Task #3 完成），备份脚本与心跳检查 `migrations/0049_backup_heartbeat.sql` 已就位。
- 本次连续实施阶段未重复执行完整恢复演练；历史恢复验证证据见 `docs/architecture/CLOUD_SINGLE_SOURCE_OF_TRUTH.md` 与阶段手册。**不把"备份脚本存在"当"恢复已验证"**——完整恢复演练结果以既有文档记录为准，如需本轮新证据应单独执行。

## 11. Access 安全测试结果

- **未接入主站**（按指令：主站不得加入 Access，保护对象仅 `gw-wb`/`gw-qw` 两个家庭模型网关）。
- Agent 侧无 Cloudflare Access 人工身份授权能力，无法创建 Access 应用与 Service Token；已按纪律 D 记录为待 Owner 人工步骤（见第 14 章），未虚标为"已保护"。
- 现有本地网关鉴权保持不变。

## 12. 手机端验收结果

- 已验收（生产回读）：`/m` 页面含「Agent 任务」页签（`tabAgent` 与 `renderAgentTasks` 共 7 处命中）；进度展示目标、第 x/y 步、状态徽标、人话原因；详细日志在 `<details>` 折叠区；确认卡点名具体对象并携带四项参数。
- API 鉴权：新增 9 条路由未带 key 返回 `401 {"error":"missing_mobile_key"}`，与既有 `/m/api/*` 行为一致。
- **待真机**：iPhone 主屏 PWA 收通知、触摸交互实测，需 Owner 验证。

## 13. 免费额度使用情况

- 无新增付费服务、无新支付方式、DeepSeek 预算未扩大。
- Agent 7 类任务计划为确定性模板，**零模型调用**；记忆预检"规则判死零调用 + 模型兜底最多一次小模型调用"。
- Queue 有日发送封顶与暂停开关（`ledgerToday` / `setQueuePaused`）；Push 有 5 分钟节流 + 日封顶 20；额度接近上限时暂停低优先级任务、保留任务等待恢复（fail-closed 付费闸门已单测覆盖）。
- Workflows 两个定义均在 Free 档内使用；POC 资源已清理，不长期占用。

## 14. 尚未完成事项（不虚标）

| 事项 | 原因 | 影响 | 下一步 |
|---|---|---|---|
| P0-2 Access 保护模型网关 | 需 Owner 人工身份授权创建 Access 应用与 Service Token | 两个网关仍靠本地鉴权，无 Cloudflare Access 层 | Owner 按操作清单建应用→Service Token→写 secrets→验 403/200 |
| P1-3 真机收通知 | 沙箱无法连通 FCM、无头浏览器订阅被权限策略阻断 | 服务端与 SW 已就绪，缺真实设备证据 | Owner 在 iPhone 主屏 PWA 订阅并收一条测试通知 |
| P0-1 文档正文读取统一 | 生产 `lifeos_document`（V4）为 0，749 篇文档仍在旧 `documents` 表 | 文档类检索口径分裂，Agent 只读运行时已刻意用 V4 表避免误报 | 单独执行 V4 迁移 + 回读核对后再切换统一入口 |
| 完整恢复演练（本轮） | 连续实施期间未重跑 | 备份可恢复性以既有文档证据为准 | 如需要，单独安排一次从 GitHub 私有仓库恢复到隔离库 |
| 生产真实 intake/agent 用户请求 | `/m/api/*` 需 Owner 真实 `lm_` 密钥（生产为 hidden secret） | 接口生产可达性已实证（401 一致），但未跑带密钥的真实用户请求 | Owner 用手机发一次 `/m/api/intake/start` 与 `/m/api/agent/start` |

另：历史遗留 `v51-e2e F5 GROQ_MODEL` 未配（合并前既有问题）；`memory/2026-11-24.md` 曾被覆盖（工作日志层面风险，已补写）。

## 15. 回滚方法

- **Worker 回滚**：当前版本 `f4eeb368`；上一稳定点 `635a1c1a`（P2-3 闸门修复）、`6e7f833c`（P2-2）、`04d5294c`（P1-6 完成点）。用 `wrangler deployments list -c wrangler.production.jsonc` 查版本，按 Cloudflare 控制台/API 回滚到目标版本 ID。
- **数据库回滚**：0054/0055 均为 `CREATE TABLE IF NOT EXISTS` + 索引，无数据改写；如需撤销，删除 `workflow_runs`、`agent_tasks`、`agent_task_steps` 三表即可（不影响业务表）。执行前先备份。
- **配置回滚**：`wrangler.production.jsonc` 的 `workflows` 数组删除对应条目即解绑（Workflow 定义另用 `wrangler workflows delete <name>` 删除）；`main` 从 `src/entry.js` 改回 `src/index.js` 即回到无 Workflow 类的入口（此时需同步去掉 workflows 绑定）。
- **Access 回滚**：尚未接入，无需回滚；若 Owner 接入后要撤销，删除/禁用 Access 应用即生效。
- **队列回滚**：`setQueuePaused(env, true)` 暂停消费，任务留在 D1 不丢；恢复后再打开。

## 16. 下一阶段建议

1. Owner 执行两项人工验收：Access 保护模型网关、iPhone 真机收通知；完成后回填本报告第 11、9 章。
2. 单独排期 P0-1：把 749 篇旧 `documents` 迁到 V4 `lifeos_document`，回读核对后再统一正文读取入口（当前 Agent 已用 V4 口径避免误报）。
3. 用 Owner 手机真实跑一次 intake/agent 的 start→confirm→结果链路，验证带密钥的真实请求与 Push 到达。
4. 观察 504 条 pending 候选在 cron + 记忆入库流水线下的消化速度，必要时调批量上限（当前 ≤20/批）与预检频率。
5. S7 已判定跳过 Vectorize；如后续检索质量出现真实退化，先复跑 `scripts/eval_retrieval.mjs --gate` 再讨论，不为新技术引入复杂度。

---

**最终判定**：本次升级在 Agent 可自主完成的范围内全部实施并通过生产实证；四项需 Owner 人工/真机/数据迁移的事项已明确列出，不宣布"整项目无条件完成"。
[wbs-reply-done]: #
