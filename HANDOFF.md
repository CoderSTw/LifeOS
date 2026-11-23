# LifeOS 交接文档（给下一个 AI 会话）

> 目标：打开本仓库后 **5 分钟内进入状态、直接干活**。不是项目百科；细节去文末指向的权威文件查。
> 更新时间：2026-11-24 · 当前线上构建 `2026-11-23T17:05Z` · 工作区 `main` 干净且与 `origin/main` 同步。
> **五阶段升级（P1–P5）已全部完成**：P2 防幻觉冻结+影子测试、P3 主动访谈+数据源管理、
> P4 决策闭环（含 ADR supersede）、P5 可观测性（health/summary+5 阈值）/changelog 按需加载/
> 首页四问/工程卫生清单。成果速查见 `docs/reports/` 内 2026-11-23/24 各阶段报告；
> 待 Owner 确认的积压事项集中在文末卫生清单 §三 与各阶段报告尾部。


---

## 0. 30 秒入场

**这是谁的、要干什么**：唯一用户王磊（青岛工人文化宫培训管理人员，1995 北京生，有 iOS 独立开发背景，不写代码但懂技术）。LifeOS 是他的个人档案系统：把微信/健康/账单/OCR/回忆录等多源数据上云（D1 唯一权威），手机端能记、能查、能问答。当前优先级是**手机端真正可用**（iPhone Safari/PWA），不是等数据全导完。

**在哪里、怎么跑**：
- 代码：`C:\Users\13071\Documents\LifeOS-Cloud`（本文所在仓库）；私有备份 `github.com/CoderSTw/LifeOS`，`main` 为默认分支。
- 生产：`https://lifeos-mvp.wanglei-lifeos.workers.dev`；手机 `/m`，健康 `/health`，构建号 `/m/version`。
- 运行时：Cloudflare Workers + D1（`lifeos-v2`，唯一权威）+ KV；R2 未启用；严格免费档。
- 测试：`npm test`（当前 348 项，全绿）。部署：`CI=1 node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.production.jsonc`，部署后**必须回读** `/m/version` 与 `/health`。
- 查库：`npx wrangler d1 execute lifeos-v2 --remote --command "..."`，**不要跑 `migrations apply`**。

**对用户的承诺（做不到就别说完成）**：
1. 先只读核验、分批执行、每批停等确认；不可逆删除分阶段门禁，先给清单再动手。
2. 不用付费模型（唯一例外：用户主动开「AI 详答」那一句，免费链全失败后允许付费兜底，日预算 0.5 元、记账、标"付费"）。
3. 真实验证：`npm test` 真实退出码 + 浏览器/真机可见性；无头环境的触摸/剪贴板/键盘能力不算通过，如实标"未验证"。
4. 电脑端验证和 iPhone 最后一步要分清；UI 改动必须真机确认，尤其外屏。

**现在最该知道的几件事**：见 §1 当前状态；规矩见 §4；别踩的坑见 §5。

---

## 1. 当前状态（2026-11-19 刚做完的事）

- **手机端会话板块**：刚做完一轮大修。对话记录/设置两个抽屉左右分区（设置右侧右入、对话记录左侧左入），纯手势开合（右缘左滑=设置，左缘右滑=对话记录），主页输入框的对话记录按钮已删。会话列表 DeepSeek 风格（搜索框 + 日期分组 + 单条 ✕ 删除 + 当前项高亮）。设置页加了顶部账号条，视觉统一。
- **会话增删查改闭环**：修了"删了刷新又出现"——本地 `localStorage` 清空 + `deletedSids` 封禁竞态 + 后端 KV 删除墓碑（1 小时 TTL，写入前查墓碑）。新增 `tests/session-delete.test.mjs` 7 项回归。
- **AI 详答**：输入区开关（DeepSeek 风格小按钮）；开启时强制联网长答（约 3000 字、引用编号、12 轮上下文、不查档案不写入档案），输入条显示"联网长答"小字 + 发送键光晕。不切会话、不换肤。
- **历史遗留（用户已知、暂不处理）**：之前丢回答的旧会话回答找不回；历史乱码/重复标题只在显示层兜底，未清云端数据；列表里可能残留被写回的旧记录（14:13 那类）。若用户要清，先只读列清单给他确认。

