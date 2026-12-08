// LifeOS 恢复演练：把一份全量 SQL 备份恢复到一个临时的本地 SQLite，逐项对账。
// 不碰生产 D1、不写云端；只读备份文件 + 本地临时库。
//
// 用法：
//   node scripts/restore_drill.mjs                 # 用 latest.json 指向的备份
//   node scripts/restore_drill.mjs <备份目录>
//   node scripts/restore_drill.mjs <备份目录> --keep   # 保留恢复出来的 .sqlite
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const KEEP = process.argv.includes("--keep");
const argDir = process.argv.slice(2).find((a) => !a.startsWith("--"));

function sha256File(p) {
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(p, "r");
  const buf = Buffer.alloc(1 << 20);
  let n;
  while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  fs.closeSync(fd);
  return h.digest("hex");
}

function resolveDir() {
  if (argDir) return path.resolve(argDir);
  const latest = JSON.parse(fs.readFileSync(path.join(BASE, "latest.json"), "utf8"));
  return path.resolve(latest.path);
}

const dir = resolveDir();
const manifestPath = path.join(dir, "manifest.json");
if (!fs.existsSync(manifestPath)) throw new Error("找不到 manifest.json：" + manifestPath);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const sqlPath = path.join(dir, manifest.sql_file || "lifeos-v2.sql");
if (!fs.existsSync(sqlPath)) throw new Error("找不到备份 SQL：" + sqlPath);

console.log("恢复演练：" + dir);
const t0 = Date.now();
const bytes = fs.statSync(sqlPath).size;
const sha = sha256File(sqlPath);
if (bytes !== Number(manifest.sql_bytes)) throw new Error("备份大小与 manifest 不一致");
if (sha !== manifest.sql_sha256) throw new Error("备份 SHA-256 与 manifest 不一致");

const tmp = path.join(os.tmpdir(), "lifeos-restore-" + Date.now() + ".sqlite");
console.log("1/4 恢复到临时 SQLite：" + tmp);
const db = new DatabaseSync(tmp);
// 性能（2026-12-08）：导出的 SQL 有 4.7 万条 INSERT，逐条 fsync 要 17 分钟。
// 关掉同步并把整个导入包在一个事务里，几分钟能跑完；演练要能当日常巡检用才划算。
db.exec("PRAGMA journal_mode = OFF");
db.exec("PRAGMA synchronous = OFF");
db.exec("PRAGMA cache_size = -262144");
db.exec("BEGIN");
db.exec(fs.readFileSync(sqlPath, "utf8"));
db.exec("COMMIT");

console.log("2/4 integrity_check + 行数对账…");
const integrity = db.prepare("PRAGMA integrity_check").get();
const integrityValue = integrity && (integrity.integrity_check || Object.values(integrity)[0]);
const c = db.prepare(
  "SELECT COUNT(*) AS total, " +
  "SUM(CASE WHEN canonical=1 THEN 1 ELSE 0 END) AS canonical, " +
  "SUM(CASE WHEN canonical=0 THEN 1 ELSE 0 END) AS noncanonical, " +
  "SUM(LENGTH(COALESCE(content,''))) AS chars " +
  "FROM documents WHERE COALESCE(deleted_at,'')=''"
).get();
const pinned = db.prepare("SELECT COUNT(*) AS n FROM pinned_facts WHERE active=1").get();
const factIndex = db.prepare("SELECT COUNT(*) AS n FROM fact_index").get();
const cards = db.prepare("SELECT status, COUNT(*) AS n FROM confirm_cards GROUP BY status").all();
const cardBy = Object.fromEntries(cards.map((r) => [r.status, Number(r.n || 0)]));
const migrations = db.prepare("SELECT COUNT(*) AS n FROM d1_migrations").get();

const restored = {
  documents: Number(c.total || 0),
  canonical: Number(c.canonical || 0),
  noncanonical: Number(c.noncanonical || 0),
  chars: Number(c.chars || 0),
  pinned_facts: Number(pinned.n || 0),
  fact_index: Number(factIndex.n || 0),
  confirm_cards: cardBy,
  migrations: Number(migrations.n || 0)
};

const diffs = [];
const expect = manifest.counts || {};
for (const k of ["documents", "canonical", "noncanonical", "chars", "pinned_facts", "fact_index", "migrations"]) {
  if (Number(expect[k]) !== Number(restored[k])) diffs.push(`${k}: 备份清单 ${expect[k]} ≠ 恢复 ${restored[k]}`);
}
for (const [status, n] of Object.entries(expect.confirm_cards || {})) {
  if (Number(n) !== Number(restored.confirm_cards[status] || 0)) {
    diffs.push(`confirm_cards.${status}: 备份清单 ${n} ≠ 恢复 ${restored.confirm_cards[status] || 0}`);
  }
}

