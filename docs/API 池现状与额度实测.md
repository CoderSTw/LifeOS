# LifeOS · API 池现状与额度实测（2026-11-18）

这份回答四个问题：**接入了哪些、曾经想接哪些后来作废、现在实测哪些跑得通、官网最新额度是多少**。
代码/线上部分全部来自本仓库源码与生产探针、用量台账的实测；官网数字的核对时间写在这一节开头，查不到的会明说"查不到"。

---

## 一、模型通道：现在接入了什么

代码里注册、生产 Secret 已配、真实参与路由的通道（`/api/ai/router` 实读，2026-11-18）：

| 通道 | provider / model | 层级 | 用在哪 | 实测状态 |
|---|---|---|---|---|
| WorkBuddy 网关 | `workbuddy` / hy4flash | 免费 | **日常第一**（你的准则），批量垫底 | 探针 200 / 1.9s |
| 千问办公网关 | `qwen_gw` / qwork-auto | 免费 | **日常第二**，批量垫底 | 探针 200 / 3.4s |
| 智谱 GLM-4-Flash | `zhipu` / glm-4-flash-250414 | 免费 | 日常池 + 小任务链首选（7 天 678 成 674） | 探针 200 / 0.5s |
| 硅基流动 Qwen3-8B | `siliconflow` / Qwen/Qwen3-8B | 免费 | 日常池 | 探针 200 / 4.3s |
| 魔搭 Qwen3.8-Flash-Next | `modelscope` / Qwen/Qwen3.8-Flash-Next | 免费 | **批量第二**（2000 次/天） | 探针 200 / 3.5s；真实调用慢（24–27s/次）但全成功 |
| OpenRouter 免费路由 | `openrouter` / openrouter/free | 免费 | 日常兜底 | 探针 200 / 0.7s |
| 腾讯 MiMo v2.6 Flash | `tencent` / mimo-v2.6-flash | 免费 | 日常池尾（带长上下文 15s 就放弃） | 探针 200 / 2.1s |
| AMD Radeon DeepSeek-V4-Flash | `radeon` / DeepSeek-V4-Flash | 免费 | 档案问答兜底（批量第 7 位） | 探针 200 / 6.0s |
| **Workers AI（绑定）** | `workersai` / @cf/meta/llama-3.1-8b-instruct-fp8 | 免费 | **批量第一**（10k neurons/天共享） | 绑定探针 ok / 1.0s；当晚 201 次全成功 |
| Radeon Qwen3.8-27B | `radeon_qwen` / Qwen3.8-27B | 免费·手动 | 通用/代码手动选 | 探针 200 / 1.2s |
| 腾讯 TokenHub MiniMax | `tencent_mm` / minimax-m3.1-flash | 免费·小任务链 | 意图分类第二 | 探针 200 / 2.8s（**11-18 才恢复**，见第四节） |
| 魔搭 MiniMax-M3 | `modelscope` + MiniMax/MiniMax-M3 | 免费·小任务链 | 意图分类第三 | Secret 复用魔搭 Key，未单独实测 |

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
| 魔粒当调用额度 | 2026-11-10 纠正 | 魔粒是算力点数不是调用次数，误报"50 魔粒将尽" | 额度页改按 2000 次/天口径 |
| 本地 PP-OCR 换代（v3→v6） | 2026-11-05 实测 | 总产出几乎不涨（约 +0.2%），碎渣依旧 | 转百度在线高精度；本地结果降为对照附录 |
| NVIDIA NIM / MiniMax 官方 | 未作废，但一直没配上 | Secret 从未写入；且 11-17 之前代码里还有嵌套错位让它们读不到 | 代码已修通，等 Key |

---

## 四、这轮梳理顺手修掉的两个盲区

1. **小任务链专属通道探针永远探不到**：`tencent_mm`/`nvidia` 这类只在 SMALL_CHAIN 里，
   探针按 FREE+GENERAL 过滤，想验收"这条通不通"都没办法。已修：点对点探针
   （`scope=provider:x` / `key:x`）现在覆盖小任务链（付费档仍只在 `scope=all` 才发请求）。
2. **配置表嵌套错位**（上一轮已修）：NVIDIA / 腾讯 TokenHub / MiniMax 官方三条曾嵌在
   DeepSeek 格子里读不到。修好后 `tencent_mm` 首次探针 200（2.8s）。

---

## 五、官网最新额度核实

（核对时间与逐家来源见下；置信标注：官方明确 / 官方含糊 / 查不到。）

<!-- QUOTA_SECTION -->

---

## 六、维护口径

- 这份文档只在"接了新的 / 作废了旧的 / 官网口径变了"三种情况改，平时不动。
- 探针会真的消耗每条通道一次调用（免费额度），默认 `scope=free` 全量体检一轮约 10 次；
  排查单条用 `scope=key:通道名`。
- 台账口径：失败行不计消耗；token 有 `token_source='api'/'estimated'/'unavailable'` 三种来源，
  面板显示"含估算 N 次"。
