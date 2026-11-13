# Phase 4 · KV AI Context 设计

> 生成时间：2026-10-31
> 定位：**KV 只负责"快"，D1 负责"全"。** KV 里的每一个字节都可以从 D1 重新算出来，删掉不心疼。
> 硬约束：KV 免费额度 **1,000 次写/天**、**10 万次读/天**、单 value 25 MB（实际按 < 64 KB 设计）。

---

## 一、三条铁律

1. **D1 是唯一事实源。** KV 的任何内容都不得反向写回 D1。KV 写失败 → 只影响"读得快不快"，不影响数据正确性。
2. **不按记录粒度写 KV。** 绝不允许"每同步一条 D1 记录就写一次 KV"。KV 只在**整体重建**时写，一次同步最多 3–10 次写。
3. **KV 可随时清空重建。** 任何 key 丢失都能从 D1 用一条 SQL + 一个模板在 10 秒内恢复。设计里不存在"只能从 KV 拿到"的信息。

---

## 二、Key 总表（10 个）

| # | Key | 内容 | 预估体积 | 写入频率 |
|---:|---|---|---:|---|
| 1 | `profile:core` | 核心个人画像（一句话画像 + 6 个维度摘要） | 6–10 KB | 画像相关 D1 行变化时 |
| 2 | `profile:current` | 当前状态与近期重点 | 3–6 KB | 每轮建档后 |
| 3 | `timeline:recent` | 近期（近 3 年）重要事件时间线 | 10–20 KB | EVT 变化时 |
| 4 | `people:important` | 重要人物及关系摘要（Top N） | 15–25 KB | PER 变化时 |
| 5 | `projects:active` | 当前进行中的项目/事务 | 2–4 KB | 手动或按需 |
| 6 | `ai:context` | **综合上下文**（AI 一次读完就能理解用户） | 30–50 KB | 任何影响以上 5 项的变更 |
| 7 | `index:people` | 人物索引（ID + 名字 + 关系，无正文） | 4–6 KB | PER 增删时 |
| 8 | `index:events` | 事件索引（按年份分组，ID + 标题 + 日期） | 12–18 KB | EVT 增删时 |
| 9 | `index:places` | 地点索引（ID + 名字 + 类型 + 时期） | 3–5 KB | PLC 增删时 |
| 10 | `meta:kv` | KV 自身的版本与生成信息 | < 1 KB | 每次重建 |

**总写入上限：一次完整重建 = 10 次写。** 增量通常 0–3 次。

---

## 三、逐个 Key 定义

### 3.1 `profile:core`

| 项 | 说明 |
|---|---|
| **保存什么** | 一句话画像 + 6 个维度（性格 / 决策与价值观 / 关系模式 / 情绪与心理 / 兴趣与偏好 / 性与亲密）各 3–5 条要点，每条带证据等级 |
| **从哪些 D1 生成** | `lifeos_document`（`09_自我认识/` 的 14 份，`category='自我认识'`）为主；`lifeos_person` 提供关键人物；`lifeos_event` 提供典型事件锚点 |
| **生成规则** | 直接取 `09_自我认识/我是谁.md` 的"一句话画像"段 + 各子文档的首段结论；**不重新做 AI 分析**（避免 KV 出现 D1 里没有的"新事实"） |
| **何时更新** | `09_自我认识/` 下任一文档的 `sha256` 变化时 |
| **如何避免旧数据** | 内容里带 `generated_at` 与 `source_hashes`（参与生成的文档哈希）；与 `lifeos_kv_snapshot.content_hash` 比对 |
| **KV 不存在时** | 从 `lifeos_document` 重新拼装（见第六节） |
| **体积控制** | 每维度最多 5 条、每条最多 120 字，超长截断并标 `…` |

### 3.2 `profile:current`

| 项 | 说明 |
|---|---|
| **保存什么** | 当前工作单位与岗位、当前居住地、当前亲密关系状态、当前进行中的事务、最近 3 个月的重要变化 |
| **从哪些 D1 生成** | `lifeos_event`（最近 90 天，`status<>'duplicate'`）+ `lifeos_person`（`relation` 含"当前/妻/女友"等）+ `lifeos_document`（`05_工作与项目/`、`03_健康与运动/身体状况总览.md` 的"当前"段） |
| **生成规则** | 时间倒序取最近事件 10 条 + 当前状态字段。**明确标注"截至 YYYY-MM-DD"**，不写成"现在" |
| **何时更新** | 新增 EVT（日期在近 90 天内）或人物关系状态变化时 |
| **如何避免旧数据** | 强制带 `as_of` 日期；超过 30 天未更新 → 标 `stale: true` |
| **体积控制** | < 6 KB |

