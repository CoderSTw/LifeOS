# Phase 3A：修改文件清单

- 生成时间：2026-10-30 18:26:07
- 基准：`Phase3A_PreBackup\`（本阶段开始前的快照）
- 所有路径相对 `C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
- **密钥文件只列存在性，不列哈希**（`.dev.vars` 等）

## 一、修改的文件（2 个）

| 文件 | 修改前 SHA256 | 修改后 SHA256 | 修改原因 |
|---|---|---|---|
| `wrangler.jsonc` | `0C6BAD945D53FD96733F2C839F1B70DEA56FED8202B0B929C6A73E336EE94414` | `FA3114DBC3094CD0E0537D585C2BCEB98D315CF77D979564E5613B0AC60FB712` | 新增 vars.ENVIRONMENT、observability、triggers.crons、ratelimits；DB_RESTORE 保留但加注释说明仅本地用 |
| `src\index.js` | `C8996181314CCBDCA6A63D7BBC085EF3E71CDB66D11886B1CDDC6ADA30DA1603` | `B338FF78AE1C95569ACAABD2A62BF4889F9D75D115AFF7AC66945412C4238D51` | 全局异常兜底+requestId；原生限流；/health 读环境；生产模式强制关故障注入；认证改 async+常量时间比较+哈希模式；日志清理 scheduled + 管理端点；调试抛异常端点 |

## 二、新增的文件

| 文件 | 大小 | SHA256 | 用途 |
|---|---:|---|---|
| `.gitignore` | 1277 | `6242CBFE4C0258BEBC74DBE6E3B5A30B371AB3F2AABACF842E1FCFB180F13527` | 排除 .dev.vars / .wrangler / node_modules / 备份 / 日志（B1） |
| `migrations\0004_phase3a_create_test_people.sql` | 1121 | `17C84F439B4188A1DD85B6524AB790242C3000EF0C536AD7AE8634E44B019FBE` | 补齐 test_people 的 migration（B2） |
| `wrangler.production.jsonc.example` | 2743 | `383252112A6034E0735BA07DD668259D86E28AAF95C7DCCAE2195B35E07F93CD` | 生产配置模板，全部使用 <FILL:...> 占位符（B5/B6/B7/B8） |
| `prep-prod-vars.ps1` | 2766 | `782CDE327F3AE01E5B1E2CE07D0597BA77647340064C9043319F71127D0D4D6A` | 生成哈希凭证的生产模式测试配置 |
| `run-phase3a-fixes.ps1` | 8924 | `2C962AF2188C1DC49C8D58D070773FFECBC8694C17683EA1CF8FEBCF7ABA5F25` | 3A 修复项专项测试 |
| `run-phase3a-ratelimit.ps1` | 2644 | `7E65FB0FD0E894A1E94FE7CF1A87FB3AAF8C04B354C7C799C44BCDF0A8D16907` | 原生限流确定性验证 |
| `run-phase3a-prodmode.ps1` | 4049 | `C3AB1F7E49CA579D6AA424269054841F7663FB1D9AA10004BFFAE2CAB8B66D54` | 生产模式验证（hashed 认证 + 注入关闭） |
| `run-phase3a-manifest.ps1` | 2908 | `33A3F98AFE71DF59851D10562410A6F66EA0E0702BA8B3FC1060187FF47B4DBF` | 生成 SHA256 清单与文件差异 |
| `gen-phase3a-regression.ps1` | 4775 | `F9F316BD04B0507372541A8EC956BF284AE98DF1E3B7283C1BACBF9774792104` | 从日志生成全量回归报告 |
| `phase3a-log-fixes.txt` | 5015 | `FCF8F1298A3D721E7390285F210425A35A981EDC5FB61E2D5A3C84F3D5CF356C` | 3A 修复项测试原始日志 |
| `phase3a-log-ratelimit.txt` | 2480 | `D61BCEDB042D2D9F653729F3904C0F22955010B5C960573C506933906521A70A` | 限流测试原始日志 |
| `phase3a-log-prodmode.txt` | 3169 | `F77FDDD5CCC1DD03AC5809D9837D013B3C43C860D57BE8EC78E6CA589CF2C5CF` | 生产模式测试原始日志 |
| `phase3a-file-diff.txt` | 530 | `1B1B8DAD8984F26F6D1DF2CA5E18FB3752CE80100EF296196860A2592019A5E5` | 修改前后哈希对照 |
| `Phase3A_SHA256清单.txt` | 8665 | `60342612DD0818F4ED713AFCA90EFB9DB01B7564BD3F0612C61A4F9D6D57F0FE` | 全量文件 SHA256 清单 |
| `Phase3A_部署前问题修复报告.md` | 16885 | `049BD9B55817685D1E84B9CBA0E4A33C07E080760A77B488608738B2FA615B5C` | 交付物 1 |
| `Phase3A_全量回归测试报告.md` | 15081 | `F22558627569A33D9229B89B5CE070A48FA76EFFC56DE5629056A844F0395AA5` | 交付物 2（由日志自动生成） |
| `Phase3A_生产认证设计说明.md` | 10029 | `BFD012A8F6A00192088B526490450CC5E4330B60AF0C02B4773295463CEEF51D` | 交付物 3 |
| `Phase3A_云端配置准备清单.md` | 8987 | `AFA0F02F5F7E1A02BFBFE76C4AFE76A2B7F84E6191D0ABC968163ADC13D02455` | 交付物 4 |
| `Phase3A_修改文件清单.md` | - | （本文件自引用） | 交付物 5（本文件） |

