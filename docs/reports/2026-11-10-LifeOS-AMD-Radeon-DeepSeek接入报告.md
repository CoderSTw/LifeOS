# LifeOS 接入 AMD Radeon Cloud · DeepSeek-V4-Flash

日期：2026-11-10
状态：**代码接入、生产部署、档案问答实测已完成；Qwen3.8-27B 第二通道已上线，定位为手动通用/代码**
生产版本：`47c82b2d-537d-46c3-a255-647475d826dc`
范围：AMD Token Factory 的公共免费模型 DeepSeek-V4-Flash，手动可选，auto 时排在免费池末位

---

## 1. 调用规格

官方模型卡片给出的关键事实：

| 项 | 值 |
|---|---|
| Base URL | `https://developer.amd.com.cn/radeon/api/v1`（OpenAI 兼容） |
| Model 字段 | `DeepSeek-V4-Flash`（`0731` 是版本标签，不是 API id） |
| 类型 | LLM (Text)，不是视觉模型 |
| 用量参考 | 输入 0.14 pts / 1M tokens；输出 0.28 pts / 1M；缓存读 0.0028 pts / 1M |
| 计费口径 | 页面写明 Free to use；points 只表示相对用量，不是扣费 |
| 每日上限 | 页面未给稳定数字 —— 待核实 |
| 上下文 | 公开目录标称约 1M；LifeOS 内部保守按 20 万字符登记，不据此承诺上限 |

`GET /api/ai/models` 的生产返回确认：`radeon.configured=true`、`status=200`、`count=13`，清单中包含 `DeepSeek-V4-Flash`，说明 Key 与接入地址都正确。

---

## 2. 实测结果与定位

### 2.1 档案问答可用

问「我是什么时候参加工作的？」，强制走 Radeon：

- `model_used=DeepSeek-V4-Flash`、`degraded=false`
- 耗时 3,709 ms
- 回答：2020-12-19 起考编，2022-07-09 共 15 场，2021-12 首次参保入职，2022 年入职青岛
- 附 5 条来源

### 2.2 通用知识与代码任务不稳

- 问「用一句话解释光合作用」，它答成了用户的考编经历总结，答非所问。
- 让写「返回两个数的和」的函数，它写成了 `sum_of_digits(n)`（各位数字求和），答案错误。
- 问「1+1 等于几」，一次测试中 Radeon 未被成功调用，自动降级到 `glm-4-flash-250414`，说明通道并非每次都成功。

### 2.3 定位结论

- **档案问答专用**：带检索片段的个人事实问答可用，作为手动选项与免费池末位兜底。
- **不作为通用主力**：通用知识、代码、开放式任务会答偏，不能替代 GLM / DeepSeek 的通用位。
- 按所有者 2026-11-10 的明确授权，`archive_allowed=1`，可以接收档案片段。这是逐批豁免，不改变其它第三方通道的默认隔离。
- 智谱主额度 2026-12-02 到期后，它可以接替“档案问答”这一格；通用问答仍应由更稳的模型承担。
- 如果以后想让它承担通用问答，先在 AMD 侧对比 `DeepSeek-V4.1-Flash`、`Qwen3.8-27B`、`GLM-5.3-Flash`，用同一组题做验收，不直接前置。

---

## 3. 实际改动

- `src/ai-resources.js`：新增 `radeon` 资源目录项，记录免费属性、点数口径、待核实状态、档案豁免与实测边界。
- `src/ai-providers.js`：新增 `radeon` 提供商与模型池条目；`RADEON_API_KEY` / `RADEON_API_BASE` / `RADEON_MODEL`；优先级 60（普通免费池末位）。
- `src/ai-gateway.js`：内置 AMD 接入地址，助理网关可识别并探测该通道。
- `src/model-router.js`：新增 `radeon` 提供商、免费池末位候选、`RADEON_MODEL` 覆盖与额度看板项；未知提供商的额度查询不再 500。
- `src/mobile-page.js`：AI 模式新增「Radeon DeepSeek-V4」，副标题标明「免费 · 档案问答」；模型额度新增 Radeon 行；构建号更新，手机端会自动换新页面。
- `src/model-guide.js`：新增配置向导，写明实测边界。
- `docs/manual/LifeOS_用户操作手册.md` 与 `src/manual-content.js`：同步免费池顺序、模型选择列表与实测边界。
- `docs/CHANGELOG.md` 与 `src/changelog-content.js`：新增 2026-11-10 升级记录。
- 测试：`tests/ai-provider.test.mjs`、`tests/ai-resources.test.mjs` 增加 Radeon 回归断言。

