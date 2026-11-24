# Phase 3B · Wrangler dry-run 打包验证报告

> 生成时间：2026-10-31
> 项目目录：`C:\Users\13071\AppData\Local\Temp\LifeOS-Cloud-Test`
> 执行性质：**仅本地打包检查**，未登录 Cloudflare、未创建任何远程资源、未执行真实部署。

---

## 1. 执行环境

| 项目 | 实测值 |
|---|---|
| 操作系统 | Windows 11 Home |
| Node.js | v22.22.2 |
| npm | 10.9.7 |
| Wrangler | **4.156.0**（项目局部安装，未全局安装、未升级） |
| 配置文件 | `wrangler.jsonc`（`compatibility_date: 2026-10-30`） |
| 入口 | `src/index.js`（75,011 B） |

版本核对命令与结果：

```
$ node node_modules\wrangler\bin\wrangler.js --version
4.156.0
```

> 说明：本次没有用 `npx wrangler`，而是直接调用 `node_modules\wrangler\bin\wrangler.js`。
> 原因是 Phase 3A 实测 `npx` 每次启动约 13 秒，直接调用约 4.6 秒，两者是同一个可执行文件，
> 行为等价，仅省去 npx 的解析开销。

---

## 2. 执行命令

```powershell
node node_modules\wrangler\bin\wrangler.js deploy --dry-run --outdir phase3b-dryrun-out
```

原始输出完整保存于：`phase3b-dryrun-final.txt`

---

## 3. 结果：通过

```
⛅️ wrangler 4.156.0
────────────────────
Total Upload: 68.99 KiB / gzip: 15.14 KiB
Your Worker has access to the following bindings:
Binding                                                  Resource
env.KV (22222222222222222222222222222222)                KV Namespace
env.DB (lifeos-cloud-test-db)                            D1 Database
env.DB_RESTORE (lifeos-cloud-test-db-restore)            D1 Database
env.BUCKET (lifeos-cloud-test-bucket)                    R2 Bucket
env.RATE_LIMITER (100 requests/10s)                      Rate Limit
env.ENVIRONMENT ("local")                                Environment Variable

--dry-run: exiting now.
```

**退出码：0**（成功生成部署包，无模块解析错误、无绑定配置错误、无兼容性报错）

---

## 4. 打包产物

| 文件 | 大小 | 说明 |
|---|---|---|
| `phase3b-dryrun-out/index.js` | 70,649 B | 实际待上传的 Worker 脚本 |
| `phase3b-dryrun-out/index.js.map` | 134,797 B | 本地 sourcemap（默认不上传，见 §7 风险 R2） |
| `phase3b-dryrun-out/README.md` | 118 B | Wrangler 生成的占位说明 |

**上传体积 68.99 KiB（gzip 15.14 KiB）**，远低于 Workers 的脚本体积上限（免费版 3 MiB gzip / 付费版 10 MiB），不存在体积风险。

与源码对比：`src/index.js` 75,011 B → 打包后 70,649 B，差异来自注释剥离。**未做压缩/混淆，代码可读**（如需减小体积可后续开启 minify，当前无必要）。

### 4.1 分阶段体积变化

| 阶段 | Total Upload | gzip |
|---|---|---|
| Phase 3A 结束时（P1 之前） | 57.70 KiB | 12.99 KiB |
| Phase 3B P1 实现后 | 68.99 KiB | 15.14 KiB |
| **增量** | **+11.29 KiB** | **+2.15 KiB** |

增量全部来自 P1 认证代码（凭证生成、D1 查询、客户端管理端点），**未引入任何第三方依赖**（`package.json` 依赖仍只有 `wrangler` 一个 devDependency，运行时零依赖）。

---

## 5. 警告与错误

### 5.1 唯一警告（非问题）

```
▲ [WARNING] Proxy environment variables detected. We'll use your proxy for fetch requests.
```

这是本机存在 `HTTP_PROXY`/`HTTPS_PROXY` 环境变量导致 Wrangler 提示会走代理。
**与代码无关**：`--dry-run` 全程不发起网络请求，该提示不影响打包结果。属于环境提示，不是代码缺陷。

### 5.2 模块 / 绑定 / 兼容性警告

**0 条。** 没有出现以下任何一类：

- `Could not resolve`（模块解析失败）
- `No such module` / `The package "x" wasn't found`
- `compatibility_date` 相关警告
- 绑定名称冲突或缺失警告
- 未声明绑定却在代码中被访问的警告

### 5.3 产物内容安全扫描

对 `phase3b-dryrun-out/index.js` 逐项扫描（结果全部为 0，符合预期）：

