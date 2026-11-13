# 文档身份与生命周期（2026-11-10 起）

> 这是 `documents` 的权威口径。以后任何窗口、任何脚本写入前先读这一页。
> 目标只有一句：**同一件事只有一个当前有效版本（canonical）；旧版、补充版留在库里，但不进默认检索。**

## 1. `documents` 上的身份字段

| 字段 | 取值 | 含义 |
|---|---|---|
| `logical_key` | 文本 | 同一件事的唯一键。同一 key 只能有一个 `canonical=1` |
| `layer` | `raw / curated / derived / system` | 原始流水 / 提纯层 / AI 派生 / 系统元文档 |
| `authority` | `L1 / L2 / L3 / L4` | 本人确认 / 一手 / 派生 / 参考 |
| `canonical` | `0 / 1` | 是否当前有效版本 |
| `quality_state` | `draft / verified / canonical / supplement / archived` | 质量与生命周期状态 |
| `batch_id` | 文本 | 哪一批产出，如 `qwen_20261106`、`code_20261109` |
| `source_model` | 文本 | 哪个模型/工具产出，如 `qwen-office`、`deterministic-code` |
| `supersedes_doc_id` | 文本 | 它替代了哪一篇 |
| `meta_note` | 文本 | 回填/迁移备注 |

唯一索引：

```sql
CREATE UNIQUE INDEX idx_documents_logical_canonical
  ON documents(logical_key) WHERE canonical = 1 AND logical_key IS NOT NULL;
```

## 2. 当前回填结果（2026-11-10 生产实测）

| 项 | 数量 |
|---|---:|
| 总文档 | 491 |
| canonical | 432 |
| 非 canonical | 59 |
| 其中 supplement | 20 |
| 其中 archived | 39 |
| 重复 canonical | 0 |

分层：`raw 255 / curated 150 / derived 46 / system 40`。

具体判定：

- 微信逐条清洗版 → `raw / L2 / canonical=1`（留库、默认不进检索）
- 微信分析报告 → `curated / L3 / canonical=1`
- 两代庄/团团多维报告：`1106`（千问模型抽取）→ `canonical=1 / qwen_20261106`；`1109`（确定性代码抽取，已记录约 10–15% 维度误判）→ `canonical=0 / supplement / code_20261109`
- 总时间线、人物画像：`v2` → canonical；`v1` → archived
- 36 份 `SYSTEM_STATUS-*`：只有最新 `SYSTEM_STATUS-20261105-125909.md` 是 canonical，其余 archived
- `manual`、`correction`、回忆录正本、OCR 页、账单、健康、小红书等：按分类回填为 canonical
- `_进度.md`、`校验报告`：archived，不参与默认检索

## 3. 写入规则（所有入口共用）

两个上传入口 `/api/upload` 与 `/api/kit/upload` 都走 `src/document-meta.js` 的
`deriveDocumentMeta → prepareMetaForInsert → insertDocumentRow`，不再各写一条 INSERT。

- 不传身份字段时，由 `title / category / path` 自动推导；
- 同一 `logical_key` 的新 canonical 写入前，旧 canonical 在同一 batch 内改成
  `canonical=0 / quality_state='archived'`；
- 插入失败则 batch 回滚，旧版不会被误归档；
- 系统状态上传会比对标题时间戳：旧快照不能顶掉最新一份；
- 直接往 D1 插 `documents`、不给身份字段的新行，默认 `canonical=0 / draft`，**不会进默认检索**。

外部批次（WorkBuddy/QCoder）可以显式传：

```json
{
  "logical_key": "微信|庄|多维报告|工作日程",
  "layer": "derived",
  "authority": "L3",
  "canonical": 0,
  "quality_state": "supplement",
  "batch_id": "code_20261109",
  "source_model": "deterministic-code"
}
```

## 4. 检索规则

`contentSearch`（档案库/`/api/search`）、`queryDocsOnce`（RAG）、deck 取正文、
分段索引构建、`docsOf`、`guideGet` 默认都带：

```sql
canonical = 1 AND quality_state IN ('verified','canonical')
```

`supplement` 与 `archived` 仍可通过升档/显式路径取用，但不会抢默认 top-3。
KV 索引已按同一条件重建（2026-11-10 版本 `v20261110103417`，252 篇）。

## 5. 运维命令

```bash
# 分布
wrangler d1 execute lifeos-v2 --remote --command \
  "SELECT layer, canonical, quality_state, COUNT(*) n FROM documents GROUP BY 1,2,3"

# 重复 canonical（必须为 0 行）
wrangler d1 execute lifeos-v2 --remote --command \
  "SELECT logical_key, COUNT(*) n FROM documents WHERE canonical=1 GROUP BY logical_key HAVING n>1"

# 重建 KV 索引（只读 D1，写 KV）
node scripts/build_deck.mjs --fetch
node scripts/build_deck.mjs --build
node scripts/build_deck.mjs --publish
```

## 6. 回滚

本次改动只加列、回填、建索引，不删任何文档。

- 数据还原点：`C:\Users\13071\Documents\lifeos-backups\2026-11-10\lifeos-v2-pre-meta.sql`
  （SHA-256 见同目录 `.sha256.txt`）
- 代码回滚：`wrangler deployments` 回到上一版 Worker（迁移本身可保留，旧代码不读新列也能运行）
- 不要用 `DELETE` 清旧版本；正确做法是把 `canonical` 改 0、`quality_state` 改 `archived`。
