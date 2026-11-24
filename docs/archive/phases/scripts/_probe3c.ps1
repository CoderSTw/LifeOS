$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')
$R = $script:TOK_READ

$c200 = 0; $c429 = 0; $cOther = 0
$batch = 0; $saw429 = $false
while ($batch -lt 20 -and -not $saw429) {
    $batch++
    try {
        $res = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $R -Count 8
        $rs = @($res.Results)
        $b200 = @($rs | Where-Object { $_.Status -eq 200 }).Count
        $b429 = @($rs | Where-Object { $_.Status -eq 429 }).Count
        $c200 = $c200 + $b200
        $c429 = $c429 + $b429
        $cOther = $cOther + ($rs.Count - $b200 - $b429)
        Write-Host ("batch#{0}: n={1} 200={2} 429={3}" -f $batch, $rs.Count, $b200, $b429)
        if ($b429 -gt 0) { $saw429 = $true }
    } catch {
        Write-Host ("batch#{0} EXCEPTION: {1}" -f $batch, $_.Exception.GetType().FullName)
        Write-Host ("  msg: " + $_.Exception.Message)
        Write-Host ("  at : " + ($_.InvocationInfo.PositionMessage -replace "`r?`n", ' | '))
        Write-Host ("  line: " + $_.InvocationInfo.Line)
        break
    }
}
Write-Host ("DONE batches={0} 200={1} 429={2} other={3}" -f $batch, $c200, $c429, $cOther)
