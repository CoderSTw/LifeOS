# 生成生产模式测试用的 .dev.vars.prod（哈希凭证 + production 环境）
# 源：.dev.vars.local.bak（本地明文凭证的备份）
# 注意：不打印任何 token 值，只输出数量与长度。
$ROOT = $PSScriptRoot
Set-Location $ROOT
$enc = New-Object System.Text.UTF8Encoding($false)

$srcFile = if (Test-Path '.dev.vars.local.bak') { '.dev.vars.local.bak' } else { '.dev.vars' }
Write-Host ('源文件: ' + $srcFile)

$lines = Get-Content $srcFile -Encoding UTF8
$authLine = $lines | Where-Object { $_ -match '^\s*AUTH_TOKENS\s*=' } | Select-Object -First 1
if (-not $authLine) { Write-Host 'ERROR: 源文件中没有 AUTH_TOKENS'; exit 1 }

$json = [string](($authLine -split '=', 2)[1]).Trim()
$arr = $json | ConvertFrom-Json
Write-Host ('源凭证条目数: ' + @($arr).Count)

function Sha256Hex([string]$s) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($s)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower() }
    finally { $sha.Dispose() }
}

$hashed = @()
foreach ($t in @($arr)) {
    $hashed += [pscustomobject]@{
        id           = $t.id
        token_sha256 = (Sha256Hex ([string]$t.token))
        role         = $t.role
        expires_at   = $t.expires_at
    }
}
Write-Host ('生成哈希条目数: ' + $hashed.Count)

# 手工拼单行 JSON，避免 ConvertTo-Json 的换行问题
$parts = @()
foreach ($h in $hashed) {
    $parts += ('{"id":"' + $h.id + '","token_sha256":"' + $h.token_sha256 + '","role":"' + $h.role + '","expires_at":"' + $h.expires_at + '"}')
}
$hashedJson = '[' + ($parts -join ',') + ']'
$hashedJson = $hashedJson -replace "`r", '' -replace "`n", ''
Write-Host ('压缩后 JSON 长度: ' + $hashedJson.Length)

$prodVars = @(
    '# Phase 3A 生产模式测试配置（虚构凭证，仅本地使用）',
    '# 用途：验证 hashed 认证模式 + production 环境下故障注入强制关闭',
    'AUTH_TOKEN_MODE=hashed',
    ('AUTH_TOKENS=' + $hashedJson),
    '# 故意设为 true，用于验证 production 下仍被强制忽略',
    'ALLOW_FAULT_INJECTION=true',
    'ENVIRONMENT=production'
)
[System.IO.File]::WriteAllText((Join-Path $ROOT '.dev.vars.prod'), ($prodVars -join "`r`n") + "`r`n", $enc)

$prodText = [System.IO.File]::ReadAllText((Join-Path $ROOT '.dev.vars.prod'), [System.Text.Encoding]::UTF8)
Write-Host ('明文 lct_ 出现次数: ' + ([regex]::Matches($prodText, 'lct_')).Count)
Write-Host ('token_sha256 字段数: ' + ([regex]::Matches($prodText, '"token_sha256"')).Count)
$chk = $prodText -split "`r?`n" | Where-Object { $_ -match '^AUTH_TOKENS=' } | Select-Object -First 1
Write-Host ('AUTH_TOKENS 行长度: ' + $chk.Length)
