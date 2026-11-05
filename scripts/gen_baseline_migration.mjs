// 从生产 D1 的 sqlite_master 逐字导出真实 DDL，生成 migrations/0026_production_baseline.sql。
//
// 为什么是「逐字导出」而不是「解析后重排」：
//   schema_diff.mjs 的列级解析（【C】那段）不可靠——它报 documents 缺 content/source，
//   而 /api/search 明明就是靠 documents.content 跑的，所以那是解析器的假阳性。
//   基线文件必须准确，所以这里完全不做解析，直接把 sqlite_master.sql 原样写出去，
//   只在最前面补 IF NOT EXISTS，保证在已有库上重放是 no-op。
//
// 为什么需要这个基线（2026-11-05 审计）：
//   生产 D1 里没有 d1_migrations 表，`wrangler d1 migrations apply` 从未跑过。
//   所以将来任何人第一次跑 apply，D1 会新建 d1_migrations 并把 0002..0025 全部重放，
//   其中 43 条 ALTER TABLE ADD COLUMN 会因列已存在而失败并中断
//   （SQLite 没有 ADD COLUMN IF NOT EXISTS）。这是个埋着的雷。
//   基线 + d1_migrations 引导行一起用，才能把「已应用到哪」这件事固定下来。
//
// 用法：node scripts/gen_baseline_migration.mjs
// 只读生产：只 SELECT sqlite_master，不写生产库。
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "migrations", "0026_production_baseline.sql");

// 排除 sqlite_* 与 _cf_*：后者是 Cloudflare 内部 KV 表，D1 对 CREATE TABLE _cf_KV
// 一律返回 SQLITE_AUTH（哪怕带 IF NOT EXISTS）。实测 2026-11-05 首次执行 0026 就栽在这里。
const SQL = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' AND substr(name,1,4) != '_cf_' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'view' THEN 1 WHEN 'index' THEN 2 ELSE 3 END, name";
const cmd = 'npx wrangler d1 execute lifeos-v2 --remote -c wrangler.production.jsonc --json --command "' + SQL + '"';
const out = execSync(cmd, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const rows = JSON.parse(out.slice(out.indexOf("[")))[0].results || [];

const tables = rows.filter((r) => r.type === "table");
const views = rows.filter((r) => r.type === "view");
const indexes = rows.filter((r) => r.type === "index" && !r.name.startsWith("sqlite_autoindex"));
const triggers = rows.filter((r) => r.type === "trigger");

const L = [];
L.push("-- 0026_production_baseline.sql");
L.push("-- 生产 D1（lifeos-v2）真实 schema 基线，" + new Date().toISOString().slice(0, 10) + " 由 scripts/gen_baseline_migration.mjs 逐字导出。");
L.push("--");
L.push("-- 这份文件存在的理由：生产库里没有 d1_migrations 表，migrations apply 从未跑过，");
L.push("-- 「哪些迁移已应用」在 D1 侧无从查起。本文件把生产当下的真实结构固定成一份可重放的基线：");
L.push("-- 全部 CREATE 都带 IF NOT EXISTS，在已有库上重放是 no-op，在全新库上一次建成。");
L.push("--");
L.push("-- 只有 DDL，不含任何数据行，因此不含个人档案，可以入库。");
L.push("--");
L.push("-- ⚠ 不要单独重放 0002..0025：那批文件里有 43 条 ALTER TABLE ADD COLUMN，");
L.push("--   SQLite 没有 ADD COLUMN IF NOT EXISTS，在已有列的库上重放必失败并中断。");
L.push("--   正确姿势见 docs/MIGRATIONS.md。");
L.push("");
L.push("-- 统计：" + tables.length + " 张表 / " + views.length + " 个视图 / " + indexes.length + " 个索引 / " + triggers.length + " 个触发器");
L.push("");

L.push("-- ==================== 表 ====================");
for (const t of tables) {
  let sql = String(t.sql).trim();
  // 补 IF NOT EXISTS（逐字保留其余部分，不改列定义）
  sql = sql.replace(/^CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i, "CREATE TABLE IF NOT EXISTS ");
  L.push("");
  L.push("-- " + t.name);
  L.push(sql.endsWith(";") ? sql : sql + ";");
}

if (views.length) {
  L.push("");
  L.push("-- ==================== 视图 ====================");
  for (const v of views) {
    let sql = String(v.sql).trim();
    sql = sql.replace(/^CREATE\s+VIEW\s+(?!IF\s+NOT\s+EXISTS)/i, "CREATE VIEW IF NOT EXISTS ");
    L.push("");
    L.push("-- " + v.name);
    L.push(sql.endsWith(";") ? sql : sql + ";");
  }
}

if (indexes.length) {
  L.push("");
  L.push("-- ==================== 索引 ====================");
  for (const i of indexes) {
    let sql = String(i.sql).trim();
    sql = sql.replace(/^CREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)/i, (m) => m.replace(/INDEX\s+$/i, "INDEX IF NOT EXISTS "));
    L.push(sql.endsWith(";") ? sql : sql + ";");
  }
}

if (triggers.length) {
  L.push("");
  L.push("-- ==================== 触发器 ====================");
  for (const t of triggers) {
    const sql = String(t.sql).trim();
    L.push("");
    L.push("-- " + t.name);
    L.push(sql.endsWith(";") ? sql : sql + ";");
  }
}

L.push("");
L.push("-- ==================== 迁移台账引导 ====================");
L.push("-- 生产库没有 d1_migrations。下面把 0002..0026 全部登记为「已应用」，");
L.push("-- 这样将来第一次跑 wrangler d1 migrations apply --remote 时不会重放历史文件。");
L.push("-- 只在表不存在时建，已存在则逐条 INSERT OR IGNORE，重放安全。");
L.push("CREATE TABLE IF NOT EXISTS d1_migrations (");
L.push("  id         INTEGER PRIMARY KEY AUTOINCREMENT,");
L.push("  name       TEXT NOT NULL UNIQUE,");
L.push("  applied_at TEXT NOT NULL DEFAULT (datetime('now'))");
L.push(");");
const names = fs.readdirSync(path.join(ROOT, "migrations")).filter((f) => f.endsWith(".sql")).sort();
// 首次生成时 OUT 还没落盘，readdirSync 读不到它自己，这里显式补上。
if (!names.includes("0026_production_baseline.sql")) names.push("0026_production_baseline.sql");
names.sort();
for (const n of names) L.push("INSERT OR IGNORE INTO d1_migrations (name) VALUES ('" + n + "');");
L.push("");

fs.writeFileSync(OUT, L.join("\n"), "utf8");
const bytes = fs.statSync(OUT).size;
console.log("已生成 " + path.relative(ROOT, OUT));
console.log("  " + bytes + " 字节 / " + L.length + " 行");
console.log("  表 " + tables.length + " / 视图 " + views.length + " / 索引 " + indexes.length + " / 触发器 " + triggers.length);
console.log("  登记为已应用的迁移文件 " + names.length + " 个：" + names[0] + " … " + names[names.length - 1]);
const hasData = /^INSERT INTO (?!d1_migrations)/m.test(L.join("\n"));
console.log("  含数据行（应为 false）：" + hasData);
