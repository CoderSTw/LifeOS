# LifeOS-Cloud 未完成想法 / 待继续点

> 本文件是仓库内的唯一事实源。任何 AI / Agent 在用户说「XX还有哪些可以继续做的点」「之前想到但中断的那个点」「以后再做的」时，必须先读本文件，不能凭会话记忆回答。
> 云端可读镜像：https://www.workbuddy.ai/space/d/8TGLY0yjBcGmwugJHidLEm
> 最新 + 功能交接文档：`docs/HANDOFF_2026-11-30_PLUS功能.md`（新会话/新 agent 接手手机上传前先读）
> 不知道细节就写「细节待补」，下次如实说不知道，不许编。

## 使用约定

触发短语：

- 「+功能还有哪些可以继续做的点」
- 「设置界面 UI 调整还有哪些可以继续做的点」
- 「体检指标还有哪些可以继续做的点」
- 「之前想到但中断的那个点」
- 「我们之前说好以后再做的」
- 「先记下来 / 以后再做 / 下次继续」

回答顺序：先读本文件 → 列出匹配条目 → 再问要不要继续做或直接按最高优先级继续。

开发收尾：任何被推迟、被中断、以后再做的点，当场追加；完成后移到「已完成」并补部署版本，不删除。

---

## 待做池

### 铁律变更记录

| 编号 | 日期 | 变更 | 说明 |
|---|---|---|---|
| R-001 | 2026-11-30 | 原「原图不上传」调整为「原图可不落盘地临时上云」 | Owner 拍板：本地识别自检不达标时走云端视觉（方案 C）。图片只在请求内存里走一程，用完即丢，不写 R2/KV/D1，不进档案库；库里仍然只保存 md |
| R-002 | 2026-11-30 | 原图内存生命周期从「识别完即丢」延长到「确认完即丢」 | 为了让改分类成食物时能就地重新识别；不落盘、不入库、关页面自动消失，Owner 已同意 |
| R-003 | 2026-11-30 | 照片识别从「本地 OCR + 自检 + 云端兜底」改为「所有照片统一云端识别」 | Owner 拍板：每天拍照三五张，统一云端更准、分支更少；原图仍只在内存里走一程，确认后清除，不落盘、不入库，库里只保存 md |
| R-004 | 2026-12-02 | 拍照原图的临时出境范围从 Cloudflare 扩到硅基流动（国内云厂商 GPU 推理） | U-047 B方案：auto/text 模式原图过路 `api.siliconflow.cn` 做 OCR 推理；官方隐私政策「不存储业务输入输出、不用于训练、推理完成即销毁」；food 模式仍只走 Workers AI。不落盘、不入库、库里只有 md 的条款不变。Owner 2026-11-03 已表态「我的隐私没什么不能泄露的」，程序上按规矩记这条 |

