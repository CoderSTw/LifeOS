// 原始层清单：为桌面\原始数据 生成逐文件 SHA-256 清单。
// 不复制文件、不移动文件；只证明“原始层今天是什么样、和上次比有没有漂移”。
//
// 用法：
//   node scripts/raw_manifest.mjs
//   LIFEOS_RAW_DIR=D:/原始数据 node scripts/raw_manifest.mjs
//   LIFEOS_BACKUP_DIR=D:/lifeos-backups node scripts/raw_manifest.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const RAW_DIR = path.resolve(process.env.LIFEOS_RAW_DIR || "C:/Users/13071/Desktop/原始数据");
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const OUT = path.join(BASE, "raw-manifest.json");

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

if (!fs.existsSync(RAW_DIR)) throw new Error("原始层不存在：" + RAW_DIR);
const files = walk(RAW_DIR).map((p) => path.relative(RAW_DIR, p).replace(/\\/g, "/")).sort();
console.log("原始层：" + RAW_DIR + "（" + files.length + " 个文件）");

const entries = [];
let totalBytes = 0;
for (const rel of files) {
  const p = path.join(RAW_DIR, rel);
  const st = fs.statSync(p);
  const sha = sha256File(p);
  totalBytes += st.size;
  entries.push({ path: rel, size: st.size, sha256: sha });
  process.stdout.write("\r" + entries.length + "/" + files.length);
}
process.stdout.write("\n");

const dh = crypto.createHash("sha256");
for (const e of entries) dh.update(e.path + ":" + e.size + ":" + e.sha256 + "\n");
const digest = dh.digest("hex");

let prev = null;
try { prev = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch {}
const changes = { added: [], removed: [], modified: [] };
if (prev && Array.isArray(prev.files)) {
  const old = new Map(prev.files.map((e) => [e.path, e]));
  const now = new Map(entries.map((e) => [e.path, e]));
  for (const [p, e] of now) {
    const o = old.get(p);
    if (!o) changes.added.push(p);
    else if (o.size !== e.size || o.sha256 !== e.sha256) changes.modified.push(p);
  }
  for (const p of old.keys()) if (!now.has(p)) changes.removed.push(p);
}

const manifest = {
  kind: "lifeos-raw-manifest",
  generated_at: new Date().toISOString(),
  raw_dir: RAW_DIR,
  total_files: entries.length,
  total_bytes: totalBytes,
  digest,
  files: entries
};
fs.mkdirSync(BASE, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 2), "utf8");

console.log("写出：" + OUT);
console.log("  " + entries.length + " 文件 / " + (totalBytes / 1048576).toFixed(1) + " MB");
console.log("  digest " + digest);
if (prev) {
  console.log("  与上次相比：新增 " + changes.added.length + " / 修改 " + changes.modified.length + " / 删除 " + changes.removed.length);
  if (changes.added.length || changes.modified.length || changes.removed.length) {
    console.log("  变化明细已记录在本次运行输出；原始层仍需人工确认后才能改。");
  }
}
