# Phase 3B / P1 认证升级专项测试
# 运行前提：Worker 已以 AUTH_MODE=d1 启动在 127.0.0.1:8787
# 本脚本自行播种虚构凭证（明文 secret 只在内存中，不落盘、不入库）

. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$ROOT = $PSScriptRoot
$BIN  = Join-Path $ROOT 'node_modules\wrangler\bin\wrangler.js'

Start-Suite 'Phase 3B P1 认证专项'

function Check([string]$n, $ok, [string]$d = '') { V($n, [bool]$ok, $d) }

# ---------------------------------------------------------------- 工具

function Sha256Hex([string]$s) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $h = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s))
    return (($h | ForEach-Object { $_.ToString('x2') }) -join '')
}

function NewSecret {
    $b = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($b)
    $rng.Dispose()
    $b64 = [Convert]::ToBase64String($b).Replace('+', '-').Replace('/', '_').TrimEnd('=')
    return 'lct_' + $b64
}

function D1Exec([string]$sql) {
    $o = & node $BIN d1 execute lifeos-cloud-test-db --local "--command=$sql" 2>$null | Out-String
    return $o
}

function D1Rows([string]$sql) {
    $o = & node $BIN d1 execute lifeos-cloud-test-db --local "--command=$sql" 2>$null | Out-String
    return $o
}

# ---------------------------------------------------------------- 播种
Note '播种：虚构客户端（仅本地，明文 secret 不落盘）'

$secAdmin   = NewSecret
$secExpired = NewSecret
$secRevoked = NewSecret
$hAdmin   = Sha256Hex $secAdmin
$hExpired = Sha256Hex $secExpired
$hRevoked = Sha256Hex $secRevoked

$now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')

$seed = @(
    "DELETE FROM auth_credentials WHERE client_id IN ('p1-admin','p1-expired','p1-revoked','p1-alpha','p1-beta','p1-gamma','p1-delta');",
    "DELETE FROM auth_clients WHERE client_id IN ('p1-admin','p1-expired','p1-revoked','p1-alpha','p1-beta','p1-gamma','p1-delta');",
    "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('p1-admin','Bootstrap Admin','admin','active','$now','$now',NULL);",
    "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_boot0001','p1-admin','$hAdmin','$($secAdmin.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');",
    "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('p1-expired','Expired Client','read','active','$now','$now',NULL);",
    "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_exp00001','p1-expired','$hExpired','$($secExpired.Substring(0,12))',1,'active','$now','2020-01-01T00:00:00.000Z');",
    "INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at) VALUES ('p1-revoked','Revoked Client','read','revoked','$now','$now','$now');",
    "INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at) VALUES ('cred_rvk00001','p1-revoked','$hRevoked','$($secRevoked.Substring(0,12))',1,'active','$now','2099-01-01T00:00:00.000Z');"
) -join ' '

$null = D1Exec $seed
$seedChk = D1Rows "SELECT COUNT(*) AS c FROM auth_clients WHERE client_id LIKE 'p1-%';"
L ('seed check: ' + (($seedChk -split "`n" | Where-Object { $_ -match '"c"' }) -join ' '))
L ('admin secret prefix: ' + $secAdmin.Substring(0, 12) + '...  (完整值不写日志)')

# ---------------------------------------------------------------- P1 管理端身份
Note 'P1 管理端身份'

$w = Api 'GET' '/api/whoami' $secAdmin
Show-Api $w 'whoami (bootstrap admin)'
$wj = J $w.Content
Check 'P1 admin 认证成功且模式为 d1' (($w.Status -eq 200) -and ($wj.auth_mode -eq 'd1') -and ($wj.role -eq 'admin')) ("HTTP $($w.Status) mode=$($wj.auth_mode) role=$($wj.role)")
Check 'P1b 响应携带 client_id 与 credential_id' (($wj.client_id -eq 'p1-admin') -and ($wj.credential_id -eq 'cred_boot0001')) ("client=$($wj.client_id) cred=$($wj.credential_id)")

# ---------------------------------------------------------------- 创建两个客户端
Note '创建两个独立客户端'

