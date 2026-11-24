# Phase 3A - 生产模式验证（hashed 认证 + 故障注入强制关闭）
# 运行前提：.dev.vars 已替换为 .dev.vars.prod（ENVIRONMENT=production, AUTH_TOKEN_MODE=hashed,
#           ALLOW_FAULT_INJECTION=true 用于验证被强制忽略）
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Phase 3A: 生产模式（hashed 认证 + 故障注入关闭）'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN

Note 'B9 /health 环境标识（production）'
$h = Api 'GET' '/health'
Show-Api $h 'P1 GET /health'
$jh = J $h.Content
V('P1 环境标识读取自配置（production）', ($jh -and $jh.environment -eq 'production'), ("environment=" + $(if($jh){$jh.environment}else{'?'})))

Note 'B3 hashed 认证模式'
$p2 = Api 'GET' '/api/whoami' $R
Show-Api $p2 'P2 hashed 模式下 read token'
$jp2 = J $p2.Content
V('P2 hashed 模式认证成功', ($p2.Status -eq 200 -and $jp2.role -eq 'read'), ("HTTP {0} role={1}" -f $p2.Status, $(if($jp2){$jp2.role}else{'?'})))

$p3 = Api 'GET' '/api/whoami' 'wrong-token-xyz'
Show-Api $p3 'P3 hashed 模式下错误 token'
V('P3 hashed 模式拒绝错误 token', ($p3.Status -eq 401 -and $p3.Content -match 'invalid_token'), ("HTTP {0}" -f $p3.Status))

$p4 = Api 'GET' '/api/whoami' $script:TOK_EXPIRED
V('P4 hashed 模式仍校验过期', ($p4.Status -eq 401 -and $p4.Content -match 'token_expired'), ("HTTP {0}" -f $p4.Status))

$p5 = Api 'GET' '/api/whoami' $script:TOK_BADROLE
V('P5 hashed 模式仍校验非法角色', ($p5.Status -eq 401 -and $p5.Content -match 'invalid_role'), ("HTTP {0}" -f $p5.Status))

$p6 = Api 'GET' '/api/whoami' $A
$jp6 = J $p6.Content
V('P6 admin token 在 hashed 模式可用', ($p6.Status -eq 200 -and $jp6.role -eq 'admin'), ("role=" + $(if($jp6){$jp6.role}else{'?'})))

Note '响应不泄露凭证材料'
$leakAll = @($p2.Content, $p3.Content, $p4.Content, $p5.Content, $p6.Content) -join ' '
# 掩码形如 lct_read****4b7d，允许存在；但完整 token 绝不能出现
$containsFull = $false
foreach ($tk in @($R, $W, $A, $script:TOK_EXPIRED, $script:TOK_BADROLE)) {
    if ($leakAll.Contains([string]$tk)) { $containsFull = $true }
}
V('P7 响应不含完整 token', (-not $containsFull), ("含完整 token=" + $containsFull))
V('P7b 响应中的凭证均为掩码形式', ($leakAll -match '\*\*\*\*'), "存在 **** 掩码")
V('P8 响应不含哈希值', ($leakAll -notmatch '[0-9a-f]{64}'), "无 64 位十六进制串")

Note 'B4 生产环境强制关闭故障注入'
L '注意：本次 .dev.vars 中 ALLOW_FAULT_INJECTION=true，用于验证 production 下仍被强制忽略'

$p9 = Api 'POST' '/api/integration/ops' $W '{"operation_id":"phase3a-prod-inject","record":{"id":"phase3a-prod-rec","name":"生产模式测试","note":"应被拒绝"},"_inject":"kv_fail"}'
Show-Api $p9 'P9 生产模式下带 _inject'
$jp9 = J $p9.Content
V('P9 生产模式拒绝故障注入', ($p9.Status -eq 400 -and $jp9.error -eq 'fault_injection_disabled'), ("HTTP {0} error={1}" -f $p9.Status, $(if($jp9){$jp9.error}else{'?'})))
V('P9b 被拒绝时未写入任何数据', ((Api 'GET' '/api/records/phase3a-prod-rec' $R).Status -eq 404), "记录不存在")

$p10 = Api 'GET' '/api/debug/throw' $R
Show-Api $p10 'P10 生产模式访问 debug 抛异常端点'
V('P10 生产模式禁用调试端点', ($p10.Status -eq 400), ("HTTP {0}" -f $p10.Status))

Note '生产模式下正常业务仍可用'
$p11 = Api 'GET' '/api/records' $R
V('P11 生产模式读取正常', ($p11.Status -eq 200), ("HTTP {0}" -f $p11.Status))
$p12 = Api 'GET' '/api/test-people' $R
V('P12 生产模式 Phase 2C 接口正常', ($p12.Status -eq 200), ("HTTP {0}" -f $p12.Status))

Note '权限在生产模式仍生效'
$p13 = Api 'POST' '/api/records' $R '{"id":"phase3a-prod-x","name":"x","note":"y"}'
V('P13 read 仍无法写', ($p13.Status -eq 403), ("HTTP {0}" -f $p13.Status))
$p14 = Api 'GET' '/api/admin/stats' $W
V('P14 write 仍无法访问管理端点', ($p14.Status -eq 403), ("HTTP {0}" -f $p14.Status))

$summary = Finish-Suite 'phase3a-log-prodmode'
