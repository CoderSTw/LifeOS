// LifeOS V6 · 隔离环境恢复演练（真实执行，不碰生产）
// 用法：node scripts/v60-restore.mjs [dump目录] [--verify-only]
// 目标库：本地 D1（.wrangler/state 下的 miniflare 实例），与生产完全隔离。
//
// 演练踩过的坑，都已修：
//   1) 单条 INSERT 过大 → 本地 D1 直接失败（实测 52KB 可过、199KB 失败），按 40KB 分包；
//   2) 每包起一次 wrangler 进程 → 八千行要跑近一小时；
//   3) 把多条语句拼进 --command 会撞 Windows 命令行长度上限（ENAMETOOLONG，几十 KB 就炸）。
//      现在改成写临时 .sql 文件用 --file 执行：没有命令行长度问题，一张表一次调用。
//   4) 内部表 sqlite_sequence 的 DDL 不该重建，跳过，避免把正常演练报告成"有失败"。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const DIR = (process.argv[2] && !process.argv[2].startsWith("--")) ? process.argv[2]
  : "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";
const VERIFY_ONLY = process.argv.includes("--verify-only");
// 只重跑某几张表（用于修完某个缺陷后快速复验，不必再等二十多分钟全量）
const ONLY = (process.argv.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").map((s) => s.trim()).filter(Boolean);
const allTables = Object.keys(JSON.parse(fs.readFileSync(path.join((process.argv[2] && !process.argv[2].startsWith("--")) ? process.argv[2] : "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump", "manifest.json"), "utf8")).tables);
const TARGETS = ONLY.length ? allTables.filter((t) => ONLY.some((o) => t === o || t.endsWith(o))) : allTables;
if (ONLY.length) console.log("只处理这些表：", TARGETS.join(", "));
const MAX_SQL_CHARS = Number(process.env.MAX_SQL || 40000);      // 单条语句上限
const MAX_STMT_BYTES = Number(process.env.MAX_STMT || 48000);    // 单条语句字节上限（避开 SQLITE_TOOBIG）
const MAX_FILE_BYTES = Number(process.env.MAX_FILE || 512000);   // 每个 .sql 文件上限（避开 SQLITE_TOOBIG）
const SQLDIR = path.join(DIR, "restore-sql");
const t0 = Date.now();

function local(sql) {
  const out = execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
    "--config", "wrangler.production.jsonc", "--local", "--json", "--command", sql],
  ({ cwd: CWD, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }));
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return (j[0] && j[0].results) || [];
}
// 大批量写入走 --file：命令行长度不再是限制。
// 但本地 miniflare 对"整个文件当一次执行"有 SQLITE_TOOBIG 上限（实测 1MB 级就炸，
// lifeos_document 4MB 一个文件直接失败），所以再按 maxBytes 切成多个小文件依次执行。
function localFileParts(label, stmtsArr, maxBytes) {
  const parts = [];
  let cur = [], curBytes = 0;
  const flush = () => { if (cur.length) { parts.push(cur); cur = []; curBytes = 0; } };
  for (const s of stmtsArr) {
    const size = Buffer.byteLength(s, "utf8") + 2;
    if (cur.length && curBytes + size > maxBytes) flush();
    cur.push(s); curBytes += size;
  }
  flush();
  let bytes = 0;
  for (let i = 0; i < parts.length; i++) {
    const r = localFile(label + "-part" + String(i + 1).padStart(3, "0"), parts[i]);
    bytes += r.bytes;
    if (!r.ok) return { ok: false, parts: parts.length, bytes, error: r.error };
  }
  return { ok: true, parts: parts.length, bytes };
}
// 本地 miniflare 的单条语句大小上限（SQLITE_TOOBIG）实测在几十 KB 量级：
// 281KB 的单行（长正文）会被拒。处理方式与 V4 导入器一致——先插前一段，再用
// UPDATE body = body || 下一段 逐段补齐，最终内容逐字节还原，哈希才会一致。
function rowStatements(t, cols, row, capBytes) {
  const vals = (map) => "(" + cols.map((c) => lit(map[c] === undefined ? null : map[c])).join(",") + ")";
  const full = "INSERT OR REPLACE INTO " + t + " (" + cols.map((c) => '"' + c + '"').join(",") + ") VALUES " + vals(row);
  const pk = cols[0];
  if (Buffer.byteLength(full, "utf8") <= capBytes) return [full];
  // 找最长的字符串列（通常是 body_md / snapshot_json / previous_claim）
  let bigCol = null, bigLen = 0;
  for (const c of cols) { const v = row[c]; if (typeof v === "string" && v.length > bigLen) { bigLen = v.length; bigCol = c; } }
  if (!bigCol) return [full];                                    // 没有可分列的大字段：只能整条交给 D1
  const text = row[bigCol];
  // 按字节切段（中文 3 字节/字），每段留足转义与 SQL 开销余量
  const perChars = Math.max(2000, Math.floor(capBytes / 3) - 2000);
  const head = "INSERT OR REPLACE INTO " + t + " (" + cols.map((c) => '"' + c + '"').join(",") + ") VALUES ";
  const first = {};
  for (const c of cols) first[c] = row[c];
  first[bigCol] = text.slice(0, perChars);
  const out = [head + vals(first)];
  const setCol = '"' + bigCol + '" = "' + bigCol + '" || ';
  // 不能用 cols[0] 当主键：lifeos_record_version 这类表没有唯一键，按 entity_type 回写会一次改到一批行。
  // 刚插入的这行一定是表里 rowid 最大的一条，用它定位才安全（恢复演练是单写入顺序执行）。
  const lastRow = " WHERE rowid = (SELECT MAX(rowid) FROM " + t + ")";
  for (let off = perChars; off < text.length; off += perChars) {
    out.push("UPDATE " + t + " SET " + setCol + lit(text.slice(off, off + perChars)) + lastRow);
  }
  return out;
}

