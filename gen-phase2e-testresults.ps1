# 从 6 份测试日志自动生成「自动化测试结果」报告
$ROOT = $PSScriptRoot
$enc = New-Object System.Text.UTF8Encoding($false)

$suites = @(
    @{ file = 'phase2e-log-ab.txt'; title = 'Module A+B：认证与权限'; mod = 'A / B' },
    @{ file = 'phase2e-log-cd.txt'; title = 'Module C+D：统一模型与失败补偿'; mod = 'C / D' },
    @{ file = 'phase2e-log-e.txt';  title = 'Module E：并发'; mod = 'E' },
    @{ file = 'phase2e-log-f.txt';  title = 'Module F：备份与恢复'; mod = 'F' },
    @{ file = 'phase2e-log-g.txt';  title = 'Module G：MCP 协议'; mod = 'G' },
    @{ file = 'phase2e-log-h.txt';  title = 'Module H：2B/2C/2D 回归'; mod = 'H' }
)

$md = New-Object System.Collections.Generic.List[string]
$md.Add('# Phase 2E：自动化测试结果')
$md.Add('')
$md.Add('- 生成时间：' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$md.Add('- 生成方式：**由测试脚本日志自动提取**，非人工誊写')
$md.Add('- 判定口径：`PASS` = 有真实执行证据且断言成立；`FAIL` = 真实执行但断言失败')
$md.Add('')

$grandTotal = 0; $grandPass = 0; $grandFail = 0

# 总览表
$md.Add('## 一、套件总览')
$md.Add('')
$md.Add('| 套件 | 项数 | PASS | FAIL | 日志文件 |')
$md.Add('|---|---:|---:|---:|---|')
foreach ($s in $suites) {
    $p = Join-Path $ROOT $s.file
    if (-not (Test-Path $p)) { $md.Add("| $($s.title) | - | - | - | 缺失 |"); continue }
    $lines = Get-Content $p -Encoding UTF8
    $t = ($lines | Select-String -Pattern '^TOTAL\s+:\s*(\d+)').Matches.Groups[1].Value
    $pa = ($lines | Select-String -Pattern '^PASS\s+:\s*(\d+)').Matches.Groups[1].Value
    $fa = ($lines | Select-String -Pattern '^FAIL\s+:\s*(\d+)').Matches.Groups[1].Value
    $grandTotal += [int]$t; $grandPass += [int]$pa; $grandFail += [int]$fa
    $md.Add("| $($s.title) | $t | $pa | $fa | ``$($s.file)`` |")
}
$md.Add("| **合计** | **$grandTotal** | **$grandPass** | **$grandFail** | — |")
$md.Add('')

# 明细
$md.Add('## 二、逐项结果')
$md.Add('')
foreach ($s in $suites) {
    $p = Join-Path $ROOT $s.file
    if (-not (Test-Path $p)) { continue }
    $md.Add("### $($s.title)")
    $md.Add('')
    $md.Add('| 判定 | 测试项 | 实测细节 |')
    $md.Add('|---|---|---|')
    $lines = Get-Content $p -Encoding UTF8
    $inSum = $false
    foreach ($ln in $lines) {
        if ($ln -match '^\[(PASS|FAIL)\]') {
            $inSum = $true
            $m = [regex]::Match($ln, '^\[(PASS|FAIL)\]\s+(\S.*?)\s{2,}(.*)$')
            if ($m.Success) {
                $st = $m.Groups[1].Value
                $item = $m.Groups[2].Value.Trim()
                $detail = $m.Groups[3].Value.Trim().Replace('|', '\|')
                if ($detail.Length -gt 120) { $detail = $detail.Substring(0, 120) + '…' }
                $badge = if ($st -eq 'PASS') { 'PASS' } else { '**FAIL**' }
                $md.Add("| $badge | $item | $detail |")
            }
        }
    }
    if (-not $inSum) { $md.Add('| - | （日志中未找到判定行） | - |') }
    $md.Add('')
}

$md.Add('## 三、说明')
$md.Add('')
$md.Add('1. 上表所有行均从各套件日志的 `SUITE SUMMARY` 段自动提取，与日志逐行一致。')
$md.Add('2. 原始日志位于项目根目录，文件名见总览表。')
$md.Add('3. 测试过程中发现并修复的 6 个真实缺陷、5 个脚本问题，详见 `Phase2E_最终本地综合验收报告.md` 第 5、6 节。')
$md.Add('4. 本阶段最高并发为 20，未进行大规模压力测试。')
$md.Add('5. 所有测试均针对本地 `127.0.0.1:8787`，无任何云端调用。')

$out = Join-Path $ROOT 'Phase2E_自动化测试结果.md'
[System.IO.File]::WriteAllText($out, ($md -join "`r`n"), $enc)
Write-Host ("written: " + $out)
Write-Host ("TOTAL={0} PASS={1} FAIL={2}" -f $grandTotal, $grandPass, $grandFail)
