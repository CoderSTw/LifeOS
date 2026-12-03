# LifeOS 设置界面 UI 调整 · 交接文档

> 交接日期：2026-12-01
> 接手任务：**只做一件事——调整 LifeOS 手机端「设置」界面的 UI。** 其它功能一律不动。
> 本文档自包含：新窗口读完这一份就能开工，不需要再问背景。

---

## 0. 先看这一句

设置界面在 `src/mobile-page.js` 里的 `#setDrawer`（约 2069 行起），是一个从左侧推入的抽屉，里面是 11 个可折叠块 + 1 个游离按钮 + 底部状态行。要改的就是这一块的外观、层级、间距、文案密度和交互语义。**不改任何后端接口、不改数据流。**

---

## 1. 仓库与铁律（违反会翻车）

| 项 | 值 |
|---|---|
| 仓库 | `C:/Users/13071/Documents/LifeOS-Cloud` |
| 生产域名 | `https://lifeos.wangleidejia.asia`（`workers.dev` 直连读不到内容） |
| 部署 | `npx wrangler deploy -c wrangler.production.jsonc` |
| 当前构建号 | `MOBILE_BUILD = "2026-12-01T08:20:00Z"`（`src/mobile-page.js` 第 52 行附近） |

**必须遵守的流程（AGENTS.md 里的铁律）：**

1. 动手前读 `AGENTS.md` 和 `docs/BACKLOG.md`——BACKLOG 是唯一事实源，里面记着已经做过的决定，别把别人否掉的方案又提一遍。
2. 任何 UI 改动**必须 bump `MOBILE_BUILD`**，否则手机上的旧页面不会自愈换新。
3. `npm test` 全绿（当前 **277 项**）才允许部署。
4. 改了 `docs/CHANGELOG.md` 之后**必须跑 `npm run changelog`** 重建指纹，否则 `manual-check` 会挂（它在 test 链里）。当前指纹 `8b169c154752`。
5. 部署后回读 `https://lifeos.wangleidejia.asia/m/version`（应等于新构建号）和 `/health`（应 `status:ok`）。
6. 收工前更新 `docs/BACKLOG.md`（新编号 U-0xx）与工作区 `MEMORY.md`。

**已知的环境坑（省你半小时）：**

- `wrangler deploy` 偶发 `fetch failed` 或 `auth token expired`：等 20–45 秒重试即可，连试三次都失败再查网络。
- `curl` 抓 `/m` 或 `/m/version` 偶发返回 0 字节：是网络抖动，重抓，不要误判成部署失败。
- `npm test` 的真实退出码必须重定向到文件再看，管道会让 `$?` 变成 `tail` 的退出码。

---

## 2. 设置界面代码地图

| 关注点 | 位置（`src/mobile-page.js`） |
|---|---|
| 抽屉 DOM | `#setDrawer`，约 **2069–2219 行** |
| 打开入口 | `#wideSet`（今天页右上角齿轮图标，1677 行）→ `openDrawer(setDrawer)`（2437 行） |
| 关闭 | `#setClose`（2461 行） |
| **块的顺序** | `SET_ORDER` + `arrangeSettings()`，约 **6748–6756 行**。DOM 里写的顺序不算数，这个数组说了算 |
| 折叠交互 | `#setDrawer .fold` 统一监听，约 **5636–5652 行**；懒加载表 `FOLD_LOADERS` 在其上方 |
| 抽屉样式 | `.drawer` / `.drawer.left`（447、475 行）、`.drawer-h`、`.drawer-body` |
| 折叠样式 | `.fold` / `.fold-h`（约 829 行）、`.caret`、`.fold-body` / `.fold-inner`（约 1108、1370 行，有三处重复定义，**最后一处生效**） |
| 底部状态行 | `.set-foot`（875 行），`#conn` + `#verLine` |
| 抽屉形态 | 推入式：`body.set-open`（不是覆盖层），左缘右滑可开（手势在 2636 行附近） |

---

## 3. 现有结构（按实际显示顺序）

