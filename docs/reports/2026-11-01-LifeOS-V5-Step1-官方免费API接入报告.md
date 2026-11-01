# LifeOS V5 第 1 步 · 官方免费 AI API 接入报告

日期 2026-11-01　版本 `0.9.0-aigateway`　提交 `15e463e`　部署 `e6cc0506-f0c4-4aa9-9ce6-3879128adc4f`

## 已接入

Workers AI 免费池（经 `ai` 绑定调用，无需密钥、不新增付费服务）：`@cf/zai-org/glm-4.7-flash`（轻量首选）、`@cf/qwen/qwen3-30b-a3b-fp8`、`@cf/meta/llama-3.1-8b-instruct-fp8`。DeepSeek Flash 为唯一付费模型，承担深度任务与兜底；不存在也不路由到 Pro。

## 暂不可用

Groq、OpenRouter、SiliconFlow、智谱、阿里百炼、Cerebras 已登记未启用：缺密钥，额度与数据条款未官方核实（表中标"待核实"）。它们 `archiveAllowed=false`，即便配密钥也拿不到档案内容。

## Gateway 与路由

`src/ai-gateway.js` 统一入口，`aiChatJson` 签名不变，既有链路零改动。轻量走免费、深度走 DeepSeek；含超时、有限尝试、429/5xx/空响应分类、失败冷却、自动兜底、隐私闸门。实测发现 Workers AI 不支持 `response_format`（发送即返回空内容），已改为仅用提示词约束 JSON。

## 用量与成本

新增 `lifeos_ai_usage`（迁移 0012，只存元数据）。记录时间、模型、提供商、任务、Token、成败、失败原因、是否免费、实际费用、是否兜底；拿不到 Token 记 NULL 并标 `unavailable`。付费预算默认日 ¥0.5、月 ¥5（`AI_DAILY_BUDGET_CNY`/`AI_MONTHLY_BUDGET_CNY` 可调），耗尽停付费、免费继续。只读接口 `/m/api/ai/status`、`/usage`、合成文本探针 `/probe`。

## 测试

离线单测 27 项通过（Gateway 11 项覆盖路由、隐私闸门、预算硬停、兜底、重试上限、用量脱敏）。真实验证：轻量探针两次均落 Workers AI、成本 ¥0；深度探针落 `deepseek-flash`、¥0.0001、无 Pro。既有功能回归 9 项通过（记录鉴权与校验、旧快速查询、助理统计与无结果保护、L3 计划卡、手机端页面）。密钥不出现在接口与日志中。

## 需要你配置

本步无需新增密钥即可运行。将来启用第三方免费模型时再 `wrangler secret put GROQ_API_KEY` 等，并先核实额度与数据条款。

## 遗留

未把 Workers AI 的 neuron 余量折算进统计（免费额度按 neuron 计）；D1 迁移账本不完整（仅 8 条记录对 11 个文件），故 0012 单独执行而非 `migrations apply`，建议补账；助理 L1/L2/L3 暂仍按深度走 DeepSeek 以保住 V1.1 答案质量；验证遗留 27 行合成探针元数据未清理。
