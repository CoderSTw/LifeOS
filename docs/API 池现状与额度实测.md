# LifeOS · API 池现状与额度实测（2026-11-18）

这份回答四个问题：**接入了哪些、曾经想接哪些后来作废、现在实测哪些跑得通、官网最新额度是多少**。
代码/线上部分全部来自本仓库源码与生产探针、用量台账的实测；官网数字的核对时间写在这一节开头，查不到的会明说"查不到"。

---

## 一、模型通道：现在接入了什么

代码里注册、生产 Secret 已配、真实参与路由的通道（`/api/ai/router` 实读，2026-11-18）：

| 通道 | provider / model | 层级 | 用在哪 | 实测状态 |
|---|---|---|---|---|
| WorkBuddy 网关 | `workbuddy` / hy4flash | 免费 | **日常第一**（你的准则），批量垫底 | 探针 200 / 1.9s |
| WorkBuddy 永久免费档 | `workbuddy` / hy4flash-free | 免费（倍率 0） | 日常第三，批量垫底（2026-11-18 新增，见第七节） | 本机直连 57891 实测 200 / 3.9s |
| 千问办公网关 | `qwen_gw` / qwork-auto | 免费 | **日常第二**，批量垫底 | 探针 200 / 3.4s |
| 智谱 GLM-4-Flash | `zhipu` / glm-4-flash-250414 | 免费 | 日常池 + 小任务链首选（7 天 678 成 674） | 探针 200 / 0.5s |
| 硅基流动 Qwen3-8B | `siliconflow` / Qwen/Qwen3-8B | 免费 | 日常池 | 探针 200 / 4.3s |
| 魔搭 Qwen3.8-Flash-Next | `modelscope` / Qwen/Qwen3.8-Flash-Next | 免费 | **批量第二**（约 250 魔粒/天，1 魔粒≈1 次，见第五节） | 探针 200 / 3.5s；真实调用慢（24–27s/次）但全成功 |
| OpenRouter 免费路由 | `openrouter` / openrouter/free | 免费 | 日常兜底 | 探针 200 / 0.7s |
| 腾讯 MiMo v2.6 Flash | `tencent` / mimo-v2.6-flash | 免费 | 日常池尾（带长上下文 15s 就放弃） | 探针 200 / 2.1s |
| AMD Radeon DeepSeek-V4-Flash | `radeon` / DeepSeek-V4-Flash | 免费 | 档案问答兜底（批量第 7 位） | 探针 200 / 6.0s |
| **Workers AI（绑定）** | `workersai` / @cf/meta/llama-3.1-8b-instruct-fp8-fast（2026-11-18 换） | 免费 | **批量第一**（10k neurons/天共享） | 绑定探针 ok / 1.0s；当晚 201 次全成功 |
| Radeon Qwen3.8-27B | `radeon_qwen` / Qwen3.8-27B | 免费·手动 | 通用/代码手动选 | 探针 200 / 1.2s |
| 腾讯 TokenHub MiniMax | `tencent_mm` / minimax-m3.1-flash | 免费·小任务链 | 意图分类第二 | 探针 200 / 2.8s（**11-18 才恢复**，见第四节） |

配置存在、**Secret 没配**、所以不参与路由（代码已就绪，配上 Key 即生效）：

- `nvidia`（NVIDIA NIM，MiniMax M3.1 Flash 免费 40 RPM）——`NVIDIA_API_KEY` 未配
- `minimax`（MiniMax 官方，付费兜底）——`MINIMAX_API_KEY` 未配

付费链（配置 OK，但硬规则"免费失败即暂缓"让它们**从不自动调用**，只在预算允许 + 手动时用；
探针默认不发请求，本次也没探测，避免产生真实费用）：

- 智谱 GLM-5.3-Flash / GLM-5.3-FlashX（付费主力）
- DeepSeek deepseek-chat（付费兜底）

### 非模型的 API

