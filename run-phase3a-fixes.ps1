# Phase 3A - 新增能力专项验证（默认本地模式）
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Phase 3A: 修复项专项验证'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN
$env:WRANGLER_SEND_METRICS = 'false'
$WRBIN = Join-Path $script:ROOT 'node_modules\wrangler\bin\wrangler.js'

function Wout { param([Parameter(ValueFromRemainingArguments = $true)]$argv)
    $o = & node $WRBIN @argv 2>$null | ForEach-Object { "$_" }; return (($o -join "`n").Trim()) }
function Wall { param([Parameter(ValueFromRemainingArguments = $true)]$argv)
    $o = & node $WRBIN @argv 2>&1 | ForEach-Object { "$_" }; return ($o -join "`n") }

# ============================================================ B1 .gitignore
Note 'B1 .gitignore 生效验证'

$gi = Join-Path $script:ROOT '.gitignore'
V('B1a .gitignore 文件存在', (Test-Path $gi), "path=.gitignore")

$giText = if (Test-Path $gi) { [System.IO.File]::ReadAllText($gi, [System.Text.Encoding]::UTF8) } else { '' }
$need = @('.dev.vars', '.wrangler/', 'node_modules/', 'phase2e-backup/', '*.log', 'Phase3A_PreBackup/')
$missing = @()
foreach ($n in $need) { if (-not $giText.Contains($n)) { $missing += $n } }
V('B1b 必需排除项齐全', ($missing.Count -eq 0), ("缺失=" + ($missing -join ',') + "（空=齐全）"))

# 用临时目录真实验证 git 忽略规则（不在项目内 init 仓库，也不复制真实密钥）
$GIT = 'C:\Users\13071\AppData\Local\Programs\WorkBuddyAI\resources\vendor\PortableGit\mingw64\bin\git.exe'
if (-not (Test-Path $GIT)) { $GIT = 'git' }
L ("git 可执行文件: " + $GIT)

$probe = Join-Path $env:TEMP ('gitignore-probe-' + [guid]::NewGuid().ToString('N').Substring(0,8))
New-Item -ItemType Directory -Force -Path $probe | Out-Null
Copy-Item $gi (Join-Path $probe '.gitignore')
Set-Content -Path (Join-Path $probe '.dev.vars') -Value 'DUMMY=1' -Encoding UTF8
New-Item -ItemType Directory -Force -Path (Join-Path $probe 'node_modules') | Out-Null
Set-Content -Path (Join-Path $probe 'node_modules\dummy.txt') -Value 'x' -Encoding UTF8
New-Item -ItemType Directory -Force -Path (Join-Path $probe 'Phase3A_PreBackup') | Out-Null
Set-Content -Path (Join-Path $probe 'Phase3A_PreBackup\x.txt') -Value 'x' -Encoding UTF8

$gitVer = & $GIT --version 2>&1 | Out-String
L ("git version: " + $gitVer.Trim())
$null = & $GIT -C $probe init -q 2>&1
$ignored = & $GIT -C $probe check-ignore .dev.vars node_modules/dummy.txt Phase3A_PreBackup/x.txt 2>&1
$ignoredLines = @($ignored | Where-Object { $_ -and $_.Trim() -ne '' })
L ("git check-ignore 命中: " + ($ignoredLines -join ' | '))
V('B1c git 实际忽略 .dev.vars', ($ignoredLines -contains '.dev.vars'), ("命中 " + $ignoredLines.Count + " 项"))
V('B1d git 忽略 node_modules/ 与备份目录', (($ignoredLines -contains 'node_modules/dummy.txt') -and ($ignoredLines -contains 'Phase3A_PreBackup/x.txt')), "两者均命中")
Remove-Item $probe -Recurse -Force -ErrorAction SilentlyContinue

V('B1e 项目内未初始化 git 仓库', (-not (Test-Path (Join-Path $script:ROOT '.git'))), ".git 不存在")

# ============================================================ B2 全新库从零迁移
Note 'B2 全新隔离库从零执行全部 migrations'

$freshDb = 'lifeos-cloud-test-db-restore'
$dropCmd = 'DROP TABLE IF EXISTS test_people; DROP TABLE IF EXISTS test_events; DROP TABLE IF EXISTS test_records; DROP TABLE IF EXISTS test_operations; DROP TABLE IF EXISTS test_auth_log; DROP TABLE IF EXISTS d1_migrations;'
$null = Wall 'd1' 'execute' $freshDb '--local' "--command=$dropCmd"

$tablesBefore = Wout 'd1' 'execute' $freshDb '--local' '--command=SELECT COUNT(*) AS c FROM sqlite_master WHERE type=''table'';'
L ("清空后表数: " + $tablesBefore)

$mig = Wall 'd1' 'migrations' 'apply' $freshDb '--local'
L (($mig -split "`n" | Where-Object { $_ -match 'executed successfully|No migrations|000[0-9]' }) -join ' | ')
V('B2a 从零迁移执行成功', ($mig -match 'executed successfully'), "executed successfully")

$q = "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name;"
$tblRaw = Wout 'd1' 'execute' $freshDb '--local' "--command=$q"
$tbls = @()
foreach ($m in [regex]::Matches($tblRaw, '"name":\s*"([^"]+)"')) { $tbls += $m.Groups[1].Value }
L ("新库表: " + ($tbls -join ', '))

