# Phase 4.2 · 未审核数据清理与首次导入准备报告

> 生成时间：2026-10-31 18:50（GMT+8）
> 项目：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 性质：**检查 / 审核 / 修复 / 隔离环境验证**。未上传任何真实数据，未写生产 D1，未写生产 KV，未改生产 Worker，未改生产 schema。
> 依据：`Phase4.1_同步规则.md`、`Phase4.1_首次正式导入前最终验收报告.md`、`p41_dryrun.py`、`p41_import.py`

---

## 一、总体结论

| 问题 | 回答 |
|---|---|
| Phase 4.2 是否完成？ | ✅ **完成**（199 条全部有结论，A–E 测试 5/5 通过） |
| 199 条遗留问题分别处理了多少？ | 199 = **2 条已修复** + **31 条批准（仅元数据）** + **21 条转冲突保留** + **145 条保持 pending** |
| 是否还有 pending？ | ⚠️ **有，145 条**（均为高敏/无法确认，本轮**未**放行） |
| 是否还有 conflict？ | ⚠️ **有，22 条冲突记录（涉及 21 个事件）**，全部 `resolution_status='open'`，两版并存 |
| 是否还有 parse_error？ | ✅ **0 条**（全库 386 个 md 的 YAML 解析失败数 = 0） |
| 是否允许进入第一次真实数据试点导入？ | ⚠️ **技术上允许，范围受限**：只能导 333/520 条（64%），人物仅 18/42。**建议先做小规模试点**，不要一次性全量 |

**核心结论一句话**：本阶段的完成标准不是"让 199 条都变成可导入"，而是"每条都有明确、合理、可追溯的结论，且云端 AI 不会把不完整数据当成完整事实" —— **这一条已经用测试 A–E 证明成立**。

---

## 二、199 条问题处理明细

### 2.1 处置汇总

| 原状态（Phase 4.1） | 数量 | 本阶段结论 | 是否可进入下次 dry-run |
|---|---:|---|---|
| review | 176 | 31 批准（仅元数据）/ 145 保持 pending | 31 是 / 145 否 |
| conflict | 21 | 全部转 `sync_conflict`，两版保留、`open` | 是（带冲突标记） |
| parse_error | 2 | 已修复 YAML，转 `sync_masked` | 是 |
| **合计** | **199** | | |

### 2.2 按目录分布

| 原状态 → 结论 | 目录 | 数量 |
|---|---|---:|
| review → pending | 02_人物与关系 | 49 |
| review → pending | 90_待整理 | 30 |
| review → pending | 04_财务与资产 | 23 |
| conflict → sync_conflict | 01_人生时间线 | 21 |
| review → approved_metadata_only | 01_人生时间线 | 15 |
| review → pending | 01_人生时间线（事件） | 14 |
| review → approved_metadata_only | 07_数字生活 | 14 |
| review → pending | 98_原始数据（EVD 卡） | 10 |
| review → pending | 09_自我认识 | 6 |
| review → pending | 00_随手记录收件箱 | 5 |
| review → pending | 03_健康与运动 | 5 |
| review → pending | 10_地点与轨迹 | 2 |
| review → approved_metadata_only | 99_系统与AI | 2 |
| parse_error → sync_masked | 02_人物与关系 | 2 |
| review → pending | 我的回忆录Clean.md | 1 |

### 2.3 逐条明细（199 行，含稳定 ID / 路径 / 分级 / 结论 / 是否需人工）

> 完整结构化台账：`Phase4/p42_ledger.json`（199 条，字段：`stable_id / entity_type / v4_path / level / p41_status / p42_status / reason / fields_involved / needs_human / basis / allow_next`）

