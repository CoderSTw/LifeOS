# Phase 3A：全量回归测试报告

- 生成时间：2026-10-30 18:25:04
- 生成方式：**由各套件日志自动提取**，非人工誊写
- 判定口径：`PASS` = 有真实执行证据且断言成立；`FAIL` = 真实执行但断言失败
- 执行环境：Windows 11 25H2 / Node v22.22.2 / Wrangler 4.156.0 / 本地 127.0.0.1:8787

## 一、套件总览

| 类别 | 套件 | 项数 | PASS | FAIL | 日志 |
|---|---|---:|---:|---:|---|
| 3A | Phase 3A · 修复项专项验证 | 21 | 21 | 0 | `phase3a-log-fixes.txt` |
| 3A | Phase 3A · 原生限流（确定性验证） | 10 | 10 | 0 | `phase3a-log-ratelimit.txt` |
| 3A | Phase 3A · 生产模式（hashed + 注入关闭） | 16 | 16 | 0 | `phase3a-log-prodmode.txt` |
| 回归 | 回归 · 认证与权限（2E） | 37 | 37 | 0 | `phase2e-log-ab.txt` |
| 回归 | 回归 · 统一模型与补偿（2E） | 32 | 32 | 0 | `phase2e-log-cd.txt` |
| 回归 | 回归 · 并发（2E） | 17 | 17 | 0 | `phase2e-log-e.txt` |
| 回归 | 回归 · MCP 协议（2E） | 22 | 22 | 0 | `phase2e-log-g.txt` |
| 回归 | 回归 · 2B/2C/2D 核心 | 31 | 31 | 0 | `phase2e-log-h.txt` |
| 回归 | 回归 · 备份与恢复（2E） | 14 | 14 | 0 | `phase2e-log-f.txt` |
| — | **合计** | **200** | **200** | **0** | — |

## 二、逐项结果

### Phase 3A · 修复项专项验证

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | B1a .gitignore 文件存在 | path=.gitignore |
| PASS | B1b 必需排除项齐全 | 缺失=（空=齐全） |
| PASS | B1c git 实际忽略 .dev.vars | 命中 3 项 |
| PASS | B1d git 忽略 node_modules/ 与备份目录 | 两者均命中 |
| PASS | B1e 项目内未初始化 git 仓库 | .git 不存在 |
| PASS | B2a 从零迁移执行成功 | executed successfully |
| PASS | B2b 五张表全部存在 | 缺失=（空=齐全） |
| PASS | B2c 全新库中 test_people 已由 migration 创建 | test_people 存在 |
| PASS | B2d test_people 结构与 schema.sql 一致 | 字段/约束/默认值匹配 |
| PASS | B2e 重复迁移幂等（无待应用） | No migrations to apply |
| PASS | B2f 主库 test_people 数据未被破坏 | count=3 |
| PASS | B9a /health 返回配置的环境标识 | environment=local |
| PASS | B9b /health 不再硬编码 local 常量 | 仅一处 environment 字段 |
| PASS | B9c /health 带 request_id | request_id=d6204054... |
| PASS | B14a 未捕获异常返回 500 | HTTP 500 |
| PASS | B14b 响应含 request_id | request_id=d48c7bd7-a2f8-4d5c-b368-e88203b98d40 |
| PASS | B14c 响应不含堆栈/内部信息 | 无堆栈泄露 |
| PASS | B13a 清理端点执行成功 | HTTP 200 deleted=1 |
| PASS | B13b 过期日志已清除 | 2021 年前记录 1 -> 0 |
| PASS | B13c 近期日志未被误删 | 剩余记录=861 |
| PASS | B13d Cron scheduled 处理器可执行 | HTTP 200 |

### Phase 3A · 原生限流（确定性验证）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | B10a 阈值内请求正常放行 | 200 次数=3（阈值 3） |
| PASS | B10b 超过阈值返回 429 | 429 次数=3 |
| PASS | B10c 首次 429 出现在第 4 次 | 第4次状态=429 |
| PASS | B10d 429 响应含 rate_limited | error=rate_limited |
| PASS | B10e 429 响应含 request_id | 有 request_id |
| PASS | B10f 429 响应含重试建议 | retry_after_seconds |
| PASS | B10g 429 不泄露内部信息 | 无泄露 |
| PASS | B10h /health 完全豁免限流 | 5/5 为 200 |
| PASS | B10i 窗口过后恢复放行 | HTTP 200 |
| PASS | B10j 恢复后可连续请求 | HTTP 200 |

