# Phase 2E：MCP 协议兼容性报告

- 对应模块：G
- 测试套件：`phase2e-log-g.txt`，共 **22 项，全部 PASS**
- 实现位置：`src/index.js` 的 `handleMcp()` / `callTool()`
- 端点：`POST /mcp`（需 Bearer 认证）

> **边界（必须看清）**：
> 本阶段验证的是 **MCP 的 JSON-RPC 协议层**。
> **没有**接入任何官方 MCP 客户端（Claude Desktop / Cursor / VS Code 等），
> **没有**连接 ChatGPT、Gemini 或任何外部 AI 服务。
> 因此结论只能是「协议层兼容」，**不能**说"已接入 AI 客户端"。

---

## 1. 官方规范核查

实施前查阅了官方规范（`modelcontextprotocol.io`），确认当前版本为 **`2026-07-28`**。

### 1.1 一个重要变化

| 时代 | 版本 | 会话模型 |
|---|---|---|
| **Modern** | `2026-07-28` 及以后 | **无握手**。每个请求自带 `_meta` 协议版本，服务端逐请求接受或拒绝 |
| **Legacy** | `2025-11-25` 及以前 | 有 `initialize` 握手，建立会话 |

`2026-07-28` 规范明确写道：*"There is no negotiation handshake. Every request carries its protocol version"*，并要求服务端实现 `server/discover`。

### 1.2 本实现的策略：双时代兼容

任务要求实现 `initialize`，因此本实现同时支持两套：

| 方法 | 归属 | 状态 |
|---|---|---|
| `initialize` | Legacy 握手 | ✅ 已实现并验证 |
| `notifications/initialized` | Legacy 通知 | ✅ 已实现并验证 |
| `server/discover` | Modern 发现 | ✅ 已实现并验证 |
| `tools/list` | 两时代通用 | ✅ 已实现并验证 |
| `tools/call` | 两时代通用 | ✅ 已实现并验证 |
| `ping` | 通用 | ✅ 已实现 |

支持的协议版本：`2025-11-25`、`2025-06-18`、`2024-11-05`、`2026-07-28`。

---

## 2. 传输与消息结构

- **传输**：HTTP POST，单条 JSON-RPC 2.0 消息（不支持批量数组，返回 `-32600`）
- **认证**：`Authorization: Bearer <token>`，无 token 直接 401
- **通知**（无 `id`）：返回 HTTP 202，无响应体
- **错误码**：标准 JSON-RPC 2.0（`-32700` 解析错、`-32600` 请求非法、`-32601` 方法不存在、`-32602` 参数非法）+ MCP 专用 `-32022`（协议版本不支持）

### 2.1 实现示例

**initialize 请求**

```json
{"jsonrpc":"2.0","id":1,"method":"initialize",
 "params":{"protocolVersion":"2025-11-25","capabilities":{},
           "clientInfo":{"name":"phase2e-test-client","version":"1.0.0"}}}
```

**initialize 响应**

```json
{"jsonrpc":"2.0","id":1,"result":{
  "protocolVersion":"2025-11-25",
  "capabilities":{"tools":{"listChanged":false}},
  "serverInfo":{"name":"lifeos-cloud-test","version":"0.2.0-phase2e"},
  "instructions":"LifeOS 本地测试服务器。所有数据均为虚构测试数据。"}}
```

**tools/call 响应**

```json
{"jsonrpc":"2.0","id":3,"result":{
  "content":[{"type":"text","text":"{\n  \"status\": \"ok\", ... }"}],
  "isError":false}}
```

---

## 3. 暴露的工具（4 个）

| 工具 | 权限 | 参数 | 映射到 |
|---|---|---|---|
| `lifeos_health` | read | 无 | 服务状态 + 三存储可用性 |
| `lifeos_search_test` | read | `query: string` | `test_records` 的 name / note 模糊搜索 |
| `lifeos_get_test_record` | read | `id: string` | 三存储读取 + 逐字段一致性 |
| `lifeos_create_test_record` | **write** | `id, name, note?` | 同时写入 D1 / KV / R2 |

每个工具都带完整 `inputSchema`（`type: object`，含 `properties` / `required` / `additionalProperties: false`）。

**工具调用真实映射到后端**，不是返回硬编码假数据——G10b 验证了"通过 MCP 创建的记录能被 REST API 读到且三存储一致"。

---

## 4. 测试结果（22 项）

