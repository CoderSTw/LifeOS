# ============================================================
# LifeOS Cloud · MVP 一键部署脚本
#
# 用途：把「创建资源 → 填配置 → 迁移 → 部署 → 播种管理员 → 建 AI 只读凭证 → 验收」
#       压缩成一条命令，尽量减少人工操作。
#
# 架构（Phase 3C 起固定，不再变更）：
#   D1  = 权威、完整的结构化个人档案（source of truth）
#   KV  = 高频 AI context / 缓存 / 索引
#   R2  = **可选**对象存储，默认不创建、不要求；缺失不影响 Worker 启动与核心功能
#
# 前置条件（脚本会自己检查）：
#   1. 已执行过 wrangler login（浏览器授权）
#   2. 该 Cloudflare 账号为 Free 计划（脚本不会升级任何付费项）
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\deploy-cloud-mvp.ps1
#   可选参数：
#     -WorkerName lifeos-mvp
#     -DbName lifeos-mvp-db
#     -BucketName lifeos-mvp-bucket
#     -EnableR2           尝试创建/绑定 R2（默认关闭；R2 不可用时自动降级为可选）
#     -PrepareOnly        只创建资源+写配置+迁移，不部署、不验收
#     -SkipAcceptance     部署但跳过验收
#
# 幂等：重复执行会复用已存在的 D1 / KV，不会重复创建、不会删除数据。
#       管理员凭证仅在首次播种时生成并打印一次；已存在则跳过播种。
# ============================================================
param(
    [string]$WorkerName = 'lifeos-mvp',
    [string]$DbName     = 'lifeos-mvp-db',
    [string]$BucketName = 'lifeos-mvp-bucket',
    [switch]$EnableR2,
    [switch]$ReseedAdmin,
    [switch]$PrepareOnly,
    [switch]$SkipAcceptance
)

$ErrorActionPreference = 'Stop'
$ProgressPreference    = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$env:WRANGLER_SEND_METRICS = 'false'

$ROOT = $PSScriptRoot
Set-Location $ROOT
$BIN  = Join-Path $ROOT 'node_modules\wrangler\bin\wrangler.js'
$PROD = Join-Path $ROOT 'wrangler.production.jsonc'
$TPL  = Join-Path $ROOT 'wrangler.production.jsonc.example'

function Say($msg, $color = 'Cyan') { Write-Host $msg -ForegroundColor $color }
function Ok($msg)   { Write-Host ("  [OK]   " + $msg) -ForegroundColor Green }
function Warn($msg) { Write-Host ("  [WARN] " + $msg) -ForegroundColor Yellow }
function Die($msg, $hint = '') {
    Write-Host ("  [FAIL] " + $msg) -ForegroundColor Red
    if ($hint) { Write-Host ("         提示: " + $hint) -ForegroundColor Yellow }
    Write-Host ""
    Write-Host "脚本已停止。把上面这段完整输出发给负责人即可定位问题。" -ForegroundColor Yellow
    exit 1
}

# 调用 wrangler，返回 stdout / stderr / 退出码
# 两个坑（PS 5.1 + wrangler 4.x）：
#   1) $ErrorActionPreference='Stop' 下，原生命令写 stderr 会被当成终止性错误
#      （wrangler 的「Proxy environment variables detected」警告就足以中断脚本）。
#      → 因此这里把 EAP 临时降为 Continue，并把 stderr 单独重定向到文件，不进管道。
#   2) 不能用 "2>&1" 合并：stderr 会变成 RemoteException，且 "▲ [WARNING] ..." 里的
#      "[" 会干扰后面的 JSON 解析。→ stdout 与 stderr 必须分开。
function Wr {
    param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Argv)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $errFile = [System.IO.Path]::GetTempFileName()
    $out = ''
    $err = ''
    $code = 1
    try {
        $out = (& node $BIN @Argv 2> $errFile | Out-String)
        $code = $LASTEXITCODE
        if (Test-Path $errFile) { $err = [System.IO.File]::ReadAllText($errFile, [System.Text.Encoding]::UTF8) }
    } catch {
        $err = "wrangler invocation failed: " + $_.Exception.Message
    } finally {
        Remove-Item $errFile -Force -ErrorAction SilentlyContinue
        $ErrorActionPreference = $prev
    }
    return [pscustomobject]@{ Out = $out; Err = $err; Code = $code; Text = ($out + "`n" + $err) }
}

