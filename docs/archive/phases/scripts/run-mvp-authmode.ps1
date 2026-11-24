# MVP 专项：生产环境 AUTH_MODE 强制 d1 验证
# 用法：run-mvp-authmode.ps1 -Phase local   （本地配置，应回退 static）
#       run-mvp-authmode.ps1 -Phase prod    （生产配置且 AUTH_MODE 缺失，应强制 d1）
param([string]$Phase = 'local')

. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$ROOT = $PSScriptRoot
$BIN  = Join-Path $ROOT 'node_modules\wrangler\bin\wrangler.js'

function Check([string]$n, $ok, [string]$d = '') { V($n, [bool]$ok, $d) }
function Sha256Hex([string]$s) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $h = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s))
    return (($h | ForEach-Object { $_.ToString('x2') }) -join '')
}
function NewSecret {
    $b = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($b); $rng.Dispose()
    return 'lc_' + [Convert]::ToBase64String($b).Replace('+', '-').Replace('/', '_').TrimEnd('=')
}
function D1([string]$sql) { return (& node $BIN d1 execute lifeos-cloud-test-db --local "--command=$sql" 2>$null | Out-String) }

$R = $script:TOK_READ
$A = $script:TOK_ADMIN

if ($Phase -eq 'local') {
    Start-Suite 'MVP 认证模式 · 本地（应 static）'

    $h = Api 'GET' '/health' $null
    Show-Api $h 'L /health'
    $hj = J $h.Content
    Check 'L1 /health 返回 200' ($h.Status -eq 200 -and $hj.status -eq 'ok') ("HTTP " + $h.Status)
    Check 'L2 本地环境生效模式为 static' ($hj.auth_mode -eq 'static') ("auth_mode=" + $hj.auth_mode)
    Check 'L3 环境标识为 local' ($hj.environment -eq 'local') ("environment=" + $hj.environment)

    $w = Api 'GET' '/api/whoami' $A
    $wj = J $w.Content
    Check 'L4 静态 Token 在本地仍可用' (($w.Status -eq 200) -and ($wj.role -eq 'admin')) ("HTTP " + $w.Status + " role=" + $wj.role)
}
else {
    Start-Suite 'MVP 认证模式 · 生产（AUTH_MODE 缺失应强制 d1）'

    # 播种一个已知凭证，证明 d1 路径在生产模式下真实可用（不只是"全部拒绝"）
    $sec = NewSecret
    $hsh = Sha256Hex $sec
    $now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $null = D1 ("DELETE FROM auth_credentials WHERE client_id='mvp-prodcheck'; DELETE FROM auth_clients WHERE client_id='mvp-prodcheck'; " +
                "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('mvp-prodcheck','MVP prod check','admin','active','$now','$now',NULL); " +
                "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_mvpprod01','mvp-prodcheck','$hsh','$($sec.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');")

    $h = Api 'GET' '/health' $null
    Show-Api $h 'P /health'
    $hj = J $h.Content
    Check 'P1 /health 返回 200' ($h.Status -eq 200 -and $hj.status -eq 'ok') ("HTTP " + $h.Status)
    Check 'P2 环境标识为 production' ($hj.environment -eq 'production') ("environment=" + $hj.environment)
    Check 'P3 AUTH_MODE 缺失时仍强制 d1' ($hj.auth_mode -eq 'd1') ("auth_mode=" + $hj.auth_mode)

    $sa = Api 'GET' '/api/whoami' $A
    $saj = J $sa.Content
    Show-Api $sa 'P 静态 admin Token（应被忽略）'
    Check 'P4 静态 Token 在生产环境被拒绝' (($sa.Status -eq 401) -and ($saj.error -eq 'invalid_token')) ("HTTP " + $sa.Status + " err=" + $saj.error)

    $sr = Api 'GET' '/api/test-people' $R
    Check 'P5 静态 read Token 同样被拒绝' ($sr.Status -eq 401) ("HTTP " + $sr.Status)

    $nt = Api 'GET' '/api/test-people' $null
    Check 'P6 无凭证 401 missing_token' ($nt.Status -eq 401) ("HTTP " + $nt.Status)

    $dw = Api 'GET' '/api/whoami' $sec
    $dwj = J $dw.Content
    Show-Api $dw 'P d1 凭证（应成功）'
    Check 'P7 d1 凭证在生产环境认证成功' (($dw.Status -eq 200) -and ($dwj.client_id -eq 'mvp-prodcheck')) ("HTTP " + $dw.Status + " client=" + $dwj.client_id)
    Check 'P8 whoami 报告的生效模式为 d1' ($dwj.auth_mode -eq 'd1') ("auth_mode=" + $dwj.auth_mode)

    $th = Api 'POST' '/api/debug/throw' $sec '{}'
    Check 'P9 生产环境故障注入被强制关闭' (($th.Status -eq 400) -and ($th.Content -match 'fault_injection_disabled')) ("HTTP " + $th.Status)

    $null = D1 "DELETE FROM auth_credentials WHERE client_id='mvp-prodcheck'; DELETE FROM auth_clients WHERE client_id='mvp-prodcheck';"
}

$summary = Finish-Suite ('phase3b-log-authmode-' + $Phase)
