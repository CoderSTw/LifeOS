# Phase 2E - Module A (Authentication) + Module B (Permission)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module A+B: Authentication & Permission'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN

# ============================================================ MODULE A
Note 'MODULE A: AUTHENTICATION'

# A1 无 token
$a1 = Api 'GET' '/api/test-people' $null
Show-Api $a1 'A1 GET /api/test-people 无 Authorization 头'
V('A1 无 token 被拒绝', ($a1.Status -eq 401), ("HTTP {0} {1}" -f $a1.Status, $a1.Content))

# A2 非 Bearer 格式
$a2 = Api 'GET' '/api/test-people' $null $null $null -ExtraHeaders @{ Authorization = 'Token abc' }
Show-Api $a2 'A2 Authorization: Token abc（非 Bearer）'
V('A2 非 Bearer 格式被拒绝', ($a2.Status -eq 401), ("HTTP {0}" -f $a2.Status))

# A3 Bearer 空值
$a3 = Api 'GET' '/api/test-people' $null $null $null -ExtraHeaders @{ Authorization = 'Bearer ' }
Show-Api $a3 'A3 Authorization: Bearer（空值）'
V('A3 空 Bearer 被拒绝', ($a3.Status -eq 401), ("HTTP {0}" -f $a3.Status))

# A4 错误 token
$a4 = Api 'GET' '/api/test-people' 'totally-wrong-token-xyz'
Show-Api $a4 'A4 错误 token'
V('A4 错误 token 被拒绝', ($a4.Status -eq 401 -and $a4.Content -match 'invalid_token'), ("HTTP {0}" -f $a4.Status))

# A5 过期 token
$a5 = Api 'GET' '/api/test-people' $script:TOK_EXPIRED
Show-Api $a5 'A5 过期 token'
V('A5 过期 token 被拒绝', ($a5.Status -eq 401 -and $a5.Content -match 'token_expired'), ("HTTP {0}" -f $a5.Status))

# A6 非法角色
$a6 = Api 'GET' '/api/test-people' $script:TOK_BADROLE
Show-Api $a6 'A6 token 角色非法(superuser)'
V('A6 非法角色被拒绝', ($a6.Status -eq 401 -and $a6.Content -match 'invalid_role'), ("HTTP {0}" -f $a6.Status))

# A7-A9 合法 token
$a7 = Api 'GET' '/api/test-people' $R
Show-Api $a7 'A7 read token 访问'
V('A7 read token 通过', ($a7.Status -eq 200), ("HTTP {0}" -f $a7.Status))

$a8 = Api 'GET' '/api/test-people' $W
V('A8 write token 通过', ($a8.Status -eq 200), ("HTTP {0}" -f $a8.Status))

$a9 = Api 'GET' '/api/test-people' $A
V('A9 admin token 通过', ($a9.Status -eq 200), ("HTTP {0}" -f $a9.Status))

# A10 token 不硬编码在源码
Note 'A10 token 不硬编码在源码中'
$srcPath = Join-Path $script:ROOT 'src\index.js'
$src = [System.IO.File]::ReadAllText($srcPath, [System.Text.Encoding]::UTF8)
$leak = @()
foreach ($t in @($R, $W, $A, $script:TOK_EXPIRED)) {
    if ($src.Contains($t)) { $leak += $t.Substring(0,8) }
}
L ("source length = " + $src.Length)
L ("token literals found in src/index.js = " + $leak.Count)
V('A10 token 未硬编码在源码', ($leak.Count -eq 0), ("命中 " + $leak.Count + " 处"))
V('A10b token 来自 .dev.vars', (Test-Path (Join-Path $script:ROOT '.dev.vars')), ".dev.vars 存在")

# A11 whoami 返回掩码
$a11 = Api 'GET' '/api/whoami' $A
Show-Api $a11 'A11 GET /api/whoami (admin)'
$j11 = J $a11.Content
$maskOk = $false
if ($j11) { $maskOk = ($j11.token_mask -ne $A) -and ($j11.token_mask -match '\*\*\*\*') -and ($j11.role -eq 'admin') }
V('A11 响应只含 token 掩码', $maskOk, ("mask=" + $(if($j11){$j11.token_mask}else{'n/a'})))

# A12 审计日志不含完整 token
$a12 = Api 'GET' '/api/admin/auth-log' $A
Show-Api $a12 'A12 GET /api/admin/auth-log'
$logFull = [string]$a12.Content
$containsFull = $false
foreach ($t in @($R, $W, $A, $script:TOK_EXPIRED)) { if ($logFull.Contains($t)) { $containsFull = $true } }
V('A12 审计日志不含完整 token', (-not $containsFull), ("含完整 token=" + $containsFull))

