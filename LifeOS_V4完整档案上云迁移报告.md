# LifeOS V4 完整档案上云迁移报告

> 完成时间：2026-10-31 19:30（GMT+8）
> 项目：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 生产环境：Worker `lifeos-mvp` ｜ D1 `lifeos-mvp-db` ｜ KV `e2e555d63e894f40b7c45788b31158ff`
> 端点：`https://lifeos-mvp.wanglei-lifeos.workers.dev` ｜ MCP：`/mcp`

---

## 一、总体结论

**完整 LifeOS V4 结构化人生档案库已进入云端，AI 现在可以直接检索和使用。**

| 指标 | 数值 |
|---|---:|
| V4 应迁移对象 | **520** 条结构化记录 + **97** 个非 md 文件 |
| D1 实际迁移 | **480** 条记录（92.3%） |
| 排除 | **40** 条（工程/运维文档，非人生档案） |
| 文档正文 | **255** 份，共 **1,494,938** 字，逐字符与 V4 一致 |
| 实体正文 | 人物 74,682 字 + 事件 17,066 字 + 地点 16,170 字 |
| 关系记录 | **229** 条（事件-人物 119 / 事件-地点 84 / 地点-人物 26） |
| 冲突版本 | **22** 条，全部 `open`，两版并存 |
| 原始大文件 | **97** 个（59.8 MB）**只建索引，内容未上传** |
| KV | **10** 个 key / 48.1 KB |
| Worker | **10** 个 MCP 工具（原 4 + 新增 6） |

**关键判断**：这次不是试点，是全量。除 40 份工程文档外，V4 里所有人生档案（人物、事件、地点、证据、线索、关系、冲突、全部正文、原话 Raw）都已进入 D1。

---

## 二、V4 应迁移总量（盘点结果）

### 2.1 结构化记录：520 条

| 类型 | 数量 | 来源 |
|---|---:|---|
| 人物 PER | 42 | `02_人物与关系/档案/PER-*.md` |
| 事件 EVT | 125 | `01_人生时间线/重要事件/`（110 个 yaml 块 + 16 个独立档案 − 1 重叠） |
| 地点 PLC | 21 | `10_地点与轨迹/地点档案/PLC-*.md` |
| 证据 EVD | 14 | 11 个 EVD 卡 + 3 条仅 CSV |
| 线索 LEAD | 23 | `leads.csv` |
| 文档 | 295 | 386 个 md − 90 个实体文件 − 1 个运行状态文件 |
| **合计** | **520** | |

### 2.2 非 Markdown 文件：97 个 / 59.8 MB

| 类型 | 数量 | 说明 |
|---|---:|---|
| CSV | 22 | 财务/知乎/审计清单 |
| PY | 22 | 校验脚本 |
| JSON / JSONL | 16 | 机读索引 |
| PDF | 7 | 体检报告、扫描证书、房产 |
| 图片（PNG/JPG/JPEG） | 24 | 考公截图、高考成绩单 |
| 其他（txt/xlsx） | 6 | |

> **另有不在库内的大文件**（不进 V4 目录，无法索引）：Apple Health 1.9 GB、微信导出 485 MB、Google Takeout 8.5 GB、iCloud 照片 291 MB。

---

## 三、D1 实际迁移结果

### 3.1 各类实体

| 表 | 行数 | 说明 |
|---|---:|---|
| `lifeos_person` | **42** | 全部人物，含正文 |
| `lifeos_event` | **125** | 全部事件，含 3 条 duplicate |
| `lifeos_place` | **21** | 全部地点 |
| `lifeos_evidence` | **14** | 全部证据卡 |
| `lifeos_lead` | **23** | 全部线索 |
| `lifeos_conflict` | **22** | 冲突版本（涉及 21 个事件） |
| `lifeos_event_person` | **119** | 事件-人物关系 |
| `lifeos_event_place` | **84** | 事件-地点关系 |
| `lifeos_place_person` | **26** | 地点-人物关系 |
| `lifeos_document` | **352** | 255 份档案 + 97 个原始文件索引 |
| `lifeos_source_segment` | **29** | Raw 原话段落索引 |
| `lifeos_sync_run` / `item` | 1 / **897** | 同步批次与逐条日志 |