---

## 4. 验证证据

### 4.1 本地

- `npm test`：退出码 0，日志中 `FAIL` 计数为 0。
- `tests/ai-resources.test.mjs`：13 项通过，含 Radeon 档案豁免与目录闸门。
- `tests/ai-provider.test.mjs`：13 项通过，含 Radeon 官方 base、`RADEON_MODEL`、优先级与缺模型名报错。
- 免费链顺序：`zhipu-free > siliconflow-free > modelscope-free > openrouter-free > tencent-mimo-free > radeon-deepseek`；手动指定 `radeon-deepseek` 时第一个候选就是 Radeon。
- 打包 dry-run 成功；手册一致性 5 项通过。

### 4.2 生产

- Secret 已存在：`RADEON_API_KEY`、`RADEON_MODEL`；`AI_ALLOW_THIRD_PARTY_GENERAL` 原本就在。
- 部署成功：`lifeos-mvp`，版本 `ef68ad34-1c96-4236-80cc-01382770058e`。
- `/health` 返回 `status=ok`、D1/KV 正常、R2 仍为可选未启用。
- `/api/ai/models` 对 Radeon 返回 `status=200`、13 个模型，含 `DeepSeek-V4-Flash`。
- 线上 `/m` HTML 已包含「Radeon DeepSeek-V4」「Radeon DeepSeek」与构建号 `2026-11-10T19:30Z`。
- 真实推理：档案问答 `model_used=DeepSeek-V4-Flash`、3,709 ms、5 条来源、未降级。
- **未做**：真机点击截图；因为浏览器自动化和手机密钥不在本机，UI 只验证到线上 HTML 与接口层，没有冒充“已人工点击验收”。

---

## 5. 边界

- 每日点数上限与并发限制未核实，目录不写具体数字，也不做本地推算。
- 不自动切付费；Dedicated Model APIs 需要 credits，LifeOS 不使用。
- 不因为配置成功就自动获得档案权限；权限来自资源目录的显式登记。
- 通用知识与代码任务实测不稳，已写进 UI 副标题、向导、手册、升级记录和本报告。
- 没有把 Radeon 放到免费池首位；也没有让它替代通用主力。

---

## 6. 附：Qwen3.8-27B vs GLM-5.3-Flash（2026-11-10 生产实测）

同一把 AMD Key、同一组题、同一套 LifeOS 提示词；单次样本，结论只作方向判断。

| 测试 | Qwen3.8-27B | GLM-5.3-Flash | DeepSeek-V4-Flash（基线） |
|---|---|---|---|
| 通用：光合作用 | 正确，8.4s | 正确，7.1s | 答成考编经历，错误 |
| 代码：两数相加 | 正确，7.1s | 正确，8.2s | 写成各位数字求和，错误 |
| 数学：9.11 vs 9.9 | 9.9，6.1s | 9.9，7.9s | 未测；1+1 曾降级 |
| 档案：2022 青岛面试岗位 | 正确，19.0s，5 条来源 | 25s 超时，降级后丢失岗位名 | 正确，2.5–3.7s，5 条来源 |
| 档案：2021-12 首次参保单位 | 25s 超时，降级后答错 | 25s 超时，降级后答错 | 未单测；同类题 2.5–3.7s |

结论：

- **通用 / 代码 / 数学**：Qwen3.8-27B 与 GLM-5.3-Flash 都正确；Qwen 平均略快（约 7.2s vs 7.7s），是两者中更好的通用候选。
- **档案问答**：两者都比 DeepSeek-V4-Flash 慢一个数量级，且经常撞 25 秒超时；Qwen 至少有一题 19 秒答对，GLM 两次都超时。
- **因此不替换当前默认**：Radeon 通道继续用 DeepSeek-V4-Flash 做档案问答；Qwen3.8-27B 只适合作为“免费通用通道”的候选，不应占用档案位。
- 若要同时要两者，需要新增一个独立的 Radeon 提供商条目（共用 Key/Base，各自固定模型与显示名），不能只改 `RADEON_MODEL`；否则 UI 标签会与真实模型不一致。

