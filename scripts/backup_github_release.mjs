// LifeOS 备份 · GitHub Releases 通道：把加密备份作为 Release 资产上传，可通过 API 精确删除。
//
// 为什么加这个通道（2026-12-08）：
//   原来的 backup_remote.mjs 把 .sql.gpg 推进 git 孤儿分支 backups。远端 prune 用的是
//   `git rm --cached`——**只从目录树摘掉文件，blob 永远留在 git 历史里**。
//   实测远端 pack 已 353 MB 且只增不减（历史上推过 14 份，树里只剩 13 份，pack 里 30 个 blob 一个没少），
//   按 24 MB/天涨，约 1.3 年后撞 GitHub 10 GB 仓库体积上限，届时 clone/fetch 会明显劣化。
//
//   Release 资产不走 git 历史：每个文件是独立资产，删掉即释放存储空间。
//   官方限制：单资产 < 2 GiB（本项目 ~24 MB，安全）；每个 release 最多 1000 个资产；
//   单个 release 总大小与带宽无上限。资产可用 DELETE /releases/assets/{id} 精确删除。
//
// 与 git 分支的关系：
//   - Release 是**新主通道**（backup_remote.mjs 会写两边）
//   - git backups 分支**保留为兼容读取路径**，fetch_remote_backup.mjs 两条路都支持
//   - 这样切换过程零风险：任何一步失败，旧通道仍在，且历史数据不丢
//
// 凭据：复用系统 git credential（Git Credential Manager），不落盘明文 token。
//   读取方式与 git push 完全一致，Owner 不需要额外配 PAT。
//
// 用法：
//   node scripts/backup_github_release.mjs            # 上传 latest.json 指向的备份
//   node scripts/backup_github_release.mjs <备份目录名>
//   node scripts/backup_github_release.mjs --list      # 只列远端资产
//   node scripts/backup_github_release.mjs --prune     # 只执行保留策略清理

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";

const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const REPO = process.env.LIFEOS_BACKUP_REPO || "CoderSTw/LifeOS";
const OWNER = REPO.split("/")[0];
const NAME = REPO.split("/")[1];
const PASS_FILE = path.resolve(process.env.LIFEOS_BACKUP_PASS || "C:/Users/13071/.lifeos/backup_pass.txt");
const API = "https://api.github.com";
const RELEASE_PREFIX = "lifeos-backup-";
const KEEP_DAILY = Number(process.env.LIFEOS_RELEASE_KEEP_DAILY || 14);
const KEEP_MONTHLY = Number(process.env.LIFEOS_RELEASE_KEEP_MONTHLY || 8);
const MAX_RELEASES = 60;   // 保险上限，避免失控
const GRACE_DAYS = 30;     // 手动补传的资产宽限期

const args = process.argv.slice(2);
const argDir = args.find((a) => !a.startsWith("--"));

// ---------- 凭据：从 Git Credential Manager 取（与 git push 同源） ----------
function ghToken() {
  const fromEnv = process.env.LIFEOS_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (fromEnv && fromEnv.trim()) return fromEnv.trim();
  try {
    const out = execFileSync("git", ["credential", "fill"], {
      input: "protocol=https\nhost=github.com\n\n", encoding: "utf8", stdio: ["pipe", "pipe", "pipe"]
    });
    const m = out.match(/^password=(.+)$/m);
    if (m && m[1].trim()) return m[1].trim();
  } catch {}
  throw new Error("拿不到 GitHub 凭据：请设置 LIFEOS_GITHUB_TOKEN，或先执行一次 git push 让 Git Credential Manager 缓存凭据");
}
const TOKEN = ghToken();