## 三、密钥文件（仅列存在性，不列哈希）

| 文件 | 存在 | 说明 |
|---|---|---|
| `.dev.vars` | 是 | 当前生效的本地配置（明文凭证，仅本地） |
| `.dev.vars.prod` | 是 | 生产模式测试配置（哈希凭证 + production） |
| `.dev.vars.local.bak` | 是 | 本地配置备份（用于生产模式测试后恢复） |

> 这三个文件均被 `.gitignore` 排除，不会进入版本控制。

## 四、新增目录

| 目录 | 内容 |
|---|---|
| `Phase3A_PreBackup\` | 前置备份 6 个文件（wrangler.jsonc / index.js / .dev.vars / schema.sql / migrations） |

## 五、明确未修改的文件

| 文件 | 说明 |
|---|---|
| `package.json` | 哈希未变，**未新增任何依赖** |
| `package-lock.json` | 哈希未变 |
| `schema.sql` | 哈希未变（Phase 2C 原始建表脚本） |
| `migrations\0002_*.sql` / `0003_*.sql` | 未改动 |
| `backup-phase-2c\` / `backup-phase-2d\` / `Phase2E_PreBackup\` | 未改动 |
| `Phase2C_*` / `Phase2D_*` / `Phase2E_*` / `Phase3_*` 报告 | 未覆盖 |
| `phase2c-*` / `phase2d-*` / `phase2e-*` 日志与脚本 | 未覆盖（仅 `phase2e-log-*.txt` 被回归重跑刷新） |
| `run-phase2e-*.ps1` 测试脚本 | 未修改 |
| `phase2e-lib.ps1` | **有修改**：新增 ServicePointManager 连接上限设置（见下） |

## 六、数据与运行时改动

| 对象 | 改动 |
|---|---|
| D1 `d1_migrations` | 新增 0004 记录 |
| D1 `test_people` | **未改动数据**（仍 3 条） |
| D1 `test_events` / `test_records` / `test_operations` | 回归测试产生若干新行 |
| D1 `test_auth_log` | 回归测试累积；已删除 1 条测试插入的 2020 年旧记录 |
| D1 恢复库 `lifeos-cloud-test-db-restore` | 被清空并重新迁移（用于 B2 全新库验证） |
| KV / R2 | 回归测试新增测试 key/对象 |
| `.wrangler/state` | **完整保留，未删除** |

## 七、说明

1. 本阶段**未安装任何新依赖**，`package.json` / `package-lock.json` 哈希未变。
2. `phase2e-lib.ps1` 的改动是测试基础设施修复：.NET Framework 默认每主机连接数为 2，
   会导致并发测试全部超时，已提高到 200。此改动不影响被测代码。
3. 所有新增文件均在项目目录内。
4. 完整哈希清单见 `Phase3A_SHA256清单.txt`。