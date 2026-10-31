# Phase 4 · 正式导入执行计划

> 生成时间：2026-10-31
> 性质：**未来执行时照此操作。本轮不执行。**
> 前置阅读：《Phase4_正式数据映射字典.md》第十节（建表 SQL）、《Phase4_全量与增量同步设计.md》第三～五节

---

## 一、前置条件（缺一不可，全部为阻塞项）

| # | 条件 | 当前状态 | 谁来定 |
|---:|---|---|---|
| 1 | 本人明确授权"开始第一次真实导入" | ⬜ 未授权 | 本人 |
| 2 | 敏感分级确认（`sync_level` 0/1/2/3 的最终取值，尤其 Raw / Clean / 健康 / 财务 / 性） | ⬜ 未确认 | 本人 |
| 3 | 确认 `lifeos_document` 是否存正文（`body_md`） | ⬜ 未确认 | 本人 |
| 4 | D1 快照能力可用（`wrangler d1 export` 能跑通） | ⬜ 未验证 | 技术 |
| 5 | 建表 SQL 评审通过（0006 / 0007） | ⬜ 未评审 | 本人 + 技术 |
| 6 | dry-run 统计已复核（数字与本次审计一致） | ✅ 已有（见 DryRun 报告） | 技术 |
| 7 | 导入期间 V4 冻结（不再改文件） | ⬜ 需约定 | 本人 |
| 8 | 管理员凭证可用（不用于导入，用于导入后验收） | ✅ 已有 | — |

> 条件 2、3 是**唯一需要本人拍板**的两项。其余是技术准备。

---

## 二、七步执行顺序

```
S0 决策确认 → S1 备份与快照 → S2 建表 → S3 dry-run 复核
   → S4 分批导入 → S5 核对 → S6 KV 重建 → S7 验收
```

每一步都有**独立的验收标准**与**回滚点**。任一步不达标 → 停在该步，不进入下一步。

---

### S0 · 决策确认（**已于 2026-10-31 完成**）

> ✅ 三项决策已固化到 `Phase4.1_同步规则.md`，本节保留为历史记录。
> 已定：敏感分级 0/1/2/3 + 密码密钥一律排除；Raw 只上索引不上原文；body_md 按实际等级放行。

原决策清单（已全部拍板）：

| 决策项 | 选项 | 建议 |
|---|---|---|
| Raw 原文是否上云 | A 不上（只存索引）/ B 上 | **A**。与现有 Mirror 的 `exclude_raw` 一致；181 KB 逐字原话含第三方隐私与性内容 |
| Clean 回忆录是否上云 | A 上（`sync_level=2` 待审）/ B 不上 | **A 但标 2**。它是"能给家人看的那一份"，AI 理解用户价值高 |
| 健康文档是否上云 | A 上（2）/ B 不上 | **A 标 2**。摘要上云、原始 Apple Health 永不上云 |
| 财务文档是否上云 | A 上（2）/ B 不上 | **A 标 2**。只上分析结论，原始流水不上 |
| 性相关内容是否上云 | A 上（2）/ B 不上 | 由本人定。技术上支持，默认 2 级待审 |
| `body_md` 是否存正文 | A 存 / B 只存元数据 + 哈希 | **A**（`sync_level<=1` 才存）。否则 AI 无法通过 D1 读到分析层内容 |
| 候选层（`90_待整理/`）是否上云 | A 上（2）/ B 不上 | **A 标 2** + `adoption_status='candidate'`，防被当事实 |

**产出**：一份《导入范围确认表》（本人签字/确认即可）。

**验收**：7 项全部有明确选择，无"待定"。

---

### S1 · 备份与快照

```bash
# 1. V4 只读校验：记录全库哈希快照（导入后要证明 V4 没被改）
python Phase4/tools/v4_audit.py --snapshot

# 2. D1 快照（导入前的唯一可靠回滚点）
wrangler d1 export lifeos-mvp-db --remote --output=Phase4/backup/d1_before_p4_20261101.sql

# 3. 记录当前 D1 行数基线
wrangler d1 execute lifeos-mvp-db --remote --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
```