$cA = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-alpha","name":"Client Alpha","role":"write","expires_days":30}'
Show-Api $cA 'create p1-alpha (write)'
$jA = J $cA.Content
$secAlpha = $jA.secret
Check 'P2 创建客户端 A（write）成功' (($cA.Status -eq 201) -and ($jA.client_id -eq 'p1-alpha')) ("HTTP $($cA.Status)")
Check 'P2b 返回的 secret 为 lc_ 前缀且长度合理' ($secAlpha -like 'lc_*' -and $secAlpha.Length -ge 40) ("len=" + $secAlpha.Length)

$cB = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-beta","name":"Client Beta","role":"read","expires_days":30}'
Show-Api $cB 'create p1-beta (read)'
$jB = J $cB.Content
$secBeta = $jB.secret
Check 'P3 创建客户端 B（read）成功' (($cB.Status -eq 201) -and ($jB.client_id -eq 'p1-beta')) ("HTTP $($cB.Status)")

Check 'P4 A 与 B 的 secret 互不相同' ($secAlpha -ne $secBeta) '两份独立凭证'

$dup = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-alpha","name":"dup","role":"read"}'
Check 'P5 重复 client_id 被拒绝 409' ($dup.Status -eq 409) ("HTTP $($dup.Status)")

$bad1 = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"BAD ID!","name":"x","role":"read"}'
Check 'P6 非法 client_id 被拒绝 400' ($bad1.Status -eq 400) ("HTTP $($bad1.Status)")

$bad2 = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-badrole","name":"x","role":"superuser"}'
Check 'P7 非法 role 被拒绝 400' ($bad2.Status -eq 400) ("HTTP $($bad2.Status)")

# ---------------------------------------------------------------- 双客户端认证
Note '两个客户端分别认证'

$wA = Api 'GET' '/api/whoami' $secAlpha
$wAj = J $wA.Content
Show-Api $wA 'whoami (alpha)'
Check 'P8 客户端 A 认证成功' (($wA.Status -eq 200) -and ($wAj.client_id -eq 'p1-alpha')) ("HTTP $($wA.Status) client=$($wAj.client_id)")

$wB = Api 'GET' '/api/whoami' $secBeta
$wBj = J $wB.Content
Show-Api $wB 'whoami (beta)'
Check 'P9 客户端 B 认证成功' (($wB.Status -eq 200) -and ($wBj.client_id -eq 'p1-beta')) ("HTTP $($wB.Status) client=$($wBj.client_id)")

Check 'P10 两客户端角色各自独立' (($wAj.role -eq 'write') -and ($wBj.role -eq 'read')) ("A=$($wAj.role) B=$($wBj.role)")

# ---------------------------------------------------------------- 身份冒用
Note '身份冒用尝试'

$spoof = Api -Method 'GET' -Path '/api/whoami' -Token $secAlpha -ExtraHeaders @{ 'X-Client-Id' = 'p1-beta'; 'X-Role' = 'admin' }
$spoofj = J $spoof.Content
Show-Api $spoof 'alpha token + 伪造 X-Client-Id / X-Role 头'
Check 'P11 伪造请求头无法冒用 B 身份' (($spoof.Status -eq 200) -and ($spoofj.client_id -eq 'p1-alpha')) ("client=$($spoofj.client_id)")
Check 'P12 伪造请求头无法提升角色' ($spoofj.role -eq 'write') ("role=$($spoofj.role)")

$spoofQ = Api 'GET' '/api/whoami?client_id=p1-beta&role=admin' $secAlpha
$spoofQj = J $spoofQ.Content
Check 'P13 URL 参数无法冒用身份' (($spoofQ.Status -eq 200) -and ($spoofQj.client_id -eq 'p1-alpha')) ("client=$($spoofQj.client_id)")

# ---------------------------------------------------------------- 权限矩阵
Note '权限：read 客户端不能写'

$bRead = Api 'GET' '/api/test-people' $secBeta
Check 'P14 read 客户端可读取' ($bRead.Status -eq 200) ("HTTP $($bRead.Status)")

