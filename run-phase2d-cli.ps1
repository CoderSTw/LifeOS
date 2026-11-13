$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ROOT = $PSScriptRoot
Set-Location $ROOT
$env:WRANGLER_SEND_METRICS = 'false'
$enc = New-Object System.Text.UTF8Encoding($false)
$log = New-Object System.Collections.Generic.List[string]
function L($s) { $log.Add([string]$s); Write-Host $s }

function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }

L '=================================================================='
L ' Phase 2D - CLI cross-verification (wrangler --local)'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L '=================================================================='

# ---------------- D1 ----------------
L ''
L '=============== D1: CLI vs API ==============='
$d1 = & npx.cmd wrangler d1 execute lifeos-cloud-test-db --local --command="SELECT id,event_name,event_type,created_at FROM test_events ORDER BY id;" 2>&1 | Out-String
L '--- CLI: SELECT test_events ---'
L $d1

L '--- API: GET /api/d1/test-events ---'
try {
    $api = Invoke-WebRequest 'http://127.0.0.1:8787/api/d1/test-events' -UseBasicParsing -TimeoutSec 20
    L $api.Content
} catch { L ('API ERROR: ' + $_.Exception.Message) }

# ---------------- KV ----------------
L ''
L '=============== KV: CLI vs API ==============='
L '--- CLI: kv key list --binding=KV --local ---'
$kvl = & npx.cmd wrangler kv key list --binding=KV --local 2>&1 | Out-String
L $kvl

foreach ($k in @('phase2d:test:theme','phase2d:test:language','phase2d:test:feature')) {
    L "--- CLI: kv key get $k ---"
    $v = & npx.cmd wrangler kv key get $k --binding=KV --local 2>&1 | Out-String
    L $v.Trim()
    L "--- API: GET /api/kv/$k ---"
    try {
        $a = Invoke-WebRequest ("http://127.0.0.1:8787/api/kv/" + $k) -UseBasicParsing -TimeoutSec 20
        L $a.Content
    } catch { L ('API ERROR: ' + $_.Exception.Message) }
}

# ---------------- R2 ----------------
L ''
L '=============== R2: CLI vs API ==============='
$cliDl = Join-Path $ROOT 'cli-dl-binary.bin'
if (Test-Path $cliDl) { Remove-Item $cliDl -Force }
L '--- CLI: r2 object get lifeos-cloud-test-bucket/phase2d/test.bin --local ---'
$r2out = & npx.cmd wrangler r2 object get "lifeos-cloud-test-bucket/phase2d/test.bin" --local --file="$cliDl" 2>&1 | Out-String
L $r2out

if (Test-Path $cliDl) {
    $cliHash = Sha $cliDl
    $origHash = Sha (Join-Path $ROOT 'payload-r2-binary.bin')
    L "CLI 下载大小   : $((Get-Item $cliDl).Length) bytes"
    L "CLI 下载 SHA256: $cliHash"
    L "原始文件 SHA256: $origHash"
    L ("CLI SHA256 一致: " + ($cliHash -eq $origHash))
} else {
    L 'CLI 下载失败：文件不存在'
}

$apiDl = Join-Path $ROOT 'api-dl-binary.bin'
if (Test-Path $apiDl) { Remove-Item $apiDl -Force }
L '--- API: GET /api/r2/phase2d/test.bin ---'
try {
    $null = Invoke-WebRequest 'http://127.0.0.1:8787/api/r2/phase2d/test.bin' -UseBasicParsing -OutFile $apiDl -TimeoutSec 30
    $apiHash = Sha $apiDl
    L "API 下载大小   : $((Get-Item $apiDl).Length) bytes"
    L "API 下载 SHA256: $apiHash"
    L ("API 与 CLI 一致: " + ($apiHash -eq (Sha $cliDl)))
} catch { L ('API ERROR: ' + $_.Exception.Message) }

L ''
L '=============== R2: 集成 JSON 对象 ==============='
$intJson = Join-Path $ROOT 'cli-dl-integration.json'
if (Test-Path $intJson) { Remove-Item $intJson -Force }
$r2i = & npx.cmd wrangler r2 object get "lifeos-cloud-test-bucket/phase2d/integration/phase2d-integration-001.json" --local --file="$intJson" 2>&1 | Out-String
L $r2i
if (Test-Path $intJson) {
    L '--- 对象内容 ---'
    L ([System.IO.File]::ReadAllText($intJson, [System.Text.Encoding]::UTF8))
}

$outFile = Join-Path $ROOT 'phase2d-cli-crosscheck.txt'
[System.IO.File]::WriteAllText($outFile, ($log -join "`r`n"), $enc)
Write-Host ''
Write-Host "Saved: $outFile"