### +功能（手机上传入口）

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| U-001 | 待做 | 2026-11-29 | 今日饮食结构化营养索引表 | 数据攒够后建 `nutrition_log`，从饮食 md 的结构化字段抽取，支持趋势分析 | 当前只在 md 里留字段，不建表 |
| U-002 | 已完成 | 2026-11-30 | 视觉模型 provider（方案 C） | 原接 moondream3.1-9B-A2B，实测绑定返回空对象；已由 U-017 切到 llama-3.2-vision | 图片用完即丢不落盘；见已完成区 |
| U-003 | 待做 | 2026-11-29 | 待确认过久提醒 | 以后如要做，先问用户确认开启方式 | 当前明确不做主动打扰，仅横幅被动展示 |
| U-004 | 待做 | 2026-11-29 | 网页剪藏细分模板 | 拆名言、文章、待读清单等模板；仍维持一类一个连续 md | 需要再看真实数据分布 |
| U-005 | 待做 | 2026-11-29 | 电脑端横幅精细美化 | 等真机/桌面截图后再调位置、宽度、安全区 | 当前已实现手机/电脑共用，未做像素级美化 |
| U-007 | 待做 | 2026-11-29 | 图片 OCR 失败后的用户补录 | 失败后给一个很小的手填入口，仍只落 md | 当前只提示重拍/重选，原图不保存 |
| U-008 | 已完成 | 2026-11-30 | 本地识图结果自检 + C 兜底 | 主链路已由 U-011 统一云端识别替代；本地 OCR 死代码已删除 | 能力历史留档，不再默认执行 |
| U-009 | 已完成 | 2026-11-30 | 饭菜照片热量估算 | 已实现并上线，区间 + 可改 | 见已完成区 |
| U-010 | 已完成 | 2026-11-30 | 文字/食物照片意图分流 + 一句话反馈 | 云端自动判文字/饭菜，确认弹窗改类型时就地重新识别，处理完给一句话结果 | 不新增入口；见已完成区 |
| U-011 | 已完成 | 2026-11-30 | 照片统一云端识别 | 相机/照片都直接调 `intake/analyze`，不再本地 OCR/自检；原图内存暂存到确认后清除 | 见已完成区 |
| U-012 | 已完成 | 2026-11-30 | 确认时核对识别文字并可当场修改 | 确认弹窗回读正文，问「内容准确吗」，点「我要改」写回待确认 md，标注「已人工修正」 | 见已完成区 |
| U-013 | 已完成 | 2026-11-30 | 随手记合并与摘要关键词 | 对话记一句与拍照随手记进同一份 `本地库/随手记/随手记.md`；不硬分类，用一句话摘要 + 具体关键词 | 见已完成区 |
| U-014 | 待做 | 2026-11-30 | 随手记自由关键词的实际命中复盘 | 等数据攒够后看「看牙 / 尿酸 / 老王」这类关键词是否真能支撑问答；若不足再轻量补解析，仍不做硬分类 | Owner 明确「分类不用那么细」，这是后续验证点 |
| U-015 | 已完成 | 2026-11-30 | 本地 OCR 死代码与外链 CSP 清理 | 删除未调用的 TextDetector / tesseract / selfCheckText，CSP 收回外链白名单 | 构建号 `2026-11-30T06:49:12Z` |
| U-016 | 已完成 | 2026-11-30 | 识别不准/失败项可直接删除重拍 | 确认弹窗每张卡右上角「删除」；摘掉待确认 md 块，状态标 discarded，横幅即消失；已归档项不可从这里删 | 构建号 `2026-11-30T07:17:27Z` |
| U-017 | 已完成 | 2026-11-30 | 云端识别失败根因修复与换模型 | Moondream 绑定返回空对象；切到 llama-3.2-11b-vision-instruct，兼容对象 JSON 返回，错误提示按内容/繁忙/不可用分流 | 构建号 `2026-11-30T07:38:19Z` |
| U-022 | 已完成 | 2026-12-01 | 本周对照卡重做成精美卡片 | 生成时同步落 `data_json`（迁移 0059），前端渲染主句大字+图标+环比红绿胶囊+小格网格+词频标签；旧卡回退纯文本不炸 | 构建号 `2026-12-01T02:51:17Z`；Worker `318bd0c9` |
| U-023 | 已完成 | 2026-12-01 | 本周卡「每次都弹」修复 | 已弹标记从 sessionStorage 挪 localStorage（iPhone PWA 重载不丢） | 同 U-022 |
| U-024 | 已完成 | 2026-12-01 | 首页空态纯白 | 删「一段新对话」标语与「第一次用？看使用说明」按钮；使用说明入口保留在设置抽屉 | 同 U-022 |
| U-025 | 待做 | 2026-12-01 | 名言库补库存 | 生产 `lifeos_quote` 仅 4 条；入口=今天页「导入摘抄」（现已改 AI 分句两步流，见 U-027）。Owner 决定空态不放名言，此条只服务今天页 | 需要用户亲自挑一批或从档案摘抄导入 |
| U-026 | 已完成 | 2026-12-01 | 空态居中放品牌图标 | Owner 嫌纯白过头：静态 HTML 与 renderConversation 两处空态都内嵌 `/m/icon.svg` 同一图形（开口圆环+轨道点，54px） | 构建号 `2026-12-01T03:30:00Z`；Worker `c537723a` |
| U-027 | 已完成 | 2026-12-01 | 导入摘抄改 AI 分句两步流 | 新接口 `quotes/extract`（callModel 免费链，system prompt 要求逐字照抄、跳过提问/过渡、断行接回，JSON 数组返回）；前端=粘贴→「AI 分句」→勾选候选→`quotes/import` 传数组入库；AI 全挂自动退标点切分（mode:'rule'），明确返回空数组不硬凑；超长文本按段落切块（每块≤3000字，最多6块） | 同 U-026；tests/quotes.test.mjs 扩到 11 项 |
| U-032 | 已完成 | 2026-12-01 | 设置「使用说明」入口语义修正 + 「升级记录」独立成行 | 使用说明从「假折叠」（画着 ▸ 却直接弹窗）改成进入型条目（右侧 ›，`.set-entry`），弹窗标题统一为「使用说明」（原来外面叫使用说明、里面叫使用指南）；升级记录从弹窗标题栏里拆出来，成设置抽屉第二行，未读小红点复活（`#logDot` 之前 DOM 里已删、`markLogSeen()` 是死代码，现启动即判未读、走 meta 最新日期不联网）；两行置顶（SET_ORDER 第一位）；删死代码 `#guideBody` + `loadGuide()`；module-map 同步 guideEntry/logEntry；mobile-groups 测试断言改为进入型语义 | 构建号 `2026-12-01T08:30:00Z`；Worker `1783aa7f-d212-4896-9d98-20b7d4255d22`；指纹 393176c62ec5；npm test 277 项全绿 |
| U-043 | 已完成 | 2026-12-02 | 回忆录查漏补缺改版：白底灰框空白格 + 问题区独立弹窗 | Owner：「空白是不是应该是白色色块？如果颜色不好突出，就有一个灰色细线框线。问题区在这里是不是显得憋屈？要不要用弹窗形式？」改动：①`src/mobile-page.js` 四档色重做——空白 `--bg` 白底 + 0.5px `--line` 灰细框，很少 `--st-wait-*`，有记录 `--st-ok-*`，较全 `--st-ok-ink`，全部走语义令牌；②设置抽屉 `#recallFold` 折叠块删掉，换成进入型一行 `#recallEntry`（带 `#recallEntryN` 待答数徽标），`SET_ORDER` 与 `FOLD_LOADERS` 同步；③新增 `#recallModal` 独立弹窗（`max-width:560px`），顺序改成「统计人话 → 今天先补这几条 → 待答问题 → 覆盖表 → 带文字图例」，问题从 300px 抽屉挪到宽弹窗；④渲染侧不再写内联色，`td.className='recall-td '+level`，title 从「主题事件3/阶段12 原文邻近命中1」改为「事件 3 条 · 原文 2 份」；⑤列头不再 `slice(0,2)`，8 个维度名完整显示，样式 `.recall-th.col`；⑥`src/module-map.js` 的 id 同步为 `recallEntry`；⑦新增 `tests/recall-ui.test.mjs` 5 条守卫（进入型入口 / 弹窗顺序 / 白底灰框 / 图例与列头 / 人话统计），接入 `npm test` | 构建号 `2026-12-02T06:30:00Z`；改前基线 `tests/_dump/before-recall.html`；npm test 306 项全绿；`check-inline-js` exit=0 |
| U-042 | 已完成 | 2026-12-02 | 全局设计语言统一为设计令牌 v2.0 | Owner：「颜色深浅对比、字体大小颜色、圆角、按钮……统一一个设计语言和规范，做到全局统一」。改动：①`src/mobile-page.js` 头部新建唯一主令牌块，四层结构（原语 `--c-*`/`--fs-*`/`--r-*`/`--sp-*`/`--sh-*` → 语义 `--bg`/`--ink`/`--line`/`--btn-*`/`--st-*` → 组件 `--btn-h*`/`--card-r`/`--field-r`/`--hit` → 页面只准 `var()`）；②删除原有三套互相覆盖的 `:root`（主块 / `--btn-face` 一套 / 「高定 UI 规范」块），`--spring-tap`、`--spring-sheet`、`--safe-t`、`--glass-*` 并入主块，`--set-w` 作为纯布局宽度保留；③字号 21 种字面量收敛为 8 档（`--fs-11/12/13/14/15/18/22/28`），页面层裸露 px 字号归零；④圆角 24 种收敛为 6 档（`--r-6/8/10/12/14/pill`），含 `2px 2px 0 0` 这类分段值也走令牌；⑤按钮 6 套体系收敛为 3 档尺寸（`--btn-h:44` / `--btn-h-mid:36` / `--btn-h-mini:26`）× 4 层级（solid / quiet / tint / danger），`.btn`、`.mini-btn`、`.cc-btns button`、`.at-acts button`、`.ib-go` 全部补 `min-height` 与 `--hit` 触达；⑥状态四色语义转正：淡红 `--st-err-*`、淡黄 `--st-wait-*`、淡蓝 `--st-ask-*`、淡绿 `--st-ok-*`、紫 `--st-info-*`，按钮层级 `--btn-danger-*`/`--btn-tint-*` 直接引用状态色，横幅 `.lv-err/.lv-wait/.lv-ask` 与分类标签 `.kind-chip.*` 共用；⑦154 处 hex + 128 处 rgba 硬编码映射为语义令牌（`#4D6BFE`→`--blue`、`#5A6172`→`--ink2`、`#FCF1F1`→`--st-err-bg` 等）；⑧所有 `input`/`textarea`/`.im-edit` 显式 16px（iOS 聚焦放大铁律，全站唯一允许破档）；⑨暗色映射只覆盖第 1、2 层：主按钮提亮 `#5B77FF`、状态色改 14%~18% 提亮底、字重 500→300、阴影加重；`#diagBox` 开发者浮层保留独立深色皮肤；⑩新增 `tests/design-tokens.test.mjs`（8 条）：单套 `:root`、字号只用 8 档、圆角只用 6 档、输入控件 16px、状态色共用、按钮尺寸走组件层、暗色只覆盖前两层、无悬空 `var()`，已接入 `npm test` 末尾；⑪`scripts/check-inline-js.mjs` 的 `need` 列表修正接手前即失效的 `datalist id="catList"` 与 `set-account`，换为 `.cat-chips{display:flex`、`set-entry`、`--st-err-bg:`；⑫`docs/UI设计规范.md` v1.10→v2.0 新增 §6「设计令牌 v2.0」（四层结构 / 档位表 / 状态四色表 / 维护与防回潮） | 构建号 `2026-12-02T03:44:12Z`；改前基线 `tests/_dump/before.html` 已留档；npm test 全绿；`node scripts/check-inline-js.mjs` exit=0 |
| U-041 | 已完成 | 2026-12-02 | 应用内横幅升级为统一提醒 + 删通知推送板块 | Owner：「我不喜欢通知，喜欢的是应用内横幅类通知；横幅要漂亮，要真的重要有效的才提醒；一次一条；失败/紧急红色、待确认黄色、需回答/选择蓝色，要淡淡的符合统一设计语言；设置里的通知推送删掉」。改动：①`renderIntakeBanner()` 从「只服务手机上传」升级为统一提醒，优先级 `失败(红) > 待确认(黄) > 需回答(蓝)`，上传进度 override 仍压最前；新增三档淡色 `.lv-err`（用 `--btn-danger-bg`）/`.lv-wait`（#FBF6E9 淡黄）/`.lv-ask`（`--btn-tint-bg`），图标与按钮各自配色，不写死刺眼色；②数据源加 `tSumCache.card_total`（档案待确认卡）与 `tSumCache.todo_total`（今天页需回答），`tLoad()` 成功后调 `renderIntakeBanner()` 刷新；③横幅按钮按 `noticeTarget`（intake/cards/answer）跳到对应位置，文案随之变（去确认/重拍/去回答）；④设置里 `pushFold` DOM 与整套 P1-3 Web Push JS（b64uToBuf/pushStateText/loadPush/pushEnable/pushDisable/pushTest）删除，`FOLD_LOADERS` 与 `SET_ORDER` 同步移除，服务端 `/m/sw.js` 路由保留不影响；⑤`mobile-groups.test.mjs` 新增 U-041 契约测试，`intake-banner.test.mjs` 旧 class 断言同步更新 | 构建号 `2026-12-02T03:07:00Z`；CHANGELOG 指纹 3ccd4e52f1dc；npm test 258 项全绿 |
| U-040 | 已完成 | 2026-12-02 | 访问密钥已连接态重做：只留两按钮 + 退出登录二次确认 | Owner：「已连接之后就不要输入框和连接按钮了；『密钥只存在这台设备』是注释性的话，删掉；点开只留两个按钮——复制密钥、退出登录；退出登录用红色，不要大红，淡红就行，点了要弹窗二次确认；没连接那点开就是输入框和连接按钮」。新 DOM：`#keyUnlinked`（输入框 + 连接）与 `#keyLinked`（两按钮）按 `activeKey` 互斥 hidden；`applyKeyVisibility()` 同时切两块并清复制反馈；删 `#keyHint` 及其 CSS；「复制本机密钥」→「复制密钥」、「清除」→「退出登录」并用 `.btn.danger-soft`（浅红底暗红字），复制失败文案不再提「长按输入框」（已藏）；新增 `#logoutModal` 二次确认弹窗（说明退出后本机不能访问、云端数据不删），取消/点遮罩/✕ 关闭，确认才清 localStorage；`mobile-groups.test.mjs` 断言重写覆盖互斥切换、注释删除、淡红按钮、确认弹窗、不再走 window.confirm | 构建号 `2026-12-02T02:27:00Z`；CHANGELOG 指纹 5691ddeef274；npm test 257 项全绿 |
| U-039 | 已完成 | 2026-12-02 | 升级记录页精简：删导语 + 日期与条数同行 | Owner：「升级记录是我最满意的页面，字体排版都很舒服，颜色标注很好。只需把一进来上方的大段注释删掉；2026-12-01 后面截止共16条，北京时间四个字就不要了，这样就在一行里了。字体颜色不要变，日期还是黑色，共多少条还是现在的灰色和字号」。改动：①`docs/CHANGELOG.md` 删掉开头导语段（构建产物 intro 已为空），渲染层不再输出 intro；②`renderChangelog()` 把日期和「共 N 条」放进同一行 `lg-day`（flex baseline），删「· 北京时间」，新增 `lg-count` 沿用原 `lg-sub` 的 11.5px / `--ink3` 灰字；③日期沿用原继承色（`--ink2`）+ 15px + fw-strong，分类标签五种颜色（界面/数据/架构/修复/事故）全部不动；④`mobile-groups.test.mjs` 新增断言守住这四点 | 构建号 `2026-12-02T02:14:00Z`；CHANGELOG 指纹 2ab92720153f；npm test 257 项全绿 |
| U-038 | 已完成 | 2026-12-02 | 每日额度改成独立弹窗 + 三页签布局 | Owner 认可方案：「这个思路很好，先这样做，做完再慢慢调整」。诊断：设置抽屉 `--set-w:min(78vw,300px)` 太窄，U-037 后一级虽有改善但八块诊断仍要长距离下滑。新形态：设置里折叠块 `quotaFold` 删除，改成第三个进入型条目 `quotaEntry`（右侧 › + `#quotaEntryN` 待处理红数，启动即 `loadDaily()` 预取），排在升级记录之后；内容整体搬进 `#quotaModal`（`.quota-modal .modal-card{max-height:85vh}`，与使用说明同高）。弹窗内：大数字 + 两张任务清单置顶（打开即见，不用滑），下方 `dq-tabs` 三页签——「任务」=夜间产出+最近洞察，「模型」=岗位牌+回答顺序+批量顺序+跑一轮，「额度」=额度进度+意图复核；切页签用 `data-tab`/`data-pane` + `hidden`，`aria-selected` 同步。交互（↑↓ 调序、清冷却、跑一轮）仍在各自页签内，刷新走 `loadDaily()` 原地更新、不关弹窗。连带：①`FOLD_LOADERS` 删 quotaFold（不再是折叠）；②module-map `quotaFold`→`quotaEntry`；③U-036 的 `#quotaFold` 作用域排版修复整体改绑 `#quotaModal`，否则弹窗里 krow 换行/顶对齐/字号修复全失效（已加测试守住）；④`mobile-groups.test.mjs` 两个测试用例改为检查弹窗容器、页签分组、CSS 作用域 | 构建号 `2026-12-02T01:49:00Z`；CHANGELOG 指纹 d27182917371；npm test 256 项全绿 |
| U-037 | 已完成 | 2026-12-01 | 每日额度：两张任务清单直接上第一屏 + 注释性文字清零 | Owner：「注释性的文字全部删掉。我还要看执行了什么任务，今天已执行的以及榨干额度待执行的，想办法排版让我清晰看懂」。新一级结构：大数字 + 「今天已执行 N 件」（`job_summary`，逐条任务名/调用/产出/无新活，紧凑 `.dq-task` 行）+「榨干额度待执行 N 件」（新增 `drain_stages`：档案摘要看 ai_marker 池、六个派生段看 KV 日锁、本人叙事带游标进度，标 已完成/待执行/剩几篇）+「等你处理」+ 一层「调度细节」。删 `dqHeroNote`/`dailySummary` 两个容器及全模块残留解释句（免费额度说明、暂无新活释义、样本对照口径、draft 转正说明、批量断点长句、官方实时/估算标注精简、魔搭高水位行、夜间建议长句、跑一轮状态句）；`intake-banner` 测试原来靠页面里偶然出现的「建议：」字样当断言，已改成直接断言 `intakeChoice = suggested_type`。**顺手修后台真 BUG**：`dailyOverview()` 引用 `NARRATIVE_CURSOR`/`DERIVED_LOCK` 却从未定义，`drainFindings` 整段被 try/catch 吞掉 → 夜间产出永远「今晚没跑」；补上同值常量后恢复。批量序里 `state_text`「批量最后才轮到（你的准则）」缩为「末位」 | 构建号 `2026-12-01T09:44:00Z`；Worker `f9c1c106-990e-4fa4-b8eb-7a0f5911ded8`；CHANGELOG 指纹 3b0a47a3a340；npm test 256 项全绿；新增 U-037 UI 契约测试（mobile-groups 11 项） |
| U-036 | 已完成 | 2026-12-01 | 每日额度面板简化 + 排版 BUG 修复 | Owner：「字又小、很多字显示不全、还错位，需要这么多字吗」。诊断：①`.quiet` 是空态样式（`padding:28px 0;text-align:center`），岗位牌复用只覆盖了 `padding-left:18px`，上下 28px 和居中都留着 → 每行「干了/岗位」撑高又歪；②`.kmain` 写死 `nowrap+ellipsis+cursor:pointer`，长模型名被切断且不能点开看全，`.knum` 又是 `flex:0 0 auto`，长串把左边挤没。新结构：一级只留大数字 + 剩余 + `#dailyPending` + 一层「调度细节」；模型岗位牌/顺序/批量/跑一轮/干了什么/额度进度/意图复核/夜间建议/洞察全收进该二级块，删掉第三层 `#dqMoreFold`。删四段长说明（顺序说明、冷却说明、暂无新活释义、Owner 当年要求写的魔粒花完 230 字）——Owner 2026-12-01 明确「全删」。修 CSS：`#quotaFold` 作用域内 krow 顶对齐、kmain 换行不截断、knum 限宽右对齐、duty-card 的 quiet 左对齐且去掉 28px、字号 12→13px；简介文案缩短，意图 miss 只留 3 条 | 构建号 `2026-12-01T09:30:00Z`；Worker `be0f7b34-f52a-4336-9e7a-cf47a0dfbb15`；CHANGELOG 指纹 722f5c247df0；npm test 280 项全绿 |
| U-035 | 已完成 | 2026-12-01 | 访问密钥重做：常态只占一行（单用户 + 一次登录） | Owner：「这个系统只有我在用，密钥第一次登录过后面再也不需要了，简单」。旧设计：未连接时输入框 +「保存并连接」+ 两个 link + 状态；已连接时 `body.has-key` 把整块隐藏，另挂一个游离的「🔑 管理访问密钥」——六处控件服务一个一辈子一次的动作。新设计：`#keyFold` 不再隐藏也不再有游离入口，标题右侧 `#keyState` 常驻显示「未连接 / 已连接」；未连接默认展开，已连接默认收起，点标题才展开换密钥。展开区内「保存并连接」→「连接」，复制/清除并到一行 `.key-acts`，连上后立刻清空输入框明文。删 `body.has-key` / `#keyManage` / key emoji；`SET_ORDER` 去掉 keyManage；keyManage 监听删除 | 构建号 `2026-12-01T09:15:00Z`；Worker `e208df0e-f9f0-46d6-aac1-b922d498d33f`；CHANGELOG 指纹 a8fd95ba805b；npm test 280 项全绿 |
| U-034 | 已完成 | 2026-12-01 | 使用说明没有排版（CRLF 导致 Markdown 解析全失配） | Owner 截图：使用说明整篇没有格式，标题、编号、要点挤在段落里，`##`、`1.` 原样露出。根因不在样式：`renderMd` 只按 `\n` 切行，Windows 写的 md 每行尾残留 `\r`，而 JS 的点号不匹配 `\r`、`$` 又要求末尾，`^(#{1,6})\s+(.*)$` 与列表正则全部失配 → 整篇落到「普通段落」分支。修复：`renderMd` 入口 `replace(/\r\n?/g,'\n')` 再切行（同时覆盖单独 CR）。影响面不止使用说明：档案库里从 Windows 导入的文档、任何带 `\r` 的正文同一处受益。新增 `tests/md-crlf.test.mjs` 3 条（最小 DOM 桩跑真实 renderMd，断言 CRLF 正文产出 h1/h2/ol/ul/hr、LF 与 CRLF 结构一致、入口归一化不回退），已挂进 test 链 | 构建号 `2026-12-01T09:00:00Z`；Worker `037ffc11-a333-4d73-9d2d-102ae88b90d6`；CHANGELOG 指纹 d8df569dbc7d；npm test 280 项全绿 |
| U-033 | 已完成 | 2026-12-01 | 使用说明全文重写（V1.5 → V2.0）+ 兜底与云端同源 | 旧手册 10,944 字/2026-11-06，与界面严重不符（设置分四组、数据增补、lifeos-mvp 域名、D1/KV 架构章、`/api/authority/*` 接口清单）。重写为 10 章 4,300 字：删架构章与接口清单；按当前界面写首页三样（输入框 / AI 详答·回忆·＋ / 右侧四个圆钮）、＋只收相机·照片·文件、今天页 14 块、设置 13 行、任务 5 页签、档案库三组；新增「一天怎么用」「任务与 Agent」两章。连带：①`GUIDE_FALLBACK` 不再另写一套精简文案，改由 `build-manual` 导出 `MANUAL_MD`、`index.js` 注入页面（占位符 `"__LIFEOS_GUIDE_MD__"`），没密钥/云端读不到时用同一份原文；②云端那篇原地更新并改名 `系统说明/使用指南.md` → `系统说明/使用说明.md`（doc_id 不变）；③`push_manual.mjs` 原走 `/api/upload`，而该接口只插入、同 path 必 409，改为按 doc_id 直接 UPDATE（写操作走 `d1 execute --file`），BASE 从已失效的 workers.dev 改到生产域名，新增 `--path` / `--dry` | 构建号 `2026-12-01T08:45:00Z`；Worker `66378ab5-24c5-4694-91ed-14995b45fbfd`；CHANGELOG 指纹 07b4464fc284；npm test 277 项全绿；手册 V2.0 指纹 f4ebe9ac987e |
| U-028 | 已完成 | 2026-12-01 | 全系统通删注释性文字（Owner 通令） | 弹窗/面板灰字教学说明删净约二十处：导入摘抄、一页小抄、添加事实（factHint）、补充上下文（cardModalHint）、口述回忆录（memoMeta）、回忆覆盖表图例、历程曲线红蓝柱口径×2、多维联动×2、通知推送、每日额度（dailySummary 静态句/dqHeroNote 保留动态/岗位牌口径/批量口径）、确认抽屉保证句×2、查漏空态句；factFold 说明段。保留：AI 没接上警告、pushIosNote（iOS 硬限制）、状态计数行。confirm-card-ui 测试反向断言「你的原话一个字都不改」不再出现 | 构建号 `2026-12-01T06:10:00Z`；Worker `af95a13e`；CHANGELOG 指纹 cfd51292ec72 |
| U-029 | 已完成 | 2026-12-01 | 弹窗重复退出键清除 + 主色蓝跟步骤走 | Owner 指出「取消」与右上角 ✕ 重复。全排查删 4 处：quoteImportCancel/factCancel/cardCancel/sgCancel（监听同步删，防启动 TypeError；Escape 键保留原清选区行为）。保留的「取消」：识别卡/文档编辑态里的=退出编辑模式，非关弹窗，不重复。按 Apple HIG 主色只给最可能点的那颗：`quotePrimaryOn()` 初始蓝在「AI 分句」→候选出现蓝移「保存勾选」→全不勾/入库完成蓝回「AI 分句」；补 `.btn:disabled` 灰态样式 | 构建号 `2026-12-01T06:35:00Z`；Worker `1b80fcfe`；指纹 121e1c71529f；weekly-card.test 新增 2 条断言 |
| U-031 | 已完成 | 2026-12-01 | 全站按钮统一成一套设计语言 | Owner：「今天页一键上传是蓝色按钮，导入摘抄又是白色按钮，根本不统一」。建立三档尺寸×四种层级：小 `.mini-btn`（胶囊）/ 中（横幅 `.ib-go`、任务卡 `.at-acts`、确认卡 `.cc-btns`，12px 圆角）/ 大 `.btn`（14px 圆角整行）；层级 solid（蓝底白字）/ tint（浅蓝底蓝字）/ quiet（透明底细边灰字）/ danger（红字）。色值全部收进 `--btn-*` token（11 个），类里不再写死 `#4D6BFE`。今天页五个板块入口统一 `mini-btn tint`；`.thero .mini-btn` 去掉写死灰底（它把 tint 盖掉了）。合并两套重复实现：`.im-mini`→`.mini-btn`、`.exp-main`→`.btn`。补 `button,input,select,textarea{font-family:inherit}`（横幅「去确认」和任务卡动作键以前用系统默认字体画的）。`.mini-btn.on` 保留为 `.solid` 的兼容别名 | 构建号 `2026-12-01T08:20:00Z`；Worker `4e3a2b28`；指纹 8b169c154752；新增 tests/mobile-buttons.test.mjs 7 条；npm test 277 项全绿 |
| U-030 | 已完成 | 2026-12-01 | 弹窗留白/多余滑动全局整改 | Owner 截图：导入摘抄输入框上下留白过大、只有输入框却能上下滑。根因三条：①`.modal-body` 全局 `white-space:pre-wrap` 把模板标签间的换行缩进渲染成真空行；②textarea `rows=10` 撑高；③`overflow-y:auto`。改动：`.modal-body` 默认改 `white-space:normal`（`pre.modal-body,#resBody`、`.docbody`、`.memo-doc` 各自单带 pre-wrap，`#docRender` 本来就是 normal）；rows 10→5。连带全局排查：新增 `[hidden]{display:none!important}`（`.qs-list{display:flex}` 会盖掉 UA 的 `[hidden]`，候选列表隐藏时仍占 10px 缝）、`.tempty:empty{display:none}` / `.subtle:empty,.quiet:empty{display:none}`（空状态行、空灰字行不留 margin 缝）、`#factFold` 删掉永远空着的 fold-body。顺带修 `#intakeConfirmBtn` 用无定义的 `class="primary"` 导致渲染成系统灰按钮 → 改 `.btn` 蓝底白字。新增 tests/mobile-spacing.test.mjs 6 条并挂进 test 链 | 构建号 `2026-12-01T07:52:00Z`；Worker `278f2b0b`；指纹 f513aac383ee；npm test 270 项全绿 |
| U-018 | 已完成 | 2026-11-30 | iPhone PWA 打断上传后横幅凭空消失 | 生产日志证实相机/相册选择器会杀掉 PWA 页面，`intake/analyze` 根本没发出；15 秒轮询又把本地进度横幅冲掉。修复：`intakeBusy` 期间轮询不覆盖横幅；选择器打开前落 localStorage 标记，页面重载后显示「上次照片没传完」；照片被判重复时明说 | 构建号 `2026-11-30T09:17:55Z`；Worker `148b4718-4031-4d75-a999-f944e7bb343b` |
| U-019 | 已完成 | 2026-11-30 | 查重不再挡住「删掉重拍」 | `createIntake` 查重排除 `discarded` 条目；同内容重传可重建条目 | 同 U-018 部署 |
| U-021 | 已完成 | 2026-11-30 | 确认归档后同月再上传必炸（kit_error） | `appendBlockToDoc` 遇到整篇软删的连续 md 时直接 INSERT 同 path，撞 `documents.path` UNIQUE → 500。修复：先查软删空壳，复活复用同一 doc_id；负向验证测试有效。kit 兜底错误加人话 message + 服务端日志 | 构建号 `2026-11-30T09:36:01Z`；Worker `f8e0eb50-0b75-41d2-b336-c204839c4931` |
| U-020 | 待做 | 2026-11-30 | 重复跳过的照片归为「跳过」而非「失败」 | 照片路径现在把「之前已上传过」按失败提示（计入失败数、可删除重拍）；若要区分「跳过」与「失败」两种计数，需改横幅与状态样式 | 低优先级；现状信息明确可用 |
| U-047 | 进行中 · Batch 1 完成已上线 | 2026-12-02 | +拍照识别换引擎：Xiaomi-OCR-0 融入调研 | Owner：「+按钮拍照后的 OCR 识别完全不可用」。调研结论（`docs/reports/2026-12-02-Xiaomi-OCR-0融入调研.md`）：现用 `@cf/meta/llama-3.2-11b-vision-instruct` 中文 OCR 底子差 + text 模式 max_tokens=2400 截断无检测，是能力错配不是链路坏；Xiaomi-OCR-0（0.8B，Apache-2.0，OmniDocBench v1.6 96.83 / 1B 以下第一）**无任何免费托管 API**（ModelScope SupportApiInference=False、HF 无推理映射、OpenRouter/Workers AI 均无），官方定位仅本地推理（MCP/Demo 硬性校验回环地址）。三方案：A 本机 GGUF（Q4_K_M，8GB 内存实测可行待验证）+ cloudflared 隧道 → 新 provider `xiaomi-ocr-local`；B 硅基流动托管 DeepSeek-OCR/PaddleOCR-VL（provider 与 Key 已就位，待探针验证 model id 与额度）；C Workers AI 换 `llama-4-scout-17b-16e` + 截断检测 + prompt 拆两步（半小时止血）。组合建议 C→B→A 按健康度回退 | **2026-12-02 补：Owner 倾向云端，B 可行性报告已出**（`docs/reports/2026-12-02-B方案云端OCR可行性.md`）：连通性生产实测 200/5.5s、Key 已在位、PaddleOCR-VL-1.5 免费档 94.5% SOTA；推荐主引擎 PaddleOCR-VL-1.5 + DeepSeek-OCR 对照 + food 留 Workers AI。下一步 Batch 1 探针（真 Key 打 OCR 模型），等 Owner 拍板开工 | **2026-12-02 Batch 1 完成并已上线**（版本 `48db5207`）：`src/vision-intake.js` 重写——auto/text 主链 ①PaddleOCR-VL-1.5 → ②DeepSeek-OCR → ③Workers AI 兜底，food 仍直连 binding（OCR 模型不能估热量）；截断用 `completion_tokens ≥ max_tokens` 近似标注；auto 模式摘要/关键词走「本地关键词命中（零调用）→ digest 免费链补一次」两步。新增 `intake/ocr-probe`（真 Key 点对点探针）与 `intake/ocr-config`（配置回读）两条 kit 路由 + `scripts/ocr_probe_live.mjs`。**生产实测（真实中文文字图）**：Paddle 275ms/正文准确（`体检报告/尿酸 420/参考区间 208-428/血糖 5.6`，公式化 `\(\mu\)mol/L`）、DeepSeek-OCR 572ms（grounding 标记剥离正确）、Workers AI 2261ms；表格图 Paddle 278ms 输出三行键值、DeepSeek 855ms 输出竖排；`analyze` 主链命中 Paddle、`fallback:false`。修掉一个真 bug：DeepSeek-OCR 正文在 `<\|ref\|>` 内、坐标在 `<\|det\|>` 内，第一版把 ref 整段删导致 248 字符剥成 0。**待 Batch 2**：iPhone 真机 5 类照片验收、food 档评估升 llama-4-scout、DeepSeek-OCR 数字串分歧提示（接 U-012）、风景照无 `kind:none` 判定（OCR 引擎无分类能力，已在测试里标注为已知行为） |