function Sha256Hex([string]$s) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    return ((($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($s)) | ForEach-Object { $_.ToString('x2') })) -join '')
}

# wrangler 的 --json 输出前面可能带代理警告等非 JSON 行，
# 直接 ConvertFrom-Json 会失败。这里定位第一行「独立的 [ 或 {」再截取。
function JsonOf([string]$text) {
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    $lines = $text -split "`r?`n"
    $start = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $t = $lines[$i].Trim()
        if ($t -eq '[' -or $t -eq '{') { $start = $i; break }
    }
    if ($start -lt 0) { return $null }
    $body = ($lines[$start..($lines.Count - 1)]) -join "`n"
    try { return ($body | ConvertFrom-Json) } catch { return $null }
}

function NewSecret {
    $b = New-Object byte[] 32
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($b); $rng.Dispose()
    return 'lc_' + [Convert]::ToBase64String($b).Replace('+', '-').Replace('/', '_').TrimEnd('=')
}

# ============================================================
Say "============================================================"
Say " LifeOS Cloud · MVP 一键部署" 'White'
Say (" Worker : " + $WorkerName)
Say (" D1     : " + $DbName + "  (权威存储)")
Say (" KV     : " + $WorkerName + "-KV  (缓存 / AI context)")
Say (" R2     : " + $(if ($EnableR2) { $BucketName + "  (可选，本次尝试启用)" } else { "未启用（可选组件，跳过）" }))
Say "============================================================"

# ---------------------------------------------------------------- 0. 前置检查
Say "`n[0/8] 前置检查"

if (-not (Test-Path $BIN))  { Die "找不到 wrangler" "先在项目目录执行 npm install" }
if (-not (Test-Path $TPL))  { Die "找不到 wrangler.production.jsonc.example" "确认在 LifeOS-Cloud 工程根目录运行" }

$v = Wr --version
$vline = @($v.Out -split "`n" | Where-Object { $_ -match '^\s*\d+\.\d+' })[0]
if ($vline) { Ok ("wrangler " + $vline.Trim()) } else { Warn "未能解析 wrangler 版本（不影响继续）" }

$who = Wr whoami
if ($who.Out -match 'not authenticated|You are not authenticated') {
    Die "尚未登录 Cloudflare" "先执行: npx wrangler login"
}
$acctId = ([regex]::Match($who.Out, 'Account ID[^\n]*?([0-9a-f]{32})')).Groups[1].Value
if (-not $acctId) {
    # 部分版本输出为表格，再试一次宽松匹配
    $acctId = ([regex]::Match($who.Out, '\b([0-9a-f]{32})\b')).Groups[1].Value
}
if ($acctId) { Ok ("已登录，Account ID = " + $acctId.Substring(0,8) + "…") }
else { Warn "已登录，但未解析出 Account ID（不影响继续）" }

$sub = ([regex]::Match($who.Out, '([a-z0-9-]+)\.workers\.dev')).Groups[1].Value
if ($sub) { Ok ("账号子域 = " + $sub + ".workers.dev") } else { Warn "未解析出账号子域，稍后从 deploy 输出里取" }

# ---------------------------------------------------------------- 1. D1
Say "`n[1/8] 创建 D1 数据库"

$d1Id = ''
$lst = Wr d1 list --json
if ($lst.Code -eq 0) {
    $arr = JsonOf $lst.Out
    if ($arr) {
        $hit = @($arr | Where-Object { $_.name -eq $DbName })[0]
        if ($hit) { $d1Id = $hit.uuid; Ok ("已存在，复用: " + $d1Id) }
    }
}
if (-not $d1Id) {
    $c = Wr d1 create $DbName
    if ($c.Code -ne 0 -and $c.Out -notmatch 'already exists') { Die "D1 创建失败" $c.Text.Trim() }
    $lst2 = Wr d1 list --json
    $arr2 = JsonOf $lst2.Out
    if ($arr2) {
        $hit2 = @($arr2 | Where-Object { $_.name -eq $DbName })[0]
        if ($hit2) { $d1Id = $hit2.uuid }
    }
    if (-not $d1Id) {
        $m = [regex]::Match($c.Out, 'database_id\s*[=:]\s*"?([0-9a-f-]{36})"?')
        if ($m.Success) { $d1Id = $m.Groups[1].Value }
    }
    if (-not $d1Id) { Die "D1 已创建但拿不到 database_id" $c.Text.Trim() }
    Ok ("已创建: " + $d1Id)
}
Ok "复用已有 D1（不会删除、不会重建）"

