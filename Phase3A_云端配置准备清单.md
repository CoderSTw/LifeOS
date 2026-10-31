# Phase 3A：云端配置准备清单

- 生成日期：2026-10-30
- 性质：**配置方案与命令清单**，不创建任何远程资源
- 原则：**不使用虚构 UUID 冒充真实资源 ID**。所有真实 ID 必须由 `wrangler xxx create` 生成后填入。

---

## 一、Worker 基本信息

| 项 | 当前值（本地） | 云端建议 |
|---|---|---|
| Worker 名称 | `lifeos-cloud-test` | `lifeos-api`（去掉 test 语义，见 B11） |
| 入口 | `src/index.js` | 同 |
| `compatibility_date` | `2026-10-30` | 保持，但**需云端确认该日期被支持**（若报错则回退到更早日期） |
| 运行环境 | workerd | 同 |
| 运行时依赖 | 无 | 无（部署包仅 `src/index.js`，约 60 KB） |

---

## 二、绑定清单

### 2.1 D1

| 项 | 值 |
|---|---|
| binding | `DB` |
| database_name | `<待创建>`，建议 `lifeos-db` |
| database_id | `<待创建>`，由 `wrangler d1 create` 输出 |
| migrations_dir | 默认 `./migrations` |
| migrations_table | 默认 `d1_migrations` |

**生产配置中已移除 `DB_RESTORE`**（审计 B8：代码零引用的死绑定）。若生产确需恢复演练，单独建库、单独加绑定，不要与业务库混用。

### 2.2 KV

| 项 | 值 |
|---|---|
| binding | `KV` |
| id | `<待创建>`，32 位十六进制，由 `wrangler kv namespace create` 输出 |

### 2.3 R2

| 项 | 值 |
|---|---|
| binding | `BUCKET` |
| bucket_name | `<待创建>`，全局唯一，建议 `lifeos-objects-cn` |

### 2.4 Rate Limiting（原生）

| 项 | 本地 | 生产建议 |
|---|---|---|
| binding | `RATE_LIMITER` | 同 |
| namespace_id | `1001` | `<自选正整数>`，同一 Worker 内唯一即可，**不创建资源** |
| limit / period | 100 / 10s | **120 / 60s**（period 仅支持 10 或 60） |

> ⚠️ 生产阈值的实际行为**未验证**，必须云端实测。

---

## 三、Migration 顺序

| 顺序 | 文件 | 建的表 | 说明 |
|---|---|---|---|
| 1 | `0002_phase2d_create_test_events.sql` | `test_events` | Phase 2D |
| 2 | `0003_phase2e_auth_records_ops.sql` | `test_records`、`test_operations`、`test_auth_log` | Phase 2E |
| 3 | `0004_phase3a_create_test_people.sql` | `test_people` | **Phase 3A 新增，补齐 B2** |

**注意**：
- 编号从 0002 开始，没有 0001（历史上从未存在，不影响执行）
- 全部使用 `CREATE TABLE IF NOT EXISTS`，可重复执行
- 无任何 `DROP` / `DELETE` / `ALTER` 破坏性语句
- **新增 migration 时编号必须大于已应用的最大值**，否则会被 Wrangler 视为已跳过

**本地已验证**：在全新隔离库上从零执行，5 张表全部创建成功。

---

## 四、Secrets 清单

通过 `wrangler secret put <NAME> -c wrangler.production.jsonc` 注入（**不写入配置文件**）：

| 名称 | 必填 | 说明 |
|---|---|---|
| `AUTH_TOKENS` | ✅ | 凭证表 JSON。生产应为**哈希模式**：`[{"id","token_sha256","role","expires_at"}]` |
| `AUTH_TOKEN_MODE` | ✅ | 生产固定为 `hashed` |

**生成哈希的方法**（示例，不产生真实密钥）：

```bash
# 生成随机 token（32 字节）
openssl rand -hex 32

# 计算 SHA-256
echo -n "<刚生成的token>" | sha256sum | cut -d' ' -f1
```

---

## 五、环境变量清单（写入 `vars`，非 Secrets）

| 名称 | 生产值 | 说明 |
|---|---|---|
| `ENVIRONMENT` | `production` | 供 `/health` 返回；**同时是故障注入的强制关闭开关** |

**绝对不要设置** `ALLOW_FAULT_INJECTION`（代码在 `ENVIRONMENT=production` 时会强制忽略它，但不要依赖这层兜底）。

---

## 六、其他配置项

| 配置 | 生产值 | 作用 |
|---|---|---|
| `observability.enabled` | `true` | 启用可观测性 |
| `observability.logs.persist` | `true` | 日志持久化到控制台可查 |
| `observability.traces.head_sampling_rate` | `0.1` | 追踪采样 10% |
| `triggers.crons` | `["0 3 * * *"]` | 每天 03:00 UTC 清理认证日志 |

**未配置项**（按需决定）：
- `routes` / `workers_dev`：默认走 `*.workers.dev` 子域。若要绑自有域名需额外配置。
- `limits.cpu_ms`：未设置。建议先观测实际 CPU 时间再定。
- `compatibility_flags`：当前代码不用 Node API，**不需要** `nodejs_compat`。

---

## 七、部署前检查命令

