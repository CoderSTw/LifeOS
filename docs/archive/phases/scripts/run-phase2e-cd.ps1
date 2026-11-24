# Phase 2E - Module C (Unified data model) + Module D (Cross-store compensation)
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module C+D: Unified Model & Compensation'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN

function New-Rec($id, $name, $note) {
    return (@{ id = $id; name = $name; note = $note } | ConvertTo-Json -Compress)
}

# ============================================================ MODULE C
Note 'MODULE C: UNIFIED DATA MODEL'

# 预清理：删除权限测试(Module B)留下的 test_people 记录，恢复 Phase 2C 基线
$pl0 = J (Api 'GET' '/api/test-people' $A).Content
if ($pl0) {
    foreach ($p in $pl0.items) {
        if ($p.name -like '权限测试-*') {
            $null = Api 'DELETE' ('/api/test-people/' + $p.id) $A
            L ("pre-cleanup: deleted test_people id=" + $p.id + " name=" + $p.name)
        }
    }
}

# 测试数据：中文 / 特殊字符 / 空字符串 / 长文本
$longNote = ('长文本完整性测试-' * 150)   # 约 1200 字符（中文）
$specName = '特殊字符 <>&"' + "'" + '\ / 中文·标点'
$specNote = "第一行`n第二行	制表符`r`n第三行 emoji 😀 与反斜杠 \\ 与引号 `"q`""

$cases = @(
    @{ id = 'phase2e-rec-cn';      name = '中文记录·测试';  note = '包含中文与全角标点：，。！？；、' ; label = 'C1 中文记录' },
    @{ id = 'phase2e-rec-special'; name = $specName;        note = $specNote;                        label = 'C2 特殊字符记录' },
    @{ id = 'phase2e-rec-empty';   name = '空备注记录';      note = '';                               label = 'C3 空字符串备注' },
    @{ id = 'phase2e-rec-long';    name = '长文本记录';      note = $longNote;                        label = 'C4 长文本备注' }
)

$created = @{}
foreach ($c in $cases) {
    # 先清理同名残留（幂等）
    $null = Api 'DELETE' ('/api/records/' + $c.id) $A
    $body = New-Rec $c.id $c.name $c.note
    $resp = Api 'POST' '/api/records' $W $body
    Show-Api $resp ($c.label + ' POST /api/records')
    $j = J $resp.Content
    $ok = ($resp.Status -eq 201) -and $j -and $j.comparison -and $j.comparison.all_three_equal
    V(($c.label + ' 创建并三存储一致'), $ok, ("HTTP {0} all_three_equal={1}" -f $resp.Status, $(if($j){$j.comparison.all_three_equal}else{'?'})))
    $created[$c.id] = $c
}

# C5 逐字段比较
Note 'C5 逐字段比较（5 个字段 × 4 条记录）'
foreach ($c in $cases) {
    $cons = Api 'GET' ('/api/records/' + $c.id + '/consistency') $R
    $j = J $cons.Content
    $fieldCount = 0; $eqCount = 0; $mismatch = @()
    if ($j -and $j.per_field) {
        $fieldCount = @($j.per_field).Count
        foreach ($f in $j.per_field) {
            if ($f.equal) { $eqCount++ } else { $mismatch += $f.field }
        }
    }
    L ''
    L ("### " + $c.id + " per-field")
    if ($j) { foreach ($f in $j.per_field) { L ("  {0,-12} d1={1} | kv={2} | r2={3} | equal={4}" -f $f.field, $f.d1, $f.kv, $f.r2, $f.equal) } }
    $ok = ($cons.Status -eq 200) -and ($fieldCount -eq 5) -and ($eqCount -eq 5)
    V(($c.id + ' 五字段全等'), $ok, ("{0}/5 字段相等, mismatch=[{1}]" -f $eqCount, ($mismatch -join ',')))
}

# C6 内容逐字节还原（note 原样）
Note 'C6 note 原样还原（含换行/制表符/emoji）'
$one = Api 'GET' '/api/records/phase2e-rec-special' $R
$jOne = J $one.Content
$noteBack = ''
if ($jOne -and $jOne.records -and $jOne.records.d1) { $noteBack = [string]$jOne.records.d1.note }
$same = ($noteBack -eq $specNote)
L ("expected len=" + $specNote.Length + " actual len=" + $noteBack.Length)
V('C6 特殊字符 note 完全还原', $same, ("len {0} vs {1}" -f $specNote.Length, $noteBack.Length))

# C7 长文本还原
$jLong = J (Api 'GET' '/api/records/phase2e-rec-long' $R).Content
$longBack = ''
if ($jLong -and $jLong.records -and $jLong.records.d1) { $longBack = [string]$jLong.records.d1.note }
V('C7 长文本 note 完全还原', ($longBack -eq $longNote), ("len {0} vs {1}" -f $longNote.Length, $longBack.Length))

# C8 空字符串处理（不是 null）
$jEmpty = J (Api 'GET' '/api/records/phase2e-rec-empty' $R).Content
$emptyNote = $null
if ($jEmpty -and $jEmpty.records -and $jEmpty.records.d1) { $emptyNote = $jEmpty.records.d1.note }
V('C8 空备注统一为 ""（非 null）', ($emptyNote -eq ''), ("type=" + $(if($null -eq $emptyNote){'null'}else{'string'}) + " value='" + $emptyNote + "'"))

# C9 更新后仍一致
Note 'C9 更新记录后三存储仍逐字段一致'
$upd = Api 'PUT' '/api/records/phase2e-rec-cn' $W (New-Rec 'phase2e-rec-cn' '中文记录·已更新' '更新后的备注：Phase 2E')
Show-Api $upd 'C9 PUT /api/records/phase2e-rec-cn'
$jUpd = J $upd.Content
$updOk = ($upd.Status -eq 200) -and $jUpd -and $jUpd.comparison.all_three_equal
V('C9 更新后三存储一致', $updOk, ("HTTP {0}" -f $upd.Status))
$consU = J (Api 'GET' '/api/records/phase2e-rec-cn/consistency' $R).Content
V('C9b 更新后五字段仍全等', ($consU -and $consU.all_three_equal -and (@($consU.mismatched_fields).Count -eq 0)), ("mismatched=" + $(if($consU){($consU.mismatched_fields -join ',')}else{'?'})))

# C10 时间字段格式
Note 'C10 时间字段为 ISO 8601 UTC'
$isoOk = $false
if ($jUpd -and $jUpd.record) {
    $isoOk = ($jUpd.record.created_at -match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$') -and
             ($jUpd.record.updated_at -match '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$')
    L ("created_at=" + $jUpd.record.created_at)
    L ("updated_at=" + $jUpd.record.updated_at)
}
V('C10 时间格式统一 ISO 8601', $isoOk, "YYYY-MM-DDTHH:mm:ss.sssZ")

# C11 未知字段被丢弃
$null = Api 'DELETE' '/api/records/phase2e-rec-extra' $A
$extraBody = '{"id":"phase2e-rec-extra","name":"多余字段测试","note":"x","evil":"should_be_dropped","__proto__":{"a":1}}'
$ex = Api 'POST' '/api/records' $W $extraBody
$jEx = J $ex.Content
$dropped = $false
if ($jEx -and $jEx.record) {
    $props = $jEx.record.PSObject.Properties.Name
    $dropped = ($props.Count -eq 5) -and (-not ($props -contains 'evil'))
}
V('C11 未知字段被规范化丢弃', $dropped, ("字段数=" + $(if($jEx){@($jEx.record.PSObject.Properties.Name).Count}else{'?'})))
$null = Api 'DELETE' '/api/records/phase2e-rec-extra' $A

# C12 删除后三存储都清空
Note 'C12 删除记录后三存储均无残留'
$del = Api 'DELETE' '/api/records/phase2e-rec-empty' $A
Show-Api $del 'C12 DELETE /api/records/phase2e-rec-empty'
$afterDel = Api 'GET' '/api/records/phase2e-rec-empty' $R
$jDel = J $afterDel.Content
$gone = ($afterDel.Status -eq 404)
V('C12 删除后三存储无残留', $gone, ("HTTP {0}" -f $afterDel.Status))

# C13 Phase 2C 旧数据保护
Note 'C13 Phase 2C test_people 数据保护'
$people = Api 'GET' '/api/test-people' $A
$jP = J $people.Content
$pOk = ($people.Status -eq 200) -and ($jP.count -eq 3)
V('C13 test_people 3 条记录完好', $pOk, ("count=" + $(if($jP){$jP.count}else{'?'})))

# C14 旧表仍在
$stats = J (Api 'GET' '/api/admin/stats' $A).Content
V('C14 test_events 旧表数据保留', ($stats -and $stats.counts.test_events -ge 4), ("test_events=" + $(if($stats){$stats.counts.test_events}else{'?'})))

# ============================================================ MODULE D
Note 'MODULE D: CROSS-STORE COMPENSATION'

# 预清理：清掉上一轮遗留的 operation 记录与记录数据，保证本轮可重复执行
$env:WRANGLER_SEND_METRICS = 'false'
$wrbin = Join-Path $script:ROOT 'node_modules\wrangler\bin\wrangler.js'
$null = & node $wrbin d1 execute lifeos-cloud-test-db --local "--command=DELETE FROM test_operations WHERE operation_id LIKE 'phase2e-op-%';" 2>$null
$chkOps = & node $wrbin d1 execute lifeos-cloud-test-db --local "--command=SELECT COUNT(*) AS c FROM test_operations WHERE operation_id LIKE 'phase2e-op-%';" 2>$null | Out-String
$opsLeft = -1
if ($chkOps -match '"c":\s*(\d+)') { $opsLeft = [int]$Matches[1] }
L ("pre-cleanup test_operations remaining = " + $opsLeft)
V('D0 操作表预清理完成', ($opsLeft -eq 0), ("remaining=" + $opsLeft))

$allRec = J (Api 'GET' '/api/records' $A).Content
if ($allRec) {
    foreach ($rec in $allRec.items) {
        if ($rec.id -like 'phase2e-op-rec-*') {
            $null = Api 'DELETE' ('/api/records/' + $rec.id) $A
            L ("pre-cleanup record: " + $rec.id)
        }
    }
}

# D1 三存储全部成功
$opBody = '{"operation_id":"phase2e-op-ok-001","record":{"id":"phase2e-op-rec-001","name":"补偿测试-全成功","note":"三条都成功"}}'
$d1 = Api 'POST' '/api/integration/ops' $W $opBody
Show-Api $d1 'D1 全成功操作'
$jD1 = J $d1.Content
$d1ok = ($d1.Status -eq 201) -and $jD1.committed -and $jD1.actual_state.d1 -and $jD1.actual_state.kv -and $jD1.actual_state.r2
V('D1 三存储全成功 committed', $d1ok, ("HTTP {0} status={1}" -f $d1.Status, $(if($jD1){$jD1.operation.status}else{'?'})))

# D2 D1 成功、KV 失败
$null = Api 'DELETE' '/api/records/phase2e-op-rec-002' $A
$opBody2 = '{"operation_id":"phase2e-op-kvfail-002","record":{"id":"phase2e-op-rec-002","name":"补偿测试-KV失败","note":"应被回滚"},"_inject":"kv_fail"}'
$d2 = Api 'POST' '/api/integration/ops' $W $opBody2
Show-Api $d2 'D2 注入 KV 失败'
$jD2 = J $d2.Content
$st2 = $null; if ($jD2) { $st2 = $jD2.actual_state }
$d2ok = ($d2.Status -eq 500) -and $st2 -and (-not $st2.d1) -and (-not $st2.kv) -and (-not $st2.r2)
V('D2 KV 失败后 D1 已回滚', $d2ok, ("status={0} actual(d1/kv/r2)={1}/{2}/{3}" -f $(if($jD2){$jD2.operation.status}else{'?'}), $(if($st2){$st2.d1}else{'?'}), $(if($st2){$st2.kv}else{'?'}), $(if($st2){$st2.r2}else{'?'})))

# D3 D1+KV 成功、R2 失败
$null = Api 'DELETE' '/api/records/phase2e-op-rec-003' $A
$opBody3 = '{"operation_id":"phase2e-op-r2fail-003","record":{"id":"phase2e-op-rec-003","name":"补偿测试-R2失败","note":"应被回滚"},"_inject":"r2_fail"}'
$d3 = Api 'POST' '/api/integration/ops' $W $opBody3
Show-Api $d3 'D3 注入 R2 失败'
$jD3 = J $d3.Content
$st3 = $null; if ($jD3) { $st3 = $jD3.actual_state }
$d3ok = ($d3.Status -eq 500) -and $st3 -and (-not $st3.d1) -and (-not $st3.kv) -and (-not $st3.r2)
V('D3 R2 失败后 D1+KV 已回滚', $d3ok, ("status={0} actual(d1/kv/r2)={1}/{2}/{3}" -f $(if($jD3){$jD3.operation.status}else{'?'}), $(if($st3){$st3.d1}else{'?'}), $(if($st3){$st3.kv}else{'?'}), $(if($st3){$st3.r2}else{'?'})))

# D4 重复提交同一 operation_id（已 committed）
$d4 = Api 'POST' '/api/integration/ops' $W $opBody
Show-Api $d4 'D4 重复提交已成功的 operation_id'
$jD4 = J $d4.Content
$d4ok = ($d4.Status -eq 200) -and $jD4.idempotent
V('D4 重复提交幂等（未重复写入）', $d4ok, ("HTTP {0} idempotent={1}" -f $d4.Status, $(if($jD4){$jD4.idempotent}else{'?'})))

# 校验没有产生重复记录
$listRec = J (Api 'GET' '/api/records' $A).Content
$dupCount = 0
if ($listRec) { $dupCount = @($listRec.items | Where-Object { $_.id -eq 'phase2e-op-rec-001' }).Count }
V('D4b 未产生重复记录', ($dupCount -eq 1), ("id 出现次数=" + $dupCount))

# D5 同一 operation_id 但不同 record
$d5 = Api 'POST' '/api/integration/ops' $W '{"operation_id":"phase2e-op-ok-001","record":{"id":"phase2e-op-rec-999","name":"冲突","note":"x"}}'
Show-Api $d5 'D5 同一 op id 不同 record'
V('D5 op id 冲突被拒绝', ($d5.Status -eq 409), ("HTTP {0}" -f $d5.Status))

# D6 补偿过程中再次失败
$null = Api 'DELETE' '/api/records/phase2e-op-rec-004' $A
$opBody4 = '{"operation_id":"phase2e-op-compfail-004","record":{"id":"phase2e-op-rec-004","name":"补偿测试-补偿再失败","note":"应需人工介入"},"_inject":"compensate_fail"}'
$d6 = Api 'POST' '/api/integration/ops' $W $opBody4
Show-Api $d6 'D6 补偿阶段再次失败'
$jD6 = J $d6.Content
$st6 = $null; if ($jD6) { $st6 = $jD6.actual_state }
$status6 = if ($jD6) { $jD6.operation.status } else { '?' }
$d6ok = ($status6 -eq 'needs_manual')
V('D6 补偿失败标记 needs_manual', $d6ok, ("status=" + $status6))
V('D6b 残留被识别（KV 未清理）', ($st6 -and $st6.kv), ("actual kv=" + $(if($st6){$st6.kv}else{'?'}) + " d1=" + $(if($st6){$st6.d1}else{'?'}) + " r2=" + $(if($st6){$st6.r2}else{'?'})))

# D7 操作状态可查询
$d7 = Api 'GET' '/api/integration/ops/phase2e-op-kvfail-002' $R
Show-Api $d7 'D7 查询操作状态'
$jD7 = J $d7.Content
V('D7 操作状态可查询', ($d7.Status -eq 200 -and $jD7.operation.status -eq 'compensated'), ("status=" + $(if($jD7){$jD7.operation.status}else{'?'})))

# D8 操作列表
$d8 = Api 'GET' '/api/integration/ops-list' $R
$jD8 = J $d8.Content
V('D8 操作列表可查询', ($d8.Status -eq 200 -and $jD8.count -ge 4), ("count=" + $(if($jD8){$jD8.count}else{'?'})))

# D9 残留不一致记录汇总
Note 'D9 残留不一致记录汇总（需人工处理）'
$ops = J (Api 'GET' '/api/integration/ops-list' $R).Content
if ($ops) {
    foreach ($o in $ops.items) {
        L ("  op={0} record={1} status={2} d1={3} kv={4} r2={5}" -f $o.operation_id, $o.record_id, $o.status, $o.d1_state, $o.kv_state, $o.r2_state)
    }
    $manual = @($ops.items | Where-Object { $_.status -eq 'needs_manual' })
    L ("  needs_manual count = " + $manual.Count)
    V('D9 needs_manual 操作可被识别', ($manual.Count -ge 1), ("count=" + $manual.Count))
}

# 清理 D6 残留（用 admin 显式删除，并记录为人工介入）
Note 'D10 人工介入清理 D6 残留'
$cl6 = Api 'DELETE' '/api/records/phase2e-op-rec-004' $A
Show-Api $cl6 'D10 人工清理残留记录'
$chk6 = Api 'GET' '/api/records/phase2e-op-rec-004' $R
V('D10 人工介入后残留已清除', ($chk6.Status -eq 404), ("HTTP {0}" -f $chk6.Status))

# D11 故障注入开关
Note 'D11 故障注入受环境开关控制'
$d11 = Api 'POST' '/api/integration/ops' $W '{"operation_id":"phase2e-op-zzz-011","record":{"id":"phase2e-op-rec-011","name":"x","note":"y"},"_inject":"kv_fail"}'
V('D11 注入参数被接受（开关为 true）', ($d11.Status -eq 500), ("HTTP {0}" -f $d11.Status))
$null = Api 'DELETE' '/api/records/phase2e-op-rec-011' $A

$summary = Finish-Suite 'phase2e-log-cd'