| 验收标准 | 判定 |
|---|---|
| V4 哈希快照文件生成 | 文件存在且含 385 条记录 |
| D1 快照文件可解析 | 含 7 张表 + 数据 |
| 快照大小合理 | < 5 MB |
| 基线行数已记录 | `test_*` / `auth_*` 行数与 Phase 3C 一致 |

**回滚点**：本步无写入，无需回滚。

---

### S2 · 建表（migration 0006 / 0007）

```bash
# 写入迁移文件（内容见映射字典第十节）
# migrations/0006_phase4_lifeos_core.sql
# migrations/0007_phase4_lifeos_ops.sql

wrangler d1 migrations apply lifeos-mvp-db --remote -c wrangler.production.jsonc
```

| 验收标准 | 判定 |
|---|---|
| 迁移成功 | 退出码 0，无 `already exists` 冲突 |
| 新表齐全 | `lifeos_*` 共 **15 张**（11 实体/关系 + 4 运维，见下） |
| 旧表未动 | 7 张原表仍在，行数不变 |
| 索引齐全 | 每个 `CREATE INDEX` 都生效 |
| 认证仍可用 | `GET /health` 200；`GET /api/whoami` 200 |

**预期新表清单**：
`lifeos_person`、`lifeos_event`、`lifeos_place`、`lifeos_evidence`、`lifeos_lead`、`lifeos_conflict`、`lifeos_event_person`、`lifeos_event_place`、`lifeos_place_person`、`lifeos_document`、`lifeos_source_segment`（11）+ `lifeos_manifest`、`lifeos_sync_run`、`lifeos_sync_item`、`lifeos_kv_snapshot`（4）= **15 张**

> 上表按 0006/0007 两个文件建，共 15 张。若评审时砍掉 `lifeos_kv_snapshot`（可用 `meta:kv` 替代），则为 14 张。

**回滚点**：删表即可（此时无数据）。或直接用 S1 快照重导。

---

### S3 · dry-run 复核

```bash
python Phase4/tools/v4_audit.py            # 重新统计
python Phase4/tools/p4_dryrun.py           # 生成映射结果 + SQL（不执行）
```

| 验收标准 | 判定 |
|---|---|
| 实体数与审计一致 | EVT 125 / PER 42 / PLC 21 / EVD 14 / LEAD 23 / CON 0 |
| 关系对数一致 | 事件-人物 119 / 事件-地点 94 / 地点-人物 26 |
| 文档数一致 | 253（343 个可同步文档 − 90 个实体源文件） |
| 冲突数一致 | 17 |
| 无 `date` 与 `date_hypothesis` 同时非空 | 0 条 |
| 敏感正则命中清单已逐条处理 | 0 条未处理 |
| 生成的 SQL 文件总数 = 15 批 | 15 |
| 每批语句数 ≤ 100 | 是 |
| 每批文件 ≤ 2 MB | 是 |
| 无 Raw 内容出现在任何 SQL 里 | 断言通过 |

**回滚点**：本步无写入。

---

### S4 · 分批导入（15 批，串行）

```bash
# 逐批执行，每批之间做一次轻量核对
for f in Phase4/sql/batch_*.sql; do
  wrangler d1 execute lifeos-mvp-db --remote -c wrangler.production.jsonc --file="$f"
  # 立即核对本批行数
done
```

批次顺序（依赖决定，不可乱序）：

| 批 | 表 | 行数 |
|---:|---|---:|
| B01 | lifeos_person | 42 |
| B02 | lifeos_place | 21 |
| B03 | lifeos_evidence | 14 |
| B04 | lifeos_lead | 23 |
| B05–B07 | lifeos_event（分 3 批） | ~42/批 |
| B08 | lifeos_conflict | 17 |
| B09 | lifeos_event_person | 119 |
| B10 | lifeos_event_place | 94 |
| B11 | lifeos_place_person | 26 |
| B12–B13 | lifeos_document（含正文） | ~120/批 |
| B14 | lifeos_source_segment | 29 |
| B15 | lifeos_manifest + sync_run/item | 749+ |

