# Phase 3B - 全新隔离库从零执行全部 migration 验证
# 使用 DB_RESTORE 绑定（lifeos-cloud-test-db-restore），不触碰主库 lifeos-cloud-test-db
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$BIN = Join-Path $env:TEMP 'node_modules\wrangler\bin\wrangler.js'
$BIN = Join-Path ($PSScriptRoot) 'node_modules\wrangler\bin\wrangler.js'
$FRESH = 'lifeos-cloud-test-db-restore'
$MAIN  = 'lifeos-cloud-test-db'
$env:WRANGLER_SEND_METRICS = 'false'

Start-Suite 'Phase 3B 全新库从零迁移'

function Check([string]$n, $ok, [string]$d = '') { V($n, [bool]$ok, $d) }

function Sql([string]$db, [string]$q) {
    return (& node $BIN d1 execute $db --local "--command=$q" 2>$null | Out-String)
}

# 带 stderr 的版本：用于必须确认成功的破坏性操作，避免静默失败被当成成功
function SqlRaw([string]$db, [string]$q) {
    return (& node $BIN d1 execute $db --local "--command=$q" 2>&1 | Out-String)
}

# ---------------------------------------------------------------- 清空隔离库
Note '清空隔离库（仅 DB_RESTORE，不动主库）'

$tables = @('test_people', 'test_events', 'test_records', 'test_operations', 'test_auth_log',
            'auth_clients', 'auth_credentials', 'd1_migrations')
$dropSql = ($tables | ForEach-Object { "DROP TABLE IF EXISTS $_;" }) -join ' '
$dropOut = SqlRaw $FRESH $dropSql
L ('drop output: ' + (($dropOut -split "`n" | Where-Object { $_ -match 'executed successfully|ERROR|error' }) -join ' | '))

$remain = Sql $FRESH "SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%';"
L ('after drop, table count: ' + (($remain -split "`n" | Where-Object { $_ -match '"c"' }) -join ' '))
$remainN = [int][regex]::Match($remain, '"c":\s*(\d+)').Groups[1].Value
Check 'M1 隔离库已清空' ($remainN -eq 0) ("剩余表数=" + $remainN)

# 清空后必须为空，否则后续"从零迁移"结论不成立 —— 明确失败，不继续
if ($remainN -ne 0) {
    L '隔离库未能清空，后续迁移结论不可信，终止本轮。'
    $summary = Finish-Suite 'phase3b-log-migration'
    return
}

# ---------------------------------------------------------------- 主库基线（迁移前）
$mainBefore = Sql $MAIN "SELECT (SELECT COUNT(*) FROM test_people) AS people, (SELECT COUNT(*) FROM test_records) AS records, (SELECT COUNT(*) FROM test_events) AS events;"
L ('main db before: ' + (($mainBefore -split "`n" | Where-Object { $_ -match '"people"' }) -join ' '))

# ---------------------------------------------------------------- 从零迁移
Note '从零执行全部 migration'

$out = & node $BIN d1 migrations apply $FRESH --local 2>&1 | Out-String
$lines = $out -split "`n" | Where-Object { $_ -match '\.sql|executed successfully|Migrations to be applied' }
foreach ($l in $lines) { L ('  ' + $l.Trim()) }

$applied = Sql $FRESH "SELECT COUNT(*) AS c FROM d1_migrations;"
L ('applied migrations: ' + (($applied -split "`n" | Where-Object { $_ -match '"c"' }) -join ' '))
Check 'M3 d1_migrations 记录 4 条' ($applied -match '"c":\s*4') '4 条'

# 直接核对 d1_migrations 里的文件名，而不是解析 apply 的输出文本
$migNames = Sql $FRESH "SELECT name FROM d1_migrations ORDER BY id;"
$wantMigs = @('0002_phase2d_create_test_events.sql', '0003_phase2e_auth_records_ops.sql',
              '0004_phase3a_create_test_people.sql', '0005_phase3b_auth_clients.sql')
$missMig = @($wantMigs | Where-Object { $migNames -notmatch [regex]::Escape($_) })
foreach ($m in $wantMigs) { L ('  migration ' + $m + ' : ' + $(if ($migNames -match [regex]::Escape($m)) { 'APPLIED' } else { 'MISSING' })) }
Check 'M2 四个 migration 全部被应用' ($missMig.Count -eq 0) ('缺失=' + $(if ($missMig.Count) { $missMig -join ',' } else { '无' }))

# ---------------------------------------------------------------- 表齐全性
Note '表结构齐全性'

$expect = @('auth_clients', 'auth_credentials', 'test_auth_log', 'test_events',
            'test_operations', 'test_people', 'test_records')
$tblDump = Sql $FRESH "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name;"
foreach ($t in $expect) {
    L ('  table ' + $t + ' : ' + $(if ($tblDump -match ('"' + $t + '"')) { 'OK' } else { 'MISSING' }))
}
$missing = @($expect | Where-Object { $tblDump -notmatch ('"' + $_ + '"') })
Check 'M4 全部 7 张业务表由 migration 建出' ($missing.Count -eq 0) ('缺失=' + $(if ($missing.Count) { $missing -join ',' } else { '无' }))

$peopleSchema = Sql $FRESH "SELECT sql FROM sqlite_master WHERE name='test_people';"
Check 'M5 test_people 结构由 migration 创建' ($peopleSchema -match 'CREATE TABLE') '含 CREATE TABLE'

$logCols = Sql $FRESH "SELECT name FROM pragma_table_info('test_auth_log');"
Check 'M6 test_auth_log 含 client_id 列' ($logCols -match '"client_id"') 'P1 新增列存在'
Check 'M7 test_auth_log 含 credential_id 列' ($logCols -match '"credential_id"') 'P1 新增列存在'

$idx = Sql $FRESH "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_auth%';"
Check 'M8 P1 索引已建立' (($idx -match 'idx_auth_credentials_client') -and ($idx -match 'idx_auth_credentials_status')) '2 个索引'

$emptyPeople = Sql $FRESH "SELECT COUNT(*) AS c FROM test_people;"
$emptyN = [int][regex]::Match($emptyPeople, '"c":\s*(\d+)').Groups[1].Value
Check 'M9 全新库 test_people 为空（只建结构不塞数据）' ($emptyN -eq 0) ("行数=" + $emptyN)

# ---------------------------------------------------------------- 主库未被影响
Note '主库未被影响'

$mainAfter = Sql $MAIN "SELECT (SELECT COUNT(*) FROM test_people) AS people, (SELECT COUNT(*) FROM test_records) AS records, (SELECT COUNT(*) FROM test_events) AS events;"
L ('main db after : ' + (($mainAfter -split "`n" | Where-Object { $_ -match '"people"' }) -join ' '))
$p1 = [regex]::Match($mainBefore, '"people":\s*(\d+)').Groups[1].Value
$p2 = [regex]::Match($mainAfter, '"people":\s*(\d+)').Groups[1].Value
$r1 = [regex]::Match($mainBefore, '"records":\s*(\d+)').Groups[1].Value
$r2 = [regex]::Match($mainAfter, '"records":\s*(\d+)').Groups[1].Value
Check 'M10 主库 test_people 行数不变' ($p1 -eq $p2 -and $p1 -ne '') ("before=$p1 after=$p2")
Check 'M11 主库 test_records 行数不变' ($r1 -eq $r2 -and $r1 -ne '') ("before=$r1 after=$r2")

$summary = Finish-Suite 'phase3b-log-migration'
