$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

Write-Host '--- probe Concurrent-Requests with 8 ---'
try {
    $res = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $script:TOK_READ -Count 8
    Write-Host ("type      : " + $(if ($null -eq $res) { 'NULL' } else { $res.GetType().FullName }))
    Write-Host ("Count prop: " + $(if ($null -eq $res) { 'n/a' } else { $res.Count }))
    Write-Host ("Results   : " + $(if ($null -eq $res) { 'n/a' } else { @($res.Results).Count }))
    if ($res -and $res.Results) {
        foreach ($x in $res.Results) { Write-Host ("  status=" + $x.Status + " len=" + ([string]$x.Content).Length) }
    }
} catch {
    Write-Host ("EXCEPTION: " + $_.Exception.GetType().FullName)
    Write-Host ("MESSAGE  : " + $_.Exception.Message)
    Write-Host ("AT       : " + $_.InvocationInfo.PositionMessage)
}

Write-Host '--- probe with 3 ---'
try {
    $r2 = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $script:TOK_READ -Count 3
    Write-Host ("Results: " + @($r2.Results).Count)
    foreach ($x in $r2.Results) { Write-Host ("  status=" + $x.Status) }
} catch { Write-Host ("EX: " + $_.Exception.Message) }
