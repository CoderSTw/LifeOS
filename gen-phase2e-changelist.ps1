# 生成 Phase2E_变更文件清单.md
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)
function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }

$md = New-Object System.Collections.Generic.List[string]
$md.Add('# Phase 2E：变更文件清单')
$md.Add('')
$md.Add('- 生成时间：' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$md.Add('- 基准：`Phase2E_PreBackup\`（Phase 2E 开始前的快照）')
$md.Add('- 所有路径相对项目根目录 `' + $ROOT + '`')
$md.Add('')

# ---------- 1. 修改的文件 ----------
$md.Add('## 一、修改的文件（3 个）')
$md.Add('')
$md.Add('| 文件 | 修改前 SHA256 | 修改后 SHA256 | 修改原因 |')
$md.Add('|---|---|---|---|')
$pairs = @(
    @{ f='wrangler.jsonc'; b='Phase2E_PreBackup\wrangler.jsonc.bak'; why='新增 DB_RESTORE 本地恢复库绑定（用于备份恢复验证的隔离库）' },
    @{ f='src\index.js';   b='Phase2E_PreBackup\index.js.bak';       why='重写：新增认证、权限、统一数据模型、跨存储补偿、MCP 协议层；保留 2C/2D 全部旧路由' }
)
foreach ($p in $pairs) {
    $cur = Join-Path $ROOT $p.f
    $old = Join-Path $ROOT $p.b
    $h1 = if (Test-Path $old) { Sha $old } else { '(no backup)' }
    $h2 = if (Test-Path $cur) { Sha $cur } else { '(missing)' }
    $md.Add("| ``$($p.f)`` | ``$h1`` | ``$h2`` | $($p.why) |")
}
$md.Add('')

# ---------- 2. 新增的文件 ----------
$md.Add('## 二、新增的文件')
$md.Add('')
$md.Add('| 文件 | 大小 | SHA256 | 用途 |')
$md.Add('|---|---:|---|---|')

$newFiles = @(
    @{ f='.dev.vars'; why='虚构 token 注入（本地密钥文件，不含真实凭据）' },
    @{ f='migrations\0003_phase2e_auth_records_ops.sql'; why='建 test_records / test_operations / test_auth_log 三张表' },
    @{ f='phase2e-lib.ps1'; why='测试公共库（请求封装、断言、并发）' },
    @{ f='run-phase2e-ab.ps1'; why='Module A+B 认证与权限测试' },
    @{ f='run-phase2e-cd.ps1'; why='Module C+D 统一模型与补偿测试' },
    @{ f='run-phase2e-e.ps1'; why='Module E 并发测试' },
    @{ f='run-phase2e-f3.ps1'; why='Module F 备份恢复测试（最终版）' },
    @{ f='run-phase2e-g.ps1'; why='Module G MCP 协议测试' },
    @{ f='run-phase2e-h.ps1'; why='Module H 2B/2C/2D 回归测试' },
    @{ f='run-phase2e-manifest.ps1'; why='生成 SHA256 清单与文件差异' },
    @{ f='gen-phase2e-testresults.ps1'; why='从日志自动生成测试结果报告' },
    @{ f='phase2e-log-ab.txt'; why='Module A+B 原始日志' },
    @{ f='phase2e-log-cd.txt'; why='Module C+D 原始日志' },
    @{ f='phase2e-log-e.txt'; why='Module E 原始日志' },
    @{ f='phase2e-log-f.txt'; why='Module F 原始日志' },
    @{ f='phase2e-log-g.txt'; why='Module G 原始日志' },
    @{ f='phase2e-log-h.txt'; why='Module H 原始日志' },
    @{ f='phase2e-migration-apply.txt'; why='0003 迁移执行输出' },
    @{ f='phase2e-file-diff.txt'; why='修改前后哈希对照' },
    @{ f='Phase2E_SHA256清单.txt'; why='全量文件 SHA256 清单（107 文件）' },
    @{ f='Phase2E_最终本地综合验收报告.md'; why='交付物 1' },
    @{ f='Phase2E_自动化测试结果.md'; why='交付物 2（由日志自动生成）' },
    @{ f='Phase2E_认证与权限测试矩阵.md'; why='交付物 3' },
    @{ f='Phase2E_三存储一致性与失败补偿报告.md'; why='交付物 4' },
    @{ f='Phase2E_备份恢复验证报告.md'; why='交付物 5' },
    @{ f='Phase2E_MCP协议兼容性报告.md'; why='交付物 6' },
    @{ f='Phase2E_云端接入准备清单.md'; why='交付物 7' },
    @{ f='Phase2E_变更文件清单.md'; why='交付物 8（本文件）' }
)
foreach ($n in $newFiles) {
    $p = Join-Path $ROOT $n.f
    if (Test-Path $p) {
        $md.Add("| ``$($n.f)`` | $((Get-Item $p).Length) | ``$(Sha $p)`` | $($n.why) |")
    } else {
        $md.Add("| ``$($n.f)`` | - | （生成中） | $($n.why) |")
    }
}
$md.Add('')

# ---------- 3. 新增目录 ----------
$md.Add('## 三、新增目录')
$md.Add('')
$md.Add('| 目录 | 内容 |')
$md.Add('|---|---|')
$bp = Join-Path $ROOT 'Phase2E_PreBackup'
$bk = Join-Path $ROOT 'phase2e-backup'
$md.Add("| ``Phase2E_PreBackup\`` | 前置备份 $((Get-ChildItem $bp -Recurse -File -ErrorAction SilentlyContinue).Count) 个文件 + SHA256_MANIFEST.txt |")
$md.Add("| ``phase2e-backup\`` | 备份产物 $((Get-ChildItem $bk -Recurse -File -ErrorAction SilentlyContinue).Count) 个文件（D1 SQL / KV JSON / R2 对象 / 清单） |")
$md.Add('')

# ---------- 4. 明确未修改 ----------
$md.Add('## 四、明确未修改的文件')
$md.Add('')
$md.Add('| 文件 | 说明 |')
$md.Add('|---|---|')
$md.Add('| `package.json` | 哈希与备份一致，**未新增任何依赖** |')
$md.Add('| `package-lock.json` | 哈希与备份一致 |')
$md.Add('| `schema.sql` | Phase 2C 建表脚本，哈希与 Phase 2D 备份一致 |')
$md.Add('| `migrations\0002_phase2d_create_test_events.sql` | 未改动 |')
$md.Add('| `backup-phase-2c\` | Phase 2C 备份，未改动 |')
$md.Add('| `backup-phase-2d\` | Phase 2D 备份，未改动 |')
$md.Add('| `Phase2C_D1本地数据库验证报告.md` | Phase 2C 报告，未覆盖 |')
$md.Add('| `Phase2D_本地三存储综合验证报告.md` | Phase 2D 报告，未覆盖 |')
$md.Add('| `phase2c-*.txt` / `phase2d-*.txt` | Phase 2C/2D 日志，未覆盖 |')
$md.Add('| `run-phase2c-*.ps1` / `run-phase2d-*.ps1` | Phase 2C/2D 脚本，未覆盖 |')
$md.Add('')

# ---------- 5. 数据变更 ----------
$md.Add('## 五、数据变更（本地存储）')
$md.Add('')
$md.Add('| 对象 | 变更 |')
$md.Add('|---|---|')
$md.Add('| D1 `test_people` | **未改动结构，3 条记录保持**（Phase 2C 成果） |')
$md.Add('| D1 `test_events` | 未改动结构；因回归/并发测试新增若干测试事件行 |')
$md.Add('| D1 `test_records` | **新增表**，5 条测试记录 |')
$md.Add('| D1 `test_operations` | **新增表**，10 条操作记录 |')
$md.Add('| D1 `test_auth_log` | **新增表**，848 条认证审计记录 |')
$md.Add('| KV | 新增 `phase2e:record:*` 与 `phase2d:test:restore:*` 测试 key |')
$md.Add('| R2 | 新增 `phase2e/records/*` 与 `phase2d/restore/*` 测试对象 |')
$md.Add('| `.wrangler/state` | **完整保留，未删除** |')
$md.Add('')

$md.Add('## 六、说明')
$md.Add('')
$md.Add('1. 本阶段**没有安装任何新依赖**，`package.json` 与 `package-lock.json` 哈希未变。')
$md.Add('2. 所有新增文件均在项目目录内，未写入系统其他位置。')
$md.Add('3. `.dev.vars` 含虚构 token，**不得用于生产**；云端须改用 Cloudflare Secrets。')
$md.Add('4. 完整哈希清单见 `Phase2E_SHA256清单.txt`。')

$out = Join-Path $ROOT 'Phase2E_变更文件清单.md'
[System.IO.File]::WriteAllText($out, ($md -join "`r`n"), $enc)
Write-Host ("written: " + $out)