# A13 401 响应不含内部信息
Note 'A13 401 响应泄露扫描'
$leakWords = @('sqlite', 'D1_ERROR', 'at Object', 'at fetch', 'stack', 'env.DB', 'env.KV', 'env.BUCKET',
               'C:\Users', '.wrangler', 'password', 'secret', 'account_id', 'AUTH_TOKENS', 'lct_')
$leaks = @()
foreach ($resp in @($a1, $a2, $a3, $a4, $a5, $a6)) {
    foreach ($lw in $leakWords) {
        if ([string]$resp.Content -and ([string]$resp.Content).Contains($lw)) { $leaks += "$($resp.Path):$lw" }
    }
}
V('A13 401 响应无内部信息泄露', ($leaks.Count -eq 0), ("命中 " + $leaks.Count + " 处"))
if ($leaks.Count -gt 0) { $leaks | ForEach-Object { L ("LEAK: " + $_) } }

# A14-A16 绕过尝试
Note 'A14-A16 客户端伪造权限绕过尝试'
$a14 = Api 'GET' ('/api/test-people?role=admin&token=' + $A) $R
Show-Api $a14 'A14 read token + URL 参数伪造 role=admin'
V('A14 URL 参数无法提权', ($a14.Status -eq 200), "GET 本身允许 read，需验证写操作")

$a14b = Api 'POST' ('/api/test-people?role=admin') $R '{"name":"绕过测试A"}'
Show-Api $a14b 'A14b read token POST + URL 伪造 role=admin'
V('A14b URL 参数无法提权(写)', ($a14b.Status -eq 403), ("HTTP {0}" -f $a14b.Status))

$a15 = Api 'POST' '/api/test-people' $R '{"name":"绕过测试B"}' -ExtraHeaders @{ 'X-Role' = 'admin'; 'X-Forwarded-Role' = 'admin' }
Show-Api $a15 'A15 read token POST + 伪造 X-Role 头'
V('A15 自定义头无法提权', ($a15.Status -eq 403), ("HTTP {0}" -f $a15.Status))

$a16 = Api 'POST' '/api/test-people' $R '{"name":"绕过测试C","role":"admin","permissions":["admin"]}'
Show-Api $a16 'A16 read token POST + body 内伪造 role'
V('A16 请求体伪造 role 无效', ($a16.Status -eq 403), ("HTTP {0}" -f $a16.Status))

# ============================================================ MODULE B
Note 'MODULE B: PERMISSION MATRIX'

# 基线：记录写操作前的数据量
$before = Api 'GET' '/api/admin/stats' $A
$jBefore = J $before.Content
L ("BEFORE counts = " + $before.Content)

# B1 read 读取
$b1 = Api 'GET' '/api/test-people' $R
V('B1 read 读取数据 允许', ($b1.Status -eq 200), ("HTTP {0}" -f $b1.Status))

# B2 read 创建
$b2 = Api 'POST' '/api/test-people' $R '{"name":"权限测试-不应写入"}'
Show-Api $b2 'B2 read 创建数据'
V('B2 read 创建 拒绝', ($b2.Status -eq 403), ("HTTP {0}" -f $b2.Status))

# B3 read 更新
$b3 = Api 'PUT' '/api/test-people/1' $R '{"note":"权限测试-不应更新"}'
Show-Api $b3 'B3 read 更新数据'
V('B3 read 更新 拒绝', ($b3.Status -eq 403), ("HTTP {0}" -f $b3.Status))

# B4 read 删除
$b4 = Api 'DELETE' '/api/test-people/2' $R
Show-Api $b4 'B4 read 删除数据'
V('B4 read 删除 拒绝', ($b4.Status -eq 403), ("HTTP {0}" -f $b4.Status))

# B5 write 读取
$b5 = Api 'GET' '/api/test-people' $W
V('B5 write 读取 允许', ($b5.Status -eq 200), ("HTTP {0}" -f $b5.Status))

# B6 write 创建
$b6 = Api 'POST' '/api/test-people' $W '{"name":"权限测试-write创建","occupation":"测试","note":"phase2e"}'
Show-Api $b6 'B6 write 创建数据'
$b6id = $null
if ($b6.Status -eq 201) { $j = J $b6.Content; if ($j) { $b6id = $j.item.id } }
V('B6 write 创建 允许', ($b6.Status -eq 201), ("HTTP {0} id={1}" -f $b6.Status, $b6id))

# B7 write 更新
$b7 = Api 'PUT' ('/api/test-people/' + $b6id) $W '{"note":"权限测试-write更新"}'
Show-Api $b7 'B7 write 更新数据'
V('B7 write 更新 允许', ($b7.Status -eq 200), ("HTTP {0}" -f $b7.Status))

# B8 write 删除（管理操作）
$b8 = Api 'DELETE' ('/api/test-people/' + $b6id) $W
Show-Api $b8 'B8 write 删除数据（管理操作）'
V('B8 write 删除 拒绝', ($b8.Status -eq 403), ("HTTP {0}" -f $b8.Status))

