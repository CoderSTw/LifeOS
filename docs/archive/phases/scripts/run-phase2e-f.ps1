# Phase 2E - Module F: Backup & Restore (local)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module F: Backup & Restore'
$A = $script:TOK_ADMIN
$env:WRANGLER_SEND_METRICS = 'false'

$bkDir = Join-Path $script:ROOT 'phase2e-backup'
if (-not (Test-Path $bkDir)) { New-Item -ItemType Directory -Force -Path $bkDir | Out-Null }

function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }
function SafeName($k) { return ($k -replace '[\\/:*?"<>|]', '_') }

# ============================================================ D1
Note 'F1 D1 本地导出'
$d1Sql = Join-Path $bkDir 'd1-backup.sql'
if (Test-Path $d1Sql) { Remove-Item $d1Sql -Force }
$out1 = & npx.cmd wrangler d1 export lifeos-cloud-test-db --local --output=$d1Sql 2>&1 | Out-String
L $out1
$d1Exists = Test-Path $d1Sql
$d1Size = if ($d1Exists) { (Get-Item $d1Sql).Length } else { 0 }
$d1Sha = if ($d1Exists) { Sha $d1Sql } else { '' }
L ("file=" + $d1Sql)
L ("size=" + $d1Size + " bytes")
L ("sha256=" + $d1Sha)
V('F1 D1 导出文件已生成', ($d1Exists -and $d1Size -gt 0), ("size=" + $d1Size))

# 记录导出内容中的关键表
$sqlText = if ($d1Exists) { [System.IO.File]::ReadAllText($d1Sql, [System.Text.Encoding]::UTF8) } else { '' }
$hasPeople = $sqlText -match 'CREATE TABLE.*test_people'
$hasRecords = $sqlText -match 'CREATE TABLE.*test_records'
V('F1b 导出包含 test_people 与 test_records', ($hasPeople -and $hasRecords), ("people=" + $hasPeople + " records=" + $hasRecords))

# 导出前计数
$beforePeople = (J (Api 'GET' '/api/test-people' $A).Content).count
$beforeRecords = (J (Api 'GET' '/api/records' $A).Content).count
L ("BEFORE: test_people=" + $beforePeople + " test_records=" + $beforeRecords)

Note 'F2 D1 恢复到隔离库 lifeos-cloud-test-db-restore'
# 先清空隔离库（如果之前跑过）
$null = & npx.cmd wrangler d1 execute lifeos-cloud-test-db-restore --local --command="DROP TABLE IF EXISTS test_people; DROP TABLE IF EXISTS test_events; DROP TABLE IF EXISTS test_records; DROP TABLE IF EXISTS test_operations; DROP TABLE IF EXISTS test_auth_log; DROP TABLE IF EXISTS d1_migrations; DROP TABLE IF EXISTS _cf_METADATA;" 2>&1
$out2 = & npx.cmd wrangler d1 execute lifeos-cloud-test-db-restore --local --file=$d1Sql 2>&1 | Out-String
L $out2
$restoreOk = ($out2 -match 'executed successfully') -and ($out2 -notmatch 'error')
V('F2 恢复执行成功', $restoreOk, ("match=" + $restoreOk))

Note 'F3 恢复库数据核对'
$rp = & npx.cmd wrangler d1 execute lifeos-cloud-test-db-restore --local --command="SELECT COUNT(*) AS c FROM test_people;" 2>&1 | Out-String
$rr = & npx.cmd wrangler d1 execute lifeos-cloud-test-db-restore --local --command="SELECT COUNT(*) AS c FROM test_records;" 2>&1 | Out-String
L ("restore test_people: " + (($rp -split "`n" | Where-Object { $_ -match '"c"' }) -join ' '))
L ("restore test_records: " + (($rr -split "`n" | Where-Object { $_ -match '"c"' }) -join ' '))
$rpCount = -1; $rrCount = -1
if ($rp -match '"c":\s*(\d+)') { $rpCount = [int]$Matches[1] }
if ($rr -match '"c":\s*(\d+)') { $rrCount = [int]$Matches[1] }
V('F3 恢复后 test_people 数量一致', ($rpCount -eq $beforePeople), ("{0} vs {1}" -f $rpCount, $beforePeople))
V('F3b 恢复后 test_records 数量一致', ($rrCount -eq $beforeRecords), ("{0} vs {1}" -f $rrCount, $beforeRecords))

