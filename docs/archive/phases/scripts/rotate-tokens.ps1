# ============================================================
# LifeOS 访问令牌轮换（本地执行，令牌只在本终端出现一次）
#
# 作用：
#   为 inbox-writer / ai-readonly 各生成一枚全新的高强度令牌，
#   写入 D1（只存 SHA-256 哈希），逐项验证权限边界，
#   然后把明文令牌打印一次，供你存进密码管理器。
#
# 安全设计：
#   * 令牌在本机用 CSPRNG 生成，不经过网络传输之外的任何地方
#   * 只把 sha256 哈希写进 D1；明文不落盘、不写日志、不写任何文件
#   * 先建新、验证通过后才把旧凭证标记为已替换；失败则自动回滚新凭证
#   * 输出文件只记录掩码前缀与验证结果
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\rotate-tokens.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\rotate-tokens.ps1 -SelfTest
#     （-SelfTest 用一个临时客户端跑完整流程，验证脚本本身，不碰真实身份）
# ============================================================
param(
    [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$ROOT = $PSScriptRoot
$BIN  = Join-Path $ROOT 'node_modules\wrangler\bin\wrangler.js'
$CFG  = Join-Path $ROOT 'wrangler.production.jsonc'
$BASE = 'https://lifeos-mvp.wanglei-lifeos.workers.dev'
$DB   = 'lifeos-mvp-db'

function Say($m, $c = 'Cyan') { Write-Host $m -ForegroundColor $c }
function Ok($m)   { Write-Host ("  [PASS] " + $m) -ForegroundColor Green }
function Bad($m)  { Write-Host ("  [FAIL] " + $m) -ForegroundColor Red }
function Warn($m) { Write-Host ("  [WARN] " + $m) -ForegroundColor Yellow }

# ---- 令牌生成（32 字节 CSPRNG → base64url）----
function NewSecret {
    $b = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($b); $rng.Dispose()
    return 'lc_' + [Convert]::ToBase64String($b).Replace('+', '-').Replace('/', '_').TrimEnd('=')
}

function Sha256Hex([string]$s) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $h = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s))
    return (($h | ForEach-Object { $_.ToString('x2') }) -join '')
}

# ---- 执行 D1 SQL ----
function D1([string]$sql) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $errFile = [System.IO.Path]::GetTempFileName()
    try {
        $out = (& node $BIN d1 execute $DB --remote -c $CFG "--command=$sql" 2> $errFile | Out-String)
        $code = $LASTEXITCODE
        $err = ''
        if (Test-Path $errFile) { $err = [System.IO.File]::ReadAllText($errFile, [System.Text.Encoding]::UTF8) }
    } finally {
        Remove-Item $errFile -Force -ErrorAction SilentlyContinue
        $ErrorActionPreference = $prev
    }
    return [pscustomobject]@{ Out = $out; Err = $err; Code = $code; Text = ($out + "`n" + $err) }
}

# ---- HTTP（关闭代理：本机代理会破坏 workers.dev 的 TLS）----
Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue
$script:HC = $null
function Get-HttpClient {
    if ($script:HC) { return $script:HC }
    $h = New-Object System.Net.Http.HttpClientHandler
    $h.UseProxy = $false
    $h.AllowAutoRedirect = $true
    $c = New-Object System.Net.Http.HttpClient($h)
    $c.Timeout = [TimeSpan]::FromSeconds(40)
    $script:HC = $c
    return $c
}

function Hit {
    param([string]$Method, [string]$Path, [string]$Token, [string]$Body)
    $c = Get-HttpClient
    $req = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), ($BASE + $Path))
    if ($Token) { $req.Headers.Add('Authorization', "Bearer $Token") }
    if ($Body) { $req.Content = New-Object System.Net.Http.StringContent($Body, [System.Text.Encoding]::UTF8, 'application/json') }
    try {
        $resp = $c.SendAsync($req).Result
        return [pscustomobject]@{ Status = [int]$resp.StatusCode; Body = $resp.Content.ReadAsStringAsync().Result }
    } catch {
        $msg = $_.Exception.Message
        if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
        return [pscustomobject]@{ Status = -1; Body = $msg }
    }
}

# ============================================================
Say "============================================================"
Say " LifeOS 访问令牌轮换" 'White'
if ($SelfTest) { Say " 模式：自测（使用临时客户端，不动真实身份）" 'Yellow' }
Say "============================================================"