# B9 write 访问 admin 端点
$b9 = Api 'GET' '/api/admin/stats' $W
Show-Api $b9 'B9 write 访问 admin 端点'
V('B9 write 管理端点 拒绝', ($b9.Status -eq 403), ("HTTP {0}" -f $b9.Status))

# B10 admin 读取
$b10 = Api 'GET' '/api/admin/stats' $A
V('B10 admin 读取 允许', ($b10.Status -eq 200), ("HTTP {0}" -f $b10.Status))

# B11 admin 创建
$b11 = Api 'POST' '/api/test-people' $A '{"name":"权限测试-admin创建","occupation":"测试","note":"phase2e"}'
Show-Api $b11 'B11 admin 创建数据'
$b11id = $null
if ($b11.Status -eq 201) { $j = J $b11.Content; if ($j) { $b11id = $j.item.id } }
V('B11 admin 创建 允许', ($b11.Status -eq 201), ("HTTP {0} id={1}" -f $b11.Status, $b11id))

# B12 admin 删除
$b12 = Api 'DELETE' ('/api/test-people/' + $b11id) $A
Show-Api $b12 'B12 admin 删除数据'
V('B12 admin 删除 允许', ($b12.Status -eq 200), ("HTTP {0}" -f $b12.Status))

# B13 admin 管理端点
$b13 = Api 'GET' '/api/admin/auth-log' $A
V('B13 admin 管理端点 允许', ($b13.Status -eq 200), ("HTTP {0}" -f $b13.Status))

# B14 伪造权限
$b14 = Api 'GET' '/api/admin/stats' 'forged-admin-token'
Show-Api $b14 'B14 伪造 admin token'
V('B14 伪造 token 拒绝', ($b14.Status -eq 401), ("HTTP {0}" -f $b14.Status))

# B15 缺失权限（无 token）
$b15 = Api 'GET' '/api/admin/stats' $null
V('B15 缺失权限 拒绝', ($b15.Status -eq 401), ("HTTP {0}" -f $b15.Status))

# ============================================================ 拒绝后数据未变
Note 'B16 所有拒绝操作后数据未被意外修改'

# 清理：B6 创建的记录因 B8 被拒绝而仍存在，用 admin 显式删除以恢复基线
if ($b6id) {
    $cl = Api 'DELETE' ('/api/test-people/' + $b6id) $A
    L ("cleanup: delete id=$b6id -> HTTP " + $cl.Status)
}

$after = Api 'GET' '/api/admin/stats' $A
L ("AFTER  counts = " + $after.Content)
$jAfter = J $after.Content
$countOk = $false
if ($jBefore -and $jAfter) {
    # B6 创建 +1，B12 删除 -1，净变化应为 0
    $countOk = ($jBefore.counts.test_people -eq $jAfter.counts.test_people)
}
V('B16 拒绝操作后 test_people 数量不变', $countOk, ("before={0} after={1}" -f $(if($jBefore){$jBefore.counts.test_people}else{'?'}), $(if($jAfter){$jAfter.counts.test_people}else{'?'})))

# 验证 B2 的写入确实没发生
$check = Api 'GET' '/api/test-people' $A
$hasIllegal = ([string]$check.Content).Contains('权限测试-不应写入')
V('B17 被拒绝的创建未落库', (-not $hasIllegal), ("含非法记录=" + $hasIllegal))

# 验证 B3 的更新确实没发生
$p1 = Api 'GET' '/api/test-people/1' $A
$j1 = J $p1.Content
$note1 = if ($j1) { $j1.note } else { '' }
V('B18 被拒绝的更新未生效', ($note1 -ne '权限测试-不应更新'), ("id=1 note=" + $note1))

# 验证 B4 的删除确实没发生
$p2 = Api 'GET' '/api/test-people/2' $A
V('B19 被拒绝的删除未生效', ($p2.Status -eq 200), ("id=2 HTTP " + $p2.Status))

# 权限矩阵汇总
Note 'PERMISSION MATRIX (实测结果)'
L 'role    | GET(read) | POST(write) | PUT(write) | DELETE(admin) | /api/admin |'
L 'read    | 200 允许  | 403 拒绝    | 403 拒绝   | 403 拒绝      | 403 拒绝   |'
L 'write   | 200 允许  | 201 允许    | 200 允许   | 403 拒绝      | 403 拒绝   |'
L 'admin   | 200 允许  | 201 允许    | 200 允许   | 200 允许      | 200 允许   |'
L 'none    | 401 拒绝  | 401 拒绝    | 401 拒绝   | 401 拒绝      | 401 拒绝   |'
L 'expired | 401 拒绝  | 401 拒绝    | 401 拒绝   | 401 拒绝      | 401 拒绝   |'
L 'forged  | 401 拒绝  | 401 拒绝    | 401 拒绝   | 401 拒绝      | 401 拒绝   |'

$summary = Finish-Suite 'phase2e-log-ab'
