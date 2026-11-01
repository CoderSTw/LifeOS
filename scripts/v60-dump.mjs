// LifeOS V6 · 云端全量导出（备份）
// 用法：node scripts/v60-dump.mjs [输出目录]
// 产物：每张表一个 JSONL + 一个 manifest.json（行数、列名、每文件 sha256）
// 只读导生产库；不写任何数据。分页读取，避免单条 SQL 过大（SQLITE_TOOBIG）。
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const OUT = process.argv[2] || "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";
const PAGE = Number(process.env.PAGE || 15);

function q(sql) {
  const out = execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
    "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql],
  ({ cwd: CWD, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return (j[0] && j[0].results) || [];
}

fs.mkdirSync(OUT, { recursive: true });
const tables = q("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'lifeos%' ORDER BY name")
  .map((r) => r.name);
const manifest = { kind: "lifeos-d1-dump", dumped_at: new Date().toISOString(), database: "lifeos-mvp-db",
  page_size: PAGE, tables: {} };

for (const t of tables) {
  const cols = q(`PRAGMA table_info(${t})`).map((c) => c.name);
  const total = Number((q(`SELECT COUNT(*) AS n FROM ${t}`)[0] || {}).n || 0);
  const file = path.join(OUT, t + ".jsonl");
  const fh = fs.createWriteStream(file);
  const hash = crypto.createHash("sha256");
  let written = 0, offset = 0;
  while (offset < total) {
    const rows = q(`SELECT rowid AS __rowid, ${cols.map((c) => `"${c}"`).join(",")} FROM ${t} ORDER BY rowid LIMIT ${PAGE} OFFSET ${offset}`);
    if (!rows.length) break;
    for (const r of rows) {
      const line = JSON.stringify(r) + "\n";
      // 内容哈希只按列内容算（跳过 __rowid：恢复后 rowid 可能不同，不能当指纹）
      const canon = {};
      for (const c of cols) canon[c] = r[c] === undefined ? null : r[c];
      hash.update(JSON.stringify(canon) + "\n");
      fh.write(line);
      written++;
    }
    offset += PAGE;
    process.stdout.write(`\r${t}: ${written}/${total}`);
  }
  fh.end();
  manifest.tables[t] = { rows: written, columns: cols, sha256: hash.digest("hex"), file: path.basename(file),
    hash_rule: "canonical-columns-v2（跳过 __rowid，按 PRAGMA 列顺序）" };
  console.log("  →", t, written, "行");
}
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
const totalRows = Object.values(manifest.tables).reduce((a, b) => a + b.rows, 0);
console.log("\n导出完成：", Object.keys(manifest.tables).length, "张表，", totalRows, "行 →", OUT);