```bash
# 1. 确认配置文件无未填占位符
grep -n "<FILL:" wrangler.production.jsonc && echo "❌ 仍有未填占位符" || echo "✅ 占位符已全部填写"

# 2. 确认配置可被解析
node node_modules/wrangler/bin/wrangler.js deploy --dry-run -c wrangler.production.jsonc --outdir=dist

# 3. 确认打包体积
du -sh dist/

# 4. 确认无本地专用逻辑残留
grep -nE "127\.0\.0\.1|localhost|C:\\\\Users|\.wrangler" src/index.js || echo "✅ 无本地路径残留"

# 5. 确认无硬编码 token
grep -nE "lct_" src/index.js || echo "✅ 无硬编码 token"

# 6. 确认 .dev.vars 不会被提交（如已启用 git）
git check-ignore -v .dev.vars

# 7. 确认迁移清单
node node_modules/wrangler/bin/wrangler.js d1 migrations list <d1-database-name> --remote
```

**第 2 步是本阶段唯一未执行的检查**（任务禁止执行 `wrangler deploy`，即使 `--dry-run`）。**这是部署前必须补做的一步。**

---

## 八、部署后验收命令

```bash
# 1. 健康检查（应返回 environment=production）
curl -s https://<worker>.<subdomain>.workers.dev/health

# 2. 无认证应被拒绝
curl -s -o /dev/null -w "%{http_code}\n" https://<worker>.<subdomain>.workers.dev/api/whoami
# 期望 401

# 3. 带合法 token 应通过（token 从 Secrets 对应值取）
curl -s -H "Authorization: Bearer <token>" https://<worker>.<subdomain>.workers.dev/api/whoami
# 期望 200，且 token_mask 为掩码形式

# 4. 故障注入应被强制关闭
curl -s -X POST -H "Authorization: Bearer <write-token>" -H "Content-Type: application/json" \
  -d '{"operation_id":"cloud-probe","record":{"id":"cloud-probe","name":"x","note":"y"},"_inject":"kv_fail"}' \
  https://<worker>.<subdomain>.workers.dev/api/integration/ops
# 期望 400 fault_injection_disabled

# 5. migration 状态
node node_modules/wrangler/bin/wrangler.js d1 migrations list <d1-database-name> --remote
# 期望三个迁移全部已应用

# 6. 云端 batch 事务语义（重跑 Phase 2D 的失败批测试）
curl -s -X POST -H "Authorization: Bearer <admin-token>" -H "Content-Type: application/json" \
  -d '{"marker":"cloudprobe"}' \
  https://<worker>.<subdomain>.workers.dev/api/d1/test-events/batch-fail
# 期望 500，且事后 test_events 无残留

# 7. 限流（生产阈值 120/60）
# 连续发 130 个请求，观察是否出现 429

# 8. CPU 时间与费用
# 在 Cloudflare Dashboard 查看 Metrics
```

---

## 九、必须按顺序执行的云端操作

| 步骤 | 命令 | 产出 |
|---|---|---|
| 1 | `wrangler d1 create <name>` | **真实 database_id** → 填入配置 |
| 2 | `wrangler kv namespace create KV` | **真实 namespace id** → 填入配置 |
| 3 | `wrangler r2 bucket create <name>` | 确认 bucket 名可用 |
| 4 | 生成凭证 → 计算 SHA-256 | `token_sha256` 列表 |
| 5 | `wrangler secret put AUTH_TOKENS -c <prod config>` | 注入凭证表 |
| 6 | `wrangler secret put AUTH_TOKEN_MODE -c <prod config>` | 注入 `hashed` |
| 7 | `wrangler d1 migrations apply <name> --remote` | 5 张表 |
| 8 | `wrangler deploy -c <prod config>` | 部署 |
| 9 | 执行第八节验收命令 | 验收证据 |

**第 1–3 步会产生真实资源，需账号授权。**

---

## 十、成本预估（待云端实测）

**当前完全没有任何成本数据**，因为从未部署。以下仅为关注点：

| 项目 | 关注理由 |
|---|---|
| 请求数 | 每次 API 调用计 1 次 |
| **CPU 时间** | 三存储串行写入，`/api/records` POST 可能接近免费额度 10ms |
| D1 读行数 | 每次 `SELECT` 都计入；`test_auth_log` 查询已加 `LIMIT 50` |
| R2 Class A/B 操作 | 对象读写各计一次 |
| KV 读 | 限流 key 若改用 KV 会显著增加读次数（当前用原生 RateLimit，不占 KV） |

**建议优化**（部署后按实测决定）：
1. 三存储写入改 `Promise.all` 并行
2. 给 `/health` 之外的读接口加短缓存
3. 设置账单告警

---

## 十一、配置差异一览

| 配置项 | 本地 `wrangler.jsonc` | 生产 `wrangler.production.jsonc` |
|---|---|---|
| `name` | `lifeos-cloud-test` | `<FILL:worker-name>` |
| D1 绑定数 | 2（`DB` + `DB_RESTORE`） | **1**（仅 `DB`） |
| `database_id` | 本地占位符 | `<FILL:d1-database-uuid>` |
| KV `id` | 本地占位符 | `<FILL:kv-namespace-id>` |
| R2 `bucket_name` | 本地测试名 | `<FILL:r2-bucket-name>` |
| `vars.ENVIRONMENT` | `local` | `production` |
| `ratelimits.limit/period` | 100 / 10 | **120 / 60** |
| `observability` | 基础 | 含 traces 与 persist |
| `triggers.crons` | 有 | 有 |
| Secrets | `.dev.vars` | `wrangler secret put` |

---

*本清单为配置方案，未创建任何远程资源，未使用虚构 UUID 冒充真实 ID。*