### Phase 3A · 生产模式（hashed + 注入关闭）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | P1 环境标识读取自配置（production） | environment=production |
| PASS | P2 hashed 模式认证成功 | HTTP 200 role=read |
| PASS | P3 hashed 模式拒绝错误 token | HTTP 401 |
| PASS | P4 hashed 模式仍校验过期 | HTTP 401 |
| PASS | P5 hashed 模式仍校验非法角色 | HTTP 401 |
| PASS | P6 admin token 在 hashed 模式可用 | role=admin |
| PASS | P7 响应不含完整 token | 含完整 token=False |
| PASS | P7b 响应中的凭证均为掩码形式 | 存在 **** 掩码 |
| PASS | P8 响应不含哈希值 | 无 64 位十六进制串 |
| PASS | P9 生产模式拒绝故障注入 | HTTP 400 error=fault_injection_disabled |
| PASS | P9b 被拒绝时未写入任何数据 | 记录不存在 |
| PASS | P10 生产模式禁用调试端点 | HTTP 400 |
| PASS | P11 生产模式读取正常 | HTTP 200 |
| PASS | P12 生产模式 Phase 2C 接口正常 | HTTP 200 |
| PASS | P13 read 仍无法写 | HTTP 403 |
| PASS | P14 write 仍无法访问管理端点 | HTTP 403 |

### 回归 · 认证与权限（2E）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | A1 无 token 被拒绝 | HTTP 401 {"error":"missing_token","action":"read"} |
| PASS | A2 非 Bearer 格式被拒绝 | HTTP 401 |
| PASS | A3 空 Bearer 被拒绝 | HTTP 401 |
| PASS | A4 错误 token 被拒绝 | HTTP 401 |
| PASS | A5 过期 token 被拒绝 | HTTP 401 |
| PASS | A6 非法角色被拒绝 | HTTP 401 |
| PASS | A7 read token 通过 | HTTP 200 |
| PASS | A8 write token 通过 | HTTP 200 |
| PASS | A9 admin token 通过 | HTTP 200 |
| PASS | A10 token 未硬编码在源码 | 命中 0 处 |
| PASS | A10b token 来自 .dev.vars | .dev.vars 存在 |
| PASS | A11 响应只含 token 掩码 | mask=lct_admi****6d3f |
| PASS | A12 审计日志不含完整 token | 含完整 token=False |
| PASS | A13 401 响应无内部信息泄露 | 命中 0 处 |
| PASS | A14 URL 参数无法提权 | GET 本身允许 read，需验证写操作 |
| PASS | A14b URL 参数无法提权(写) | HTTP 403 |
| PASS | A15 自定义头无法提权 | HTTP 403 |
| PASS | A16 请求体伪造 role 无效 | HTTP 403 |
| PASS | B1 read 读取数据 允许 | HTTP 200 |
| PASS | B2 read 创建 拒绝 | HTTP 403 |
| PASS | B3 read 更新 拒绝 | HTTP 403 |
| PASS | B4 read 删除 拒绝 | HTTP 403 |
| PASS | B5 write 读取 允许 | HTTP 200 |
| PASS | B6 write 创建 允许 | HTTP 201 id=22 |
| PASS | B7 write 更新 允许 | HTTP 200 |
| PASS | B8 write 删除 拒绝 | HTTP 403 |
| PASS | B9 write 管理端点 拒绝 | HTTP 403 |
| PASS | B10 admin 读取 允许 | HTTP 200 |
| PASS | B11 admin 创建 允许 | HTTP 201 id=23 |
| PASS | B12 admin 删除 允许 | HTTP 200 |
| PASS | B13 admin 管理端点 允许 | HTTP 200 |
| PASS | B14 伪造 token 拒绝 | HTTP 401 |
| PASS | B15 缺失权限 拒绝 | HTTP 401 |
| PASS | B16 拒绝操作后 test_people 数量不变 | before=3 after=3 |
| PASS | B17 被拒绝的创建未落库 | 含非法记录=False |
| PASS | B18 被拒绝的更新未生效 | id=1 note=UPDATE 修改成功 |
| PASS | B19 被拒绝的删除未生效 | id=2 HTTP 200 |

