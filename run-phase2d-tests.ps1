$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$BASE = 'http://127.0.0.1:8787'
$ROOT = $PSScriptRoot
$script:log = New-Object System.Collections.Generic.List[string]
$script:verdicts = New-Object System.Collections.Generic.List[object]

function L($s) { $script:log.Add([string]$s) }
function P($s) { Write-Host $s }

function Verdict($name, $ok, $detail) {
    $script:verdicts.Add([pscustomobject]@{ Item = $name; Pass = $ok; Detail = $detail })
    $mark = if ($ok) { 'PASS' } else { 'FAIL' }
    Write-Host ("  [{0}] {1,-40} {2}" -f $mark, $name, $detail)
}

function Utf8Bytes($text) { return [System.Text.Encoding]::UTF8.GetBytes($text) }
function Sha256File($path) { return (Get-FileHash $path -Algorithm SHA256).Hash }
function ReadUtf8($path) { return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8) }

# 统一请求封装：记录方法/URL/请求体/状态码/响应/耗时
function Api {
    param(
        [string]$Method,
        [string]$Path,
        [byte[]]$BodyBytes = $null,
        [string]$BodyLabel = '',
        [string]$ContentType = 'application/json; charset=utf-8',
        [string]$OutFile = $null
    )
    $url = $BASE + $Path
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $status = -1; $content = ''; $note = ''; $hdrs = @{}
    try {
        $p = @{ Uri = $url; Method = $Method; UseBasicParsing = $true; TimeoutSec = 30 }
        if ($null -ne $BodyBytes) {
            $p['Body'] = $BodyBytes
            $p['ContentType'] = $ContentType
        }
        if (-not [string]::IsNullOrEmpty($OutFile)) {
            $p['OutFile'] = $OutFile
            $r = Invoke-WebRequest @p
            # PS 5.1 在 -OutFile 模式下 StatusCode 常为 0；未抛异常即代表 2xx。
            $status = if ($r.StatusCode -gt 0) { [int]$r.StatusCode } else { 200 }
            $hdrs = $r.Headers
            $len = 0
            if (Test-Path $OutFile) { $len = (Get-Item $OutFile).Length }
            $content = "<binary saved: $len bytes, SHA256=$(Sha256File $OutFile)>"
            $note = 'STATUS inferred from success (-OutFile mode, PS 5.1)'
        } else {
            $r = Invoke-WebRequest @p
            $status = [int]$r.StatusCode
            $hdrs = $r.Headers
            $content = $r.Content
            if ($r.Headers['Content-Type']) { $note = 'CT=' + $r.Headers['Content-Type'] }
        }
    } catch {
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
        $content = $_.ErrorDetails.Message
        if (-not $content) { $content = '<no body>' }
    }
    $sw.Stop()
    return [pscustomobject]@{
        Method = $Method; Path = $Path; Url = $url; BodyLabel = $BodyLabel
        Status = $status; Content = $content; Note = $note; Headers = $hdrs
        Ms = [math]::Round($sw.Elapsed.TotalMilliseconds, 0)
    }
}

function Show($r, $label) {
    L ''
    L "### $label"
    L "METHOD  : $($r.Method)"
    L "URL     : $($r.Url)"
    if ($r.BodyLabel) { L "REQBODY : $($r.BodyLabel)" }
    L "STATUS  : $($r.Status)"
    L "TIME    : $($r.Ms) ms"
    if ($r.Note) { L "NOTE    : $($r.Note)" }
    if ($r.Method -eq 'HEAD' -and $r.Headers) {
        L "RESP    : <HEAD 无 body，元数据见下列响应头>"
        foreach ($k in @('x-r2-key','x-r2-size','x-r2-etag','x-r2-content-type','x-r2-test-phase')) {
            if ($r.Headers[$k]) { L ("HEADER  : {0} = {1}" -f $k, $r.Headers[$k]) }
        }
    } else {
        L "RESP    : $($r.Content)"
    }
}

function Expect($r, $label, $wantStatus) {
    Show $r $label
    $ok = ($r.Status -eq $wantStatus)
    Verdict $label $ok ("HTTP {0} (expect {1})" -f $r.Status, $wantStatus)
    return $ok
}

