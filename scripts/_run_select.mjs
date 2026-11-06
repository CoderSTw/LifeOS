// 运行只读 SQL 并打印结果行：wrangler --file 只回执行摘要，不回结果集，
// 所以这里用 --command 逐条跑（参数走数组，避开 shell 转义），再解析 --json。
// 只用于 SELECT；写操作仍走 --file。
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const sqlFile = process.argv[2];
if (!sqlFile) { console.error("用法：node scripts/_run_select.mjs <sql文件>"); process.exit(1); }
const sql = fs.readFileSync(sqlFile, "utf8");
const stmts = sql.split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
const wrangler = "node_modules/wrangler/bin/wrangler.js";
const cfg = "wrangler.production.jsonc";

let totalReads = 0, totalWrites = 0;
for (const stmt of stmts) {
  const out = execFileSync(process.execPath, [wrangler, "d1", "execute", "lifeos-v2", "--remote", "-c", cfg, "--command", stmt, "--json"], {
    encoding: "utf8", maxBuffer: 32 * 1024 * 1024
  });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  for (const block of j) {
    const meta = block.meta || {};
    totalReads += Number(meta.rows_read || 0);
    totalWrites += Number(meta.rows_written || 0);
    const rows = block.results || [];
    if (rows.length) console.log(JSON.stringify(rows, null, 1));
  }
}
console.log(`\n[本次] rows_read=${totalReads} rows_written=${totalWrites}`);