### 3.2 文档正文迁移数量

| 类别 | 份数 | 正文字数 |
|---|---:|---:|
| 文档（`lifeos_document.body_md`） | **255** | **1,494,938** |
| 人物档案（`lifeos_person.body_md`） | 42 | 74,682 |
| 事件独立档案（`lifeos_event.body_md`） | 16 | 17,066 |
| 地点档案（`lifeos_place.body_md`） | 21 | 16,170 |
| **正文合计** | **334** | **约 160 万字** |

**完整性验证**：255 份文档正文逐字符与 V4 源文件比对，**255/255 完全一致**（含 CRLF 换行、缩进、表格、代码块）。

### 3.3 冲突与版本保留

| 项 | 数量 |
|---|---:|
| 涉及冲突的事件 | 21 |
| 冲突版本记录 | **22**（`EVT-2008-0001` 有 2 条） |
| `resolution_status='open'` | 22（100%） |
| 版本 A 保留 | 22 |
| 版本 B 保留 | 22 |
| 自动裁决 | **0** |

V4 的冲突有 3 种写法，全部兼容保留：`previous_claim/current_claim`（18）、`claim_a/claim_b`（2）、纯字符串（2）。每条 `note` 里记录了 V4 自身状态（`V4 status=corrected/confirmed/duplicate`）。

---

## 四、未迁移对象及原因

### 4.1 排除的 40 条（工程文档，非人生档案）

| 目录 | 数量 | 原因 |
|---|---:|---|
| `99_系统与AI/迁移记录/` | 36 | V2→V4 的工程迁移报告、ID 审计、迁移日志 |
| `99_系统与AI/变更日志.md` | 1 | 67 KB 操作流水 |
| `99_系统与AI/工具与脚本/` | 1 | 脚本说明 |
| `99_系统与AI/云端接口/` | 1 | 运维接口说明 |
| `99_系统与AI/结构化数据/` | 1 | CSV 索引说明 |
| `99_系统与AI/云端接口/state/runs/` | 1 | 运行状态简报 |

> 这些是"库怎么建起来的"记录，不是"人生发生了什么"。**如需一并上云，改一个前缀规则重跑即可**（约 1 分钟）。

### 4.2 原始大文件：97 个只建索引，未上传

| 项 | 状态 |
|---|---|
| 索引行数 | 97（`lifeos_document` 中 `entity_type='asset'`） |
| 记录字段 | 路径、文件名、扩展名、字节数、**真实 SHA-256** |
| 内容 | ❌ **未上传**（`body_included=0`） |
| 总大小 | 62,705,498 字节（59.8 MB） |

**明确声明：这些文件的内容不在云端。** 云端只知道"有这么个文件、多大、哈希是多少、在哪"。

### 4.3 库外大文件（无法索引）

