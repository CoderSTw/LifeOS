# LifeOS UI 调整 · 新窗口交接指南

> 给接手 UI 调整的 Agent / 我自己的下一个窗口。读完这份就能直接动手，不用翻历史对话。
> 整理时间：2026-11-25 15:15。生产版本：`56f30192`。

---

## 0. 三十秒上手

- 工程：`C:\Users\13071\Documents\LifeOS-Cloud`
- **UI 只有一个主文件**：`src/mobile-page.js`（7430 行，HTML/CSS/JS 全内联）。改 UI 基本只动它。
- 页面在 Worker 里以 `MOBILE_HTML` 字符串导出（第 54 行 `export const MOBILE_HTML = String.raw\`<!doctype html>...`），所以**改的是 JS 模板字符串里的 HTML/CSS**，不是独立 .html 文件。
- 生产域名：`https://lifeos.wangleidejia.asia`（ Owner 访问通常是 `/m` 之类路径；根路径 `/` 强制横屏）。
- 部署：见第 6 节。**不要只改代码不部署**——用户看的是生产。
- 用户习惯：中文沟通；要求"先做一版"，看效果后再微调；规格要严格对齐参照物；成果要浏览器实测过再报。

---

## 1. 最重要的心智模型：两种"姿态"（posture）

页面启动脚本（约 1320 行）根据环境给 `<body>` 加**恰好一个** class，两套布局完全不同：

| 姿态 | 触发条件 | 布局 |
|---|---|---|
| `posture-wide`（横屏/外屏） | 路径是 `/` 或 `/index.html`，或 `w>=700 && w>h` | 左侧固定「今天」列 + 右侧对话列；操作按钮是**左上角胶囊** `.wide-today`；右侧 rail 圆钮整条隐藏（`body.posture-wide .rail > .rail-btn{display:none}`，但 `.rail` 容器本身要留着给运动弧面板用） |
| `posture-cover`（竖屏/手机） | 其余情况 | 单列 + 右下角一排**圆钮** `.rail-btn`（在 `.rail` 里，row-reverse 排列）；今天页是覆盖式抽屉 |

**任何新按钮都要同时考虑两种姿态**，这是这个工程 UI 的第一原则。用户原话："横屏展开时的按钮就放在运动右侧，跟运动规格一样；竖屏放刷新旁边，跟刷新规格一致。"

### 竖屏 rail 圆钮（`.rail-btn`，约 952 / 1286 行定义）
- 容器 `.rail`：`body.posture-cover .rail{...}`（416 行）—— `row-reverse` + `order` 控制视觉顺序。
- **视觉左→右 = order 大到小**：当前 `btnTasks:4 / btnRefresh:3 / btnExercise:2 / btnToday:1`（423-426 行），即 任务 / 刷新 / 运动 / 今天。
- 想加新圆钮：写 `<button id="xxx" class="rail-btn">` 放进 `.rail`，给它 `body.posture-cover #xxx{order:N}`（N 越大越靠左），并补进三处联动规则：非 cover 隐藏（385 行）、`ex-open` 模糊（450 行）、`today-open` 淡出（455 行）。

### 横屏胶囊（`.wide-today`，522 行定义）
- 默认 `left:12px`，靠内联 `style="left:Npx"` 错开。
- 当前：`#wideSess` 默认 12px（记录）、`#wideExercise` 92px（运动）、`#wideTasks` 168px（任务）。
- 想加胶囊：写 `<button id="xxx" class="wide-today" style="left:Npx">`，`body.posture-wide .wide-today{display:inline-flex}`（529 行）自动显示；非 wide 下 `.wide-today{display:none}` 自动隐藏。
- 相邻胶囊间距约 76px（92→168），文字两字 + 14px 图标 + padding。

---

## 2. 关键文件导航（7430 行怎么找东西）

用 grep 直接定位，别从头翻：

```
# CSS
grep -nE "\.rail-btn\{|\.wide-today\{|body\.posture-cover|body\.posture-wide" src/mobile-page.js

# HTML 骨架
grep -nE "<div class=\"main-col\"|<button id=\"wide|<aside id=|<main id=\"chat\"|<section id=\"tpage\"|<div class=\"rail\"|<div class=\"dock\"" src/mobile-page.js

# JS 函数
grep -nE "function openDrawer|function closeDrawers|function openTasksDrawer|function loadTasks|function setTaskTab|function renderTasks|function arcToggleFn" src/mobile-page.js
```

