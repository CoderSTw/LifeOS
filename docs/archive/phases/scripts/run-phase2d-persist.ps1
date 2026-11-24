$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$BASE = 'http://127.0.0.1:8787'
$ROOT = $PSScriptRoot
$script:log = New-Object System.Collections.Generic.List[string]
$script:verdicts = New-Object System.Collections.Generic.List[object]
function L($s) { $script:log.Add([string]$s) }
function Verdict($n, $ok, $d) {
    $script:verdicts.Add([pscustomobject]@{ Item = $n; Pass = $ok; Detail = $d })
    $m = if ($ok) { 'PASS' } else { 'FAIL' }
    Write-Host ("  [{0}] {1,-42} {2}" -f $m, $n, $d)
}
function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }
function Get2($path) {
    try {
        $r = Invoke-WebRequest ($BASE + $path) -UseBasicParsing -TimeoutSec 30
        return [pscustomobject]@{ Status = [int]$r.StatusCode; Content = $r.Content }
    } catch {
        $s = -1
        if ($_.Exception.Response) { $s = [int]$_.Exception.Response.StatusCode }
        return [pscustomobject]@{ Status = $s; Content = $_.ErrorDetails.Message }
    }
}

L '=================================================================='
L ' Phase 2D - RUN 2 (after full stop + restart)'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L ' Purpose  : verify D1 / KV / R2 all persisted across restart'
L '=================================================================='
Write-Host '=== RUN 2 (after restart) ==='

# 读取 RUN 1 快照
$snapPath = Join-Path $ROOT 'phase2d-state-run1.json'
$run1 = $null
if (Test-Path $snapPath) {
    $run1 = [System.IO.File]::ReadAllText($snapPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
}

# ---- health ----
$h = Get2 '/health'
L ''; L '--- /health ---'; L $h.Content
Verdict 'Health 200' ($h.Status -eq 200) "HTTP $($h.Status)"

# ---- D1 ----
$d1 = Get2 '/api/d1/test-events'
L ''; L '--- D1 GET /api/d1/test-events (after restart) ---'; L $d1.Content
$d1ok = $false; $d1Count = -1
if ($d1.Status -eq 200) {
    try {
        $j = $d1.Content | ConvertFrom-Json
        $d1Count = $j.count
        $d1ok = ($d1Count -eq 4)
    } catch {}
}
Verdict 'D1 重启后数据存在' $d1ok "count=$d1Count (expect 4)"

# 与 RUN 1 快照逐字节比对
$same = $false
if ($run1 -and $run1.d1_events) { $same = ($d1.Content.Trim() -eq $run1.d1_events.Trim()) }
L ("  RUN1 == RUN2 (D1): " + $same)
Verdict 'D1 重启前后完全一致' $same "JSON 逐字节相同"

# ---- KV ----
$kvBody = '{"keys":["phase2d:test:theme","phase2d:test:language","phase2d:test:feature","phase2d:test:integration:phase2d-integration-001"]}'
$kv = $null
try {
    $r = Invoke-WebRequest ($BASE + '/api/kv-batch/read') -Method POST -UseBasicParsing -TimeoutSec 30 -Body ([System.Text.Encoding]::UTF8.GetBytes($kvBody)) -ContentType 'application/json; charset=utf-8'
    $kv = [pscustomobject]@{ Status = [int]$r.StatusCode; Content = $r.Content }
} catch { $kv = [pscustomobject]@{ Status = -1; Content = $_.Exception.Message } }
L ''; L '--- KV batch read (after restart) ---'; L $kv.Content
$kvFound = 0
if ($kv.Status -eq 200) { try { $kvFound = (($kv.Content | ConvertFrom-Json).items | Where-Object { $_.found }).Count } catch {} }
Verdict 'KV 重启后数据存在' ($kvFound -eq 4) "$kvFound/4 found"

$kvSame = $false
if ($run1 -and $run1.kv) { $kvSame = ($kv.Content.Trim() -eq $run1.kv.Trim()) }
L ("  RUN1 == RUN2 (KV 前3键): " + $kvSame)

# ---- R2 ----
$meta = Get2 '/api/r2/phase2d/test.bin?meta=1'
L ''; L '--- R2 meta (after restart) ---'; L $meta.Content
$r2ok = $false; $r2size = -1
if ($meta.Status -eq 200) { try { $j = $meta.Content | ConvertFrom-Json; $r2size = $j.size; $r2ok = ($r2size -eq 65536) } catch {} }
Verdict 'R2 重启后对象存在' $r2ok "size=$r2size (expect 65536)"

$dl = Join-Path $ROOT 'dl-binary-run2.bin'
if (Test-Path $dl) { Remove-Item $dl -Force }
$g = $null
try {
    $null = Invoke-WebRequest ($BASE + '/api/r2/phase2d/test.bin') -UseBasicParsing -OutFile $dl -TimeoutSec 30
    $g = $true
} catch { $g = $false }
$h2 = if (Test-Path $dl) { Sha $dl } else { '<none>' }
$hOrig = Sha (Join-Path $ROOT 'payload-r2-binary.bin')
L "  RUN2 下载 SHA256 : $h2"
L "  原始文件 SHA256  : $hOrig"
Verdict 'R2 重启后 SHA256 一致' ($g -and ($h2 -eq $hOrig)) "下载内容与原始文件相同"

# 集成 JSON 对象
$intMeta = Get2 '/api/r2/phase2d/integration/phase2d-integration-001.json?meta=1'
L ''; L '--- R2 集成 JSON 对象 ---'; L $intMeta.Content
Verdict 'R2 集成对象存在' ($intMeta.Status -eq 200) "HTTP $($intMeta.Status)"

# ---- 三存储联合 ----
$int = Get2 '/api/integration/test-record/phase2d-integration-001'
L ''; L '--- 三存储联合读取 (after restart) ---'; L $int.Content
$allP = $false; $cons = $false
if ($int.Status -eq 200) { try { $j = $int.Content | ConvertFrom-Json; $allP = $j.all_present; $cons = $j.consistent_across_stores } catch {} }
Verdict '联合记录 三存储齐全' $allP "all_present"
Verdict '联合记录 跨存储一致' $cons "consistent_across_stores"
$intSame = $false
if ($run1 -and $run1.integration) { $intSame = ($int.Content.Trim() -eq $run1.integration.Trim()) }
L ("  RUN1 == RUN2 (integration): " + $intSame)
Verdict '联合记录 重启前后一致' $intSame "JSON 逐字节相同"

# ---- Phase 2C 数据保护 ----
$people = Get2 '/api/test-people'
L ''; L '--- Phase 2C test_people (must be intact) ---'; L $people.Content
$pOk = $false
if ($people.Status -eq 200) { try { $j = $people.Content | ConvertFrom-Json; $pOk = ($j.count -eq 3) } catch {} }
Verdict 'Phase 2C test_people 完好' $pOk "3 条记录仍在"

# ---- 汇总 ----
L ''
L '================ RUN 2 SUMMARY ================'
$pass = ($script:verdicts | Where-Object { $_.Pass }).Count
$fail = ($script:verdicts | Where-Object { -not $_.Pass }).Count
L "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
foreach ($v in $script:verdicts) { $m = if ($v.Pass) { 'PASS' } else { 'FAIL' }; L ("[{0}] {1,-42} {2}" -f $m, $v.Item, $v.Detail) }

$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $ROOT 'phase2d-http-log-run2.txt'), ($script:log -join "`r`n"), $enc)
Write-Host ''
Write-Host "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