# ================================================================ START
L '=================================================================='
L ' LifeOS Phase 2D - 本地三存储综合验证 (RUN 1)'
L (' Timestamp: ' + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'))
L ' Base URL : http://127.0.0.1:8787'
L ' Stores   : D1 (env.DB) / KV (env.KV) / R2 (env.BUCKET)  全部 local'
L '=================================================================='

P '=== RUN 1 ==='

# ---------- 0. health ----------
L ''
L '================ SECTION 0: HEALTH ================'
$h = Api 'GET' '/health'
Show $h 'S0 GET /health'
Verdict 'Health 200' ($h.Status -eq 200) "HTTP $($h.Status)"

# ---------- 1. R2 ----------
L ''
L '================ SECTION 1: R2 ================'

$textPath = Join-Path $ROOT 'payload-r2-text.txt'
$binPath  = Join-Path $ROOT 'payload-r2-binary.bin'
$v2Path   = Join-Path $ROOT 'payload-r2-text-v2.txt'

$textHash = Sha256File $textPath
$binHash  = Sha256File $binPath
$v2Hash   = Sha256File $v2Path
$textLen  = (Get-Item $textPath).Length
$binLen   = (Get-Item $binPath).Length
$v2Len    = (Get-Item $v2Path).Length

L ''
L "LOCAL PAYLOAD HASHES:"
L "  payload-r2-text.txt      $textLen bytes  SHA256=$textHash"
L "  payload-r2-binary.bin    $binLen bytes  SHA256=$binHash"
L "  payload-r2-text-v2.txt   $v2Len bytes  SHA256=$v2Hash"

# 1.1 上传文本
$r1 = Api 'PUT' '/api/r2/phase2d/test.txt' (Utf8Bytes (ReadUtf8 $textPath)) "text payload, $textLen bytes" 'text/plain; charset=utf-8'
Show $r1 'S1.1 PUT /api/r2/phase2d/test.txt (text, ~1KB)'
Verdict 'R2 上传文本' ($r1.Status -eq 201) "HTTP $($r1.Status)"

# 1.2 HEAD
$r2 = Api 'HEAD' '/api/r2/phase2d/test.txt'
Show $r2 'S1.2 HEAD /api/r2/phase2d/test.txt'
$headSize = $r2.Headers['x-r2-size']
$headPhase = $r2.Headers['x-r2-test-phase']
$headCt = $r2.Headers['x-r2-content-type']
$r2ok = ($r2.Status -eq 200) -and ("$headSize" -eq "$textLen") -and ("$headPhase" -eq 'phase2d')
Verdict 'R2 HEAD 元数据' $r2ok "size=$headSize (expect $textLen), test-phase=$headPhase, CT=$headCt"

# 1.2b 元数据 JSON 视图
$r2b = Api 'GET' '/api/r2/phase2d/test.txt?meta=1'
Show $r2b 'S1.2b GET /api/r2/phase2d/test.txt?meta=1 (JSON metadata)'
$r2bok = $false
if ($r2b.Status -eq 200) { try { $j = $r2b.Content | ConvertFrom-Json; $r2bok = ($j.size -eq $textLen) } catch {} }
Verdict 'R2 元数据 JSON 视图' $r2bok "size 一致"

# 1.3 下载并比对 SHA256
$dlText = Join-Path $ROOT 'dl-text.txt'
$r3 = Api 'GET' '/api/r2/phase2d/test.txt' -OutFile $dlText
Show $r3 'S1.3 GET /api/r2/phase2d/test.txt (download)'
$dlTextHash = Sha256File $dlText
L "  SHA256 上传前: $textHash"
L "  SHA256 下载后: $dlTextHash"
Verdict 'R2 文本 SHA256 一致' ($dlTextHash -eq $textHash) "上传前 == 下载后"

# 1.4 上传二进制
$binBytes = [System.IO.File]::ReadAllBytes($binPath)
$r4 = Api 'PUT' '/api/r2/phase2d/test.bin' $binBytes "binary payload, $binLen bytes" 'application/octet-stream'
Show $r4 'S1.4 PUT /api/r2/phase2d/test.bin (binary, 64KB)'
Verdict 'R2 上传二进制' ($r4.Status -eq 201) "HTTP $($r4.Status)"

# 1.5 下载二进制比对
$dlBin = Join-Path $ROOT 'dl-binary.bin'
$r5 = Api 'GET' '/api/r2/phase2d/test.bin' -OutFile $dlBin
Show $r5 'S1.5 GET /api/r2/phase2d/test.bin (download)'
$dlBinHash = Sha256File $dlBin
L "  SHA256 上传前: $binHash"
L "  SHA256 下载后: $dlBinHash"
Verdict 'R2 二进制 SHA256 一致' ($dlBinHash -eq $binHash) "上传前 == 下载后"

# 1.6 覆盖
$r6 = Api 'PUT' '/api/r2/phase2d/test.txt' (Utf8Bytes (ReadUtf8 $v2Path)) "v2 payload, $v2Len bytes" 'text/plain; charset=utf-8'
Show $r6 'S1.6 PUT /api/r2/phase2d/test.txt (OVERWRITE with v2)'
Verdict 'R2 覆盖写入' ($r6.Status -eq 201) "HTTP $($r6.Status)"

# 1.7 覆盖后读取
$dlText2 = Join-Path $ROOT 'dl-text-v2.txt'
$r7 = Api 'GET' '/api/r2/phase2d/test.txt' -OutFile $dlText2
Show $r7 'S1.7 GET after overwrite'
$dlText2Hash = Sha256File $dlText2
$dlText2Body = ReadUtf8 $dlText2
L "  SHA256 期望(v2): $v2Hash"
L "  SHA256 实际    : $dlText2Hash"
L "  内容: $($dlText2Body.Trim())"
$overwriteOk = ($dlText2Hash -eq $v2Hash) -and ($dlText2Hash -ne $textHash)
Verdict 'R2 覆盖生效（返回新内容）' $overwriteOk "SHA256 == v2 且 != v1"

# 1.8 删除
$r8 = Api 'DELETE' '/api/r2/phase2d/test.txt'
Show $r8 'S1.8 DELETE /api/r2/phase2d/test.txt'
Verdict 'R2 删除' ($r8.Status -eq 200) "HTTP $($r8.Status)"

# 1.9 删除后 GET 404
$r9 = Api 'GET' '/api/r2/phase2d/test.txt'
Show $r9 'S1.9 GET after delete (expect 404)'
Verdict 'R2 删除后 404' ($r9.Status -eq 404) "HTTP $($r9.Status)"

# 1.10 不存在对象
$r10 = Api 'GET' '/api/r2/phase2d/never-existed.txt'
Show $r10 'S1.10 GET nonexistent object (expect 404)'
Verdict 'R2 不存在对象 404' ($r10.Status -eq 404) "HTTP $($r10.Status)"

# 1.11 前缀越界
$r11 = Api 'GET' '/api/r2/secret/other.txt'
Show $r11 'S1.11 GET key outside phase2d/ prefix (expect 400)'
Verdict 'R2 key 前缀隔离' ($r11.Status -eq 400) "HTTP $($r11.Status)"

# 1.12 超限上传 (2 MB)
$bigBytes = New-Object byte[] (2 * 1024 * 1024)
$r12 = Api 'PUT' '/api/r2/phase2d/too-big.bin' $bigBytes '2 MB payload (over 1 MB limit)' 'application/octet-stream'
Show $r12 'S1.12 PUT 2MB payload (expect 413)'
Verdict 'R2 超限上传 413' ($r12.Status -eq 413) "HTTP $($r12.Status)"

# ---------- 2. KV ----------
L ''
L '================ SECTION 2: KV ================'

$r20 = Api 'PUT' '/api/kv/phase2d:test:config' (Utf8Bytes '{"value":"KV_LOCAL_TEST_V1"}') '{"value":"KV_LOCAL_TEST_V1"}'
Show $r20 'S2.1 PUT phase2d:test:config = V1'
Verdict 'KV 写入' ($r20.Status -eq 200) "HTTP $($r20.Status)"

$r21 = Api 'GET' '/api/kv/phase2d:test:config'
Show $r21 'S2.2 GET phase2d:test:config'
$kv1ok = ($r21.Status -eq 200) -and ($r21.Content -match 'KV_LOCAL_TEST_V1')
Verdict 'KV 读取 V1' $kv1ok "HTTP $($r21.Status)"

$r22 = Api 'PUT' '/api/kv/phase2d:test:config' (Utf8Bytes '{"value":"KV_LOCAL_TEST_V2"}') '{"value":"KV_LOCAL_TEST_V2"}'
Show $r22 'S2.3 PUT phase2d:test:config = V2 (update)'
Verdict 'KV 更新' ($r22.Status -eq 200) "HTTP $($r22.Status)"

$r23 = Api 'GET' '/api/kv/phase2d:test:config'
Show $r23 'S2.4 GET after update'
$kv2ok = ($r23.Status -eq 200) -and ($r23.Content -match 'KV_LOCAL_TEST_V2')
Verdict 'KV 更新生效' $kv2ok "返回 V2"

# 批量写入
$batchWriteBody = '{"items":[{"key":"phase2d:test:theme","value":"dark"},{"key":"phase2d:test:language","value":"zh-CN"},{"key":"phase2d:test:feature","value":"integration-enabled"}]}'
$r24 = Api 'POST' '/api/kv-batch/write' (Utf8Bytes $batchWriteBody) $batchWriteBody
Show $r24 'S2.5 POST /api/kv-batch/write (3 keys)'
Verdict 'KV 批量写入' ($r24.Status -eq 200) "HTTP $($r24.Status)"

# 批量读取
$batchReadBody = '{"keys":["phase2d:test:theme","phase2d:test:language","phase2d:test:feature","phase2d:test:config"]}'
$r25 = Api 'POST' '/api/kv-batch/read' (Utf8Bytes $batchReadBody) $batchReadBody
Show $r25 'S2.6 POST /api/kv-batch/read (4 keys)'
$kvBatchOk = $false
if ($r25.Status -eq 200) { try { $j = $r25.Content | ConvertFrom-Json; $kvBatchOk = ($j.items | Where-Object { $_.found }).Count -eq 4 } catch {} }
Verdict 'KV 批量读取 4/4' $kvBatchOk "全部 found"

# 单条读取 theme
$r26 = Api 'GET' '/api/kv/phase2d:test:theme'
Show $r26 'S2.7 GET phase2d:test:theme'
Verdict 'KV 单条读取 theme' (($r26.Status -eq 200) -and ($r26.Content -match 'dark')) "HTTP $($r26.Status)"

# 删除 config
$r27 = Api 'DELETE' '/api/kv/phase2d:test:config'
Show $r27 'S2.8 DELETE phase2d:test:config'
Verdict 'KV 删除' ($r27.Status -eq 200) "HTTP $($r27.Status)"

$r28 = Api 'GET' '/api/kv/phase2d:test:config'
Show $r28 'S2.9 GET after delete (expect 404)'
Verdict 'KV 删除后 404' ($r28.Status -eq 404) "HTTP $($r28.Status)"

# ---------- 3. D1 events ----------
L ''
L '================ SECTION 3: D1 test_events ================'

$r30 = Api 'GET' '/api/d1/test-events'
Show $r30 'S3.1 GET /api/d1/test-events (baseline)'
$baseCount = -1
if ($r30.Status -eq 200) { try { $baseCount = ($r30.Content | ConvertFrom-Json).count } catch {} }
L "  baseline count = $baseCount"

# 3.2 batch 插入 3 条
$evBatch = '{"items":[{"event_name":"phase2d-event-A","event_type":"batch"},{"event_name":"phase2d-event-B","event_type":"batch"},{"event_name":"phase2d-event-C","event_type":"batch"}]}'
$r31 = Api 'POST' '/api/d1/test-events/batch' (Utf8Bytes $evBatch) $evBatch
Show $r31 'S3.2 POST /api/d1/test-events/batch (3 events)'
Verdict 'D1 batch 写入 3 条' ($r31.Status -eq 201) "HTTP $($r31.Status)"

$r32 = Api 'GET' '/api/d1/test-events'
Show $r32 'S3.3 GET /api/d1/test-events (after batch)'
$afterCount = -1
if ($r32.Status -eq 200) { try { $afterCount = ($r32.Content | ConvertFrom-Json).count } catch {} }
L "  after count = $afterCount (expect $($baseCount + 3))"
Verdict 'D1 batch 三条均存在' ($afterCount -eq ($baseCount + 3)) "$baseCount -> $afterCount"

# 3.4 受控失败 batch
$failBody = '{"marker":"rollbackprobe"}'
$r33 = Api 'POST' '/api/d1/test-events/batch-fail' (Utf8Bytes $failBody) $failBody
Show $r33 'S3.4 POST /api/d1/test-events/batch-fail (statement 2 引用不存在的表)'
Verdict 'D1 失败 batch 返回 500' ($r33.Status -eq 500) "HTTP $($r33.Status)"

$r34 = Api 'GET' '/api/d1/test-events'
Show $r34 'S3.5 GET /api/d1/test-events (after failed batch)'
$failAfterCount = -1
if ($r34.Status -eq 200) { try { $failAfterCount = ($r34.Content | ConvertFrom-Json).count } catch {} }
L "  count before failed batch = $afterCount"
L "  count after  failed batch = $failAfterCount"
$probeRows = 0
if ($r34.Status -eq 200) { try { $probeRows = (($r34.Content | ConvertFrom-Json).items | Where-Object { $_.event_name -like 'rollbackprobe-*' }).Count } catch {} }
L "  rollbackprobe-* 行数 = $probeRows"
Verdict 'D1 batch 原子性（回滚）' (($failAfterCount -eq $afterCount) -and ($probeRows -eq 0)) "count 不变且无残留探针行"

# ---------- 4. 三存储联合 ----------
L ''
L '================ SECTION 4: 三存储联合 ================'

$intBody = '{"id":"phase2d-integration-001","name":"虚构联合测试记录","note":"仅用于本地综合验证"}'
$r40 = Api 'POST' '/api/integration/test-record' (Utf8Bytes $intBody) $intBody
Show $r40 'S4.1 POST /api/integration/test-record'
Verdict '联合写入 三存储' ($r40.Status -eq 201) "HTTP $($r40.Status)"

$r41 = Api 'GET' '/api/integration/test-record/phase2d-integration-001'
Show $r41 'S4.2 GET /api/integration/test-record/phase2d-integration-001'
$intOk = $false; $intConsistent = $false
if ($r41.Status -eq 200) {
    try {
        $j = $r41.Content | ConvertFrom-Json
        $intOk = $j.all_present
        $intConsistent = $j.consistent_across_stores
    } catch {}
}
Verdict '联合读取 三存储齐全' $intOk "all_present"
Verdict '联合记录 跨存储一致' $intConsistent "consistent_across_stores"

# ---------- 5. 状态快照 ----------
L ''
L '================ SECTION 5: STATE SNAPSHOT ================'

$snap = [ordered]@{}
$d1 = Api 'GET' '/api/d1/test-events'
$snap.d1_events = $d1.Content
$kvKeys = '{"keys":["phase2d:test:theme","phase2d:test:language","phase2d:test:feature"]}'
$kv = Api 'POST' '/api/kv-batch/read' (Utf8Bytes $kvKeys) $kvKeys
$snap.kv = $kv.Content
$h1 = Api 'GET' '/api/r2/phase2d/test.bin?meta=1'
$snap.r2_bin_meta = $h1.Content
$dlb = Join-Path $ROOT 'dl-binary-run1.bin'
$g1 = Api 'GET' '/api/r2/phase2d/test.bin' -OutFile $dlb
$snap.r2_bin_sha256 = Sha256File $dlb
$snap.r2_bin_expected_sha256 = $binHash
$snap.integration = $r41.Content
$snap.people = (Api 'GET' '/api/test-people').Content

foreach ($k in $snap.Keys) { L ''; L "--- $k ---"; L $snap[$k] }

$snapJson = $snap | ConvertTo-Json -Depth 6
$enc = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $ROOT 'phase2d-state-run1.json'), $snapJson, $enc)

Verdict 'R2 二进制 SHA256 复检' ($snap.r2_bin_sha256 -eq $binHash) "run1 末次下载 == 原始"

# ---------- 汇总 ----------
L ''
L '================ VERDICT SUMMARY ================'
$pass = ($script:verdicts | Where-Object { $_.Pass }).Count
$fail = ($script:verdicts | Where-Object { -not $_.Pass }).Count
L "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
foreach ($v in $script:verdicts) {
    $m = if ($v.Pass) { 'PASS' } else { 'FAIL' }
    L ("[{0}] {1,-40} {2}" -f $m, $v.Item, $v.Detail)
}

$outFile = Join-Path $ROOT 'phase2d-http-log-run1.txt'
[System.IO.File]::WriteAllText($outFile, ($script:log -join "`r`n"), $enc)

Write-Host ''
Write-Host "TOTAL=$($script:verdicts.Count)  PASS=$pass  FAIL=$fail"
Write-Host "Saved: $outFile"
