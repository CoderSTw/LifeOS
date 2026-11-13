# 检索契约与回归门禁（2026-11-10）

> 目标：每次回答都能复盘“走了哪几条召回路径、停在哪一层”；每次改权重、换索引、换模型，
> 都必须过同一套 40 问评测，不降才保留。

## 1. 版本与入口

- 契约版本：`retrieval-v1-20261110`（`src/retrieval-contract.js`）
- 只读探针：`GET /api/rank-probe?q=...`
  - 跑完整 `retrieveForChat`（deck + SQL + RRF + MMR）
  - 不调模型、不写 D1，只读 D1/KV
  - 返回 `tier / stage / trace / hits`
- 评测：`node scripts/eval_retrieval.mjs`
  - `--gate`：低于阈值 exit 1
  - `--json`：机器可读
- 部署门禁：`npm run gate`（`npm test` + 40 问评测）

## 2. 分层与阶段

`tier`（证据来自哪层）：

| 值 | 含义 |
|---|---|
| `curated` | 只命中提纯层 |
| `deck` | deck 倒排先命中 |
| `curated+deck` | deck 与 SQL 融合 |
| `curated+stream` | 提纯层不足，放开逐条聊天/逐笔 |
| `curated+events` | 补查已确认事件 |
| `curated+chat_reports` | 补查聊天派生报告（最多 3 篇） |

`stage`（停在检索链的哪一步）：

`no_entity / empty / error / phrase / deck / deck+sql / synonym / bigram / stream / events / chat_reports / phrase+fts`

## 3. 硬限制

| 项 | 值 | 位置 |
|---|---:|---|
| deck topK | 14 | `RETRIEVAL_LIMITS.deckTopK` |
| SQL 候选 | 24 | `RETRIEVAL_LIMITS.sqlLimit` |
| 最终候选 | 12 | `RETRIEVAL_LIMITS.finalHits` |
| MMR 保留 | 5 | `RETRIEVAL_LIMITS.mmrKeep` |
| 聊天报告升档上限 | 3 | `RETRIEVAL_LIMITS.chatReportCap` |
| 升档阈值 | < 2 条 | `RETRIEVAL_LIMITS.minRowsBeforeEscalation` |

默认只看 `canonical=1 && quality_state IN ('verified','canonical')`。契约版本与限制集中在一处，
`index.js` 不再散落 `"curated+stream"` 这类字符串。

## 4. 评测集

- 文件：`tests/fixtures/retrieval_eval.json`
- 规模：40 问，5 类各 8 题：事实 / 叙事 / 关系 / 统计 / 跨源
- 判命中：`want` 中任意一个词出现在 title 或 snippet 中
- 指标：Recall@3、MRR@5，按类别拆分
- 阈值：R@3 ≥ 90%，MRR@5 ≥ 0.80（2026-11-10 基线）
- 评测集结构由 `tests/retrieval-contract.test.mjs` 钉住，删题/放水会直接红

### 2026-11-10 基线

| 指标 | 结果 |
|---|---:|
| 总 Recall@3 | 90.0%（36/40） |
| 总 MRR@5 | 0.825 |
| 事实型 | R@3 87.5% / MRR 0.813 |
| 叙事型 | R@3 100% / MRR 0.833 |
| 关系型 | R@3 100% / MRR 1.000 |
| 统计型 | R@3 87.5% / MRR 0.817 |
| 跨源型 | R@3 75% / MRR 0.629 |

### 已知失败（不是评测错，是检索/词表/排序尚未做好）

| 题号 | 问题 | 初步方向 |
|---|---|---|
| F08 | “哪所大学”只排到第 4 | 大学同义词/标题加权 |
| S04 | 2025 体检没进 top-3 | 健康文档权重/“体检过”切词 |
| X02 | 买房与银行流水没进 top-3 | 跨源融合与账单权重 |
| X06 | 体检与就诊没进 top-3 | 健康文档权重/“就诊”切词 |

这些不是“把期望值改低”就能解决的；改词表或权重后用 `npm run gate` 重测，R@3 不降才保留。

## 5. trace 形状

```json
{
  "version": "retrieval-v1-20261110",
  "canonical_only": true,
  "terms": ["父亲"],
  "tier": "curated+deck",
  "stage": "deck+sql",
  "found": true,
  "paths": ["deck", "sql"],
  "counts": { "deck": 3, "sql": 12, "synonym": 0, "bigram": 0, "stream": 0, "events": 0, "chat_reports": 0, "final": 5 },
  "ms": 524
}
```

`/api/rank-probe` 与 `/api/ai-chat`、`/api/ai-chat/stream` 的回答里都带 `trace` / `retrieval_trace`。
排查“为什么答错”时先看它：是没召回、只走 deck、还是升档到了流水层。