### 今天页信息架构（2026-12-02 新增）

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| U-046 | 已完成 | 2026-12-02 | 今天页展示层去重：运动→健康、妙想→记录、综合+简报→整理、tstatus→系统健康 | 已上线：`texerciseSec` 降为 `#thealthSec` 内 `.tsub` 一行小注；`tideasSec` 降为 `#trecSec` 内 `.tsub`；`tsynSec` 改名「整理」并内嵌 `#tdigestSec`（`.digest-sub-h` 分隔线降级），显隐由 `syncSynSec()` 按「综合有点 或 简报有条」联合决定；`tstatus` 移入 `#tsysSec` 折叠体。原 id 全保留，`home/four` 锚点与脚本定位不受影响。今天页最终 6 张卡：四句话 / 整理 / 健康 / 记录 / 等你处理 / 系统健康 | 构建号 `2026-12-02T08:24:09Z`；Worker `5a4ae5da-c529-4495-adbd-878fe5c47913`；npm test 284 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok |

| U-048 | 已完成 | 2026-12-02 | 「四句话」改名「今天」并成为信息中心（四句聚合 + 多维综合同卡）；原「整理」卡解散；简报拆回独立卡放今天页最底；综合加 2 天保质期与 2 条生成门槛；四句话第④问锚点从 tsynSec 改为 tdigestSec | Owner 原话：「这个综合不能和四句话这个板块融合吗」「四句话就是综合的信息中心板块」「简报一定要放在最后顺序，不然我要下滑很久」。落地：`tsynSec` 降为 `#tfourSec` 内 `.syn-sub-h` 子块，`tlabel` 四句话→今天；`#tdigestSec` 恢复独立 `<section>` 并移到 `#tsysSec` 之前；`synthesis.js` 新增 `SYNTHESIS_FRESH_DAYS=2` 与 `daysBetween()`，`latestSynthesis` 过期返回 `stale:true` 且 points 为空，`buildDailySynthesis` 门槛从「≥1 条记录」提到「记录+想法 ≥2 条」（`skipped:"too_thin"`）；`SYNTH_SYSTEM` 规则 1 去掉「至少 1 条」与规则 4 的矛盾。新增 `tests/synthesis-freshness.test.mjs` 6 项 | 构建号 `2026-12-02T08:46:18Z`；Worker `c2b90bf9-86b2-49bb-871e-fdcde199abf8`；npm test 285 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok；线上 6 卡顺序 tfourSec→thealthSec→trecSec→tpendingSec→tdigestSec→tsysSec |

