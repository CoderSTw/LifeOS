# LifeOS-Cloud Agent 规则（所有 AI 必读）

## 0. 单一事实源：未完成想法清单

本项目所有「想做但还没做」「讨论中被中断」「以后再继续」的点，必须写进 `docs/BACKLOG.md`。  
云端可读镜像：https://www.workbuddy.ai/space/d/8TGLY0yjBcGmwugJHidLEm  
**不要只存在会话里，也不要凭记忆回答。仓库文件是机器可读的唯一事实源；云端文档是给人看的同步镜像。**

用户说下面这些话时，第一步永远是读 `docs/BACKLOG.md`：

- 「+功能还有哪些可以继续做的点」
- 「设置界面 UI 调整还有哪些可以继续做的点」
- 「之前想到但中断的那个点」
- 「我们之前说好以后再做的」
- 「先记下来 / 以后再做 / 下次继续」

读完后再回答、再动手。文件里没有的点，就说没有，不要编。

## 1. 每次功能开发的硬性收尾

1. 讨论里出现任何被推迟、被中断、以后再做的点，**当场追加**到 `docs/BACKLOG.md`。
2. 每条至少写：编号、功能名、状态、记录日期、触发短语、背景、下一步、优先级。
3. 细节不知道就写「细节待补」，不要省略这条；下次用户问起时如实说明，不许装作记得。
4. 做完后不要删除条目，移到 `## 已完成`，补上完成日期和部署版本。
5. 每个功能域一个二级标题，例如「+功能」「设置界面 UI 调整」「体检指标」「导出」。
6. 新会话/新 agent 接手任何功能前，先读本文件和 `docs/BACKLOG.md` 对应段落。

## 2. 部署与验收

- 改完即部署是已授权流程，部署是收尾动作的一部分，不要再单独问一轮。
- 部署命令（Windows）：
  `node node_modules/wrangler/bin/wrangler.js deploy -c wrangler.production.jsonc`
- 迁移命令：
  `node node_modules/wrangler/bin/wrangler.js d1 migrations apply lifeos-v2 --remote -c wrangler.production.jsonc`
- 部署后必须回读：
  - `/m/version` 的 `build` 等于本地 `MOBILE_BUILD`；
  - `/health` 返回 200 / ok。
- UI 改动必须 bump `MOBILE_BUILD`，否则 iOS 主屏缓存不会刷新。
- `npm test` 退出码必须为 0 才能部署。

## 3. 项目铁律

- 照片原图只做临时输入，不进档案库、不进 D1、不进 R2/KV。
- 用户可见库里只有 md 文档；图片 OCR、txt/csv/json/log 最终都落成 md。
- 既定事实不需要确认；系统推断/改写/建议才需要人拍板。
- 有任务就立即调用免费模型，夜间 drain 只是白天没活时的兜底。
- 不做纯数据看板；辅助在被问到时出现，不主动打扰。
- 细分类型保持粗粒度，一类一个连续 md，不按单次上传新建文件。

详细操作规范见 `docs/AI Agent 权限与操作规范.md`。