### 3.3 `timeline:recent`

| 项 | 说明 |
|---|---|
| **保存什么** | 近 3 年（2024–2026）重要事件，按时间倒序：日期 + 精度 + 标题 + 类别 + 涉及人物/地点 ID |
| **从哪些 D1 生成** | `lifeos_event` where `date >= '2024-01-01'` and `status <> 'duplicate'`，join 关系表取人物名 |
| **生成规则** | **必须带 `date_precision`**（大量事件只有 `stage`/`approximate`，不能假装是精确日期）；`date` 为空的按 `life_stage` 分组放最后 |
| **何时更新** | EVT 表 insert/update/tombstone 时 |
| **如何避免旧数据** | 带 `generated_at` + 参与事件的 `max(updated_at)` |
| **体积控制** | 每条 ≤ 150 字，最多 80 条；超出则只保留"里程碑"（`category in ('人生转折','成就','职业','教育')`） |

> ⚠️ 这里最容易犯的错：把 `date_precision='stage'` 的事件写成 `2011-09`。**KV 里必须原样保留精度标记。**

### 3.4 `people:important`

| 项 | 说明 |
|---|---|
| **保存什么** | 重要人物 Top 15：`per_id` + 主名 + 关系 + 一句话说明 + 相关事件数 + 敏感标记 |
| **从哪些 D1 生成** | `lifeos_person` join `lifeos_event_person` 计数排序；`relation_group` 优先取"家人与亲属"与"恋爱与亲密关系" |
| **生成规则** | 排序权重 = 关联事件数 × 2 + 是否家人 × 5 + 是否 `sensitive` × 0（敏感不参与加权）；**不输出敏感细节**，只输出"存在该人物、关系为何" |
| **何时更新** | PER 或关系表变化时 |
| **如何避免旧数据** | 带 `generated_at` |
| **体积控制** | 每人 ≤ 200 字，最多 15 人 |

### 3.5 `projects:active`

| 项 | 说明 |
|---|---|
| **保存什么** | 当前进行中的项目（如 LifeOS Cloud 建设、考编、培训课程等） |
| **从哪些 D1 生成** | `lifeos_document`（`05_工作与项目/工作与项目总览.md` 的"进行中"段）+ 近 90 天 EVT（`category='职业'`） |
| **生成规则** | 只取明确写了"进行中/在做/筹备"的条目；**没有就不写这个 key**（宁缺勿造） |
| **何时更新** | 手动或相关文档变化时 |
| **风险** | V4 里"项目"不是实体，抽取靠文本判断 → **必须标 `confidence='F'`（AI 判断）** |

### 3.6 `ai:context`（最重要的一个）

| 项 | 说明 |
|---|---|
| **保存什么** | AI 快速理解用户所需的综合上下文：`profile:core` 摘要 + `profile:current` + 近 1 年时间线 + Top 8 人物 + 重要约束（如"敏感内容不对外"、"命理只作参照不作预测"） |
| **从哪些 D1 生成** | 上述 1–5 号 key 的组合 + `lifeos_document`（`00_首页.md` 的六条铁律） |
| **生成规则** | 固定结构：`身份 → 现在 → 最近 → 关键人物 → 判断偏好 → 禁止事项`。**总长控制在 40 KB 内**（约 2 万汉字） |
| **何时更新** | 上述任一 key 重建后，**最后重建**（依赖它们） |
| **如何避免旧数据** | 带 `generated_at` + 子 key 的 `content_hash` 列表；任一子 key 变了就必须重建 |
| **用途** | MCP 客户端或外部 AI 一次 `GET /api/kv/ai:context` 就能拿到可用上下文，不必读 253 份文档 |

> **`ai:context` 不是"全部数据"。** 它是"读这一份就够开始对话"的最小充分集；细节仍需查 D1。

### 3.7–3.9 三个索引

| Key | 内容 | 从哪来 | 体积 |
|---|---|---|---|
| `index:people` | `[{per_id, name, relation, group}]` | `lifeos_person` | 42 条，~5 KB |
| `index:events` | `{年份: [{event_id, title, date, precision, category}]}` | `lifeos_event`（排除 duplicate） | 125 条，~15 KB |
| `index:places` | `[{plc_id, name, place_type, period}]` | `lifeos_place` | 21 条，~4 KB |

索引的价值：AI 先看索引决定"要查哪条"，再用 D1 精确取。**避免把 253 份文档全塞进 KV。**

