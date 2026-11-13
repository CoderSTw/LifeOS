// LifeOS V6 · 云端全量导出（备份）
// 用法：node scripts/v60-dump.mjs [输出目录]
// 只读导生产库；不写任何数据。
//
// 这个脚本踩过两个坑，都已修掉：
//   1) 用 WriteStream 边写边跑，进程中途崩溃时缓冲全部丢失，目录里一个文件都没有——
//      现在每页读到的行立刻 appendFileSync 落盘，崩溃也只会丢"当前这一页"。
//   2) D1 远端偶发 "terminated"（响应过大/瞬时错误）会直接让整次备份失败——
//      现在按 分页→减半→逐行 三级重试，并在结果里如实记录重试次数。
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
// 同步退避：备份脚本是顺序执行，简单阻塞即可（不依赖 shell 的 sleep）
function nap(ms) {
  try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { const t = Date.now(); while (Date.now() - t < ms) { } }
}
// 带退避的读取：D1 远端 "terminated" 属于瞬时/过大错误，缩小分页重试而不是放弃整份备份
function qRetry(sql, tries = 3) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try { return q(sql); } catch (e) { last = e; nap(2000 * (i + 1)); }
  }
  throw last || new Error("读取失败");
}

fs.mkdirSync(OUT, { recursive: true });
const tables = q("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'lifeos%' ORDER BY name").map((r) => r.name);
const manifest = { kind: "lifeos-d1-dump", dumped_at: new Date().toISOString(), database: "lifeos-mvp-db",
  page_size: PAGE, tables: {} };
const retries = [];

for (const t of tables) {
  const cols = q(`PRAGMA table_info(${t})`).map((c) => c.name);
  const total = Number((q(`SELECT COUNT(*) AS n FROM ${t}`)[0] || {}).n || 0);
  const file = path.join(OUT, t + ".jsonl");
  fs.writeFileSync(file, "");                       // 先清空，避免上一次的残留混进本轮
  const hash = crypto.createHash("sha256");
  let written = 0, offset = 0, pageSize = PAGE;
  while (offset < total) {
    let rows = [];
    try {
      rows = qRetry(`SELECT rowid AS __rowid, ${cols.map((c) => `"${c}"`).join(",")} FROM ${t} ORDER BY rowid LIMIT ${pageSize} OFFSET ${offset}`);
    } catch (e) {
      if (pageSize > 1) {                            // 这一页太大：缩小一半再来
        retries.push({ table: t, offset, page_size: pageSize, error: String(e.message).slice(0, 80) });
        pageSize = Math.max(1, Math.floor(pageSize / 2));
        continue;
      }
      throw e;
    }
    if (!rows.length) break;
    const chunk = rows.map((r) => {
      const canon = {};
      for (const c of cols) canon[c] = r[c] === undefined ? null : r[c];
      hash.update(JSON.stringify(canon) + "\n");     // 内容哈希只按列内容算（跳过 __rowid）
      return JSON.stringify(r) + "\n";
    }).join("");
    fs.appendFileSync(file, chunk, "utf8");          // 立刻落盘，不靠缓冲
    written += rows.length;
    offset += rows.length;
    if (rows.length < pageSize && offset < total) { /* 尾部不足一页，下一轮自然结束 */ }
    process.stdout.write(`\r${t}: ${written}/${total}（页 ${pageSize}）`);
  }
  manifest.tables[t] = { rows: written, columns: cols, sha256: hash.digest("hex"), file: path.basename(file),
    hash_rule: "canonical-columns-v2（跳过 __rowid，按 PRAGMA 列顺序）" };
  console.log("  →", t, written, "行", written !== total ? "（与 COUNT 不一致！）" : "");
}
fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest, null, 2));
if (retries.length) fs.writeFileSync(path.join(OUT, "dump-retries.json"), JSON.stringify(retries, null, 2));

// 自检：逐表回读文件行数、重算哈希，与清单比对；不一致就报错，绝不允许"看起来备份好了"
let selfOk = true;
const check = {};
for (const t of Object.keys(manifest.tables)) {
  const meta = manifest.tables[t];
  const p = path.join(OUT, meta.file);
  const lines = fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean) : [];
  const h = crypto.createHash("sha256");
  for (const l of lines) {
    const r = JSON.parse(l);
    const canon = {};
    for (const c of meta.columns) canon[c] = r[c] === undefined ? null : r[c];
    h.update(JSON.stringify(canon) + "\n");
  }
  const ok = lines.length === meta.rows && h.digest("hex") === meta.sha256;
  check[t] = { file_rows: lines.length, manifest_rows: meta.rows, ok };
  if (!ok) { selfOk = false; console.log("✗ 自检不一致：", t, lines.length, "vs", meta.rows); }
}
fs.writeFileSync(path.join(OUT, "dump-selfcheck.json"), JSON.stringify({ checked_at: new Date().toISOString(), ok: selfOk, tables: check, retries: retries.length }, null, 2));

const totalRows = Object.values(manifest.tables).reduce((a, b) => a + b.rows, 0);
console.log("\n导出完成：", Object.keys(manifest.tables).length, "张表，", totalRows, "行，重试", retries.length, "次，自检",
  selfOk ? "通过" : "不通过", "→", OUT);
if (!selfOk) process.exitCode = 1;
