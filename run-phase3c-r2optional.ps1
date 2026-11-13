# Phase 3C 专项：R2 可选化 focused 测试
#
# 用法：
#   run-phase3c-r2optional.ps1 -Phase withR2   （wrangler.jsonc，有 R2 绑定，回归）
#   run-phase3c-r2optional.ps1 -Phase noR2     （wrangler.nor2.jsonc，无 R2 绑定）
#
# 前置：对应配置的 wrangler dev 已在 8787 / 8788 启动。
param(
    [string]$Phase   = 'withR2',
    [string]$BaseUrl = 'http://127.0.0.1:8787',
    [string]$Config  = 'wrangler.jsonc'
)

. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

# 注意：PowerShell 变量名不区分大小写，phase2e-lib.ps1 里的 $script:BASE
# 与名为 $Base 的参数是同一个变量，会被库覆盖。因此参数必须叫 BaseUrl。
$script:BASE = $BaseUrl
$ROOT = $PSScriptRoot
$BIN  = Join-Path $ROOT 'node_modules\wrangler\bin\wrangler.js'
$CFG  = Join-Path $ROOT $Config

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

function D1([string]$sql) {
    return (& node $BIN d1 execute lifeos-cloud-test-db --local -c $CFG "--command=$sql" 2>&1 | Out-String)
}

$stamp = Get-Date -Format 'HHmmss'
$recId = "p3c-rec-$Phase-$stamp"

