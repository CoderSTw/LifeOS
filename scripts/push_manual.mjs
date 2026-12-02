// 把手册正文同步到云端（App 的「使用说明」读的就是库里这一份）
//
// 为什么单独要一个脚本：手册有三个地方——docs/manual/*.md（权威）、src/manual-content.js
// （随页面下发的副本，build-manual 生成）、云端 documents 里 category='manual' 那一篇（App 优先读的）。
// 前两个由 npm run manual 管，第三个必须有人推，否则代码改了、App 里还念旧文案。
//
// 2026-12-01 重写：原来走 POST /api/upload，但那个接口只插入、不更新——同一个 path 会撞
// documents.path 的唯一约束返回 409 path_conflict（sha256 相同才跳过）。手册是要原地改的，
// 所以改成按 doc_id 直接 UPDATE 那一行，写操作走 wrangler d1 execute --file（AGENTS 的规矩）。
//
// 用法：
//   node scripts/push_manual.mjs                                  # 原地更新正文，路径与标题不动
//   node scripts/push_manual.mjs --path 系统说明/使用说明.md        # 顺带改名（标题取文件名）
//   node scripts/push_manual.mjs --dry                            # 只看会改什么，不落库
//
// 额度影响：1 次读（取现有 doc_id / sha256）+ 1 次 UPDATE。sha256 相同直接跳过，重复跑不白写。
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const SRC_MD = path.join(ROOT, "docs/manual/LifeOS_用户操作手册.md");
const WRANGLER = "node_modules/wrangler/bin/wrangler.js";
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";

const argv = process.argv.slice(2);
const pathArg = argv.indexOf("--path");
const NEW_PATH = pathArg >= 0 ? (argv[pathArg + 1] || "").trim() : "";
const DRY = argv.includes("--dry");

const body = fs.readFileSync(SRC_MD, "utf8");
const version = (body.match(/手册版本：\s*(\S+)/) || [])[1] || "unknown";
const sha = crypto.createHash("sha256").update(body, "utf8").digest("hex");
const bytes = Buffer.byteLength(body, "utf8");

function sql(stmt) {
  const out = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", DB, "--remote", "-c", CFG, "--command", stmt, "--json"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  const clean = out.replace(/\u001b\[[0-9;]*m/g, "");
  const i = clean.indexOf("[\n");
  let depth = 0, end = -1;
  for (let k = i; k < clean.length; k++) {
    if (clean[k] === "[") depth++;
    else if (clean[k] === "]") { depth--; if (!depth) { end = k; break; } }
  }
  return JSON.parse(clean.slice(i, end + 1))[0];
}

// 1) 找到云端那一篇（category='manual' 的当前版）
const cur = sql("SELECT doc_id, path, title, sha256, length(content) AS n FROM documents " +
  "WHERE category='manual' AND COALESCE(deleted_at,'')='' ORDER BY canonical DESC, updated_at DESC LIMIT 1");
const row = (cur.results || [])[0];
if (!row) {
  console.error("云端没有 category='manual' 的文档，先手动建一篇再推。");
  process.exit(1);
}
console.log(`云端现状：${row.path} · ${row.n} 字 · sha ${String(row.sha256 || "").slice(0, 12)}`);
console.log(`本地版本：${version} · ${body.length} 字 · sha ${sha.slice(0, 12)}`);

if (row.sha256 === sha && (!NEW_PATH || NEW_PATH === row.path)) {
  console.log("内容与云端一致，不用推。");
  process.exit(0);
}

const targetPath = NEW_PATH || row.path;
const targetTitle = targetPath.split(/[\\/]/).pop() || targetPath;
const now = new Date().toISOString();

// 2) 生成 UPDATE 语句（单引号翻倍转义；整段正文不进命令行，走 --file）
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const stmt =
  "UPDATE documents SET content=" + q(body) +
  ", body_bytes=" + bytes +
  ", sha256=" + q(sha) +
  ", title=" + q(targetTitle) +
  ", path=" + q(targetPath) +
  ", updated=" + q(now) + ", updated_at=" + q(now) +
  " WHERE doc_id=" + q(row.doc_id) + ";\n";

if (DRY) {
  console.log("--dry：会执行 " + stmt.slice(0, 120) + " …（正文 " + bytes + " 字节）");
  process.exit(0);
}

const tmp = path.join(os.tmpdir(), "lifeos_push_manual.sql");
fs.writeFileSync(tmp, stmt, "utf8");
execFileSync(process.execPath,
  [WRANGLER, "d1", "execute", DB, "--remote", "-c", CFG, "--file", tmp],
  { encoding: "utf8", stdio: "inherit" });

// 3) 回读确认
const after = sql("SELECT doc_id, path, title, sha256, length(content) AS n FROM documents WHERE doc_id=" + q(row.doc_id));
const a = (after.results || [])[0] || {};
console.log(`回读：${a.path} · ${a.n} 字 · sha ${String(a.sha256 || "").slice(0, 12)}`);
if (a.sha256 !== sha) {
  console.error("回读 sha256 与本地不一致，没写进去。");
  process.exit(1);
}
console.log("推送完成：" + version + " 已生效（App 点开「使用说明」读的就是这一份）。");
