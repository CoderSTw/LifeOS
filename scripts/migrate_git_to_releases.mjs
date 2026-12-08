// 一次性迁移：把本地仍有的历史备份目录补传到 GitHub Release 通道。
//
// 为什么需要它（2026-12-08）：
//   改造后远端主通道是 Release 资产（可 API 精确删除、不占 git 历史）。
//   本地清理脚本会删掉本地明文目录——必须先确认每份本地明文在远端有对应密文，
//   否则删了就真的没了。所以先把本地历史备份补传一遍，再做本地清理。
//
// 幂等：已存在的资产会跳过；可重复执行。
// 顺序保证：全部补传完成后才执行一次远端保留策略，中途不会互删。
//
// 用法：
//   node scripts/migrate_git_to_releases.mjs            # 补传全部本地历史备份
//   node scripts/migrate_git_to_releases.mjs --dry-run   # 只列出将补传的

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const ROOT = path.resolve(import.meta.dirname, "..");
const DRY = process.argv.includes("--dry-run");
const STAMP_RE = /^\d{8}-\d{6}$/;

// 收集本地标准备份目录（只认带 manifest.json 的）
const dirs = [];
for (const name of fs.readdirSync(BASE)) {
  if (!STAMP_RE.test(name)) continue;
  const dir = path.join(BASE, name);
  const mf = path.join(dir, "manifest.json");
  if (!fs.existsSync(mf)) continue;
  let m = {};
  try { m = JSON.parse(fs.readFileSync(mf, "utf8")); } catch { continue; }
  dirs.push({ name, dir, id: m.backup_id || name, sha: String(m.sql_sha256 || "").slice(0, 12) });
}
dirs.sort((a, b) => (a.name < b.name ? 1 : -1));

console.log("本地标准备份目录 " + dirs.length + " 个");
if (!dirs.length) { console.log("无需迁移"); process.exit(0); }
for (const d of dirs) console.log("  " + d.id + "  sha=" + d.sha);
if (DRY) { console.log("  --dry-run：不执行上传"); process.exit(0); }

// 逐个上传（上传脚本内部跳过已存在的资产）
let ok = 0, fail = 0;
for (const d of dirs) {
  console.log("--- 上传 " + d.id + " ---");
  try {
    execFileSync(process.execPath, [path.join(ROOT, "scripts", "backup_github_release.mjs"), d.name],
      { cwd: ROOT, stdio: "inherit", env: { ...process.env } });
    ok++;
  } catch (e) {
    fail++;
    console.error("  上传失败：" + d.id + "  " + String(e && e.message || e).slice(0, 200));
  }
}
console.log("补传完成：成功 " + ok + "，失败 " + fail);
if (fail) process.exit(1);
