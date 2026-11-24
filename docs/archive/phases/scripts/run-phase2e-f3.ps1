# Phase 2E - Module F: Backup & Restore (v3: stdout-only capture + clean restore)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module F: Backup & Restore'
$A = $script:TOK_ADMIN
$R = $script:TOK_READ
$env:WRANGLER_SEND_METRICS = 'false'

$bkDir = Join-Path $script:ROOT 'phase2e-backup'
if (-not (Test-Path $bkDir)) { New-Item -ItemType Directory -Force -Path $bkDir | Out-Null }

function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }
function Sha-String($s) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]$s)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '') }
    finally { $sha.Dispose() }
}
function SafeName($k) { return ($k -replace '[\\/:*?"<>|]', '_') }

$script:WR_BIN = Join-Path $script:ROOT 'node_modules\wrangler\bin\wrangler.js'

# stdout 专用（丢弃 stderr 噪音，避免 PowerShell 错误包装混入值）
function Wout {
    param([Parameter(ValueFromRemainingArguments = $true)]$argv)
    $out = & node $script:WR_BIN @argv 2>$null | ForEach-Object { "$_" }
    return (($out -join "`n").Trim())
}
# 合并双流（用于需要看执行结果的命令）
function Wall {
    param([Parameter(ValueFromRemainingArguments = $true)]$argv)
    $out = & node $script:WR_BIN @argv 2>&1 | ForEach-Object { "$_" }
    return ($out -join "`n")
}

Write-Host '  (stdout-only capture)'

# ============================================================ D1
Note 'F1 D1 本地导出'
$d1Sql = Join-Path $bkDir 'd1-backup.sql'
if (Test-Path $d1Sql) { Remove-Item $d1Sql -Force }
$out1 = Wall 'd1' 'export' 'lifeos-cloud-test-db' '--local' "--output=$d1Sql"
L (($out1 -split "`n" | Where-Object { $_ -match 'export|Export|error|ERROR' }) -join ' | ')
$d1Size = if (Test-Path $d1Sql) { (Get-Item $d1Sql).Length } else { 0 }
$d1Sha = if ($d1Size -gt 0) { Sha $d1Sql } else { '' }
L ("file=" + $d1Sql + " size=" + $d1Size + " sha256=" + $d1Sha)
V('F1 D1 导出文件已生成', ($d1Size -gt 0), ("size=" + $d1Size))

$sqlText = if ($d1Size -gt 0) { [System.IO.File]::ReadAllText($d1Sql, [System.Text.Encoding]::UTF8) } else { '' }
V('F1b 导出含 test_people / test_records', (($sqlText -match 'CREATE TABLE.*test_people') -and ($sqlText -match 'CREATE TABLE.*test_records')), "both present")

# 源库指纹（用 hex() 规避中文编码问题）
$fpSql = 'SELECT group_concat(id || char(58) || hex(name) || char(58) || hex(note), char(44)) AS s FROM test_people;'
$srcFp = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' "--command=$fpSql"
$srcCount = Wout 'd1' 'execute' 'lifeos-cloud-test-db' '--local' '--command=SELECT COUNT(*) AS c FROM test_people;'
L ("SOURCE fingerprint = " + $srcFp)
L ("SOURCE count       = " + $srcCount)

Note 'F2 D1 恢复到隔离库（先清空全部表）'
# 导入是单事务，遇到已存在的表会整体回滚；必须先清空
$dropCmd = 'DROP TABLE IF EXISTS test_people; DROP TABLE IF EXISTS test_events; DROP TABLE IF EXISTS test_records; DROP TABLE IF EXISTS test_operations; DROP TABLE IF EXISTS test_auth_log; DROP TABLE IF EXISTS auth_credentials; DROP TABLE IF EXISTS auth_clients; DROP TABLE IF EXISTS d1_migrations;'
$dropOut = Wall 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' "--command=$dropCmd"
L ("drop: " + (($dropOut -split "`n" | Where-Object { $_ -match 'executed|ERROR' }) -join ' | '))

$out2 = Wall 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' "--file=$d1Sql"
L ("import: " + (($out2 -split "`n" | Where-Object { $_ -match 'executed|ERROR' }) -join ' | '))
V('F2 恢复命令执行成功', ($out2 -match 'executed successfully'), "import executed")

Note 'F3 恢复库数据核对'
$rstCount = Wout 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=SELECT COUNT(*) AS c FROM test_people;'
$rstFp = Wout 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' "--command=$fpSql"
$rstRec = Wout 'd1' 'execute' 'lifeos-cloud-test-db-restore' '--local' '--command=SELECT COUNT(*) AS c FROM test_records;'
L ("RESTORE fingerprint = " + $rstFp)
L ("RESTORE count       = " + $rstCount)
L ("RESTORE records     = " + $rstRec)

$c1 = -1; $c2 = -1
if ($srcCount -match '"c":\s*(\d+)') { $c1 = [int]$Matches[1] }
if ($rstCount -match '"c":\s*(\d+)') { $c2 = [int]$Matches[1] }

