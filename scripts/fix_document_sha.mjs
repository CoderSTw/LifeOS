// P0-3 a 类修补：content 有正文但 sha256/body_bytes 与正文不符的文档，重算对齐并留痕。
//
// 为什么这样设计：D1 无内置 sha256，逐行回传正文扫全库要拖 40MB，且远程查询额度紧张。
// 本脚本用「当日全量备份导出的本地 SQLite」做全表精确扫描（零远程读），
// 得到失配清单后，对生产 D1 逐行 UPDATE，以旧 sha256 为 CAS 条件——
// 若生产行在导出之后又被人改过，条件不命中、跳过并报告，绝不覆盖新值。
// 每行修改前先 INSERT doc_corrections 审计记录（只追加）。可重入。
//
// 用法：
//   node scripts/fix_document_sha.mjs                 # 用 lifeos-backups/latest.json 指向的备份扫描
//   node scripts/fix_document_sha.mjs <备份目录>       # 指定备份
//   node scripts/fix_document_sha.mjs --apply         # 扫描 + 写生产（默认 dry-run）
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const APPLY = process.argv.includes("--apply");
const argDir = process.argv.slice(2).find((a) => !a.startsWith("--"));

function d1q(sql) {
  const out = execFileSync(process.execPath, [
    WRANGLER, "d1", "execute", "lifeos-v2", "-c", "wrangler.production.jsonc", "--remote", "--json", "--command", sql
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return (j[0] && j[0].results) || [];
}

function resolveDir() {
  if (argDir) return path.resolve(BASE, argDir);
  const latest = JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8"));
  return path.resolve(latest.path);
}

const dir = resolveDir();
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const sqlPath = path.join(dir, manifest.sql_file || "lifeos-v2.sql");
console.log("扫描备份：" + dir);

const db = new DatabaseSync(":memory:");
db.exec(fs.readFileSync(sqlPath, "utf8"));
const rows = db.prepare(
  "SELECT doc_id, path, sha256, body_bytes, content, updated_at FROM documents " +
  "WHERE COALESCE(deleted_at,'')='' AND COALESCE(LENGTH(content),0) > 0"
).all();
const bad = [];
for (const r of rows) {
  const text = String(r.content || "");
  const h = crypto.createHash("sha256").update(text, "utf8").digest("hex");
  const bytes = Buffer.byteLength(text, "utf8");
  if (h !== String(r.sha256 || "").toLowerCase() || bytes !== Number(r.body_bytes || 0)) {
    bad.push({ doc_id: r.doc_id, path: r.path, old_sha: String(r.sha256 || ""), new_sha: h, old_bytes: Number(r.body_bytes || 0), new_bytes: bytes });
  }
}
console.log("备份内扫描 " + rows.length + " 行，sha/bytes 失配 " + bad.length + " 行");
for (const b of bad) console.log("  " + b.doc_id + "  " + String(b.path).slice(-60) + "  bytes " + b.old_bytes + " -> " + b.new_bytes);
if (!bad.length) { console.log("全部一致，无需修复"); process.exit(0); }
if (!APPLY) { console.log("dry-run 结束（加 --apply 写生产）"); process.exit(0); }

let fixed = 0, skipped = 0;
for (const b of bad) {
  const esc = (s) => String(s || "").replace(/'/g, "''");
  const now = new Date().toISOString();
  // CAS 前置检查：生产行当前 sha 必须仍等于备份里的旧值，否则说明导出后又改过——跳过。
  const cur = d1q("SELECT sha256, body_bytes, COALESCE(LENGTH(content),0) AS chars FROM documents WHERE doc_id='" + esc(b.doc_id) + "'")[0];
  if (!cur) { console.log("  跳过（生产已无此行）：" + b.doc_id); skipped++; continue; }
  if (String(cur.sha256 || "").toLowerCase() !== b.old_sha.toLowerCase()) {
    console.log("  跳过（导出后生产又被修改）：" + b.doc_id); skipped++; continue;
  }
  // 留痕 + 修补放同一 batch 之外逐条执行（D1 --command 每条独立，失败即停，可重入续跑）
  d1q("INSERT INTO doc_corrections (doc_id, old_text, new_text, edited_at) VALUES ('" + esc(b.doc_id) +
    "', 'sha=" + esc(b.old_sha) + ",bytes=" + b.old_bytes + "', 'sha=" + b.new_sha + ",bytes=" + b.new_bytes + "', '" + now + "')");
  d1q("UPDATE documents SET sha256='" + b.new_sha + "', body_bytes=" + b.new_bytes +
    ", meta_note=COALESCE(meta_note,'') || ' [P0-3] sha_realigned " + now.slice(0, 10) + "'" +
    " WHERE doc_id='" + esc(b.doc_id) + "' AND sha256='" + esc(b.old_sha) + "'");
  fixed++;
  console.log("  fixed " + b.doc_id);
}
console.log("完成：修复 " + fixed + "，跳过 " + skipped);