async function api(method, url, body, raw, allow404) {
  const headers = {
    "Authorization": "Bearer " + TOKEN,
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
  if (res.status === 404 && allow404) return null;
  if (!res.ok) {
    const t = await res.text();
    throw new Error(method + " " + url + " → " + res.status + " " + t.slice(0, 300));
  }
  if (raw) return Buffer.from(await res.arrayBuffer());
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

function log(event, detail) {
  const line = new Date().toISOString() + "  " + event + (detail ? "  " + detail : "");
  console.log("  " + line);
  try { fs.appendFileSync(path.join(BASE, "remote-push.log"), line + "\n", "utf8"); } catch {}
}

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

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subFile ? buf.subarray(0, n) : buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

// ---------- 远端资产盘点 ----------
async function listAssets() {
  const releases = await api("GET", API + "/repos/" + OWNER + "/" + NAME + "/releases?per_page=100");
  const out = [];
  for (const rel of releases) {
    if (!rel.tag_name.startsWith(RELEASE_PREFIX)) continue;
    for (const a of rel.assets || []) {
      const m = a.name.match(/^lifeos-(\d{8}-\d{6})-([dm])-([0-9a-f]{12})\.(sql|meta)\.gpg$/);
      if (!m) continue;
      out.push({ id: a.id, release_id: rel.id, tag_name: rel.tag_name, name: a.name, size: a.size,
        created_at: a.created_at,
        backup_id: m[1], tag: m[2], sha12: m[3], kind: m[4], url: a.url, download: a.browser_download_url });
    }
  }
  return out;
}

function keepPlan(assets) {
  const byBackup = new Map();
  for (const a of assets) {
    if (!byBackup.has(a.backup_id)) byBackup.set(a.backup_id, []);
    byBackup.get(a.backup_id).push(a);
  }
  const ids = [...byBackup.keys()].sort().reverse();
  const keep = new Set();
  const todayBj = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, "");
  const ageOf = (d) => (Date.parse(todayBj.slice(0, 4) + "-" + todayBj.slice(4, 6) + "-" + todayBj.slice(6, 8)) -
    Date.parse(d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8))) / 86400000;

  // 月度锚点 = 每个月**最早**的那份备份（ascending 取每月第一份）。
  // 2026-12-08 修复：原实现用 descending 遍历取每月第一份，拿到的是「每月最新」，
  // 于是每月首份（tag=m）因日龄超 14 天被判定过期——刚上传就被自己删掉。
  // 每月首份正是「跨月长周期锚点」，必须保留。
  const monthly = [];
  const seenMonth = new Set();
  for (const id of [...ids].reverse()) {      // ascending
    const mm = id.slice(0, 6);
    if (!seenMonth.has(mm)) { seenMonth.add(mm); monthly.push(id); }
  }
  monthly.reverse();                            // 新的在前

  for (const id of ids) {
    if (ageOf(id.slice(0, 8)) >= 0 && ageOf(id.slice(0, 8)) < KEEP_DAILY) keep.add(id);
  }
  for (const id of monthly.slice(0, KEEP_MONTHLY)) keep.add(id);

  // 上传缓冲期：刚补传/手动上传的资产给 30 天宽限，避免「刚上传就被策略删掉」。
  // 缓冲期过后仍按日龄与月度锚点规则收敛。
  const grace = Date.now() - GRACE_DAYS * 86400000;
  for (const a of assets) {
    if (a.created_at && Date.parse(a.created_at) > grace) keep.add(a.backup_id);
  }

  if (ids.length) keep.add(ids[0]);
  return { keep, byBackup };
}