| 验收标准（每批） | 判定 |
|---|---|
| 退出码 0 | 是 |
| 行数与本批预期一致 | `SELECT COUNT(*)` 相等 |
| 无 SQL 报错 | 输出无 `ERROR` |

**失败处理**：该批整体回滚（单文件=单事务）→ 修正 SQL → **用同一 run_id 重跑该批**（upsert 幂等，不会重复）。

**回滚点**：可整体用 S1 快照恢复。

---

### S5 · 全量核对

```sql
-- 数量核对
SELECT 'person', COUNT(*) FROM lifeos_person
UNION ALL SELECT 'event', COUNT(*) FROM lifeos_event
UNION ALL SELECT 'place', COUNT(*) FROM lifeos_place
UNION ALL SELECT 'evidence', COUNT(*) FROM lifeos_evidence
UNION ALL SELECT 'lead', COUNT(*) FROM lifeos_lead
UNION ALL SELECT 'conflict', COUNT(*) FROM lifeos_conflict
UNION ALL SELECT 'event_person', COUNT(*) FROM lifeos_event_person
UNION ALL SELECT 'event_place', COUNT(*) FROM lifeos_event_place
UNION ALL SELECT 'place_person', COUNT(*) FROM lifeos_place_person
UNION ALL SELECT 'document', COUNT(*) FROM lifeos_document
UNION ALL SELECT 'source_segment', COUNT(*) FROM lifeos_source_segment;

-- 关联完整性：关系表里有没有指向不存在实体的 ID
SELECT COUNT(*) FROM lifeos_event_person ep
  LEFT JOIN lifeos_event e ON e.event_id = ep.event_id
  WHERE e.event_id IS NULL;

-- 敏感筛查：有没有漏脱敏的身份证号
SELECT event_id FROM lifeos_event WHERE notes LIKE '%4108211995%';

-- 日期污染：date 与 date_hypothesis 同时非空
SELECT COUNT(*) FROM lifeos_event WHERE date IS NOT NULL AND date_hypothesis IS NOT NULL;

-- duplicate 保留检查
SELECT COUNT(*) FROM lifeos_event WHERE status = 'duplicate';   -- 应为 3
```

| 验收标准 | 判定 |
|---|---|
| 11 张表行数与预估完全一致 | 是（差异必须逐条解释） |
| 关联完整性：悬空 0 条 | 是 |
| 身份证号命中 0 条 | 是 |
| 日期污染 0 条 | 是 |
| `status='duplicate'` = 3 条 | 是 |
| 随机抽 5 条逐字段比对 V4 原文 | 5/5 一致 |
| V4 未被修改（哈希快照比对） | 385 条全部一致 |

**回滚点**：S1 快照。

---

### S6 · KV 重建

```bash
python Phase4/tools/kv_build.py --all
```

| 验收标准 | 判定 |
|---|---|
| 10 个 key 全部写入 | `wrangler kv key list` 数量正确 |
| 每个 key 体积 ≤ 64 KB | 是 |
| `meta:kv` 最后写入且 `generation` 递增 | 是 |
| `ai:context` 能拼出完整结构（身份→现在→最近→人物→偏好→禁止） | 是 |
| KV 里无 Raw 原文、无身份证号、无银行卡号 | 是 |
| KV 写次数 ≤ 10 | 是 |

**回滚点**：清空 KV 后从 D1 重建（KV 无历史价值）。

---

### S7 · 验收（真实读取）

