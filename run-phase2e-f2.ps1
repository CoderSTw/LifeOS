# Phase 2E - Module F: Backup & Restore (local, optimized: direct node invocation)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module F: Backup & Restore'
$A = $script:TOK_ADMIN
$R = $script:TOK_READ
$env:WRANGLER_SEND_METRICS = 'false'

$bkDir = Join-Path $script:ROOT 'phase2e-backup'
if (-not (Test-Path $bkDir)) { New-Item -ItemType Directory -Force -Path $bkDir | Out-Null }

function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }
function SafeName($k) { return ($k -replace '[\\/:*?"<>|]', '_') }

$script:WR_BIN = Join-Path $script:ROOT 'node_modules\wrangler\bin\wrangler.js'
function Wcli {
    param([Parameter(ValueFromRemainingArguments = $true)]$argv)
    $out = & node $script:WR_BIN @argv 2>&1 | ForEach-Object { "$_" }
    return ($out -join "`n")
}
function Wclean($s) {
    return (($s -split "`r?`n") | Where-Object {
        $_ -notmatch 'WARNING|Proxy environment|CategoryInfo|FullyQualifiedErrorId|^\s*\+|所在位置|^\s*$'
    }) -join "`n"
}

Write-Host '  (direct node invocation, no npx)'

# ============================================================ D1
Note 'F1 D1 本地导出'
$d1Sql = Join-Path $bkDir 'd1-backup.sql'
if (Test-Path $d1Sql) { Remove-Item $d1Sql -Force }
$out1 = Wclean (Wcli 'd1' 'export' 'lifeos-cloud-test-db' '--local' "--output=$d1Sql")
L $out1
$d1Exists = Test-Path $d1Sql
$d1Size = if ($d1Exists) { (Get-Item $d1Sql).Length } else { 0 }
$d1Sha = if ($d1Exists) { Sha $d1Sql } else { '' }
L ("file=" + $d1Sql)
L ("size=" + $d1Size + " bytes")
L ("sha256=" + $d1Sha)
V('F1 D1 导出文件已生成', ($d1Exists -and $d1Size -gt 0), ("size=" + $d1Size))

$sqlText = if ($d1Exists) { [System.IO.File]::ReadAllText($d1Sql, [System.Text.Encoding]::UTF8) } else { '' }
V('F1b 导出含 test_people / test_records', (($sqlText -match 'CREATE TABLE.*test_people') -and ($sqlText -match 'CREATE TABLE.*test_records')), "both present")

$beforePeople = (J (Api 'GET' '/api/test-people' $A).Content).count
$beforeRecords = (J (Api 'GET' '/api/records' $A).Content).count
L ("BEFORE: test_people=" + $beforePeople + " test_records=" + $beforeRecords)

