# Phase 2E - Module G: MCP protocol compatibility
. (Join-Path $PSScriptRoot 'phase2e-lib.ps1')

$r = Start-Suite 'Module G: MCP protocol'
$R = $script:TOK_READ; $W = $script:TOK_WRITE; $A = $script:TOK_ADMIN

function Rpc($obj, $token) {
    $body = if ($obj -is [string]) { $obj } else { ($obj | ConvertTo-Json -Compress -Depth 8) }
    return Api 'POST' '/mcp' $token $body
}

# ============================================================ 初始化
Note 'G1 initialize（legacy 握手，2025-11-25）'
$g1 = Rpc @{ jsonrpc = '2.0'; id = 1; method = 'initialize'; params = @{
    protocolVersion = '2025-11-25'; capabilities = @{}
    clientInfo = @{ name = 'phase2e-test-client'; version = '1.0.0' } } } $R
Show-Api $g1 'G1 initialize'
$j1 = J $g1.Content
$g1ok = ($g1.Status -eq 200) -and $j1 -and $j1.result.protocolVersion -eq '2025-11-25' -and $j1.result.serverInfo.name -eq 'lifeos-cloud-test'
V('G1 initialize 成功', $g1ok, ("protocolVersion=" + $(if($j1){$j1.result.protocolVersion}else{'?'}) + " server=" + $(if($j1){$j1.result.serverInfo.name}else{'?'})))
V('G1b 声明 tools 能力', ($j1 -and $j1.result.capabilities.tools -ne $null), ("capabilities=" + $(if($j1){($j1.result.capabilities | ConvertTo-Json -Compress)}else{'?'})))

Note 'G2 initialize 不支持的协议版本'
$g2 = Rpc @{ jsonrpc = '2.0'; id = 2; method = 'initialize'; params = @{ protocolVersion = '1900-01-01'; capabilities = @{}; clientInfo = @{ name = 'x'; version = '1' } } } $R
Show-Api $g2 'G2 unsupported protocolVersion'
$j2 = J $g2.Content
$g2ok = $j2 -and $j2.error -and $j2.error.code -eq -32022
V('G2 不支持版本返回 -32022', $g2ok, ("code=" + $(if($j2 -and $j2.error){$j2.error.code}else{'?'})))

Note 'G3 notifications/initialized（通知，无响应体）'
$g3 = Rpc @{ jsonrpc = '2.0'; method = 'notifications/initialized' } $R
Show-Api $g3 'G3 notifications/initialized'
V('G3 通知返回 202 且无 body', ($g3.Status -eq 202), ("HTTP {0}" -f $g3.Status))

Note 'G4 server/discover（modern 时代）'
$g4d = Rpc @{ jsonrpc = '2.0'; id = 4; method = 'server/discover'; params = @{} } $R
Show-Api $g4d 'G4 server/discover'
$j4d = J $g4d.Content
V('G4 server/discover 返回支持版本', ($g4d.Status -eq 200 -and $j4d.result.protocolVersions.Count -ge 2), ("versions=" + $(if($j4d){(@($j4d.result.protocolVersions) -join ',')}else{'?'})))

# ============================================================ 工具列表
Note 'G5 tools/list'
$g5 = Rpc @{ jsonrpc = '2.0'; id = 5; method = 'tools/list'; params = @{} } $R
Show-Api $g5 'G5 tools/list'
$j5 = J $g5.Content
$tools = @()
if ($j5 -and $j5.result -and $j5.result.tools) { $tools = @($j5.result.tools) }
V('G5 列出 4 个工具', ($tools.Count -eq 4), ("count=" + $tools.Count))
$names = ($tools | ForEach-Object { $_.name }) -join ','
L ("tools = " + $names)
$need = @('lifeos_health', 'lifeos_search_test', 'lifeos_get_test_record', 'lifeos_create_test_record')
$allPresent = $true
foreach ($n in $need) { if (-not ($tools | Where-Object { $_.name -eq $n })) { $allPresent = $false } }
V('G5b 四个必需工具齐全', $allPresent, $names)
$schemaOk = $true
foreach ($t in $tools) { if (-not $t.inputSchema -or $t.inputSchema.type -ne 'object') { $schemaOk = $false } }
V('G5c 每个工具都有 inputSchema', $schemaOk, "type=object")

