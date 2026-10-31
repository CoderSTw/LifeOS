# Phase 2E：自动化测试结果

- 生成时间：2026-10-30 17:20:36
- 生成方式：**由测试脚本日志自动提取**，非人工誊写
- 判定口径：`PASS` = 有真实执行证据且断言成立；`FAIL` = 真实执行但断言失败

## 一、套件总览

| 套件 | 项数 | PASS | FAIL | 日志文件 |
|---|---:|---:|---:|---|
| Module A+B：认证与权限 | 37 | 37 | 0 | `phase2e-log-ab.txt` |
| Module C+D：统一模型与失败补偿 | 32 | 32 | 0 | `phase2e-log-cd.txt` |
| Module E：并发 | 17 | 17 | 0 | `phase2e-log-e.txt` |
| Module F：备份与恢复 | 14 | 14 | 0 | `phase2e-log-f.txt` |
| Module G：MCP 协议 | 22 | 22 | 0 | `phase2e-log-g.txt` |
| Module H：2B/2C/2D 回归 | 31 | 31 | 0 | `phase2e-log-h.txt` |
| **合计** | **153** | **153** | **0** | — |

## 二、逐项结果

### Module A+B：认证与权限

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
| PASS | B6 write 创建 允许 | HTTP 201 id=19 |
| PASS | B7 write 更新 允许 | HTTP 200 |
| PASS | B8 write 删除 拒绝 | HTTP 403 |
| PASS | B9 write 管理端点 拒绝 | HTTP 403 |
| PASS | B10 admin 读取 允许 | HTTP 200 |
| PASS | B11 admin 创建 允许 | HTTP 201 id=20 |
| PASS | B12 admin 删除 允许 | HTTP 200 |
| PASS | B13 admin 管理端点 允许 | HTTP 200 |
| PASS | B14 伪造 token 拒绝 | HTTP 401 |
| PASS | B15 缺失权限 拒绝 | HTTP 401 |
| PASS | B16 拒绝操作后 test_people 数量不变 | before=3 after=3 |
| PASS | B17 被拒绝的创建未落库 | 含非法记录=False |
| PASS | B18 被拒绝的更新未生效 | id=1 note=UPDATE 修改成功 |
| PASS | B19 被拒绝的删除未生效 | id=2 HTTP 200 |

### Module C+D：统一模型与失败补偿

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
| PASS | C14 test_events 旧表数据保留 | test_events=16 |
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

### Module E：并发

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | E1-5 并发读 全部 200 | ok=5/5 dist=200:5 197ms |
| PASS | E1-10 并发读 全部 200 | ok=10/10 dist=200:10 180ms |
| PASS | E1-20 并发读 全部 200 | ok=20/20 dist=200:20 301ms |
| PASS | E4 并发创建 10 条全部成功 | 201=10/10 dist=201:10 1125ms |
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

### Module F：备份与恢复

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | F1 D1 导出文件已生成 | size=198386 |
| PASS | F1b 导出含 test_people / test_records | both present |
| PASS | F2 恢复命令执行成功 | import executed |
| PASS | F3 恢复后 test_people 数量一致 | 3 vs 3 |
| PASS | F3b 恢复后 test_people 内容逐字节一致 | 指纹长度 195 / 195，是否相同=True |
| PASS | F3c 恢复后 test_records 有数据 | records=5 |
| PASS | F4 KV 键列表可读取 | count=10 |
| PASS | F4b KV 导出文件已生成 | size=6811 sha256=B0E27E1EE7CD9D85 |
| PASS | F5 KV 恢复并校验一致 | 10/10 |
| PASS | F6 KV 原数据完好 | 10/10 |
| PASS | F7 R2 对象导出成功 | exported=7 |
| PASS | F8 R2 恢复后 SHA256 一致 | 7/7 |
| PASS | F9 R2 原对象 SHA256 未变 | 7/7 |
| PASS | F10 备份清单已生成 | SHA256_MANIFEST.txt |

### Module G：MCP 协议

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

### Module H：2B/2C/2D 回归

| 判定 | 测试项 | 实测细节 |
|---|---|---|
| PASS | H1 /health 返回 200 | HTTP 200 |
| PASS | H2 未知路径 404 | HTTP 404 |
| PASS | H3 连续 5 次 /health 均 200 | 5/5 |
| PASS | H4 test_people 基线可读 | count=3 |
| PASS | H5 创建成功 201 | HTTP 201 id=21 |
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
| PASS | H16 test_events 可读 | count=16 |
| PASS | H17 D1 batch 写入 201 | HTTP 201 |
| PASS | H18 失败 batch 500 | HTTP 500 |
| PASS | H18b 失败 batch 完全回滚 | 18 -> 18 |
| PASS | H19 旧联合接口 201 | HTTP 201 |
| PASS | H20 旧联合接口读取一致 | all_present=True |
| PASS | H21 非法 JSON 400 | HTTP 400 |
| PASS | H22 超限上传 413 | HTTP 413 |
| PASS | H23 R2 key 越界 400 | HTTP 400 |
| PASS | H24 KV key 越界 400 | HTTP 400 |
| PASS | H25 Phase 2C 三名虚构人员仍在 | count=3 |

## 三、说明

1. 上表所有行均从各套件日志的 `SUITE SUMMARY` 段自动提取，与日志逐行一致。
2. 原始日志位于项目根目录，文件名见总览表。
3. 测试过程中发现并修复的 6 个真实缺陷、5 个脚本问题，详见 `Phase2E_最终本地综合验收报告.md` 第 5、6 节。
4. 本阶段最高并发为 20，未进行大规模压力测试。
5. 所有测试均针对本地 `127.0.0.1:8787`，无任何云端调用。