if ($Phase -eq 'withR2') {
    Start-Suite 'Phase 3C · R2 存在（回归：D1+KV+R2 行为不变）'

    $A = $script:TOK_ADMIN

    $h = Api 'GET' '/health' $null
    Show-Api $h 'health'
    $hj = J $h.Content
    Check 'W1 /health 200' ($h.Status -eq 200 -and $hj.status -eq 'ok') ("HTTP " + $h.Status)
    Check 'W2 stores.d1=true' ($hj.stores.d1 -eq $true) ("d1=" + $hj.stores.d1)
    Check 'W3 stores.kv=true' ($hj.stores.kv -eq $true) ("kv=" + $hj.stores.kv)
    Check 'W4 stores.r2=true（有绑定）' ($hj.stores.r2 -eq $true) ("r2=" + $hj.stores.r2)
    Check 'W5 r2_status=available' ($hj.r2_status -eq 'available') ("r2_status=" + $hj.r2_status)

    $body = '{"id":"' + $recId + '","name":"R2 存在回归","note":"三存储应全部写入"}'
    $cr = Api 'POST' '/api/records' $A $body
    $cj = J $cr.Content
    $okSteps = 0; if ($cj) { $okSteps = @($cj.steps | Where-Object { $_.ok -eq $true }).Count }
    Check 'W6 创建记录 201 且三步全 ok' (($cr.Status -eq 201) -and ($okSteps -eq 3)) ("HTTP " + $cr.Status + " ok_steps=" + $okSteps)

    $rd = Api 'GET' ("/api/records/" + $recId) $A
    $rj = J $rd.Content
    Check 'W7 读取记录 D1/KV/R2 均存在' ($rd.Status -eq 200 -and $rj.present.d1 -and $rj.present.kv -and $rj.present.r2) ("HTTP " + $rd.Status)
    Check 'W8 all_three_equal=true' ($rj.comparison.all_three_equal -eq $true) ("all_three_equal=" + $rj.comparison.all_three_equal)

    $upBody = '{"name":"R2 存在回归","note":"已更新"}'
    $up = Api 'PUT' ("/api/records/" + $recId) $A $upBody
    $uj = J $up.Content
    Check 'W9 更新 200 且仍三存储一致' (($up.Status -eq 200) -and ($uj.comparison.all_three_equal -eq $true)) ("HTTP " + $up.Status)

    $mi = Api 'POST' '/mcp' $A '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"p3c","version":"1"}}}'
    $mij = J $mi.Content
    Check 'W10 MCP initialize' ($mij.result.protocolVersion -eq '2025-11-25') ("pv=" + $mij.result.protocolVersion)

    $ml = Api 'POST' '/mcp' $A '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
    $mlj = J $ml.Content
    Check 'W11 MCP tools/list = 4' (@($mlj.result.tools).Count -eq 4) ("count=" + @($mlj.result.tools).Count)

    $mc = Api 'POST' '/mcp' $A ('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_get_test_record","arguments":{"id":"' + $recId + '"}}}')
    $mcj = J $mc.Content
    Check 'W12 MCP tools/call 读取成功' ($mcj.result.isError -eq $false) ("isError=" + $mcj.result.isError)

    $na = Api 'GET' '/api/records' $null
    Check 'W13 无凭证 401' ($na.Status -eq 401) ("HTTP " + $na.Status)

    $null = Api 'DELETE' ("/api/records/" + $recId) $A
}
else {
    Start-Suite 'Phase 3C · 无 R2（D1+KV 核心必须独立可用）'

    # d1 认证模式：播种一个 admin 客户端（本地虚构）
    $sec = NewSecret
    $hsh = Sha256Hex $sec
    $now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $null = D1 ("DELETE FROM auth_credentials WHERE client_id='p3c-admin'; DELETE FROM auth_clients WHERE client_id='p3c-admin'; " +
                "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('p3c-admin','P3C admin','admin','active','$now','$now',NULL); " +
                "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_p3cadmin1','p3c-admin','$hsh','$($sec.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');")
    $A = $sec

    # A. 启动 / health
    $h = Api 'GET' '/health' $null
    Show-Api $h 'health（无 R2）'
    $hj = J $h.Content
    Check 'N1 /health 200（R2 缺失不影响启动）' ($h.Status -eq 200 -and $hj.status -eq 'ok') ("HTTP " + $h.Status)
    Check 'N2 auth_mode=d1' ($hj.auth_mode -eq 'd1') ("auth_mode=" + $hj.auth_mode)
    Check 'N3 stores.d1=true' ($hj.stores.d1 -eq $true) ("d1=" + $hj.stores.d1)
    Check 'N4 stores.kv=true' ($hj.stores.kv -eq $true) ("kv=" + $hj.stores.kv)
    Check 'N5 stores.r2=false（如实上报）' ($hj.stores.r2 -eq $false) ("r2=" + $hj.stores.r2)
    Check 'N6 r2_status=unavailable_optional' ($hj.r2_status -eq 'unavailable_optional') ("r2_status=" + $hj.r2_status)

    # B. record create
    $body = '{"id":"' + $recId + '","name":"无 R2 创建","note":"D1 为权威，KV 为缓存"}'
    $cr = Api 'POST' '/api/records' $A $body
    $cj = J $cr.Content
    Show-Api $cr 'create（无 R2）'
    $d1ok = $false; $kvok = $false; $r2skip = $false
    if ($cj) {
        $d1ok = @($cj.steps | Where-Object { $_.store -eq 'd1' -and $_.ok -eq $true }).Count -eq 1
        $kvok = @($cj.steps | Where-Object { $_.store -eq 'kv' -and $_.ok -eq $true }).Count -eq 1
        $r2skip = @($cj.steps | Where-Object { $_.store -eq 'r2' -and $_.skipped -eq $true }).Count -eq 1
    }
    Check 'N7 创建 201（D1+KV 成功）' (($cr.Status -eq 201) -and $d1ok -and $kvok) ("HTTP " + $cr.Status + " d1=" + $d1ok + " kv=" + $kvok)
    Check 'N8 R2 步骤标记为 skipped' $r2skip ("r2=" + $cj.r2)

    # C. record read
    $rd = Api 'GET' ("/api/records/" + $recId) $A
    $rj = J $rd.Content
    Show-Api $rd 'read（无 R2）'
    Check 'N9 读取 200 且 D1/KV 存在' ($rd.Status -eq 200 -and $rj.present.d1 -and $rj.present.kv) ("HTTP " + $rd.Status)
    Check 'N10 present.r2=false' ($rj.present.r2 -eq $false) ("present.r2=" + $rj.present.r2)
    Check 'N11 all_active_equal=true（D1=KV）' ($rj.comparison.all_active_equal -eq $true) ("all_active_equal=" + $rj.comparison.all_active_equal)

    # D. record update
    $upBody = '{"name":"无 R2 创建","note":"已更新：R2 缺失不影响写入"}'
    $up = Api 'PUT' ("/api/records/" + $recId) $A $upBody
    $uj = J $up.Content
    Show-Api $up 'update（无 R2）'
    Check 'N12 更新 200' ($up.Status -eq 200) ("HTTP " + $up.Status)
    $rd2 = J (Api 'GET' ("/api/records/" + $recId) $A).Content
    Check 'N13 更新已生效（D1）' ($rd2.records.d1.note -match '已更新') ("note=" + $rd2.records.d1.note)

    # E. MCP
    $mi = Api 'POST' '/mcp' $A '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"p3c","version":"1"}}}'
    $mij = J $mi.Content
    Check 'N14 MCP initialize' ($mij.result.protocolVersion -eq '2025-11-25') ("pv=" + $mij.result.protocolVersion)

    $ml = Api 'POST' '/mcp' $A '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
    $mlj = J $ml.Content
    Check 'N15 MCP tools/list = 4' (@($mlj.result.tools).Count -eq 4) ("count=" + @($mlj.result.tools).Count)

    $mc = Api 'POST' '/mcp' $A ('{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_get_test_record","arguments":{"id":"' + $recId + '"}}}')
    $mcj = J $mc.Content
    Check 'N16 MCP tools/call 读取成功' ($mcj.result.isError -eq $false) ("isError=" + $mcj.result.isError)

    $mh = Api 'POST' '/mcp' $A '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"lifeos_health","arguments":{}}}'
    $mhj = J $mh.Content
    $mhPayload = $null
    if ($mhj -and $mhj.result -and $mhj.result.content) {
        try { $mhPayload = $mhj.result.content[0].text | ConvertFrom-Json } catch { }
    }
    Check 'N17 MCP lifeos_health 如实报 r2=false' ($mhPayload -and $mhPayload.stores.r2 -eq $false) ("r2=" + $mhPayload.stores.r2)

    # F. 认证 / 权限 / 吊销 / 轮换
    $w = Api 'GET' '/api/whoami' $A
    $wj = J $w.Content
    Check 'N18 d1 凭证认证成功' ($w.Status -eq 200 -and $wj.client_id -eq 'p3c-admin') ("HTTP " + $w.Status + " client=" + $wj.client_id)

    $na = Api 'GET' '/api/records' $null
    Check 'N19 无凭证 401' ($na.Status -eq 401) ("HTTP " + $na.Status)

    $mk = Api 'POST' '/api/admin/clients' $A '{"client_id":"p3c-ai","name":"P3C AI","role":"read","expires_days":1}'
    $mkj = J $mk.Content
    Check 'N20 创建只读客户端' ($mk.Status -eq 201 -and $mkj.client_id -eq 'p3c-ai') ("HTTP " + $mk.Status)

    $aiTok = $mkj.secret
    $aiRead = Api 'GET' ("/api/records/" + $recId) $aiTok
    Check 'N21 只读可读 200' ($aiRead.Status -eq 200) ("HTTP " + $aiRead.Status)
    $aiWrite = Api 'POST' '/api/records' $aiTok '{"id":"p3c-should-fail","name":"x"}'
    Check 'N22 只读写入 403' ($aiWrite.Status -eq 403) ("HTTP " + $aiWrite.Status)

    $rot = Api 'POST' '/api/admin/clients/p3c-ai/rotate' $A '{"expires_days":1}'
    $rotj = J $rot.Content
    $old = Api 'GET' ("/api/records/" + $recId) $aiTok
    $new = Api 'GET' ("/api/records/" + $recId) $rotj.secret
    Check 'N23 rotate 生效（旧 401 / 新 200）' (($rot.Status -eq 200) -and ($old.Status -eq 401) -and ($new.Status -eq 200)) ("rot=" + $rot.Status + " old=" + $old.Status + " new=" + $new.Status)

    $rv = Api 'DELETE' '/api/admin/clients/p3c-ai' $A
    $after = Api 'GET' ("/api/records/" + $recId) $rotj.secret
    Check 'N24 revoke 生效（401）' (($rv.Status -eq 200) -and ($after.Status -eq 401)) ("revoke=" + $rv.Status + " after=" + $after.Status)

    # G. R2 专属能力必须明确拒绝，而不是 500 / 伪造
    $r2p = Api 'GET' '/api/r2/phase2d/probe.bin' $A
    Show-Api $r2p '/api/r2/...（无 R2）'
    Check 'N25 R2 路由返回 503 r2_unavailable' (($r2p.Status -eq 503) -and ($r2p.Content -match 'r2_unavailable')) ("HTTP " + $r2p.Status)

    # H. 一致性端点
    $cons = Api 'GET' ("/api/records/" + $recId + '/consistency') $A
    $consj = J $cons.Content
    Check 'N26 consistency 返回 r2_optional=true' ($cons.Status -eq 200 -and $consj.r2_optional -eq $true) ("HTTP " + $cons.Status + " r2_optional=" + $consj.r2_optional)

    $null = Api 'DELETE' ("/api/records/" + $recId) $A
    $null = D1 "DELETE FROM auth_credentials WHERE client_id='p3c-admin'; DELETE FROM auth_clients WHERE client_id='p3c-admin';"
}

$summary = Finish-Suite ('phase3c-log-r2optional-' + $Phase)
