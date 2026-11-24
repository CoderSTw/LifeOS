$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$BASE = 'http://127.0.0.1:8787'
$ROOT = $PSScriptRoot
$script:log = New-Object System.Collections.Generic.List[string]

function L($s) { $script:log.Add([string]$s) }

function Read-Utf8($file) {
    return [System.IO.File]::ReadAllText((Join-Path $ROOT $file), [System.Text.Encoding]::UTF8).Trim()
}

function Call-Api {
    param(
        [string]$Method,
        [string]$Path,
        [string]$BodyText = $null
    )
    $url = $BASE + $Path
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = -1
    $content = ''
    $err = ''
    try {
        $reqArgs = @{ Uri = $url; Method = $Method; UseBasicParsing = $true; TimeoutSec = 20 }
        if (-not [string]::IsNullOrEmpty($BodyText)) {
            $reqArgs['Body'] = [System.Text.Encoding]::UTF8.GetBytes($BodyText)
            $reqArgs['ContentType'] = 'application/json; charset=utf-8'
        }
        $r = Invoke-WebRequest @reqArgs
        $status = [int]$r.StatusCode
        $content = $r.Content
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        $content = $_.ErrorDetails.Message
        if (-not $content) { $content = '<no body>' }
        $err = $_.Exception.GetType().Name
    }
    $sw.Stop()
    return [pscustomobject]@{
        Method = $Method; Url = $url; Body = $BodyText; Status = $status
        Content = $content; Ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0); Err = $err
    }
}

function Show($r, $label) {
    L ''
    L "### $label"
    L "METHOD  : $($r.Method)"
    L "URL     : $($r.Url)"
    if (-not [string]::IsNullOrEmpty($r.Body)) { L "REQBODY : $($r.Body)" }
    L "STATUS  : $($r.Status)"
    L "TIME    : $($r.Ms) ms"
    if ($r.Err) { L "NOTE    : $($r.Err)" }
    L "RESP    : $($r.Content)"
    Write-Host ("  {0,-46} -> {1}" -f $label, $r.Status)
}

L '=================================================='
L ' LifeOS Phase 2C - D1 local HTTP acceptance (RUN 1)'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L ' Base URL : http://127.0.0.1:8787'
L '=================================================='

$postBody = Read-Utf8 'payload-post.json'
$putBody  = Read-Utf8 'payload-put.json'

Write-Host '--- RUN 1 ---'
$a = Call-Api 'GET' '/health';                                              Show $a 'A  GET /health'
$b = Call-Api 'GET' '/api/test-people';                                     Show $b 'B  GET /api/test-people'
$c = Call-Api 'GET' '/api/test-people/1';                                   Show $c 'C  GET /api/test-people/1'
$d1 = Call-Api 'POST' '/api/test-people' $postBody;                          Show $d1 'D1 POST /api/test-people'
$d2 = Call-Api 'GET' '/api/test-people';                                    Show $d2 'D2 GET list after POST'
$e1 = Call-Api 'PUT' '/api/test-people/1' $putBody;                          Show $e1 'E1 PUT /api/test-people/1'
$e2 = Call-Api 'GET' '/api/test-people/1';                                  Show $e2 'E2 GET /api/test-people/1 after PUT'
$f1 = Call-Api 'DELETE' '/api/test-people/3';                               Show $f1 'F1 DELETE /api/test-people/3'
$f2 = Call-Api 'GET' '/api/test-people/3';                                  Show $f2 'F2 GET /api/test-people/3 after DELETE'
$f3 = Call-Api 'GET' '/api/test-people';                                    Show $f3 'F3 GET list after DELETE'
$g  = Call-Api 'GET' '/api/test-people/9999';                               Show $g  'G  GET nonexistent id 9999'
$h1 = Call-Api 'POST' '/api/test-people' '{"name": broken json';             Show $h1 'H1 POST invalid JSON'
$h2 = Call-Api 'POST' '/api/test-people' '{"occupation":"no-name-given"}';   Show $h2 'H2 POST missing field name'
$h3 = Call-Api 'PUT' '/api/test-people/1' '{"foo":"bar"}';                   Show $h3 'H3 PUT missing field note'
$i1 = Call-Api 'GET' '/api/unknown-route';                                  Show $i1 'I1 GET unknown route'
$i2 = Call-Api 'GET' '/other-path';                                         Show $i2 'I2 GET /other-path'
$fin = Call-Api 'GET' '/api/test-people';                                   Show $fin 'FINAL GET list (pre-restart state)'

L ''
L '=== STATE SNAPSHOT (pre-restart, raw JSON) ==='
L $fin.Content

$outFile = Join-Path $ROOT 'phase2c-http-log-run1.txt'
$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outFile, ($script:log -join "`r`n"), $enc)
Write-Host ''
Write-Host "Saved: $outFile"
