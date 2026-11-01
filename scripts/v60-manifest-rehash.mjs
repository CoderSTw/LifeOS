// LifeOS V6.1 · 备份清单哈希口径修正
//
// 为什么要这个脚本：第一次恢复演练里，连只有一行的表都报"内容哈希不一致"。
// 原因不是数据坏了，而是哈希口径不一致——导出时把 SQLite 的 __rowid 也算进了哈希，
// 恢复时按列名重算却没有 __rowid；rowid 在恢复后本来就可能不同，绝不能当作内容指纹。
// 修正：内容哈希一律只按 PRAGMA 列顺序计算（跳过 __rowid），JSONL 里仍保留 __rowid 以便逐字节还原。
// 这样已导出的备份不必重跑，只把 manifest.json 的哈希口径重算一遍（旧 manifest 备份为 manifest.v1.json）。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DIR = (process.argv[2] && !process.argv[2].startsWith("--"))
  ? process.argv[2] : "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";
const manifestPath = path.join(DIR, "manifest.json");
const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

function canonical(row, cols) {
  const out = {};
  for (const c of cols) out[c] = row[c] === undefined ? null : row[c];
  return JSON.stringify(out) + "\n";
}

let changed = 0;
for (const t of Object.keys(m.tables)) {
  const meta = m.tables[t];
  const file = path.join(DIR, t + ".jsonl");
  if (!fs.existsSync(file)) { console.log("跳过（无文件）", t); continue; }
  const hash = crypto.createHash("sha256");
  let rows = 0;
  for (const line of fs.readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    hash.update(canonical(JSON.parse(line), meta.columns));
    rows++;
  }
  const got = hash.digest("hex");
  if (got !== meta.sha256) changed++;
  meta.sha256_old_with_rowid = meta.sha256;
  meta.sha256 = got;
  meta.rows = rows;
  meta.hash_rule = "canonical-columns-v2（跳过 __rowid，按 PRAGMA 列顺序）";
}
fs.copyFileSync(manifestPath, path.join(DIR, "manifest.v1.json"));
m.hash_rule = "canonical-columns-v2";
m.rehashed_at = new Date().toISOString();
fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2));
console.log("清单哈希已按统一口径重算：", Object.keys(m.tables).length, "张表，其中", changed, "张的哈希发生变化");
console.log("旧清单备份 →", path.join(DIR, "manifest.v1.json"));
