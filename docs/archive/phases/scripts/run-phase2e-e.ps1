# Phase 2E - Module E: Concurrency
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module E: Concurrency'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN

function Cleanup-Records($prefix) {
    $list = J (Api 'GET' '/api/records' $A).Content
    if ($list) {
        foreach ($rec in $list.items) {
            if ($rec.id -like ($prefix + '*')) { $null = Api 'DELETE' ('/api/records/' + $rec.id) $A }
        }
    }
}

# ============================================================ 并发读
foreach ($n in @(5, 10, 20)) {
    Note ("E-READ-" + $n + ": " + $n + " 并发读取")
    $res = Concurrent-Requests -Method 'GET' -Path '/api/records' -Token $R -Count $n
    $dist = Status-Distribution $res.Results
    $ok = @($res.Results | Where-Object { $_.Status -eq 200 }).Count
    $bad = @($res.Results | Where-Object { $_.Status -ge 500 }).Count
    L ("count={0} elapsed={1}ms dist={2} ok={3} 5xx={4}" -f $res.Count, $res.ElapsedMs, $dist, $ok, $bad)
    V(("E1-" + $n + " 并发读 全部 200"), (($ok -eq $n) -and ($bad -eq 0)), ("ok={0}/{1} dist={2} {3}ms" -f $ok, $n, $dist, $res.ElapsedMs))
}

# ============================================================ 并发创建（不同 ID）
Note 'E4: 10 并发创建不同 ID'
Cleanup-Records 'phase2e-cc-'
$bodies = @()
for ($i = 1; $i -le 10; $i++) {
    $bodies += (@{ id = ("phase2e-cc-{0:D3}" -f $i); name = ("并发创建-{0}" -f $i); note = "并发测试" } | ConvertTo-Json -Compress)
}
$res4 = Concurrent-Requests -Method 'POST' -Path '/api/records' -Token $W -BodyTexts $bodies -Count 10
$dist4 = Status-Distribution $res4.Results
$ok4 = @($res4.Results | Where-Object { $_.Status -eq 201 }).Count
L ("count=10 elapsed={0}ms dist={1} created={2}" -f $res4.ElapsedMs, $dist4, $ok4)
V('E4 并发创建 10 条全部成功', ($ok4 -eq 10), ("201={0}/10 dist={1} {2}ms" -f $ok4, $dist4, $res4.ElapsedMs))

$list4 = J (Api 'GET' '/api/records' $A).Content
$ccCount = 0
if ($list4) { $ccCount = @($list4.items | Where-Object { $_.id -like 'phase2e-cc-*' }).Count }
V('E4b 无重复记录', ($ccCount -eq 10), ("实际记录数=" + $ccCount))

$incons = 0
foreach ($i in 1..10) {
    $id = ("phase2e-cc-{0:D3}" -f $i)
    $cj = J (Api 'GET' ("/api/records/" + $id + "/consistency") $R).Content
    if (-not ($cj -and $cj.all_three_equal)) { $incons++ }
}
V('E4c 并发创建后三存储一致', ($incons -eq 0), ("不一致=" + $incons + "/10"))

# ============================================================ 同一 ID 并发写
Note 'E5: 10 并发写同一 ID'
$null = Api 'DELETE' '/api/records/phase2e-cc-same' $A
$sameBodies = @()
for ($i = 1; $i -le 10; $i++) {
    $sameBodies += (@{ id = 'phase2e-cc-same'; name = '并发同ID'; note = ("写入者-" + $i) } | ConvertTo-Json -Compress)
}
$res5 = Concurrent-Requests -Method 'POST' -Path '/api/records' -Token $W -BodyTexts $sameBodies -Count 10
$dist5 = Status-Distribution $res5.Results
$s201 = @($res5.Results | Where-Object { $_.Status -eq 201 }).Count
$s409 = @($res5.Results | Where-Object { $_.Status -eq 409 }).Count
$s5xx = @($res5.Results | Where-Object { $_.Status -ge 500 }).Count
L ("count=10 elapsed={0}ms dist={1} 201={2} 409={3} 5xx={4}" -f $res5.ElapsedMs, $dist5, $s201, $s409, $s5xx)
V('E5 同 ID 并发写 无 5xx', ($s5xx -eq 0), ("dist=" + $dist5))
V('E5b 同 ID 并发创建仅一个成功（其余 409）', ($s201 -eq 1 -and $s409 -eq 9), ("201={0} 409={1}" -f $s201, $s409))