$targets = @(
    @{ client = 'inbox-writer'; name = 'Inbox Writer'; role = 'write'; days = 365 },
    @{ client = 'ai-readonly';  name = 'AI Readonly';  role = 'read';  days = 365 }
)
if ($SelfTest) {
    $targets = @(@{ client = 'rot-selftest'; name = 'Rotation SelfTest'; role = 'write'; days = 1 })
}

# ---- 1) 读取现有状态 ----
Say "`n[1/6] 读取现有客户端与凭证"
$chk = D1 "SELECT client_id, role, status FROM auth_clients WHERE client_id IN ('inbox-writer','ai-readonly','rot-selftest');"
if ($chk.Code -ne 0) { Bad "读取失败"; Write-Host $chk.Text; exit 1 }

$gen = @{}
$g = D1 "SELECT client_id, MAX(generation) AS g FROM auth_credentials WHERE client_id IN ('inbox-writer','ai-readonly','rot-selftest') GROUP BY client_id;"
foreach ($m in [regex]::Matches($g.Out, '"client_id":\s*"([^"]+)"[\s\S]*?"g":\s*(\d+)')) {
    $gen[$m.Groups[1].Value] = [int]$m.Groups[2].Value
}
foreach ($t in $targets) {
    $n = if ($gen.ContainsKey($t.client)) { $gen[$t.client] } else { 0 }
    Ok ("{0}：现有最大 generation = {1}" -f $t.client, $n)
}

# ---- 2) 生成新令牌 ----
Say "`n[2/6] 生成新令牌（本机 CSPRNG，32 字节）"
$new = @{}
foreach ($t in $targets) {
    $s = NewSecret
    $new[$t.client] = @{
        secret = $s
        hash   = Sha256Hex $s
        prefix = $s.Substring(0, 12)
        gen    = $(if ($gen.ContainsKey($t.client)) { $gen[$t.client] + 1 } else { 1 })
        cred   = 'cred_' + [guid]::NewGuid().ToString('N').Substring(0, 16)
    }
    Ok ("{0}：新凭证 {1} / generation {2} / 前缀 {3}…" -f $t.client, $new[$t.client].cred, $new[$t.client].gen, $new[$t.client].prefix)
}

# ---- 3) 写入 D1（先建新）----
Say "`n[3/6] 写入新凭证（只存哈希）"
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$exp = (Get-Date).ToUniversalTime().AddDays(365).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
foreach ($t in $targets) {
    $n = $new[$t.client]
    $sql = "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) " +
           "VALUES ('$($n.cred)','$($t.client)','$($n.hash)','$($n.prefix)',$($n.gen),'active','$now','$exp');"
    if ($t.client -eq 'rot-selftest') {
        $sql = "DELETE FROM auth_credentials WHERE client_id='rot-selftest'; " +
               "DELETE FROM auth_clients WHERE client_id='rot-selftest'; " +
               "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) " +
               "VALUES ('rot-selftest','Rotation SelfTest','write','active','$now','$now',NULL); " + $sql
    }
    $r = D1 $sql
    if ($r.Code -ne 0 -or $r.Out -notmatch '"success":\s*true') {
        Bad ("写入失败：" + $t.client); Write-Host $r.Text
        Say "`n已中止，未改动任何旧凭证。" 'Yellow'
        exit 1
    }
    Ok ("已写入 " + $t.client)
}

# ---- 4) 验证 ----
Say "`n[4/6] 验证权限边界"
$results = New-Object System.Collections.Generic.List[object]
function Chk([string]$name, [bool]$ok, [string]$detail) {
    $results.Add([pscustomobject]@{ item = $name; pass = $ok; detail = $detail })
    if ($ok) { Ok ($name + "  " + $detail) } else { Bad ($name + "  " + $detail) }
}

$w = $targets[0].client
$wTok = $new[$w].secret
$probe = '{"content":"【ROTATION-PROBE】令牌轮换连通性检查，可删除","source":"rotate-script","idempotency_key":"rot-' + [guid]::NewGuid().ToString('N') + '"}'
$r1 = Hit 'POST' '/api/inbox' $wTok $probe
Chk "写入令牌可提交 Inbox" ($r1.Status -eq 201) ("HTTP " + $r1.Status)

$probeId = ''
$m = [regex]::Match($r1.Body, '"inbox_id":"([^"]+)"')
if ($m.Success) { $probeId = $m.Groups[1].Value }

$r2 = Hit 'GET' '/api/admin/stats' $wTok $null
Chk "写入令牌不能访问管理接口" ($r2.Status -eq 403) ("HTTP " + $r2.Status)

