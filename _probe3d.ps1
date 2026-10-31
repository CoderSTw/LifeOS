$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')
$R = $script:TOK_READ

for ($i = 1; $i -le 8; $i++) {
    $x = Api 'GET' '/api/whoami' $R
    Write-Host ("req{0}: status={1} contentLen={2}" -f $i, $x.Status, ([string]$x.Content).Length)
}

Write-Host '--- raw IWR ---'
for ($i = 1; $i -le 5; $i++) {
    try {
        $r = Invoke-WebRequest 'http://127.0.0.1:8787/api/whoami' -Headers @{ Authorization = "Bearer $R" } -UseBasicParsing -TimeoutSec 10
        Write-Host ("raw{0}: {1}" -f $i, $r.StatusCode)
    } catch {
        Write-Host ("raw{0}: ERR {1} | {2}" -f $i, $_.Exception.GetType().Name, $_.Exception.Message)
    }
}

Write-Host '--- /health ---'
try { $h = Invoke-WebRequest 'http://127.0.0.1:8787/health' -UseBasicParsing -TimeoutSec 10; Write-Host ("health: " + $h.StatusCode) }
catch { Write-Host ("health ERR: " + $_.Exception.Message) }