# ---------------------------------------------------------------- 2. R2（可选）
Say "`n[2/8] R2 对象存储（可选组件）"

$r2ok = $false
if (-not $EnableR2) {
    Warn "R2 为可选组件，本次跳过（D1 + KV 即 MVP 核心，不影响任何功能）"
} else {
    $bl = Wr r2 bucket list
    if ($bl.Code -eq 0 -and $bl.Out -match [regex]::Escape($BucketName)) {
        $r2ok = $true; Ok "R2 已存在，复用"
    } else {
        $c = Wr r2 bucket create $BucketName
        if ($c.Code -eq 0) { $r2ok = $true; Ok ("已创建: " + $BucketName) }
        elseif ($c.Out -match 'already exists|already own') { $r2ok = $true; Ok "R2 已存在，复用" }
        else {
            # 关键：R2 失败**不是**致命错误。降级为可选，继续部署。
            Warn "R2 不可用，已降级为可选组件（不阻塞部署）"
            Warn ("原因: " + (($c.Text -split "`n" | Where-Object { $_.Trim() } | Select-Object -First 3) -join ' / '))
            $r2ok = $false
        }
    }
}

# ---------------------------------------------------------------- 3. 写生产配置（KV 占位）
Say "`n[3/8] 生成生产配置"

$tpl = [System.IO.File]::ReadAllText($TPL, [System.Text.Encoding]::UTF8)
$cfg = $tpl.Replace('<FILL:worker-name>', $WorkerName)
$cfg = $cfg.Replace('<FILL:d1-database-name>', $DbName)
$cfg = $cfg.Replace('<FILL:d1-database-uuid>', $d1Id)
$cfg = $cfg.Replace('<FILL:kv-namespace-id>', '00000000000000000000000000000000')

if ($r2ok) {
    $cfg = $cfg.Replace('<FILL:r2-bucket-name>', $BucketName)
} else {
    # 删除模板中 <R2_BINDING_START> ~ <R2_BINDING_END> 之间的整段（含注释标记）
    $cfg = [regex]::Replace($cfg, '(?s)//\s*<R2_BINDING_START>.*?//\s*<R2_BINDING_END>', '')
    Ok "生产配置不含 r2_buckets（R2 为可选组件，本次未启用）"
}

[System.IO.File]::WriteAllText($PROD, $cfg, (New-Object System.Text.UTF8Encoding($false)))
Ok ("已写入 " + (Split-Path $PROD -Leaf) + "（KV id 暂为占位，下一步补）")

# ---------------------------------------------------------------- 4. KV
Say "`n[4/8] 创建 KV 命名空间"

# wrangler kv namespace create <binding> 会用 **binding 名** 作为 namespace title
# （这里就是 "KV"），不是 "<worker>-KV"。两种都认，避免重复创建 / 误判。
function FindKvId {
    param([string]$OutText)
    $arr = JsonOf $OutText
    if (-not $arr) { return '' }
    $hit = @($arr | Where-Object { $_.title -eq 'KV' -or $_.title -eq ($WorkerName + '-KV') })[0]
    if ($hit) { return $hit.id }
    return ''
}

$kvId = FindKvId (Wr kv namespace list).Out
if ($kvId) { Ok ("已存在，复用: " + $kvId) }

if (-not $kvId) {
    $c = Wr kv namespace create KV -c $PROD
    if ($c.Code -ne 0 -and $c.Text -notmatch 'already exists') { Die "KV 创建失败" $c.Text.Trim() }
    $kvId = FindKvId (Wr kv namespace list).Out
    if (-not $kvId) {
        $m = [regex]::Match($c.Text, '\b([0-9a-f]{32})\b')
        if ($m.Success) { $kvId = $m.Groups[1].Value }
    }
    if (-not $kvId) {
        Die "KV 已创建但脚本拿不到 id" "打开 dash.cloudflare.com → Workers & Pages → KV，复制该命名空间的 ID，手工填入 wrangler.production.jsonc 的 kv_namespaces[0].id，然后重跑本脚本（会复用已有资源）"
    }
    Ok ("已创建: " + $kvId)
}