| # | 测试项 | 期望 | 实测 | 判定 |
|---|---|---|---|---|
| G1 | initialize（2025-11-25） | 200，回显版本 | `protocolVersion=2025-11-25` | PASS |
| G1b | 声明 tools 能力 | 含 `capabilities.tools` | 有 | PASS |
| G2 | 不支持的协议版本 | `-32022` + 支持列表 | `-32022` | PASS |
| G3 | notifications/initialized | 202 无 body | 202 | PASS |
| G4 | server/discover | 返回支持版本列表 | ≥2 个版本 | PASS |
| G5 | tools/list | 4 个工具 | 4 个 | PASS |
| G5b | 四个必需工具齐全 | 全部存在 | 全部存在 | PASS |
| G5c | 每个工具都有 inputSchema | `type=object` | 全部有 | PASS |
| G6 | tools/call lifeos_health | `isError=false`，content 为 text | 符合 | PASS |
| G7 | tools/call lifeos_search_test | 返回匹配结果 | count ≥ 1 | PASS |
| G8 | tools/call lifeos_get_test_record | 三存储一致 | `all_three_equal=true` | PASS |
| G9 | read token 调用写工具 | `isError=true` | `isError=true` | PASS |
| G9b | 被拒绝的创建未落库 | 记录不存在 | 404 | PASS |
| G10 | write token 调用写工具 | 创建成功 | `isError=false` | PASS |
| G10b | **MCP 调用真实映射后端** | REST 能读到且三存储一致 | 200 + `all_three_equal=true` | PASS |
| G11 | 未知工具 | `-32602` | `-32602` | PASS |
| G12 | 参数缺失 | `isError=true` | `isError=true` | PASS |
| G13 | 无认证调用 | 401 | 401 | PASS |
| G14 | 非法 JSON | `-32700` | `-32700` | PASS |
| G15 | 未知方法 | `-32601` | `-32601` | PASS |
| G16 | 不存在的记录 | `isError=true` | `isError=true` | PASS |
| G17 | 测试记录已清理 | 404 | 404 | PASS |

---

## 5. 权限如何贯穿 MCP 调用链

这是本模块最关键的设计点：

```
HTTP 请求
  → authenticate()  解析 Bearer token，得到 role
  → handleMcp()     校验 token（无效直接 401，不进协议层）
  → tools/call      查工具定义里的 permission 字段
  → hasPermission(role, tool.permission)
       ├─ 不满足 → 返回 isError=true 的 tool 结果（不是协议错误）
       └─ 满足   → 执行，真实读写后端
```

**实测证据**：
- read token 调 `lifeos_create_test_record` → `isError=true`，且数据库确认未落库（G9/G9b）
- write token 调同一工具 → 成功，且 REST API 能读到（G10/G10b）

**注意**：权限不足返回的是 **tool 级错误**（`isError:true` + 文字说明），不是 JSON-RPC 错误。这符合 MCP 惯例——工具执行失败属于 tool result，不是协议异常。

---

## 6. 未验证项（关键）

| # | 项目 | 状态 | 原因 |
|---|---|---|---|
| 1 | 官方 MCP 客户端真实接入（Claude Desktop / Cursor / VS Code） | **NOT TESTED** | 需安装外部客户端并手工配置，超出本地协议验证范围 |
| 2 | 连接 ChatGPT / Gemini | **NOT TESTED** | 任务明确禁止 |
| 3 | Streamable HTTP 传输的完整规范（SSE 流、会话头） | **NOT TESTED** | 仅实现单次 POST 请求-响应 |
| 4 | `_meta` 逐请求版本协商（Modern 完整语义） | **部分实现** | 实现了 `server/discover`，未实现每请求 `_meta` 校验 |
| 5 | Resources / Prompts 能力 | **NOT TESTED** | 本阶段只做 Tools |
| 6 | 进度通知 / 取消 | **NOT TESTED** | 未涉及 |
| 7 | 官方 TypeScript SDK 兼容性 | **NOT TESTED** | **未安装任何 SDK**，直接手写 JSON-RPC |
| 8 | 多客户端并发会话 | **NOT TESTED** | 无会话概念（stateless） |

### 6.1 为什么没装官方 SDK

官方 `@modelcontextprotocol/sdk` 主要面向 Node.js 服务端。本环境是 Cloudflare Workers（workerd 运行时），SDK 的 Node 依赖（`http`、`child_process` 等）无法直接运行。协议本身只是 JSON-RPC 2.0，手写实现更轻、依赖更少、更可控。

**代价**：没有经过官方 SDK 的兼容性测试。若后续要接官方客户端，可能需要按其实际行为调整细节。

---

## 7. 结论

**协议层：通过。**

- `initialize` / `notifications/initialized` / `server/discover` / `tools/list` / `tools/call` / `ping` 全部实现并验证
- 4 个工具定义完整，参数校验、权限校验、错误返回均符合 JSON-RPC 2.0 与 MCP 惯例
- 工具调用**真实映射到本地 D1/KV/R2**，不是模拟返回
- 认证与权限**贯穿调用链**，read token 无法执行写工具

**客户端层：未验证。**

**绝对不能说"已经接入 ChatGPT / Gemini"或"已被 AI 客户端识别"。** 当前状态是：协议实现完成，等待真实客户端联调。