---

## 7. 第二通道：Qwen3.8-27B（2026-11-10 实施）

- 实现：新增 `radeon_qwen` 提供商，共用 `RADEON_API_KEY` / `RADEON_API_BASE`；模型由 `RADEON_QWEN_MODEL=Qwen3.8-27B` 指定。
- 路由：手机端 `GENERAL_CHAIN` 只在手动选择时启用，不进 auto；ai-gateway 优先级 59，档案上下文排除（`archive_allowed=0`）。
- UI：AI 模式新增「Radeon Qwen3.8 · 免费 · 通用/代码」；模型额度行改为「Radeon Cloud」；构建号 `2026-11-10T11:50Z`。
- 生产验证：
  - Qwen 通用：6.9 秒，正确。
  - Qwen 代码：6.7 秒，正确。
  - auto 通用：仍走 `glm-4-flash-250414`，1.3 秒，证明 Qwen 没有进 auto。
  - 档案通道：仍走 `DeepSeek-V4-Flash`，3.6 秒、5 条来源。
- 并发改动说明：`mobile-page.js` 同时存在另一处“三天版”改动（今日回报条、`.ctrlrow{display:none}` 隐藏首页模型胶囊）。按所有者选择一起上线；Qwen 选项已写入模型面板，但首页胶囊被该改动隐藏，需等三天版把模型入口放回设置后才可直接点到。模型额度行仍可见。
- 部署版本：`47c82b2d-537d-46c3-a255-647475d826dc`。

---

## 8. 免费额度控制中心（2026-11-10）

### 8.1 额度事实修正

- **魔搭**：API-Inference 是每日 2000 次（所有模型合计），北京时间 0 点重置；单模型另有日限。**魔粒是算力额度，不是调用额度**。旧额度页查 magicubes/balance，把 50 魔粒当成调用额度，已修正。
- **Workers AI**：10,000 neurons/天由全部模型共享，没有单模型日限；官方说明每日 00:00 UTC 重置（社区有重置延迟报告）。Llama-3.1-8B-Instruct-FP8 为 13,778 输入 / 26,128 输出 neurons per 1M tokens；Qwen3-30B-A3B 为 4,625 / 30,475；GLM-4.7 为 5,500 / 36,400。
- **OpenRouter**：当前 0 credits，20 RPM、50 次/天；≥10 credits 时 1000 次/天；每日 00:00 UTC 重置。
- **腾讯 MiMo**：官方 100 RPM / 10M TPM；TokenHub 实际以 429 为准，未写明日额度。
- **智谱 / 硅基流动**：官方免费模型页确认免费，但未公开固定日额度；按账户速率页/固定免费限流执行。
- **AMD Radeon**：每日 $10 等值、午夜重置（时区以 AMD Usage 页为准）；点数为相对用量，不是扣费。

### 8.2 实现

- 新增 `src/free-quota.js`：10 个免费模型的额度、刷新时间、限流、角色、实测延迟与质量评分；纯函数 `computeQuotaPlan` 可按当前用量生成排班。
- `/api/quota` 新增 `free_quota`：返回每个模型的已用/上限、下次刷新、状态、推荐角色、分时段建议。
- 手机端「设置 → 常用 → 免费额度表」展示同一份数据；旧「模型额度」仍保留逐家连通性。
- **档案政策**：`ARCHIVE_POLICY.allow_all_free=true`，所有免费模型可直接处理原始档案，不做脱敏；C/D 类中转和未配置通道仍隔离。Qwen3.8-27B 手动可用，但不进自动档案链（`archiveManualOnly`）。
- 排班建议：档案抽取/分类 → Workers AI Llama；档案短摘要 → Workers AI Qwen3-30B；档案问答 → Radeon DeepSeek；通用/代码/JSON → Radeon Qwen；分类/改写 → 智谱 GLM-4-Flash。

### 8.3 生产验证