```bash
# 用 AI 只读凭证走 MCP / REST 实测
curl -H "Authorization: Bearer <ai-readonly>" \
  https://lifeos-mvp.wanglei-lifeos.workers.dev/api/kv/ai:context

curl -X POST https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp \
  -H "Authorization: Bearer <ai-readonly>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"lifeos_health","arguments":{}}}'
```

| 验收标准 | 判定 |
|---|---|
| `/health` 仍 200，`stores.d1/kv` 均为 true | 是 |
| 只读凭证能读 `ai:context` | 200 |
| 只读凭证**不能**写（POST 403） | 是 |
| MCP 4 个工具仍正常 | 是 |
| Phase 3C 的 23 项验收**仍全部通过** | 是（证明未破坏旧能力） |
| AI 能用 `ai:context` 回答"我是谁/最近发生了什么" | 人工确认 |

**回滚点**：S1 快照 + 清空 KV 重建。

---

## 三、风险清单（按严重度排序）

| # | 风险 | 严重度 | 概率 | 缓解 |
|---:|---|---|---|---|
| 1 | 敏感内容误上云（Raw / 身份证 / 银行账号） | 🔴 极高 | 中 | 三重拦截：`sync_level=3` 硬跳过 + 正则扫描 + 导入后 `LIKE` 断言 |
| 2 | 导入期间 V4 被修改导致数据不一致 | 🟠 高 | 中 | 导入前哈希快照 + 导入后比对；建议冻结 1 小时 |
| 3 | 中途失败留下半套数据 | 🟡 中 | 中 | 15 批独立事务 + upsert 幂等 + 快照回滚 |
| 4 | 行数与预估不符（映射漏抽） | 🟡 中 | 中 | S5 逐表核对，差异必须解释 |
| 5 | KV 写超 1,000/天 | 🟢 低 | 低 | 只在整轮结束重建，单次 ≤ 10 写 |
| 6 | `lifeos_document` 正文体积超预期 | 🟢 低 | 低 | 3.56 MB 全量，远低于 5 GB |
| 7 | 旧 `test_*` 表被误改 | 🟡 中 | 低 | 迁移只 `CREATE`，不 `ALTER` 旧表；S2 后立即核对行数 |
| 8 | 文档改名导致重复行 | 🟢 低 | 中 | sha256 改名识别（同步设计 5.4） |

---

## 四、预计工作量

| 步骤 | 人工 | 机器 |
|---|---|---|
| S0 决策 | 10 分钟 | — |
| S1 备份 | 2 分钟 | 1 分钟 |
| S2 建表 | 1 分钟 | 30 秒 |
| S3 dry-run | 5 分钟（看报告） | 10 秒 |
| S4 导入 | 5 分钟（盯 15 批） | 1–2 分钟 |
| S5 核对 | 10 分钟 | 30 秒 |
| S6 KV | 2 分钟 | 10 秒 |
| S7 验收 | 10 分钟 | 1 分钟 |
| **合计** | **约 45 分钟** | **约 5 分钟** |

---

## 五、本轮明确不执行的事项

| 不执行 | 原因 |
|---|---|
| 不建 `lifeos_*` 表 | 任务书禁止修改云端结构 |
| 不上传任何 V4 数据 | 任务书禁止 |
| 不写 KV | 任务书禁止 |
| 不改 `test_*` / `auth_*` | 保护 Phase 3C 验收基线 |
| 不改 REST / MCP 契约 | 任务书禁止 |
| 不引入新云服务 | 任务书禁止 |
| 不修改 V4 任何文件 | 只读审计 |

---

## 六、导入后的下一步（本轮不设计）

1. **MCP 只读查询工具**：让 AI 直接查 `lifeos_event` / `lifeos_person`（`lifeos_query_events`、`lifeos_get_person`）。应由真实查询需求驱动设计，不预先造。
2. **增量同步的半自动化**：接入现有每日 12:30 automation。
3. **V4 侧最小修正**（需单独授权）：2 处 YAML 引号、Raw 的 SELF 锚点注释、`sensitive` 字段补全。
