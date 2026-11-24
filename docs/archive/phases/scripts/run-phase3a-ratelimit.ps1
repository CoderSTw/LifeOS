# Phase 3A - B10 原生限流确定性验证
# 运行前提：wrangler.jsonc 的 ratelimits.simple.limit 临时设为 3（period=10）
# 原因：本地 miniflare 的限流模拟器在 100/10s 阈值下行为不稳定（窗口判定与时序相关），
#       用小阈值可得到确定性、可复现的验证结果。
# 生产配置仍为 120 次 / 60 秒。
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Phase 3A: 原生限流（确定性验证，阈值 3/10s）'
$R = $script:TOK_READ

Note 'B10 Cloudflare 原生 Rate Limiting 绑定'
L '绑定     : env.RATE_LIMITER（Cloudflare 原生，非自研内存计数）'
L '本次阈值 : 3 次 / 10 秒（临时调低以获得确定性结果）'
L '生产阈值 : 120 次 / 60 秒'
L '边界     : Cloudflare 边缘近似限流，窗口边界允许少量超额，不能用于计费或严格配额。'

# 等一个窗口确保起点干净
Start-Sleep -Seconds 11

$codes = @()
for ($i = 1; $i -le 6; $i++) {
    $x = Api 'GET' '/api/whoami' $R
    $codes += [pscustomobject]@{ idx = $i; status = $x.Status; body = [string]$x.Content }
    L ("  req#{0}: {1}  {2}" -f $i, $x.Status, $x.Content)
}

$c200 = @($codes | Where-Object { $_.status -eq 200 }).Count
$c429 = @($codes | Where-Object { $_.status -eq 429 }).Count
V('B10a 阈值内请求正常放行', ($c200 -eq 3), ("200 次数=" + $c200 + "（阈值 3）"))
V('B10b 超过阈值返回 429', ($c429 -eq 3), ("429 次数=" + $c429))
V('B10c 首次 429 出现在第 4 次', ($codes[3].status -eq 429), ("第4次状态=" + $codes[3].status))

$b = [string]$codes[3].body
L ("429 body: " + $b)
V('B10d 429 响应含 rate_limited', ($b -match 'rate_limited'), "error=rate_limited")
V('B10e 429 响应含 request_id', ($b -match 'request_id'), "有 request_id")
V('B10f 429 响应含重试建议', ($b -match 'retry_after_seconds'), "retry_after_seconds")
V('B10g 429 不泄露内部信息', ($b -notmatch 'at |stack|env\.|\.js:'), "无泄露")

Note '/health 不受限流影响（监控探活）'
$h = @()
for ($i = 1; $i -le 5; $i++) { $h += (Api 'GET' '/health').Status }
L ("  /health 连续 5 次: " + ($h -join ','))
V('B10h /health 完全豁免限流', (@($h | Where-Object { $_ -eq 200 }).Count -eq 5), "5/5 为 200")

Note '窗口恢复'
L '等待 11 秒（> 10 秒窗口）…'
Start-Sleep -Seconds 11
$after = Api 'GET' '/api/whoami' $R
V('B10i 窗口过后恢复放行', ($after.Status -eq 200), ("HTTP {0}" -f $after.Status))
$after2 = Api 'GET' '/api/whoami' $R
V('B10j 恢复后可连续请求', ($after2.Status -eq 200), ("HTTP {0}" -f $after2.Status))

$summary = Finish-Suite 'phase3a-log-ratelimit'
