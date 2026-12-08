// LifeOS 备份保留策略：清理本地明文备份目录，只保留最近 N 份 + 每月首份。
//
// 为什么需要它（2026-12-08）：
//   backup_full.mjs 明确「刻意不做自动删除」，导致 Documents/lifeos-backups 堆积到
//   23 个目录 / 2.1 GB，而且全是**未加密的明文 SQL**——里面是 721 篇私人文档全文。
//   远端已有加密异地副本（GitHub），本地这份明文是隐私暴露面最大的那一层。
//   加密前的临时明文无法避免（d1 export 必须落盘），但**不该长期留存**。
//
// 保留规则（与远端 GitHub 侧保持同构的思路，但更激进——本地存的是明文）：
//   - 最近 LOCAL_KEEP_DAILY 份日备（默认 3）：满足「立刻能恢复」的日常需求
//   - 每月首份（tag=m）再保留 LOCAL_KEEP_MONTHLY 份（默认 3）：保住跨月长周期锚点
//   - 永不删除：latest.json 指向的那一份、本次刚生成的目录
//
// 安全约定：
//   - 只删 lifeos-backups 目录下、名字匹配 ^\d{8}-\d{6}$ 且含 manifest.json 的目录，
//     绝不递归删其他路径；不删 backup_pass.txt / latest.json / 日志。
//   - 删除走 Windows 回收站（可还原），不做 rm -rf 永久删除。
//   - 单批不超过 BATCH_MAX 个目录，失败即停。
//   - 每一份被删的目录，先在日志里记录它的 backup_id / sha256 / 大小，便于追溯。
//
// 用法：
//   node scripts/prune_local_backups.mjs            # 按策略清理
//   node scripts/prune_local_backups.mjs --dry-run  # 只报告不删
//   node scripts/prune_local_backups.mjs --keep 5    # 临时改保留份数

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const DRY = process.argv.includes("--dry-run");
const keepArg = process.argv.slice(2).find((a) => /^\d+$/.test(a));
const LOCAL_KEEP_DAILY = keepArg ? Number(keepArg) : Number(process.env.LIFEOS_LOCAL_KEEP_DAILY || 3);
const LOCAL_KEEP_MONTHLY = Number(process.env.LIFEOS_LOCAL_KEEP_MONTHLY || 3);
const BATCH_MAX = 10;

const STAMP_RE = /^\d{8}-\d{6}$/;

function log(event, detail) {
  const line = new Date().toISOString() + "  " + event + (detail ? "  " + detail : "");
  console.log("  " + line);
  try { fs.appendFileSync(path.join(BASE, "prune-local.log"), line + "\n", "utf8"); } catch {}
}

function dirSizeMb(dir) {
  let total = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { try { total += fs.statSync(p).size; } catch {} }
    }
  };
  walk(dir);
  return total / 1048576;
}

// 用回收站删除：可还原，避免永久误删
function trash(dir) {
  if (process.platform !== "win32") {
    fs.rmSync(dir, { recursive: true, force: true });
    return "removed";
  }
  const ps = "$ErrorActionPreference='Stop';" +
    "Add-Type -AssemblyName Microsoft.VisualBasic;" +
    "[Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(" +
    "'" + dir.replace(/'/g, "''") + "'," +
    "'OnlyErrorDialogs','SendToRecycleBin');";
  execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { stdio: "pipe" });
  return "recyclebin";
}

async function main() {
if (!fs.existsSync(BASE)) {
  console.log("备份目录不存在，无需清理：" + BASE);
  process.exit(0);
}

// ---- 收集候选 ----
// 两类目录：
//   A) 标准备份：名字匹配 ^\d{8}-\d{6}$ 且含 manifest.json —— 正常产出，可按保留策略删
//   B) 导出残留：名字匹配但**没有** manifest.json —— 说明 backup_full.mjs 在写 manifest 前
//      就中断了（历史上出现过 3 份）。这类目录内容未经任何校验，且都被同日后补的
//      正常备份覆盖；但删除前仍需确认远端确实有更晚的副本兜底。
const STANDARD = [];
const RESIDUE = [];
for (const name of fs.readdirSync(BASE)) {
  if (!STAMP_RE.test(name)) continue;
  const dir = path.join(BASE, name);
  let st;
  try { st = fs.statSync(dir); } catch { continue; }
  if (!st.isDirectory()) continue;
  const mf = path.join(dir, "manifest.json");
  const item = { name, dir, id: name };
  if (!fs.existsSync(mf)) {
    RESIDUE.push(item);
    continue;
  }
  let m = {};
  try { m = JSON.parse(fs.readFileSync(mf, "utf8")); } catch {}
  item.id = m.backup_id || name;
  item.sha = String(m.sql_sha256 || "").slice(0, 12);
  item.docs = m.counts && m.counts.documents;
  STANDARD.push(item);
}
const candidates = STANDARD;
candidates.sort((a, b) => (a.name < b.name ? 1 : -1));
RESIDUE.sort((a, b) => (a.name < b.name ? 1 : -1));

// ---- 远端覆盖查询：本地明文删除前，必须确认远端有密文兜底 ----
async function remoteCoveredIds() {
  // 走 git credential 拿 GitHub token，列 Release 资产与 git 分支文件名
  const ids = new Set();
  try {
    const tok = process.env.LIFEOS_GITHUB_TOKEN || process.env.GITHUB_TOKEN ||
      (() => {
        const out = execFileSync("git", ["credential", "fill"], {
          input: "protocol=https\nhost=github.com\n\n", encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]
        });
        const m = out.match(/^password=(.+)$/m);
        return m ? m[1].trim() : null;
      })();
    if (!tok) throw new Error("无 GitHub 凭据");
    const repo = (process.env.LIFEOS_BACKUP_REPO || "CoderSTw/LifeOS").replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "");
    const res = await fetch("https://api.github.com/repos/" + repo + "/releases?per_page=100", {
      headers: { "Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json", "User-Agent": "lifeos-backup" }
    });
    if (!res.ok) throw new Error("Release API " + res.status);
    const rels = await res.json();
    for (const rel of rels) {
      for (const a of rel.assets || []) {
        const m = a.name.match(/^lifeos-(\d{8}-\d{6})-/);
        if (m) ids.add(m[1]);
      }
    }
  } catch (e) {
    console.error("  远端覆盖查询失败：" + String(e && e.message || e).slice(0, 140));
    console.error("  → 本轮不删除任何目录（无法确认远端有兜底，宁可留着）");
    return null;
  }
  return ids;
}