| 数据源 | 大小 | 状态 |
|---|---:|---|
| Apple Health 原始导出 | 约 1.9 GB | 仅本地（`C:\Users\13071\Downloads\`），有 EVD 卡记录 |
| 微信原始导出 | 485 MB | 仅本地归档区 |
| Google Takeout | 约 8.5 GB | 仅本地 |
| iCloud 照片原件 | 291 MB | 仅本地 |
| 支付宝原始 CSV | 1.2 MB | 仅本地 |

> 云端有它们的**证据卡与哈希**，但**没有原始内容**。

---

## 五、D1 与 V4 的 hash 对照结果

| 校验项 | 方法 | 结果 |
|---|---|---|
| 文档正文 | 255 份逐字符比对（含换行） | ✅ **255/255 一致** |
| 文档正文字符总数 | 本地期望 vs D1 `SUM(LENGTH(body_md))` | ✅ **1,494,938 = 1,494,938** |
| 记录数 | 逐表 COUNT 对比清单 | ✅ 全部一致 |
| 实体 ID | V4 稳定 ID 直接作主键 | ✅ 无重编号 |
| 文件 SHA-256 | 原始文件真实哈希（`hashlib.sha256(bytes)`） | ✅ 抽查一致 |
| 内容哈希 | 规范化 JSON 的 SHA-256，脱敏后计算 | ✅ 每行都有 `content_hash` |
| 幂等性 | 隔离库重复执行 4 批 | ✅ 行数不变 |

---

## 六、KV 状态

| key | 体积 | 内容 |
|---|---:|---|
| `profile:core` | 3.4 KB | 一句话画像 + 5 个维度摘要 |
| `profile:current` | 2.3 KB | 当前工作/健康/近况 |
| `timeline:recent` | 2.6 KB | 2024 年至今 80 条事件 |
| `people:important` | 1.9 KB | Top 15 人物 |
| `projects:active` | 0.5 KB | 当前项目摘要 |
| `ai:context` | 4.2 KB | 综合上下文 + 数据完整性规则 |
| `index:people` | 5.2 KB | 42 人索引 |
| `index:events` | 24.1 KB | 125 事件按年分组 |
| `index:places` | 2.9 KB | 21 地点索引 |
| `meta:kv` | 0.9 KB | 版本、覆盖率、各 key 字节数 |
| **合计** | **48.1 KB** | 10 次写入（远低于 1000/天） |

每个 key 都带 `_meta`：`generated_at` / `as_of` / `source_tables` / `stale` / `notice`（"本内容由 D1 派生，事实以 D1 为准"）。

**KV 全部可由 D1 重建**：`python Phase4/tools/p5_kv_build.py --push`

---

## 七、Worker 状态

| 项 | 值 |
|---|---|
| 版本 | `0.5.0-cloud-mvp` |
| 部署 | `https://lifeos-mvp.wanglei-lifeos.workers.dev` |
| Version ID | 最新一次部署（83.60 KiB / gzip 19.29 KiB） |
| 存储 | D1 ✅ / KV ✅ / R2 未启用（可选） |
| 认证 | `AUTH_MODE=d1`，Bearer + 角色（read/write/admin） |
| 限流 | 120 次 / 60 秒 |

### 7.1 MCP 工具（10 个）

| 工具 | 作用 |
|---|---|
| `lifeos_health` | 服务与存储状态 |
| `lifeos_archive_stats` | **覆盖率**（V4 总数 / 已同步 / 排除 / 百分比） |
| `lifeos_search` | 全库关键字搜索（人物/事件/文档正文） |
| `lifeos_get_person` | 按 ID 或姓名读人物 + 相关事件/地点 |
| `lifeos_query_events` | 按年/类别/人物/地点/关键字查事件 + 冲突状态 |
| `lifeos_get_document` | 按路径或 DOC id 读文档（可返回正文，默认 4000 字） |
| `lifeos_get_conflicts` | 列出未解决冲突（两版 + 来源） |
| `lifeos_search_test` / `lifeos_get_test_record` / `lifeos_create_test_record` | 原有测试工具，未改动 |

### 7.2 REST 端点（新增可用）

| 端点 | 说明 |
|---|---|
| `GET /api/kv/{key}` | 读 KV（现支持 `profile:` `timeline:` `people:` `projects:` `ai:` `index:` `meta:` 前缀，且支持 URL 编码） |
| `GET /health` | 公开健康检查 |

---

## 八、REST / MCP 可用性（真实实测）

| 测试 | 结果 |
|---|---|
| `GET /health` | ✅ 200，`environment=production`、`stores.d1/kv=true` |
| MCP `tools/list` | ✅ **10 个工具** |
| `lifeos_archive_stats` | ✅ person 42/42 100%、event 125/125 100%、document 255/295 86.4%、总 480/520 92.3% |
| `lifeos_get_person("PER-0003")` | ✅ 道璐 / 小学+初中同学 / 1 条事件 / 来源路径 |
| `lifeos_query_events(year=2008)` | ✅ 2 条，含 `open_conflicts=1` 标记 |
| `lifeos_search("竹笛")` | ✅ 事件 5 / 文档 5（命中 Raw、Clean、随手记录） |
| `lifeos_get_document("00_首页.md")` | ✅ 2688 字，截断正常 |
| `lifeos_get_document("我的原话Raw.md")` | ✅ 77,108 字，截断正常 |
| `lifeos_get_conflicts` | ✅ 22 条，`open`，两版并列 |
| `GET /api/kv/ai:context` | ✅ 可读（含 URL 编码形式） |
| 只读凭证写入 | ✅ 403 |
| 已吊销凭证 | ✅ 401 |

