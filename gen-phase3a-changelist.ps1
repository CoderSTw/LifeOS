# 生成 Phase3A_修改文件清单.md
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)
function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }

$md = New-Object System.Collections.Generic.List[string]
$md.Add('# Phase 3A：修改文件清单')
$md.Add('')
$md.Add('- 生成时间：' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$md.Add('- 基准：`Phase3A_PreBackup\`（本阶段开始前的快照）')
$md.Add('- 所有路径相对 `' + $ROOT + '`')
$md.Add('- **密钥文件只列存在性，不列哈希**（`.dev.vars` 等）')
$md.Add('')

# 一、修改
$md.Add('## 一、修改的文件（2 个）')
$md.Add('')
$md.Add('| 文件 | 修改前 SHA256 | 修改后 SHA256 | 修改原因 |')
$md.Add('|---|---|---|---|')
$pairs = @(
    @{ f='wrangler.jsonc'; b='Phase3A_PreBackup\wrangler.jsonc'; why='新增 vars.ENVIRONMENT、observability、triggers.crons、ratelimits；DB_RESTORE 保留但加注释说明仅本地用' },
    @{ f='src\index.js';   b='Phase3A_PreBackup\index.js';       why='全局异常兜底+requestId；原生限流；/health 读环境；生产模式强制关故障注入；认证改 async+常量时间比较+哈希模式；日志清理 scheduled + 管理端点；调试抛异常端点' }
)
foreach ($p in $pairs) {
    $cur = Join-Path $ROOT $p.f
    $old = Join-Path $ROOT $p.b
    $h1 = if (Test-Path $old) { Sha $old } else { '(no backup)' }
    $h2 = if (Test-Path $cur) { Sha $cur } else { '(missing)' }
    $md.Add("| ``$($p.f)`` | ``$h1`` | ``$h2`` | $($p.why) |")
}
$md.Add('')

# 二、新增
$md.Add('## 二、新增的文件')
$md.Add('')
$md.Add('| 文件 | 大小 | SHA256 | 用途 |')
$md.Add('|---|---:|---|---|')
$newFiles = @(
    @{ f='.gitignore'; why='排除 .dev.vars / .wrangler / node_modules / 备份 / 日志（B1）' },
    @{ f='migrations\0004_phase3a_create_test_people.sql'; why='补齐 test_people 的 migration（B2）' },
    @{ f='wrangler.production.jsonc.example'; why='生产配置模板，全部使用 <FILL:...> 占位符（B5/B6/B7/B8）' },
    @{ f='prep-prod-vars.ps1'; why='生成哈希凭证的生产模式测试配置' },
    @{ f='run-phase3a-fixes.ps1'; why='3A 修复项专项测试' },
    @{ f='run-phase3a-ratelimit.ps1'; why='原生限流确定性验证' },
    @{ f='run-phase3a-prodmode.ps1'; why='生产模式验证（hashed 认证 + 注入关闭）' },
    @{ f='run-phase3a-manifest.ps1'; why='生成 SHA256 清单与文件差异' },
    @{ f='gen-phase3a-regression.ps1'; why='从日志生成全量回归报告' },
    @{ f='phase3a-log-fixes.txt'; why='3A 修复项测试原始日志' },
    @{ f='phase3a-log-ratelimit.txt'; why='限流测试原始日志' },
    @{ f='phase3a-log-prodmode.txt'; why='生产模式测试原始日志' },
    @{ f='phase3a-file-diff.txt'; why='修改前后哈希对照' },
    @{ f='Phase3A_SHA256清单.txt'; why='全量文件 SHA256 清单' },
    @{ f='Phase3A_部署前问题修复报告.md'; why='交付物 1' },
    @{ f='Phase3A_全量回归测试报告.md'; why='交付物 2（由日志自动生成）' },
    @{ f='Phase3A_生产认证设计说明.md'; why='交付物 3' },
    @{ f='Phase3A_云端配置准备清单.md'; why='交付物 4' },
    @{ f='Phase3A_修改文件清单.md'; why='交付物 5（本文件）' }
)
foreach ($n in $newFiles) {
    $p = Join-Path $ROOT $n.f
    if (Test-Path $p) { $md.Add("| ``$($n.f)`` | $((Get-Item $p).Length) | ``$(Sha $p)`` | $($n.why) |") }
    else { $md.Add("| ``$($n.f)`` | - | （本文件自引用） | $($n.why) |") }
}
$md.Add('')

# 三、密钥文件
$md.Add('## 三、密钥文件（仅列存在性，不列哈希）')
$md.Add('')
$md.Add('| 文件 | 存在 | 说明 |')
$md.Add('|---|---|---|')
foreach ($sf in @('.dev.vars', '.dev.vars.prod', '.dev.vars.local.bak')) {
    $ex = if (Test-Path $sf) { '是' } else { '否' }
    $note = switch ($sf) {
        '.dev.vars'            { '当前生效的本地配置（明文凭证，仅本地）' }
        '.dev.vars.prod'       { '生产模式测试配置（哈希凭证 + production）' }
        '.dev.vars.local.bak'  { '本地配置备份（用于生产模式测试后恢复）' }
    }
    $md.Add("| ``$sf`` | $ex | $note |")
}
$md.Add('')
$md.Add('> 这三个文件均被 `.gitignore` 排除，不会进入版本控制。')
$md.Add('')

# 四、新增目录
$md.Add('## 四、新增目录')
$md.Add('')
$bp = Join-Path $ROOT 'Phase3A_PreBackup'
$cnt = (Get-ChildItem $bp -Recurse -File -ErrorAction SilentlyContinue).Count
$md.Add("| 目录 | 内容 |")
$md.Add("|---|---|")
$md.Add("| ``Phase3A_PreBackup\`` | 前置备份 $cnt 个文件（wrangler.jsonc / index.js / .dev.vars / schema.sql / migrations） |")
$md.Add('')

# 五、未修改
$md.Add('## 五、明确未修改的文件')
$md.Add('')
$md.Add('| 文件 | 说明 |')
$md.Add('|---|---|')
$md.Add('| `package.json` | 哈希未变，**未新增任何依赖** |')
$md.Add('| `package-lock.json` | 哈希未变 |')
$md.Add('| `schema.sql` | 哈希未变（Phase 2C 原始建表脚本） |')
$md.Add('| `migrations\0002_*.sql` / `0003_*.sql` | 未改动 |')
$md.Add('| `backup-phase-2c\` / `backup-phase-2d\` / `Phase2E_PreBackup\` | 未改动 |')
$md.Add('| `Phase2C_*` / `Phase2D_*` / `Phase2E_*` / `Phase3_*` 报告 | 未覆盖 |')
$md.Add('| `phase2c-*` / `phase2d-*` / `phase2e-*` 日志与脚本 | 未覆盖（仅 `phase2e-log-*.txt` 被回归重跑刷新） |')
$md.Add('| `run-phase2e-*.ps1` 测试脚本 | 未修改 |')
$md.Add('| `phase2e-lib.ps1` | **有修改**：新增 ServicePointManager 连接上限设置（见下） |')
$md.Add('')

# 六、测试库改动
$md.Add('## 六、数据与运行时改动')
$md.Add('')
$md.Add('| 对象 | 改动 |')
$md.Add('|---|---|')
$md.Add('| D1 `d1_migrations` | 新增 0004 记录 |')
$md.Add('| D1 `test_people` | **未改动数据**（仍 3 条） |')
$md.Add('| D1 `test_events` / `test_records` / `test_operations` | 回归测试产生若干新行 |')
$md.Add('| D1 `test_auth_log` | 回归测试累积；已删除 1 条测试插入的 2020 年旧记录 |')
$md.Add('| D1 恢复库 `lifeos-cloud-test-db-restore` | 被清空并重新迁移（用于 B2 全新库验证） |')
$md.Add('| KV / R2 | 回归测试新增测试 key/对象 |')
$md.Add('| `.wrangler/state` | **完整保留，未删除** |')
$md.Add('')

$md.Add('## 七、说明')
$md.Add('')
$md.Add('1. 本阶段**未安装任何新依赖**，`package.json` / `package-lock.json` 哈希未变。')
$md.Add('2. `phase2e-lib.ps1` 的改动是测试基础设施修复：.NET Framework 默认每主机连接数为 2，')
$md.Add('   会导致并发测试全部超时，已提高到 200。此改动不影响被测代码。')
$md.Add('3. 所有新增文件均在项目目录内。')
$md.Add('4. 完整哈希清单见 `Phase3A_SHA256清单.txt`。')

$out = Join-Path $ROOT 'Phase3A_修改文件清单.md'
[System.IO.File]::WriteAllText($out, ($md -join "`r`n"), $enc)
Write-Host ('written: ' + $out)