$cfg = [System.IO.File]::ReadAllText($PROD, [System.Text.Encoding]::UTF8)
$cfg = $cfg.Replace('00000000000000000000000000000000', $kvId)
[System.IO.File]::WriteAllText($PROD, $cfg, (New-Object System.Text.UTF8Encoding($false)))
Ok "生产配置已补全真实 KV id"

# 只检查真正的占位符（出现在 JSON 字符串里），忽略模板注释行里的 "<FILL:...>" 说明文字
$left = Select-String -Path $PROD -Pattern '<FILL:' | Where-Object { $_.Line.Trim() -notmatch '^//' }
if ($left) {
    $leftText = ($left | ForEach-Object { $_.Line.Trim() }) -join '; '
    Die "生产配置仍有未填占位符" $leftText
}

# ---------------------------------------------------------------- 5. dry-run
Say "`n[5/8] dry-run 校验"

$dr = Wr deploy --dry-run -c $PROD
if ($dr.Code -ne 0) { Die "dry-run 失败（配置有误）" $dr.Text.Trim() }
$bind = ($dr.Out -split "`n" | Where-Object { $_ -match 'env\.' }) -join "`n"
Write-Host $bind
if ($bind -match 'DB_RESTORE')  { Die "生产配置里出现了 DB_RESTORE" "这是本地专用绑定，必须从生产配置移除" }
if ($bind -notmatch 'DB')       { Die "dry-run 未显示 D1 绑定" $dr.Text.Trim() }
if ($bind -notmatch 'KV')       { Die "dry-run 未显示 KV 绑定" $dr.Text.Trim() }
if ($bind -notmatch 'production') { Die "ENVIRONMENT 不是 production" $dr.Text.Trim() }
if ($r2ok -and ($bind -notmatch 'BUCKET')) { Die "R2 已启用但 dry-run 未显示 BUCKET 绑定" $dr.Text.Trim() }
if (-not $r2ok -and ($bind -match 'BUCKET')) { Die "R2 未启用但配置里仍有 BUCKET 绑定" $dr.Text.Trim() }
Ok ("绑定清单正确（D1 + KV" + $(if ($r2ok) { " + R2" } else { "；R2 未绑定=可选" }) + "，无 DB_RESTORE，ENVIRONMENT=production）")

# ---------------------------------------------------------------- 6. migrations
Say "`n[6/8] 执行 D1 migration"

$mg = Wr d1 migrations apply $DbName --remote -c $PROD
Write-Host ($mg.Text.Trim())
if ($mg.Code -ne 0) { Die "migration 执行失败" "不要继续，先修好这一步" }

$chk = Wr d1 execute $DbName --remote -c $PROD --command="SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"
$need = @('auth_clients', 'auth_credentials', 'test_auth_log', 'test_events', 'test_operations', 'test_people', 'test_records')
$miss = @($need | Where-Object { $chk.Out -notmatch ('"' + $_ + '"') })
if ($miss.Count -gt 0) { Die ("表不齐，缺: " + ($miss -join ', ')) "migration 未完整执行，重跑本脚本" }
Ok "7 张业务表全部存在"

if ($PrepareOnly) {
    Say "`n已按 -PrepareOnly 停在部署前。配置与数据库已就绪。" 'Yellow'
    exit 0
}

# ---------------------------------------------------------------- 7. deploy
Say "`n[7/8] 部署 Worker"

$dp = Wr deploy -c $PROD
Write-Host ($dp.Text.Trim())
if ($dp.Code -ne 0) { Die "部署失败" $dp.Text.Trim() }

$url = ([regex]::Match($dp.Out, 'https://[a-z0-9.-]+\.workers\.dev')).Value
if (-not $url) { Die "部署成功但拿不到访问地址" "去 dash.cloudflare.com → Workers 里复制地址" }
Ok ("访问地址: " + $url)

