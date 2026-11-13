# Phase 2E shared test helpers
# 所有脚本共用。控制台中文可能因代码页显示异常，请以 UTF-8 日志文件为准。

$script:BASE          = 'http://127.0.0.1:8787'
$script:TOK_READ      = 'lct_read_2f8a1c9e4b7d'
$script:TOK_WRITE     = 'lct_write_6d3b0f5a8c2e'
$script:TOK_ADMIN     = 'lct_admin_9a4e7c1b6d3f'
$script:TOK_EXPIRED   = 'lct_read_expired_1a2b3c4d5e6f'
$script:TOK_BADROLE   = 'lct_badrole_7f1e2d3c4b5a'
$script:ROOT          = $PSScriptRoot
$script:LOG           = New-Object System.Collections.Generic.List[string]
$script:RESULTS       = New-Object System.Collections.Generic.List[object]
$script:SUITE         = 'unnamed'
$script:ENC           = New-Object System.Text.UTF8Encoding($false)

$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

# .NET Framework 默认每主机连接数上限为 2，会严重拖垮并发测试。
# 这里提高到 200，否则并发请求会排队超时（表现为全部 status=-1）。
try { [System.Net.ServicePointManager]::DefaultConnectionLimit = 200 } catch { }
try { [System.Net.ServicePointManager]::Expect100Continue = $false } catch { }
try { [System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12 } catch { }

function Start-Suite($name) {
    $script:SUITE = $name
    $script:LOG.Clear()
    $script:RESULTS.Clear()
    L '=================================================================='
    L (" SUITE: " + $name)
    L (' Time : ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
    L (' Base : ' + $script:BASE)
    L '=================================================================='
    Write-Host ("=== " + $name + " ===")
}

function L($s) { $script:LOG.Add([string]$s) }

function V {
    # 兼容两种调用：V 'name' $true 'detail'  或  V('name', $true, 'detail')
    param([object[]]$a)
    $name = [string]$a[0]
    $ok = [bool]$a[1]
    $detail = if ($a.Count -ge 3) { [string]$a[2] } else { '' }
    $script:RESULTS.Add([pscustomobject]@{ Item = $name; Pass = $ok; Detail = $detail })
    $m = if ($ok) { 'PASS' } else { 'FAIL' }
    Write-Host ("  [{0}] {1,-46} {2}" -f $m, $name, $detail)
}

function Note($s) { L ''; L ("-- " + $s + " --") }

# 统一请求：$Token 为 $null 表示不带认证
function Api {
    param(
        [string]$Method,
        [string]$Path,
        [string]$Token = $null,
        [string]$BodyText = $null,
        [byte[]]$BodyBytes = $null,
        [string]$ContentType = 'application/json; charset=utf-8',
        [string]$OutFile = $null,
        [hashtable]$ExtraHeaders = $null
    )
    $url = $script:BASE + $Path
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = -1; $content = ''; $hdrs = @{}
    try {
        $p = @{ Uri = $url; Method = $Method; UseBasicParsing = $true; TimeoutSec = 30 }
        $h = @{}
        if (-not [string]::IsNullOrEmpty($Token)) { $h['Authorization'] = "Bearer $Token" }
        if ($ExtraHeaders) { foreach ($k in $ExtraHeaders.Keys) { $h[$k] = $ExtraHeaders[$k] } }
        if ($h.Count -gt 0) { $p['Headers'] = $h }

        if ($null -ne $BodyBytes) {
            $p['Body'] = $BodyBytes; $p['ContentType'] = $ContentType
        } elseif (-not [string]::IsNullOrEmpty($BodyText)) {
            $p['Body'] = [System.Text.Encoding]::UTF8.GetBytes($BodyText); $p['ContentType'] = $ContentType
        }

        if (-not [string]::IsNullOrEmpty($OutFile)) {
            $p['OutFile'] = $OutFile
            $r = Invoke-WebRequest @p
            $status = if ($r.StatusCode -gt 0) { [int]$r.StatusCode } else { 200 }
            $hdrs = $r.Headers
            $len = 0
            if (Test-Path $OutFile) { $len = (Get-Item $OutFile).Length }
            $content = "<binary $len bytes>"
        } else {
            $r = Invoke-WebRequest @p
            $status = [int]$r.StatusCode
            $hdrs = $r.Headers
            $content = $r.Content
        }
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        $content = $_.ErrorDetails.Message
        if (-not $content) { $content = '<no body>' }
    }
    $sw.Stop()
    return [pscustomobject]@{
        Method = $Method; Path = $Path; Url = $url
        Status = $status; Content = $content; Headers = $hdrs
        Ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0)
    }
}

function Show-Api($r, $label) {
    L ''
    L ("### " + $label)
    L ("REQ     : " + $r.Method + " " + $r.Url)
    L ("STATUS  : " + $r.Status)
    L ("TIME    : " + $r.Ms + " ms")
    $c = [string]$r.Content
    if ($c.Length -gt 1200) { $c = $c.Substring(0, 1200) + ' ...[truncated]' }
    L ("RESP    : " + $c)
}

function J($text) {
    try { return ($text | ConvertFrom-Json) } catch { return $null }
}

function Finish-Suite($fileBase) {
    $pass = ($script:RESULTS | Where-Object { $_.Pass }).Count
    $fail = $script:RESULTS.Count - $pass
    L ''
    L '================ SUITE SUMMARY ================'
    L ("SUITE   : " + $script:SUITE)
    L ("TOTAL   : " + $script:RESULTS.Count)
    L ("PASS    : " + $pass)
    L ("FAIL    : " + $fail)
    L ''
    foreach ($r in $script:RESULTS) {
        $m = if ($r.Pass) { 'PASS' } else { 'FAIL' }
        L ("[{0}] {1,-46} {2}" -f $m, $r.Item, $r.Detail)
    }
    $out = Join-Path $script:ROOT ($fileBase + '.txt')
    [System.IO.File]::WriteAllText($out, ($script:LOG -join "`r`n"), $script:ENC)
    Write-Host ''
    Write-Host ("TOTAL={0}  PASS={1}  FAIL={2}" -f $script:RESULTS.Count, $pass, $fail)
    Write-Host ("LOG: " + $out)
    return [pscustomobject]@{ Suite = $script:SUITE; Total = $script:RESULTS.Count; Pass = $pass; Fail = $fail; Log = $out }
}

# 用 HttpClient 做真并发（PS 5.1 兼容）
function Concurrent-Requests {
    param(
        [string]$Method,
        [string]$Path,
        [string]$Token,
        [string[]]$BodyTexts = $null,
        [int]$Count = 5
    )
    Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.AllowAutoRedirect = $false
    $client = New-Object System.Net.Http.HttpClient($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(60)

    $url = $script:BASE + $Path
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $tasks = New-Object System.Collections.Generic.List[object]

    for ($i = 0; $i -lt $Count; $i++) {
        $body = $null
        if ($BodyTexts -and $BodyTexts.Count -gt 0) { $body = $BodyTexts[$i % $BodyTexts.Count] }
        $req = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), $url)
        if ($Token) { $req.Headers.Add('Authorization', "Bearer $Token") }
        if ($body) {
            $req.Content = New-Object System.Net.Http.StringContent($body, [System.Text.Encoding]::UTF8, 'application/json')
        }
        $tasks.Add($client.SendAsync($req))
    }
    try { [System.Threading.Tasks.Task]::WaitAll($tasks.ToArray()) } catch { }
    $sw.Stop()

    $out = @()
    foreach ($t in $tasks) {
        try {
            $resp = $t.Result
            $code = [int]$resp.StatusCode
            $bodyText = $resp.Content.ReadAsStringAsync().Result
            $out += [pscustomobject]@{ Status = $code; Content = $bodyText }
        } catch {
            $out += [pscustomobject]@{ Status = -1; Content = 'EXCEPTION' }
        }
    }
    $client.Dispose()
    return [pscustomobject]@{
        Results = $out
        ElapsedMs = [math]::Round($sw.Elapsed.TotalMilliseconds, 0)
        Count = $Count
    }
}

function Status-Distribution($results) {
    $g = $results | Group-Object Status | Sort-Object Name
    return (($g | ForEach-Object { "$($_.Name):$($_.Count)" }) -join ' ')
}
