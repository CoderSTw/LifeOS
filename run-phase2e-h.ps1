# Phase 2E - Module H: Regression (re-run Phase 2B / 2C / 2D core checks under Phase 2E auth)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module H: Regression 2B/2C/2D'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN
$env:WRANGLER_SEND_METRICS = 'false'

function Sha($p) { return (Get-FileHash $p -Algorithm SHA256).Hash }

# ============================================================ Phase 2B
Note 'PHASE 2B: Worker 基础 HTTP'

$h1 = Api 'GET' '/health' $null
Show-Api $h1 'H1 GET /health（公开）'
V('H1 /health 返回 200', ($h1.Status -eq 200 -and $h1.Content -match '"status":"ok"'), ("HTTP {0}" -f $h1.Status))

$h2 = Api 'GET' '/other-path' $R
Show-Api $h2 'H2 GET /other-path'
V('H2 未知路径 404', ($h2.Status -eq 404 -and $h2.Content -match 'not_found'), ("HTTP {0}" -f $h2.Status))

$allOk = $true
for ($i = 1; $i -le 5; $i++) {
    $x = Api 'GET' '/health' $null
    if ($x.Status -ne 200) { $allOk = $false }
}
V('H3 连续 5 次 /health 均 200', $allOk, "5/5")

# ============================================================ Phase 2C
Note 'PHASE 2C: D1 test_people CRUD'

$p0 = Api 'GET' '/api/test-people' $R
$jp0 = J $p0.Content
V('H4 test_people 基线可读', ($p0.Status -eq 200 -and $jp0.count -ge 3), ("count=" + $(if($jp0){$jp0.count}else{'?'})))

$h5 = Api 'POST' '/api/test-people' $A '{"name":"回归测试人员","occupation":"回归","note":"phase2e regression"}'
Show-Api $h5 'H5 POST /api/test-people'
$jh5 = J $h5.Content
$h5id = if ($jh5) { $jh5.item.id } else { $null }
V('H5 创建成功 201', ($h5.Status -eq 201), ("HTTP {0} id={1}" -f $h5.Status, $h5id))

$h6 = Api 'GET' ('/api/test-people/' + $h5id) $R
$jh6 = J $h6.Content
V('H6 单条查询正确', ($h6.Status -eq 200 -and $jh6.name -eq '回归测试人员'), ("name=" + $(if($jh6){$jh6.name}else{'?'})))

$h7 = Api 'PUT' ('/api/test-people/' + $h5id) $A '{"note":"回归更新"}'
$jh7 = J $h7.Content
V('H7 更新成功', ($h7.Status -eq 200 -and $jh7.item.note -eq '回归更新'), ("note=" + $(if($jh7){$jh7.item.note}else{'?'})))

$h8 = Api 'DELETE' ('/api/test-people/' + $h5id) $A
V('H8 删除成功', ($h8.Status -eq 200), ("HTTP {0}" -f $h8.Status))
$h8b = Api 'GET' ('/api/test-people/' + $h5id) $R
V('H8b 删除后 404', ($h8b.Status -eq 404), ("HTTP {0}" -f $h8b.Status))

Note 'H9 CLI 与 API 交叉核对'
$cliOut = & npx.cmd wrangler d1 execute lifeos-cloud-test-db --local --command="SELECT COUNT(*) AS c FROM test_people;" 2>&1 | Out-String
$apiCount = (J (Api 'GET' '/api/test-people' $A).Content).count
$cliCount = -1
if ($cliOut -match '"c":\s*(\d+)') { $cliCount = [int]$Matches[1] }
L ("CLI count=" + $cliCount + " API count=" + $apiCount)
V('H9 CLI 与 API 计数一致', ($cliCount -eq $apiCount), ("{0} vs {1}" -f $cliCount, $apiCount))

# ============================================================ Phase 2D
Note 'PHASE 2D: R2 CRUD + SHA256'

$binPath = Join-Path $script:ROOT 'payload-r2-binary.bin'
$binHash = Sha $binPath
$binBytes = [System.IO.File]::ReadAllBytes($binPath)

$h10 = Api 'PUT' '/api/r2/phase2d/regress.bin' $A $null $binBytes 'application/octet-stream'
Show-Api $h10 'H10 PUT R2'
V('H10 R2 上传 201', ($h10.Status -eq 201), ("HTTP {0}" -f $h10.Status))

$dl = Join-Path $script:ROOT 'dl-regress.bin'
if (Test-Path $dl) { Remove-Item $dl -Force }
$h11 = Api 'GET' '/api/r2/phase2d/regress.bin' $R $null $null -OutFile $dl
$dlHash = if (Test-Path $dl) { Sha $dl } else { '' }
V('H11 R2 下载 SHA256 一致', ($dlHash -eq $binHash), ("sha 一致=" + ($dlHash -eq $binHash)))

$h12 = Api 'HEAD' '/api/r2/phase2d/regress.bin' $R
V('H12 R2 HEAD 元数据正确', ($h12.Status -eq 200 -and "$($h12.Headers['x-r2-size'])" -eq "$($binBytes.Length)"), ("size=" + $h12.Headers['x-r2-size']))