$sameCons = J (Api 'GET' '/api/records/phase2e-cc-same/consistency' $R).Content
V('E5c 同 ID 并发写后三存储仍一致', ($sameCons -and $sameCons.all_three_equal), ("all_three_equal=" + $(if($sameCons){$sameCons.all_three_equal}else{'?'})))
$sameRec = J (Api 'GET' '/api/records/phase2e-cc-same' $R).Content
$sameNote = ''
if ($sameRec -and $sameRec.records -and $sameRec.records.d1) { $sameNote = [string]$sameRec.records.d1.note }
L ("最终 note = " + $sameNote + "（后写覆盖，属预期）")

# ============================================================ 并发更新
Note 'E6: 10 并发更新同一 ID'
$updBodies = @()
for ($i = 1; $i -le 10; $i++) {
    $updBodies += (@{ name = '并发更新'; note = ("更新者-" + $i) } | ConvertTo-Json -Compress)
}
$res6 = Concurrent-Requests -Method 'PUT' -Path '/api/records/phase2e-cc-same' -Token $W -BodyTexts $updBodies -Count 10
$dist6 = Status-Distribution $res6.Results
$u5xx = @($res6.Results | Where-Object { $_.Status -ge 500 }).Count
L ("count=10 elapsed={0}ms dist={1}" -f $res6.ElapsedMs, $dist6)
V('E6 并发更新 无 5xx', ($u5xx -eq 0), ("dist=" + $dist6))

$updCons = J (Api 'GET' '/api/records/phase2e-cc-same/consistency' $R).Content
V('E6b 并发更新后三存储一致', ($updCons -and $updCons.all_three_equal), ("mismatched=" + $(if($updCons){(@($updCons.mismatched_fields) -join ',')}else{'?'})))

# ============================================================ 并发删除
Note 'E7: 10 并发删除同一 ID'
$res7 = Concurrent-Requests -Method 'DELETE' -Path '/api/records/phase2e-cc-same' -Token $A -Count 10
$dist7 = Status-Distribution $res7.Results
$d5xx = @($res7.Results | Where-Object { $_.Status -ge 500 }).Count
L ("count=10 elapsed={0}ms dist={1}" -f $res7.ElapsedMs, $dist7)
V('E7 并发删除 无 5xx', ($d5xx -eq 0), ("dist=" + $dist7))
$after7 = Api 'GET' '/api/records/phase2e-cc-same' $R
V('E7b 并发删除后记录不存在', ($after7.Status -eq 404), ("HTTP " + $after7.Status))

# ============================================================ 并发联合操作
Note 'E8: 5 并发三存储联合操作'
$opBodies = @()
for ($i = 1; $i -le 5; $i++) {
    $opBodies += (@{
        operation_id = ("phase2e-cc-op-{0}" -f $i)
        record = @{ id = ("phase2e-cc-oprec-{0}" -f $i); name = ("并发联合-{0}" -f $i); note = "并发" }
    } | ConvertTo-Json -Compress -Depth 5)
}
$env:WRANGLER_SEND_METRICS = 'false'
$null = & npx.cmd wrangler d1 execute lifeos-cloud-test-db --local --command="DELETE FROM test_operations WHERE operation_id LIKE 'phase2e-cc-op-%';" 2>&1
$res8 = Concurrent-Requests -Method 'POST' -Path '/api/integration/ops' -Token $W -BodyTexts $opBodies -Count 5
$dist8 = Status-Distribution $res8.Results
$o5xx = @($res8.Results | Where-Object { $_.Status -ge 500 }).Count
$o201 = @($res8.Results | Where-Object { $_.Status -eq 201 }).Count
L ("count=5 elapsed={0}ms dist={1}" -f $res8.ElapsedMs, $dist8)
V('E8 并发联合操作 无 5xx', ($o5xx -eq 0), ("dist=" + $dist8))
V('E8b 并发联合操作 全部 committed', ($o201 -eq 5), ("201={0}/5" -f $o201))

$incons8 = 0
foreach ($i in 1..5) {
    $cj = J (Api 'GET' ("/api/records/phase2e-cc-oprec-" + $i + "/consistency") $R).Content
    if (-not ($cj -and $cj.all_three_equal)) { $incons8++ }
}
V('E8c 并发联合后三存储一致', ($incons8 -eq 0), ("不一致=" + $incons8 + "/5"))

# ============================================================ 收尾
Note 'E9: 收尾清理'
Cleanup-Records 'phase2e-cc-'
$left = J (Api 'GET' '/api/records' $A).Content
$leftCount = 0
if ($left) { $leftCount = @($left.items | Where-Object { $_.id -like 'phase2e-cc-*' }).Count }
V('E9 并发测试数据已清理', ($leftCount -eq 0), ("残留=" + $leftCount))

Note 'E10: 并发期间服务端错误检查'
$errs = Api 'GET' '/api/admin/stats' $A
L ("final stats = " + $errs.Content)

$summary = Finish-Suite 'phase2e-log-e'