| U-049 | 已完成 | 2026-12-02 | 第一张卡改名「一眼」并定型为信息中心：今日天气 → 昨晚系统成果+额度比例+一条建议 → 要我确认/值得关注两句 → 昨晚的整理；四句砍到两句 | Owner 原话：「页面叫今天，第一个板块也叫今天，这好吗？叫综合吧，或者你起个名字」「我希望是个综合信息中心，有今天的信息，比如今日的天气，有昨晚的信息，比如榨干额度干了些什么工作」「不仅要展示数据，还要展示成果，但是要简约」「榨干额度最初我的目的就是，能让我直观的看到，做了些什么，有什么成果，额度被消耗的比例，有什么对免费ai使用提升的建议和空间」。落地：新建 `src/glance.js`（`nightReport` + `weatherToday` + `weatherText`/`airText`），新路由 `GET /m/api/glance`（天气限时 900ms，慢就整行不显示）；`homeFour` 删掉第①②句（我最近怎么样 / 它了解到什么），保留「要我确认什么」「值得关注」，函数名与 `home/four` 路由不变；前端 `#tfourSec` 加 `.tglance` 天气行与夜里行 + `tLoadGlance()`。成果口径：只算 `rows` 产出的任务，`modelscope_spend`（消耗）、`intent_hardening`/`proposal_audit`（自检）不算成果，避免「榨干额度 137 次」把成本当成绩；额度文案带剩余次数。新增 `tests/glance.test.mjs` 9 项 | 构建号 `2026-12-02T09:23:24Z`；Worker `fc3621a9-093d-4d7e-a5eb-e7163c037f4c`；npm test 299 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok；线上 `tlabel">一眼` + 天气行/夜里行均在 |