### 回归 · 统一模型与补偿（2E）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | C1 中文记录 创建并三存储一致 | HTTP 201 all_three_equal=True |
| PASS | C2 特殊字符记录 创建并三存储一致 | HTTP 201 all_three_equal=True |
| PASS | C3 空字符串备注 创建并三存储一致 | HTTP 201 all_three_equal=True |
| PASS | C4 长文本备注 创建并三存储一致 | HTTP 201 all_three_equal=True |
| PASS | phase2e-rec-cn 五字段全等 | 5/5 字段相等, mismatch=[] |
| PASS | phase2e-rec-special 五字段全等 | 5/5 字段相等, mismatch=[] |
| PASS | phase2e-rec-empty 五字段全等 | 5/5 字段相等, mismatch=[] |
| PASS | phase2e-rec-long 五字段全等 | 5/5 字段相等, mismatch=[] |
| PASS | C6 特殊字符 note 完全还原 | len 41 vs 41 |
| PASS | C7 长文本 note 完全还原 | len 1350 vs 1350 |
| PASS | C8 空备注统一为 ""（非 null） | type=string value='' |
| PASS | C9 更新后三存储一致 | HTTP 200 |
| PASS | C9b 更新后五字段仍全等 | mismatched= |
| PASS | C10 时间格式统一 ISO 8601 | YYYY-MM-DDTHH:mm:ss.sssZ |
| PASS | C11 未知字段被规范化丢弃 | 字段数=5 |
| PASS | C12 删除后三存储无残留 | HTTP 404 |
| PASS | C13 test_people 3 条记录完好 | count=3 |
| PASS | C14 test_events 旧表数据保留 | test_events=19 |
| PASS | D0 操作表预清理完成 | remaining=0 |
| PASS | D1 三存储全成功 committed | HTTP 201 status=committed |
| PASS | D2 KV 失败后 D1 已回滚 | status=compensated actual(d1/kv/r2)=False/False/False |
| PASS | D3 R2 失败后 D1+KV 已回滚 | status=compensated actual(d1/kv/r2)=False/False/False |
| PASS | D4 重复提交幂等（未重复写入） | HTTP 200 idempotent=True |
| PASS | D4b 未产生重复记录 | id 出现次数=1 |
| PASS | D5 op id 冲突被拒绝 | HTTP 409 |
| PASS | D6 补偿失败标记 needs_manual | status=needs_manual |
| PASS | D6b 残留被识别（KV 未清理） | actual kv=True d1=False r2=False |
| PASS | D7 操作状态可查询 | status=compensated |
| PASS | D8 操作列表可查询 | count=9 |
| PASS | D9 needs_manual 操作可被识别 | count=1 |
| PASS | D10 人工介入后残留已清除 | HTTP 404 |
| PASS | D11 注入参数被接受（开关为 true） | HTTP 500 |

### 回归 · 并发（2E）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | E1-5 并发读 全部 200 | ok=5/5 dist=200:5 185ms |
| PASS | E1-10 并发读 全部 200 | ok=10/10 dist=200:10 172ms |
| PASS | E1-20 并发读 全部 200 | ok=20/20 dist=200:20 446ms |
| PASS | E4 并发创建 10 条全部成功 | 201=10/10 dist=201:10 1171ms |
| PASS | E4b 无重复记录 | 实际记录数=10 |
| PASS | E4c 并发创建后三存储一致 | 不一致=0/10 |
| PASS | E5 同 ID 并发写 无 5xx | dist=201:1 409:9 |
| PASS | E5b 同 ID 并发创建仅一个成功（其余 409） | 201=1 409=9 |
| PASS | E5c 同 ID 并发写后三存储仍一致 | all_three_equal=True |
| PASS | E6 并发更新 无 5xx | dist=200:10 |
| PASS | E6b 并发更新后三存储一致 | mismatched= |
| PASS | E7 并发删除 无 5xx | dist=200:1 404:9 |
| PASS | E7b 并发删除后记录不存在 | HTTP 404 |
| PASS | E8 并发联合操作 无 5xx | dist=201:5 |
| PASS | E8b 并发联合操作 全部 committed | 201=5/5 |
| PASS | E8c 并发联合后三存储一致 | 不一致=0/5 |
| PASS | E9 并发测试数据已清理 | 残留=0 |

### 回归 · MCP 协议（2E）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | G1 initialize 成功 | protocolVersion=2025-11-25 server=lifeos-cloud-test |
| PASS | G1b 声明 tools 能力 | capabilities={"tools":{"listChanged":false}} |
| PASS | G2 不支持版本返回 -32022 | code=-32022 |
| PASS | G3 通知返回 202 且无 body | HTTP 202 |
| PASS | G4 server/discover 返回支持版本 | versions=2026-07-28,2025-11-25,2025-06-18,2024-11-05 |
| PASS | G5 列出 4 个工具 | count=4 |
| PASS | G5b 四个必需工具齐全 | lifeos_health,lifeos_search_test,lifeos_get_test_record,lifeos_create_test_record |
| PASS | G5c 每个工具都有 inputSchema | type=object |
| PASS | G6 lifeos_health 调用成功 | isError=False |
| PASS | G7 搜索工具返回结果 | count=1 |
| PASS | G8 读取工具返回三存储一致 | all_three_equal=True |
| PASS | G9 read token 写工具被拒绝 | isError=True |
| PASS | G9b 被拒绝的创建未落库 | HTTP 404 |
| PASS | G10 write token 创建成功 | isError=False |
| PASS | G10b MCP 调用真实映射到后端存储 | HTTP 200 all_three_equal=True |
| PASS | G11 未知工具返回 -32602 | code=-32602 |
| PASS | G12 参数缺失返回 isError | isError=True |
| PASS | G13 无认证被拒绝 401 | HTTP 401 |
| PASS | G14 解析错误返回 -32700 | code=-32700 |
| PASS | G15 未知方法返回 -32601 | code=-32601 |
| PASS | G16 不存在记录返回 isError | isError=True |
| PASS | G17 测试记录已清理 | HTTP 404 |