$h13 = Api 'DELETE' '/api/r2/phase2d/regress.bin' $A
V('H13 R2 删除 200', ($h13.Status -eq 200), ("HTTP {0}" -f $h13.Status))
$h13b = Api 'GET' '/api/r2/phase2d/regress.bin' $R
V('H13b R2 删除后 404', ($h13b.Status -eq 404), ("HTTP {0}" -f $h13b.Status))

Note 'PHASE 2D: KV CRUD + 批量'
$h14 = Api 'PUT' '/api/kv/phase2d:test:regress' $A '{"value":"REG_V1"}'
V('H14 KV 写入 200', ($h14.Status -eq 200), ("HTTP {0}" -f $h14.Status))
$h14b = Api 'GET' '/api/kv/phase2d:test:regress' $R
V('H14b KV 读取正确', ($h14b.Status -eq 200 -and $h14b.Content -match 'REG_V1'), ("HTTP {0}" -f $h14b.Status))
$h14c = Api 'PUT' '/api/kv/phase2d:test:regress' $A '{"value":"REG_V2"}'
$h14d = Api 'GET' '/api/kv/phase2d:test:regress' $R
V('H14c KV 更新生效', ($h14d.Content -match 'REG_V2'), "V2")
$h14e = Api 'DELETE' '/api/kv/phase2d:test:regress' $A
V('H14d KV 删除 200', ($h14e.Status -eq 200), ("HTTP {0}" -f $h14e.Status))

$h15 = Api 'POST' '/api/kv-batch/read' $R '{"keys":["phase2d:test:theme","phase2d:test:language","phase2d:test:feature"]}'
$jh15 = J $h15.Content
$found = 0
if ($jh15) { $found = @($jh15.items | Where-Object { $_.found }).Count }
V('H15 KV 批量读取 3/3', ($found -eq 3), ("found=" + $found))

Note 'PHASE 2D: D1 events + batch'
$h16 = Api 'GET' '/api/d1/test-events' $R
$jh16 = J $h16.Content
V('H16 test_events 可读', ($h16.Status -eq 200), ("count=" + $(if($jh16){$jh16.count}else{'?'})))

$h17 = Api 'POST' '/api/d1/test-events/batch' $A '{"items":[{"event_name":"phase2e-reg-A","event_type":"reg"},{"event_name":"phase2e-reg-B","event_type":"reg"}]}'
V('H17 D1 batch 写入 201', ($h17.Status -eq 201), ("HTTP {0}" -f $h17.Status))

$beforeFail = (J (Api 'GET' '/api/d1/test-events' $R).Content).count
$h18 = Api 'POST' '/api/d1/test-events/batch-fail' $A '{"marker":"phase2eregprobe"}'
$afterFail = (J (Api 'GET' '/api/d1/test-events' $R).Content).count
V('H18 失败 batch 500', ($h18.Status -eq 500), ("HTTP {0}" -f $h18.Status))
V('H18b 失败 batch 完全回滚', ($beforeFail -eq $afterFail), ("{0} -> {1}" -f $beforeFail, $afterFail))

Note 'PHASE 2D: 三存储联合（旧接口）'
$null = Api 'DELETE' '/api/records/phase2e-reg-int' $A
$h19 = Api 'POST' '/api/integration/test-record' $A '{"id":"phase2e-reg-int","name":"回归联合记录","note":"phase2e"}'
Show-Api $h19 'H19 POST /api/integration/test-record'
V('H19 旧联合接口 201', ($h19.Status -eq 201), ("HTTP {0}" -f $h19.Status))
$h20 = Api 'GET' '/api/integration/test-record/phase2e-reg-int' $R
$jh20 = J $h20.Content
V('H20 旧联合接口读取一致', ($jh20 -and $jh20.all_present -and $jh20.consistent_across_stores), ("all_present=" + $(if($jh20){$jh20.all_present}else{'?'})))

Note 'PHASE 2D: 错误处理回归'
$h21 = Api 'POST' '/api/integration/test-record' $A '{bad json'
V('H21 非法 JSON 400', ($h21.Status -eq 400), ("HTTP {0}" -f $h21.Status))
$big = New-Object byte[] (1024 * 1024 + 2048)
$h22 = Api 'PUT' '/api/r2/phase2d/over.bin' $A $null $big 'application/octet-stream'
V('H22 超限上传 413', ($h22.Status -eq 413), ("HTTP {0}" -f $h22.Status))
$h23 = Api 'GET' '/api/r2/secret/x.txt' $R
V('H23 R2 key 越界 400', ($h23.Status -eq 400), ("HTTP {0}" -f $h23.Status))
$h24 = Api 'GET' '/api/kv/other:key' $R
V('H24 KV key 越界 400', ($h24.Status -eq 400), ("HTTP {0}" -f $h24.Status))

Note 'PHASE 2C 数据保护复核'
$h25 = Api 'GET' '/api/test-people' $A
$jh25 = J $h25.Content
$names = ($jh25.items | ForEach-Object { $_.name }) -join ','
L ("people = " + $names)
V('H25 Phase 2C 三名虚构人员仍在', ($jh25.count -ge 3 -and $names.Contains('林小明')), ("count=" + $jh25.count))

Note '清理回归测试数据'
$null = Api 'DELETE' '/api/records/phase2e-reg-int' $A
$left = J (Api 'GET' '/api/d1/test-events' $R).Content
L ("final test_events count = " + $(if($left){$left.count}else{'?'}))

$summary = Finish-Suite 'phase2e-log-h'