$bWrite = Api 'POST' '/api/test-people' $secBeta '{"name":"越权写入","occupation":"x","note":"should fail"}'
Show-Api $bWrite 'beta (read) POST /api/test-people'
Check 'P15 read 客户端写入被拒绝 403' ($bWrite.Status -eq 403) ("HTTP $($bWrite.Status)")

$bDel = Api 'DELETE' '/api/test-people/1' $secBeta
Check 'P16 read 客户端删除被拒绝 403' ($bDel.Status -eq 403) ("HTTP $($bDel.Status)")

$bAdmin = Api 'GET' '/api/admin/stats' $secBeta
Check 'P17 read 客户端访问管理端点被拒绝 403' ($bAdmin.Status -eq 403) ("HTTP $($bAdmin.Status)")

$aAdmin = Api 'GET' '/api/admin/stats' $secAlpha
Check 'P18 write 客户端访问管理端点仍被拒绝 403' ($aAdmin.Status -eq 403) ("HTTP $($aAdmin.Status)")

$aWrite = Api 'POST' '/api/test-people' $secAlpha '{"name":"P1写入测试","occupation":"测试员","note":"alpha write ok"}'
Show-Api $aWrite 'alpha (write) POST /api/test-people'
Check 'P19 write 客户端可写入' ($aWrite.Status -eq 201) ("HTTP $($aWrite.Status)")
$newPersonId = (J $aWrite.Content).item.id
$cleanup = Api 'DELETE' ("/api/test-people/" + $newPersonId) $secAdmin
L ('cleanup delete id=' + $newPersonId + ' -> HTTP ' + $cleanup.Status)

# ---------------------------------------------------------------- 无效凭证
Note '无效 / 过期 / 已吊销凭证'

$noTok = Api 'GET' '/api/test-people' $null
$noTokj = J $noTok.Content
Check 'P20 无凭证被拒绝 401 missing_token' (($noTok.Status -eq 401) -and ($noTokj.error -eq 'missing_token')) ("HTTP $($noTok.Status) err=$($noTokj.error)")

$badTok = Api 'GET' '/api/test-people' 'lc_thisisnotarealtokenvalue000000000000000000'
$badTokj = J $badTok.Content
Check 'P21 无效凭证被拒绝 401 invalid_token' (($badTok.Status -eq 401) -and ($badTokj.error -eq 'invalid_token')) ("HTTP $($badTok.Status) err=$($badTokj.error)")

$expTok = Api 'GET' '/api/test-people' $secExpired
$expTokj = J $expTok.Content
Show-Api $expTok 'expired credential'
Check 'P22 过期凭证被拒绝 401 token_expired' (($expTok.Status -eq 401) -and ($expTokj.error -eq 'token_expired')) ("HTTP $($expTok.Status) err=$($expTokj.error)")

$rvkTok = Api 'GET' '/api/test-people' $secRevoked
$rvkTokj = J $rvkTok.Content
Show-Api $rvkTok 'revoked client credential'
Check 'P23 已吊销客户端凭证被拒绝 401 client_revoked' (($rvkTok.Status -eq 401) -and ($rvkTokj.error -eq 'client_revoked')) ("HTTP $($rvkTok.Status) err=$($rvkTokj.error)")

# ---------------------------------------------------------------- 吊销 A
Note '单独吊销客户端 A'

$self = Api 'DELETE' '/api/admin/clients/p1-admin' $secAdmin
Check 'P24 禁止自吊销（400）' ($self.Status -eq 400) ("HTTP $($self.Status)")

$rvkA = Api 'DELETE' '/api/admin/clients/p1-alpha' $secAdmin
Show-Api $rvkA 'revoke p1-alpha'
Check 'P25 吊销客户端 A 成功' ($rvkA.Status -eq 200) ("HTTP $($rvkA.Status)")

$afterA = Api 'GET' '/api/test-people' $secAlpha
$afterAj = J $afterA.Content
Show-Api $afterA 'alpha after revoke'
Check 'P26 A 吊销后立即失效（0 缓存窗口）' (($afterA.Status -eq 401) -and ($afterAj.error -eq 'client_revoked')) ("HTTP $($afterA.Status) err=$($afterAj.error)")

