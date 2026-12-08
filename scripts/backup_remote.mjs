// LifeOS 加密异地备份：把 backup_full.mjs 的本地产物 GPG 对称加密后推送到
// GitHub 私有仓库 CoderSTw/LifeOS 的孤儿分支 backups（不污染源码历史）。
//
// 设计（对应实施指令 P0-1）：
//   - 优先推送「今天新生成」的备份；今天还没有新备份则退回 latest.json 指向的备份。
//   - 加密：gpg --symmetric --cipher-algo AES256，口令文件在仓库与备份目录之外
//     （默认 C:/Users/13071/.lifeos/backup_pass.txt），口令与口令文件永不入库。
//   - 防重复：远端文件名内嵌明文 sql 的 sha256 前 12 位，同内容同日子直接跳过。
//   - 保留：日备 14 天；每月首份视为周备保留 8 份；过期在远端分支 git rm。
//   - 日志：本地 <BASE>/remote-push.log 逐行记录；失败另写 D1 lifeos_backup_heartbeat
//     （ok=0，前缀 BR-），成功由 backup_full 的 BH- 心跳覆盖业务侧观测。
//   - 幂等 + 可回滚：脚本只读本地备份目录，只写远端 backups 孤儿分支；任何一步
//     失败 exit 非 0，不产生半成品提交。
//
// 用法：
//   node scripts/backup_remote.mjs              # 自动挑选备份
//   node scripts/backup_remote.mjs 20261124-002443   # 指定备份目录名
//   LIFEOS_BACKUP_DIR=D:/other node scripts/backup_remote.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const REPO_URL = process.env.LIFEOS_BACKUP_REPO || "https://github.com/CoderSTw/LifeOS.git";
const BRANCH = "backups";
const PASS_FILE = path.resolve(process.env.LIFEOS_BACKUP_PASS || "C:/Users/13071/.lifeos/backup_pass.txt");
const DAILY_KEEP = 14;      // 日备保留天数
const MONTHLY_KEEP = 8;     // 每月首份（周备）保留个数
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const argDir = process.argv.slice(2).find((a) => !a.startsWith("--"));

