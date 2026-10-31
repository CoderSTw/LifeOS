$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')
$R = $script:TOK_READ
Write-Host ("token length = " + $R.Length + "  isArray=" + ($R -is [array]))

for ($i = 1; $i -le 5; $i++) {
    try {
        $r = Invoke-WebRequest 'http://127.0.0.1:8787/api/whoami' -Headers @{ Authorization = "Bearer $R" } -UseBasicParsing -TimeoutSec 10
        Write-Host ("raw{0}: {1}  {2}" -f $i, $r.StatusCode, $r.Content)
    } catch {
        $code = -1
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        Write-Host ("raw{0}: ERR {1} body={2}" -f $i, $code, $_.ErrorDetails.Message)
    }
}

Write-Host '--- with explicit Connection: close ---'
for ($i = 1; $i -le 5; $i++) {
    try {
        $r = Invoke-WebRequest 'http://127.0.0.1:8787/api/whoami' -Headers @{ Authorization = "Bearer $R"; Connection = 'close' } -UseBasicParsing -TimeoutSec 10
        Write-Host ("cc{0}: {1}" -f $i, $r.StatusCode)
    } catch {
        $code = -1
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        Write-Host ("cc{0}: ERR {1} body={2}" -f $i, $code, $_.ErrorDetails.Message)
    }
}
