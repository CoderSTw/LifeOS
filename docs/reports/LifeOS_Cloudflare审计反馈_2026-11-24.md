# LifeOS × Cloudflare 审计反馈（精简版）

**最重要的发现**
1. 后台在干活，用户收不到——cron 每 10 分钟真实运行，但 12 个 job 当日 8 个空转，产出（239 条候选）无触达出口。
2. 历史线索复核：`lifeos_event_person`、`lifeos_document_version`、`lifeos_reminder` 均为 0 行；`body_md` 721/721 全空（正文在 `content`）；两套模型路由仍并存。候选提取→确认→入库闭环真实存在（`pinned_facts` 110 条），卡点是吞吐不是缺流程。
3. 家庭网关 `gw-wb/gw-qw` 公网暴露且 Access 应用数为 0；备份仍无异地副本（R2 被支付验证阻塞，不必等它）。

**最值得新增的三项能力（全免费）**
1. **Queues**：10,000 操作/天免费，把 chunk 抽取/摘要/查重从 cron 轮询解耦，原生重试+死信；D1 仍是任务真相。
2. **Web Push 主动交付**：补上主动系统最后一米（iOS 要求已装 PWA，条件吻合，需真机验证）。
3. **Access 保护两个网关 hostname**（Service Token 放行 Worker，手机端零感知）——性价比最高。
   注：Workflows 适合"等确认"的记忆流水线与 Agent 长任务，但建议先用 Queues 跑顺再接（P2）。

**最大风险/限制**
备份单盘单地；Free 子请求 50/请求仍制约全量向量化（721 篇全量嵌入超 Vectorize 免费额度 8 倍，只做 curated 层小索引才可行）；KV 写余量与 D1 行写用量 Dashboard 不可查，待确认。

**下一步建议（顺序）**
P0：GitHub 加密备份 + Access 网关 + body_md 收口 → P1：Queues 改造批处理、推送验证、事件↔人物回填、候选分批、路由合并 → P2：Workflows/检索 A/B 验证后再定。全程零边际成本。

详细论证见 `docs/reports/LifeOS_Cloudflare能力地图与接入可行性审计_2026-11-24.md`。