**进行中的方向**：手机端为主，"增加不重构、复用现有样式"；两页上限（对话 + 今天）；今天页只做 glance；洞察只留周报+健康；task 只在设置「电脑任务」一处；年龄等当前事实必须走「一页小抄」，不靠旧聊天。

---

## 2. 架构与代码地图

### 服务端（Cloudflare Worker）
- `src/index.js`：所有 HTTP 路由与 AI 主流程。`/m/api/*` 手机端，`/api/*` 通用/MCP。会话路由在 ~6745（手机）和 ~7153（通用）：`session/save|load|list|delete`。AI 流式入口 `/m/api/ai-chat/stream`（`aiChatStream`，~5660）。
- `src/v3-pipeline.js`：**会话与记录的数据层**。`sessionSave`/`sessionLoad`/`sessionList`/`sessionSaveAnswer`/`sessionMsgKey`/`markSessionDeleted` 都在这里；`recordUtterance` 写 inbox+documents。`msg_key = sid:role::hash(content)` 统一幂等；删除墓碑 KV `session:deleted:<sid>`。
- 模型/额度：`ai-gateway.js`、`ai-providers.js`、`model-router.js`、`free-quota.js`、`quota.js`、`ai-resources.js`。**免费优先、失败暂缓、唯一 AI 详答可付费兜底**的护栏在这里。
- 理解层：`intent.js`（四类意图 record/query/ask/task + 门禁改判）、`assistant-tools.js`、`credibility.js`、`personal-facts.js`（身份事实确定性兜底，禁模型填空）。
- 批处理：`daily-batch.js`（proposal_audit + 轮转队列；cron 只剩 `*/10` 一个，时间分派靠 KV 日锁）、`modelscope-daily.js`（魔搭签到/花魔粒）、`quotes.js`。
- 检索：`chunk-index.js`、`deck-search.js`、`rank-fusion.js`、`retrieval-contract.js`、`redact.js`。
- 健康：`health.js`、`health-shortcut.js`、`time.js`（北京时/严格日历日口径）。诊断用 `health-diag*-shortcut.js` 已于 2026-11-21 清理（残留调试文件，主上传链路 `health-shortcut.js` 保留）。
- 看板：`src/system-health.js`（只读三格数字：额度/人物层/待拍板）、`src/personal-health.js`（只读规则，回答「最近哪件事值得调整」，不调模型不写库、数据不够就直说）。路由 `/m/api/system-health`、`/m/api/personal-health`。
- 人物层强制补跑：写一行 `system_tasks(type='force_narrative', status='pending')`，cron `*/10` 领取后**同步**跑 `forceNarrative`（上限 60 秒），结果写回 `result` 列；有 KV 日锁防重复烧。不要用 `waitUntil`——部署切换会掐断，任务会永远卡 `running`。

### 手机端
- `src/mobile-page.js`：**单文件应用**，HTML 模板 `MOBILE_HTML` 常量 + 一个巨型 IIFE。修改后用 `node scripts/check-inline-js.mjs` 校验内联 JS 语法与关键标记。
- 关键 DOM：`#sessDrawer`（对话记录，`.drawer.sess`）、`#setDrawer`（设置，`.drawer.left`）、`#composer`（输入区）、`#chat`、`#scrim`。
- 姿态只有两态：`posture()` 返回 `cover`（所有竖屏）/ `wide`（横屏≥700），内屏竖和折叠外屏都归 cover。
- 抽屉状态：body class `set-open` / `sess-open` 分别控制景深动画；打开时都激活透明 scrim 作为点外部关闭层；`clearDragStyles()` 同时清两个抽屉的内联 transform。
- 本地缓存 key：`lifeos_chat_v1`（聊天）、`lifeos_session_v1`（会话 id）、`lifeos_key_v1`（访问密钥）、`lifeos_ai_mode_v1`（详答开关）。

### D1 关键表
- `chat_logs`：role/content/session_id/msg_key/created_at。会话列表按 `session_id` 分组、首条 user 消息做 preview、按标题去重、最多 100 条。
- `documents`：canonical 唯一权威；`lifeos_inbox`、`system_tasks`、`lifeos_ai_usage`（列是 `ts`/`http_status`）、`lifeos_quote`、`insight_cards`。
- 迁移历史在 `migrations/`，但生产查库直接用 `d1 execute`，不要重放迁移。