| 服务 | 用途 | 凭据 |
|---|---|---|
| Cloudflare D1 `lifeos-v2` | 唯一权威库 | OAuth（wrangler），无 Secret |
| Cloudflare KV | 缓存/倒排索引/顺序覆盖/批量游标 | 同上 |
| Cloudflare Workers AI 绑定 `env.AI` | 见上表 | 绑定，无 Key |
| Cloudflare cron（5 档） | 03/13/22 点 + `*/10` + 周一 00:00 | — |
| Cloudflare 命名隧道 lifeos-gw | 两条本机网关的公网入口（gw-wb / gw-qw 固定域名） | 本机 cert.pem |
| Open-Meteo | 健康日报的天气 + 空气质量（只做相关性） | 无 Key、免费 |
| Apple Health Auto Export → `/health` ingest | 每天健康数据上传 | `HEALTH_INGEST_TOKEN` |
| GitHub 私有仓 CoderSTw/LifeOS | 代码与文档 | 本机 git 凭据 |
| 百度智能云高精度 OCR | 扫描件在线识别（**本地批处理用**，云端代码不调用） | 只在用户本机输入，不入库 |

---

## 二、现在实测跑得通（2026-11-18 北京 08:5x–10:2x 逐条探针 + 台账）

| 通道 | 证据 | 结论 |
|---|---|---|
| workbuddy / qwen_gw | 200（1.9s / 3.4s） | ✅ 隧道在线 |
| zhipu | 200（0.5s）；昨晚至今 1 次真实调用成功 | ✅ |
| siliconflow | 200（4.3s） | ✅ |
| modelscope | 200（3.5s）；真实调用 11 次全成功但单次 24–27s | ✅ 慢但可用 |
| openrouter/free | 200（0.7s） | ✅ |
| tencent mimo | 200（2.1s） | ✅ |
| radeon | 200（6.0s） | ✅ |
| radeon_qwen | 200（1.2s） | ✅ |
| **workersai（绑定）** | 绑定探针 ok/1.0s；00:50–10:21 台账 **201 次全成功**（audit 142 + classify 59），token 全是供应商实数（est=0） | ✅ 批量主力 |
| tencent_mm | 200（2.8s）——**这是它第一次能被探到**（见四） | ✅ 刚恢复 |
| nvidia / minimax 官方 | `configured=false` / 付费档默认不探 | ⛔ 未配置/未探测 |
| Workers AI 探针偶发 1 次 timeout（20s） | 同一分钟台账里 audit 仍在全成功 | 单次抖动，不是通道问题 |

**真实工作量（2026-11-18 00:50–10:21，台账实测）**：Workers AI 201 次（76,565 入 / 5,122 出 token，
按官方费率折算 ≈1,189 neurons，占 10k neurons/天的 12%）；魔搭 11 次；智谱 1 次。
候选预检进度：**102/450 已判**（建议采纳 36 / 存疑 54 / 建议不要 12），剩 348 条由每 10 分钟增量继续。

---

## 三、曾经想接入、后来作废/停用的