# 关键字段核对
$rp2 = & npx.cmd wrangler d1 execute lifeos-cloud-test-db-restore --local --command="SELECT id,name,note FROM test_people ORDER BY id;" 2>&1 | Out-String
$origPeople = [string](Api 'GET' '/api/test-people' $A).Content
$fieldsOk = $true
foreach ($nm in @('林小明', '陈小雨', '测试新增人员')) {
    if (-not $rp2.Contains($nm)) { $fieldsOk = $false }
}
V('F3c 恢复后关键记录内容一致', $fieldsOk, "三名虚构人员均在")

# ============================================================ KV
Note 'F4 KV 导出'
$kvListRaw = & npx.cmd wrangler kv key list --binding=KV --local 2>&1 | Out-String
L $kvListRaw
$kvKeys = @()
foreach ($m in [regex]::Matches($kvListRaw, '"name":\s*"([^"]+)"')) { $kvKeys += $m.Groups[1].Value }
L ("KV keys = " + $kvKeys.Count + " : " + ($kvKeys -join ', '))
V('F4 KV 键列表可读取', ($kvKeys.Count -gt 0), ("count=" + $kvKeys.Count))

$kvManifest = @()
foreach ($k in $kvKeys) {
    $v = (& npx.cmd wrangler kv key get $k --binding=KV --local 2>&1 | Out-String)
    # 去掉 wrangler 的告警行
    $vClean = (($v -split "`r?`n") | Where-Object { $_ -notmatch 'WARNING|Proxy environment|CategoryInfo|FullyQualifiedErrorId|^\s*\+|所在位置' }) -join "`n"
    $vClean = $vClean.Trim()
    $kvManifest += [pscustomobject]@{ key = $k; value = $vClean }
    L ("  key=" + $k + " valueLen=" + $vClean.Length)
}
$kvJson = $kvManifest | ConvertTo-Json -Depth 5
$kvFile = Join-Path $bkDir 'kv-backup.json'
[System.IO.File]::WriteAllText($kvFile, $kvJson, $script:ENC)
$kvSize = (Get-Item $kvFile).Length
$kvSha = Sha $kvFile
L ("kv backup file=" + $kvFile + " size=" + $kvSize + " sha256=" + $kvSha)
V('F4b KV 导出文件已生成', ($kvSize -gt 0), ("size=" + $kvSize))

Note 'F5 KV 恢复到独立前缀 phase2e:restore:'
$restoreOkCount = 0
foreach ($item in $kvManifest) {
    $newKey = 'phase2e:restore:' + $item.key
    $tmp = Join-Path $bkDir ('kv-' + (SafeName $item.key) + '.txt')
    [System.IO.File]::WriteAllText($tmp, $item.value, $script:ENC)
    $null = & npx.cmd wrangler kv key put $newKey --binding=KV --local --path=$tmp 2>&1
    $back = (& npx.cmd wrangler kv key get $newKey --binding=KV --local 2>&1 | Out-String)
    if ($back.Contains($item.value.Substring(0, [Math]::Min(20, $item.value.Length)))) { $restoreOkCount++ }
}
L ("restored " + $restoreOkCount + "/" + $kvManifest.Count)
V('F5 KV 恢复到独立前缀成功', ($restoreOkCount -eq $kvManifest.Count), ("{0}/{1}" -f $restoreOkCount, $kvManifest.Count))

Note 'F6 KV 原数据未被覆盖'
$origIntact = 0
foreach ($item in $kvManifest) {
    $v = (& npx.cmd wrangler kv key get $item.key --binding=KV --local 2>&1 | Out-String)
    if ($v.Contains($item.value.Substring(0, [Math]::Min(20, $item.value.Length)))) { $origIntact++ }
}
V('F6 KV 原 key 数据完好', ($origIntact -eq $kvManifest.Count), ("{0}/{1}" -f $origIntact, $kvManifest.Count))

