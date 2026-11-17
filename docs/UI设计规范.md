# LifeOS UI 设计规范

版本 **v1.0**（2026-11-17 定稿，Owner 当面确认）。适用对象：`/m` 手机端（`src/mobile-page.js` 单页 App）。
本规范是**材质层与控件层**的规矩；文字排版的 10 条老规矩见 `docs/SYSTEM_STATUS.md` §6.21（2026-11-04），两者冲突以本文为准。

## 0. 基准

| 基准 | 取什么 |
|---|---|
| 设计准则 | **iOS 27 + Apple HIG「Materials」**（2025-09-09 修订版）与 WWDC26 对 Liquid Glass 的年度调整 |
| 浏览器能力 | **iOS Safari 27（WebKit）实际支持的**，不支持的一律不写进依赖 |
| 目标设备 | iPhone 竖屏（posture-cover）、**iPhone Duo 外屏**（实测视口约 390×520）、≥700px 宽屏（posture-wide / 常驻设置栏） |

参照来源：Apple HIG Materials、Apple「Liquid Glass」技术概览、MacRumors 对 WWDC26 Liquid Glass 调整的报道、MDN browser-compat-data（下文版本号均取自 BCD 实测条目）。

## 1. 玻璃（Liquid Glass）用在哪、不用在哪

HIG 原文规定：**"Don't use Liquid Glass in the content layer."** 玻璃属于**功能层**——浮在内容之上、承载导航与操作的层。内容层用实色或标准材质。落到本 App：

- **该上玻璃**：底部输入条 `.dock/.composer`、右下浮层 `.rail` 三键、`.modal-card`、`.sheet`、`.drawer`、`.ltoast`、菜单与 popover、今天页顶部悬浮条。
- **不该上玻璃**：档案卡、事件行、聊天气泡正文、小抄卡、任何承载长文本的内容块（保持 `--card` 实色）。
- **例外**：内容层里的瞬时交互控件（滑杆、开关）在被按下的瞬间可以变玻璃——这是 HIG 明确允许的。
- 用量克制：一屏同时存在的玻璃层不超过「dock + rail + 一个浮层」，避免到处透明导致主次消失。

### 1.1 标准配方（regular 变体）

```css
.glass{
  background: color-mix(in srgb, var(--card) 72%, transparent); /* 不透明度不低于 72% */
  -webkit-backdrop-filter: saturate(180%) blur(22px);
  backdrop-filter: saturate(180%) blur(22px);
  /* iOS 27 的三件事：扩散 + 暗化内缘 + 上沿高光 */
  box-shadow: inset 0 1px 0 rgba(255,255,255,.55),
              inset 0 -.5px 0 rgba(20,22,28,.06),
              0 10px 30px rgba(20,22,28,.10);
}
@media (prefers-contrast: more){ .glass{ background: var(--card); -webkit-backdrop-filter:none; backdrop-filter:none } }
```

- 玻璃上的文字一律用 `--ink` 全对比度、≥13px（对应 HIG 的 vibrant label 要求）；次级文字在玻璃上至少 `--ink2`。
- `clear`（高透）变体只在背景是照片/视频时用；本 App 目前没有这种场景，**默认全部 regular**。
- 玻璃层与内容之间留 ≥8px 外边距、圆角 ≥14px，保持"浮着"的语义。

### 1.2 无障碍兜底（重要）

- iOS 的「降低透明度」设置**网页读不到**：`prefers-reduced-transparency` 在 Safari/iOS 均为不支持（BCD：false）。所以玻璃的可读性必须由配方自己保证（底色 ≥72% 不透明 + 内描边 + 文字全对比），不能指望系统替我们兜底。
- 能读的三条一律跟随：`prefers-color-scheme`（iOS 13）、`prefers-contrast`（iOS 14.5）、`prefers-reduced-motion`（iOS 10.3）。
- 网页拿不到原生触感（`navigator.vibrate` 在 iOS 不支持）→ 反馈一律用 `--spring-*` 的 `linear()` 弹簧曲线（§6.21 第 9 条）。

## 2. 控件优先级：原生能用就用原生

判定顺序：**原生控件 → 原生控件 + CSS 装饰 → 自写组件**。自写弹层只在原生确实做不到时才允许。

