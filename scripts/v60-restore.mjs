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
const MAX_SQL_CHARS = Number(process.env.MAX_SQL || 40000);      // 单条语句上限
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
// 大批量写入走 --file：命令行长度不再是限制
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
  for (const t of Object.keys(manifest.tables)) {
    const file = path.join(DIR, t + ".jsonl");
    if (!fs.existsSync(file)) { console.log("跳过（无文件）", t); continue; }
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    try { local("DROP TABLE IF EXISTS " + t); } catch (e) { fail("DROP " + t + "：" + String(e.message).slice(0, 120)); }
    if (ddlByTable[t]) { try { local(ddlByTable[t]); } catch (e) { fail("重建 " + t + "：" + String(e.message).slice(0, 160)); } }
    const ins = [];
    let cur = [], curBytes = 0;
    const push = () => {
      if (!cur.length) return;
      const cols = Object.keys(cur[0]).filter((c) => c !== "__rowid");
      const head = "INSERT OR REPLACE INTO " + t + " (" + cols.map((c) => '"' + c + '"').join(",") + ") VALUES ";
      ins.push(head + cur.map((r) => "(" + cols.map((c) => lit(r[c])).join(",") + ")"));
      cur = []; curBytes = 0;
    };
    for (const line of lines) {
      const row = JSON.parse(line);
      const size = line.length + 4;
      if (cur.length && curBytes + size > MAX_SQL_CHARS) push();
      cur.push(row); curBytes += size;
      // 单行本身就超限时（长正文）不跳过：它自己成为一条语句，交给 --file 执行，
      // 命令行长度限制已经不再是问题
      if (curBytes > MAX_SQL_CHARS) push();
    }
    push();
    if (!ins.length) { console.log("   →", t, "0 行"); continue; }
    const r = localFile(t, ins);
    if (!r.ok) fail(t + " 导入失败：" + r.error);
    console.log("   →", t, lines.length, "行 /", ins.length, "条语句 /", (r.bytes / 1024).toFixed(0) + " KB", r.ok ? "" : "（失败）");
  }

  // 重建表会丢索引：导入完成后再执行一遍全部 DDL（IF NOT EXISTS）
  const r3 = localFile("90-indexes", stmts.filter((s) => !/^CREATE (VIEW|TRIGGER)/i.test(s) && !INTERNAL.test(s))
    .map((s) => s.replace(/^(CREATE UNIQUE INDEX|CREATE INDEX|CREATE TABLE)\b/i, "$1 IF NOT EXISTS")));
  if (!r3.ok) fail("补索引失败：" + r3.error);
}

console.log("\n== 回读校验（数量 + 逐表内容 sha256）==");
const WIDE = new Set(["lifeos_document", "lifeos_document_version", "lifeos_record_version", "lifeos_sync_item", "lifeos_operation", "lifeos_task", "lifeos_inbox"]);
let allOk = true;
const report = { checked_at: new Date().toISOString(), target: "local D1 lifeos-mvp-db（隔离环境）", minutes: null, tables: {}, failures };
for (const t of Object.keys(manifest.tables)) {
  const meta = manifest.tables[t];
  const total = Number(((local("SELECT COUNT(*) AS n FROM " + t)[0]) || {}).n || 0);
  const page = WIDE.has(t) ? 25 : 200;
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
fs.writeFileSync(path.join(DIR, "restore-verify.json"), JSON.stringify(report, null, 2));
console.log("\n结论：", allOk ? "隔离环境恢复演练通过（数量、正文、关系逐表哈希一致）" : "存在不一致，详见 restore-verify.json",
  "　用时", report.minutes, "分钟，", report.total_rows, "行");
process.exitCode = allOk ? 0 : 1;