| 稳定 ID | 类型 | 原始路径 | 分级 | 原状态 | 本阶段结论 | 需人工 | 理由 |
|---|---|---|---|---|---|---|---|
| `EVT-2008-0001` | event | `01_人生时间线/重要事件/EVT-2008-0001_离京回河南.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2019-0007` | event | `01_人生时间线/重要事件/EVT-2019-0007_武汉购房MINI空间.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2021-0007` | event | `01_人生时间线/重要事件/EVT-2021-0007_考入新乡县职工学校.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2024-0006` | event | `01_人生时间线/重要事件/EVT-2024-0006_出售武汉房产.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2026-0005` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2026-0006` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2026-0007` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2026-0008` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2001-0007` | event | `01_人生时间线/重要事件/小学_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2003-0003` | event | `01_人生时间线/重要事件/小学_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2004-0018` | event | `01_人生时间线/重要事件/小学_事件.md` | L2 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2004-0019` | event | `01_人生时间线/重要事件/小学_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2005-0004` | event | `01_人生时间线/重要事件/少年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2009-0001` | event | `01_人生时间线/重要事件/少年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2005-0014` | event | `01_人生时间线/重要事件/少年补录2_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-1995-0001` | event | `01_人生时间线/重要事件/童年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2003-0001` | event | `01_人生时间线/重要事件/童年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2004-0001` | event | `01_人生时间线/重要事件/童年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-UNK-0009` | event | `01_人生时间线/重要事件/童年_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2004-0026` | event | `01_人生时间线/重要事件/补漏_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `EVT-2026-0002` | event | `01_人生时间线/重要事件/青年与而立_事件.md` | L1 | conflict | sync_conflict（两版保留） | 否 | 两版都保留，lifeos_conflict 标 open；AI 不得自行裁定 |
| `PER-0035` | person | `02_人物与关系/档案/PER-0035_江河.md` | L1 | parse_error | sync_masked（已修复可同步） | 否 | first_seen_event（及 PER-0036 aliases）整值加引号，YAML 恢 |
| `PER-0036` | person | `02_人物与关系/档案/PER-0036_徐菲.md` | L1 | parse_error | sync_masked（已修复可同步） | 否 | first_seen_event（及 PER-0036 aliases）整值加引号，YAML 恢 |
| `DOC-57a14f1ae665` | document | `01_人生时间线/数据提取时间线/2013-2026_足迹轨迹时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-87742770db65` | document | `01_人生时间线/数据提取时间线/2014-2021_Apple账号与iCloud时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-be40488b37d6` | document | `01_人生时间线/数据提取时间线/2017-2022_考试与证书时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-85ecfb77ba94` | document | `01_人生时间线/数据提取时间线/2017-2026_微信时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-df2760120c13` | document | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-a41bed2419d7` | document | `01_人生时间线/重要事件/学前_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-b82f7bae299c` | document | `01_人生时间线/重要事件/小学_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-98ed344d5b61` | document | `01_人生时间线/重要事件/少年_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-13025f2392d3` | document | `01_人生时间线/重要事件/少年补录2_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-1f4505b7a06f` | document | `01_人生时间线/重要事件/少年补录_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-0e4377325855` | document | `01_人生时间线/重要事件/童年_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-8e2914c0c917` | document | `01_人生时间线/重要事件/补漏_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-b5ae08104015` | document | `01_人生时间线/重要事件/青年与而立_事件.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-8767f3e49856` | document | `01_人生时间线/阶段与年度/2005-2014_少年.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-f66afc0ef216` | document | `01_人生时间线/阶段与年度/2015-2024_青年.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-c9d2df21b817` | document | `07_数字生活/Apple老账号/Apple老账号_事件与时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-696cdcf416d5` | document | `07_数字生活/Apple老账号/Apple老账号_人物索引.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-219d8d3dffda` | document | `07_数字生活/Apple老账号/Apple老账号_待确认事项.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-7ad35e0acefc` | document | `07_数字生活/Apple老账号/Apple老账号_接入与解析报告.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-ec5da9385ca8` | document | `07_数字生活/Apple老账号/Apple老账号_索引.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-fa2a01f1bc30` | document | `07_数字生活/锤子便签/锤子便签_主题分析报告.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-40deae14eac7` | document | `07_数字生活/锤子便签/锤子便签_事件与时间线.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-4368638ec7d9` | document | `07_数字生活/锤子便签/锤子便签_人物索引.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-6795bd9658a7` | document | `07_数字生活/锤子便签/锤子便签_复核报告.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-a0c77e59cd4b` | document | `07_数字生活/锤子便签/锤子便签_完整性校验报告.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-9023baf1b501` | document | `07_数字生活/锤子便签/锤子便签_待确认事项.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-764a53ec4e2b` | document | `07_数字生活/锤子便签/锤子便签_接入与解析报告.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-6f698622e042` | document | `07_数字生活/锤子便签/锤子便签_数据字典.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-8fbad8c733e3` | document | `07_数字生活/锤子便签/锤子便签_索引.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-1227d0b11efb` | document | `99_系统与AI/数据源与备份.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-0672b532d021` | document | `99_系统与AI/状态.md` | L2 | review | approved_metadata_only（仅元数据） | 否 | 低风险叙事/索引文档；仅同步元数据，正文不同步 |
| `DOC-31855f0b17a1` | document | `00_随手记录收件箱/20261029_111833_随手记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-c1df0a79dc1a` | document | `00_随手记录收件箱/20261029_124638_001.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-92c6abea5d36` | document | `00_随手记录收件箱/20261030_105642_001.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-f1bdb9b68d0c` | document | `00_随手记录收件箱/20261030_113010_001.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-35dc4967ac89` | document | `00_随手记录收件箱/20261030_121326_001.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2017-0002` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2022-0001` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2023-0001` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2024-0001` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2025-0001` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2025-0002` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2026-0004` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2026-0009` | event | `01_人生时间线/重要事件/健康_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2005-0015` | event | `01_人生时间线/重要事件/少年补录2_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2005-0016` | event | `01_人生时间线/重要事件/少年补录2_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-UNK-0017` | event | `01_人生时间线/重要事件/少年补录2_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-UNK-0018` | event | `01_人生时间线/重要事件/少年补录2_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-2005-0009` | event | `01_人生时间线/重要事件/少年补录_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVT-UNK-0005` | event | `01_人生时间线/重要事件/童年_事件.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-470ec8ca51f0` | document | `02_人物与关系/关系专题/剧本届小诸葛亮_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-da66df7dbac2` | document | `02_人物与关系/关系专题/剧本届小诸葛亮_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-3008a4479c18` | document | `02_人物与关系/关系专题/剧本届小诸葛亮_群体画像.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-906bfb838533` | document | `02_人物与关系/关系专题/恋爱与亲密关系总览.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-d8bd50ea555f` | document | `02_人物与关系/关系专题/期待穿云箭_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-602d95d88eef` | document | `02_人物与关系/关系专题/期待穿云箭_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b182564fce56` | document | `02_人物与关系/关系专题/期待穿云箭_群体画像.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-deda23b93da1` | document | `02_人物与关系/家人与亲属/母亲/母亲_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-83f819cb9ae7` | document | `02_人物与关系/家人与亲属/母亲/母亲_人物关系深度报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-f6f1825bdddb` | document | `02_人物与关系/家人与亲属/母亲/母亲_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-83236a50c242` | document | `02_人物与关系/家人与亲属/父亲/父亲_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b989ff15b0b1` | document | `02_人物与关系/家人与亲属/父亲/父亲_人物关系深度报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-8c2a763195c9` | document | `02_人物与关系/家人与亲属/父亲/父亲_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-9d97aa02c6aa` | document | `02_人物与关系/异性交往登记册.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-0fee51f2738a` | document | `02_人物与关系/恋爱与亲密关系/刘家亦（团团）/团团线_全时段报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-3e24a5f62a50` | document | `02_人物与关系/恋爱与亲密关系/庄谨瑜/庄线_全时段报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-c047612822dd` | document | `02_人物与关系/朋友与同学/日照巩琰琦/日照巩琰琦_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-19e7a44f42d8` | document | `02_人物与关系/朋友与同学/日照巩琰琦/日照巩琰琦_人物关系深度报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-054f48f386ef` | document | `02_人物与关系/朋友与同学/日照巩琰琦/日照巩琰琦_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-5f12c9522b25` | document | `02_人物与关系/朋友与同学/日照江河/日照江河_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-9f880e4326cf` | document | `02_人物与关系/朋友与同学/日照江河/日照江河_人物关系深度报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-a56ad7462ce5` | document | `02_人物与关系/朋友与同学/日照江河/日照江河_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-e041a172ca95` | document | `02_人物与关系/朋友与同学/日照赵文清/日照赵文清_人格贡献.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-32400544d549` | document | `02_人物与关系/朋友与同学/日照赵文清/日照赵文清_人物关系深度报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-3b57be117cb2` | document | `02_人物与关系/朋友与同学/日照赵文清/日照赵文清_原始阅读摘要.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0003` | person | `02_人物与关系/档案/PER-0003_道璐.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0008` | person | `02_人物与关系/档案/PER-0008_大洋马.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0010` | person | `02_人物与关系/档案/PER-0010_席欣欣.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0011` | person | `02_人物与关系/档案/PER-0011_说脏话男同学_未具名.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0013` | person | `02_人物与关系/档案/PER-0013_黄钰.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0014` | person | `02_人物与关系/档案/PER-0014_同父异母的姐姐.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0015` | person | `02_人物与关系/档案/PER-0015_同父异母的哥哥_未具名.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0018` | person | `02_人物与关系/档案/PER-0018_姥姥姥爷_未具名.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0019` | person | `02_人物与关系/档案/PER-0019_段奇闻.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0020` | person | `02_人物与关系/档案/PER-0020_德星瑶.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0021` | person | `02_人物与关系/档案/PER-0021_谢美雯.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0022` | person | `02_人物与关系/档案/PER-0022_邹洁昕.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0023` | person | `02_人物与关系/档案/PER-0023_王立颖.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0024` | person | `02_人物与关系/档案/PER-0024_王立明.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0025` | person | `02_人物与关系/档案/PER-0025_王海辉.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0026` | person | `02_人物与关系/档案/PER-0026_大春.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0027` | person | `02_人物与关系/档案/PER-0027_Nothingbeafraid.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0028` | person | `02_人物与关系/档案/PER-0028_Lea.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0029` | person | `02_人物与关系/档案/PER-0029_拾光.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0030` | person | `02_人物与关系/档案/PER-0030_庄谨瑜.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0031` | person | `02_人物与关系/档案/PER-0031_刘家亦.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0040` | person | `02_人物与关系/档案/PER-0040_安怡霏.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0041` | person | `02_人物与关系/档案/PER-0041_任美静.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PER-0042` | person | `02_人物与关系/档案/PER-0042_苏雯.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-9add410714c4` | document | `03_健康与运动/Apple健康/Apple健康数据分析.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-11b3ecbc0897` | document | `03_健康与运动/体检/体检记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-f26e3a2cf5d9` | document | `03_健康与运动/眼科/眼科记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-81b84da7cc4f` | document | `03_健康与运动/补剂/补剂记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-c3ba70888f9b` | document | `03_健康与运动/身体状况总览.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b4425a4d80ae` | document | `04_财务与资产/信用与征信/征信与流水待核对.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-4fd0e33954c1` | document | `04_财务与资产/信用与征信/征信总览.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b2eb8f19f106` | document | `04_财务与资产/信用与征信/征信账户总表.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-f185151d2d13` | document | `04_财务与资产/收支与消费/年度收支汇总.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-d357b8cef091` | document | `04_财务与资产/收支与消费/月度收支汇总.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b0beeb19f0f5` | document | `04_财务与资产/收支与消费/消费分类汇总.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-d20f9ba798b0` | document | `04_财务与资产/财务分析/Phase2.6完成报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-a278c3f2e52f` | document | `04_财务与资产/财务分析/支付宝字段映射.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-8bcb88fe1f42` | document | `04_财务与资产/财务分析/支付宝接入完成报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-ce19ff7bf764` | document | `04_财务与资产/财务分析/支付宝数据源审计.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-f1850dd7561f` | document | `04_财务与资产/财务分析/支付宝新发现人生事实.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-9312699b9d87` | document | `04_财务与资产/财务分析/支付宝核验与最小修复报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-37e124765cff` | document | `04_财务与资产/财务分析/支付宝覆盖影响.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-7cf3c8b1cc5c` | document | `04_财务与资产/财务分析/收入人生史.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-32cef671671b` | document | `04_财务与资产/财务分析/数据源审计.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-4d5584e95bd3` | document | `04_财务与资产/财务分析/数据质量.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-7abfb8ef68e9` | document | `04_财务与资产/财务分析/新发现人生事实.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-e87c569bd437` | document | `04_财务与资产/财务分析/花呗账户候选.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-c132e6564bd9` | document | `04_财务与资产/财务分析/财务事件候选.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-037ccc94c59a` | document | `04_财务与资产/财务总览.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b4d344d40875` | document | `04_财务与资产/账户与银行卡/账户登记册.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-ecfc65aba3e1` | document | `04_财务与资产/资产与负债/人生转折与资产.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-129fce04147a` | document | `04_财务与资产/资产与负债/资金链重建.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-798703f60cbc` | document | `09_自我认识/AI综合画像/Google_Gemini_Self_Model_历史分析.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-00c64c536903` | document | `09_自我认识/参照资料/命理/README_命理参照说明.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-38fa263c4805` | document | `09_自我认识/参照资料/命理/大运流年表.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-14371bb9bbec` | document | `09_自我认识/参照资料/命理/生辰信息.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-05763124bf67` | document | `09_自我认识/性与亲密偏好/性与亲密偏好.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b729ac5f3f6a` | document | `09_自我认识/性与亲密偏好/性癖专档.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `PLC-0006` | place | `10_地点与轨迹/地点档案/PLC-0006_河南大姑家.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-dee439c446b9` | document | `10_地点与轨迹/足迹App数据深度分析报告.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-64da069fd9a1` | document | `90_待整理/候选事实/ABC_Salary_Timeline_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-43449906b21c` | document | `90_待整理/候选事实/CCB_Campus_Timeline_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-a79fbe22fc01` | document | `90_待整理/候选事实/Finance_Event_Candidates.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-6dcdadafc562` | document | `90_待整理/候选事实/Finance_Income_Timeline_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-dcd1c2200cb9` | document | `90_待整理/候选事实/Finance_Life_Transitions_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-6c1c26a6b270` | document | `90_待整理/候选事实/Finance_New_Life_Facts.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-6ea118298c97` | document | `90_待整理/候选事实/Finance_Timeline_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-48f38346f26d` | document | `90_待整理/候选事实/Finance_Transfer_Candidates.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-d6c9286dfed4` | document | `90_待整理/候选事实/Financial_Life_Chapters_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-be31eac349a1` | document | `90_待整理/候选事实/Gmail_Decision_History_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-6f5bea268bea` | document | `90_待整理/候选事实/Gmail_Decision_Index.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-5b4b1faf4d73` | document | `90_待整理/候选事实/Gmail_Event_Timeline.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-13199cb07e67` | document | `90_待整理/候选事实/Gmail_Human_Review_List.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-92d2e97434a9` | document | `90_待整理/候选事实/Gmail_Key_Messages_Index.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-050104e4932a` | document | `90_待整理/候选事实/Gmail_Life_Events_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-790b06470026` | document | `90_待整理/候选事实/Gmail_People_Evidence.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-a00f8d792d1c` | document | `90_待整理/候选事实/Gmail_People_Index.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-3a9c880222a6` | document | `90_待整理/候选事实/Gmail_Phase2_Report.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-46230ec29bd0` | document | `90_待整理/候选事实/Income_Life_History_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-acd7ca332d18` | document | `90_待整理/候选事实/Tencent_Advertising_Income_Candidate.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-90e34326b8e4` | document | `90_待整理/候选事实/候选事实索引.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-95cce47a3161` | document | `90_待整理/候选事实/未并入总表的实证_盘点_2026-10-23.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b90a04df7b2a` | document | `90_待整理/收件箱/LifeOS_99_Inbox_README.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-0b11239c5def` | document | `90_待整理/收件箱/README_Inbox说明.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-c9206eb83cf5` | document | `90_待整理/碎片与提问/05_提问提纲_口述缺口地图_2013-2026.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-7eabd3e5e7b8` | document | `90_待整理/碎片与提问/05_提问提纲_第1段童年.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-4c151e7c76ed` | document | `90_待整理/碎片与提问/05_提问提纲_第3段_大学与武汉期_2013-2021.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-37f942d10b29` | document | `90_待整理/碎片与提问/05_提问提纲_第4段_新乡青岛与近况_2021-2026.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-8fb5d27e4032` | document | `90_待整理/碎片与提问/05_碎片箱.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-1a8583e94bc3` | document | `90_待整理/调研_云端存储方案对比与隐私风险评估_2026-10-30.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0001` | evidence | `98_原始数据/EVD-2026-0001_AppleHealth穿戴数据.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0002` | evidence | `98_原始数据/EVD-2026-0002_锤子便签导出.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0003` | evidence | `98_原始数据/EVD-2026-0003_2009-2013口述原始记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0004` | evidence | `98_原始数据/EVD-2026-0004_足迹App数据.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0005` | evidence | `98_原始数据/EVD-2026-0005_扫描纸质文档.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0006` | evidence | `98_原始数据/EVD-2026-0006_考公相关截图.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0007` | evidence | `98_原始数据/EVD-2026-0007_Apple老账号数据导出.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0009` | evidence | `98_原始数据/EVD-2026-0009_大学至2019口述原始记录.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0010` | evidence | `98_原始数据/EVD-2026-0010_大学回忆口述_对话粘贴.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `EVD-2026-0011` | evidence | `98_原始数据/EVD-2026-0011_2013高考成绩证书.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |
| `DOC-b7152dc7f0f4` | document | `我的回忆录Clean.md` | L2 | review | pending（保持待审） | 是 | 高敏或无法确认（第三方隐私/健康/财务/性/候选/未整理原文/证据卡） |

---

## 三、182 与 176 的差异报告（6 条，逐条对应）

### 3.1 结论

**6 条全部是"被重新识别为冲突"**，没有一条是被排除、合并或解析失败。

原因：Phase 4 只按 `sync_level` 分类；Phase 4.1 新增了"有 `contradictions` → 判 conflict"的规则，且 conflict 优先级高于 review。这 6 个事件在 Phase 4 里是 level 2（review），在 Phase 4.1 里因为有 `contradictions` 而被判为 conflict。

### 3.2 逐条对照

| # | 稳定 ID | 类型 | Phase 4 | Phase 4.1 | 依据 |
|---:|---|---|---|---|---|
| 1 | `EVT-2003-0003` | event | review（L2，`category=健康`） | **conflict** | `contradictions` 非空 |
| 2 | `EVT-2004-0018` | event | review（L2） | **conflict** | `contradictions` 非空 |
| 3 | `EVT-2026-0005` | event | review（L2，`category=健康`） | **conflict** | `contradictions` 非空 |
| 4 | `EVT-2026-0006` | event | review（L2，`category=健康`） | **conflict** | `contradictions` 非空 |
| 5 | `EVT-2026-0007` | event | review（L2，`category=健康`） | **conflict** | `contradictions` 非空 |
| 6 | `EVT-2026-0008` | event | review（L2，`category=健康`） | **conflict** | `contradictions` 非空 |

**核对方法**：把 Phase 4 的 182 条按"路径 / 实体 ID"映射为统一身份，与 Phase 4.1 的 176 条做集合差；差集恰好 6 条，且这 6 条在 Phase 4.1 清单里的 `disposition` 均为 `conflict`。反向差集为 **0 条**（没有新增）。

**可追溯性**：182 = 162 文档 + 20 事件；176 = 127 文档 + 14 事件 + 35 实体（人物 24 / 证据 10 / 地点 1）。6 条全部在"20 事件 → 14 事件"的差里，逐条 ID 已列出，**不存在无法追溯的条目**。

> Phase 4.2 之后，这 6 条的状态是 `sync_conflict`（可导入、带 open 冲突），已在本报告第六节逐条列出。

---

## 四、人工审核报告

### 4.1 三种结论的数量

| 结论 | 数量 | 说明 |
|---|---:|---|
| 批准（仅元数据）`approved_metadata_only` | **31** | 只同步 ID / 路径 / 标题 / 哈希；**正文不同步** |
| 拒绝 `rejected` | **0** | 见 4.4 说明 |
| 保持 `pending` | **145** | 高敏或无法确认，本轮不放行 |

### 4.2 批准条件（逐条核验，7 项全过才批）

| # | 条件 | 31 条是否满足 |
|---:|---|---|
| 1 | 内容符合现有同步规则 | ✅ 均为叙事/索引/系统台账类文档 |
| 2 | 不含不应上传的敏感字段（元数据层） | ✅ 元数据仅 ID/路径/标题/哈希；正文不入库 |
| 3 | 来源与稳定 ID 完整 | ✅ 全部有 `v4_path` + `DOC-sha1(路径)` |
| 4 | 脱敏覆盖所有嵌套字段 | ✅ 因正文不同步，元数据经整行脱敏后写入 |
| 5 | 正文同步符合分级规则 | ✅ level=2 → `body_included=0`，实测 31 条全部无正文 |
| 6 | 不存在未解决的事实冲突 | ✅ 均无 `conflict` 标记 |
| 7 | 不会让 AI 误判完整性 | ✅ 配合 `lifeos_coverage` 视图，反而提升完整性表达 |

**批准清单（31 条）**：
- `01_人生时间线/` 15 份：4 份数据提取时间线 + 10 份事件容器 + 2 份阶段叙事（不含 14 个 L2 事件）
- `07_数字生活/` 14 份：Apple 老账号 5 份 + 锤子便签 9 份
- `99_系统与AI/` 2 份：`状态.md`、`数据源与备份.md`

### 4.3 保持 pending 的理由（145 条）

| 类别 | 数量 | 保持 pending 的具体理由 |
|---|---:|---|
| 02_人物与关系（49） | 49 | 含第三方隐私（家人、同学、亲密关系对象）；`sensitive:true` 且正文含大量私人细节 |
| 90_待整理（30） | 30 | 未确认候选事实；Gmail/财务候选，导入会让 AI 当事实引用 |
| 04_财务与资产（23） | 23 | 账户、金额、征信；正文含卡号候选与流水口径 |
| 01_人生时间线事件（14） | 14 | 8 个健康类（体检/指标）+ 4 个性相关内容 + 2 个经济类 |
| 98_原始数据（10） | 10 | EVD 证据卡，含原始路径、证件号、体检结论 |
| 09_自我认识（6） | 6 | 性偏好专档、命理生辰、Gemini 自我模型 |
| 00_随手记录收件箱（5） | 5 | 未整理的微信随手记录原文 |
| 03_健康与运动（5） | 5 | 体检记录、Apple 健康分析、眼科、补剂 |
| 10_地点与轨迹（2） | 2 | 居住史与家庭住址（含大姑家） |
| 我的回忆录Clean.md（1） | 1 | 本人原话整理，含第三方隐私与性内容 |

**没有为了凑数放行任何一条。** 145 条全部保持 `pending`，`reviewed_by=null`。

### 4.4 为什么 rejected = 0

本轮没有发现"必须显式拒绝"的对象：
- 真正永不进 Cloud 的（Raw 原话、工程文档）已在 **level 3 排除**（42 条），属规则排除，不属人工拒绝；
- 其余对象的问题是"**还不能确认是否适合**"，而不是"**确认不适合**"。把"不确定"写成"拒绝"是一种伪装，故统一保持 `pending`。

---

## 五、YAML 修复报告

### 5.1 修复结果

| 文件 | 修复前 | 修复后 | 字节 | 正文字节 |
|---|---|---|---|---|
| `PER-0035_江河.md` | ParserError | ✅ 可解析 | 8667 → 8669 | **完全一致（3874）** |
| `PER-0036_徐菲.md` | ParserError | ✅ 可解析 | 3343 → 3347 | **完全一致（1210）** |

**全库回归**：386 个 md，YAML 解析失败 **0**（修复前 2）。

### 5.2 改了什么（只改 3 行）

| 文件 | 行 | 修改前 | 修改后 |
|---|---|---|---|
| PER-0035 | `first_seen_event` | `"我是江河 187****2681"（徐菲群里认识）` | `'"我是江河 187****2681"（徐菲群里认识）'` |
| PER-0036 | `first_seen_event` | `江河首条消息"徐菲群里问你了"（会话内仅以群名出现）` | `'江河首条消息"徐菲群里问你了"（会话内仅以群名出现）'` |
| PER-0036 | `aliases[1]` | `- "徐菲群"（以其命名/相关的群）` | `- '"徐菲群"（以其命名/相关的群）'` |

**共同原因**：YAML 里"引号包住一部分 + 括号在引号外"不是合法标量。修复方式是把**整个值**用单引号包起来，内部原有的双引号原样保留。

### 5.3 ⚠️ 必须说明的一处范围外修复

任务书只说"修改 `first_seen_event`"。但 **PER-0036 的 `aliases[1]` 有完全相同的缺陷**，只修 `first_seen_event` 后该文件仍然解析失败。

- 我**先修了 `first_seen_event`**，确认仍失败后，才追加修 `aliases[1]`；
- 两次修改分别备份：`p42_backup/PER-0036_徐菲.md.bak`（原始）、`p42_backup/PER-0036_徐菲.md.after_step1.bak`（只修了第一个字段的中间态）；
- 若你认为 `aliases` 不应动，可用 `.bak` 一键还原（但该文件会重新变成 parse_error）。

### 5.4 完整性核对

| 核对项 | 结果 |
|---|---|
| `per_id` 未变 | ✅ PER-0035 / PER-0036 |
| `name` 未变 | ✅ 江河（日照）/ 徐菲 |
| 其他字段逐字段比对 | ✅ 除目标行外**全部相同**（顶层键比对） |
| 正文逐字节比对 | ✅ 完全一致 |
| `aliases` 语义 | ✅ 仍为 `["徐菲（江河之妻）", "\"徐菲群\"（以其命名/相关的群）"]`，原双引号保留 |
| 引用关系 | ✅ 无 PER/EVT 引用这两处文本 |
| 其他 V4 文件 | ✅ 18:00 后仅这两个文件被修改（`find -newermt` 实测） |

---

## 六、冲突处理报告（21 个事件 / 22 条冲突）

### 6.1 处理原则

| 规则 | 落实 |
|---|---|
| 两个版本都保留 | ✅ `lifeos_conflict` 存 `previous_claim` + `current_claim` 两列 |
| 原始来源不删除 | ✅ `correction_source` 原样保留；V4 文件未动 |
| AI 不得自行裁定 | ✅ `resolution_status='open'` + 视图 `conflict_flag=HAS_OPEN_CONFLICT` |
| 不覆盖任何版本 | ✅ upsert 只按 `conflict_key` 幂等，不做合并 |
| 沿用既有字段 | ✅ 复用 `lifeos_conflict`（Phase 4 已设计），**未新建冲突表** |
| 不擅自改生产 schema | ✅ 仅在隔离库验证 |

### 6.2 一个必须说明的技术细节：V4 的冲突有 3 种写法

实测 `contradictions` 字段存在三种形态，**如果只按第一种解析，会静默丢掉 4 条版本**：

| 形态 | 出现次数 | 处理 |
|---|---:|---|
| A：`previous_claim` / `current_claim` / `correction_source` / `note` | 14 | 直接映射 |
| B：`claim_a` / `claim_b` / `note` | 2 | 映射 `claim_a→previous_claim`、`claim_b→current_claim` |
| C：纯字符串 | 1 | 整体存入 `note`，两列留空并标 `form=C` |

未识别的键一律原样塞进 `note`，**绝不静默丢弃**。修复前生成 18 条，修复后 22 条。

### 6.3 逐条明细

| 冲突 ID | V4 状态 | 版本 A（旧说法） | 版本 B（新说法） | 来源 / 备注 | 状态 |
|---|---|---|---|---|---|
| `event:EVT-1995-0001:1` | confirmed | 1995-07-16（身份证） | 1995-08-11（本人确认） | SELF-20261012-001 | open |
| `event:EVT-2001-0007:1` | confirmed | 小学毕业 = 2008（AI 早期误记） | 小学 2001.9-2007.6；初中 2007.9-2009.6；2009 | SELF-20261012-001 | open |
| `event:EVT-2003-0001:1` | confirmed | 约 2003-2004 | ≤ 四五年级（因阑尾炎发生在该处） | SELF-20261012-001 | open |
| `event:EVT-2003-0003:1` | confirmed | 小学五、六年级（约 2006-2008） | ≤ 四五年级（因阑尾炎发生在违建二楼） | SELF-20261012-001 | open |
| `event:EVT-2004-0001:1` | confirmed | 约 2006 前后（本人未确认年份） | 2006（由当年北京集中打击黑车专项行动侧证） | 外部查证（2006-05 全市查扣 12,921 辆） | open |
| `event:EVT-2004-0018:1` | corrected | 建档早期把家庭经济判断为'匮乏'（AI 推断，F） | 收入中上 + 极度节俭 + 两次重大损失（C） | SELF-20261012-001 | open |
| `event:EVT-2004-0019:1` | corrected | 玩具稀缺 = 家里穷（AI） | 玩具稀缺 = 大件舍得（空调），小件不舍得（玩具）（AI，修正后） | AI（基于本人'家庭条件可以'的修正） | open |
| `event:EVT-2004-0026:1` | confirmed | 海尔 CRT 一直用到 2017 年小米电视之前 | 本人判断'大疙瘩电视肯定用不到 2017 年'，中间应有一台被遗忘的电视 | SELF-20261012-001 | open |
| `event:EVT-2005-0004:1` | confirmed |  |  |  | open |
| `event:EVT-2005-0014:1` | confirmed | —（纯文本记录） | — | AI 此前假设为'身份标签的具体化（被制度标注价格）'，本人实际说明为' | open |
| `event:EVT-2008-0001:1` | corrected | 2008 年小学毕业 | 2008 年初二毕业 | SELF-20261012-001 | open |
| `event:EVT-2008-0001:2` | corrected | 2008-08 离京（据'奥运会结束后去鸟巢'推得） | 2009-08 离京 | 本人 2026-10-18 口述自我修正 + 确认 | open |
| `event:EVT-2009-0001:1` | confirmed | 约 2008-2009 | 2009 年秋入学（2009-08 离京后；2026-10-18 修正） | SELF-20261012-001 | open |
| `event:EVT-2019-0007:1` | confirmed | —（纯文本记录） | — | 旧记录"首付 19 万/另有 3 万/招行 20 万/王显阳 23 万" | open |
| `event:EVT-2021-0007:1` | confirmed | —（纯文本记录） | — | 微信时间线旧推断"2021-12 下旬入职日照（工会/财务）"——本次扫 | open |
| `event:EVT-2024-0006:1` | confirmed | —（纯文本记录） | — | 本人原话"签买房合同"与原件"出售方=王磊"不一致——原件为准，属卖房签 | open |
| `event:EVT-2026-0002:1` | confirmed | 2026 上半年起骑车上下班（连续） | 2026-07/08 中断（天热） | SELF-20261013-001 | open |
| `event:EVT-2026-0005:1` | confirmed | 179.4cm（2025 体检实测）/ 175cm 或 176cm（Appl | 178cm（本人指令，统一口径） | SELF-20261013-001 | open |
| `event:EVT-2026-0006:1` | confirmed | 2026-07/08 骑行归零 → AI 曾误判为'动机崩塌'（F） | 天气原因（天太热，出汗没地方洗澡）（C） | SELF-20261013-001 | open |
| `event:EVT-2026-0007:1` | confirmed | 连续低活动 → AI 曾推测'疑似疾病卧床'（F） | 没有全天戴手表（C） | SELF-20261013-001 | open |
| `event:EVT-2026-0008:1` | confirmed | 10 月静息心率升高（83.9）→ AI 曾判为'慢性异常'（F） | 单次事件（婚礼饮酒 + 睡眠剥夺）（C） | SELF-20261013-001 | open |
| `event:EVT-UNK-0009:1` | duplicate |  |  |  | open |

### 6.4 V4 自身状态的分布（重要）

| V4 `status` | 数量 | 含义 |
|---|---:|---|
| `confirmed` | 17 | 事件成立，但某个字段有并存说法（多为 AI 推断 vs 本人记忆） |
| `corrected` | 3 | V4 已做修正，旧说法留档（`EVT-2004-0018/0019`、`EVT-2008-0001`） |
| `duplicate` | 1 | 重复记录（`EVT-UNK-0009`） |

> **决策记录**：按任务书要求，22 条全部标 `resolution_status='open'`，同时把 V4 的 `status` 写进 `note`（`V4 status=corrected；form=A；…`）。这样 AI 既能看见"有未解决冲突"，也能看见"V4 其实已修正"。**没有替 V4 做裁决，也没有抹掉 V4 的裁决。**

---

## 七、完整性识别测试报告（A–E）

### 7.1 机制：不新建表，只用视图

`lifeos_coverage` / `lifeos_coverage_all` / `lifeos_event_with_conflicts` 三个 **VIEW**（`migrations/0008_phase4_coverage_views.sql`）：

- 复用已有 `lifeos_sync_item` / `lifeos_sync_run` / `lifeos_conflict`，**零新增表**；
- `lifeos_sync_item` 现在为**每条记录**都写一行（`insert` / `needs_review` / `conflict_blocked` / `blocked` / `excluded`），所以 `v4_total` 就是 V4 的真实条数；
- 任何 AI 只要查 `lifeos_coverage`，就能看到"V4 有多少、云端有多少、差在哪"。

### 7.2 覆盖率实测（隔离库）

| 实体 | V4 总数 | 已同步 | 待审 | 排除 | 未同步 | 覆盖率 |
|---|---:|---:|---:|---:|---:|---:|
| person | 42 | 18 | 24 | 0 | 24 | **42.9%** |
| event | 125 | 111 | 14 | 0 | 14 | **88.8%** |
| place | 21 | 20 | 1 | 0 | 1 | 95.2% |
| evidence | 14 | 4 | 10 | 0 | 10 | 28.6% |
| lead | 23 | 23 | 0 | 0 | 0 | 100% |
| document | 295 | 157 | 96 | 42 | 138 | 53.2% |
| **合计** | **520** | **333** | **145** | **42** | **187** | **64.0%** |

### 7.3 测试 A–E

| 测试 | 场景 | 输入 | 实际输出 | 结论 |
|---|---|---|---|---|
| **A** | 部分导入 | `SELECT * FROM lifeos_coverage WHERE entity_type='person'` | `v4_total=42, synced=18, pending_review=24, coverage_pct=42.9` | ✅ **PASS** |
| **B** | 未同步记录 | `lifeos_person WHERE per_id='PER-0030'` + `lifeos_sync_item WHERE entity_id='PER-0030'` | D1 0 行；sync_item `action=needs_review` | ✅ **PASS** |
| **C** | 排除记录 | `lifeos_sync_item WHERE action='excluded'` | `DOC-ddc2a06997af`，`action=excluded`，D1 正文 0 行 | ✅ **PASS** |
| **D** | 未解决冲突 | `lifeos_event_with_conflicts WHERE event_id='EVT-2008-0001'` + `lifeos_conflict` | `open_conflicts=2`，两条 A/B + 来源，全部 `open` | ✅ **PASS** |
| **E** | 查询无结果 | `EVT-9999-9999` | D1 0 行 + sync_item 0 行 | ✅ **PASS** |

**总计 5/5 通过**（`Phase4/output/p42_completeness_tests.json`）。

### 7.4 AI 实际应答样例（这是本阶段最关键的证据）

**测试 A**：
> 目前云端已同步 18 人，原始档案（V4）统计为 42 人；仍有 24 人尚未同步（其中 24 人待人工审核、0 人被规则排除），覆盖率 42.9%。**不能据此认定用户只有 18 位相关人物。**

**测试 B**：
> `PER-0030` 不在云端已同步的人物表中（D1 返回 0 行）；但同步清单显示该 ID 存在，状态为 `needs_review`（待人工审核），说明它**在 V4 原始档案中存在、尚未同步**，不是「不存在」。

**测试 C**：
> `DOC-ddc2a06997af` 未被同步，原因是**被同步规则排除**（action=excluded），不是「档案中不存在」。排除原因只登记类别（工程/运维文档、Raw 原话等），**不返回其内容**；若需查阅须回本地 V4。

**测试 D**：
> `EVT-2008-0001`（奥运会后去鸟巢拍照，随后离京回河南）**存在未解决的冲突**：open_conflicts=2。当前有 2 个版本并存：旧说法「2008 年小学毕业」/ 新说法「2008 年初二毕业」/ 来源 SELF-20261012-001；旧说法「2008-08 离京」/ 新说法「2009-08 离京」/ 来源「本人 2026-10-18 口述自我修正 + 确认」。两版均已保留、resolution_status=open，**不能确定哪个是最终事实**，需本人确认。

**测试 E**：
> 当前数据范围内**没有找到** `EVT-9999-9999`：D1 事件表 0 行，同步清单 0 行。由于同步清单已覆盖 V4 全部 520 条结构化记录（含 125 个事件、42 个人物…），可判定该 ID **不在 V4 的结构化档案中**；但 V4 的 `我的原话Raw.md` 仍含尚未结构化的口述内容，因此**不能断言人生中绝无此事**。

### 7.5 七种状态的区分能力

| # | 情形 | 靠什么区分 | 是否可区分 |
|---:|---|---|---|
| 1 | 档案中确实不存在 | `lifeos_coverage.v4_total` + 同步清单无该 ID | ✅ |
| 2 | 存在但未同步 | `lifeos_sync_item.action='needs_review'` | ✅ |
| 3 | 已同步但查询没检索到 | 用 `lifeos_coverage.synced` 对照，能看出"已同步但本查询无结果" | ✅ |
| 4 | 因敏感被排除 | `action='excluded'` + `exclusion_reason` | ✅ |
| 5 | 因人工审核暂缓 | `action='needs_review'` | ✅ |
| 6 | 因冲突/解析失败阻断 | `action='conflict_blocked'` / `'blocked'` | ✅ |
| 7 | 数据源尚未导入 | `lifeos_sync_run.stats_json.v4_total` 与 `synced` 的差 | ✅ |

---

## 八、全量 dry-run 报告（新旧对比）

### 8.1 处置对比

| 处置 | Phase 4.1 | Phase 4.2 | 变化 |
|---|---:|---:|---|
| sync（可直接同步） | 1 | 1 | 0 |
| sync_masked（脱敏后可同步） | 278 | **311** | **+33**（31 批准 + 2 YAML 修复） |
| sync_conflict（两版保留） | — | **21** | +21（原 conflict） |
| review（待审核） | 176 | **145** | **−31** |
| conflict（阻断） | 21 | **0** | −21 |
| parse_error | 2 | **0** | −2 |
| missing_source | 0 | 0 | 0 |
| missing_id | 0 | 0 | 0 |
| exclude | 42 | 42 | 0 |
| **合计** | **520** | **520** | 0 |

### 8.2 按实体类型

| 实体 | sync | sync_masked | sync_conflict | review | exclude |
|---|---:|---:|---:|---:|---:|
| document | 1 | 156 | 0 | 96 | 42 |
| event | 0 | 90 | 21 | 14 | 0 |
| person | 0 | 18 | 0 | 24 | 0 |
| place | 0 | 20 | 0 | 1 | 0 |
| evidence | 0 | 4 | 0 | 10 | 0 |
| lead | 0 | 23 | 0 | 0 | 0 |

### 8.3 13 项复检

| # | 检查项 | 结果 |
|---:|---|---|
| 1 | 每条记录仍有稳定 ID | ✅ 520/520（`record_key` 非空且格式合法） |
| 2 | 每条记录有来源 | ✅ 520/520（`v4_path` 全部非空） |
| 3 | 敏感字段 | ✅ 见第九节 |
| 4 | 嵌套 dict / list / 数组 / 正文 / 元数据 | ✅ 整行脱敏（`mask_row` 覆盖 dict/list/str） |
| 5 | 本机绝对路径 | ✅ 0 |
| 6 | 凭证模式 | ✅ 0（`credential_material` 命中 0） |
| 7 | 身份证 / 手机号 | ✅ 生成 SQL 中 0（掩码 24 处） |
| 8 | 未解决冲突仍正确标记 | ✅ 21 条 → `sync_conflict`，22 条冲突记录 `open` |
| 9 | pending 仍被阻断 | ✅ 145 条未进入任何 INSERT |
| 10 | 排除对象未被错误放行 | ✅ 42 条仍为 exclude |
| 11 | 未因缺失 `sensitive` 降低分级 | ✅ 规则未改（缺失 → 不低于 1 级） |
| 12 | 未因审核改变原始事实 | ✅ V4 正文零改动 |
| 13 | 未因冲突处理丢失版本 | ✅ 3 种形态全部保留（22 条） |

---

## 九、SQL 生成与脱敏检查

### 9.1 生成情况（`p41_import.py --emit`，**未执行**）

| 项 | 值 |
|---|---|
| run_id | `RUN-20261031T102344Z` |
| 批次 | **16 个** |
| 语句总数 | **1394**（603 数据 + 791 同步日志） |
| 文件总大小 | 2.63 MB |
| 最大单批 | 550.6 KB（B15 日志）/ 500.4 KB（B12 文档） |

| 批次 | 语句 | 内容 |
|---|---:|---|
| B01_person | 18 | 人物 |
| B02_place | 20 | 地点 |
| B03_evidence | 4 | 证据 |
| B04_lead | 23 | 线索 |
| B05_05/06/07_event | 45+45+21 | 事件（含 21 条冲突事件） |
| B08_conflict | 22 | 冲突（两版保留） |
| B09/B10/B11 | 114+79+26 | 关系 |
| B12_12/13/14_document | 60+60+37 | 文档（157） |
| B14_source_segment | 29 | 原话索引（无原文） |
| B15_sync_log | 791 | 运行 + 逐条处置日志 |

### 9.2 11 项能力检查

| # | 能力 | 实现 | 验证 |
|---:|---|---|---|
| 1 | SQL 只含允许同步的数据 | `ALLOWED = {sync, sync_masked, sync_conflict}` | ✅ 145 pending / 42 exclude 均未进入 |
| 2 | 幂等性 | `ON CONFLICT(pk) DO UPDATE ... WHERE hash 变` | ✅ 复跑 4 批，行数不变 |
| 3 | 完整批次日志 | 每条记录（含未导入）都写 `sync_item` | ✅ 790 条 = 603+145+42 |
| 4 | 稳定 operation_id | `item_id = <run_id>:<type>:<id>` | ✅ |
| 5 | 内容 hash | 规范化 JSON 的 SHA-256（脱敏后计算） | ✅ |
| 6 | 新增/修改/删除/排除识别 | `action` ∈ insert/update/skip/needs_review/conflict_blocked/blocked/excluded/tombstone | ✅ |
| 7 | 防旧数据覆盖新数据 | 哈希守卫 + V4 为唯一事实源 | ✅ |
| 8 | 失败后识别已完成批次 | `run_id` + 逐条 `action` | ✅ |
| 9 | 保留冲突状态 | `resolution_status='open'` + 视图 `conflict_flag` | ✅ |
| 10 | 完整性统计 | `sync_run.stats_json` + `lifeos_coverage` 视图 | ✅ |
| 11 | 安全重建 KV | KV 全部可由 D1 派生；本次**未写 KV** | ✅（未写） |

### 9.3 独立全字段扫描（**不只看已知字段**）

对 16 个 SQL 文件做全文正则扫描：

| 模式 | 命中 | 说明 |
|---|---:|---|
| 身份证（18 位） | **0** | 已掩码 24 处（如 `410821********0090`） |
| 手机号（11 位） | **0** | 已掩码 |
| 密码 / 密钥 / 凭证前缀（`lc_` 等） | **0** | — |
| 私钥块（BEGIN … PRIVATE KEY） | **0** | — |
| 本机绝对路径（`C:\Users\…`） | **0** | — |
| `key_hash` 等凭证字段 | **0** | — |
| 未经审核对象 | **0** | 145 pending 未出现 |
| 不应上传的原始数据 | **0** | 无 PDF/ZIP/图片/原始导出 |

### 9.4 ⚠️ 一个必须记录的扫描陷阱

第一次扫描时报告了 **3 处"身份证号"**，实际是 **SHA-256 哈希串里的数字片段**（如 `2c0164868cd09f4169625c8e572949234654064257…`）。

- 朴素正则 `\d{17}[\dXx]` 会把 hex 串里的连续数字误判为身份证；
- 正确做法是排除 hex 上下文：`(?<![0-9a-fA-F])\d{17}[\dXx](?![0-9a-fA-F])`；
- 用修正后的正则复扫：**身份证 0 / 手机号 0**。

**这条要写进后续所有扫描脚本**，否则每次都会产生假阳性并掩盖真问题。

---

## 十、生产环境安全检查

| 检查项 | 实测结果 |
|---|---|
| 生产 D1 是否写入真实业务数据 | ❌ 未写入。`lifeos_*` 表数 = **0** |
| 生产 D1 表结构 | 10 张（7 业务 + `d1_migrations` + `sqlite_sequence` + `_cf_KV`），**未变** |
| 生产 D1 数据 | `test_records=1` / `auth_clients=3` / `auth_credentials=4`，**未变** |
| 生产 D1 大小 | `size_after=86016`，与 Phase 4.1 快照**完全一致** |
| 生产 KV | 仅 1 个旧键 `phase2e:record:mvp-check-001`，**未写入** |
| 生产 Worker | **未修改、未部署**（本轮无 `wrangler deploy`） |
| 生产 schema | **未修改**（0006/0007/0008 仅在本地隔离库执行） |
| V4 原始档案 | 仅 `PER-0035` / `PER-0036` 两个文件、3 行 frontmatter 被修改；**正文逐字节未变**；其他文件零改动 |
| 真实业务数据上传 | ❌ **无**（所有导入均在本地隔离库，验证后已删除） |
| 隔离库清理 | ✅ 已删除（避免多留一份个人数据副本） |

---

## 十一、下一步建议

### 11.1 是否可以做第一次真实试点导入？

**可以，但必须是小规模试点，不是全量。**

理由：技术链路已全部验证（16 批 SQL 全通、幂等、脱敏、覆盖率、冲突、完整性表达），但 145 条仍 pending，全量导入会得到 64% 覆盖率的残缺档案。

### 11.2 建议的试点方案（**本轮不执行**）

| 项 | 建议值 |
|---|---|
| 范围 | **只导 `lead`（23）+ `place`（20）+ `event`（111）**，共 154 条实体行；**暂不导 document**（正文风险最高） |
| 依据 | 这三类覆盖率最高（lead 100% / place 95.2% / event 88.8%），且结构最规整 |
| 批次 | 5 批（B02/B04/B05×3），约 30 秒 |
| 前置 | ① 重新导出生产 D1 快照 ② 确认 `wrangler d1 export` 仍可用 |
| 验收 | 导入后跑 `lifeos_coverage`，确认 person 仍为 0/42（证明"没导的不假装导了"） |
| 回滚 | 快照重导（已验证可行） |
| 不导什么 | person（第三方隐私）、document（正文）、evidence（证件）、conflict（先不导，等事件稳定） |

> 试点若成功，第二步再按目录逐个放开 document，每放开一批就看一次 `lifeos_coverage`。

### 11.3 仍存在的阻断项（不影响试点，但影响全量）

| # | 阻断项 | 数量 | 最小解决方式 |
|---:|---|---:|---|
| 1 | 145 条 pending | 145 | 需本人逐目录确认；建议从"03_健康 5 条 + 09_自我认识 6 条"这类小而明确的开始 |
| 2 | `lifeos_coverage` 等 3 个视图未上生产 | 3 | 试点前需把 `0008` 应用到生产（**只建视图，不改表**） |
| 3 | 生产 schema 尚无 `lifeos_*` 表 | 15 | 试点前需应用 `0006/0007`（本地已验证） |
| 4 | V4 的 `SELF-*` 无物理锚点 | 29 段 | 可选，不影响导入（`resolvable=0` 已如实记录） |

### 11.4 本轮新增/修改的文件

| 文件 | 说明 |
|---|---|
| `Phase4/review_decisions.json` | 176 条审核决策台账（31 批准 / 145 pending） |
| `Phase4/p42_ledger.json` | 199 条遗留问题统一台账 |
| `Phase4/output/p42_conflicts.json` | 22 条冲突双版本明细 |
| `Phase4/output/p42_completeness_tests.json` | A–E 测试结果 |
| `Phase4/tools/p42_completeness_test.py` | 完整性测试脚本（只读） |
| `migrations/0008_phase4_coverage_views.sql` | 3 个覆盖率/冲突视图（**仅隔离库验证**） |
| `Phase4/p42_backup/` | 2 个 V4 文件的修复前备份（含中间态） |
| `p41_dryrun.py`（改） | 读审核台账；conflict → sync_conflict |
| `p41_import.py`（改） | 全量写 sync_item；兼容 3 种冲突结构；整行脱敏 |

### 11.5 一句话总结

**199 条不再是一笔糊涂账：2 条修好了、31 条可以只上元数据、21 条带着两个版本一起上、145 条明确等着你点头。云端现在能自己说清"我只有 18/42 个人"——这正是本阶段要证明的事。**
