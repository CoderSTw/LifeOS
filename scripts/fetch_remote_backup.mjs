// 从 GitHub backups 分支拉取最新加密备份并解密、校验，输出本地路径。
// 与 backup_remote.mjs 配对，构成「异地密文 → 可恢复明文」链路。
//
// 用法：
//   node scripts/fetch_remote_backup.mjs                 # 拉最新一份，解密到临时目录并打印路径
//   node scripts/fetch_remote_backup.mjs --out D:/x      # 解密到指定目录
//   node scripts/fetch_remote_backup.mjs --list          # 只列远端清单
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const REPO_URL = process.env.LIFEOS_BACKUP_REPO || "https://github.com/CoderSTw/LifeOS.git";
const BRANCH = "backups";
const PASS_FILE = path.resolve(process.env.LIFEOS_BACKUP_PASS || "C:/Users/13071/.lifeos/backup_pass.txt");

function findGpg() {
  const c = "C:/Users/13071/AppData/Local/Programs/WorkBuddyAI/resources/vendor/PortableGit/usr/bin/gpg.exe";
  if (fs.existsSync(c)) return c;
  try { execFileSync("gpg", ["--version"], { stdio: "ignore" }); return "gpg"; } catch {}
  throw new Error("找不到 gpg.exe");
}
function findGit() {
  const c = "C:/Users/13071/AppData/Local/Programs/WorkBuddyAI/resources/vendor/PortableGit/mingw64/bin/git.exe";
  if (fs.existsSync(c)) return c;
  return "git";
}
const GPG = findGpg(), GIT = findGit();

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lifeos-fetch-"));
const work = path.join(tmp, "repo");
try {
  execFileSync(GIT, ["clone", "--depth", "1", "--branch", BRANCH, "--single-branch", REPO_URL, work], { stdio: "pipe" });
  const files = execFileSync(GIT, ["-C", work, "ls-files"], { encoding: "utf8" }).split("\n").filter((f) => /^lifeos-.*\.gpg$/.test(f));
  const parse = (n) => {
    const m = n.match(/^lifeos-(\d{8}-\d{6})-([dm])-([0-9a-f]{12})\.(sql|meta)\.gpg$/);
    return m ? { id: m[1], tag: m[2], sha12: m[3], kind: m[4], name: n } : null;
  };
  const parsed = files.map(parse).filter(Boolean).sort((a, b) => (a.id < b.id ? 1 : -1));
  if (process.argv.includes("--list")) {
    for (const p of parsed) console.log(p.id, p.tag, p.kind, p.sha12);
    console.log("共 " + parsed.length + " 个文件");
    process.exit(0);
  }
  const latestId = parsed[0] && parsed[0].id;
  if (!latestId) throw new Error("远端无备份文件");
  const sqlEntry = parsed.find((p) => p.id === latestId && p.kind === "sql");
  const metaEntry = parsed.find((p) => p.id === latestId && p.kind === "meta");
  if (!sqlEntry) throw new Error("最新备份缺少 sql 密文：" + latestId);

  if (!fs.existsSync(PASS_FILE)) throw new Error("口令文件不存在：" + PASS_FILE);
  const gpg = ["--batch", "--quiet", "--pinentry-mode", "loopback", "--passphrase-file", PASS_FILE, "--decrypt"];

  const outDir = (process.argv.find((a) => a.startsWith("--out")) ? process.argv[process.argv.indexOf("--out") + 1] : null) || path.join(BASE, "remote-fetch-" + latestId);
  fs.mkdirSync(outDir, { recursive: true });

  const plainSql = path.join(outDir, "lifeos-v2.sql");
  execFileSync(GPG, [...gpg, "-o", plainSql, path.join(work, sqlEntry.name)], { stdio: "pipe" });
  const sha = sha256File(plainSql);
  const outManifest = path.join(outDir, "manifest.json");
  let verified = false, counts = null, backupId = latestId;
  if (metaEntry) {
    const metaPlain = path.join(outDir, "meta.json");
    execFileSync(GPG, [...gpg, "-o", metaPlain, path.join(work, metaEntry.name)], { stdio: "pipe" });
    const meta = JSON.parse(fs.readFileSync(metaPlain, "utf8"));
    counts = meta.counts;
    // 兼容 manifest.json 供 restore_drill.mjs 直接复用
    fs.writeFileSync(outManifest, JSON.stringify({
      backup_id: backupId, sql_file: "lifeos-v2.sql", sql_bytes: fs.statSync(plainSql).size,
      sql_sha256: meta.sql_sha256, content_digest: meta.content_digest, counts: meta.counts, created_at: meta.created_at
    }, null, 2), "utf8");
    verified = sha === meta.sql_sha256;
  }
  console.log(JSON.stringify({
    ok: !!verified, backup_id: backupId, out_dir: outDir, sql_sha256: sha,
    sha_match_meta: verified, bytes: fs.statSync(plainSql).size,
    counts: counts ? { documents: counts.documents, pinned_facts: counts.pinned_facts } : null
  }, null, 2));
  if (!verified) process.exitCode = 1;
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}