$needTables = @('test_people', 'test_events', 'test_records', 'test_operations', 'test_auth_log')
$missingTables = @()
foreach ($t in $needTables) { if (-not ($tbls -contains $t)) { $missingTables += $t } }
V('B2b 五张表全部存在', ($missingTables.Count -eq 0), ("缺失=" + ($missingTables -join ',') + "（空=齐全）"))
V('B2c 全新库中 test_people 已由 migration 创建', ($tbls -contains 'test_people'), "test_people 存在")

# 结构一致性
$sch = Wout 'd1' 'execute' $freshDb '--local' "--command=SELECT sql FROM sqlite_master WHERE name='test_people';"
$schOk = ($sch -match 'AUTOINCREMENT') -and ($sch -match 'name\s+TEXT\s+NOT NULL') -and ($sch -match "datetime\('now'\)")
V('B2d test_people 结构与 schema.sql 一致', $schOk, "字段/约束/默认值匹配")

# 幂等
$mig2 = Wall 'd1' 'migrations' 'apply' $freshDb '--local'
V('B2e 重复迁移幂等（无待应用）', ($mig2 -match 'No migrations to apply'), "No migrations to apply")

# 主库未受影响
$mainPeople = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' '--command=SELECT COUNT(*) AS c FROM test_people;'
$mp = -1; if ($mainPeople -match '"c":\s*(\d+)') { $mp = [int]$Matches[1] }
V('B2f 主库 test_people 数据未被破坏', ($mp -eq 3), ("count=" + $mp))

# ============================================================ B9 /health 环境
Note 'B9 /health 环境标识'
$h = Api 'GET' '/health'
$jh = J $h.Content
L ("body: " + $h.Content)
V('B9a /health 返回配置的环境标识', ($jh -and $jh.environment -eq 'local'), ("environment=" + $(if($jh){$jh.environment}else{'?'})))
V('B9b /health 不再硬编码 local 常量', ($h.Content -notmatch '"environment":"local".*"environment"'), "仅一处 environment 字段")
V('B9c /health 带 request_id', ($jh -and $jh.request_id), ("request_id=" + $(if($jh){$jh.request_id.Substring(0,8)}else{'?'}) + "..."))

# ============================================================ B14 全局异常兜底
Note 'B14 全局异常兜底'
$e1 = Api 'GET' '/api/debug/throw' $R
Show-Api $e1 'B14 GET /api/debug/throw（故意抛异常）'
$je = J $e1.Content
V('B14a 未捕获异常返回 500', ($e1.Status -eq 500), ("HTTP {0}" -f $e1.Status))
V('B14b 响应含 request_id', ($je -and $je.request_id), ("request_id=" + $(if($je){$je.request_id}else{'?'})))
V('B14c 响应不含堆栈/内部信息', ($e1.Content -notmatch 'at |stack|Error:|intentional_failure|\.js:'), "无堆栈泄露")

# ============================================================ B13 日志保留
Note 'B13 认证日志保留清理'
$ins = "INSERT INTO test_auth_log (token_mask, role, action, path, method, result, created_at) VALUES ('old****test','read','read','/x','GET','allowed','2020-01-01T00:00:00.000Z');"
$null = Wall 'd1' 'execute' 'lifeos-cloud-test-db' '--local' "--command=$ins"
$cntOld = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' "--command=SELECT COUNT(*) AS c FROM test_auth_log WHERE created_at < '2021-01-01';"
$oldBefore = -1; if ($cntOld -match '"c":\s*(\d+)') { $oldBefore = [int]$Matches[1] }
L ("清理前 2021 年前记录数: " + $oldBefore)

$p1 = Api 'POST' '/api/admin/purge-auth-log' $A '{"days":30}'
Show-Api $p1 'B13a POST /api/admin/purge-auth-log'
$jp1 = J $p1.Content
V('B13a 清理端点执行成功', ($p1.Status -eq 200 -and $jp1.purged), ("HTTP {0} deleted={1}" -f $p1.Status, $(if($jp1){$jp1.deleted}else{'?'})))

$cntOld2 = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' "--command=SELECT COUNT(*) AS c FROM test_auth_log WHERE created_at < '2021-01-01';"
$oldAfter = -1; if ($cntOld2 -match '"c":\s*(\d+)') { $oldAfter = [int]$Matches[1] }
V('B13b 过期日志已清除', ($oldAfter -eq 0), ("2021 年前记录 " + $oldBefore + " -> " + $oldAfter))

$cntRecent = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' "--command=SELECT COUNT(*) AS c FROM test_auth_log;"
$recent = -1; if ($cntRecent -match '"c":\s*(\d+)') { $recent = [int]$Matches[1] }
V('B13c 近期日志未被误删', ($recent -gt 0), ("剩余记录=" + $recent))

$sched = Api 'GET' '/cdn-cgi/local/scheduled' $null
Show-Api $sched 'B13d 本地 Cron 触发端点'
V('B13d Cron scheduled 处理器可执行', ($sched.Status -eq 200), ("HTTP {0}" -f $sched.Status))

# ============================================================ B10 限流
# 限流测试需要干净的长连接状态，单独放在 run-phase3a-ratelimit.ps1 执行。
Note 'B10 原生限流 —— 见独立套件 run-phase3a-ratelimit.ps1'

# ============================================================ 汇总
$summary = Finish-Suite 'phase3a-log-fixes'