# ============================================================ 工具调用
Note 'G6 tools/call lifeos_health'
$g6 = Rpc @{ jsonrpc = '2.0'; id = 6; method = 'tools/call'; params = @{ name = 'lifeos_health'; arguments = @{} } } $R
Show-Api $g6 'G6 tools/call lifeos_health'
$j6 = J $g6.Content
$g6ok = ($g6.Status -eq 200) -and $j6 -and $j6.result -and (-not $j6.result.isError) -and $j6.result.content[0].type -eq 'text'
V('G6 lifeos_health 调用成功', $g6ok, ("isError=" + $(if($j6){$j6.result.isError}else{'?'})))

# 准备一条已知记录供搜索/读取
$null = Api 'DELETE' '/api/records/phase2e-mcp-001' $A
$null = Api 'POST' '/api/records' $W '{"id":"phase2e-mcp-001","name":"MCP搜索目标记录","note":"供 MCP 工具读取的虚构记录"}'

Note 'G7 tools/call lifeos_search_test'
$g7 = Rpc @{ jsonrpc = '2.0'; id = 7; method = 'tools/call'; params = @{ name = 'lifeos_search_test'; arguments = @{ query = 'MCP搜索' } } } $R
Show-Api $g7 'G7 tools/call lifeos_search_test'
$j7 = J $g7.Content
$searchText = ''
if ($j7 -and $j7.result -and $j7.result.content) { $searchText = [string]$j7.result.content[0].text }
$searchPayload = J $searchText
$g7ok = ($g7.Status -eq 200) -and (-not $j7.result.isError) -and $searchPayload -and ($searchPayload.count -ge 1)
V('G7 搜索工具返回结果', $g7ok, ("count=" + $(if($searchPayload){$searchPayload.count}else{'?'})))

Note 'G8 tools/call lifeos_get_test_record'
$g8 = Rpc @{ jsonrpc = '2.0'; id = 8; method = 'tools/call'; params = @{ name = 'lifeos_get_test_record'; arguments = @{ id = 'phase2e-mcp-001' } } } $R
Show-Api $g8 'G8 tools/call lifeos_get_test_record'
$j8 = J $g8.Content
$getText = ''
if ($j8 -and $j8.result -and $j8.result.content) { $getText = [string]$j8.result.content[0].text }
$getPayload = J $getText
$g8ok = ($g8.Status -eq 200) -and (-not $j8.result.isError) -and $getPayload -and $getPayload.all_three_equal
V('G8 读取工具返回三存储一致', $g8ok, ("all_three_equal=" + $(if($getPayload){$getPayload.all_three_equal}else{'?'})))

# ============================================================ 权限贯穿
Note 'G9 tools/call lifeos_create_test_record 使用 read token（应被拒绝）'
$g9 = Rpc @{ jsonrpc = '2.0'; id = 9; method = 'tools/call'; params = @{ name = 'lifeos_create_test_record'; arguments = @{ id = 'phase2e-mcp-denied'; name = '不应创建' } } } $R
Show-Api $g9 'G9 read token 调用写工具'
$j9 = J $g9.Content
$g9ok = ($j9 -and $j9.result -and $j9.result.isError -eq $true)
V('G9 read token 写工具被拒绝', $g9ok, ("isError=" + $(if($j9){$j9.result.isError}else{'?'})))
$deniedChk = Api 'GET' '/api/records/phase2e-mcp-denied' $A
V('G9b 被拒绝的创建未落库', ($deniedChk.Status -eq 404), ("HTTP " + $deniedChk.Status))

Note 'G10 tools/call lifeos_create_test_record 使用 write token（应成功）'
$g10 = Rpc @{ jsonrpc = '2.0'; id = 10; method = 'tools/call'; params = @{ name = 'lifeos_create_test_record'; arguments = @{ id = 'phase2e-mcp-created'; name = 'MCP创建记录'; note = '由 write token 通过 MCP 创建' } } } $W
Show-Api $g10 'G10 write token 调用写工具'
$j10 = J $g10.Content
$g10ok = ($g10.Status -eq 200) -and $j10 -and $j10.result -and (-not $j10.result.isError)
V('G10 write token 创建成功', $g10ok, ("isError=" + $(if($j10){$j10.result.isError}else{'?'})))