| 通道/方案 | 作废时间 | 原因 | 现状 |
|---|---|---|---|
| SambaNova 免费层 | 2026-11-06 | 实测全部模型 429（high demand），根本跑不动 | `QUALITY_CHAIN = []`；Secret `SAMBANOVA_API_KEY` 还挂着但代码不再用 |
| Groq | 2026-11-04 | 按"六家清单"收敛，从免费链移除 | `PROVIDERS.groq` 定义保留，要恢复只需在 FREE_CHAIN 加一行；Secret 未配 |
| 阿里云百炼（DashScope） | 2026-11-01 登记 | "暂不启用：额度规则与有效期未逐项核实"；另外 OCR 场景实测其免费额度限华北2北京地域，被当场否掉 | 只在目录里占位，无 Secret |
| Cerebras Inference | 2026-11-01 登记 | "暂不启用：限额与数据条款未核实" | 同上 |
| doc_chunks FTS5 分段索引 | 2026-11-06 | 写爆 D1 日额度（4 万段），且逐行 DELETE 缩不了库 | 已 DROP（回收 207 MB）；替代品=KV 精确倒排索引 |
| 向量语义检索 | 2026-11-05 评估 | 4 万段 × 两万次嵌入，成本远超免费额度 | 放弃；全文索引 R@3 已 100% |
| R2 存储 / Queues / Durable Objects | 一直未开 | 没有对应场景；流式明确不引入 DO | 配置里无绑定 |
| 魔粒当调用额度 | 2026-11-10 那次"纠正"本身是错的 | 11-10 以为魔粒只是算力点数，把额度页改成"2000 次/天" | 2026-11-18 官网复核：官方已改成**魔粒兑换调用**（本模型 1 魔粒/次，日发 200+50），目录与探针文案回到魔粒口径 |
| 本地 PP-OCR 换代（v3→v6） | 2026-11-05 实测 | 总产出几乎不涨（约 +0.2%），碎渣依旧 | 转百度在线高精度；本地结果降为对照附录 |
| 魔搭 MiniMax/MiniMax-M3（小任务链第三档） | 2026-11-18 探针实测 | 平台直接回 400 `Model id : MiniMax/MiniMax-M3 , has no provider supported`——账号里根本没有这个 provider | 已从小任务链删除；同族 MiniMax M3.1 Flash 在 WorkBuddy 57891 实测 200，要补位得先决定它算不算"本机网关垫底" |
| NVIDIA NIM / MiniMax 官方 | 未作废，但一直没配上 | Secret 从未写入；且 11-17 之前代码里还有嵌套错位让它们读不到 | 代码已修通，等 Key |

---

## 四、这轮梳理顺手修掉的两个盲区

1. **小任务链专属通道探针永远探不到**：`tencent_mm`/`nvidia` 这类只在 SMALL_CHAIN 里，
   探针按 FREE+GENERAL 过滤，想验收"这条通不通"都没办法。已修：点对点探针
   （`scope=provider:x` / `key:x`）现在覆盖小任务链（付费档仍只在 `scope=all` 才发请求）。
2. **配置表嵌套错位**（上一轮已修）：NVIDIA / 腾讯 TokenHub / MiniMax 官方三条曾嵌在
   DeepSeek 格子里读不到。修好后 `tencent_mm` 首次探针 200（2.8s）。

3. **同一 provider 挂两个档位时，第二条会被 provider 级模型变量带跑**（2026-11-18 部署后线上回读抓到）：
   `resolveModel` 先读 `MODEL_ENV[provider]`（如 `WORKBUDDY_MODEL`）再回落到通道自己的 model，
   于是新加的 `workbuddy-free`（hy4flash-free）在 `/api/ai/router` 里显示成 `hy4flash`——
   探针、台账、面板说的都不是同一件事。现在通道可以 `modelPin: true` 钉住自己的模型名，
   `tests/ai-provider.test.mjs` 里「同 provider 多档位」一条断言"实际发出去的 model"而不只是显示值。
   同一次排查顺手探针打死了魔搭 MiniMax-M3（见第三节）。

---

## 五、官网最新额度核实

核对时间：**2026-11-18 北京 10:40–10:55**，逐家打开官方页面（Cloudflare Docs / 魔搭文档站 / OpenRouter Docs /
智谱文档 / 腾讯云文档 / NVIDIA 开发者论坛 / MiniMax 平台文档）。置信标注只有三种：
**官方明确**（页面直接写了数字）、**官方含糊**（官方承认有限制但不给公开数字，或要登录才看得到）、
**查不到**（官方页动态渲染或压根没有这一页）。付费的 DeepSeek 按准则不探测、不计额度。

