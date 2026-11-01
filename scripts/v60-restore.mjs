// LifeOS V6 · 隔离环境恢复演练（真实执行，不碰生产）
// 用法：node scripts/v60-restore.mjs [dump目录] [--verify-only]
// 目标库：本地 D1（.wrangler/state 下的 miniflare 实例），与生产完全隔离。
// 步骤：按导出的 DDL 建表 → 按语句大小自动分批插入 → 回读逐表重算 sha256 → 与 manifest 对比。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const DIR = (process.argv[2] && !process.argv[2].startsWith("--")) ? process.argv[2]
  : "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";
const VERIFY_ONLY = process.argv.includes("--verify-only");
// D1 本地执行单条语句有大小上限：实测 52KB 可过、199KB 直接失败（SQLITE 语句长度限制），
// 所以这里取 40KB 保守分包；失败必须当场打印，不能只留在最后的结果文件里。
const MAX_SQL_CHARS = Number(process.env.MAX_SQL || 40000);
const READ_PAGE = Number(process.env.READ_PAGE || 40);

function local(sql) {
  const out = execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
    "--config", "wrangler.production.jsonc", "--local", "--json", "--command", sql],
  ({ cwd: CWD, encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }));
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return (j[0] && j[0].results) || [];
}
function lit(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  return "'" + String(v).replace(/'/g, "''") + "'";
}

const manifest = JSON.parse(fs.readFileSync(path.join(DIR, "manifest.json"), "utf8"));
// DDL 在模块作用域解析：导入前的建表与导入后的索引补建都要用
const ddlText = fs.readFileSync(path.join(DIR, "schema.sql"), "utf8");
const stmts = ddlText.split(/;\s*\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith("--"));
const failures = [];
const fail = (msg) => { failures.push(msg); console.error("\n[失败] " + msg); };

if (!VERIFY_ONLY) {

// 表名 → 建表语句：逐表删表重建时使用，保证结构与生产一致
const ddlByTable = {};
for (const raw of stmts) {
  const mm = raw.match(/^CREATE TABLE (?:IF NOT EXISTS )?\"?([A-Za-z0-9_]+)\"?/i);
  if (mm) ddlByTable[mm[1]] = raw;
}

  let made = 0, skipped = 0;
  for (const raw of stmts) {
    if (/^CREATE (VIEW|TRIGGER)/i.test(raw)) { skipped++; continue; }
    const s = raw.replace(/^(CREATE UNIQUE INDEX|CREATE INDEX|CREATE TABLE)\b/i, "$1 IF NOT EXISTS");
    try { local(s); made++; }
    catch (e) { fail("DDL " + s.slice(0, 50) + " → " + String(e.message).slice(0, 140)); }
  }
  console.log("== 结构重建 == 执行", made, "条，跳过视图/触发器", skipped, "条");

  console.log("== 数据导入 ==");
  for (const t of Object.keys(manifest.tables)) {
    const file = path.join(DIR, t + ".jsonl");
    if (!fs.existsSync(file)) { console.log("跳过（无文件）", t); continue; }
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    // 先删表再按导出的 DDL 重建：早期演练留下的旧结构（缺少新增列）会让 INSERT 静默失败
    try { local("DROP TABLE IF EXISTS " + t); } catch (e) { fail("DROP " + t + ": " + String(e.message).slice(0, 120)); }
    const create = ddlByTable[t];
    if (!create) { fail("缺少 " + t + " 的建表语句，跳过导入"); continue; }
    try { local(create); }
    catch (e) { fail("重建 " + t + ": " + String(e.message).slice(0, 160)); continue; }
    let n = 0, part = 0;
    let i = 0;
    while (i < lines.length) {
      const chunk = [];
      let bytes = 0;
      let j = i;
      for (; j < lines.length; j++) {
        const size = lines[j].length + 4;
        if (chunk.length && bytes + size > MAX_SQL_CHARS) break;
        chunk.push(JSON.parse(lines[j]));
        bytes += size;
      }
      const cols = Object.keys(chunk[0]).filter((c) => c !== "__rowid");
      const head = "INSERT OR REPLACE INTO " + t + " (" + cols.map((c) => '"' + c + '"').join(",") + ") VALUES ";
      const vals = chunk.map((r) => "(" + cols.map((c) => lit(r[c])).join(",") + ")");
      // 贪心可能仍然超限时（单行就很大），退化为逐行插入
      const pieces = [];
      let cur = [];
      for (const v of vals) {
        if (cur.length && (head.length + cur.join(",").length + v.length + 1) > MAX_SQL_CHARS) { pieces.push(cur); cur = []; }
        cur.push(v);
      }
      if (cur.length) pieces.push(cur);
      for (const pc of pieces) {
        try { local(head + pc.join(",")); n += pc.length; }
        catch (e) { fail(t + " 第 " + part + " 包：" + String(e.message).slice(0, 160)); }
        part++;
      }
      i = j;
      process.stdout.write("\r" + t + ": " + n + "/" + lines.length + "（" + part + " 包）");
    }
    console.log("   →", t, n, "行");
  }
}

// 重建表会丢掉索引：导入完成后再执行一遍全部 DDL（IF NOT EXISTS）
for (const raw of stmts) {
  if (/^CREATE (VIEW|TRIGGER)/i.test(raw)) continue;
  const st2 = raw.replace(/^(CREATE UNIQUE INDEX|CREATE INDEX|CREATE TABLE)\b/i, "$1 IF NOT EXISTS");
  try { local(st2); } catch (e) { fail("补索引 " + raw.slice(0, 40) + "：" + String(e.message).slice(0, 120)); }
}

console.log("\n== 回读校验（数量 + 逐表内容 sha256）==");
let allOk = true;
const report = { checked_at: new Date().toISOString(), target: "local D1 lifeos-mvp-db（隔离环境）", tables: {}, failures };
for (const t of Object.keys(manifest.tables)) {
  const meta = manifest.tables[t];
  const total = Number(((local("SELECT COUNT(*) AS n FROM " + t)[0]) || {}).n || 0);
  const hash = crypto.createHash("sha256");
  let offset = 0, written = 0;
  while (offset < total) {
    const cols = meta.columns.map((c) => '"' + c + '"').join(",");
    const rows = local("SELECT " + cols + " FROM " + t + " ORDER BY rowid LIMIT " + READ_PAGE + " OFFSET " + offset);
    if (!rows.length) break;
    for (const r of rows) {
      const obj = {};
      meta.columns.forEach((c) => { obj[c] = r[c] === undefined ? null : r[c]; });
      hash.update(JSON.stringify(obj) + "\n");
      written++;
    }
    offset += READ_PAGE;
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
fs.writeFileSync(path.join(DIR, "restore-verify.json"), JSON.stringify(report, null, 2));
console.log("\n结论：", allOk ? "隔离环境恢复演练通过（数量、正文、关系逐表哈希一致）" : "存在不一致，详见 restore-verify.json");
process.exitCode = allOk ? 0 : 1;