| # | id | 标题 | 内容 | 展开方式 |
|---|---|---|---|---|
| 1 | `keyFold` | 访问密钥 | 密钥输入框 + 「保存并连接」(`.btn`) + 复制/清除(`.link`) + 状态 | **默认展开** |
| — | `keyManage` | 🔑 管理访问密钥 | 游离的 `.link` 按钮，不在折叠块里 | — |
| 2 | `guideFold` | 使用说明 | 内容在独立弹窗 `#guideModal` | **点击直接弹窗，不展开** |
| 3 | `pushFold` | 通知推送 | 状态行 + 开启(`.mini-btn on`) + 关闭(`.mini-btn`) + 发测试(`.link`) + iPhone 限制说明 | 折叠，懒加载 |
| 4 | `archiveFold` | 档案库 | `#archiveTree` 目录树 | 折叠，懒加载 |
| 5 | `exportFold` | 导出数据 | 「带走成品」块 + `.btn` 下载 + 内嵌二级折叠「只要某一类」 | 折叠，懒加载 |
| 6 | `quotaFold` | 每日额度 | **最重的一块**：大数字 hero + 模型岗位牌 + 二级折叠「调度细节」+ 等你处理 + 二级折叠「更多」 | 折叠，懒加载 |
| 7 | `recallFold` | 回忆录查漏补缺 | 统计行 + 阶段×维度覆盖矩阵 + 待回答的查漏问题 | 折叠，懒加载 |
| 8 | `lifeCurveFold` | 历程曲线 | 钱与工作曲线 + 关系亲疏曲线 + 下钻区 | 折叠，懒加载 |
| 9 | `crossLinkFold` | 多维联动 | 生成候选关系按钮 + 关系列表 + 人物事件回填区 | 折叠，懒加载 |
| 10 | `factFold` | 一页小抄 | 内容在独立弹窗 `#factsModal` | **点击直接弹窗，不展开**（`fold-body` 已删空） |

底部固定：`#conn`（连接状态）+ `#verLine`（版本号）。

---

## 4. 按钮设计语言（2026-12-01 刚统一，必须遵守）

**三档尺寸：**

| 档 | 类 | 规格 | 用在哪 |
|---|---|---|---|
| 小 | `.mini-btn` | 12px 字、4px/9px 内距、胶囊圆角 | 行内、标题右侧 |
| 中 | 由容器类定义（`.ib-go` / `.at-acts button` / `.cc-btns button`） | 13px 字、12px 圆角 | 横幅、任务卡、确认卡 |
| 大 | `.btn` | 15px 字、11px 内距、14px 圆角、整行 | 弹窗底部、区块主行动 |

**四种层级（颜色只准取 token）：**

| 层级 | 小按钮 | 大按钮 | 含义 |
|---|---|---|---|
| 强强调 | `.mini-btn.solid`（`.on` 是兼容别名） | `.btn` | 蓝底白字，这一块里最该点的那颗 |
| 弱强调 | `.mini-btn.tint` | — | 浅蓝底蓝字，板块入口 |
| 次行动 | `.mini-btn` | `.btn.ghost` | 透明底细边灰字 / 浅灰底 |
| 危险 | `.mini-btn.danger` | `.btn.danger-soft` | 红字 / 浅红底暗红字 |

**色板 token（`:root` 里，共 11 个）：**
`--btn-solid-bg` `--btn-solid-ink` `--btn-tint-bg` `--btn-tint-ink` `--btn-quiet-ink` `--btn-quiet-line` `--btn-ghost-bg` `--btn-ghost-ink` `--btn-danger-bg` `--btn-danger-ink` `--btn-danger-line`

**规矩：**
- 类里**禁止**再写死 `#4D6BFE`、`rgba(77,107,254,...)` 这类色值，一律用 token。
- 一个视图里蓝底白字最多一颗（Apple HIG：主色只给最可能被点的那个动作）。
- 有右上角 ✕ 的地方不要再放语义相同的「取消」。
- 新按钮先问自己属于哪一档哪一层，不要发明第五种画法。