---

## 3. 手机端交互约定（最容易改错的地方）

- **抽屉分区**：设置右侧右入、对话记录左侧左入。左右各一套 body class，**共用同一套景深**（主页 `scale(.94)` + `blur(5px)`、透明遮罩、`--spring-sheet` 弹簧、暗色背景）。
- **手势**：右缘左滑开/关设置，左缘右滑开/关对话记录；有抽屉开着时，横滑只操作当前那个（沿滑入反方向跟手退出），不弹另一个。`signFor(d)`：sess 恒 +1，set 在 cover 下 -1。
- **缩放原点**：主页 `transform-origin` 随抽屉方向镜像——对话记录贴左 `0 50%`、设置贴右 `100% 50%`。`paint()` 拖拽阶段就必须设好，否则松手时原点跳变会"弹一下"。
- **删除闭环**：前端删除 = `deletedSids[id]=1` + `cancelPushTimer()` + DELETE 接口 + 换全新 sessionId + `renderConversation([])` + `saveChat()`（写空 localStorage）。后端删除 = **先立 KV 墓碑再删库**，`sessionSave`/`sessionSaveAnswer` 落库前查墓碑。任何"删了又出现"先查这三处。
- **输入框**：`AI 详答` 小开关 + `textarea` + 发送键。详答态 `.composer.ai-on` 显示"联网长答"小字、发送键加光晕。**没有对话记录按钮**（纯手势）；没有手势提示。
- **AI 详答与输入逻辑**：普通模式由后端自动判意图（record 记一笔/query 查档案/ask 短聊不联网/task），`force_intent` 只在普通态用于「我理解成」纠错；详答态强制 mode=ai，跳过档案与意图分类，联网长答，允许付费兜底。
- **今日页**：只做 glance，顺序固定（今日一句→健康→今日待办→请你确认→运动→后台状态）；无 More 页、无重复导航。

---

## 4. 用户规矩（违反会返工）

- **先问后做**：他要"提问/计划"再执行；方向谈定后可以大胆批量执行、不要每步停下。他主动纠正的事实，立即按他说的改到位。
- **证据优先**：数字要对得上、要能回原文核验；不把"代码写完/配置存在"当完成；报告区分"单元模拟"和"生产已触发"。
- **数据**：原始数据只读（`C:\Users\13071\Desktop\原始数据\`），派生层照实保留不脱敏；默认不外流，但用户可对具体批次显式豁免（如百度 OCR）；密钥绝不进代码/git/聊天记录。
- **隐私态度**：他本人明确不在乎泄露，但"不外流"是默认规则；冲突时点明风险 + 给更小暴露面的替代，等他点头并把豁免写进规范。
- **严格免费**：不升级 D1/R2；免费模型失败就暂缓，不回落付费；模型只做候选和措辞，事实必须可溯源、经确定性校验。
- **UI 极细**：盯 1–2px 色差、边缘阴影、模糊强度、按钮弹跳；外屏要与状态栏无缝；按钮收右下、输入框满宽；动画弹簧、不墨迹；整页不滚、顶部留安全区。风格 A：白/黑 + 一个蓝 `#4D6BFE`，紧凑不堆胶囊。
- **设备**：主力 Windows + iPhone Duo（折叠机，外屏常用，iOS 27.2）。无开发者账号，原生 iOS 打包走不通；Shortcut 必须一键/预装、0–2 个字段。真机（外屏+内屏）实测才算 UI 通过。

---

## 5. 已知坑与踩坑经验