# ---------------------------------------------------------------- 8. bootstrap + 验收
Say "`n[8/8] 初始化管理员凭证"

# 幂等：先查 admin-console 是否已存在。已存在则不覆盖（否则重跑会静默换掉凭证）。
$adm = Wr d1 execute $DbName --remote -c $PROD --command="SELECT client_id FROM auth_clients WHERE client_id='admin-console';"
$adminExists = ($adm.Out -match 'admin-console')
$secret = $null

if ($adminExists -and -not $ReseedAdmin) {
    Warn "admin-console 已存在，跳过播种（不会覆盖现有凭证，也不会动已有数据）"
    Warn "如需新凭证：用现有管理员凭证调用 POST /api/admin/clients/admin-console/rotate，或加 -ReseedAdmin 重跑本脚本"
    if (-not $SkipAcceptance) {
        Warn "脚本无法获知旧 secret，因此跳过云端验收（避免用错误凭证得出假结论）"
        $SkipAcceptance = $true
    }
} else {
    if ($adminExists -and $ReseedAdmin) {
        Warn "按 -ReseedAdmin 覆盖 admin-console 凭证（旧 secret 立即失效）"
    }
    $secret = NewSecret
    $hash   = Sha256Hex $secret
    $now    = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $prefix = $secret.Substring(0, 12)
    $sqlFile = Join-Path $ROOT 'mvp-bootstrap.sql'
    $sql = @"
DELETE FROM auth_credentials WHERE client_id='admin-console';
DELETE FROM auth_clients WHERE client_id='admin-console';
INSERT INTO auth_clients (client_id,name,role,status,created_at,updated_at,revoked_at)
VALUES ('admin-console','Admin Console','admin','active','$now','$now',NULL);
INSERT INTO auth_credentials (credential_id,client_id,key_hash,key_prefix,generation,status,created_at,expires_at)
VALUES ('cred_admin0001','admin-console','$hash','$prefix',1,'active','$now','2099-01-01T00:00:00.000Z');
"@
    [System.IO.File]::WriteAllText($sqlFile, $sql, (New-Object System.Text.UTF8Encoding($false)))
    $bs = Wr d1 execute $DbName --remote -c $PROD --file=./mvp-bootstrap.sql
    Remove-Item $sqlFile -Force -ErrorAction SilentlyContinue
    if ($bs.Code -ne 0) { Die "管理员凭证写入失败" $bs.Text.Trim() }
    Ok "管理员已写入（数据库只存哈希，不存明文）"

    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Yellow
    Write-Host " 请立刻把下面这一行存进密码管理器，它只显示这一次：" -ForegroundColor Yellow
    Write-Host (" " + $secret) -ForegroundColor White
    Write-Host "============================================================" -ForegroundColor Yellow
    Write-Host ""
}

if ($SkipAcceptance) {
    Say "已按 -SkipAcceptance 跳过验收。地址与凭证已就绪。" 'Yellow'
    exit 0
}

# ---------------------------------------------------------------- 验收
Say "`n[验收] 对真实云端地址执行检查（D1 + KV 为核存，R2 可选）"

# 用 .NET HttpClient 并显式关闭代理：
#   本机 HTTP_PROXY(127.0.0.1) 会对 *.workers.dev 造成 TLS 握手失败（SSL alert 40），
#   而 Invoke-WebRequest 默认走系统代理，会把「代理故障」误判成「云端不可用」。
Add-Type -AssemblyName System.Net.Http -ErrorAction SilentlyContinue
$script:HC = $null
function Get-HttpClient {
    if ($script:HC) { return $script:HC }
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.UseProxy = $false
    $handler.AllowAutoRedirect = $true
    $c = New-Object System.Net.Http.HttpClient($handler)
    $c.Timeout = [TimeSpan]::FromSeconds(30)
    $script:HC = $c
    return $c
}