| 厂商 | 官网最新口径（原话摘数字） | 置信 | 与我们 2026-11 记录的差异 |
|---|---|---|---|
| Cloudflare Workers AI | 免费额度 **10,000 neurons/天**（Free 与 Paid 都是这 10k，超出 $0.011/1,000 neurons，Free 不能超）；**所有上限每日 00:00 UTC 全部重置**。我们三条通道的费率（neurons / 1M tokens）：`llama-3.1-8b-instruct-fp8-fast` 入 4,119 / 出 34,868（**2026-11-18 起批量主力**）、`llama-3.1-8b-instruct-fp8` 入 13,778 / 出 26,128（换名前的历史口径）、`glm-4.7-flash` 入 5,500 / 出 36,400；`qwen3-30b-a3b-fp8` 入 4,625 / 出 30,475 | 官方明确（文档页"Last updated Nov 12, 2026"） | 数字没变。但新增两条要紧的：**① 目录里 9 个模型标注"requires a paid billing method"**（含 `@cf/zai-org/glm-5.3-flash`、`glm-5.2/5.3`、`deepseek-v4-*`、`kimi-k2.6/k2.7-code`、`inkling-2-small`）——免费账户不能路由到它们，别看着"更新更强"就加进来；**② `-fp8-fast` 变体输入费率只要 4,119**，已按 Owner 决定换成批量主力 |
| 魔搭 ModelScope API-Inference | 官方"使用限制"页已**不再出现"每日 2000 次"**，改为**魔粒兑换调用**：轻量模型 0.5 魔粒/次、主流 1 魔粒/次、旗舰 2 魔粒/次；魔粒体系页：注册登录 **200 魔粒/日** + 绑定阿里云 **50 魔粒/日**（短期魔粒，**自发放起 24 小时有效**，不是 0 点清零）；`Qwen/Qwen3.8-Flash-Next` 模型页直写「调用消耗 **1 魔粒/次**」；并发"根据平台压力动态调整，原则上以保障开发者**单并发**正常使用为目标"；失败任务全额返还魔粒 | 官方明确（文档数据 2026-11-17），余额已可用 API Token 实时读 | **重大差异：日额度 2000 次 → 约 250 次（-87.5%）**。已改：额度目录 `daily_limit` 250、`reset` 改「当日有效（发放起 24 小时）」、`/api/quota` 的魔搭详情文案、批量顺序注释，并把钉住旧口径的那条测试按官方来源重写。**2026-11-18 再改**：面板「剩余」直接读官方 `GET /openapi/v1/magicubes/balance`（实测返回 249 魔粒），不再靠 250 推算。批量顺序不动（魔搭仍第二），但天花板低了，主力是 Workers AI |
| OpenRouter | `:free` 变体：**20 次/分钟**；**每日 50 次**（历史累计购币 < $10）；购满 $10 → 每日 1,000 次。实时计数可读 `GET /api/v1/key` → `free_model_daily_requests.{used,limit,remaining}` | 官方明确 | 与我们面板的 50 次/天一致。**2026-11-18 起面板的"今日已用"直接读官方这个字段**（官方按发出的请求数计、含失败；台账只记成功，两者口径本就不同），读不到时退回台账并在面板标注"本地台账" |
| 智谱 BigModel | 官方"速率限制"页**只讲并发不讲 RPM**：并发数按"用户权益等级 × 模型"划分，具体值要登录看控制台「速率限制」页；错误码 1302=触发账户速率限制、1305=平台过载。免费模型 `glm-4.7-flash`：完全免费、上下文 **200K**、最大输出 **128K**；2026-01-19 官方公告 GLM-4.7-Flash 取代 GLM-4.5-Flash | 官方含糊（并发数字不给公开值） | 我们面板把智谱写成"**按分钟限流**"是**不准确的**——它是按并发限流。已把目录文案改成"按并发限流，上限看账户速率限制页" |
| 腾讯云 TokenHub | 官方"新人免费体验包"（最近更新时间 2026-11-16 19:32）：**所有语言模型各 100 万 Tokens 免费体验额度，有效期 1 年**；多模态理解模型同样 100 万 tokens / 1 年；**免费额度在主账号维度生效、同账号下所有模型共享**；每账号每模型仅可领一次；优先扣免费额度，未开后付费则用完自动停服；本期活动截至 **2026-12-31** | 官方明确 | 与我们记的"新人 100 万 tokens"方向一致，但目录里漏了三个限定：**按模型各 100 万、有效期 1 年、活动 12-31 截止**。已补进 note；这也意味着 MiniMax-M3.1-Flash @ TokenHub 是"一次性额度"而不是"每天会刷新"，榨干它没有日复用的价值 |
| NVIDIA NIM / build.nvidia.com | 官方**没有公开的统一限流页**；开发者论坛里官方回复一致口径：免费层 **1,000 credits + 40 RPM**，且"free tier 不支持申请提升"，要更高只能付费部署 | 官方含糊（数字只散落在论坛答复） | 与 2026-11 记的"40 RPM"一致。**但 `NVIDIA_API_KEY` 从未配置**，这条现在是"代码就绪、跑不通" |
| 硅基流动 SiliconFlow | 官方 pricing 页动态渲染，未登录读不到赠额数字；第三方实测（2026-08-09）称 L0 免费档约 16 个模型可白嫖 | 查不到 | 维持"待核实"。当前只放在日常池，不进批量主力，判定不变 |
| MiniMax 开放平台 | 官方 M-Plan 常见问题：高峰时段**动态限流**，"超出后会限流，通常约 1 分钟恢复"；官方明确建议生产环境用按量付费 | 官方含糊 | `MINIMAX_API_KEY` 未配，未接入。要接就得先决定是不是走 M Plan 订阅 |
| AMD Radeon AI（Token Factory） | 页面是登录后的 SPA，公开页给不出稳定数字；沿用 2026-11-10 实测：公共免费通道约 **10 USD 等值/天**，points 是相对用量不是扣费（DeepSeek-V4-Flash：输入 0.14 / 输出 0.28 pts 每 1M tokens） | 查不到（需登录账户页） | 无变化。今天两条 Radeon 通道 `used=0`——批量顺序排 12/13，还没轮到 |
| WorkBuddy / 千问办公 本机网关 | 额度由桌面客户端管理，公网侧读不到精确数字 | 官方含糊（非公开平台） | 面板原来写"按分钟限流"是误导，11-17 只改了看板，**设置页这一处 11-18 一并改成"额度由电脑客户端管理"** |