- 部署版本：`511f6579-9e3d-46c2-9645-dc7e65c1cea4`。
- `/health`：ok，D1/KV 正常。
- `/api/quota`：`free_quota.models=10`，魔搭显示 2000 次/天、北京时间 0 点重置，推荐 7 项。
- 手机端 `/m/version`：`2026-11-10T12:18Z`；HTML 含「免费额度表」「loadFreeQuotaPlan」。
- 自动后台任务：本轮只上线“额度账本 + 排班计划”，**没有自动调用模型跑档案批处理**。原因：具体任务类型（抽取/摘要/标签/时间线缺口）尚未逐项验收，直接写库会产生未经确认的派生数据。下一步选定任务类型后再开自动执行。

### 8.4 本次部署包含的并发改动

`wrangler deploy` 打包当前工作区，除本次额度功能外，还包含工作区里未提交的 `src/index.js`、`src/lifeos-kit.js`、`src/mobile-page.js`、`src/v3-pipeline.js`、`src/time.js` 等并发改动。生产迁移 `0029_document_identity.sql` 已确认应用。本次提交只提交额度相关文件；`mobile-page.js` 的额度表与并发三天版一起提交；`index.js`、`lifeos-kit.js`、`v3-pipeline.js`、`time.js` 仍留在工作区，由对应分支处理。

---

## 9. 健康 MVP（2026-11-10）

### 9.1 数据表

- `health_daily`：日聚合（步数、睡眠、静息心率、HRV、体重等）。
- `health_workouts`：运动事件。
- `weather_daily`：青岛天气与 PM2.5/花粉。
- `health_insights`：日报/周报/月报结论与证据。

迁移 `0030_health_daily.sql` 已应用到生产；四张表已确认存在。

### 9.2 接口

- `POST /m/api/health/ingest`：Shortcut 上传；支持 `dry_run`、14 天窗口、数值越界丢弃、按日期幂等 upsert。
- `GET /m/api/health/status`：返回昨天是否缺数据、是否待分析、上次同步时间。
- `POST /m/api/health/analyze`：生成日报；模型失败时规则兜底。
- `GET /m/api/health/latest`：日报、近 7 天、天气。
- `/api/health/*`：同一套实现的电脑端调试入口。

### 9.3 手机端

- 首页缺数据时顶部出现「健康数据还没同步（上次 X）」+「一键上传」+「稍后」。
- 「一键上传」唤起 `shortcuts://run-shortcut?name=LifeOS健康上传`。
- 设置 → 常用 → 健康日报：显示结论、3 条 bullets、提醒、天气、近 7 天。
- Shortcut 上传成功后打开 `/m?health=synced`，页面自动检查并生成日报。

### 9.4 数据口径

- 早上的 Shortcut 上传**昨天完整一天** + **昨晚睡眠**；日报主题是昨天。
- 只存日聚合，不存原始 Health 导出；D1 体积可控。
- 天气用 Open-Meteo（免费、无 Key）；只写相关性，不写因果。
- 只做趋势、相关性和提醒，不做诊断；异常只建议休息/就医评估。

### 9.5 验证

- `npm test`：退出码 0，`FAIL` 0 条；新增健康越界/北京时间/规则兜底测试。
- 生产 `/api/health/status`：`needs_upload=true`，无数据时正常返回。
- 生产 `/api/health/ingest` dry-run：合法字段保留、越界字段丢弃、不写库。
- 本地 `fetchWeather("2026-11-09")`：返回气温 4–10.2°C、降水 3.9mm、PM2.5 11.3。
- 手机端构建 `2026-11-10T12:52Z`，HTML 含 `healthNudge`、`healthFold`、一键上传。
- 尚未做：真实健康数据上传和第一份日报；等 Shortcut 建好后验证。

### 9.6 Shortcut 模板

- 名称：`LifeOS健康上传`（必须一致）。
- URL：`https://lifeos-mvp.wanglei-lifeos.workers.dev/m/api/health/ingest`
- Header：`Authorization: Bearer <手机访问密钥>`、`Content-Type: application/json`
- Body：
```json
{
  "date": "2026-11-09",
  "source": "shortcuts",
  "metrics": {
    "steps": 8234,
    "distance_km": 6.1,
    "active_energy_kcal": 420,
    "exercise_minutes": 31,
    "stand_hours": 9,
    "sleep_total_min": 372,
    "sleep_deep_min": 65,
    "sleep_rem_min": 88,
    "sleep_core_min": 219,
    "resting_hr": 58,
    "hrv_ms": 42,
    "respiratory_rate": 14.2,
    "spo2": 97,
    "weight_kg": 70.2
  },
  "workouts": []
}
```
- 日期用「当前日期 - 1 天」格式化 `yyyy-MM-dd`。
- 睡眠是最难取的一项：先用 Shortcuts 的 Sleep Analysis 样本求和；如果取不准，先用步数/静息心率/HRV/运动跑通，再补睡眠。

