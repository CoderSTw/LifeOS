# LifeOS 日常使用手册（iPhone / Mac / AI）

> 生成时间：2026-10-31
> 服务地址：`https://lifeos-mvp.wanglei-lifeos.workers.dev`
> 两个凭证（**分开用，不要混**）：
> - **写入**（提交记录）：`inbox-writer`，role=`write`
> - **只读**（查询）：`ai-readonly`，role=`read`

---

## 一、iPhone：建一个「记录 LifeOS」快捷指令

### 方式 A · 手动输入（3 分钟）

1. 打开 **快捷指令** App → 右上角 **＋** → 新建快捷指令，改名「记录 LifeOS」
2. 添加动作 **要求输入**：
   - 输入类型：`文本`
   - 提示：`今天想记点什么？`
   - 允许语音输入：**打开**
3. 添加动作 **获取 URL 内容**，按下面填：

| 字段 | 值 |
|---|---|
| URL | `https://lifeos-mvp.wanglei-lifeos.workers.dev/api/inbox` |
| 方法 | `POST` |
| 请求头 | `Authorization` = `Bearer <写入凭证>`<br>`Content-Type` = `application/json` |
| 请求体 | `JSON` |
| JSON 内容 | `content` = **（选第 2 步的「提供的输入」）**<br>`source` = `iPhone快捷指令` |

4. 添加动作 **获取字典值**（可选）：从结果里取 `inbox_id`
5. 添加动作 **显示通知**：内容填「已记录 ✓」

> 请求头里加两项：点「添加新字段」两次，分别填 `Authorization` / `Content-Type`。

### 方式 B · 从分享菜单收（推荐，任何 App 里都能用）

1. 同方式 A 建一个快捷指令
2. 点右上角 **ⓘ** → 打开 **在共享表单中显示**
3. 共享表单类型只勾 **文本**、**URL**、**Safari 网页**
4. 第 2 步的「要求输入」换成 **快捷指令输入**
5. 其余（URL / 方法 / 请求头 / 请求体）与方式 A 完全一样

之后在微信、备忘录、Safari 里选中文字 → 分享 → 「记录 LifeOS」即可。

### 方式 C · 一键录音（口述）

1. 第 2 步换成 **听写文本**（语言：中文）
2. 后面接方式 A 的第 3 步

> 语音转文字在手机端完成，云端只收到文字，不传音频。

---

## 二、Mac / 任何能发 HTTP 的机器

### 提交一条记录

```bash
curl -s https://lifeos-mvp.wanglei-lifeos.workers.dev/api/inbox \
  -H "Authorization: Bearer <写入凭证>" \
  -H "content-type: application/json" \
  -d '{"content":"今天想起高中时在辉县一中的一段经历……","source":"Mac"}'
```

返回：

```json
{"ok":true,"duplicate":false,"inbox_id":"INB-XXXXXXXXXXXX","status":"pending","received_at":"2026-10-31T12:00:00.000Z"}
```

### 查处理状态

```bash
curl -s ".../api/inbox/stats"  -H "Authorization: Bearer <写入凭证>"
curl -s ".../api/inbox?limit=5" -H "Authorization: Bearer <写入凭证>"
curl -s ".../api/inbox/INB-XXXXXXXXXXXX" -H "Authorization: Bearer <写入凭证>"
curl -s -X POST ".../api/inbox/INB-XXXXXXXXXXXX/retry" -H "Authorization: Bearer <写入凭证>"
```

### 支持 MCP 的 Agent（Claude Desktop 等）

```json
{
  "mcpServers": {
    "lifeos": {
      "type": "http",
      "url": "https://lifeos-mvp.wanglei-lifeos.workers.dev/mcp",
      "headers": { "Authorization": "Bearer <只读凭证>" }
    }
  }
}
```

---

## 三、DeepSeek / 不支持 MCP 的 AI

DeepSeek App 不能直接发 HTTP，所以走「两步」：

### 记录
用 iPhone 快捷指令（方式 A/B/C）提交，DeepSeek 不用管。

### 查询
1. 在快捷指令里再加一个「问 LifeOS」，第 3 步换成：

| 字段 | 值 |
|---|---|
| URL | `https://lifeos-mvp.wanglei-lifeos.workers.dev/api/ask` |
| 方法 | `POST` |
| 请求头 | `Authorization: Bearer <只读凭证>`、`Content-Type: application/json` |
| JSON | `question` = 输入的问题<br>`mode` = `factual`（或 `analysis` / `advice`） |

2. 拿到返回的 `context`（这就是你真实档案的片段）
3. 复制粘贴给 DeepSeek，加一句「以上是我的档案，请据此回答：<问题>」

> 也可以让快捷指令自动把 `context` 复制到剪贴板。

### 纯命令行版

```bash
curl -s https://lifeos-mvp.wanglei-lifeos.workers.dev/api/ask \
  -H "Authorization: Bearer <只读凭证>" \
  -H "content-type: application/json" \
  -d '{"question":"我最早从什么时候开始学竹笛？","mode":"factual"}'
```

返回结构：

```json
{
  "question": "…",
  "context": "【事件】EVT-2004-0022｜2004（approximate）｜约五年级起拜师何毓衡学竹笛…",
  "sources": [{"type":"event","id":"EVT-2004-0022","title":"…","source_path":"01_人生时间线/重要事件/小学_事件.md"}],
  "conflicts": [],
  "missing_information": [],
  "coverage_note": "云端档案覆盖率 92.3%（V4 共 520 条，已同步 480 条，排除 40 条）…"
}
```

---

## 四、安全提醒

| 规则 | 说明 |
|---|---|
| 写入凭证 ≠ 只读凭证 | 写入凭证只用于提交记录；查询请用只读凭证 |
| 不要把凭证写进快捷指令的「文本」动作 | 只放在请求头里，分享快捷指令时不会带出去 |
| 不要分享快捷指令的 iCloud 链接 | 链接不含 Token，但接收方仍需要自己的 Token |
| 泄露了怎么办 | 用管理员凭证调 `DELETE /api/admin/clients/<client_id>` 吊销，再新建一个 |
| 本手册不含真实 Token | 凭证只在对话中给过一次，请存密码管理器 |