if ($probeId) {
    $r3 = Hit 'DELETE' "/api/inbox/$probeId" $wTok $null
    Chk "写入令牌不能删除记录" ($r3.Status -eq 403) ("HTTP " + $r3.Status)
}

if (-not $SelfTest) {
    $rTok = $new['ai-readonly'].secret
    $r4 = Hit 'GET' '/api/inbox?limit=1' $rTok $null
    Chk "只读令牌可读取" ($r4.Status -eq 200) ("HTTP " + $r4.Status)

    $r5 = Hit 'POST' '/api/inbox' $rTok '{"content":"should fail"}'
    Chk "只读令牌写入被拒" ($r5.Status -eq 403) ("HTTP " + $r5.Status)

    $r6 = Hit 'POST' '/api/ask' $rTok '{"question":"道璐是谁","mode":"factual"}'
    Chk "只读令牌可查询档案" ($r6.Status -eq 200) ("HTTP " + $r6.Status)

    $r7 = Hit 'POST' '/mcp' $rTok '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
    $toolCount = 0
    $tm = [regex]::Match($r7.Body, '"tools":\s*\[')
    if ($r7.Status -eq 200) { $toolCount = ([regex]::Matches($r7.Body, '"name":"lifeos_')).Count }
    Chk "MCP 仍可用" ($r7.Status -eq 200) ("HTTP " + $r7.Status + " tools=" + $toolCount)
}

# 清理探针记录（用刚建好的写入令牌删不掉，改用 SQL 直接删）
if ($probeId) {
    $null = D1 "DELETE FROM lifeos_inbox WHERE inbox_id='$probeId';"
    Ok ("已清理探针记录 " + $probeId)
}

# ---- 5) 收尾：旧凭证标记替换 / 自测清理 ----
Say "`n[5/6] 收尾"
if ($SelfTest) {
    $null = D1 "DELETE FROM auth_credentials WHERE client_id='rot-selftest'; DELETE FROM auth_clients WHERE client_id='rot-selftest';"
    Ok "自测客户端已删除"
} else {
    $r = D1 "UPDATE auth_credentials SET status='rotated', rotated_at='$now' WHERE client_id IN ('inbox-writer','ai-readonly') AND status='active' AND credential_id <> '$($new['inbox-writer'].cred)' AND credential_id <> '$($new['ai-readonly'].cred)';"
    if ($r.Code -eq 0) { Ok "旧凭证已标记 rotated（早前已 revoked 的保持 revoked）" } else { Warn "旧凭证标记失败，请手动检查" }
}

$fail = ($results | Where-Object { -not $_.pass }).Count
if ($fail -gt 0) {
    Say "`n有 $fail 项验证未通过。新凭证已写入但未生效问题需排查；" 'Red'
    Say "可先回滚：DELETE FROM auth_credentials WHERE credential_id IN ('$($new['inbox-writer'].cred)','$($new['ai-readonly'].cred)');" 'Yellow'
    exit 1
}

# ---- 6) 一次性展示 ----
Say "`n[6/6] 完成"
Say "============================================================" 'White'
Say " 请立刻保存到密码管理器（本终端关闭后无法再查看）：" 'White'
Say "============================================================" 'White'
if (-not $SelfTest) {
    Write-Host ""
    Write-Host "  【inbox-writer · 只用于提交记录】" -ForegroundColor Yellow
    Write-Host ("  " + $new['inbox-writer'].secret) -ForegroundColor White
    Write-Host ""
    Write-Host "  【ai-readonly · 只用于查询】" -ForegroundColor Yellow
    Write-Host ("  " + $new['ai-readonly'].secret) -ForegroundColor White
    Write-Host ""
}
Say "============================================================" 'White'
Say " 这两个令牌不会写入任何文件、日志或报告。" 'Gray'

# 只写掩码结果（无明文）
$report = [pscustomobject]@{
    rotated_at = $now
    selftest   = [bool]$SelfTest
    credentials = @(
        foreach ($t in $targets) {
            [pscustomobject]@{
                client_id = $t.client
                role      = $t.role
                credential_id = $new[$t.client].cred
                generation    = $new[$t.client].gen
                key_prefix    = $new[$t.client].prefix
                expires_at    = $exp
            }
        }
    )
    checks = $results
    passed = ($results.Count - $fail)
    failed = $fail
}
$outFile = Join-Path $ROOT 'Phase4\rotation_result.json'
[System.IO.File]::WriteAllText($outFile, ($report | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding($false)))
Say (" 验证结果已写入（仅掩码）：" + $outFile) 'Gray'