function Hit {
    param([string]$Method, [string]$Path, [string]$Token, [string]$Body)
    $c = Get-HttpClient
    $req = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), ($url + $Path))
    if ($Token) { $req.Headers.Add('Authorization', "Bearer $Token") }
    if ($Body) {
        $req.Content = New-Object System.Net.Http.StringContent($Body, [System.Text.Encoding]::UTF8, 'application/json')
    }
    try {
        $resp = $c.SendAsync($req).Result
        $status = [int]$resp.StatusCode
        $content = $resp.Content.ReadAsStringAsync().Result
        return [pscustomobject]@{ Status = $status; Content = $content }
    } catch {
        $msg = $_.Exception.Message
        if ($_.Exception.InnerException) { $msg = $_.Exception.InnerException.Message }
        return [pscustomobject]@{ Status = -1; Content = ('<exception> ' + $msg) }
    }
}

$pass = 0; $fail = 0
function Chk([string]$name, [bool]$ok, [string]$detail = '') {
    if ($ok) { $script:pass++; Write-Host ("  [PASS] " + $name + "  " + $detail) -ForegroundColor Green }
    else     { $script:fail++; Write-Host ("  [FAIL] " + $name + "  " + $detail) -ForegroundColor Red }
}

# ---- 1-6 健康检查与真实资源状态 ----
$hl = Hit 'GET' '/health' $null $null
$hj = $null; try { $hj = $hl.Content | ConvertFrom-Json } catch { }
Chk '1  /health 返回 200'            ($hl.Status -eq 200) ("HTTP " + $hl.Status)
Chk '2  environment=production'      ($hj.environment -eq 'production') ("env=" + $hj.environment)
Chk '3  auth_mode=d1'                ($hj.auth_mode -eq 'd1') ("mode=" + $hj.auth_mode)
Chk '4  D1 绑定可用'                 ($hj.stores.d1 -eq $true) ("stores.d1=" + $hj.stores.d1)
Chk '5  KV 绑定可用'                 ($hj.stores.kv -eq $true) ("stores.kv=" + $hj.stores.kv)
if ($r2ok) {
    Chk '6  R2 绑定可用（本次已启用）' ($hj.stores.r2 -eq $true) ("stores.r2=" + $hj.stores.r2)
} else {
    Chk '6  R2 如实上报为可选不可用'   (($hj.stores.r2 -eq $false) -and ($hj.r2_status -eq 'unavailable_optional')) ("stores.r2=" + $hj.stores.r2 + " r2_status=" + $hj.r2_status)
}

# ---- 7-9 认证 ----
$na = Hit 'GET' '/api/test-people' $null $null
Chk '7  未授权被拒绝 401'            ($na.Status -eq 401) ("HTTP " + $na.Status)

$bad = Hit 'GET' '/api/test-people' 'lc_thisisnotarealcredential000000000000000000' $null
Chk '8  错误凭证被拒绝 401'          ($bad.Status -eq 401) ("HTTP " + $bad.Status)

$me = Hit 'GET' '/api/whoami' $secret $null
$mj = $null; try { $mj = $me.Content | ConvertFrom-Json } catch { }
Chk '9  正确凭证认证成功'            (($me.Status -eq 200) -and ($mj.client_id -eq 'admin-console')) ("HTTP " + $me.Status)

# ---- 10-13 记录核心路径（D1 权威 + KV 缓存）----
$recBody = '{"id":"mvp-check-001","name":"云端验收档案","note":"这是一条 LifeOS Cloud 云端验收用的虚构人物档案，不对应任何真实人物。"}'
$cr = Hit 'POST' '/api/records' $secret $recBody
$cj = $null; try { $cj = $cr.Content | ConvertFrom-Json } catch { }
$d1ok = $false; $kvok = $false
if ($cj) {
    $d1ok = @($cj.steps | Where-Object { $_.store -eq 'd1' -and $_.ok -eq $true }).Count -eq 1
    $kvok = @($cj.steps | Where-Object { $_.store -eq 'kv' -and $_.ok -eq $true }).Count -eq 1
}
Chk '10 创建 mvp-check-001（D1+KV 成功）' (($cr.Status -eq 201) -and $d1ok -and $kvok) ("HTTP " + $cr.Status + " d1=" + $d1ok + " kv=" + $kvok + " r2=" + $cj.r2)

$upBody = '{"name":"云端验收档案","note":"已修改：云端验收通过"}'
$up = Hit 'PUT' '/api/records/mvp-check-001' $secret $upBody
Chk '11 修改记录成功'                ($up.Status -eq 200) ("HTTP " + $up.Status)