$afterB = Api 'GET' '/api/test-people' $secBeta
Check 'P27 B 不受 A 吊销影响' ($afterB.Status -eq 200) ("HTTP $($afterB.Status)")

$list = Api 'GET' '/api/admin/clients' $secAdmin
$listj = J $list.Content
$rowA = @($listj.items | Where-Object { $_.client_id -eq 'p1-alpha' })[0]
$rowB = @($listj.items | Where-Object { $_.client_id -eq 'p1-beta' })[0]
Check 'P28 客户端列表状态正确' (($rowA.status -eq 'revoked') -and ($rowB.status -eq 'active')) ("A=$($rowA.status) B=$($rowB.status)")
Check 'P29 列表不包含任何 secret 或 key_hash' (($list.Content -notmatch 'lc_[A-Za-z0-9_-]{20,}') -and ($list.Content -notmatch '"key_hash"')) '无敏感字段'

# ---------------------------------------------------------------- 轮换 B
Note '凭证轮换'

$rot = Api 'POST' '/api/admin/clients/p1-beta/rotate' $secAdmin '{"expires_days":60}'
Show-Api $rot 'rotate p1-beta'
$rotj = J $rot.Content
$secBetaNew = $rotj.secret
Check 'P30 轮换成功并返回新 secret' (($rot.Status -eq 200) -and ($secBetaNew -like 'lc_*') -and ($secBetaNew -ne $secBeta)) ("HTTP $($rot.Status)")

$oldB = Api 'GET' '/api/test-people' $secBeta
$oldBj = J $oldB.Content
Show-Api $oldB 'old beta credential after rotate'
Check 'P31 旧凭证轮换后立即失效' (($oldB.Status -eq 401) -and ($oldBj.error -eq 'credential_rotated')) ("HTTP $($oldB.Status) err=$($oldBj.error)")

$newB = Api 'GET' '/api/test-people' $secBetaNew
Check 'P32 新凭证立即可用' ($newB.Status -eq 200) ("HTTP $($newB.Status)")

$detail = Api 'GET' '/api/admin/clients/p1-beta' $secAdmin
$detailj = J $detail.Content
$gen = @($detailj.credentials | Sort-Object generation -Descending)[0].generation
Check 'P33 轮换后 generation 递增到 2' ($gen -eq 2) ("max generation=$gen")
Check 'P34 客户端详情不泄露 key_hash' (($detail.Content -notmatch '"key_hash"') -and ($detail.Content -notmatch 'lc_[A-Za-z0-9_-]{20,}')) '仅 key_prefix'

# ---------------------------------------------------------------- 单凭证吊销
Note '单凭证吊销（不影响客户端其他凭证）'

$gamma = Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-gamma","name":"Client Gamma","role":"read","expires_days":30}'
$secGamma = (J $gamma.Content).secret
$credGamma = (J $gamma.Content).credential_id
Check 'P35 创建 gamma 用于并发与单凭证吊销测试' ($gamma.Status -eq 201) ("HTTP $($gamma.Status)")

$rotG = Api 'POST' '/api/admin/clients/p1-gamma/rotate' $secAdmin '{"expires_days":30}'
$secGamma2 = (J $rotG.Content).secret
$credGamma2 = (J $rotG.Content).credential_id
Check 'P36 gamma 轮换产生第二代凭证' (($rotG.Status -eq 200) -and ($credGamma2 -ne $credGamma)) ("gen2=$credGamma2")

$revokeCred = Api 'DELETE' ("/api/admin/clients/p1-gamma/credentials/" + $credGamma2) $secAdmin
Show-Api $revokeCred 'revoke single credential'
Check 'P37 单凭证吊销成功' ($revokeCred.Status -eq 200) ("HTTP $($revokeCred.Status)")

$g2 = Api 'GET' '/api/test-people' $secGamma2
$g2j = J $g2.Content
Check 'P38 被吊销的单凭证失效' (($g2.Status -eq 401) -and ($g2j.error -eq 'credential_revoked')) ("HTTP $($g2.Status) err=$($g2j.error)")

