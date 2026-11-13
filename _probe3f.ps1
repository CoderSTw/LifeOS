$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')
$R = $script:TOK_READ

$firstBad = -1
$codes = @{}
for ($i = 1; $i -le 60; $i++) {
    $x = Api 'GET' '/api/whoami' $R
    $k = [string]$x.Status
    if ($codes.ContainsKey($k)) { $codes[$k] = $codes[$k] + 1 } else { $codes[$k] = 1 }
    if ($x.Status -ne 200 -and $firstBad -lt 0) {
        $firstBad = $i
        Write-Host ("first bad at #{0}: status={1} body={2}" -f $i, $x.Status, $x.Content)
    }
}
Write-Host ("summary: " + (($codes.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ' '))
Write-Host ("firstBad=" + $firstBad)