# 只提取 JSON 里的指纹值，避免把 wrangler 横幅（含不同库名）算进比较
function Get-Fp($text) {
    $m = [regex]::Match([string]$text, '"s":\s*"([^"]*)"')
    if ($m.Success) { return $m.Groups[1].Value }
    return ''
}
$srcFpVal = Get-Fp $srcFp
$rstFpVal = Get-Fp $rstFp
L ("SRC fp len = " + $srcFpVal.Length + "  RST fp len = " + $rstFpVal.Length)

V('F3 恢复后 test_people 数量一致', ($c1 -eq $c2 -and $c1 -gt 0), ("{0} vs {1}" -f $c2, $c1))
V('F3b 恢复后 test_people 内容逐字节一致', (($srcFpVal.Length -gt 0) -and ($srcFpVal -eq $rstFpVal)), ("指纹长度 " + $srcFpVal.Length + " / " + $rstFpVal.Length + "，是否相同=" + ($srcFpVal -eq $rstFpVal)))
$recCount = -1
if ($rstRec -match '"c":\s*(\d+)') { $recCount = [int]$Matches[1] }
V('F3c 恢复后 test_records 有数据', ($recCount -gt 0), ("records=" + $recCount))

# ============================================================ KV
Note 'F4 KV 导出'
$kvListRaw = Wout 'kv' 'key' 'list' '--binding=KV' '--local'
$kvKeys = @()
foreach ($m in [regex]::Matches($kvListRaw, '"name":\s*"([^"]+)"')) { $kvKeys += $m.Groups[1].Value }
$kvKeys = @($kvKeys | Where-Object { $_ -notlike 'phase2d:test:restore:*' -and $_ -notlike 'phase2e:restore:*' })
L ("KV keys = " + $kvKeys.Count + " : " + ($kvKeys -join ', '))
V('F4 KV 键列表可读取', ($kvKeys.Count -gt 0), ("count=" + $kvKeys.Count))

$kvManifest = @()
foreach ($k in $kvKeys) {
    $v = Wout 'kv' 'key' 'get' $k '--binding=KV' '--local'
    $kvManifest += [pscustomobject]@{ key = $k; value = $v; sha = (Sha-String $v) }
    L ("  key=" + $k + " len=" + $v.Length + " sha=" + (Sha-String $v).Substring(0,12))
}
$kvJson = $kvManifest | ConvertTo-Json -Depth 5
$kvFile = Join-Path $bkDir 'kv-backup.json'
[System.IO.File]::WriteAllText($kvFile, $kvJson, $script:ENC)
V('F4b KV 导出文件已生成', ((Get-Item $kvFile).Length -gt 0), ("size=" + (Get-Item $kvFile).Length + " sha256=" + (Sha $kvFile).Substring(0,16)))

Note 'F5 KV 恢复到独立前缀 phase2d:test:restore:（bulk put）'
$bulkFile = Join-Path $bkDir 'kv-restore-bulk.json'
$bulkItems = @()
foreach ($item in $kvManifest) {
    $bulkItems += [pscustomobject]@{ key = ('phase2d:test:restore:' + $item.key); value = $item.value }
}
[System.IO.File]::WriteAllText($bulkFile, ($bulkItems | ConvertTo-Json -Depth 5), $script:ENC)
$bulkOut = Wall 'kv' 'bulk' 'put' $bulkFile '--binding=KV' '--local'
L (($bulkOut -split "`n" | Where-Object { $_ -match 'Success|error|ERROR|Wrote|inserted' }) -join ' | ')

$restoreOkCount = 0
foreach ($item in $kvManifest) {
    $chk = Api 'GET' ('/api/kv/phase2d:test:restore:' + $item.key) $R
    $jc = J $chk.Content
    if ($jc -and ([string]$jc.value).Trim() -eq $item.value) { $restoreOkCount++ }
    else { L ("  MISMATCH " + $item.key + " status=" + $chk.Status) }
}
V('F5 KV 恢复并校验一致', ($restoreOkCount -eq $kvManifest.Count), ("{0}/{1}" -f $restoreOkCount, $kvManifest.Count))

Note 'F6 KV 原 key 未被覆盖'
$origIntact = 0
foreach ($item in $kvManifest) {
    $v = Wout 'kv' 'key' 'get' $item.key '--binding=KV' '--local'
    if ($v -eq $item.value) { $origIntact++ } else { L ("  CHANGED " + $item.key) }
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
    $null = Wall 'r2' 'object' 'get' ("lifeos-cloud-test-bucket/" + $k) '--local' "--file=$f"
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
    $null = Wall 'r2' 'object' 'put' ("lifeos-cloud-test-bucket/" + $newKey) '--local' "--file=$($item.file)" '--content-type=application/octet-stream'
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

Note 'F9 R2 原对象未被覆盖（CLI 重新下载核对）'
$r2OrigOk = 0
foreach ($item in $r2Manifest) {
    $f3 = Join-Path $bkDir ('r2orig-' + (SafeName $item.key))
    if (Test-Path $f3) { Remove-Item $f3 -Force }
    $null = Wall 'r2' 'object' 'get' ("lifeos-cloud-test-bucket/" + $item.key) '--local' "--file=$f3"
    if ((Test-Path $f3) -and ((Sha $f3) -eq $item.sha256)) { $r2OrigOk++ } else { L ("  CHANGED " + $item.key) }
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
V('F10 备份清单已生成', (Test-Path $mf), "SHA256_MANIFEST.txt")

$summary = Finish-Suite 'phase2e-log-f'