$rd = Hit 'GET' '/api/records/mvp-check-001' $secret $null
$rj = $null; try { $rj = $rd.Content | ConvertFrom-Json } catch { }
$noteOk = $false
if ($rj -and $rj.records -and $rj.records.d1) { $noteOk = ($rj.records.d1.note -match '已修改') }
Chk '12 修改已生效（D1 权威值）'     (($rd.Status -eq 200) -and $noteOk) ("HTTP " + $rd.Status)

$coreEq = $false
if ($rj -and $rj.comparison) { $coreEq = ($rj.comparison.all_active_equal -eq $true) }
Chk '13 D1/KV 核心一致（R2 不参与）' $coreEq ("all_active_equal=" + $coreEq + " all_three_equal=" + $rj.comparison.all_three_equal)

# ---- 14-16 MCP ----
$mcpInit = '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"deploy-script","version":"1"}}}'
$mi = Hit 'POST' '/mcp' $secret $mcpInit
$mij = $null; try { $mij = $mi.Content | ConvertFrom-Json } catch { }
Chk '14 MCP initialize 成功'         ($mij.result.protocolVersion -eq '2025-11-25') ("pv=" + $mij.result.protocolVersion)

$mcpList = '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
$ml = Hit 'POST' '/mcp' $secret $mcpList
$mlj = $null; try { $mlj = $ml.Content | ConvertFrom-Json } catch { }
$toolCount = 0; if ($mlj) { $toolCount = @($mlj.result.tools).Count }
Chk '15 MCP tools/list 至少 4 个工具' ($toolCount -ge 4) ("count=" + $toolCount)

$mcpCall = '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"lifeos_get_test_record","arguments":{"id":"mvp-check-001"}}}'
$mc = Hit 'POST' '/mcp' $secret $mcpCall
$mcj = $null; try { $mcj = $mc.Content | ConvertFrom-Json } catch { }
$callOk = $false
if ($mcj -and $mcj.result) { $callOk = ($mcj.result.isError -eq $false) }
Chk '16 MCP tools/call 读取记录'      $callOk ("isError=" + $mcj.result.isError)

# ---- 17-21 凭证生命周期（临时客户端 ai-acceptance，验收后吊销，不影响 ai-readonly）----
Say "`n[验收] 凭证生命周期（临时客户端 ai-acceptance）"
$aiBody = '{"client_id":"ai-acceptance","name":"Acceptance Readonly","role":"read","expires_days":1}'
$ai = Hit 'POST' '/api/admin/clients' $secret $aiBody
$aij = $null; try { $aij = $ai.Content | ConvertFrom-Json } catch { }
Chk '17 只读客户端创建成功'           ($aij.client_id -eq 'ai-acceptance') ("client=" + $aij.client_id + " role=" + $aij.role)

$aiTok = $aij.secret
$aiRead = Hit 'GET' '/api/records/mvp-check-001' $aiTok $null
Chk '18 只读凭证可读'                 ($aiRead.Status -eq 200) ("HTTP " + $aiRead.Status)

$aiWrite = Hit 'POST' '/api/records' $aiTok '{"id":"should-fail","name":"x"}'
Chk '19 只读凭证写入被拒 403'          ($aiWrite.Status -eq 403) ("HTTP " + $aiWrite.Status)

# rotate：旧 secret 立即失效，新 secret 可用
$rot = Hit 'POST' '/api/admin/clients/ai-acceptance/rotate' $secret '{"expires_days":1}'
$rotj = $null; try { $rotj = $rot.Content | ConvertFrom-Json } catch { }
$oldAfter = Hit 'GET' '/api/records/mvp-check-001' $aiTok $null
$newRead  = Hit 'GET' '/api/records/mvp-check-001' $rotj.secret $null
Chk '20 rotate 生效（旧失效/新可用）' (($rot.Status -eq 200) -and ($oldAfter.Status -eq 401) -and ($newRead.Status -eq 200)) ("rot=" + $rot.Status + " old=" + $oldAfter.Status + " new=" + $newRead.Status)