### 面板数字与手算的核对（不放过差异）

面板 `workersai-llama used=562 / 10000 neurons`，而第二节手算"201 次 ≈ 1,189 neurons"。差异已查明，不是漏计：
面板按 **UTC 自然日**（00:00 UTC = 北京 08:00）统计，昨晚 16:30–24:00 UTC 那部分记在前一个 UTC 日；
按官方费率（入 13,778 / 出 26,128 neurons 每 1M）复核当前窗口 76,565+5,122 中落在窗口内的部分 ≈ 560 neurons，与面板一致。
**结论：neurons 台账可信，10k/天的余量还很多（今晚整晚约用 10–15%）。**

### 这轮官网核实带来的三个动作（2026-11-18 已全部落地）

已做：魔搭口径改魔粒制（目录 + `/api/quota` 详情 + 批量顺序注释 + 重写的锁定测试）；
智谱、腾讯、本机网关的额度文案按官方口径改准；额度目录核实日期统一刷到 2026-11-18。

Owner 当天拍板的两项已改：

① **Workers AI 批量主力换成 `llama-3.1-8b-instruct-fp8-fast`。** 官方费率（2026-11-12 版文档）：
入 4,119 / 出 34,868 neurons per 1M（原 `-fp8` 是 13,778 / 26,128）。按当晚真实 token 结构
（每次约 381 入 / 26 出）折算：原档约 5.9 neurons/次，fast 约 2.5 neurons/次——**同样 10k 额度多跑约 2.4 倍**。
盈亏点在"输出超过输入的 1.1 倍"，我们的批量输出只占输入 6.7%，离得很远。
改动同时处理了换名带来的账目问题：额度目录用 `model_prefix` 认领新旧两个模型名的历史行，
费率按 `rate_variants` **逐行**取当时那个模型名的单价——不这么写，历史用量会被新单价重算，数字看着合理其实是假的。

② **OpenRouter 的"今日已用"改读官方 `GET /api/v1/key` → `data.free_model_daily_requests.{used,limit,remaining}`。**
官方按"发出过多少次免费请求"计数（含失败），我们的台账只记成功调用，两边口径本就不同，官方那个才是限流的真实依据。
实现为官方优先：读到了就标「官方实时」，读不到（没配 Key / 网络失败 / 字段缺失）就退回台账并标「本地台账」，
**绝不把台账数冒充成官方数**。这条查询本身不写台账、不占额度。