**今天页的收尾状态（2026-12-03）**：U-044（入口归位 + 设置瘦身）、U-045（六块待处理合一）、U-046（展示层去重）、U-048（信息中心 + 简报归底 + 综合保质期）、U-049（第一张卡定型「一眼」+ 四句砍两句）、U-050（「昨晚 + 额度」合并成可点击的「额度」块）全部上线。
今天页最终 6 张卡：**一眼 / 健康 / 记录 / 等你处理 / 简报 / 系统健康**。
~~四句话第②问「人物 N · 事件 N · 事实 N」是工程指标~~ —— U-049 已删除，本条作废。
判定标准沿用 UI 设计规范 §IA：**读的时候是不是同一件事**（合并）、**每天要不要看**（排序）、**这句话会让用户做什么动作**（删句），不是数据来自哪张表。

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| U-060 | 待做 · 暂缓 | 2026-12-03 | 额度页逐模型行按**紧迫度排序**（快用完的顶到最前） | Owner 2026-12-03 说「先这样不变了」。以后要做：计日有数组内按 `used/limit` 或池子 `pct` 降序（如 Radeon 池只剩 7/10 时排到魔搭前）；组间顺序不变（计日有数在上）。排序只改 capped 数组的 forEach 顺序，`drain.groups` 已带 `pct` 可直接用 | 当前是目录顺序，魔搭永远第一。风险低、纯前端排序，随时可做 |
| U-051 | 待做 · 待讨论 | 2026-12-03 | 「一眼」卡里「今天」这一层还是只有天气能填满 | 步数 / 睡眠 / 记录 / 日历今天全空（数据没到，不是没写代码）：`health_daily` 最新只到 12-02、睡眠 12-02 是 null 而 12-01 是 462 分钟；记录最近一条 11-22；日历/提醒 0 条。要加就按「最近一次同步 + 标日期」口径，或改语义成「已 N 天没记」；备选 A~G 见 `docs/HANDOFF_2026-12-03_一眼板块内容调整.md` §4 | 从 U-050 拆出：U-050 只做「昨晚 + 额度」合并，今天这一层留到下一次跟 Owner 谈。Owner 判据：命名描述用户能干什么、删句答得出「让用户做什么动作」、拿不到就整行不显示不编 |

