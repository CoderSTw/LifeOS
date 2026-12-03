# LifeOS-Cloud「+ 功能 / 手机上传」交接文档

> 生成时间：2026-11-30（北京时间下午）  
> 用途：当前会话过长，新窗口直接凭本文档接手。  
> 仓库路径：`C:/Users/13071/Documents/LifeOS-Cloud`  
> 仓库是机器可读的唯一事实源；云端清单只是给人看的同步镜像：  
> https://www.workbuddy.ai/space/d/8TGLY0yjBcGmwugJHidLEm

---

## 0. 新会话第一句话（直接复制）

> 我在新窗口接手 LifeOS-Cloud 的「+ 功能 / 手机上传」。请先读 `docs/HANDOFF_2026-11-30_PLUS功能.md`、`AGENTS.md`、`docs/BACKLOG.md` 的「+功能」段，然后按交接文档继续。

---

## 1. 必读顺序

1. `AGENTS.md`：所有 Agent 的规则入口，特别是 BACKLOG 单一事实源和部署收尾。
2. `docs/BACKLOG.md`：先读「铁律变更记录」和「+功能」两段，再读「已完成」。
3. `docs/HANDOFF_2026-11-30_PLUS功能.md`：本文。
4. `docs/USER_GUIDE.md` 的「＋上传」段：用户视角说明。
5. `docs/CHANGELOG.md` 顶部「2026-11-30 · 下午」：最近两次修复的用户可懂说法。

如果用户说「+功能还有哪些可以继续做的点」，第一步必须是读 `docs/BACKLOG.md`，不能凭记忆回答。

---

## 2. 一句话现状

主页「＋」只有相机 / 照片 / 文件三项。照片全部走云端视觉识别，原图只在浏览器内存里走一程，确认后清除；所有输入最终只落成 md。待确认项走顶部全局横幅和确认弹窗，弹窗可核对正文、改文字、改类型、就地重识别、直接删除重拍。对话里随口记的一句和拍照归到随手记的内容，写进同一份 `本地库/随手记/随手记.md`。

---

## 3. 产品铁律（不要推翻）

- 照片原图不保存：不进档案库、不进 D1、不进 R2/KV。只在请求内存里走一程。
- 用户可见库里只有 md。图片 OCR、txt/csv/json/log 最终都必须落成 md。
- 大类固定「手机上传」；细分粗粒度：今日饮食 / 随手记 / 体检报告 / 网页剪藏 / 其他。
- 一类一个连续 md，不按单次上传新建文件。体检按年，饮食/随手记等按月或统一文件。
- 每次 AI 细分建议必须用户确认；确认对象是类型/关键推断，不是逐条事实。
- 既定事实不需要确认；系统推断/改写/建议才需要人拍板。
- 有任务就立即调用免费模型，夜间 drain 只是白天没活时的兜底。
- 不做纯数据看板；辅助只在被问到时出现，不主动打扰。
- 设置里的「数据增补」板块已退役，不要复活，入口统一走主页「＋」。
- 随手记不做硬分类；用一句话摘要 + 几个具体关键词（如「看牙」「尿酸」「老王」）。

铁律变更记录见 `docs/BACKLOG.md` 的 R-001 / R-002 / R-003。

---

## 4. 当前完整链路

### 4.1 相机 / 照片

1. 点主页「＋」→ 相机 `capture="environment"` 或照片多选。
2. 前端 `prepareImage()` 把图片压到长边 2048 的 JPEG；HEIC 用 `<img>` + canvas 兜底解码。
3. `blobToDataUri()` 转 data URI，POST `intake/analyze`，`mode:'auto'`。
4. 模型返回：
   - `kind:'text'`：正文 + `summary` + `keywords`；
   - `kind:'food'`：标题/食材/份量/做法/热量区间，并生成 markdown；
   - 失败：不创建条目，原图丢弃，错误进横幅。
5. `intake/create` 写待确认 md 和轻量状态表；返回的 `intake_id` 用于暂存图片到内存。
6. 顶部横幅显示「N 项等你确认」。
7. 点「去确认」进弹窗：先 `intake/preview` 回读正文，问「内容准确吗？」。
8. 用户可：点「准确」；点「我要改」写回；改类型；若从文字改成食物且内存里还有图，按食物重新识别；点「删除」丢弃这条并重拍。
9. 点「确认归档」→ `intake/confirm`，从待确认 md 摘块并追加到对应连续 md，清内存图片，刷新档案库。

### 4.2 文件

1. 只收 `.md/.txt/.csv/.json/.log`。
2. 按 UTF-8 字节切片，每片 1,200,000 字节，避免中文按字符切导致后端超限。
3. 入库前统一转 md；规则先判分类，判不出立即调免费模型。
4. 同样走待确认 → 手动确认 → 正式归档。

### 4.3 对话记一句