### 回归 · 2B/2C/2D 核心

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | H1 /health 返回 200 | HTTP 200 |
| PASS | H2 未知路径 404 | HTTP 404 |
| PASS | H3 连续 5 次 /health 均 200 | 5/5 |
| PASS | H4 test_people 基线可读 | count=3 |
| PASS | H5 创建成功 201 | HTTP 201 id=24 |
| PASS | H6 单条查询正确 | name=回归测试人员 |
| PASS | H7 更新成功 | note=回归更新 |
| PASS | H8 删除成功 | HTTP 200 |
| PASS | H8b 删除后 404 | HTTP 404 |
| PASS | H9 CLI 与 API 计数一致 | 3 vs 3 |
| PASS | H10 R2 上传 201 | HTTP 201 |
| PASS | H11 R2 下载 SHA256 一致 | sha 一致=True |
| PASS | H12 R2 HEAD 元数据正确 | size=65536 |
| PASS | H13 R2 删除 200 | HTTP 200 |
| PASS | H13b R2 删除后 404 | HTTP 404 |
| PASS | H14 KV 写入 200 | HTTP 200 |
| PASS | H14b KV 读取正确 | HTTP 200 |
| PASS | H14c KV 更新生效 | V2 |
| PASS | H14d KV 删除 200 | HTTP 200 |
| PASS | H15 KV 批量读取 3/3 | found=3 |
| PASS | H16 test_events 可读 | count=19 |
| PASS | H17 D1 batch 写入 201 | HTTP 201 |
| PASS | H18 失败 batch 500 | HTTP 500 |
| PASS | H18b 失败 batch 完全回滚 | 21 -> 21 |
| PASS | H19 旧联合接口 201 | HTTP 201 |
| PASS | H20 旧联合接口读取一致 | all_present=True |
| PASS | H21 非法 JSON 400 | HTTP 400 |
| PASS | H22 超限上传 413 | HTTP 413 |
| PASS | H23 R2 key 越界 400 | HTTP 400 |
| PASS | H24 KV key 越界 400 | HTTP 400 |
| PASS | H25 Phase 2C 三名虚构人员仍在 | count=3 |

### 回归 · 备份与恢复（2E）

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | F1 D1 导出文件已生成 | size=236858 |
| PASS | F1b 导出含 test_people / test_records | both present |
| PASS | F2 恢复命令执行成功 | import executed |
| PASS | F3 恢复后 test_people 数量一致 | 3 vs 3 |
| PASS | F3b 恢复后 test_people 内容逐字节一致 | 指纹长度 195 / 195，是否相同=True |
| PASS | F3c 恢复后 test_records 有数据 | records=5 |
| PASS | F4 KV 键列表可读取 | count=10 |
| PASS | F4b KV 导出文件已生成 | size=6811 sha256=7B17C08F8D42AF25 |
| PASS | F5 KV 恢复并校验一致 | 10/10 |
| PASS | F6 KV 原数据完好 | 10/10 |
| PASS | F7 R2 对象导出成功 | exported=7 |
| PASS | F8 R2 恢复后 SHA256 一致 | 7/7 |
| PASS | F9 R2 原对象 SHA256 未变 | 7/7 |
| PASS | F10 备份清单已生成 | SHA256_MANIFEST.txt |

## 三、说明

1. 上表所有行均从各套件日志的 `SUITE SUMMARY` 段自动提取，与日志逐行一致。
2. 原始日志位于项目根目录，文件名见总览表。
3. Phase 3A 新增 3 个套件（修复项 / 限流 / 生产模式），其余 6 个为 Phase 2B–2E 核心能力的回归重跑。
4. 限流套件在**临时低阈值（3 次/10 秒）**下执行，以获得确定性结果；生产阈值为 120 次/60 秒，尚未验证。
5. 生产模式套件在独立 `.dev.vars`（hashed 凭证 + ENVIRONMENT=production）下执行，测试后已恢复本地配置。
6. 全部测试针对本地 `127.0.0.1:8787`，无任何云端调用。
7. 本阶段最高并发为 20，未进行大规模压力测试。