| 检查项 | 命中数 | 结论 |
|---|---|---|
| 本机绝对路径 `C:\Users` | 0 | 无本地路径泄漏 |
| `.dev.vars` 字样 | 0 | 未打包密钥文件 |
| 明文凭证前缀 `lct_xxxx` | 0 | 无硬编码凭证 |
| `127.0.0.1` / `localhost` | 0 | 无本地地址硬编码 |
| `require("node:*")` | 0 | 无 Node 专用内置模块 |
| `process.` | 0 | 无 Node 全局对象依赖 |

---

## 6. 绑定清单核对

| 绑定 | 类型 | 值 | 部署影响 |
|---|---|---|---|
| `env.DB` | D1 | `lifeos-cloud-test-db` / `11111111-...` | **虚构 ID，云端必须替换** |
| `env.DB_RESTORE` | D1 | `lifeos-cloud-test-db-restore` / `33333333-...` | **仅本地恢复测试用，生产配置已移除** |
| `env.KV` | KV | `22222222222222222222222222222222` | **虚构 ID，云端必须替换** |
| `env.BUCKET` | R2 | `lifeos-cloud-test-bucket` | **测试用桶名，云端需确认可用性** |
| `env.RATE_LIMITER` | Rate Limit | 100 次 / 10 秒 | 本地阈值；生产为 120 次 / 60 秒 |
| `env.ENVIRONMENT` | 变量 | `"local"` | 生产配置为 `"production"` |

---

## 7. 打包阶段发现的 3 个问题

### R1（重要）· 用 `wrangler.jsonc` 直接部署会带上 `DB_RESTORE`

dry-run 的绑定清单里明确出现 `env.DB_RESTORE`。这个绑定指向一个**只存在于本地**的恢复测试库。

后果：如果直接用 `wrangler.jsonc` 执行 `wrangler deploy`，Cloudflare 会因为找不到该 D1 数据库而报错；即使强行创建，也会在云端多出一个空的业务无关数据库。

**结论：部署必须使用 `wrangler.production.jsonc`（已移除 DB_RESTORE），不能直接用本地配置。**
本阶段已在 `wrangler.production.jsonc.example` 中补充了 AUTH_MODE 与 P1 播种说明。

### R2（低）· sourcemap 含本机绝对路径

`index.js.map` 中出现 1 处 `C:\Users\...` 形式的本地绝对路径。

当前配置**未开启** `upload_source_maps`，该 map 不会上传，因此不构成泄漏。但若将来为排查线上问题而开启 source map 上传，需注意它会携带本地目录结构。

**建议**：保持 `upload_source_maps` 关闭；如确需开启，先在 CI 环境构建以避免暴露开发者本机路径。

### R3（提示）· 打包配置与本地开发配置是同一份

`wrangler.jsonc` 同时承担「本地 dev」与「部署源」两种角色，其中 `database_id` / `kv id` 都是本地虚构值。这在 Phase 3A 审计中已标记，本阶段复核确认**未解决**（属云端待办）。

---

## 8. 必须留到云端验证的事项

以下 6 项**无法**通过本地 dry-run 得出结论，只能标为「云端待实测」：

| # | 事项 | 为什么本地测不了 |
|---|---|---|
| C1 | `compatibility_date: 2026-10-30` 是否被云端接受 | 本地 workerd 与云端 runtime 版本可能不同 |
| C2 | 真实 CPU 时间是否超限 | 三存储串行写入 + D1 认证查询，本地无 CPU 计量；免费版 10ms/请求 上限可能吃紧 |
| C3 | 真实 D1 / KV / R2 资源绑定 | 需要真实 ID，本地全是虚构值 |
| C4 | Secrets 注入后的解析行为 | 本地用 `.dev.vars`，云端用 `wrangler secret put`，注入路径不同 |
| C5 | 生产限流阈值 120/60 的实际表现 | 本地 miniflare 在 100/10s 下行为不稳定，只能靠小阈值做确定性验证 |
| C6 | Cron Trigger 是否按 `0 3 * * *` 触发 | 本地只能手动调用同一函数，无法验证调度 |

---

## 9. 结论

| 验收项 | 结果 | 依据 |
|---|---|---|
| dry-run 是否成功生成部署包 | **通过** | 退出码 0，产出 `index.js` 70,649 B |
| 打包体积是否合规 | **通过** | 68.99 KiB / gzip 15.14 KiB，远低于上限 |
| 是否存在模块/绑定/兼容性警告 | **通过** | 0 条（仅 1 条与本机代理相关的环境提示） |
| 产物是否含本地路径/密钥 | **通过** | 6 项扫描全为 0 命中 |
| 是否可据本地配置直接部署 | **不通过（预期）** | 含 DB_RESTORE 与虚构 ID，必须改用生产配置 |

**dry-run 本身通过。** 但它只证明「代码能被打包成合法 Worker 包」，
**不证明**该包在云端能正常运行、能连通真实 D1/KV/R2、能承受真实流量。
