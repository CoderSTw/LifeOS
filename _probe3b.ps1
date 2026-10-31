$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')
$R = $script:TOK_READ

function Try-Step($name, [scriptblock]$sb) {
    try { & $sb; Write-Host ("OK   " + $name) }
    catch {
        Write-Host ("FAIL " + $name + " -> " + $_.Exception.GetType().Name + ": " + $_.Exception.Message)
        Write-Host ("     at: " + ($_.InvocationInfo.PositionMessage -replace "`r?`n", ' | '))
    }
}

$res = $null
Try-Step 'call Concurrent-Requests' { $script:res = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $R -Count 8 }
Write-Host ("res null? " + ($null -eq $script:res))

Try-Step 'count results' { $n = @($script:res.Results).Count; Write-Host ("     n=" + $n) }
Try-Step 'status distribution' { $d = Status-Distribution $script:res.Results; Write-Host ("     dist=" + $d) }
Try-Step 'string concat log' { $s = "  batch#" + 1 + " -> results=" + 8 + " dist=" + (Status-Distribution $script:res.Results); Write-Host ("     " + $s) }
Try-Step 'list add' {
    $l = New-Object System.Collections.Generic.List[object]
    foreach ($x in @($script:res.Results)) { $l.Add($x) }
    Write-Host ("     list count=" + $l.Count)
}
Try-Step 'where 429' { $c = @($script:res.Results | Where-Object { $_.Status -eq 429 }).Count; Write-Host ("     c=" + $c) }