来源（点开可核）：
[Cloudflare Workers AI 定价](https://developers.cloudflare.com/workers-ai/platform/pricing/)、
[魔搭 API-Inference 使用限制](https://www.modelscope.cn/docs/model-service/API-Inference/limits)、
[魔搭魔粒体系说明](https://www.modelscope.cn/docs/magicube/intro)、
[OpenRouter Limits](https://openrouter.ai/docs/api_reference/limits)、
[智谱速率限制](https://docs.bigmodel.cn/cn/api/rate-limit)、
[智谱 GLM-4.7-Flash](https://docs.bigmodel.cn/cn/guide/models/free/glm-4.7-flash)、
[腾讯云 TokenHub 新人免费体验包](https://cloud.tencent.com/document/product/1823/130053)、
[NVIDIA 论坛限流答复](https://forums.developer.nvidia.com/t/request-to-increase-nvidia-nim-api-rate-limit-40-200-rpm/379653)、
[MiniMax M-Plan 常见问题](https://platform.minimax.cn/docs/m-plan/faq)。

---

## 六、维护口径

- 这份文档只在"接了新的 / 作废了旧的 / 官网口径变了"三种情况改，平时不动。
- 探针会真的消耗每条通道一次调用（免费额度），默认 `scope=free` 全量体检一轮约 10 次；
  排查单条用 `scope=key:通道名`。
- 台账口径：失败行不计消耗；token 有 `token_source='api'/'estimated'/'unavailable'` 三种来源，
  面板显示"含估算 N 次"。
- 冷却记录：`/api/ai/router` 的 `cooling` 与每行 `cooling_until` 如实显示；
  网关重启或客户端重新登录后，面板「清掉冷却记录」（`POST /m/api/daily/order {action:"clear_cooldowns"}`）立刻恢复原位。

---

## 七、本机新增的统一智能网关（57900）与 LifeOS 的取舍（2026-11-18）

Qoder IDE 那侧新起了一个「统一智能网关」`smart_gateway.py`（127.0.0.1:57900），把 WorkBuddy 与千问两条线
合并成一份模型清单，并自带**健康度记忆降级**：`hy4flash-free → qwork-auto → deepseek-v4.1-flash-sg`，
429 会解析报错里的 `reset at … UTC+8` 精确冷却、5xx 冷却 5 分钟，响应头 `X-Smart-GW-Served-By` 标明实际服务者。

**LifeOS 不改连它，两条本机通道继续直连 57891 / 8787。** 两个理由，都不是嫌新：

1. **它的最后一档扣 WorkBuddy 积分。** LifeOS 的硬口径是"只用免费额度，免费失败就暂缓，绝不回落付费"，
   把命运交给一个会自费兜底的网关，等于让后台批量悄悄花他的积分。
2. **台账归属会失真。** 智能网关按入口模型名选链，LifeOS 请求 `hy4flash` 时可能被另一档服务，
   D1 里写的 provider/model 就不再是实话——而"谁真的服务了这一句"正是这套系统唯一能复盘的证据。

**借的是思路，不是链路**：LifeOS 自己在 `model-router.js` 里实现了同一套健康度记忆（`dq:cool:v1`），
日常链和批量链都吃——429/5xx/超时的通道自动挪到链尾、到点或被试成功一次即回原位；
只挪不删，全池都在冷却时退回原顺序，绝不把池子判死。面板与 `/api/ai/router` 都会如实写出冷却截止时刻。

同时新增一条本机通道 `workbuddy-free`（模型 `hy4flash-free`，倍率 0、不扣积分，实测 200 / 3.9s），
排在日常第三、批量垫底：日常顺序仍然是他定的 hy4flash 第一、qwork-auto 第二，
新增档只负责"当天会员额度撞壁后先在自家兜一层，再跨平台"。

**明天要人做一件事**：千问通道的 refresh token 已过期、access token 约剩几十小时。
失效后 LifeOS 会自动跳过它（不影响其它通道），但要恢复得靠本机操作：
① 打开千问办公客户端重新登录；② Buddy2api 管理页（127.0.0.1:8787）→ 账号 → 重新检测/导入；
③ 回 LifeOS 面板点一下「清掉冷却记录」。

---

## 八、"要不要给魔搭做一键签到"——研判（2026-11-18）

Owner 问：魔搭日额度掉到约 250 次之后，每天签到能不能补回来、值不值得做个一键签到工具、要不要集成进 LifeOS。逐条查实后**结论是不做自动签到**，理由按重要性排：

**① 官方口径里根本没有"签到"这个动作。** [魔粒体系说明](https://www.modelscope.cn/docs/magicube/intro)（文档数据 2026-11-17）全页搜"签到"零命中，写的是「注册并登录……**每日登录即可获取** 200 魔粒」「绑定阿里云……**每日登录即可使用** 50 魔粒」，官方公告 [435591](https://modelscope.cn/posts/435591) 同措辞。第三方实测（[magpie#3221](https://github.com/yetone/magpie/issues/3221)，2026-10 大陆站）证实发放是**登录的副作用**、幂等、没有按钮可点。
→ 所以"一键签到"实际是"一键替你登录"，要重放的是他的网页登录态。

**② 收益太小。** 每日实际能稳定拿到的就是登录 200 + 阿里云 50 = **250 魔粒 ≈ 250 次**（本模型 1 魔粒/次）。
而批量主力换成 Workers AI 的 `-fast` 变体后，10,000 neurons/天 按我们的 token 结构能跑 **≈4,800 次/天**——魔搭这 250 次只占 **约 5%**。
其余来源（点赞收藏 2/次·日上限 10 次、发 AIGC 作品 10/次·上限 10、发 LoRA 10/次·上限 5）都要求产出真实内容且浏览量≥1，对纯后台调用没意义；AIGC 搭子 Lv1 起才有每日 20-120 魔粒，门槛是累计训练≥10 个模型。

**③ 风险不对称。** 要自动化就得把 `m_session_id` 这类网页登录凭据放进 Cloudflare Workers；而登录链路本身挂着阿里 baxia 风控 + 滑块（`cf.aliyun.com/nocaptcha`），程序化登录几乎必然撞验证码。
官方文档明写「如平台检测到恶意行为，将视情况**冻结相应用户权益**，并将其**列入黑名单**」。为一个 5% 的额度增量去赌整个账号，不划算。
旁证：网上已有的第三方"魔搭签到"skill 被安全平台标为 High risk（含凭据外传链），另有用户抱怨"今日已领完/入口藏得深"，说明这条链路本身就不稳。

**④ 而且这个需求不需要自动化就能满足。** 官方 OpenAPI 规范（[.well-known/openapi.json](https://www.modelscope.cn/.well-known/openapi.json)）里 Magicube 标签下有正式余额端点
`GET https://modelscope.cn/openapi/v1/magicubes/balance`，**鉴权用的就是已经在生产 Secret 里的那把 API Token**。
已接入：面板与 `/api/quota` 现在显示真实魔粒余额（2026-11-18 实测 **249**，缓存 2 分钟），
所以"今天魔粒到没到"是一个看得见的数字，不需要靠脚本去猜或去领。

**顺带纠正我们自己的旧记录**：以前写「社区行为另发 90 天长期魔粒」只对一半——
影响力激励、邮箱/介绍/主页完善、邀请好友确实是 90 天**长期**；但**点赞收藏（2/次）和发 AIGC 作品/模型（10/次）是 24 小时短期**。
另外"当日有效"不是 0 点清零，而是**自发放时刻起 24 小时滚动**，且消耗时系统自动优先扣最临近过期的，不结转。

**留一个待办（不影响使用）**：`AI_RESOURCE_CATALOG` 里没有 modelscope 这一条，
导致档案闸门 `providerArchiveGate("modelscope")` 返回 false，而每日批量与额度目录都在用它。
这是既有的配置缺口，补它等于改档案权限策略，要 Owner 点头再动。