function findGpg() {
  if (process.env.LIFEOS_GPG && fs.existsSync(process.env.LIFEOS_GPG)) return process.env.LIFEOS_GPG;
  const candidates = [
    "C:/Users/13071/AppData/Local/Programs/WorkBuddyAI/resources/vendor/PortableGit/usr/bin/gpg.exe",
    "C:/Program Files (x86)/GnuPT/Programs/gpg.exe",
    "C:/Program Files/GnuPG/bin/gpg.exe",
    "C:/Program Files (x86)/GnuPG/bin/gpg.exe"
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try { execFileSync("gpg", ["--version"], { stdio: "ignore" }); return "gpg"; } catch {}
  throw new Error("找不到 gpg.exe，请设置 LIFEOS_GPG 环境变量");
}
const GPG = findGpg();

function findGit() {
  const candidates = [
    "C:/Users/13071/AppData/Local/Programs/WorkBuddyAI/resources/vendor/PortableGit/mingw64/bin/git.exe",
    "C:/Program Files/Git/cmd/git.exe"
  ];
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return "git";
}
const GIT = findGit();

const LOG_FILE = path.join(BASE, "remote-push.log");
function log(event, detail) {
  const line = new Date().toISOString() + "  " + event + (detail ? "  " + detail : "");
  console.log("  " + line);
  try { fs.appendFileSync(LOG_FILE, line + "\n", "utf8"); } catch {}
}

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

function ensurePassFile() {
  if (!fs.existsSync(PASS_FILE)) {
    fs.mkdirSync(path.dirname(PASS_FILE), { recursive: true });
    const secret = crypto.randomBytes(32).toString("base64");
    fs.writeFileSync(PASS_FILE, secret, { encoding: "utf8" });
    try { fs.chmodSync(PASS_FILE, 0o600); } catch {}
    try { execFileSync("icacls", [PASS_FILE, "/inheritance:r", "/grant:r", `${process.env.USERNAME || os.userInfo().username}:F`], { stdio: "ignore" }); } catch {}
    log("PASSGEN", "口令文件不存在，已新生成：" + PASS_FILE + "（请立即安全备份该文件，丢失口令=备份不可恢复）");
  }
  return PASS_FILE;
}

// ---------- 挑选要推送的备份 ----------
function pickBackupDir() {
  if (argDir) {
    const d = path.join(BASE, argDir);
    if (!fs.existsSync(path.join(d, "manifest.json"))) throw new Error("指定备份无 manifest：" + d);
    return d;
  }
  const latest = JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8"));
  const d = path.resolve(latest.path);
  if (!fs.existsSync(path.join(d, "manifest.json"))) throw new Error("latest.json 指向的备份无 manifest：" + d);
  // latest 的 backup_id 是北京时间日戳（20261124-xxxxxx）；不是今天的，也照样推最新的
  return d;
}

const dir = pickBackupDir();
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const sqlPath = path.join(dir, manifest.sql_file || "lifeos-v2.sql");
const schemaPath = path.join(dir, manifest.schema_file || "schema.sql");
if (!fs.existsSync(sqlPath)) throw new Error("找不到备份 SQL：" + sqlPath);
if (sha256File(sqlPath) !== manifest.sql_sha256) {
  log("ABORT", "本地备份 SHA256 与 manifest 不一致，拒绝推送：" + dir);
  throw new Error("本地备份完整性校验失败：" + dir);
}

const backupId = manifest.backup_id;
const sqlSha12 = String(manifest.sql_sha256).slice(0, 12);
const isMonthFirst = !fs.readdirSync(BASE).some((name) => {
  if (!/^\d{8}-\d{6}$/.test(name) || name >= backupId) return false;
  return name.slice(0, 6) === backupId.slice(0, 6); // 同月且更早 => 本机不是当月首份
});
const tag = isMonthFirst ? "m" : "d";
const sqlRemoteName = `lifeos-${backupId}-${tag}-${sqlSha12}.sql.gpg`;
const metaRemoteName = `lifeos-${backupId}-${tag}-${sqlSha12}.meta.gpg`;

// ---------- 准备隔离工作区（clone backups 孤儿分支） ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lifeos-bk-"));
const work = path.join(tmp, "work");

function git(args, opts = {}) {
  return execFileSync(GIT, ["-C", work, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

try {
  log("START", "backup=" + backupId + " sha=" + sqlSha12 + " tag=" + tag);

  const heads = execFileSync(GIT, ["ls-remote", "--heads", REPO_URL, BRANCH], { encoding: "utf8" }).trim();
  if (heads) {
    execFileSync(GIT, ["clone", "--branch", BRANCH, "--single-branch", REPO_URL, work], { stdio: "pipe", maxBuffer: 16 * 1024 * 1024 });
  } else {
    fs.mkdirSync(work, { recursive: true });
    git(["init", "-b", BRANCH]);
    git(["remote", "add", "origin", REPO_URL]);
    git(["-c", "user.name=lifeos-backup", "-c", "user.email=lifeos-backup@local", "commit", "--allow-empty", "-m", "chore(backup): init encrypted backup branch"]);
  }

  const tracked = new Set(git(["ls-tree", "--name-only", "-r", "HEAD"]).split("\n").filter(Boolean));

  const gpgCommon = ["--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-file", ensurePassFile()];

  // 防重复：同 (日期,sha) 已存在则跳过上传，只走保留清理
  let uploaded = 0;
  if (!tracked.has(sqlRemoteName)) {
    const outSql = path.join(work, sqlRemoteName);
    execFileSync(GPG, [...gpgCommon, "--symmetric", "--cipher-algo", "AES256", "-o", outSql, sqlPath], { stdio: "pipe" });
    if (fs.statSync(outSql).size < 1024) throw new Error("加密产物异常小");
    git(["add", "--", sqlRemoteName]);
    uploaded++;
    log("ENCRYPT", sqlRemoteName + " " + (fs.statSync(outSql).size / 1048576).toFixed(1) + "MB");
  } else {
    log("SKIP", "远端已存在同内容同日备份：" + sqlRemoteName);
  }
  if (!tracked.has(metaRemoteName)) {
    const metaPlain = path.join(tmp, "meta.json");
    fs.writeFileSync(metaPlain, JSON.stringify({
      backup_id: backupId, tag, sql_sha256: manifest.sql_sha256, sql_bytes: manifest.sql_bytes,
      schema_sha256: manifest.schema_sha256 || null, content_digest: manifest.content_digest,
      counts: manifest.counts, created_at: manifest.created_at, local_dir: dir
    }, null, 2), "utf8");
    execFileSync(GPG, [...gpgCommon, "--symmetric", "--cipher-algo", "AES256", "-o", path.join(work, metaRemoteName), metaPlain], { stdio: "pipe" });
    git(["add", "--", metaRemoteName]);
    uploaded++;
  }

  // ---------- 保留策略清理（只动本分支的 lifeos-* 文件） ----------
  const files = git(["ls-files"]).split("\n").filter(Boolean);
  const parse = (n) => {
    const m = n.match(/^lifeos-(\d{8})-(\d{6})-([dm])-([0-9a-f]{12})\.(sql|meta)\.gpg$/);
    return m ? { date: m[1], tag: m[3], sha: m[4], kind: m[5], name: n } : null;
  };
  const parsed = files.map(parse).filter(Boolean);
  const dayBj = new Date(); // 北京“今天”
  const todayBj = new Date(dayBj.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const toKeep = new Set();
  // 日备：最近 DAILY_KEEP 天（按北京日期）
  for (const p of parsed) {
    const ageDays = (Date.parse(todayBj.slice(0, 4) + "-" + todayBj.slice(4, 6) + "-" + todayBj.slice(6, 8)) -
      Date.parse(p.date.slice(0, 4) + "-" + p.date.slice(4, 6) + "-" + p.date.slice(6, 8))) / 86400000;
    if (ageDays >= 0 && ageDays < DAILY_KEEP) { toKeep.add(p.name); continue; }
    // 周备/月备：每月首份，保留 MONTHLY_KEEP 个
  }
  const monthly = [...new Set(parsed.filter((p) => p.tag === "m").map((p) => p.date))].sort().reverse().slice(0, MONTHLY_KEEP);
  for (const mdate of monthly) for (const p of parsed) if (p.date === mdate) toKeep.add(p.name);
  // 本次新上传的永远保留
  for (const n of [sqlRemoteName, metaRemoteName]) toKeep.add(n);
  // 手动补传的旧备份给宽限期，避免「刚上传就被保留策略删掉」
  // （2026-12-08 修：keepPlan 同类问题——月度锚点取了每月最新而非最早，
  //   导致每月首份因日龄超限被判过期；这里按 tag=m 认月度锚点。）
  const GRACE_DAYS = 30;
  const graceCut = Date.now() - GRACE_DAYS * 86400000;
  for (const p of parsed) {
    const ts = Date.parse(p.date.slice(0, 4) + "-" + p.date.slice(4, 6) + "-" + p.date.slice(6, 8) + "T00:00:00Z");
    if (ts > graceCut) toKeep.add(p.name);
  }
  const toRemove = parsed.filter((p) => !toKeep.has(p.name)).map((p) => p.name);
  if (toRemove.length) {
    git(["rm", "--cached", "-q", "--", ...toRemove]);
    for (const n of toRemove) { try { fs.rmSync(path.join(work, n), { force: true }); } catch {} }
    log("PRUNE", "清理过期远端备份 " + toRemove.length + " 个文件");
  }

  // ---------- 提交并推送 ----------
  if (!uploaded && !toRemove.length) {
    log("DONE", "无新内容需推送，无过期需清理");
  } else {
    git(["-c", "user.name=lifeos-backup", "-c", "user.email=lifeos-backup@local",
      "commit", "-m", `backup(${backupId}): ${tag} sha=${sqlSha12} docs=${manifest.counts.documents}`]);
    git(["push", "origin", "HEAD:" + BRANCH]);
    log("PUSHED", sqlRemoteName);
  }

  // 上报远端心跳（成功）
  try {
    const esc = (s) => String(s || "").replace(/'/g, "''");
    execFileSync(process.execPath, [WRANGLER, "d1", "execute", DB, "-c", CFG, "--remote", "--json", "--command",
      "INSERT INTO lifeos_backup_heartbeat (id, backup_id, ok, sql_bytes, sql_sha256, documents, error, finished_at) VALUES (" +
      `'BR-${esc(backupId)}', '${esc(backupId)}', 1, ${Number(manifest.sql_bytes || 0)}, '${esc(manifest.sql_sha256)}', ${Number(manifest.counts.documents || 0)}, 'remote:github-backups', '${new Date().toISOString()}')` +
      " ON CONFLICT(id) DO UPDATE SET ok=1, error='remote:github-backups', finished_at='" + new Date().toISOString() + "'"],
      { cwd: ROOT, stdio: "pipe" });
    log("HEARTBEAT", "BR- 心跳已上报");
  } catch (e) {
    log("HEARTBEAT_FAIL", String(e).slice(0, 160));
  }
  console.log("加密异地备份完成。远端：CoderSTw/LifeOS@" + BRANCH + " 文件：" + sqlRemoteName);
} catch (e) {
  log("FAIL", String(e && e.message || e).slice(0, 400));
  try {
    const esc = (s) => String(s || "").replace(/'/g, "''").slice(0, 200);
    execFileSync(process.execPath, [WRANGLER, "d1", "execute", DB, "-c", CFG, "--remote", "--json", "--command",
      "INSERT OR REPLACE INTO lifeos_backup_heartbeat (id, backup_id, ok, sql_bytes, sql_sha256, documents, error, finished_at) VALUES (" +
      `'BR-${esc(backupId)}', '${esc(backupId)}', 0, ${Number(manifest.sql_bytes || 0)}, '${esc(manifest.sql_sha256)}', ${Number(manifest.counts.documents || 0)}, 'remote-fail: ${esc(e && e.message)}', '${new Date().toISOString()}')`],
      { cwd: ROOT, stdio: "pipe" });
  } catch {}
  throw e;
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}