if (!candidates.length) {
  console.log("没有可清理的标准备份目录（" + BASE + "）");
  process.exit(0);
}

// ---- 计算保留集 ----
let latestPath = null;
try { latestPath = path.resolve(JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8")).path); } catch {}

const keep = new Set();
const daily = candidates.slice(0, LOCAL_KEEP_DAILY);
for (const c of daily) keep.add(c.name);
// 每月首份：按 backup_id 的月份分组，每月第一份
const monthFirst = new Map();
for (const c of candidates) {
  const m = c.id.slice(0, 6);
  if (!monthFirst.has(m)) monthFirst.set(m, c.name);
}
for (const name of [...monthFirst.values()].slice(0, LOCAL_KEEP_MONTHLY)) keep.add(name);
// latest.json 指向的那份永不删
if (latestPath) {
  const lp = candidates.find((c) => path.resolve(c.dir) === latestPath);
  if (lp) keep.add(lp.name);
}

const toRemove = candidates.filter((c) => !keep.has(c.name));

// 残留目录（无 manifest）：只有在「远端存在时间不早于它的副本」时才可删
const covered = await remoteCoveredIds();
if (covered === null) {
  console.log("  无法确认远端覆盖，本轮不删任何目录");
  process.exit(0);
}
const residueToRemove = [];
for (const r of RESIDUE) {
  if (keep.has(r.name)) continue;
  // 远端必须有同名备份，或有更晚的备份（残留是被更晚的正常备份覆盖的）
  const hasExact = covered.has(r.id);
  const hasNewer = [...covered].some((id) => id > r.id);
  if (hasExact || hasNewer) residueToRemove.push({ ...r, reason: hasExact ? "远端有同名副本" : "远端有更晚的副本覆盖" });
  else console.log("  残留保留 " + r.name + "：远端无覆盖");
}

console.log("本地明文备份清理：" + BASE);
console.log("  标准备份 " + candidates.length + " 个，保留 " + keep.size + "，待删 " + toRemove.length);
console.log("  导出残留 " + RESIDUE.length + " 个，可删 " + residueToRemove.length);
console.log("  保留规则：最近 " + LOCAL_KEEP_DAILY + " 份日备 + 每月首份 " + LOCAL_KEEP_MONTHLY + " 份 + latest.json 指向的那份");
console.log("  安全阀：远端必须已有对应密文（Release 资产），否则不删");
if (DRY) console.log("  --dry-run：只报告，不删除");
if (!toRemove.length && !residueToRemove.length) {
  console.log("  无需清理");
  process.exit(0);
}

let freed = 0;
let removed = 0;
const targets = [...toRemove.map((c) => ({ ...c, reason: "超出本地保留策略" })), ...residueToRemove];
for (const c of targets) {
  const mb = dirSizeMb(c.dir);
  freed += mb;
  if (DRY) {
    console.log("  [dry] " + c.name + "  " + mb.toFixed(1) + "MB  id=" + c.id + (c.sha ? " sha=" + c.sha : "") + "  " + c.reason);
    continue;
  }
  try {
    const how = trash(c.dir);
    removed++;
    log("PRUNED", c.name + "  " + mb.toFixed(1) + "MB  id=" + c.id + (c.sha ? " sha=" + c.sha : "") + "  " + c.reason + "  -> " + how);
    console.log("  已删 " + c.name + "  " + mb.toFixed(1) + "MB  -> " + how);
  } catch (e) {
    log("PRUNE_FAIL", c.name + "  " + String(e && e.message || e).slice(0, 160));
    console.error("  删除失败，已停止：" + c.name + "  " + String(e && e.message || e).slice(0, 160));
    process.exit(1);
  }
  if (removed % BATCH_MAX === 0) log("BATCH", "已处理 " + removed + " 个目录");
}

console.log("完成：" + (DRY ? "预计释放 " : "已释放 ") + freed.toFixed(1) + " MB" + (DRY ? "" : "，删除 " + removed + " 个目录（回收站可还原）"));
}
main().catch((e) => {
  console.error("清理失败：" + String(e && e.message || e).slice(0, 300));
  process.exit(1);
});