**守护测试**：`tests/mobile-buttons.test.mjs`（7 条）、`tests/mobile-spacing.test.mjs`（6 条）。改样式后如果它们红了，先确认是不是你有意改变规范。

---

## 5. 最近四轮已定的界面规矩（不要回退）

| 编号 | 规矩 |
|---|---|
| U-028 | **全系统不写注释性灰字说明**。弹窗/面板里「教你怎么用」的说明段一律不写。只有「不说不行」的硬限制（AI 降级警告、iPhone 推送限制）可留一句。设置里还残留几处技术口径，见第 6 节第 4 条 |
| U-029 | 有 ✕ 就不再放「取消」；主色蓝只给当前该点的按钮 |
| U-030 | 弹窗留白/滑动：`.modal-body` 默认 `white-space:normal`；`[hidden]{display:none!important}`；`.tempty/.subtle/.quiet:empty{display:none}` |
| U-031 | 按钮统一（第 4 节） |

---

## 6. 设置界面已知问题（动手前先看，这些是现成的切入点）

1. **两个「假折叠」语义不对**：`guideFold`（使用说明）和 `factFold`（一页小抄）点一下是**直接弹窗**，但标题右侧仍画着折叠箭头 `▸`，看起来像能展开。建议改成「进入」语义（右侧换成 `›`，或干脆去掉 caret 换成小字「打开」）。
2. **`keyManage` 是游离元素**：它夹在折叠块序列中间，样式却是灰字居中的 `.link`，和上下的折叠行完全不在一个视觉节奏上。要么并进「访问密钥」块里，要么给它一个独立的分组位置。
3. **`quotaFold` 层级太深**：块内又套两层折叠（`dqOrderFold`「调度细节」、`dqMoreFold`「更多」），最深三层，手机上要滚很久。这是设置页最需要重排的一块。
4. **残留的技术口径灰字**：模型调用顺序说明、「暂无新活」释义、魔粒花完说明等。按 U-028 通令本该删，但其中「魔粒花完」那段是 Owner 当年明确要求写上去的（代码里有注释记录），**动之前先问 Owner**。
5. **首屏被密钥占满**：`keyFold` 是唯一默认展开的块，且排在最前，一进设置就看到输入框。已连接状态下这样是否合适，值得重排。
6. **底部状态行别删**：`#conn` + `#verLine` 是全站唯一的连接状态与版本显示。
7. **抽屉是推入式**：`body.set-open` 会把主体整体平移，改布局时别破坏左缘右滑手势（2636 行附近）和外屏/宽屏姿态分支（`body.posture-cover` / `body.posture-wide`）。

---

## 7. 调试工具

```bash
# 只读查生产 D1
node scripts/_run_select.mjs "<sql>"

# 抓生产请求日志（不能加 --json）
npx wrangler tail -c wrangler.production.jsonc

# 部署 + 验收
npx wrangler deploy -c wrangler.production.jsonc
curl -s https://lifeos.wangleidejia.asia/m/version
curl -s https://lifeos.wangleidejia.asia/health
```

手机上验证：改完构建号会自动换新，不用手动清缓存。设置入口 = 今天页右上角齿轮。

---

## 8. 收工验收清单

- [ ] `MOBILE_BUILD` 已 bump
- [ ] `npm test` 全绿（277 项）
- [ ] 改了 CHANGELOG → 已跑 `npm run changelog`，指纹已更新
- [ ] `npx wrangler deploy -c wrangler.production.jsonc` 成功
- [ ] `/m/version` 回读到新构建号，`/health` 为 ok
- [ ] 手机上真机看过：设置抽屉能开、每个块能展开、按钮层级正确、没有多余空白和横向溢出
- [ ] `docs/BACKLOG.md` 加了新编号（下一条从 **U-032** 开始）
- [ ] `docs/CHANGELOG.md` 用「对你有什么用」的口吻写一条（不写实现细节）