### 9.7 下一步

1. 建 Shortcut，跑一次真实上传，确认 `/api/health/latest` 有数据、日报生成。
2. 根据真实睡眠样本调整 Shortcut 的睡眠过滤。
3. 再做 3 个档案候选任务：标签/摘要、实体/别名、时间线缺口/冲突。

### 9.8 App 直连（Health Auto Export）

为减少手工搭 Shortcut，新增兼容端点：

- `POST /m/api/health/ingest/auto-export`
- Header：`Authorization: Bearer <手机访问密钥>`、`Content-Type: application/json`
- 兼容 Health Auto Export 的 `{"data":{"metrics":[{"name":"step_count","data":[...]}],"workouts":[]}}` 结构。
- 映射：`step_count→steps`、`resting_heart_rate→resting_hr`、`heart_rate_variability→hrv_ms`、`sleep_analysis→sleep_total_min/deep/rem/core`、`oxygen_saturation→spo2`、`weight_body_mass→weight_kg`、`active_energy→active_energy_kcal`、`apple_exercise_time→exercise_minutes`、`apple_stand_hour→stand_hours`、`walking_running_distance→distance_km`。
- 生产 dry-run 已验证：步数 8234、睡眠 372 分钟、深睡 65、静息心率 58、血氧 0.97→97。
- Health Webhook 也能填 URL，但完整后台同步要 Pro（$6.99/月或 $39.99 终身）；其 payload 尚未映射，需要先发一次样本再适配。

### 9.9 预装 Shortcut（v1）

- 下载地址：`https://lifeos-mvp.wanglei-lifeos.workers.dev/shortcuts/lifeos-health.shortcut`
- 文件已通过 HubSign（RoutineHub 社区服务）签名，`AEA1` magic，23,324 字节；iPhone 打开后可直接导入。
- v1 只取：步数（Sum）、活动能量（Sum）；日期为昨天，窗口为最近 1 天。
- 导入后只需把 `Authorization` 头里的 `PASTE_MOBILE_KEY_HERE` 换成手机访问密钥。
- 生成脚本：`scripts/make_health_shortcut.py`；签名用 `shortcut-signer` 的 HubSign 通道。
- 已知限制：睡眠/静息心率还没加；日期窗口是最近 24 小时，不是严格日历昨天；健康动作的日期过滤可能需要按真机报错调一次。
- **2026-11-12 修正**：Shortcuts 日期过滤的“天”单位是 `16384`，之前用的 `16` 实际是 7 天；所以首次入库的 38,790 步 / 992.97 千卡是 7 天合计，不是一天。v5 改成 `Unit=16384` 后重跑会覆盖 2026-11-11 那一行。
- **v6**：尝试用 `Adjust Date -1 天` + `Get Start of Day` 构造昨天 00:00 → 今天 00:00；iOS 27 的 `is between` 动态日期过滤仍返回空。
- **v7（当前）**：Shortcut 只取最近 7 天的**原始数值 + 每条 Start Date**，服务端按北京日期分组求和；不再依赖 iOS 的日期过滤。这样能得到严格日历日数据，并顺带补齐 7 天。
- **2026-11-12 实测**：按天分组成功。11-11 = 16,444 步 / 469.2 千卡；11-05~11-12 单日约 14k–22k 步；11-08 仅 43 步，疑似手表未戴或数据缺失。旧的 38,790 是错误窗口，不是任何单日。
- **2026-11-12 最终口径**：双来源（iPhone + Watch）按 1 分钟桶，Watch 优先、iPhone 只补不重叠空档；热量只取 Watch。11-11 = **9,297 步 / 469.2 千卡**；健康 App 为 **9,237 / 468**，误差 **+60 步（+0.65%）/ +1.2 千卡（+0.26%）**。免费 Shortcut 已到近似上限；要完全一致需原生 `HKStatisticsQuery`。
- 下一步：真机导入、跑一次、看 `/api/health/latest`；成功后再加睡眠/HR。

