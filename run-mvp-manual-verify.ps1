# 验证《Cloud_MVP首次启动操作手册》第 8 步的验收命令是否可执行
# 前提：Worker 以 AUTH_MODE=d1 运行，且已播种 admin 凭证（本脚本自行播种）
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$BIN = Join-Path $env:TEMP 'LifeOS-Cloud-Test\node_modules\wrangler\bin\wrangler.js'
$BIN = Join-Path ($PSScriptRoot) 'node_modules\wrangler\bin\wrangler.js'
function Check([string]$n, $ok, [string]$d = '') { V($n, [bool]$ok, $d) }
function Sha256Hex([string]$s) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    return (((($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('x2') }))) -join '')
}

Start-Suite 'MVP 手册第 8 步命令可执行性验证'

# ---- 播种 admin（模拟手册第 7 步）----
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$b = New-Object byte[] 32
$rng.GetBytes($b); $rng.Dispose()
$secret = 'lc_' + [Convert]::ToBase64String($b).Replace('+','-').Replace('/','_').TrimEnd('=')
$hash = Sha256Hex $secret
$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
$sql = "DELETE FROM auth_credentials WHERE client_id IN ('admin-console','ai-readonly'); DELETE FROM auth_clients WHERE client_id IN ('admin-console','ai-readonly'); " +
       "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('admin-console','Admin Console','admin','active','$now','$now',NULL); " +
       "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_admin0001','admin-console','$hash','$($secret.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');"
$null = & node $BIN d1 execute lifeos-cloud-test-db --local "--command=$sql" 2>$null
L 'admin 已播种（明文仅内存）'

$base = 'http://127.0.0.1:8787'

# ---- 8.1 未授权 ----
Note '8.1 未授权请求'
try { $null = Invoke-WebRequest "$base/api/test-people" -UseBasicParsing -TimeoutSec 15; $c = 200 }
catch { $c = [int]$_.Exception.Response.StatusCode }
Check '8.1 未授权返回 401' ($c -eq 401) ("HTTP " + $c)

$h = @{ Authorization = "Bearer $secret" }

# ---- 8.2 REST 写入 ----
Note '8.2 REST 写入'
$body = '{"id":"mvp-check-001","name":"云端冒烟记录","note":"仅用于 MVP 验收，虚构内容"}'
$w = Invoke-RestMethod "$base/api/records" -Method Post -Headers $h -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body)) -TimeoutSec 20
L ('create: ' + ($w | ConvertTo-Json -Compress -Depth 4).Substring(0,[Math]::Min(400,($w | ConvertTo-Json -Compress -Depth 4).Length)))
$steps = @($w.steps | Where-Object { $_.ok -eq $true }).Count
Check '8.2 创建成功且三存储均 ok' (($w.created -eq $true) -and ($steps -eq 3)) ("created=" + $w.created + " ok_steps=" + $steps)

# ---- 8.3 REST 读取 + 一致性 ----
Note '8.3 REST 读取'
$r = Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $h -TimeoutSec 20
Check '8.3 读取成功且三存储一致' (($r.present.d1 -and $r.present.kv -and $r.present.r2) -and ($r.comparison.all_three_equal -eq $true)) ("all_three_equal=" + $r.comparison.all_three_equal)

# ---- 8.4 MCP initialize ----
Note '8.4 MCP initialize'
$mcpBody = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"manual-check","version":"1"}}}'
$i = Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $mcpBody -TimeoutSec 20
Check '8.4 initialize 返回协议版本' ($i.result.protocolVersion -eq '2025-11-25') ("pv=" + $i.result.protocolVersion)

# ---- 8.5 tools/list ----
Note '8.5 MCP tools/list'
$listBody = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$t = Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $listBody -TimeoutSec 20
$names = @($t.result.tools.name)
L ('tools: ' + ($names -join ', '))
Check '8.5 返回 4 个 lifeos_ 工具' (($names.Count -eq 4) -and ($names -contains 'lifeos_health')) ("count=" + $names.Count)

# ---- 8.6 tools/call ----
Note '8.6 MCP tools/call'
$callBody = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_health","arguments":{}}}'
$cl = Invoke-RestMethod "$base/mcp" -Method Post -Headers $h -ContentType 'application/json' -Body $callBody -TimeoutSec 20
$txt = $cl.result.content[0].text
L ('tool text: ' + ($txt -replace "`n", ' '))
Check '8.6 tools/call 成功且三存储可用' (($cl.result.isError -eq $false) -and ($txt -match '"d1": true') -and ($txt -match '"r2": true')) ("isError=" + $cl.result.isError)

# ---- 8.7 只读客户端 ----
Note '8.7 创建只读客户端'
$aiBody = '{"client_id":"ai-readonly","name":"AI Readonly","role":"read","expires_days":90}'
$ai = Invoke-RestMethod "$base/api/admin/clients" -Method Post -Headers $h -ContentType 'application/json' -Body $aiBody -TimeoutSec 20
$hAI = @{ Authorization = "Bearer $($ai.secret)" }
Check '8.7a 只读客户端创建成功' ($ai.client_id -eq 'ai-readonly' -and $ai.secret -like 'lc_*') ("client=" + $ai.client_id)

$rr = Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI -TimeoutSec 20
Check '8.7b 只读客户端可读' ($rr.id -eq 'mvp-check-001') 'read ok'

try { $null = Invoke-RestMethod "$base/api/records" -Method Post -Headers $hAI -ContentType 'application/json' -Body '{"id":"x","name":"x"}' -TimeoutSec 20; $wc = 200 }
catch { $wc = [int]$_.Exception.Response.StatusCode }
Check '8.7c 只读客户端写入被拒 403' ($wc -eq 403) ("HTTP " + $wc)

# ---- 8.8 吊销 ----
Note '8.8 吊销只读客户端'
$del = Invoke-RestMethod "$base/api/admin/clients/ai-readonly" -Method Delete -Headers $h -TimeoutSec 20
Check '8.8a 吊销返回成功' ($del.revoked -eq $true) ("revoked=" + $del.revoked)
try { $null = Invoke-RestMethod "$base/api/records/mvp-check-001" -Headers $hAI -TimeoutSec 20; $ac = 200 }
catch { $ac = [int]$_.Exception.Response.StatusCode }
Check '8.8b 吊销后旧凭证立即 401' ($ac -eq 401) ("HTTP " + $ac)

# ---- 清理 ----
$null = Invoke-RestMethod "$base/api/records/mvp-check-001" -Method Delete -Headers $h -TimeoutSec 20
$null = & node $BIN d1 execute lifeos-cloud-test-db --local "--command=DELETE FROM auth_credentials WHERE client_id IN ('admin-console','ai-readonly'); DELETE FROM auth_clients WHERE client_id IN ('admin-console','ai-readonly');" 2>$null

$summary = Finish-Suite 'phase3b-log-manual-verify'
