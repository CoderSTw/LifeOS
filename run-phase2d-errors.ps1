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
    Write-Host ("  [{0}] {1,-40} {2}" -f $m, $n, $d)
}
function Utf8Bytes($t) { return [System.Text.Encoding]::UTF8.GetBytes($t) }

function Call {
    param([string]$Method, [string]$Path, [byte[]]$Body = $null, [string]$CT = 'application/json; charset=utf-8')
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = -1; $content = ''
    try {
        $p = @{ Uri = ($BASE + $Path); Method = $Method; UseBasicParsing = $true; TimeoutSec = 30 }
        if ($null -ne $Body) { $p['Body'] = $Body; $p['ContentType'] = $CT }
        $r = Invoke-WebRequest @p
        $status = [int]$r.StatusCode; $content = $r.Content
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        $content = $_.ErrorDetails.Message
        if (-not $content) { $content = '<no body>' }
    }
    $sw.Stop()
    return [pscustomobject]@{ Method = $Method; Path = $Path; Status = $status; Content = $content; Ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0) }
}

function Show($r, $label) {
    L ''
    L "### $label"
    L "METHOD  : $($r.Method)"
    L "URL     : $BASE$($r.Path)"
    L "STATUS  : $($r.Status)"
    L "TIME    : $($r.Ms) ms"
    L "RESP    : $($r.Content)"
}

L '=================================================================='
L ' Phase 2D - RUN 3: error handling & data isolation'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L '=================================================================='
Write-Host '=== RUN 3 (errors & isolation) ==='

# ---------- 不存在的资源 ----------
$e1 = Call 'GET' '/api/r2/phase2d/does-not-exist.bin'
Show $e1 'E1 GET nonexistent R2 object'
Verdict 'R2 不存在对象 404' ($e1.Status -eq 404) "HTTP $($e1.Status)"

$e2 = Call 'GET' '/api/kv/phase2d:test:no-such-key'
Show $e2 'E2 GET nonexistent KV key'
Verdict 'KV 不存在 key 404' ($e2.Status -eq 404) "HTTP $($e2.Status)"

$e3 = Call 'GET' '/api/test-people/99999'
Show $e3 'E3 GET nonexistent D1 record'
Verdict 'D1 不存在记录 404' ($e3.Status -eq 404) "HTTP $($e3.Status)"

$e4 = Call 'GET' '/api/integration/test-record/no-such-id-xyz'
Show $e4 'E4 GET nonexistent integration record'
$e4ok = ($e4.Status -eq 200)
if ($e4ok) { try { $j = $e4.Content | ConvertFrom-Json; $e4ok = (-not $j.all_present) } catch { $e4ok = $false } }
Verdict '联合读取不存在记录 全部 found=false' $e4ok "all_present=false"

# ---------- 非法 JSON ----------
$e5 = Call 'POST' '/api/integration/test-record' (Utf8Bytes '{bad json')
Show $e5 'E5 POST invalid JSON'
Verdict '非法 JSON 400' ($e5.Status -eq 400) "HTTP $($e5.Status)"

$e6 = Call 'PUT' '/api/kv/phase2d:test:badjson' (Utf8Bytes 'not-json-at-all')
Show $e6 'E6 PUT KV invalid JSON'
Verdict 'KV 非法 JSON 400' ($e6.Status -eq 400) "HTTP $($e6.Status)"

# ---------- 缺少必填字段 ----------
$e7 = Call 'POST' '/api/integration/test-record' (Utf8Bytes '{"name":"no-id-given"}')
Show $e7 'E7 integration missing id'
Verdict '缺必填 id 400' ($e7.Status -eq 400) "HTTP $($e7.Status)"

$e8 = Call 'POST' '/api/integration/test-record' (Utf8Bytes '{"id":"only-id"}')
Show $e8 'E8 integration missing name'
Verdict '缺必填 name 400' ($e8.Status -eq 400) "HTTP $($e8.Status)"

$e9 = Call 'POST' '/api/d1/test-events/batch' (Utf8Bytes '{"items":[]}')
Show $e9 'E9 batch empty items'
Verdict 'batch 空数组 400' ($e9.Status -eq 400) "HTTP $($e9.Status)"

# ---------- 超限上传 ----------
$big = New-Object byte[] (1024 * 1024 + 1024)
$e10 = Call 'PUT' '/api/r2/phase2d/over-limit.bin' $big 'application/octet-stream'
Show $e10 'E10 PUT 1MB+1KB payload'
Verdict '超限上传 413' ($e10.Status -eq 413) "HTTP $($e10.Status)"

# ---------- 未知路由 ----------
$e11 = Call 'GET' '/api/completely-unknown'
Show $e11 'E11 GET unknown route'
Verdict '未知路由 404' ($e11.Status -eq 404) "HTTP $($e11.Status)"

$e12 = Call 'GET' '/nope'
Show $e12 'E12 GET /nope'
Verdict '根级未知路径 404' ($e12.Status -eq 404) "HTTP $($e12.Status)"