当前锚点（改动后会漂移，重新 grep）：
- 54 行：`MOBILE_HTML` 起点
- 382/416/487 行：`.rail` 三种姿态定义
- 423-426：竖屏圆钮 order
- 449/451/455：模糊/淡出联动
- 522/529：`.wide-today`
- 952/1286：`.rail-btn` 两处定义（玻璃质感在 1286 那段）
- 1327-1342：横屏胶囊 HTML
- 1342-1373：对话区 + dock（输入框、AI 详答/回忆开关）
- 1374-1548：「今天」页 `tpage`（四句话/健康/记录/运动/待办/确认/决策/几件事/确认事件/妙想/简报/系统健康）
- 1549-1600：竖屏 `.rail` + 运动弧 `exPanel`
- 1752/1764/1773：三个抽屉 `taskDrawer` / `sessDrawer` / `setDrawer`
- 2170 `openDrawer` / 2181 `closeDrawers` / 2212 `openTasksDrawer`
- 3520 `renderTasks` / 3638 `setTaskTab` / 3652 `loadTasks`
- 5426 `arcToggleFn`（运动弧开合）

---

## 3. ⚠️ 最大的坑：ID 级全局隐藏规则

**2026-11-25 血的教训**（浏览器实测才发现，静态测试看不出来）：

历史上有条 `#btnTasks{display:none}`（第 117 行，2026-11-14 删顶栏按钮时留下的）。ID 选择器优先级压过 `.rail-btn` 类，导致新加的竖屏任务按钮一直 `display:none`，而代码审查和静态测试都误以为没问题。

**规矩**：
1. 加任何新按钮前，先 `grep -n '#新ID' src/mobile-page.js`，确认没有遗留的 ID 级 `display:none`。
2. 隐藏规则一律写成姿态限定的形式，如 `body:not(.posture-cover) #xxx{display:none}`，不要写裸 `#xxx{display:none}`。
3. `tests/task-button.test.mjs` 里有防回归断言（独立 ID 级隐藏规则会被检出），照它的模式给新按钮加测试。

---

## 4. 必做的浏览器实测（不要省）

静态契约测试只能证明"代码写对了"，证明不了"屏幕上看得见"。加按钮/改布局后，用无头 Chrome 读**计算样式和真实坐标**：

```bash
# 1. 下载生产页面，注入探针（在 </body> 前插一段脚本，load 后读 getComputedStyle + getBoundingClientRect 写进 <pre id="probe">）

# 2. 跑探针（Git Bash 里用 Windows 绝对路径）
"/c/Program Files/Google/Chrome/Application/chrome.exe" \
  --headless=new --disable-gpu --no-sandbox --window-size=390,844 \
  --virtual-time-budget=3000 --dump-dom \
  "file:///C:/.../page-probe.html" 2>/dev/null | grep -o '<pre id="probe"[^>]*>[^<]*</pre>'

# 3. 横屏直接截图（window-size=1280,720），能看到左上角胶囊排列
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu \
  --no-sandbox --hide-scrollbars --window-size=1280,720 \
  --screenshot=C:/.../landscape.png --virtual-time-budget=2500 "https://lifeos.wangleidejia.asia/"
```

Chrome 路径：`/c/Program Files/Google/Chrome/Application/chrome.exe`。
注意：`--dump-dom` 里的 file 路径要用 `file:///C:/...` 形式；日志里的 ERROR（OS integration）可忽略。

实测基线（改动前，别当成当前值）：竖屏 `btnTasks x=289 / btnRefresh 342 / btnExercise 395 / btnToday 448`，y 均 586。横屏截图显示「记录 / 运动 / 任务」三胶囊。

**为什么不用 Playwright**：工程没装，也不该为验证新装依赖（成本约束）。无头 Chrome 命令行足够，不花钱。

---

## 5. 测试与迭代闭环

```bash
cd "C:/Users/13071/Documents/LifeOS-Cloud"
node tests/task-button.test.mjs     # 单跑按钮契约，秒级反馈
npm test                             # 全量，当前 138 pass / 0 fail
npx wrangler deploy --config wrangler.production.jsonc   # 部署
```

UI 相关测试文件（改 UI 时重点看）：
- `tests/task-button.test.mjs` — 常驻任务按钮契约（我新加的，含防 ID 隐藏坑断言）
- `tests/mobile-groups.test.mjs` — 设置抽屉写死结构回归（注意：里面有条旧断言曾被新需求反转过，见第 3 节同类问题）
- `tests/agent-ui.test.mjs` — Agent 任务页签契约
- `tests/exercise.test.mjs` — 今天页运动条（旧断言曾因 UI 演进而失效）
- `tests/home-four.test.mjs` — 首页四问
- `tests/confirm-card-ui.test.mjs` — 确认卡