# 真实映射验证：MCP 创建的记录必须能被 REST API 读到
$mapChk = Api 'GET' '/api/records/phase2e-mcp-created/consistency' $A
$jMap = J $mapChk.Content
V('G10b MCP 调用真实映射到后端存储', ($mapChk.Status -eq 200 -and $jMap.all_three_equal), ("HTTP {0} all_three_equal={1}" -f $mapChk.Status, $(if($jMap){$jMap.all_three_equal}else{'?'})))

# ============================================================ 错误处理
Note 'G11 未知工具'
$g11 = Rpc @{ jsonrpc = '2.0'; id = 11; method = 'tools/call'; params = @{ name = 'no_such_tool'; arguments = @{} } } $R
Show-Api $g11 'G11 unknown tool'
$j11 = J $g11.Content
V('G11 未知工具返回 -32602', ($j11 -and $j11.error -and $j11.error.code -eq -32602), ("code=" + $(if($j11 -and $j11.error){$j11.error.code}else{'?'})))

Note 'G12 参数缺失'
$g12 = Rpc @{ jsonrpc = '2.0'; id = 12; method = 'tools/call'; params = @{ name = 'lifeos_search_test'; arguments = @{} } } $R
Show-Api $g12 'G12 缺少 query 参数'
$j12 = J $g12.Content
$g12ok = ($j12 -and $j12.result -and $j12.result.isError -eq $true)
V('G12 参数缺失返回 isError', $g12ok, ("isError=" + $(if($j12){$j12.result.isError}else{'?'})))

Note 'G13 无认证调用 MCP'
$g13 = Api 'POST' '/mcp' $null '{"jsonrpc":"2.0","id":13,"method":"tools/list","params":{}}'
Show-Api $g13 'G13 无 token'
V('G13 无认证被拒绝 401', ($g13.Status -eq 401), ("HTTP {0}" -f $g13.Status))

Note 'G14 非法 JSON'
$g14 = Api 'POST' '/mcp' $R '{not valid json'
Show-Api $g14 'G14 parse error'
$j14 = J $g14.Content
V('G14 解析错误返回 -32700', ($j14 -and $j14.error -and $j14.error.code -eq -32700), ("code=" + $(if($j14 -and $j14.error){$j14.error.code}else{'?'})))

Note 'G15 未知方法'
$g15 = Rpc @{ jsonrpc = '2.0'; id = 15; method = 'resources/list'; params = @{} } $R
Show-Api $g15 'G15 unknown method'
$j15 = J $g15.Content
V('G15 未知方法返回 -32601', ($j15 -and $j15.error -and $j15.error.code -eq -32601), ("code=" + $(if($j15 -and $j15.error){$j15.error.code}else{'?'})))

Note 'G16 不存在的记录'
$g16 = Rpc @{ jsonrpc = '2.0'; id = 16; method = 'tools/call'; params = @{ name = 'lifeos_get_test_record'; arguments = @{ id = 'no-such-record-xyz' } } } $R
Show-Api $g16 'G16 get nonexistent'
$j16 = J $g16.Content
V('G16 不存在记录返回 isError', ($j16 -and $j16.result -and $j16.result.isError -eq $true), ("isError=" + $(if($j16){$j16.result.isError}else{'?'})))

# ============================================================ 清理
Note 'G17 清理 MCP 测试记录'
foreach ($id in @('phase2e-mcp-001', 'phase2e-mcp-created', 'phase2e-mcp-denied')) {
    $null = Api 'DELETE' ('/api/records/' + $id) $A
}
$chk = Api 'GET' '/api/records/phase2e-mcp-created' $A
V('G17 测试记录已清理', ($chk.Status -eq 404), ("HTTP " + $chk.Status))

Note 'G18 协议层验证边界'
L '本次仅验证 JSON-RPC 2.0 协议层（initialize / tools-list / tools-call / 错误码）。'
L '未使用官方 MCP 客户端 SDK 进行真实客户端接入；未连接任何外部 AI 服务。'

$summary = Finish-Suite 'phase2e-log-g'