### 设置界面 UI 调整

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| S-001 | 待做 | 2026-11-29 | **设置界面 UI 调整**（Owner 2026-12-01 明确下一件要做的就是这个） | 完整交接文档已写好：`docs/HANDOFF_2026-12-01_设置界面UI调整.md`——含代码地图、11 个块的现状、按钮规范、7 个已知切入点、验收清单。新窗口直接读这份开工 | 现成切入点：两个「假折叠」（使用说明/一页小抄点了直接弹窗但画着展开箭头）、keyManage 游离、quotaFold 三层嵌套、首屏被密钥占满 |
| S-002 | 已决策 | 2026-11-26 | 设置里的「数据增补」板块已退役 | 不要再复活；入口统一走主页「＋」 | 已在代码和测试中冻结 |
| S-003 | 已决策 | 2026-11-27 | 导出数据板块改成「带走成品 + 折叠分类」 | 保持现状，微信/OCR 等原料不导出 | 已有专项测试 |
| S-004 | 已完成 | 2026-12-01 | 使用说明正文重写（文案层） | Owner 选定「分章详版 + 我起草你改」，已由 **U-033** 落地：V2.0 / 10 章 / 4,300 字，删架构章与接口清单，按当前界面逐章改写。三处已同步：`docs/manual/LifeOS_用户操作手册.md`（权威源）→ `npm run manual` → `push_manual.mjs` 推云端（并改名 `系统说明/使用说明.md`） | 构建号 `2026-12-01T08:45:00Z`；Worker `66378ab5`；详见 U-033 |

### 体检指标

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| H-001 | 待做 | 2026-11-29 | 多年体检趋势综合建议 | 只在被问到时出现，不主动健康轰炸 | 当前已有单年直答与两年对比 |
| H-002 | 已完成 | 2026-11-30 | 体检报告云端视觉识别 | 所有照片（含体检报告）统一走云端；图片用完即丢，不落盘 | 已接到 U-002 / U-011；见已完成区 |

### 其他

| 编号 | 状态 | 日期 | 点 | 下一步 | 备注 |
|---|---|---|---|---|---|
| O-001 | 待做 | 2026-11-29 | 通知推送与顶部横幅联动 | 当前只横幅，不做主动推送；以后如开启需用户明确说 | 用户当前要求「先积累数据，不主动做任何事」 |

---

## 已完成

