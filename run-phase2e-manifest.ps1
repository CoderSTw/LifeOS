# Phase 2E - generate SHA256 manifest + change list data
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$ROOT = $script:ROOT
Set-Location $ROOT
$enc = $script:ENC

# 参与清单的文件（排除 node_modules / .wrangler / 大体积下载件）
$include = @()
$include += Get-ChildItem $ROOT -File | Where-Object { $_.Name -match '^(wrangler\.jsonc|package\.json|package-lock\.json|\.dev\.vars|schema\.sql|phase2e-.*|Phase2.*|run-phase2.*|payload-.*|acceptance-log\.txt)$' }
$include += Get-ChildItem (Join-Path $ROOT 'src') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'migrations') -File -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'Phase2E_PreBackup') -File -Recurse -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'phase2e-backup') -File -Recurse -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'backup-phase-2c') -File -Recurse -ErrorAction SilentlyContinue
$include += Get-ChildItem (Join-Path $ROOT 'backup-phase-2d') -File -Recurse -ErrorAction SilentlyContinue

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('# Phase 2E SHA256 manifest')
$lines.Add('# Generated: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$lines.Add('# Format: SHA256  SIZE  RELATIVE_PATH')
$lines.Add('')

$sorted = $include | Sort-Object FullName -Unique
foreach ($f in $sorted) {
    if (-not (Test-Path $f.FullName)) { continue }
    $rel = $f.FullName.Replace($ROOT + '\', '')
    $h = (Get-FileHash $f.FullName -Algorithm SHA256).Hash
    $lines.Add("$h  $($f.Length)  $rel")
}
$lines.Add('')
$lines.Add('# TOTAL FILES: ' + ($sorted.Count))

$out = Join-Path $ROOT 'Phase2E_SHA256清单.txt'
[System.IO.File]::WriteAllText($out, ($lines -join "`r`n"), $enc)
Write-Host ("written: " + $out + "  files=" + $sorted.Count)

# 关键文件对照（修改前后）
$pairs = @(
    @{ name = 'wrangler.jsonc';   bak = 'Phase2E_PreBackup\wrangler.jsonc.bak' },
    @{ name = 'src\index.js';     bak = 'Phase2E_PreBackup\index.js.bak' },
    @{ name = 'package.json';     bak = 'Phase2E_PreBackup\package.json.bak' },
    @{ name = 'package-lock.json'; bak = 'Phase2E_PreBackup\package-lock.json.bak' },
    @{ name = 'schema.sql';       bak = 'backup-phase-2d\schema.sql.bak' }
)
$cmp = New-Object System.Collections.Generic.List[string]
$cmp.Add('# 修改前后对照')
$cmp.Add('# FILE | BEFORE_SHA256 | AFTER_SHA256 | CHANGED')
foreach ($p in $pairs) {
    $cur = Join-Path $ROOT $p.name
    $old = Join-Path $ROOT $p.bak
    $h1 = if (Test-Path $old) { (Get-FileHash $old -Algorithm SHA256).Hash } else { '(no backup)' }
    $h2 = if (Test-Path $cur) { (Get-FileHash $cur -Algorithm SHA256).Hash } else { '(missing)' }
    $changed = if ($h1 -eq $h2) { 'NO' } else { 'YES' }
    $cmp.Add("$($p.name) | $h1 | $h2 | $changed")
}
$cmpOut = Join-Path $ROOT 'phase2e-file-diff.txt'
[System.IO.File]::WriteAllText($cmpOut, ($cmp -join "`r`n"), $enc)
$cmp | ForEach-Object { Write-Host $_ }