- 普通聊天里像「记一下……」的陈述句，由 `looksLikeNote()` 判定。
- 问句、AI 详答、回忆模式口述不进随手记。
- 走 `note/save`，写入 `本地库/随手记/随手记.md`，与拍照归到随手记的内容合并。
- 点亮「回忆」的口述仍逐字进 `本地库/回忆录/lifeos 口述回忆录.md`，不混进来。

---

## 5. 代码地图

| 文件 | 职责 |
|---|---|
| `src/mobile-page.js` | 手机端全部 UI/交互：＋菜单、横幅、确认弹窗、选中即改、上传切片、错误文案 |
| `src/vision-intake.js` | 云端视觉识别；当前模型 `@cf/meta/llama-3.2-11b-vision-instruct` |
| `src/mobile-intake.js` | 状态表、md 块读写、细分建议、确认归档、删除、统一随手记 |
| `src/lifeos-kit.js` | `/m/api/kit/*` 路由集中处，含所有 intake 路由 |
| `src/index.js` | CSP、问答冻结提示词、`/m/version`、`/health` |
| `src/module-map.js` | UI 模块单一事实源；新增入口/数据源必须同步，否则 `npm test` 的模块检查会挂 |
| `migrations/0057_mobile_intake.sql` | `mobile_intake_items` 表 |
| `migrations/0058_intake_note_meta.sql` | 增加 `summary` / `keywords` 字段，生产已应用 |

---

## 6. 接口清单（均在 `/m/api/kit/` 下）

| 接口 | 方法 | 作用 |
|---|---|---|
| `intake/types` | GET | 读取细分类型注册表 |
| `intake/vision-model` | GET | 返回当前视觉模型 ID |
| `intake/analyze` | POST | `{ image: data:image/...;base64,... , mode: 'auto'|'text'|'food' }` |
| `intake/create` | POST | 创建待确认条目，正文写 md |
| `intake/status` | GET | 顶部横幅状态，只返回 `waiting_confirm/processing/failed` |
| `intake/preview` | POST | 按 `intake_ids` 回读每条识别正文 |
| `intake/reanalyze` | POST | 人工修正或改类型后重识别，替换待确认 md 里的块 |
| `intake/discard` | POST | 删除待确认/失败项，摘 md 块，状态标 `discarded` |
| `intake/confirm` | POST | 确认归档；显式按 `intake_id` 也允许对已归档条目改类型 |
| `note/save` | POST | 对话记一句写入统一随手记 |

删除接口只处理 `waiting_confirm / failed / processing`，不允许从待确认删除已归档 `done` 条目。

---

## 7. 数据落点与标记

- 待确认：`手机上传/待确认/YYYY-MM.md`
- 今日饮食：`手机上传/今日饮食/YYYY-MM.md`
- 体检报告：`手机上传/体检报告/YYYY.md`
- 网页剪藏：`手机上传/网页剪藏/YYYY-MM.md`
- 其他：`手机上传/其他/YYYY-MM.md`
- 统一随手记：`本地库/随手记/随手记.md`

md 记录块标记：

```md
<!-- intake:in_xxx -->
## 2026-11-30 今日饮食
- 来源：相机
- 细分：今日饮食（待确认）
- 观测时间：...
- 原文件：...
- 原文片段：...
- 摘要：...
- 关键词：#看牙 #尿酸

正文...
<!-- /intake:in_xxx -->
```

随手记块标记使用 `<!-- note:in_xxx -->` / `<!-- /note:in_xxx -->`。  
状态表只存指针、类型、状态、hash、短标题、摘要、关键词，不存图片，不存大段正文。

---

## 8. 生产现状（最后一次部署）

- 当前构建号：`2026-11-30T07:38:19Z`
- Worker Version ID：`a3ee2ec0-c1da-4e40-ad81-8129bf10ce10`
- 生产域名：`https://lifeos.wangleidejia.asia`
- 已应用迁移：0057、0058；无待应用新迁移。
- 视觉模型：`@cf/meta/llama-3.2-11b-vision-instruct`，账号级社区许可已接受。
- 线上验证：`/m/version` 等于本地构建号；`/health` 为 ok；页面含删除按钮和新错误文案。
- 生产库里那条旧的 `image.jpg` 待确认脏数据已标 `discarded`，对应 md 块已摘除、文档软删，横幅待办为空。

---

## 9. 最近修过的问题（不要重犯）

