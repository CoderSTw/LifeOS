# LifeOS OpenRouter 接入与连通验收报告

日期：2026-11-02
生产环境：Cloudflare Worker `lifeos-mvp`，版本 `1.3.0-ux2`，部署 ID `cc032a36-7dc4-456a-a473-de697df90e89`
接入范围：**最后兜底的免费通用通道；不读个人档案；不自动切付费**

---

## 1. 结论

OpenRouter 已接入并测通。你担心免费模型排队，所以没有让它参与常规排序：

- **智谱 GLM-5.3-Flash → 智谱 FlashX → Workers AI** 是常规免费池；
- **OpenRouter 排在最后**，只有前面的常规免费通道都不可用时才会被尝试；
- 它是一次性的“最后兜底”：常规免费尝试次数上限是 4，OpenRouter 不受这个上限阻挡，但只会试一次；失败就结束，不会无限重试；
- `can_read_archive=false`，个人档案不会发给 OpenRouter。

生产实测：

- 固定模型 `google/gemma-4-31b-it:free` 首次探针被上游 429（“temporarily rate-limited upstream”），验证了你说的排队/限流风险；
- 改用 OpenRouter 的免费模型路由器 `openrouter/free` 后探针成功：`ok=true`，约 6.1 秒、99 tokens，实际路由到 `dots-studio/dots-3-note-preview:free`；第二次探针也成功（约 6.2 秒、166 tokens），实际路由到 `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`，说明这个路由器每次可能落到不同的免费模型；
- `/m/api/models/overview` 显示 OpenRouter 已配置、`can_read_archive=false`；
- 实际普通问句仍由智谱 Flash 回答（OpenRouter 没被触发），符合“最后才用”的要求。

---

## 2. 配置

- `OPENROUTER_API_KEY`：由你在本机通过 `wrangler secret put` 写入，未进入聊天/代码/Git。
- `OPENROUTER_MODEL=openrouter/free`：免费模型路由器，自动选择当前可用的免费模型；可能排队，适合最后兜底。
- 接入地址使用内置默认 `https://openrouter.ai/api/v1`，无需额外配置。
- 没有使用付费模型，没有新增付费预算；OpenRouter 在 LifeOS 里仍标记为 free，成功调用不会计入付费额度。

---

## 3. 路由与“最后兜底”实现

### 3.1 顺序

免费池按优先级排序：

1. 智谱 GLM-5.3-Flash（priority 10）
2. 智谱 FlashX（priority 11）
3. Workers AI GLM-4.7-Flash / Qwen3 / Llama（priority 30–32）
4. 其他已配置的第三方免费通道（priority 50–53）
5. **OpenRouter（lastResort，priority 90）**

未配置的提供商在进入候选列表前就被过滤，不再占用重试次数。

### 3.2 最后兜底不受 4 次上限阻挡

常规免费候选最多尝试 4 次；OpenRouter 带 `lastResort` 标记，排序在所有常规免费候选之后，并且即使常规尝试已达 4 次，仍允许它再试一次。只试一次，不会循环。

### 3.3 自动降级

- 常规通道成功时，OpenRouter 不会被调用，避免免费模型排队拖慢日常问答。
- 常规通道全部失败时，OpenRouter 作为最后一次机会；如果它也失败，按原有规则结束（轻量模式可再兜底到付费 DeepSeek，但需要预算允许；不会静默切付费）。
- 连续失败的模型会进入 5 分钟冷却，避免每次都撞同一个限流的免费模型。

---

## 4. 测试证据

- `npm test`：**136 项通过、0 失败**。其中 `tests/ai-provider.test.mjs` 11 项，覆盖：
  - 配置读取；
  - 智谱优先顺序；
  - 带档案上下文排除智谱；
  - 指定 FlashX 探针；
  - Flash 429 后自动改用 FlashX；
  - 智谱两条失败后尝试 OpenRouter；
  - **常规免费通道试满 4 次后，仍尝试 OpenRouter 一次**；
  - 未开启第三方通用开关时不路由智谱；
  - 缺 Key、缺模型、未知提供商。
- 生产 OpenRouter 探针：
  - 固定 Gemma：429，上游限流；
  - `openrouter/free`：两次 `ok=true`；第一次约 6.1 秒、99 tokens，实际模型 `dots-studio/dots-3-note-preview:free`；第二次约 6.2 秒、166 tokens，实际模型 `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free`。路由器每次可能落到不同免费模型。
- 生产模型页：OpenRouter 显示已配置、不读个人档案，列表位置在常规免费通道之后。
- 实际普通问句：仍由智谱 Flash 回答，OpenRouter 未被触发，符合“最后才用”。
- 没有在生产端注入故障来触发回退；最后兜底路径由单元测试覆盖，生产端只验证 OpenRouter 本身可用。

---

## 5. 边界与未做

- **免费模型会排队/限流**：`openrouter/free` 是路由器，实际落到哪个免费模型由 OpenRouter 决定；延迟可能到 6 秒以上，质量不固定。它只适合最后兜底，不适合作为主通道。
- **每日次数**：OpenRouter 官方 FAQ 说明余额低于 10 credits 时免费模型约 50 次/天，≥10 credits 时约 1000 次/天；以官方页面为准，LifeOS 不代查。
- **不读档案**：`archiveAllowed=false`，档案上下文请求在网关层排除 OpenRouter。
- **不自动切付费**：只使用免费模型；如果免费模型不可用，不会改用你的 OpenRouter 付费模型或 DeepSeek。
- **没有系统推送**：本轮没有新增通知渠道。
- **实际回退未在生产触发**：要触发需要让智谱和 Workers AI 同时失败，未在生产注入故障；单元测试覆盖了该路径。

---

## 6. 下一步

三项已完成，无必须动作。可选：

1. 想固定某个免费模型（例如中文更好的 `xingchen-agi/xing4.0-29b-a4b:free`），改 `OPENROUTER_MODEL` Secret 即可；固定模型可能更容易被上游限流。
2. 想给 OpenRouter 增加余额/限流查询：OpenRouter 提供 `GET /api/v1/key`，但需要你在服务端读取 Key；当前未接。
3. 想把 OpenRouter 从“最后兜底”改成“常规第三位”：改 `lastResort`/`priority` 即可，但会重新引入排队拖慢日常问答的风险。