// ---------- 主流程 ----------
async function main() {
  const assets = await listAssets();

  if (args.includes("--list")) {
    for (const a of assets.sort((x, y) => (x.backup_id < y.backup_id ? 1 : -1))) {
      console.log("  " + a.backup_id + "  " + a.tag + "  " + a.kind.padEnd(4) + "  " + a.sha12 + "  " + (a.size / 1048576).toFixed(1) + "MB  " + a.name);
    }
    console.log("  资产总数 " + assets.length);
    return;
  }

  const { keep, byBackup } = keepPlan(assets);

  if (args.includes("--prune")) {
    const doomed = assets.filter((a) => !keep.has(a.backup_id));
    if (!doomed.length) { console.log("  无过期资产需清理"); return; }
    for (const a of doomed) {
      await api("DELETE", API + "/repos/" + OWNER + "/" + NAME + "/releases/assets/" + a.id);
      log("RELEASE_PRUNE", a.name + "  " + (a.size / 1048576).toFixed(1) + "MB");
    }
    console.log("  已删除过期资产 " + doomed.length + " 个，释放 " + (doomed.reduce((s, a) => s + a.size, 0) / 1048576).toFixed(1) + "MB");
    return;
  }

  // 选备份目录
  let dir;
  if (argDir) dir = path.resolve(path.join(BASE, argDir));
  else dir = path.resolve(JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8")).path);
  const mfPath = path.join(dir, "manifest.json");
  if (!fs.existsSync(mfPath)) throw new Error("找不到 manifest：" + mfPath);
  const manifest = JSON.parse(fs.readFileSync(mfPath, "utf8"));
  const sqlPath = path.join(dir, manifest.sql_file || "lifeos-v2.sql");
  if (!fs.existsSync(sqlPath)) throw new Error("找不到备份 SQL：" + sqlPath);
  const sha = sha256File(sqlPath);
  if (sha !== manifest.sql_sha256) throw new Error("本地备份 SHA256 与 manifest 不一致，拒绝上传");

  const backupId = manifest.backup_id;
  const sha12 = String(manifest.sql_sha256).slice(0, 12);
  const isMonthFirst = !fs.readdirSync(BASE).some((n) => /^\d{8}-\d{6}$/.test(n) && n < backupId && n.slice(0, 6) === backupId.slice(0, 6));
  const tag = isMonthFirst ? "m" : "d";
  const sqlAsset = "lifeos-" + backupId + "-" + tag + "-" + sha12 + ".sql.gpg";
  const metaAsset = "lifeos-" + backupId + "-" + tag + "-" + sha12 + ".meta.gpg";
  const releaseTag = RELEASE_PREFIX + backupId + "-" + tag + "-" + sha12;

  const have = new Set(assets.map((a) => a.name));
  if (have.has(sqlAsset) && have.has(metaAsset)) {
    console.log("  远端已存在同内容同日备份，跳过上传：" + sqlAsset);
  } else {
    // 加密到临时目录
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lifeos-rel-"));
    try {
      if (!fs.existsSync(PASS_FILE)) throw new Error("口令文件不存在：" + PASS_FILE);
      const gpgCommon = ["--batch", "--yes", "--pinentry-mode", "loopback", "--passphrase-file", PASS_FILE];

      const encSql = path.join(tmp, sqlAsset);
      execFileSync(GPG, [...gpgCommon, "--symmetric", "--cipher-algo", "AES256", "-o", encSql, sqlPath], { stdio: "pipe" });
      if (fs.statSync(encSql).size < 1024) throw new Error("加密产物异常小");
      log("ENCRYPT", sqlAsset + "  " + (fs.statSync(encSql).size / 1048576).toFixed(1) + "MB");

      const metaPlain = path.join(tmp, "meta.json");
      fs.writeFileSync(metaPlain, JSON.stringify({
        backup_id: backupId, tag, sql_sha256: manifest.sql_sha256, sql_bytes: manifest.sql_bytes,
        schema_sha256: manifest.schema_sha256 || null, content_digest: manifest.content_digest,
        counts: manifest.counts, created_at: manifest.created_at, local_dir: dir
      }, null, 2), "utf8");
      const encMeta = path.join(tmp, metaAsset);
      execFileSync(GPG, [...gpgCommon, "--symmetric", "--cipher-algo", "AES256", "-o", encMeta, metaPlain], { stdio: "pipe" });

      // 找或建 release
      let release = await api("GET", API + "/repos/" + OWNER + "/" + NAME + "/releases/tags/" + releaseTag, undefined, false, true);
      if (!release || !release.id) {
        release = await api("POST", API + "/repos/" + OWNER + "/" + NAME + "/releases", {
          tag_name: releaseTag,
          name: "LifeOS 备份 " + backupId + " (" + tag + ")",
          body: "LifeOS-Cloud 加密全量备份\n- backup_id: " + backupId + "\n- tag: " + tag + "\n- sql_sha256: " + manifest.sql_sha256 + "\n- documents: " + manifest.counts.documents + "\n- chars: " + manifest.counts.chars + "\n\n解密口令不在此仓库，需另行保管。",
          draft: false, prerelease: false
        });
        log("RELEASE", releaseTag + "  id=" + release.id);
      }
      const uploadUrl = "https://uploads.github.com/repos/" + OWNER + "/" + NAME + "/releases/" + release.id + "/assets";
      for (const [name, local] of [[sqlAsset, encSql], [metaAsset, encMeta]]) {
        if (have.has(name)) continue;
        await api("POST", uploadUrl + "?name=" + encodeURIComponent(name), fs.readFileSync(local));
        log("RELEASE_ASSET", name + "  " + (fs.statSync(local).size / 1048576).toFixed(1) + "MB");
      }
      console.log("  已上传 Release 资产：" + sqlAsset);
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    }
  }

  // 保留策略：删过期资产（可释放存储空间，不像 git 那样只删索引）
  const after = await listAssets();
  const { keep: keep2 } = keepPlan(after);
  const doomed = after.filter((a) => !keep2.has(a.backup_id));
  if (doomed.length) {
    for (const a of doomed) {
      await api("DELETE", API + "/repos/" + OWNER + "/" + NAME + "/releases/assets/" + a.id);
      log("RELEASE_PRUNE", a.name + "  " + (a.size / 1048576).toFixed(1) + "MB");
    }
    console.log("  清理过期资产 " + doomed.length + " 个，释放 " + (doomed.reduce((s, a) => s + a.size, 0) / 1048576).toFixed(1) + "MB");
  }

  // release 数量兜底
  const rels = await api("GET", API + "/repos/" + OWNER + "/" + NAME + "/releases?per_page=100");
  const ours = rels.filter((r) => r.tag_name.startsWith(RELEASE_PREFIX));
  if (ours.length > MAX_RELEASES) {
    const sorted = ours.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    for (const r of sorted.slice(MAX_RELEASES)) {
      await api("DELETE", API + "/repos/" + OWNER + "/" + NAME + "/releases/" + r.id);
      log("RELEASE_DROP", r.tag_name);
    }
    console.log("  release 数量超上限，删除最旧 " + (ours.length - MAX_RELEASES) + " 个");
  }
}

main().catch((e) => {
  console.error("Release 通道失败：" + String(e && e.message || e).slice(0, 400));
  process.exit(1);
});
