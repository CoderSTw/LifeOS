# 生成 Phase3A_SHA256清单.txt
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)

$include = @()
$include += Get-ChildItem $ROOT -File | Where-Object {
    $_.Name -match '^(wrangler\.jsonc|wrangler\.production\.jsonc\.example|\.gitignore|package\.json|package-lock\.json|schema\.sql|Phase3A_.*|phase3a-.*|run-phase3a-.*|prep-prod-vars\.ps1|phase2e-lib\.ps1|Phase2E_.*)$'
}
$include += Get-ChildItem (Join-Path $ROOT 'src') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'migrations') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'Phase3A_PreBackup') -File -Recurse -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'phase2e-backup') -File -Recurse -ErrorAction SilentlyContinue

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('# Phase 3A SHA256 manifest')
$lines.Add('# Generated: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$lines.Add('# Format: SHA256  SIZE  RELATIVE_PATH')
$lines.Add('# 注意：.dev.vars 与 .dev.vars.prod 含虚构测试凭证，仅列存在性，不列哈希')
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
foreach ($sf in @('.dev.vars', '.dev.vars.prod', '.dev.vars.local.bak')) {
    if (Test-Path $sf) { $lines.Add("#   PRESENT  $sf") }
}
$lines.Add('')
$lines.Add('# TOTAL HASHED FILES: ' + $sorted.Count)

$out = Join-Path $ROOT 'Phase3A_SHA256清单.txt'
[System.IO.File]::WriteAllText($out, ($lines -join "`r`n"), $enc)
Write-Host ('written: ' + $out)

# 修改前后对照
$pairs = @(
    @{ name = 'wrangler.jsonc';  bak = 'Phase3A_PreBackup\wrangler.jsonc' },
    @{ name = 'src\index.js';    bak = 'Phase3A_PreBackup\index.js' },
    @{ name = 'schema.sql';      bak = 'Phase3A_PreBackup\schema.sql' }
)
$cmp = New-Object System.Collections.Generic.List[string]
$cmp.Add('# 修改前后对照')
$cmp.Add('# FILE | BEFORE_SHA256 | AFTER_SHA256 | CHANGED')
foreach ($p in $pairs) {
    $cur = Join-Path $ROOT $p.name
    $old = Join-Path $ROOT $p.bak
    $h1 = if (Test-Path $old) { (Get-FileHash $old -Algorithm SHA256).Hash } else { '(no backup)' }
    $h2 = if (Test-Path $cur) { (Get-FileHash $cur -Algorithm SHA256).Hash } else { '(missing)' }
    $ch = if ($h1 -eq $h2) { 'NO' } else { 'YES' }
    $cmp.Add("$($p.name) | $h1 | $h2 | $ch")
}
$cmpOut = Join-Path $ROOT 'phase3a-file-diff.txt'
[System.IO.File]::WriteAllText($cmpOut, ($cmp -join "`r`n"), $enc)
$cmp | ForEach-Object { Write-Host $_ }