console.log("3/4 内容摘要 + 逐篇正文哈希（2026-11-19 起正文只在 content，body_md 已停止双写）…");
const rows = db.prepare(
  "SELECT doc_id, sha256, content FROM documents WHERE COALESCE(deleted_at,'')='' ORDER BY doc_id"
).all();
const dh = crypto.createHash("sha256");
let bodyOk = 0, bodyBad = 0, bodyEmpty = 0, bodyNoHash = 0;
const badExamples = [];
const noHashExamples = [];
for (const r of rows) {
  const body = String(r.content || "");
  dh.update(String(r.doc_id) + ":" + String(r.sha256 || "") + "\n");
  if (!body) { bodyEmpty++; continue; }
  const expected = String(r.sha256 || "").toLowerCase();
  // 库里本来就可能没写 sha256（例如系统自动生成的 doc_cognition_main）：
  // 这种文档没有可比对的基准值，只能核对「密文与明文一致」，不能判为哈希不符。
  // 2026-12-08 修复：此前会把 expected="" 当成不匹配，误报 1 篇 body_hash_bad，
  // 实际本地备份与异地副本逐字节一致，是校验口径问题不是备份损坏。
  if (!expected) {
    bodyNoHash++;
    if (noHashExamples.length < 5) noHashExamples.push({ doc_id: r.doc_id, content_bytes: Buffer.byteLength(body, "utf8") });
    continue;
  }
  const h = crypto.createHash("sha256").update(body, "utf8").digest("hex");
  if (h === expected) bodyOk++;
  else {
    bodyBad++;
    if (badExamples.length < 5) badExamples.push({ doc_id: r.doc_id, expected: r.sha256, actual: h });
  }
}
const contentDigest = dh.digest("hex");
const digestMatch = contentDigest === manifest.content_digest;

console.log("4/4 写报告…");
const report = {
  kind: "lifeos-restore-drill",
  checked_at: new Date().toISOString(),
  backup_id: manifest.backup_id,
  backup_dir: dir,
  sql_bytes: bytes,
  sql_sha256: sha,
  integrity_check: integrityValue,
  counts: restored,
  manifest_counts: expect,
  count_diffs: diffs,
  content_digest: contentDigest,
  manifest_content_digest: manifest.content_digest,
  content_digest_match: digestMatch,
  body_hash: { ok: bodyOk, bad: bodyBad, empty: bodyEmpty, no_sha256: bodyNoHash, examples: badExamples, no_sha256_examples: noHashExamples },
  elapsed_ms: Date.now() - t0,
  ok: integrityValue === "ok" && diffs.length === 0 && digestMatch && bodyBad === 0
};
fs.writeFileSync(path.join(dir, "restore_report.json"), JSON.stringify(report, null, 2), "utf8");

// 回写 manifest 的演练状态，便于 storage_report 直接读到最后一次演练结果。
manifest.restore_drill = {
  ok: report.ok,
  checked_at: report.checked_at,
  integrity_check: report.integrity_check,
  content_digest_match: report.content_digest_match,
  body_hash_ok: bodyOk,
  body_hash_bad: bodyBad,
  count_diffs: diffs.length,
  report: "restore_report.json"
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

// 同时写一份固定位置的演练记录（2026-12-08）：
//   演练可能跑在「从 GitHub 取回的副本目录」里（remote-fetch-xxx），那个目录不在
//   BASE 的标准备份目录列表中，storage_report 扫不到 → 报告显示「恢复演练：无」。
//   写一份 BASE/last-restore-drill.json，报告优先读它，读不到再回退 manifest。
try {
  fs.writeFileSync(path.join(BASE, "last-restore-drill.json"), JSON.stringify({
    ...report,
    backup_id: report.backup_id,
    drilled_dir: dir,
    backup_source: /^lifeos-backups[\\/]remote-fetch-/.test(dir) ? "github-release" : "local"
  }, null, 2), "utf8");
} catch {}

if (!KEEP) {
  try { fs.rmSync(tmp, { force: true }); } catch {}
} else {
  console.log("  保留恢复库：" + tmp);
}

console.log("结果：" + (report.ok ? "通过" : "未通过"));
console.log("  documents " + restored.documents + " / canonical " + restored.canonical + " / chars " + restored.chars);
console.log("  body_md 哈希 " + bodyOk + " 对 / " + bodyBad + " 错 / " + bodyEmpty + " 空");
console.log("  content_digest " + (digestMatch ? "一致" : "不一致"));
if (diffs.length) console.log("  差异：" + diffs.join("；"));
if (!report.ok) process.exitCode = 1;