function localFile(label, stmts) {
  fs.mkdirSync(SQLDIR, { recursive: true });
  const p = path.join(SQLDIR, label.replace(/[^\w.-]/g, "_") + ".sql");
  fs.writeFileSync(p, stmts.join(";\n") + ";\n", "utf8");
  try {
    execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
      "--config", "wrangler.production.jsonc", "--local", "--file", p],
      { cwd: CWD, encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    return { ok: true, file: p, bytes: fs.statSync(p).size };
  } catch (e) {
    const msg = String(e && (e.stderr || e.message) || e).slice(0, 300);
    return { ok: false, file: p, bytes: fs.existsSync(p) ? fs.statSync(p).size : 0, error: msg };
  }
}
function lit(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
}

const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
const ddlText = fs.readFileSync(path.join(DIR, "schema.sql"), "utf8");
const stmts = ddlText.split(/;\s*\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith("--"));
const INTERNAL = /^CREATE TABLE (IF NOT EXISTS )?(sqlite_|_cf_|d1_migrations)/i;
const failures = [];
const fail = (msg) => { failures.push(msg); console.error("\n[失败] " + msg); };

const ddlByTable = {};
for (const raw of stmts) {
  const mm = raw.match(/^CREATE TABLE (?:IF NOT EXISTS )?\"?([A-Za-z0-9_]+)\"?/i);
  if (mm) ddlByTable[mm[1]] = raw;
}

if (!VERIFY_ONLY) {
  const structural = stmts.filter((s) => !/^CREATE (VIEW|TRIGGER)/i.test(s) && !INTERNAL.test(s))
    .map((s) => s.replace(/^(CREATE UNIQUE INDEX|CREATE INDEX|CREATE TABLE)\b/i, "$1 IF NOT EXISTS"));
  const r1 = localFile("00-structure", structural);
  if (!r1.ok) fail("结构重建失败：" + r1.error);
  console.log("== 结构重建 ==", structural.length, "条 DDL，一次文件执行", r1.ok ? "成功" : "失败", "（" + (r1.bytes / 1024).toFixed(0) + " KB）");

  console.log("== 数据导入 ==");
  for (const t of TARGETS) {
    const file = path.join(DIR, t + ".jsonl");
    if (!fs.existsSync(file)) { console.log("跳过（无文件）", t); continue; }
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    const perTable = [];
    perTable.push("DROP TABLE IF EXISTS " + t);
    if (ddlByTable[t]) perTable.push(ddlByTable[t]);
    const rowsAll = lines.map((l) => JSON.parse(l));
    const cols = rowsAll.length ? Object.keys(rowsAll[0]).filter((c) => c !== "__rowid") : [];
    for (const row of rowsAll) for (const s of rowStatements(t, cols, row, MAX_STMT_BYTES)) perTable.push(s);
    if (perTable.length <= 1 && !lines.length) { console.log("   →", t, "0 行"); continue; }
    const r = localFileParts(t, perTable, MAX_FILE_BYTES);
    if (!r.ok) fail(t + " 导入失败：" + r.error);
    console.log("   →", t, lines.length, "行 /", perTable.length - 1, "条语句 /", r.parts, "个文件 /", (r.bytes / 1024).toFixed(0) + " KB",
      r.ok ? "" : "（失败：" + String(r.error).slice(0, 120) + "）");
  }

  // 重建表会丢索引：导入完成后再执行一遍全部 DDL（IF NOT EXISTS）
  const r3 = localFile("90-indexes", stmts.filter((s) => !/^CREATE (VIEW|TRIGGER)/i.test(s) && !INTERNAL.test(s))
    .map((s) => s.replace(/^(CREATE UNIQUE INDEX|CREATE INDEX|CREATE TABLE)\b/i, "$1 IF NOT EXISTS")));
  if (!r3.ok) fail("补索引失败：" + r3.error);
}

console.log("\n== 回读校验（数量 + 逐表内容 sha256）==");
const WIDE = new Set(["lifeos_document", "lifeos_document_version", "lifeos_record_version", "lifeos_sync_item", "lifeos_operation", "lifeos_task", "lifeos_inbox"]);
// 数量一次查完：每张表都要起一次 wrangler 进程，31 次合 1 次能省好几分钟
const tableNames = TARGETS;
const liveCount = {};
try {
  const counts = local(tableNames.map((t) => "SELECT '" + t + "' AS t, COUNT(*) AS n FROM " + t).join(" UNION ALL "));
  for (const c of counts) liveCount[c.t] = Number(c.n);
} catch (e) {
  fail("合并计数查询失败，退回逐表计数：" + String(e.message).slice(0, 120));
  for (const t of tableNames) {
    try { liveCount[t] = Number(((local("SELECT COUNT(*) AS n FROM " + t)[0]) || {}).n || 0); }
    catch (e2) { liveCount[t] = 0; fail(t + " 计数失败：" + String(e2.message).slice(0, 100)); }
  }
}
let allOk = true;
const report = { checked_at: new Date().toISOString(), target: "local D1 lifeos-mvp-db（隔离环境）", minutes: null, tables: {}, failures };
for (const t of tableNames) {
  const meta = manifest.tables[t];
  const total = liveCount[t] || 0;
  const page = WIDE.has(t) ? 150 : 1000;
  const hash = crypto.createHash("sha256");
  let offset = 0, written = 0;
  while (offset < total) {
    const cols = meta.columns.map((c) => '"' + c + '"').join(",");
    const rows = local("SELECT " + cols + " FROM " + t + " ORDER BY rowid LIMIT " + page + " OFFSET " + offset);
    if (!rows.length) break;
    for (const r of rows) {
      const obj = {};
      meta.columns.forEach((c) => { obj[c] = r[c] === undefined ? null : r[c]; });
      hash.update(JSON.stringify(obj) + "\n");
      written++;
    }
    offset += page;
  }
  const got = hash.digest("hex");
  const ok = written === meta.rows && (meta.rows === 0 || got === meta.sha256);
  if (!ok) {
    allOk = false;
    fail(t + " 校验不一致：" + written + "/" + meta.rows + " 行；哈希 " + got.slice(0, 12) + " vs " + meta.sha256.slice(0, 12));
  }
  report.tables[t] = { expected_rows: meta.rows, restored_rows: written, expected_sha: meta.sha256, restored_sha: got, ok };
  console.log((ok ? "✓ " : "✗ ") + t.padEnd(24), "行数", written + "/" + meta.rows, ok ? "内容哈希一致" : "内容哈希不一致");
}
report.ok = allOk;
report.minutes = Number(((Date.now() - t0) / 60000).toFixed(1));
report.total_rows = Object.values(manifest.tables).reduce((a, b) => a + b.rows, 0);
report.sql_dir = SQLDIR;
report.only = ONLY.length ? TARGETS : null;
fs.writeFileSync(path.join(DIR, ONLY.length ? "restore-verify-partial.json" : "restore-verify.json"), JSON.stringify(report, null, 2));
console.log("\n结论：", allOk ? "隔离环境恢复演练通过（数量、正文、关系逐表哈希一致）" : "存在不一致，详见 restore-verify.json",
  "　用时", report.minutes, "分钟，", report.total_rows, "行");
process.exitCode = allOk ? 0 : 1;
