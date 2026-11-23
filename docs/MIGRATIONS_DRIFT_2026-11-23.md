# 迁移登记差异表（drift check）

> 生成：2026-11-23 · P1-D 迁移漂移治理 · 依据：`migrations/*.sql` 文件清单 与 生产库 `lifeos-v2` 的 `d1_migrations` 表逐名比对。
> 方法：只读导出两侧清单 → `comm -3` 取差集。本次治理**只补登记行，不重放任何 SQL**。

## 结论：0 差异

| 侧 | 数量 |
|---|---|
| `migrations/*.sql` 文件 | 39（0002–0040） |
| 生产 `d1_migrations` 登记 | 39 |
| 差集 | **空** |

## 本次补登记的两条（2026-11-23）

| 迁移 | 表实际建于 | 本次动作 | 事前核验 |
|---|---|---|---|
| `0039_memoir_chunk.sql` | 2026-11-22，灌片脚本 `INSERT OR IGNORE` 直建 | `INSERT INTO d1_migrations (name) VALUES ('0039_memoir_chunk.sql')` | 生产 `sqlite_master` 中表 DDL 与迁移文件**逐字一致**；3 条索引齐备（两表共 8 条） |
| `0040_lifeos_relation.sql` | 2026-11-22，`a870dde` 随功能手工建表 | 同上登记 `0040_lifeos_relation.sql` | 同上 |

登记行由 `wrangler d1 execute --remote` 插入，`applied_at` 用表默认值 `(datetime('now'))`，与 wrangler 正常迁移时的写入形式一致（wrangler 登记也仅写 name，时间戳走默认值）。

## 治理原则（沿用方案 P1-D）

1. **不在生产重放历史迁移。** 生产库是唯一权威，表已存在且结构一致时只补登记，重放有数据风险。
2. **新环境从干净库重建时**，走 `migrations/0026_production_baseline.sql` 基线 + 0027 起的增量文件；本次登记后 0039/0040 会随 `d1 migrations apply` 正常重建，不再需要手工建表。
3. 今后新增迁移必须**同一提交里包含迁移文件**（11-04 事故根因即"迁移文件从 0016 之后没提交过"）。

## 复现命令

```bash
npx wrangler d1 execute lifeos-v2 --remote --command "SELECT name FROM d1_migrations ORDER BY id"
ls migrations/*.sql
# 两份名单排序后 comm -3，输出应为空
```