Note 'F2 D1 恢复到隔离库'
$null = Wcli 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=DROP TABLE IF EXISTS test_people;'
$out2 = Wclean (Wcli 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' "--file=$d1Sql")
L $out2
$restoreOk = ($out2 -match 'executed successfully')
V('F2 恢复命令执行成功', $restoreOk, ("executed successfully=" + $restoreOk))

Note 'F3 恢复库数据核对'
$rp = Wclean (Wcli 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=SELECT COUNT(*) AS c FROM test_people;')
$rr = Wclean (Wcli 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=SELECT COUNT(*) AS c FROM test_records;')
L ("restore test_people -> " + $rp)
L ("restore test_records -> " + $rr)
$rpCount = -1; $rrCount = -1
if ($rp -match '"c":\s*(\d+)') { $rpCount = [int]$Matches[1] }
if ($rr -match '"c":\s*(\d+)') { $rrCount = [int]$Matches[1] }
V('F3 恢复后 test_people 数量一致', ($rpCount -eq $beforePeople), ("{0} vs {1}" -f $rpCount, $beforePeople))
V('F3b 恢复后 test_records 数量一致', ($rrCount -eq $beforeRecords), ("{0} vs {1}" -f $rrCount, $beforeRecords))

$rp2 = Wclean (Wcli 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=SELECT id,name,note FROM test_people ORDER BY id;')
L $rp2
$fieldsOk = $true
foreach ($nm in @('林小明', '陈小雨', '测试新增人员')) { if (-not $rp2.Contains($nm)) { $fieldsOk = $false } }
V('F3c 恢复后关键字段一致', $fieldsOk, "三名虚构人员均在")

# ============================================================ KV
Note 'F4 KV 导出（Wrangler 本地命令）'
$kvListRaw = Wclean (Wcli 'kv' 'key' 'list' '--binding=KV' '--local')
$kvKeys = @()
foreach ($m in [regex]::Matches($kvListRaw, '"name":\s*"([^"]+)"')) { $kvKeys += $m.Groups[1].Value }
$kvKeys = @($kvKeys | Where-Object { $_ -notlike 'phase2d:test:restore:*' -and $_ -notlike 'phase2e:restore:*' })
L ("KV keys = " + $kvKeys.Count + " : " + ($kvKeys -join ', '))
V('F4 KV 键列表可读取', ($kvKeys.Count -gt 0), ("count=" + $kvKeys.Count))

$kvManifest = @()
foreach ($k in $kvKeys) {
    $v = (Wclean (Wcli 'kv' 'key' 'get' $k '--binding=KV' '--local')).Trim()
    $kvManifest += [pscustomobject]@{ key = $k; value = $v }
    L ("  key=" + $k + " valueLen=" + $v.Length)
}
$kvJson = $kvManifest | ConvertTo-Json -Depth 5
$kvFile = Join-Path $bkDir 'kv-backup.json'
[System.IO.File]::WriteAllText($kvFile, $kvJson, $script:ENC)
$kvSize = (Get-Item $kvFile).Length
$kvSha = Sha $kvFile
L ("kv backup: size=" + $kvSize + " sha256=" + $kvSha)
V('F4b KV 导出文件已生成', ($kvSize -gt 0), ("size=" + $kvSize))

Note 'F5 KV 恢复到独立前缀 phase2d:test:restore:'
foreach ($item in $kvManifest) {
    $newKey = 'phase2d:test:restore:' + $item.key
    $tmp = Join-Path $bkDir ('kv-' + (SafeName $item.key) + '.txt')
    [System.IO.File]::WriteAllText($tmp, $item.value, $script:ENC)
    $null = Wcli 'kv' 'key' 'put' $newKey '--binding=KV' '--local' "--path=$tmp"
}
$restoreOkCount = 0
foreach ($item in $kvManifest) {
    $newKey = 'phase2d:test:restore:' + $item.key
    $chk = Api 'GET' ('/api/kv/' + $newKey) $R
    $jc = J $chk.Content
    if ($jc -and ([string]$jc.value).Trim() -eq $item.value) { $restoreOkCount++ }
    else { L ("  MISMATCH " + $newKey + " status=" + $chk.Status) }
}
L ("restored & verified: " + $restoreOkCount + "/" + $kvManifest.Count)
V('F5 KV 恢复并校验一致', ($restoreOkCount -eq $kvManifest.Count), ("{0}/{1}" -f $restoreOkCount, $kvManifest.Count))

Note 'F6 KV 原 key 未被覆盖'
$origIntact = 0
foreach ($item in $kvManifest) {
    $chk = Api 'GET' ('/api/kv/' + $item.key) $R
    if ($chk.Status -eq 200) {
        $jc = J $chk.Content
        if ($jc -and ([string]$jc.value).Trim() -eq $item.value) { $origIntact++ }
    } else {
        $v = (Wclean (Wcli 'kv' 'key' 'get' $item.key '--binding=KV' '--local')).Trim()
        if ($v -eq $item.value) { $origIntact++ }
    }
}
V('F6 KV 原数据完好', ($origIntact -eq $kvManifest.Count), ("{0}/{1}" -f $origIntact, $kvManifest.Count))

# ============================================================ R2
Note 'F7 R2 对象导出'
$r2Keys = @('phase2d/test.bin', 'phase2d/integration/phase2d-integration-001.json')
$recList = J (Api 'GET' '/api/records' $A).Content
if ($recList) { foreach ($rec in $recList.items) { $r2Keys += ('phase2e/records/' + $rec.id + '.json') } }
L ("R2 candidate keys = " + $r2Keys.Count)

$r2Manifest = @()
foreach ($k in $r2Keys) {
    $f = Join-Path $bkDir ('r2-' + (SafeName $k))
    if (Test-Path $f) { Remove-Item $f -Force }
    $null = Wcli 'r2' 'object' 'get' ("lifeos-cloud-test-bucket/" + $k) '--local' "--file=$f"
    if ((Test-Path $f) -and ((Get-Item $f).Length -gt 0)) {
        $r2Manifest += [pscustomobject]@{ key = $k; file = $f; size = (Get-Item $f).Length; sha256 = (Sha $f) }
        L ("  key=" + $k + " size=" + (Get-Item $f).Length)
    } else {
        if (Test-Path $f) { Remove-Item $f -Force }
        L ("  key=" + $k + " -> NOT FOUND (skipped)")
    }
}
V('F7 R2 对象导出成功', ($r2Manifest.Count -gt 0), ("exported=" + $r2Manifest.Count))

Note 'F8 R2 恢复到独立前缀 phase2d/restore/'
foreach ($item in $r2Manifest) {
    $newKey = 'phase2d/restore/' + $item.key
    $null = Wcli 'r2' 'object' 'put' ("lifeos-cloud-test-bucket/" + $newKey) '--local' "--file=$($item.file)" '--content-type=application/octet-stream'
}
$r2Restored = 0
foreach ($item in $r2Manifest) {
    $newKey = 'phase2d/restore/' + $item.key
    $f2 = Join-Path $bkDir ('r2check-' + (SafeName $item.key))
    if (Test-Path $f2) { Remove-Item $f2 -Force }
    $null = Api 'GET' ('/api/r2/' + $newKey) $R $null $null -OutFile $f2
    if ((Test-Path $f2) -and ((Sha $f2) -eq $item.sha256)) { $r2Restored++ } else { L ("  MISMATCH " + $newKey) }
}
V('F8 R2 恢复后 SHA256 一致', ($r2Restored -eq $r2Manifest.Count), ("{0}/{1}" -f $r2Restored, $r2Manifest.Count))

Note 'F9 R2 原对象未被覆盖'
$r2OrigOk = 0
foreach ($item in $r2Manifest) {
    $f3 = Join-Path $bkDir ('r2orig-' + (SafeName $item.key))
    if (Test-Path $f3) { Remove-Item $f3 -Force }
    $null = Api 'GET' ('/api/r2/' + $item.key) $R $null $null -OutFile $f3
    if ((Test-Path $f3) -and ((Sha $f3) -eq $item.sha256)) { $r2OrigOk++ }
}
V('F9 R2 原对象 SHA256 未变', ($r2OrigOk -eq $r2Manifest.Count), ("{0}/{1}" -f $r2OrigOk, $r2Manifest.Count))

# ============================================================ 清单
Note 'F10 备份清单'
$ml = New-Object System.Collections.Generic.List[string]
$ml.Add('# Phase 2E backup manifest')
$ml.Add('# ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$ml.Add('# SHA256  SIZE  FILE')
foreach ($f in (Get-ChildItem $bkDir -File | Sort-Object Name)) {
    $ml.Add(((Sha $f.FullName) + '  ' + $f.Length + '  ' + $f.Name))
}
$mf = Join-Path $bkDir 'SHA256_MANIFEST.txt'
[System.IO.File]::WriteAllText($mf, ($ml -join "`r`n"), $script:ENC)
$ml | ForEach-Object { L $_ }
V('F10 备份清单已生成', (Test-Path $mf), $mf)

$summary = Finish-Suite 'phase2e-log-f'