### 3.10 `meta:kv`

```json
{
  "generation": 7,
  "generated_at": "2026-11-01T08:30:00Z",
  "d1_snapshot_hash": "…",
  "keys": {
    "profile:core": {"content_hash": "…", "source_rows": 14, "generated_at": "…"},
    "timeline:recent": {"content_hash": "…", "source_rows": 42, "generated_at": "…"}
  },
  "stale_keys": []
}
```

作用：任何客户端读 KV 前先读 `meta:kv`，判断是否过期。

---

## 四、KV 值的统一结构（所有 key 一致）

```json
{
  "_meta": {
    "key": "timeline:recent",
    "generation": 7,
    "generated_at": "2026-11-01T08:30:00Z",
    "as_of": "2026-11-01",
    "source_tables": ["lifeos_event", "lifeos_event_person"],
    "source_rows": 42,
    "source_max_updated": "2026-10-31T12:00:00Z",
    "content_hash": "sha256:…",
    "stale": false,
    "confidence": "mixed",
    "notice": "本内容由 D1 派生，可随时重建；事实以 D1 为准。"
  },
  "data": { }
}
```

**`_meta` 是强制的**，理由：
- `generated_at` + `as_of` → AI 知道这是什么时候的快照，不会把旧状态当现在
- `source_rows` + `source_max_updated` → 可判断"是不是该重建了"
- `stale` → 明确告知"这份可能过期"
- `notice` → 提醒任何读取者"D1 才是事实源"

---

## 五、更新策略（怎么用最少的写）

### 5.1 变更 → key 映射表

| D1 变化 | 需重建的 key | 写次数 |
|---|---|---:|
| `lifeos_person` 增/改 | `people:important`, `index:people`, `ai:context` | 3 |
| `lifeos_event` 增/改（近 3 年） | `timeline:recent`, `index:events`, `ai:context` | 3 |
| `lifeos_event` 增/改（3 年前） | `index:events`, `ai:context` | 2 |
| `lifeos_place` 增/改 | `index:places`, `ai:context` | 2 |
| `09_自我认识/` 文档变 | `profile:core`, `ai:context` | 2 |
| `05_工作与项目/` 文档变 | `projects:active`, `ai:context` | 2 |
| 只有 `90_待整理/` 变 | **无** | **0** |
| 只有 `99_系统与AI/变更日志` 变 | **无** | **0** |
| 关系表变 | `people:important`, `ai:context` | 2 |
| 首次全量导入 | 全部 10 个 | 10 |

**最坏情况一天 10 次增量同步 = 30 次写**，远低于 1,000。

### 5.2 批量写（减少写次数）

KV 有 `bulk put` 能力（`wrangler kv bulk put` / REST bulk），一次请求最多 10,000 个 key-value。

> ⚠️ **重要**：Cloudflare 的计费口径里，**bulk 写入仍按 key 数计次**。所以 bulk 只省网络往返，不省配额。**配额必须靠"减少重建次数"来省，不能靠 bulk。**

### 5.3 重建时机（避免频繁重建）

| 策略 | 做法 |
|---|---|
| **合并窗口** | 一轮建档往往连续改 10–30 个文件。同步脚本在**整轮结束后**才重建 KV，不在每个文件变化时重建 |
| **末尾一次性** | `ai:context` 永远最后重建（依赖其他 key） |
| **变更集判定** | 用 `lifeos_sync_item` 的 `action` 统计：本次 run 若只有 `skip`，**直接跳过 KV 重建** |
| **手动强制** | 提供 `--rebuild-kv` 参数，忽略变更集直接重建（用于怀疑不一致时） |

---

## 六、KV 缺失 / 过期时的恢复

### 6.1 三级降级

| 情况 | 表现 | 处理 |
|---|---|---|
| **单 key 缺失** | `GET` 返回 null | 从 D1 现场生成该 key（读 1–3 张表，< 1 秒），**并异步写回 KV** |
| **KV 整体不可用** | 所有 `GET` 失败 | 完全降级到 D1 查询，**返回 `degraded: true` 标记**，不报错 |
| **KV 内容过期** | `_meta.stale=true` 或 `generation` 落后于 `meta:kv` | 返回旧值 + `stale: true` + `age_seconds`，同时触发重建 |

### 6.2 重建命令（设计）

```bash
# 全量重建（10 次写）
python tools/kv_build.py --all

# 只重建受影响 key（0–3 次写）
python tools/kv_build.py --changed

# 强制重建（忽略变更集）
python tools/kv_build.py --all --force
```

