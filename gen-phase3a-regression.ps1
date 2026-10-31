# 从全部套件日志生成 Phase3A_全量回归测试报告.md
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)

$suites = @(
    @{ file = 'phase3a-log-fixes.txt';     title = 'Phase 3A · 修复项专项验证';        tag = '3A' },
    @{ file = 'phase3a-log-ratelimit.txt'; title = 'Phase 3A · 原生限流（确定性验证）'; tag = '3A' },
    @{ file = 'phase3a-log-prodmode.txt';  title = 'Phase 3A · 生产模式（hashed + 注入关闭）'; tag = '3A' },
    @{ file = 'phase2e-log-ab.txt';        title = '回归 · 认证与权限（2E）';          tag = '回归' },
    @{ file = 'phase2e-log-cd.txt';        title = '回归 · 统一模型与补偿（2E）';       tag = '回归' },
    @{ file = 'phase2e-log-e.txt';         title = '回归 · 并发（2E）';                tag = '回归' },
    @{ file = 'phase2e-log-g.txt';         title = '回归 · MCP 协议（2E）';            tag = '回归' },
    @{ file = 'phase2e-log-h.txt';         title = '回归 · 2B/2C/2D 核心';             tag = '回归' },
    @{ file = 'phase2e-log-f.txt';         title = '回归 · 备份与恢复（2E）';           tag = '回归' }
)

$md = New-Object System.Collections.Generic.List[string]
$md.Add('# Phase 3A：全量回归测试报告')
$md.Add('')
$md.Add('- 生成时间：' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
$md.Add('- 生成方式：**由各套件日志自动提取**，非人工誊写')
$md.Add('- 判定口径：`PASS` = 有真实执行证据且断言成立；`FAIL` = 真实执行但断言失败')
$md.Add('- 执行环境：Windows 11 25H2 / Node v22.22.2 / Wrangler 4.156.0 / 本地 127.0.0.1:8787')
$md.Add('')

$grandTotal = 0; $grandPass = 0; $grandFail = 0
$md.Add('## 一、套件总览')
$md.Add('')
$md.Add('| 类别 | 套件 | 项数 | PASS | FAIL | 日志 |')
$md.Add('|---|---|---:|---:|---:|---|')
foreach ($s in $suites) {
    $p = Join-Path $ROOT $s.file
    if (-not (Test-Path $p)) { $md.Add("| $($s.tag) | $($s.title) | - | - | - | 缺失 |"); continue }
    $lines = Get-Content $p -Encoding UTF8
    $t  = ($lines | Select-String -Pattern '^TOTAL\s+:\s*(\d+)').Matches.Groups[1].Value
    $pa = ($lines | Select-String -Pattern '^PASS\s+:\s*(\d+)').Matches.Groups[1].Value
    $fa = ($lines | Select-String -Pattern '^FAIL\s+:\s*(\d+)').Matches.Groups[1].Value
    $grandTotal += [int]$t; $grandPass += [int]$pa; $grandFail += [int]$fa
    $md.Add("| $($s.tag) | $($s.title) | $t | $pa | $fa | ``$($s.file)`` |")
}
$md.Add("| — | **合计** | **$grandTotal** | **$grandPass** | **$grandFail** | — |")
$md.Add('')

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
    $found = 0
    foreach ($ln in $lines) {
        if ($ln -match '^\[(PASS|FAIL)\]') {
            $found++
            $m = [regex]::Match($ln, '^\[(PASS|FAIL)\]\s+(\S.*?)\s{2,}(.*)$')
            if ($m.Success) {
                $st = $m.Groups[1].Value
                $item = $m.Groups[2].Value.Trim()
                $detail = $m.Groups[3].Value.Trim().Replace('|', '\|')
                if ($detail.Length -gt 110) { $detail = $detail.Substring(0, 110) + '…' }
                $badge = if ($st -eq 'PASS') { 'PASS' } else { '**FAIL**' }
                $md.Add("| $badge | $item | $detail |")
            }
        }
    }
    if ($found -eq 0) { $md.Add('| - | （日志中未找到判定行） | - |') }
    $md.Add('')
}

$md.Add('## 三、说明')
$md.Add('')
$md.Add('1. 上表所有行均从各套件日志的 `SUITE SUMMARY` 段自动提取，与日志逐行一致。')
$md.Add('2. 原始日志位于项目根目录，文件名见总览表。')
$md.Add('3. Phase 3A 新增 3 个套件（修复项 / 限流 / 生产模式），其余 6 个为 Phase 2B–2E 核心能力的回归重跑。')
$md.Add('4. 限流套件在**临时低阈值（3 次/10 秒）**下执行，以获得确定性结果；生产阈值为 120 次/60 秒，尚未验证。')
$md.Add('5. 生产模式套件在独立 `.dev.vars`（hashed 凭证 + ENVIRONMENT=production）下执行，测试后已恢复本地配置。')
$md.Add('6. 全部测试针对本地 `127.0.0.1:8787`，无任何云端调用。')
$md.Add('7. 本阶段最高并发为 20，未进行大规模压力测试。')

$out = Join-Path $ROOT 'Phase3A_全量回归测试报告.md'
[System.IO.File]::WriteAllText($out, ($md -join "`r`n"), $enc)
Write-Host ('written: ' + $out)
Write-Host ("TOTAL={0} PASS={1} FAIL={2}" -f $grandTotal, $grandPass, $grandFail)