# ---------- 错误方法 ----------
$e13 = Call 'POST' '/api/d1/test-events' (Utf8Bytes '{}')
Show $e13 'E13 POST on GET-only endpoint'
Verdict '错误方法 405' ($e13.Status -eq 405) "HTTP $($e13.Status)"

$e14 = Call 'GET' '/api/kv-batch/write'
Show $e14 'E14 GET on POST-only endpoint'
Verdict '错误方法 405 (batch)' ($e14.Status -eq 405) "HTTP $($e14.Status)"

$e14b = Call 'DELETE' '/health'
Show $e14b 'E14b DELETE /health (observation)'
L "  注：/health 沿用 Phase 2B/2C 行为，不校验方法，任意方法均返回 200。此处仅记录，不作为失败项。"

# ---------- key 越界隔离 ----------
$e15 = Call 'GET' '/api/r2/other-prefix/file.txt'
Show $e15 'E15 R2 key outside phase2d/'
Verdict 'R2 key 越界 400' ($e15.Status -eq 400) "HTTP $($e15.Status)"

$e16 = Call 'GET' '/api/kv/other:prefix:key'
Show $e16 'E16 KV key outside phase2d:test:'
Verdict 'KV key 越界 400' ($e16.Status -eq 400) "HTTP $($e16.Status)"

$e17 = Call 'POST' '/api/kv-batch/write' (Utf8Bytes '{"items":[{"key":"evil:key","value":"x"}]}')
Show $e17 'E17 KV batch write with out-of-scope key'
$e17ok = $false
if ($e17.Status -eq 200) { try { $j = $e17.Content | ConvertFrom-Json; $e17ok = ($j.written_count -eq 0) -and ($j.failed_count -eq 1) } catch {} }
Verdict 'KV 批量越界被拒' $e17ok "written=0, failed=1"

# ---------- 内部信息泄露检查 ----------
L ''
L '================ LEAK SCAN ================'
$leakWords = @('sqlite', 'SQLITE', 'D1_ERROR', 'at Object', 'at fetch', 'stack', 'env.DB', 'env.KV', 'env.BUCKET', 'C:\\Users', '.wrangler', 'password', 'token', 'secret', 'account_id')
$allResponses = @($e1, $e2, $e3, $e4, $e5, $e6, $e7, $e8, $e9, $e10, $e11, $e12, $e13, $e14, $e15, $e16, $e17)
$leaks = @()
foreach ($r in $allResponses) {
    foreach ($w in $leakWords) {
        if ($r.Content -and $r.Content.Contains($w)) { $leaks += "$($r.Path) contains '$w'" }
    }
}
if ($leaks.Count -eq 0) { L 'NO LEAK DETECTED in 17 error responses' } else { $leaks | ForEach-Object { L ("LEAK: " + $_) } }
Verdict '错误响应无内部信息泄露' ($leaks.Count -eq 0) "$($leaks.Count) 处命中"

# ---------- 错误后数据未被破坏 ----------
L ''
L '================ POST-ERROR INTEGRITY ================'
$p = Call 'GET' '/api/test-people'
$d = Call 'GET' '/api/d1/test-events'
$k = Call 'POST' '/api/kv-batch/read' (Utf8Bytes '{"keys":["phase2d:test:theme","phase2d:test:language","phase2d:test:feature"]}')
L '--- test_people ---'; L $p.Content
L '--- test_events ---'; L $d.Content
L '--- kv ---'; L $k.Content
$pOk = $false; if ($p.Status -eq 200) { try { $pOk = (($p.Content | ConvertFrom-Json).count -eq 3) } catch {} }
Verdict '错误测试后 Phase 2C 数据完好' $pOk "test_people count=3"
$dOk = $false; if ($d.Status -eq 200) { try { $dOk = (($d.Content | ConvertFrom-Json).count -eq 4) } catch {} }
Verdict '错误测试后 D1 events 完好' $dOk "test_events count=4"
$kOk = $false; if ($k.Status -eq 200) { try { $kOk = ((($k.Content | ConvertFrom-Json).items | Where-Object { $_.found }).Count -eq 3) } catch {} }
Verdict '错误测试后 KV 数据完好' $kOk "3/3 found"

# ---------- 汇总 ----------
L ''
L '================ RUN 3 SUMMARY ================'
$pass = ($script:verdicts | Where-Object { $_.Pass }).Count
$fail = ($script:verdicts | Where-Object { -not $_.Pass }).Count
L "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
foreach ($v in $script:verdicts) { $m = if ($v.Pass) { 'PASS' } else { 'FAIL' }; L ("[{0}] {1,-40} {2}" -f $m, $v.Item, $v.Detail) }

$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $ROOT 'phase2d-http-log-run3.txt'), ($script:log -join "`r`n"), $enc)
Write-Host ''
Write-Host "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