# ============================================================ R2
Note 'F7 R2 对象导出'
$r2ListRaw = & npx.cmd wrangler r2 object get --help 2>&1 | Out-String
# 当前 Wrangler 无 r2 object list；通过已知前缀枚举（来自本项目的测试对象）
$r2Keys = @('phase2d/test.bin', 'phase2d/integration/phase2d-integration-001.json')
$recList = J (Api 'GET' '/api/records' $A).Content
if ($recList) { foreach ($rec in $recList.items) { $r2Keys += ('phase2e/records/' + $rec.id + '.json') } }
L ("R2 candidate keys = " + $r2Keys.Count)

$r2Manifest = @()
foreach ($k in $r2Keys) {
    $f = Join-Path $bkDir ('r2-' + (SafeName $k))
    if (Test-Path $f) { Remove-Item $f -Force }
    $o = & npx.cmd wrangler r2 object get ("lifeos-cloud-test-bucket/" + $k) --local --file=$f 2>&1 | Out-String
    if ((Test-Path $f) -and ((Get-Item $f).Length -gt 0)) {
        $r2Manifest += [pscustomobject]@{ key = $k; file = $f; size = (Get-Item $f).Length; sha256 = (Sha $f) }
        L ("  key=" + $k + " size=" + (Get-Item $f).Length + " sha256=" + (Sha $f))
    } else {
        if (Test-Path $f) { Remove-Item $f -Force }
        L ("  key=" + $k + " -> NOT FOUND (skipped)")
    }
}
V('F7 R2 对象导出成功', ($r2Manifest.Count -gt 0), ("exported=" + $r2Manifest.Count))

Note 'F8 R2 恢复到独立前缀 phase2e/restore/'
$r2Restored = 0
foreach ($item in $r2Manifest) {
    $newKey = 'phase2e/restore/' + $item.key
    $null = & npx.cmd wrangler r2 object put ("lifeos-cloud-test-bucket/" + $newKey) --local --file=$item.file --content-type=application/octet-stream 2>&1
    $f2 = Join-Path $bkDir ('r2check-' + (SafeName $item.key))
    if (Test-Path $f2) { Remove-Item $f2 -Force }
    $null = & npx.cmd wrangler r2 object get ("lifeos-cloud-test-bucket/" + $newKey) --local --file=$f2 2>&1
    if ((Test-Path $f2) -and ((Sha $f2) -eq $item.sha256)) { $r2Restored++ }
}
L ("restored with matching sha256: " + $r2Restored + "/" + $r2Manifest.Count)
V('F8 R2 恢复后 SHA256 一致', ($r2Restored -eq $r2Manifest.Count), ("{0}/{1}" -f $r2Restored, $r2Manifest.Count))

Note 'F9 R2 原对象未被覆盖'
$r2OrigOk = 0
foreach ($item in $r2Manifest) {
    $f3 = Join-Path $bkDir ('r2orig-' + (SafeName $item.key))
    if (Test-Path $f3) { Remove-Item $f3 -Force }
    $null = & npx.cmd wrangler r2 object get ("lifeos-cloud-test-bucket/" + $item.key) --local --file=$f3 2>&1
    if ((Test-Path $f3) -and ((Sha $f3) -eq $item.sha256)) { $r2OrigOk++ }
}
V('F9 R2 原对象 SHA256 未变', ($r2OrigOk -eq $r2Manifest.Count), ("{0}/{1}" -f $r2OrigOk, $r2Manifest.Count))

# ============================================================ 清单
Note 'F10 备份清单'
$manifestLines = New-Object System.Collections.Generic.List[string]
$manifestLines.Add('# Phase 2E backup manifest')
$manifestLines.Add('# ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$manifestLines.Add('# SHA256  SIZE  FILE')
foreach ($f in (Get-ChildItem $bkDir -File | Sort-Object Name)) {
    $manifestLines.Add(((Sha $f.FullName) + '  ' + $f.Length + '  ' + $f.Name))
}
$mf = Join-Path $bkDir 'SHA256_MANIFEST.txt'
[System.IO.File]::WriteAllText($mf, ($manifestLines -join "`r`n"), $script:ENC)
$manifestLines | ForEach-Object { L $_ }
V('F10 备份清单已生成', (Test-Path $mf), $mf)

$summary = Finish-Suite 'phase2e-log-f'