| 编号 | 完成日期 | 内容 | 部署/版本 |
|---|---|---|---|
| U-059 | 2026-12-03 | 额度界面六项优化（Owner 逐条拍板「好」，第 7 项紧迫度排序暂不动）：①**触屏 hover 失明**——池子口径/折算说明从 `title` 改成可展开行，点「共池」标或剩余数展开（`.dq-limit-hint{grid-column:1/-1}`）；②**魔搭改「余额」**——官方数含 90 天长期魔粒+滚动 24h，不是 250−已用，写「剩余」会被当成算错，改「余额 137」；③**新窗口态**——池子刚重置（已用 0）无平均消耗可折算，显示「新窗口 · 尚无消耗」而非跳回原始单位；④**未动用收起**——限流组今天 0 调用的收成「其余 N 个未动用」一句，点开展开、再点收起；⑤**删额度进度块**——明细页 `dailyDrain` 与额度页逐模型行重复，违反 U-054；⑥**顶部对比 + 删废话**——`dailyOverview` 新增 `model_calls_yesterday`（北京日昨天）+ `as_of`（快照时刻），大数字旁加「昨天 N」（0 不显示）、下方「数据截至 HH:MM」；删「次调用（今天 · 北京时间）」的括号废话。mobile-groups 新增 U-059 断言（含 dailyDrain 不许复活）；手册/USER_GUIDE/UI规范/CHANGELOG/module-map 同步 | 构建号 `2026-12-03T06:34:44Z`；Worker `45dcc0bb-7b4d-4fa2-9bba-d42734158498`；npm test 303 项 fail 0；check-module-duplicates / check-inline-js exit=0；/m/version（cache-buster）回读一致；/health 200；线上抽查 6 项新特性均在、`dailyDrain` 与旧文案无残留 |
| U-058 | 2026-12-03 | 额度行三个反馈：①「剩余 9975 neurons」看不懂——行内改成按本窗口平均单次消耗折算「剩余约 N 次」，真实池子数（上限/已用/剩余 neurons、UTC 重置、北京日口径）进悬浮说明；②双 logo 乱——模型 logo 撤掉，只留品牌 logo，名称写「品牌-模型」（魔搭-Qwen3.8、CF-Llama-3.1）；③ OpenRouter 行只显示「Free」不行——`openrouter/free` 是官方免费路由器（每次自动路由到当前可用 $0 模型），不是模型名，改写「OpenRouter-自动路由」并悬停说明。后端 `groupQuotaPools` 加 `calls`、`plan.models` 加 `window_calls`（池子窗口内成功调用数）支撑折算 | 构建号 `2026-12-03T06:06:36Z`；Worker `520e60f0-e77b-4152-a483-53fb6096ce47`；npm test 302 项 fail 0；check-module-duplicates / check-inline-js exit=0；/m/version（cache-buster）回读一致；/health 200；线上 HTML 抽查 QUOTA_MODEL_NAMES/「剩余约 N 次」折算/「自动路由」/新列宽均在，QUOTA_MODEL_ICONS 无残留 |
| U-057 | 2026-12-03 | 「每日额度」弹窗首屏与逐模型行再排：Owner 要求 196 次调用 / 补缺口两行放最上面、再接两个页签；每行按「魔搭 logo → 魔搭 → 千问 logo → 千问模型名 → 调用次数 → 剩余次数」排；logo 去灰底只留图形；模型名被数字列挤掉要修；「USD 等值」简写成 `$`；查清 9975 是 Workers AI 官方 UTC 日池子 10000 neurons 减已用 25 neurons（1 次调用），而 31 次是北京 0 点起的口径，两个数都对但界面没写单位/窗口；共池小标按 Radeon 红 / Cloudflare 橙做品牌浅底。落地——hero→提醒→页签顺序；行内改 14px 裸图标 + 短名 + 固定 68/6/88px 数字列；`unitText()` 把 USD 等值写成 `$`，共享池悬浮说明写清上限/已用/剩余/UTC 重置窗口/本行北京日口径；`dq-limit-share.radeon/.workersai` 品牌色浅底 | 构建号 `2026-12-03T05:44:10Z`；Worker `5187560b-e00e-4dc4-aa08-3e327bde9c58`；npm test 302 项全绿（fail 0）；check-module-duplicates / check-inline-js exit=0；/m/version（带 cache-buster）回读一致；/health 200；线上 HTML 抽查 hero→提醒→页签→额度→明细顺序、新 grid 列宽、品牌色共池标、口径说明均在，旧 18px 底 / 11.5ch / 16ch / dq-limit-text 无残留 |
| U-056 | 2026-12-03 | 「每日额度」弹窗再整理：Owner 要求「今日已执行/待执行也合并进明细；页签提到上方；删掉『有日额度』；共享池不要单独一行，同池每个模型各报自己的已调用、都报同一个池子剩余；加网站+模型图标；已调用/·/剩余对齐；分类换成对仗好听的名字」。落地——页签置顶；两张任务清单与 `dailyPending` 全部收进明细页；分类改名**计日有数 / 限流无额**；取消 `.dq-limit-pool` 行，共享成员各报 `today_calls_by_model` 的自身次数，剩余统一取 `drain.groups` 的池子剩余并挂「共池」小标；逐模型行加「网站 + 模型」双图标（复用仓库已有 simple-icons，新增 Qwen / Cloudflare 路径，无官方图形的用统一单字母徽标），18px 底 / 12px 图形；行内改 grid，已调用 / · / 剩余三列固定列宽对齐；顺手修 `plan.models` 没带出 `model_prefix`、导致 Workers AI Llama 历史名认领不到调用数的 bug；module-map / 测试 / 手册 / UI 规范 / CHANGELOG 同步 | 构建号 `2026-12-03T03:32:45Z`；Worker `42f9d3bd-64f2-40cc-9a6b-7754d64ed98a`；npm test exit=0（全绿，无失败）；check-module-duplicates / check-inline-js exit=0；/m/version（带 cache-buster）回读 `build` 一致；/health 200 ok；线上 HTML 抽查页签置顶 / 新分类名 / 双图标 / 三列对齐均在 |
| U-054 | 2026-12-03 | 「每日额度」弹窗内容整理：Owner 说「按你的建议先执行，今天已执行/待执行先保留」。落地——四个页签砍到两个：**额度**（默认，逐模型 + 共享池）/ **明细**（夜间产出、最近洞察、额度进度、意图复核、后台批量顺序）；删除重复的模型岗位牌（同一份数据不说两遍）；调模型顺序↑↓/恢复默认/清冷却/「用免费额度跑一轮」收进默认收起的「高级」折叠区防误触；术语统一「已用」→「已调用」。今日总调用数与一眼卡同源 | 构建号 `2026-12-03T03:14:44Z`；Worker `bfdb11f9-cb05-4ac9-b187-f716807e6847`；npm test 326 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version（带 cache-buster）与 /health 回读通过；线上确认两页签与高级折叠区在、`dailyDuty` 已消失 |
| U-055 | 2026-12-03 | **修复**：横屏点「额度」弹窗后今天列位置乱跑。根因是 U-053 给 `#app` 加了 `filter:blur(5px)`——filter 会让 `#app` 成为 fixed 后代的包含块，而横屏 `.tpage` 是 `position:fixed;left:0` 且是 `#app` 后代，于是相对带 `margin-left:340px` 的 `#app` 定位、右跳错位（代码里 `body.posture-wide.set-open #app` 早有同一教训的 `filter:none!important` 规避）。修法：模糊改放在遮罩 `.modal` 自己的 `backdrop-filter` 上——遮罩与 `.tpage` 是兄弟，不动它的定位上下文；`#app` 上的 filter 规则删除 | 构建号 `2026-12-03T02:57:38Z`；Worker `2e26272a-a844-42d4-9540-424fa95046be`；npm test 326 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version（带 cache-buster）与 /health 回读通过；线上确认 `backdrop-filter:blur(5px)` 在、`#app` 的 filter 规则无残留 |
| U-053 | 2026-12-03 | 所有弹窗颜值统一：卡片从玻璃半透明改纯白实色（`--card`、关掉 `backdrop-filter`），遮罩从灰色半透明 `rgba(20,22,28,.35)` 改成极淡 `.06` + 背景 `#app` 高斯模糊（`blur(5px)`、**不缩放**），和首页左滑设置同一套景深但去掉 scale。用一处 MutationObserver 监听 `.modal.on` 与原生 `dialog[open]`，统一挂 `body.modal-open`，覆盖全部 20+ 弹窗开关点；sheet / drawer 的玻璃效果保留不动 | 构建号 `2026-12-03T02:49:38Z`；Worker `d2ff9260-ad6c-409e-92db-b99b7bbb7463`；npm test 326 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version 与 /health 回读通过（首次撞 CDN 缓存，加 cache-buster 复查一致）；线上 HTML 抽查纯白卡片 / 模糊不缩放 / 极淡遮罩三条都在 |
| U-052 | 2026-12-03 | U-050 的额度口径重做——Owner 质疑「54% 准不准」，查证发现：分子 135 来自 `lifeos_daily_job`（只算夜间台账），分母 250 是写死常量且官方余额含长期魔粒（今天起点 333），「还剩 115 次」是 `250−135` 硬减出来的——踩了 `free-quota.js` 自己写的「别拿 250-已用 去校验剩余」。**结论：各家额度单位不通约（次 / neurons / USD 点），凑一个百分比是假账**，砍掉百分比与圆环。一眼卡改「今天已调用 N 次 + 产出」（N 来自 `lifeos_ai_usage` 北京 0 点起，与弹窗顶部同源，新增 `todayModelCalls()`）；弹窗新增「模型额度」页签：每模型一行「已调用 N 次」，有日额度的报剩余（魔搭官方余额 / OpenRouter 官方 / 其余 limit−used），Workers AI 三个与 Radeon 两个共享池单独一行报整组已用/剩余（`d.drain.groups`），不限额组只写已调用不写剩余；设置 `quotaEntry` 删除（SET_ORDER 7→6，唯一入口＝一眼卡点击）；module-map 改 `quotaModal` | 构建号 `2026-12-03T02:37:28Z`；Worker `c37f7e79-7007-4993-82db-765ff998e024`；npm test 325 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok；线上抽查 `quotaEntry` 已消失、`data-tab="limits"` 与 `dqCappedList` 在 |
| U-050 | 2026-12-03 | 「一眼」卡「昨晚 + 额度」合并叫「额度」：先总量榨干百分比、再产出内容；整行可点，一步到位开现有每日额度弹窗（U-038）；那条「N 天没产出」的建议从卡面搬进弹窗顶部（拿不到就整块收起）。删除 `tglanceNight`/`tglanceNightV`/`tglanceTip`，新增 `tglanceQuota`/`tglanceQuotaPct`/`tglanceQuotaOut`/`dqGlanceTipBox`；U-044~U-049 改动已由 Owner 确认提交 `ec6d64a`（21 文件，含 `src/glance.js`） | 构建号 `2026-12-03T01:47:34Z`；Worker `c5a4af1a-b3dd-45e5-a797-d71ca5feb79c`；npm test 325 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok；线上 HTML 抽查 `tglanceQuota` / `dqGlanceTipBox` 均在 |
| U-049 | 2026-12-02 | 第一张卡「一眼」：天气 + 昨晚汇报（成果/额度比例/剩余/一条建议）+ 两句导航 + 昨晚的整理；四句砍两句；新建 `src/glance.js` 与 `/m/api/glance` | 构建号 `2026-12-02T09:23:24Z`；Worker `fc3621a9-093d-4d7e-a5eb-e7163c037f4c`；npm test 299 项全绿；/m/version 与 /health 回读通过 |
| U-048 | 2026-12-02 | 「四句话」改名「今天」成为信息中心（四句聚合 + 多维综合同卡）；「整理」卡解散；简报独立成卡放今天页最底；综合加 2 天保质期 + 2 条生成门槛，不再把原话复述成结论；四句话第④问锚点改指简报卡；module-map / 测试 / 手册 / USER_GUIDE / UI 规范 / CHANGELOG 同步 | 构建号 `2026-12-02T08:46:18Z`；Worker `c2b90bf9-86b2-49bb-871e-fdcde199abf8`；npm test 285 项全绿；/m/version 与 /health 回读通过 |
| U-046 | 2026-12-02 | 今天页展示层去重：运动→健康（`.tsub` 一行）、妙想→记录（`.tsub`）、综合改名「整理」并内嵌简报（`syncSynSec` 联合显隐）、`tstatus` 进系统健康折叠体；原 id 全保留；module-map / 测试 / 手册 / USER_GUIDE / UI 规范 / CHANGELOG 同步 | 构建号 `2026-12-02T08:24:09Z`；Worker `5a4ae5da-c529-4495-adbd-878fe5c47913`；npm test 284 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok |
| U-045 | 2026-12-02 | 今天页六块待处理合成一张「等你处理」卡：内部要拍板（确认 / 确认事件 / 决策）、要回答（想问 / 几件事）、要做（待办）；保留原 id 作 home/four 锚点，分组空则收起；总数徽标只算待处理项；module-map / 测试 / 手册 / UI 规范 / CHANGELOG 同步 | 构建号 `2026-12-02T07:57:41Z`；Worker `9d12ee03-0f53-4bec-b80a-16ff249ba50d`；npm test 283 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok |
| U-044 | 2026-12-02 | 信息架构调整：设置瘦到 7 项；历程曲线进健康卡二级折叠、回忆录查漏入口进几件事仍弹窗、多维联动进确认事件二级折叠；宿主板块常显保证入口可达；FOLD_LOADERS 扩展绑定今天页两处折叠；module-map / 测试 / 手册 / UI 规范 / CHANGELOG 同步 | 构建号 `2026-12-02T07:38:55Z`；Worker `8d342041-d635-4ea1-9231-7324369d2ebc`；npm test 282 项全绿；check-module-duplicates / check-inline-js exit=0；/m/version build 回读一致；/health 200 ok |
| U-000 | 2026-11-29 | +功能主体：相机/照片/文件三项菜单、本地 OCR、原图不保存、顶部全局横幅、手动细分确认、连续 md 归档、体检报告确认后抽指标、导出白名单 | Worker `b9dedaaf-3bd0-4628-bf62-74cccef11c08`；构建号 `2026-11-29T09:45:00Z`；迁移 0057 已应用 |
| U-006 | 2026-11-29 | 确认弹窗显示 OCR 正文预览，去掉大块空白和注释性文字 | Worker `14deae39-d083-4e6b-afb9-bdc5473d9b70`；构建号 `2026-11-29T03:18:39Z` |
| U-002 | 2026-11-30 | 云端视觉 provider：Workers AI `moondream3.1-9B-A2B`，图片用完即丢、不写任何存储 | Worker `23272923-3dbb-48c6-bba0-07068da77e65`；构建号 `2026-11-30T06:03:41Z` |
| U-008 | 2026-11-30 | 本地识图自检（字数/乱码/断句/中文占比/指标数字），不达标才自动转 C | 同上 |
| U-009 | 2026-11-30 | 饭菜照片识别食材+份量+做法，热量按区间落 md，标注估算、可一键改 | 同上 |
| H-002 | 2026-11-30 | 体检报告自检不到指标数字时自动走云端视觉兜底 | 同上 |
| U-010 | 2026-11-30 | 处理完给一句话反馈（识别结果 + 路径）；确认弹窗改类型成食物时弹出重新识别并按食物重跑；原图内存暂存到确认后清除 | Worker `6ccf4a06-7a78-44f8-a180-f8fb0a457310`；构建号 `2026-11-30T06:12:34Z` |
| U-011 | 2026-11-30 | 相机/照片统一走云端视觉识别；原图只在内存里暂存到确认归档后清除；顺手删除本地 OCR 死代码并收紧 CSP | Worker `7e61fe91-cedb-4502-8ffd-e40d62b12adb`；构建号 `2026-11-30T06:49:12Z`；迁移 0058 已应用 |
| U-012 | 2026-11-30 | 确认弹窗先回读识别正文，问「内容准确吗」，点「我要改」就地修正并标注「已人工修正」 | 同上 |
| U-013 | 2026-11-30 | 对话记一句与拍照随手记合并到 `本地库/随手记/随手记.md`；摘要 + 自由关键词写进 md 块头；导出白名单新增「随手记」 | 同上 |
| U-016 | 2026-11-30 | 确认弹窗重做：卡片紧凑、正文优先、右上角删除；新增 `intake/discard` 只摘待确认 md 块并标 discarded，已归档项不动；失败项也能进弹窗删除重拍 | 构建号 `2026-11-30T07:17:27Z` |
| U-017 | 2026-11-30 | 云端识别失败根因修复：Moondream 绑定返回空对象，切到 Llama 3.2 Vision，兼容对象 JSON 返回，错误提示按内容/繁忙/不可用分流 | 构建号 `2026-11-30T07:38:19Z`；真实图片调用验证通过 |
| F-001 | 2026-11-27 | 体检指标直答、自动归类、小抄候选默认生效 | 见 CHANGELOG |
| F-002 | 2026-11-26 | 导出成品化、D1 额度优化、下载确认 | 见 CHANGELOG |