| 需求 | 用什么 | iOS Safari |
|---|---|---|
| 更多操作 /「⋯」菜单 | `popover` + `popovertarget`，配 CSS 锚定位 `position-anchor`/`position-try` | 属性 17、API 18.3、anchor **27** |
| 选项类下拉（分类、筛选） | 原生 `<select>` + `appearance: base-select` + `::picker(select)` 装饰 | **27** |
| 详情/确认/危险动作弹层 | 原生 `<dialog>` + `showModal()`，`::backdrop` 上做暗化 | 15.4 |
| 日期、时间 | `<input type="date">`/`datetime-local`（系统滚轮），必要时 `showPicker()` 唤起 | 滚轮一直支持、`showPicker` 16 |
| 文件/拍照 | `<input type="file" accept capture>` | 一直支持 |
| 分享 | `navigator.share` | 12.2 |
| 开关 | 原生 `<input type="checkbox">` + 自绘样式。**不要写 `appearance: switch`**——BCD 的 `appearance` 取值里没有 `switch`，不是标准 | — |
| 折叠展开 | 维持 §6.21 第 7 条的 `div.fold + grid 0fr→1fr`。**不能回退原生 `<details>`**：`interpolate-size` 在 iOS 不支持（Safari 仅 preview），原生 details 平滑展开做不到 | — |
| 悬停意图预加载（interest-target） | 不依赖 | Safari 不支持 |

现存违规项（首页）：6 处 `window.alert/confirm/prompt`、9 个自写 `.modal`、2 个 `.sheet`、2 个 `.drawer`、放射菜单 `.ex-panel`、`#diagBox` —— 逐条按上表迁移，危险动作的 `confirm` 可保留（系统对话框本身就是原生）。

## 3. 布局与安全区

- 顶部必须吃安全区：`--safe-t: env(safe-area-inset-top, 0px)`，作用于 `.today`、`.main-col`、`.tpage-scroll`、浮层顶部。现状只在 `min-width:600px` 补 44/54px，**普通 iPhone 宽度（含添加到主屏的 standalone 模式）没有补偿**，刘海/灵动岛会压住首行。
- **Duo 外屏**（视口约 390×520）：dock 74px + rail 44px 已吃掉 118px，首屏净高只剩约 396px。规矩：外屏首屏只放「今日一句 + 输入框」，其余入口进「⋯」菜单；今天页在外屏不再叠第二层浮层。
- 宽屏（≥700px）：设置栏常驻左侧 300px、内容限宽 760px，字号按断点上调一档。
- 内容滚到浮层下面时，浮层要变实（对应 iOS 27「内容滚过悬浮栏时统一给出 toolbar 底衬」）。已上线实现：监听 `#chat` 的 scroll 给 `.dock/.tabbar` 加 `.scrolled`（元素滚动容器 + 命名 scroll-timeline 在跨层元素上不可靠，故用监听；成本一次 class 切换）。

## 4. 验收清单（每轮界面改动都要过）

1. `node scripts/check-inline-js.mjs`（内联脚本可编译 + 关键标记在场）——HTTP 200 不算验证。
2. 三种视口各截一次图：390×844、**390×520（Duo 外屏）**、≥700px 宽屏。
3. 浅色/深色、`prefers-contrast: more` 下玻璃仍可读（对比度抽查：正文 ≥4.5:1）。
4. 每个新交互控件先问一遍：原生能不能做？原生能做却自写的，退回原生。
5. 改动上线后回读线上 `lifeos-build` 与关键标记，确认是自己的版本。

## 4.1 已知坑（改首页前必读）

- `.ex-panel` 是 `position:fixed` 的整屏透明容器，运动放射菜单靠它摆坐标 —— **不能给它加玻璃底**，否则一开运动整屏铺白板。
- tab 栏模式下 `.rail-btn` 只能用 `visibility:hidden` 保留坐标锚点，用 `display:none` 会让弧线锚点塌到 (0,0)、菜单飞出屏幕。
- `document` 上的「点外面关闭」逻辑要同时认 `#btnExercise` 和 `#tabExercise`，否则 tab 转发点击会被自己立刻关掉。
- `.modal-body` 全局 `white-space:pre-wrap`：块之间的换行符会各渲染成约 23px 真空行，弹窗内必须覆盖成 `normal`。

## 5. 变更记录

- **v1.0（2026-11-17）**：首次定稿。基准 iOS 27 + HIG Materials；玻璃限定功能层并给出配方；控件"原生优先"清单与 BCD 实测支持版本；安全区与 Duo 外屏规矩；验收清单。