`kv_build.py` 的职责：读 D1 → 按模板拼 JSON → 校验体积 → 写 KV → 更新 `meta:kv` 与 `lifeos_kv_snapshot`。

### 6.3 重建的正确性保证

- 生成过程**只读 D1**，不读 KV（避免"用旧 KV 生成新 KV"）
- 每个 key 生成后算 `content_hash`，与 `lifeos_kv_snapshot` 比对；相同则**不写**（省一次配额）
- 写入顺序：先写数据 key，最后写 `meta:kv`（保证 `meta` 永远指向已写完的状态）

---

## 七、KV 与 D1 的一致性边界（明确什么可以不一致）

| 场景 | 是否允许不一致 | 说明 |
|---|---|---|
| D1 刚写入、KV 还没重建 | ✅ 允许 | 窗口期通常 < 60 秒；`meta:kv.generation` 会暴露 |
| KV 里有 D1 已删除的记录 | ⚠️ 短期允许 | 下次重建自动消失；`stale` 标记提示 |
| KV 里有 D1 从未有过的内容 | ❌ **绝不允许** | 说明 KV 被写入了"新事实"，属严重错误，必须告警 |
| KV 数值与 D1 聚合结果不同 | ❌ 不允许 | 聚合必须每次从 D1 现算，不得缓存中间结果 |

**第 3 条是红线**：KV 生成器必须只做"取 D1 字段 + 拼接 + 截断"，**不允许调用 AI 重新分析**。否则 KV 会变成第二个事实源。

---

## 八、安全与隐私

| 规则 | 说明 |
|---|---|
| 敏感内容不进 KV | `sync_level >= 2` 的内容（健康细节、财务金额、性内容、命理）**一律不进 KV**，只进 D1（且 D1 里也按分级处理） |
| KV 只存"存在性" | 人物敏感信息 → KV 只写"该人物存在、关系为何"，不写细节 |
| 不写身份证/账号 | 任何 key 都不允许出现身份证号、银行卡号、密码 |
| `ai:context` 不含原话 | Raw 原文永不进 KV（`sync_level=3`） |
| 读取需要认证 | KV 通过 Worker 的 `/api/kv/{key}` 暴露，走现有 Bearer 认证 + `read` 权限 |
| 写入仅管理员 | KV 写入走 `admin` 权限；同步脚本用 admin 凭证或直接 CLI |

---

## 九、体积与性能预算

| 项 | 预算 | 依据 |
|---|---:|---|
| 单 key 最大 | 64 KB | 超过则拆分（如 `timeline:recent` 按年份拆） |
| 全部 key 合计 | ~150 KB | 远低于 KV 单 value 25 MB |
| 单次读取延迟 | < 50 ms | KV 边缘缓存 |
| AI 一次读 `ai:context` | 40 KB ≈ 2 万汉字 ≈ 1.5 万 token | 多数模型单次可容纳 |
| 重建耗时 | < 10 秒 | 只读 5 张表 + 拼接 |

**如果 `ai:context` 超过 64 KB**：拆成 `ai:context`（核心，40 KB）+ `ai:context:detail`（细节，按需读）。**不拆成 20 个小 key**（读取次数会爆）。

---

## 十、落地顺序（与同步设计对齐）

| 阶段 | KV 动作 |
|---|---|
| dry-run | **不写 KV**。只生成 10 个 key 的预览 JSON 到 `Phase4/output/kv_preview/`，供人工检查体积与内容 |
| 首次全量导入完成后 | 全量重建 10 个 key（10 次写） |
| 每次增量同步后 | 按第 5.1 节映射表重建受影响的 key（0–3 次写） |
| 怀疑不一致时 | `--force` 全量重建 |

---

## 十一、明确不放进 KV 的东西

| 不放入 | 原因 |
|---|---|
| 125 条事件全文 | 应查 D1；放进 KV 会让 `timeline:recent` 爆到 200 KB+ |
| 253 份文档正文 | 同上；索引里只留 path + 标题 |
| 原话 Raw 任何片段 | `sync_level=3` |
| 财务金额明细 | 敏感；D1 里也只存分析结论 |
| 健康指标原始值 | 敏感；只进 D1 文档层且 `sync_level=2` |
| 性相关内容 | 极敏感；KV 只允许"该维度存在"这一句 |
| 冲突记录全文 | 放 D1；KV 里最多一个计数（`open_conflicts: 17`） |
| 同步日志 | 运维数据，与 AI 上下文无关 |
