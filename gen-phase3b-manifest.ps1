# 生成 Phase3B_SHA256清单.txt 与 phase3b-file-diff.txt
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)

$include = @()
$include += Get-ChildItem $ROOT -File | Where-Object {
    $_.Name -match '^(wrangler\.jsonc|wrangler\.production\.jsonc\.example|\.gitignore|package\.json|package-lock\.json|schema\.sql|Phase3B_.*|phase3b-.*|run-phase3b-.*|run-phase2e-.*|run-phase3a-.*|phase2e-lib\.ps1|prep-prod-vars\.ps1)$'
}
$include += Get-ChildItem (Join-Path $ROOT 'src') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'migrations') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'Phase3B_PreBackup') -File -Recurse -ErrorAction SilentlyContinue

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('# Phase 3B SHA256 manifest')
$lines.Add('# Generated: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$lines.Add('# Format: SHA256  SIZE  RELATIVE_PATH')
$lines.Add('# 注意：.dev.vars / .dev.vars.p1 / .dev.vars.prod 含虚构测试凭证，仅列存在性，不列哈希')
$lines.Add('')

$sorted = $include | Sort-Object FullName -Unique
foreach ($f in $sorted) {
    if (-not (Test-Path $f.FullName)) { continue }
    $rel = $f.FullName.Replace($ROOT + '\', '')
    if ($rel -match '^\.dev\.vars') { continue }
    $h = (Get-FileHash $f.FullName -Algorithm SHA256).Hash
    $lines.Add("$h  $($f.Length)  $rel")
}
$lines.Add('')
$lines.Add('# 密钥文件（仅记录存在，不记录哈希）:')
foreach ($sf in @('.dev.vars', '.dev.vars.local.bak', '.dev.vars.prod', '.dev.vars.p1')) {
    if (Test-Path $sf) { $lines.Add("#   PRESENT  $sf") }
}
$lines.Add('')
$lines.Add('# TOTAL HASHED FILES: ' + $sorted.Count)

$out = Join-Path $ROOT 'Phase3B_SHA256清单.txt'
[System.IO.File]::WriteAllText($out, ($lines -join "`r`n"), $enc)
Write-Host ('written: ' + $out)

# 修改前后对照
$pairs = @(
    @{ name = 'wrangler.jsonc';  bak = 'Phase3B_PreBackup\wrangler.jsonc' },
    @{ name = 'src\index.js';    bak = 'Phase3B_PreBackup\index.js' },
    @{ name = '.gitignore';      bak = 'Phase3B_PreBackup\.gitignore' },
    @{ name = 'migrations\0005_phase3b_auth_clients.sql'; bak = 'Phase3B_PreBackup\migrations\0005_phase3b_auth_clients.sql' }
)
$cmp = New-Object System.Collections.Generic.List[string]
$cmp.Add('# Phase 3B 修改前后对照')
$cmp.Add('# FILE | BEFORE_SHA256 | AFTER_SHA256 | CHANGED')
foreach ($p in $pairs) {
    $cur = Join-Path $ROOT $p.name
    $old = Join-Path $ROOT $p.bak
    $h1 = if (Test-Path $old) { (Get-FileHash $old -Algorithm SHA256).Hash } else { '(no backup)' }
    $h2 = if (Test-Path $cur) { (Get-FileHash $cur -Algorithm SHA256).Hash } else { '(missing)' }
    $ch = if ($h1 -eq $h2) { 'NO' } else { 'YES' }
    $cmp.Add("$($p.name) | $h1 | $h2 | $ch")
}
$cmpOut = Join-Path $ROOT 'phase3b-file-diff.txt'
[System.IO.File]::WriteAllText($cmpOut, ($cmp -join "`r`n"), $enc)
$cmp | ForEach-Object { Write-Host $_ }