1. **无头浏览器视口可能是 0**：`innerWidth=0` 会让 `78vw` 抽屉宽变 0、标题竖排——这是假象，不是代码 bug；量布局前先给元素固定宽度再测。合成 TouchEvent 在此环境常不被识别，手势真机测。
2. **iOS 透明层命中**：完全 `transparent` 的 scrim 偶发不接收点击；用 alpha 极低的实色 + document 级坐标兜底 + 时间锁防"刚开即被关"。
3. **手势 inline transform**：`clearDragStyles` 必须清两个抽屉；残留 inline transform 压过 class → 显示不全/关不掉/状态不一致。touchend 与 touchcancel 走同一清理路径（MUI Base UI #4471 同类问题）。
4. **`confirm()` 在 PWA**：删除确认用的是原生 `confirm`，真机样式待用户确认是否接受。
5. **msg_key 与跨设备**：`sessionSave` 忽略前端传回的 `m.k`，统一按 `sid:role::hash` 生成；否则读回的完整 key 再参与拼接会造成重复。
6. **默认/脏数据**：几处旧 INSERT 不带 `session_id` 或落 `default`，不会进会话列表，属历史 hygiene 问题，非当前主线。
7. **多会话并发部署**：会有多个 AI 会话同时改这个仓库；git 冲突时用户会指定"以某会话为准"，不要自作主张合并他人产物。部署后回读版本确认是不是自己的。
8. **`npm test` 是真实门禁**：348 项，别改低期望值来"通过"；新增功能请补测试并接入 `package.json` 的 `test` 脚本。

---

## 6. 验收与部署清单（每次改完照着走）

1. `node --check src/index.js && node --check src/v3-pipeline.js`（后端语法）。
2. `node scripts/check-inline-js.mjs`（内联 JS 语法 + 关键标记；新增关键 UI 时把特征串加进 `scripts/check-inline-js.mjs`）。
3. `npm test` —— 必须 0 退出码、348+ 全绿。
4. 需要 UI 验证时起本地 dev（`CI=1 node node_modules/wrangler/bin/wrangler.js dev -c wrangler.jsonc --port <port> --local`），浏览器验 DOM/布局；触摸动画/手势明确标"需真机"。
5. `git status -sb` 确认改动范围，**确认无 `.dev.vars` / `.health_token` / `wrangler.production.jsonc` 等敏感文件**。
6. 按用户要求提交（用户没说提交就别提交）；部署 `CI=1 node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.production.jsonc`。
7. 回读 `/m/version`（构建号要对上）和 `/health`（HTTP 200）；`git push`（若用户要求或既往流程需要）。
8. 汇报：改了什么、怎么验证的、**哪些没验证（尤其真机）**、是否还有未同步改动。

---

## 7. 去哪查更细的东西

**本仓库 `docs/` 下的权威文件**（比任何对话记录可靠）：
- `docs/AI Agent 权限与操作规范.md` —— 模型调用、付费护栏、数据外流的完整规则（v1.4+）。
- `docs/RETRIEVAL_CONTRACT.md`、`docs/RETRIEVAL_RANKING_DESIGN.md` —— 检索门禁（40 问 R@3≥90%、MRR@5≥0.80）与排序设计。
- `docs/UI设计规范.md`、`docs/USER_GUIDE.md`、`docs/SYSTEM_STATUS.md` —— 风格、功能清单、系统状态。
- `docs/STORAGE_AND_BACKUP.md`、`docs/MIGRATIONS.md` —— 备份/恢复演练、表结构迁移历史。
- `docs/LIFEOS_V3_*`、`docs/LifeOS_当前任务状态与下一阶段计划.md` —— 历史决策与阶段计划（背景，非当前指令）。
- 根目录 `README.md`、`CHANGELOG.md`、`src/changelog-content.js`（内置到 App 的更新记录源）。

**外部事实/运行环境**（已核实的记忆条目，可让会话用 `SearchMemory` 取）：
- `reference-lifeos-runtime`：生产地址、仓库、Cloudflare 组成、部署/验收入口。
- `feedback-workflow`：协作方式（先问后做、分批、证据、免费护栏等）。
- `feedback-lifeos-data`：数据/验收硬规则（只读、去重、健康口径、40 问门禁等）。
- `user-profile`：用户背景、产品方向、UI 偏好、设备情况。
- `LifeOS手机抽屉左右分区`：抽屉方向/手势/动画的最近一轮决定。

**记忆语言**：往记忆里写内容时用中文（标题、正文、关键词都是）。

---

_最后一句：他重视"能直接用"胜过功能数量。不确定就问；做完了就给证据；没验证就直说没验证。_