# ---------------------------------------------------------------- 并发一致性
Note '并发认证状态一致性'

$secDelta = (J (Api 'POST' '/api/admin/clients' $secAdmin '{"client_id":"p1-delta","name":"Client Delta","role":"read","expires_days":30}').Content).secret

$par1 = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $secDelta -Count 10
$dist1 = Status-Distribution $par1.Results
L ("concurrent before revoke: " + $dist1 + "  elapsed=" + $par1.ElapsedMs + "ms")
$ok1 = @($par1.Results | Where-Object { $_.Status -eq 200 }).Count
Check 'P39 并发 10 请求认证全部成功' ($ok1 -eq 10) ("200=$ok1/10 dist=$dist1")

$null = Api 'DELETE' '/api/admin/clients/p1-delta' $secAdmin

$par2 = Concurrent-Requests -Method 'GET' -Path '/api/whoami' -Token $secDelta -Count 10
$dist2 = Status-Distribution $par2.Results
L ("concurrent after revoke: " + $dist2)
$ok2 = @($par2.Results | Where-Object { $_.Status -eq 401 }).Count
Check 'P40 吊销后并发 10 请求全部 401' ($ok2 -eq 10) ("401=$ok2/10 dist=$dist2")

# ---------------------------------------------------------------- 日志与存储
Note '凭证材料不落库、不落日志'

$logRows = D1Rows "SELECT token_mask, client_id, credential_id, result FROM test_auth_log ORDER BY id DESC LIMIT 200;"
$leakSecrets = 0
foreach ($s in @($secAdmin, $secAlpha, $secBeta, $secBetaNew, $secGamma, $secGamma2)) {
    if ($logRows.Contains($s)) { $leakSecrets++ }
}
Check 'P41 审计日志不含任何明文 secret' ($leakSecrets -eq 0) ("扫描 200 行，命中 $leakSecrets")
Check 'P42 审计日志记录了 client_id' ($logRows -match 'p1-alpha' -or $logRows -match 'p1-beta') '含客户端标识'

$dbDump = D1Rows "SELECT credential_id, client_id, key_hash, key_prefix, status FROM auth_credentials WHERE client_id LIKE 'p1-%';"
$dbLeak = 0
foreach ($s in @($secAdmin, $secAlpha, $secBeta, $secBetaNew, $secGamma, $secGamma2)) {
    if ($dbDump.Contains($s)) { $dbLeak++ }
}
Check 'P43 数据库不含任何明文 secret' ($dbLeak -eq 0) ("命中 $dbLeak")
$hashOk = ([regex]::Matches($dbDump, '"key_hash":\s*"[0-9a-f]{64}"')).Count
Check 'P44 数据库只存 64 位十六进制哈希' ($hashOk -ge 5) ("合规哈希行=$hashOk")

$adminResp = Api 'GET' '/api/admin/clients' $secAdmin
Check 'P45 管理接口响应不含哈希与明文' (($adminResp.Content -notmatch '[0-9a-f]{64}') -and ($adminResp.Content -notmatch 'lc_[A-Za-z0-9_-]{20,}')) '清洁'

Note '认证失败不泄露内部细节'
$leakWords = @('SQLITE', 'SELECT ', 'at Object', '.js:', 'env.', 'AUTH_TOKENS', 'auth_credentials', 'stack')
$allDenied = @($noTok, $badTok, $expTok, $rvkTok, $afterA, $oldB) | ForEach-Object { [string]$_.Content }
$found = @()
foreach ($resp in $allDenied) {
    foreach ($wd in $leakWords) {
        if ($resp.Contains($wd)) { $found += $wd }
    }
}
L ('leak scan hits: ' + ($(if ($found.Count) { $found -join ',' } else { 'none' })))
Check 'P46 认证失败响应无内部细节泄露' ($found.Count -eq 0) ("命中 " + $found.Count + " 项")

$summary = Finish-Suite 'phase3b-log-p1'
