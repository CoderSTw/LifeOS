// 导出生产库的完整 DDL（表、索引、视图），供隔离环境重建使用。
// 用法：node scripts/v60-schema-export.mjs [dump目录]
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const W = "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const DIR = process.argv[2] || "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";

function q(sql) {
  const out = execFileSync(process.execPath, [W, "d1", "execute", "lifeos-mvp-db",
    "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql],
  ({ cwd: CWD, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text);
  return (j[0] && j[0].results) || [];
}

const rows = q("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type='table' DESC, name");
fs.mkdirSync(DIR, { recursive: true });
const body = rows.map((r) => (r.sql.trim().endsWith(";") ? r.sql.trim() : r.sql.trim() + ";")).join("\n\n");
fs.writeFileSync(path.join(DIR, "schema.sql"),
  "-- lifeos-mvp-db DDL，导出于 " + new Date().toISOString() + "，对象数 " + rows.length + "\n" + body + "\n");
console.log("schema.sql 写出：", rows.length, "个对象（表/索引/视图）");
