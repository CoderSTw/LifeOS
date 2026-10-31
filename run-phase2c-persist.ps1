$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$BASE = 'http://127.0.0.1:8787'
$ROOT = $PSScriptRoot
$script:log = New-Object System.Collections.Generic.List[string]
function L($s) { $script:log.Add([string]$s) }

function Call-Api {
    param([string]$Method, [string]$Path)
    $url = $BASE + $Path
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = -1; $content = ''
    try {
        $r = Invoke-WebRequest -Uri $url -Method $Method -UseBasicParsing -TimeoutSec 20
        $status = [int]$r.StatusCode; $content = $r.Content
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        $content = $_.ErrorDetails.Message
        if (-not $content) { $content = '<no body>' }
    }
    $sw.Stop()
    return [pscustomobject]@{ Method=$Method; Url=$url; Status=$status; Content=$content; Ms=[math]::Round($sw.Elapsed.TotalMilliseconds,0) }
}

function Show($r, $label) {
    L ''
    L "### $label"
    L "METHOD  : $($r.Method)"
    L "URL     : $($r.Url)"
    L "STATUS  : $($r.Status)"
    L "TIME    : $($r.Ms) ms"
    L "RESP    : $($r.Content)"
    Write-Host ("  {0,-44} -> {1}" -f $label, $r.Status)
}

L '=================================================='
L ' LifeOS Phase 2C - D1 local HTTP acceptance (RUN 2 / AFTER RESTART)'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L ' Base URL : http://127.0.0.1:8787'
L ' Purpose  : verify data persisted across a full stop + restart'
L '=================================================='

Write-Host '--- RUN 2 (after restart) ---'
$a  = Call-Api 'GET' '/health';              Show $a  'A2 GET /health'
$b  = Call-Api 'GET' '/api/test-people';     Show $b  'B2 GET /api/test-people'
$c1 = Call-Api 'GET' '/api/test-people/1';   Show $c1 'C2 GET /api/test-people/1 (updated note)'
$c2 = Call-Api 'GET' '/api/test-people/2';   Show $c2 'C3 GET /api/test-people/2 (unchanged)'
$c3 = Call-Api 'GET' '/api/test-people/3';   Show $c3 'C4 GET /api/test-people/3 (deleted)'
$c4 = Call-Api 'GET' '/api/test-people/4';   Show $c4 'C5 GET /api/test-people/4 (created)'
$i2 = Call-Api 'GET' '/other-path';          Show $i2 'I3 GET /other-path (404 unchanged)'

L ''
L '=== STATE SNAPSHOT (post-restart, raw JSON) ==='
L $b.Content

$outFile = Join-Path $ROOT 'phase2c-http-log-run2.txt'
$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outFile, ($script:log -join "`r`n"), $enc)
Write-Host ''
Write-Host "Saved: $outFile"