**改 UI 可能碰坏旧断言**：历史有多条"某元素必须不存在/必须存在"的静态断言，UI 一变就可能红。红了大概率是断言过时而非功能坏，但要逐条判断，不能无脑改断言——先确认新 UI 是不是真的符合用户意图。

---

## 6. 部署与生产核对

```bash
npx wrangler deploy --config wrangler.production.jsonc
# 期望输出：Uploaded lifeos-mvp + 触发器全绿：
#   custom domain / schedule */10 * * * * / queue producer+consumer / 2 workflow

npx wrangler deployments list --name lifeos-mvp --config wrangler.production.jsonc  # 看最新 Version ID
curl -s https://lifeos.wangleidejia.asia/ | grep -o 'id="新按钮ID"'   # 确认生产 HTML 含新元素
```

- 登录状态：wrangler 已用 OAuth 登录（w13071238644@gmail.com），不用重新登录。
- **回滚**：部署记录里有历史 Version ID，必要时用 `wrangler rollback` 到上一个稳定版本（当前上一个稳定是 `97db0953`，再前 `4035fa6d`）。
- 迁移命令注意：`--file` 方式在此环境报 403/10000，一律用逐条 `--command`（历史踩坑）。

---

## 7. 现任 UI 结构速览（回答用户"分几个板块"用）

6 大板块：① 对话与记录 ② 今天（每日首页，12 个分区） ③ 任务队列（五页签抽屉） ④ 档案与数据 ⑤ 事实与洞察 ⑥ 系统与接入。
完整功能说明见 `docs/USER_GUIDE.md`，已与当前实现对齐。

抽屉三个：
- `taskDrawer`（右侧滑入，五页签：待确认/确认中心/待完成/已完成/Agent 任务）
- `sessDrawer`（左侧滑入，对话记录，左缘右滑手势）
- `setDrawer`（`.left`，设置，右缘左滑手势；横屏下改右侧滑入以免盖住常驻今天列）

手势：设置 = 右缘左滑（外屏）/ 左缘右滑（竖屏宽）；对话记录 = 固定左缘右滑。

---

## 8. 硬约束（全程有效，不可违反）

1. **成本**：不新增付费服务、不扩大 DeepSeek 预算、免费优先。验证用无头 Chrome 本地跑，不装新依赖、不调付费 API。
2. **数据安全**：原始只追加；重要操作需确认；只产出候选不自动转正；密钥不落代码/日志/Git/报告。
3. **不虚标**：不把"代码写完"当"功能完成"，不把"部署成功"当"系统可用"。UI 改动必须有浏览器实测证据（计算样式/截图）再报完成。
4. **阻塞不阻断**：某项卡住要记录原因并继续，不要停下来等。
5. **Owner 人工项**（不要代劳、不要标完成）：P0-2 Access 保护网关、P1-3 iPhone 真机收通知、手机密钥真实全链验证、文档表双轨迁移。

---

## 9. 最近一次改动的完整上下文（2026-11-25 任务按钮）

用户要求：竖屏在刷新旁加常驻任务按钮（跟刷新规格一致）；横屏在运动右侧加（跟运动规格一样）。
完成内容：
- 竖屏 `#btnTasks`（`.rail-btn`，清单图标，order:4），横屏 `#wideTasks`（`.wide-today`，left:168px）。
- 两者都绑 `openTasksDrawer()` → `closeDrawers() + openDrawer(taskDrawer) + loadTasks()`。
- 删掉遗留 ID 级隐藏规则（第 3 节）。
- 新增 `tests/task-button.test.mjs`（5 条）；修正 `tests/mobile-groups.test.mjs` 过时断言。
- 生产 `56f30192`，浏览器实测通过。
详见 `docs/reports/2026-11-25-全盘审计与瘦身收尾报告.md`。

**用户可能的后续微调方向**：竖屏按钮左右位置（当前任务在最左）、横屏 left 值（当前 168px）、是否加角标显示待确认数。改动都很小，照第 1/3/4 节流程走即可。

---

## 10. 开工前 checklist

- [ ] 读第 1 节（两种姿态）——这是最容易搞错的地方
- [ ] `grep` 确认目标 ID 没有遗留 ID 级 `display:none`（第 3 节）
- [ ] 想清楚两种姿态下按钮分别在哪、规格对齐谁
- [ ] 改代码 → 单跑契约测试 → `npm test` → 部署
- [ ] 浏览器实测（计算样式探针 + 横屏截图），确认"看得见、位置对"
- [ ] 更新 `docs/USER_GUIDE.md` 和工作日志
- [ ] 报完成时给出生产版本 ID 和实测证据，不虚标
