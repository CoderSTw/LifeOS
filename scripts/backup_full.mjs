// LifeOS 全量备份（当前库 lifeos-v2）
// 只读 D1，不写业务表；输出到 LIFEOS_BACKUP_DIR（默认 Documents/lifeos-backups）。
// 产物：lifeos-v2.sql（完整导出）+ schema.sql + manifest.json + latest.json
//
// 用法：
//   node scripts/backup_full.mjs
//   LIFEOS_BACKUP_DIR=D:/lifeos-backups node scripts/backup_full.mjs
//   node scripts/backup_full.mjs --no-schema
//
// 刻意不做自动删除。保留几代由 storage_report.mjs 报告，删除需人工确认。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const SKIP_SCHEMA = process.argv.includes("--no-schema");

function bjStamp(d = new Date()) {
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  return bj.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

function d1q(sql) {
  const out = execFileSync(process.execPath, [
    WRANGLER, "d1", "execute", DB, "-c", CFG, "--remote", "--json", "--command", sql
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return (j[0] && j[0].results) || [];
}

function d1export(outFile, extra = []) {
  execFileSync(process.execPath, [
    WRANGLER, "d1", "export", DB, "-c", CFG, "--remote", "--output", outFile, "-y", ...extra
  ], { cwd: ROOT, stdio: "inherit" });
}

const stamp = bjStamp();
const dir = path.join(BASE, stamp);
fs.mkdirSync(dir, { recursive: true });
const sqlFile = path.join(dir, "lifeos-v2.sql");
const schemaFile = path.join(dir, "schema.sql");
const manifestFile = path.join(dir, "manifest.json");

console.log("LifeOS 全量备份：" + dir);
console.log("1/4 导出 D1（只读）…");
d1export(sqlFile);
const sqlBytes = fs.statSync(sqlFile).size;
if (sqlBytes < 1024) throw new Error("导出文件异常小：" + sqlBytes + " B");

console.log("2/4 导出 schema 与统计…");
const countsRow = d1q(
  "SELECT COUNT(*) AS total, " +
  "SUM(CASE WHEN canonical=1 THEN 1 ELSE 0 END) AS canonical, " +
  "SUM(CASE WHEN canonical=0 THEN 1 ELSE 0 END) AS noncanonical, " +
  "SUM(CASE WHEN layer='raw' THEN 1 ELSE 0 END) AS raw_docs, " +
  "SUM(CASE WHEN layer='curated' THEN 1 ELSE 0 END) AS curated_docs, " +
  "SUM(CASE WHEN layer='derived' THEN 1 ELSE 0 END) AS derived_docs, " +
  "SUM(CASE WHEN layer='system' THEN 1 ELSE 0 END) AS system_docs, " +
  "SUM(LENGTH(COALESCE(content,''))) AS chars, " +
  "SUM(COALESCE(body_bytes,0)) AS bytes " +
  "FROM documents WHERE COALESCE(deleted_at,'')=''"
)[0] || {};
const pinned = (d1q("SELECT COUNT(*) AS n FROM pinned_facts WHERE active=1")[0] || {}).n || 0;
const cards = d1q("SELECT status, COUNT(*) AS n FROM confirm_cards GROUP BY status");
const cardBy = Object.fromEntries(cards.map((r) => [r.status, Number(r.n || 0)]));
const factIndex = (d1q("SELECT COUNT(*) AS n FROM fact_index")[0] || {}).n || 0;
const migrations = d1q("SELECT COUNT(*) AS n, MAX(id) AS max_id FROM d1_migrations")[0] || {};
const objects = d1q(
  "SELECT type, COUNT(*) AS n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' GROUP BY type"
);
const objectBy = Object.fromEntries(objects.map((r) => [r.type, Number(r.n || 0)]));

const digestRows = d1q(
  "SELECT doc_id, sha256 FROM documents WHERE COALESCE(deleted_at,'')='' ORDER BY doc_id"
);
const dh = crypto.createHash("sha256");
for (const r of digestRows) dh.update(String(r.doc_id) + ":" + String(r.sha256 || "") + "\n");
const contentDigest = dh.digest("hex");

let schemaBytes = 0, schemaSha = "", schemaError = null;
if (!SKIP_SCHEMA) {
  try {
    const ddl = d1q(
      "SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL " +
      "AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' " +
      "ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'view' THEN 2 ELSE 3 END, name"
    );
    const body = ddl.map((r) => {
      const s = String(r.sql || "").trim();
      return s.endsWith(";") ? s : s + ";";
    }).join("\n\n");
    fs.writeFileSync(schemaFile, "-- LifeOS schema, " + new Date().toISOString() + "\n" + body + "\n", "utf8");
    schemaBytes = fs.statSync(schemaFile).size;
    schemaSha = sha256File(schemaFile);
  } catch (e) {
    schemaError = String(e).slice(0, 200);
    console.log("  schema 导出失败（不影响数据备份）：", schemaError);
  }
}

console.log("3/4 计算哈希与清单…");
const sqlSha = sha256File(sqlFile);
const insertCount = (fs.readFileSync(sqlFile, "utf8").match(/INSERT INTO "documents"/g) || []).length;
// 2026-11-19 修口径：dump 里含软删除行（deleted_at 非空），而 counts.documents 只数未删除的。
// 实测 719 行 / 703 未删，门禁每次都误报"导出不完整"并拒绝写 latest.json。
// 对账要比的就是"导出是否包含全部行"，所以用全表行数；未删除数仍作为业务统计保留。
const totalAllRows = Number((d1q("SELECT COUNT(*) AS n FROM documents")[0] || {}).n || 0);
const manifest = {
  kind: "lifeos-full-backup",
  version: 1,
  backup_id: stamp,
  created_at: new Date().toISOString(),
  database: DB,
  sql_file: path.basename(sqlFile),
  sql_bytes: sqlBytes,
  sql_sha256: sqlSha,
  schema_file: schemaBytes ? path.basename(schemaFile) : null,
  schema_bytes: schemaBytes,
  schema_sha256: schemaSha || null,
  schema_error: schemaError,
  sql_documents_inserts: insertCount,
  counts: {
    documents: Number(countsRow.total || 0),
    documents_total: totalAllRows,
    canonical: Number(countsRow.canonical || 0),
    noncanonical: Number(countsRow.noncanonical || 0),
    raw_docs: Number(countsRow.raw_docs || 0),
    curated_docs: Number(countsRow.curated_docs || 0),
    derived_docs: Number(countsRow.derived_docs || 0),
    system_docs: Number(countsRow.system_docs || 0),
    chars: Number(countsRow.chars || 0),
    body_bytes: Number(countsRow.bytes || 0),
    pinned_facts: Number(pinned),
    confirm_cards: cardBy,
    fact_index: Number(factIndex),
    migrations: Number(migrations.n || 0),
    migration_max_id: Number(migrations.max_id || 0),
    objects: objectBy
  },
  content_digest: contentDigest,
  restore_drill: null
};

if (manifest.sql_documents_inserts !== totalAllRows) {
  throw new Error(
    "导出文档数与 D1 不一致：sql=" + manifest.sql_documents_inserts +
    " db=" + totalAllRows + "；不覆盖 latest.json，请检查"
  );
}

fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2), "utf8");
fs.writeFileSync(path.join(BASE, "latest.json"), JSON.stringify({
  backup_id: stamp,
  path: dir,
  created_at: manifest.created_at,
  sql_sha256: sqlSha,
  counts: manifest.counts
}, null, 2), "utf8");

// P5-A 可观测性：备份成功后上报心跳到 lifeos_backup_heartbeat（Workers 侧读此表判"24h 未备份"）。
// 复用 d1q 直接写远程 D1，不依赖 HTTP 鉴权。失败不影响备份产物，仅打印告警。
try {
  const esc = (s) => String(s || "").replace(/'/g, "''");
  d1q(
    "INSERT INTO lifeos_backup_heartbeat (id, backup_id, ok, sql_bytes, sql_sha256, documents, error, finished_at) " +
    "VALUES ('BH-" + esc(stamp) + "', '" + esc(stamp) + "', 1, " + sqlBytes + ", '" + esc(sqlSha) + "', " +
    Number(manifest.counts.documents || 0) + ", NULL, '" + new Date().toISOString() + "')"
  );
  console.log("  心跳已上报 lifeos_backup_heartbeat");
} catch (e) {
  console.log("  心跳上报失败（不影响备份产物）：", String(e).slice(0, 120));
}

console.log("4/4 完成。");
console.log("  文档 " + manifest.counts.documents + " 篇 / " + manifest.counts.chars + " 字 / " + (sqlBytes / 1048576).toFixed(1) + " MB");
console.log("  导出 INSERT " + insertCount + " 条（与 D1 一致）");
console.log("  sql_sha256 " + sqlSha);
console.log("  latest.json 已更新");