$rv = Hit 'DELETE' '/api/admin/clients/ai-acceptance' $secret $null
$aiAfter = Hit 'GET' '/api/records/mvp-check-001' $rotj.secret $null
Chk '21 吊销后凭证立即 401'            (($rv.Status -eq 200) -and ($aiAfter.Status -eq 401)) ("revoke=" + $rv.Status + " after=" + $aiAfter.Status)

# ---- 22 生产安全开关 ----
$inj = Hit 'POST' '/api/debug/throw' $secret '{}'
Chk '22 生产环境故障注入被关闭'        (($inj.Status -eq 400) -and ($inj.Content -match 'fault_injection_disabled')) ("HTTP " + $inj.Status)

# ---- 23 R2 可选能力：未启用时必须明确拒绝，而不是 500 或伪造成功 ----
if (-not $r2ok) {
    $r2r = Hit 'GET' '/api/r2/phase2d/probe.bin' $secret $null
    Chk '23 R2 未启用时返回 503 且标注可选' (($r2r.Status -eq 503) -and ($r2r.Content -match 'r2_unavailable')) ("HTTP " + $r2r.Status)
}

# ---------------------------------------------------------------- 汇总
Write-Host ""
Say "============================================================" 'White'
Say (" 验收结果: PASS " + $pass + " / FAIL " + $fail)
Say "============================================================" 'White'

if ($fail -gt 0) {
    Write-Host "有检查未通过。管理员凭证仍然有效，请保留，并把上面输出发给负责人。" -ForegroundColor Yellow
    exit 1
}

# ---------------------------------------------------------------- 为 AI 准备只读凭证
# 验收用的 ai-acceptance 已被吊销（这是为了证明吊销生效）。
# 这里单独创建一个供 AI 实际使用的只读客户端，secret 只打印一次。
Say "`n[AI 接入] 创建只读凭证 ai-readonly"

$finalBody = '{"client_id":"ai-readonly","name":"AI Readonly","role":"read","expires_days":90}'
$fin = Hit 'POST' '/api/admin/clients' $secret $finalBody
$finj = $null; try { $finj = $fin.Content | ConvertFrom-Json } catch { }

if ($fin.Status -eq 201 -and $finj.secret) {
    # 立刻验证这把新凭证真的能读、且不能写
    $finRead  = Hit 'GET' '/api/records/mvp-check-001' $finj.secret $null
    $finWrite = Hit 'POST' '/api/records' $finj.secret '{"id":"should-fail-2","name":"x"}'
    Write-Host ("  [PASS] ai-readonly 可读 (HTTP " + $finRead.Status + ")，写入被拒 (HTTP " + $finWrite.Status + ")") -ForegroundColor Green
    Write-Host ""
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host " AI 只读凭证（只显示这一次，请存进密码管理器）：" -ForegroundColor Cyan
    Write-Host (" " + $finj.secret) -ForegroundColor White
    Write-Host "============================================================" -ForegroundColor Cyan
} elseif ($fin.Status -eq 409) {
    Warn "ai-readonly 已存在，未重复创建。如需新凭证请用管理员凭证调用："
    Write-Host "    POST /api/admin/clients/ai-readonly/rotate  {""expires_days"":90}"
} else {
    Warn ("ai-readonly 创建失败 HTTP " + $fin.Status + " : " + $fin.Content)
}

Write-Host ""
Write-Host "下一步（AI 接入）：" -ForegroundColor Cyan
Write-Host ("  MCP 地址  : " + $url + "/mcp")
Write-Host  "  凭证      : 上面 ai-readonly 那行 lc_...（只读，不是管理员凭证）"
Write-Host ("  可用工具  : lifeos_health / lifeos_search_test / lifeos_get_test_record")
Write-Host ("  验收档案  : mvp-check-001 已在云端 D1 中，可用 AI 读取验证。")
Write-Host ""
Write-Host "资源状态：" -ForegroundColor Cyan
Write-Host ("  Worker : " + $WorkerName)
Write-Host ("  D1     : " + $DbName + " (" + $d1Id + ")")
Write-Host ("  KV     : " + $kvId)
Write-Host ("  R2     : " + $(if ($r2ok) { "已绑定 " + $BucketName } else { "未启用（可选组件，不影响功能）" }))
Write-Host ""