1. **Moondream 不可用**：`@cf/moondream/moondream3.1-9B-A2B` 在真实 Workers AI 绑定下返回空对象 `{}`。不要再切回去。
2. **Llama 返回对象是正常的**：`res.response` 可能已经是 JSON 对象，必须先 `JSON.stringify` 再解析。不要 `String()` 成 `[object Object]`。
3. **旧错误文案误导**：`vision_empty` 不是网络问题；现在分流为「没读出内容/繁忙/暂不可用/检查网络」。
4. **本地 OCR 已死**：TextDetector / tesseract / selfCheckText / ocrByWorker 已删除，CSP 也已收回外链白名单。不要复活。
5. **确认弹窗残留脏数据**：状态查询必须排除 `discarded`；`intake/discard` 只摘待确认 md，不碰正式档案。
6. **显式改类型例外**：按 `intake_id` 指定条目时，`done` 状态仍允许改类型；批次确认只处理未完成项。这个兼容性不能丢。
7. **手机密钥不是 D1 token**：`scripts/.lifeos_token` 是 D1/admin Bearer token，不是 `/m/api/kit/*` 的 key。移动端 key 云端只存 `MOBILE_ACCESS_KEY_SHA256`，原始 key 在浏览器 localStorage，不可从 hash 反推。
8. **UI 改动必须 bump `MOBILE_BUILD`**，否则 iOS 主屏缓存不刷新。
9. **模块地图必须同步**：新增/改动数据源要改 `src/module-map.js`，否则 `npm test` 的重复模块检查会挂。
10. **用户可见产物只有 md**：调试图、base64、临时 env 用完即删，不提交。

---

## 10. 调试云端识别的有效方法

当真实模型调用需要复现时：

1. 临时写一个 env 文件，只放自造的 `MOBILE_ACCESS_KEY_SHA256`（先在命令行算 hash，不要把 key 写进日志）。
2. 用生产配置启动远程绑定调试：

```bash
node node_modules/wrangler/bin/wrangler.js dev --remote \
  --cwd "C:/Users/13071/Documents/LifeOS-Cloud" \
  -c wrangler.production.jsonc \
  --env-file <临时env> \
  --port 8799
```

3. 用自造 key 调 `http://127.0.0.1:8799/m/api/kit/intake/analyze`。
4. 调试结束立刻停服务并删临时 env。

不要用 `scripts/.lifeos_token` 去调手机接口；会得到 `invalid_mobile_key`。

---

## 11. 测试与部署命令

```bash
npm --prefix "C:/Users/13071/Documents/LifeOS-Cloud" run manual
npm --prefix "C:/Users/13071/Documents/LifeOS-Cloud" test
```

必须全绿再部署。

```bash
node "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js" deploy \
  --cwd "C:/Users/13071/Documents/LifeOS-Cloud" \
  -c "C:/Users/13071/Documents/LifeOS-Cloud/wrangler.production.jsonc"
```

部署后回读：

```bash
curl -fsS https://lifeos.wangleidejia.asia/m/version
curl -fsS https://lifeos.wangleidejia.asia/health
```

专项测试文件：

- `tests/vision-intake.test.mjs`
- `tests/mobile-intake.test.mjs`
- `tests/intake-banner.test.mjs`
- `tests/export-product.test.mjs`
- `tests/hallucination-freeze.test.mjs`

---

## 12. 待做池（+ 功能相关）

从 `docs/BACKLOG.md` 摘取，当前仍待做：

| 编号 | 点 | 说明 |
|---|---|---|
| U-001 | 今日饮食结构化营养索引表 | 数据攒够后建 `nutrition_log`，当前只在 md 留字段 |
| U-003 | 待确认过久提醒 | 当前不做主动打扰，只横幅被动展示；要做先问用户 |
| U-004 | 网页剪藏细分模板 | 名言、文章、待读清单等；仍一类一个连续 md |
| U-005 | 电脑端横幅精细美化 | 等真机/桌面截图后再调 |
| U-007 | 图片识别失败后的小手动补录入口 | 当前只提示重拍/重选 |
| U-014 | 随手记自由关键词命中复盘 | 数据攒够后看能否支撑问答；仍不做硬分类 |

其他相关待做：H-001 多年体检趋势综合建议；O-001 通知推送与横幅联动；S-001 设置界面 UI 调整（细节待补，不要编）。

---

## 13. 已知文档债

- `docs/USER_GUIDE.md` 的档案库段落里还残留一句旧的「排版 / 原文 一键切」，与当前已删除该按钮的实现矛盾；后续顺手清掉。
- 本交接文档只覆盖 + 功能；档案库、导出、体检指标问答另有历史记录，要看 `docs/CHANGELOG.md`。

---

## 14. 接手后第一步建议

1. 先读 `docs/BACKLOG.md`，确认用户问的是「继续做」还是「排查问题」。
2. 如果是继续做，优先级建议：U-014 关键词命中复盘 → U-001 营养索引表 → U-007 失败补录。
3. 如果是排查上传/识别问题，先看第 9 节「不要重犯」和第 10 节调试方法，别从零猜。
4. 任何改动都要走：改代码 → 补测试 → `npm run manual && npm test` → bump `MOBILE_BUILD` → 部署 → 线上回读 → 更新 `docs/BACKLOG.md` 和云端镜像。
