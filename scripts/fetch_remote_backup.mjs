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
const REPO = REPO_URL.replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "");
const OWNER = REPO.split("/")[0];
const NAME = REPO.split("/")[1];
const API = "https://api.github.com";
const RELEASE_PREFIX = "lifeos-backup-";

// ---------- GitHub API（Release 通道用）----------
async function ghToken() {
  const fromEnv = process.env.LIFEOS_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  try {
    const out = execFileSync("git", ["credential", "fill"], {
      input: "protocol=https\nhost=github.com\n\n", encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]
    });
    const m = out.match(/^password=(.+)$/m);
    if (m && m[1].trim()) return m[1].trim();
  } catch {}
  throw new Error("拿不到 GitHub 凭据：请设置 LIFEOS_GITHUB_TOKEN");
}

async function ghApi(method, url, body) {
  const headers = {
    "Authorization": "Bearer " + (await ghToken()),
    "X-GitHub-Api-Version": "2022-11-28",
    "Accept": "application/vnd.github+json",
    "User-Agent": "lifeos-backup"
  };
  const opt = { method, headers };
  if (body !== undefined) {
    if (Buffer.isBuffer(body)) { headers["Content-Type"] = "application/octet-stream"; opt.body = body; }
    else { headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  }
  const res = await fetch(url, opt);
  if (!res.ok) throw new Error(method + " " + url + " → " + res.status + " " + (await res.text()).slice(0, 200));
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

async function listReleaseAssets() {
  const releases = await ghApi("GET", API + "/repos/" + OWNER + "/" + NAME + "/releases?per_page=100");
  const out = [];
  for (const rel of releases || []) {
    if (!rel.tag_name.startsWith(RELEASE_PREFIX)) continue;
    for (const a of rel.assets || []) {
      const m = a.name.match(/^lifeos-(\d{8}-\d{6})-([dm])-([0-9a-f]{12})\.(sql|meta)\.gpg$/);
      if (!m) continue;
      out.push({ id: m[1], tag: m[2], sha12: m[3], kind: m[4], name: a.name, api_url: a.url });
    }
  }
  return out;
}

async function downloadAsset(entry) {
  const res = await fetch(entry.api_url, {
    headers: {
      "Authorization": "Bearer " + (await ghToken()),
      "Accept": "application/octet-stream",
      "User-Agent": "lifeos-backup"
    }
  });
  if (!res.ok) throw new Error("下载资产失败 " + entry.name + " → " + res.status);
  return Buffer.from(await res.arrayBuffer());
}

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
async function run() {
try {
  // 两条恢复通道（2026-12-08 起）：
  //   Release 通道（主）：GitHub Releases 资产，不占 git 历史，可 API 精确删除
  //   git 分支通道（兼容）：老的 backups 孤儿分支，历史数据还在这条路上
  // 优先 Release，失败或没有资产时自动回退到 git 分支——切换过程零风险。
  const SOURCE = (process.argv.find((a) => a.startsWith("--source")) || "").split("=")[1] || "auto";
  let entries = [];
  let source = "";

  if (SOURCE !== "git") {
    try {
      entries = await listReleaseAssets();
      if (entries.length) source = "release";
      else if (SOURCE === "release") throw new Error("Release 通道无资产");
    } catch (e) {
      if (SOURCE === "release") throw e;
      console.error("  Release 通道不可用，回退 git 分支：" + String(e && e.message || e).slice(0, 120));
    }
  }

  if (!entries.length) {
    execFileSync(GIT, ["clone", "--depth", "1", "--branch", BRANCH, "--single-branch", REPO_URL, work], { stdio: "pipe" });
    const files = execFileSync(GIT, ["-C", work, "ls-files"], { encoding: "utf8" }).split("\n").filter((f) => /^lifeos-.*\.gpg$/.test(f));
    const parse = (n) => {
      const m = n.match(/^lifeos-(\d{8}-\d{6})-([dm])-([0-9a-f]{12})\.(sql|meta)\.gpg$/);
      return m ? { id: m[1], tag: m[2], sha12: m[3], kind: m[4], name: n } : null;
    };
    entries = files.map(parse).filter(Boolean);
    source = "git";
  }
  const parsed = entries.sort((a, b) => (a.id < b.id ? 1 : -1));
  if (process.argv.includes("--list")) {
    for (const p of parsed) console.log(p.id, p.tag, p.kind, p.sha12, "[" + source + "]");
    console.log("共 " + parsed.length + " 个文件，来源：" + source);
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
  // 取回密文：Release 走 API 下载，git 通道直接读工作区文件
  if (source === "release") {
    fs.mkdirSync(work, { recursive: true });
    for (const [entry, localName] of [[sqlEntry, "sql.gpg"], [metaEntry, "meta.gpg"]]) {
      if (!entry) continue;
      const dest = path.join(work, localName);
      fs.writeFileSync(dest, await downloadAsset(entry));
    }
    sqlEntry.local = path.join(work, "sql.gpg");
    if (metaEntry) metaEntry.local = path.join(work, "meta.gpg");
  } else {
    sqlEntry.local = path.join(work, sqlEntry.name);
    if (metaEntry) metaEntry.local = path.join(work, metaEntry.name);
  }
  execFileSync(GPG, [...gpg, "-o", plainSql, sqlEntry.local], { stdio: "pipe" });
  const sha = sha256File(plainSql);
  const outManifest = path.join(outDir, "manifest.json");
  let verified = false, counts = null, backupId = latestId;
  if (metaEntry) {
    const metaPlain = path.join(outDir, "meta.json");
    execFileSync(GPG, [...gpg, "-o", metaPlain, metaEntry.local], { stdio: "pipe" });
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
}
run().catch((e) => {
  console.error("取回失败：" + String(e && e.message || e).slice(0, 400));
  process.exit(1);
});