---

## 九、跨平台调用示例

### 9.1 Claude Desktop / 任意 MCP 客户端

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <AI 只读凭证>" }
    }
  }
}
```

### 9.2 curl 示例

```bash
# 1. 先看覆盖率（任何查询前都该先看）
curl -s https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp \
  -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call",
       "params":{"name":"lifeos_archive_stats","arguments":{}}}'

# 2. 查一个人
curl -s .../mcp -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call",
       "params":{"name":"lifeos_get_person","arguments":{"id_or_name":"PER-0003"}}}'

# 3. 查某年事件
curl -s .../mcp -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call",
       "params":{"name":"lifeos_query_events","arguments":{"year":"2008"}}}'

# 4. 读一份文档正文
curl -s .../mcp -H "Authorization: Bearer $TOKEN" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call",
       "params":{"name":"lifeos_get_document",
                 "arguments":{"path_or_id":"06_成长与生活/教育经历.md","max_chars":8000}}}'

# 5. 读 AI 上下文（KV，最快）
curl -s "https://lifeos-mvp.wanglei-lifeos.workers.dev/api/kv/ai%3Acontext" \
  -H "Authorization: Bearer $TOKEN"
```

### 9.3 手机 / 平板 / 其他电脑

只要浏览器或客户端能发 HTTPS 请求即可，无需装任何东西。**必须带 Bearer 凭证**，接口不对公网匿名开放。

---

## 十、完整性要求逐条回答

| 问题 | 答案 |
|---|---|
| V4 总共有多少人物？ | **42** |
| 云端已经同步多少人物？ | **42**（100%） |
| 哪些人物尚未同步？ | **无**（42/42 全部同步） |
| 有多少事件、地点、证据、线索？ | 事件 **125**、地点 **21**、证据 **14**、线索 **23**，全部 100% 同步 |
| 每条记录来自哪个 V4 文件？ | 每条都有 `v4_path`（+ `v4_anchor` 定位到 yaml 块/行），可回溯到具体文件 |
| 哪些事实存在冲突？ | **21 个事件 / 22 条冲突**，全部 `open`，可用 `lifeos_get_conflicts` 或 `lifeos_query_events` 的 `open_conflicts` 字段看到 |
| 每条文档的正文是否完整？ | **255/255 逐字符一致**，共 1,494,938 字 |
| 哪些原始大文件仍只在本地？ | **97 个库内文件（59.8 MB）+ 5 类库外大文件（约 11 GB）**，云端只有索引与哈希 |
| 云端档案与 V4 当前版本是否一致？ | ✅ 一致（同一批次、同一哈希，`content_hash` 与 `lifeos_sync_run` 记录在案） |

---

## 十一、安全与访问控制

| 项 | 状态 |
|---|---|
| 认证 | 必需。无 Bearer → 401 |
| 只读凭证 | `ai-readonly` / role=`read` / 有效期 1 年，**已轮换为新 secret**（仅本报告交付时口头给出，不落盘） |
| 管理员凭证 | 未使用、未输出 |
| 公网匿名访问 | ❌ 不存在。`/health` 公开但只有状态信息 |
| 凭证存储 | 只存 SHA-256 哈希 + 前 12 字符前缀 |
| 密码/密钥 | 全库扫描 `credential_material` 命中 **0**；未迁移任何真实凭证 |
| 临时验证凭证 | 已吊销（实测 401） |
| 生产 `test_*` / `auth_*` | 完好：`test_records=1`、`test_auth_log=13`、`auth_clients` 4 |

---

## 十二、迁移过程中的 4 个技术问题（都已修复）

| # | 问题 | 现象 | 修复 |
|---:|---|---|---|
| 1 | **单条 SQL 超 D1 上限** | `SQLITE_TOOBIG`，Raw（185 KB 正文）一条 INSERT 就超限 | 超大正文改为"先插 NULL，再分块 UPDATE 拼接"（每块 40 KB） |
| 2 | **分块切断多字节字符** | 按字节切片 + `decode(ignore)` 会吞字，6 份文档少 1–2 字 | 改为按**字符**累加切分 |
| 3 | **CRLF 被静默改写** | Python 文本模式写 SQL 时把 `\n` 转成 `\r\n`，正文比源文件多 4303 字符 | 读写都加 `newline=""`，保留原始换行 |
| 4 | **快照恢复不清 lifeos 表** | 快照里没有 `lifeos_*`，恢复后旧数据仍在，重复执行会叠加 | 重建隔离库前先删除 sqlite 文件 |

> 第 3 条最隐蔽：如果不做逐字符比对，正文会"看起来对、实际全篇换行都变了"。

---

## 十三、后续增量同步方案

### 13.1 触发方式

```bash
cd C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test\Phase4\tools
python v4_audit.py            # 重新解析 V4
python p41_dryrun.py          # 重新分级（完整迁移模式）
python p41_import.py --snapshot <新快照> --emit --allow-partial
# 然后按批次执行 Phase4/sql/B*.sql
python p5_kv_build.py --push  # 重建 KV
```

### 13.2 增量特性（已具备）

| 能力 | 实现 |
|---|---|
| 变更识别 | `content_hash` 比对，只写变化的行 |
| 幂等 | `ON CONFLICT ... WHERE hash 变`，重跑安全 |
| 批次日志 | `lifeos_sync_item` 逐条记录 `insert/needs_review/conflict_blocked/blocked/excluded` |
| 覆盖率 | `lifeos_coverage` 视图随时反映"V4 有多少、云端有多少" |
| 回滚 | 导入前 `d1 export` 快照，回滚 = 重导 |
| KV 重建 | 10 次写，可随时从 D1 重算 |

### 13.3 建议节奏

V4 完成一轮建档后跑一次，约 **2 分钟**。不要自动定时——V4 的 Raw 写入有"四道闸"约束，自动同步会绕过人工确认。

---

## 十四、这次迁移改变了什么（需要你确认的 3 个判断）

| # | 判断 | 我的处理 | 如不同意怎么改 |
|---:|---|---|---|
| 1 | **Raw 原话正文上云** | Phase 4.1 曾定"Raw 只上索引"，本次按"完整档案"目标**改为上传全文**（77,108 字） | `UPDATE lifeos_document SET body_md=NULL, body_included=0 WHERE path='我的原话Raw.md';` 再重建 KV |
| 2 | **不做字段脱敏** | 按你"不必为普通个人经历反复处理字段"的要求，身份证/手机号/路径**原样保留** | 把 `p41_import.py` 的 `MASKING_ENABLED` 改回 `True` 重跑 |
| 3 | **40 份工程文档排除** | 迁移记录/变更日志/工具说明不上云 | 改 `DIR_RULES` 里那几个前缀为 1 级，重跑 |

---

## 十五、下一步建议

1. **先在手机上打开 `https://lifeos-mvp.wanglei-lifeos.workers.dev/health`**，确认公网可达。
2. **把 MCP 配置加到常用 AI 客户端**（见 9.1），用 `lifeos_archive_stats` 验证连通。
3. **试用三个真实问题**：
   - "我 2008 年发生了什么？"（`lifeos_query_events year=2008`）
   - "道璐是谁？"（`lifeos_get_person`）
   - "我关于竹笛有哪些记录？"（`lifeos_search`）
4. **观察一周后再决定**：是否把 40 份工程文档也上云、是否需要 R2 存原件、是否需要全文索引（FTS5）加速搜索。

---

## 附：本轮新增/修改的文件

| 文件 | 说明 |
|---|---|
| `migrations/0006/0007/0008` | 已应用到生产（15 表 + 3 视图） |
| `Phase4/sql/B*.sql` | 20 个批次，已全部执行 |
| `Phase4/tools/p5_kv_build.py` | KV 重建脚本（新增） |
| `Phase4/tools/p41_dryrun.py` | 增加 `FULL_MIGRATION` 模式 |
| `Phase4/tools/p41_import.py` | 关闭脱敏、正文全量、分块、保留 CRLF、资产索引 |
| `src/index.js` | 新增 6 个 MCP 工具；KV 前缀与 URL 解码 |
| `Phase4/backup/d1_before_full_migration_*.sql` | 迁移前快照（9,051 字节） |
