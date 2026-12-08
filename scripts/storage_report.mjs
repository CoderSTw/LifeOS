// LifeOS 存储与备份体检：D1 容量、分层占比、备份年龄、恢复演练结果、KV 索引版本。
// 只读 D1/KV 和本地备份目录；不删除任何东西。
//
// 用法：
//   node scripts/storage_report.mjs
//   node scripts/storage_report.mjs --json
//   node scripts/storage_report.mjs --gate     # 容量/备份/演练任一项红 → exit 1
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const WRANGLER = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";
const KV_NS = "e2e555d63e894f40b7c45788b31158ff";
const BASE = path.resolve(process.env.LIFEOS_BACKUP_DIR || "C:/Users/13071/Documents/lifeos-backups");
const RAW_DIR = path.resolve(process.env.LIFEOS_RAW_DIR || "C:/Users/13071/Desktop/原始数据");
const D1_LIMIT = 500_000_000;      // Cloudflare 免费单库 500 MB（按十进制，保守）
const D1_TARGET = 350_000_000;     // 自留 30% 余量
const GATE = process.argv.includes("--gate");
const JSON_OUT = process.argv.includes("--json");

function d1(sql) {
  const out = execFileSync(process.execPath, [
    WRANGLER, "d1", "execute", DB, "-c", CFG, "--remote", "--json", "--command", sql
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text || JSON.stringify(j[0].error));
  return { rows: (j[0] && j[0].results) || [], meta: (j[0] && j[0].meta) || {} };
}

function kv(args) {
  const out = execFileSync(process.execPath, [
    WRANGLER, "kv", ...args, "--namespace-id", KV_NS, "--remote"
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out;
}

function dirStats(dir) {
  let total = 0, files = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { const s = dirStats(p); total += s.bytes; files += s.files; }
    else try { total += fs.statSync(p).size; files++; } catch {}
  }
  return { bytes: total, files };
}

const q = d1("SELECT 1 AS x");
const d1Bytes = Number(q.meta.size_after || 0);

const layers = d1(
  "SELECT layer, canonical, quality_state, COUNT(*) AS n, " +
  "SUM(LENGTH(COALESCE(body_md,''))) AS chars, SUM(COALESCE(body_bytes,0)) AS bytes " +
  "FROM documents WHERE COALESCE(deleted_at,'')='' GROUP BY layer, canonical, quality_state " +
  "ORDER BY layer, canonical, quality_state"
).rows.map((r) => ({
  layer: r.layer, canonical: Number(r.canonical), quality_state: r.quality_state,
  docs: Number(r.n), chars: Number(r.chars), bytes: Number(r.bytes)
}));

const cats = d1(
  "SELECT category, COUNT(*) AS n, SUM(LENGTH(COALESCE(body_md,''))) AS chars " +
  "FROM documents WHERE COALESCE(deleted_at,'')='' GROUP BY category ORDER BY chars DESC"
).rows.map((r) => ({ category: r.category, docs: Number(r.n), chars: Number(r.chars) }));

const totals = d1(
  "SELECT COUNT(*) AS docs, SUM(LENGTH(COALESCE(body_md,''))) AS chars, " +
  "SUM(CASE WHEN canonical=1 THEN 1 ELSE 0 END) AS canonical, " +
  "SUM(CASE WHEN canonical=0 THEN 1 ELSE 0 END) AS noncanonical " +
  "FROM documents WHERE COALESCE(deleted_at,'')=''"
).rows[0] || {};

// KV：当前索引版本 + 历史版本数量
let kvInfo = { keys: 0, versions: [], current: null, error: null };
try {
  const keys = JSON.parse(kv(["key", "list"]));
  const versions = {};
  for (const k of keys) {
    const m = /^pidx:(v[0-9]+):/.exec(k.name || "");
    if (m) versions[m[1]] = (versions[m[1]] || 0) + 1;
  }
  let current = null;
  try { current = JSON.parse(kv(["key", "get", "pidx:manifest"])); } catch {}
  kvInfo = { keys: keys.length, versions, current, error: null };
} catch (e) { kvInfo.error = String(e).slice(0, 160); }

// 本地全量备份：只认有 manifest.json 的新格式，旧目录不混入统计
let backups = [];
try {
  for (const ent of fs.readdirSync(BASE, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const d = path.join(BASE, ent.name);
    const mf = path.join(d, "manifest.json");
    if (!fs.existsSync(mf)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(mf, "utf8"));
      const sql = path.join(d, m.sql_file || "lifeos-v2.sql");
      backups.push({
        backup_id: m.backup_id || ent.name,
        created_at: m.created_at,
        path: d,
        sql_bytes: fs.existsSync(sql) ? fs.statSync(sql).size : 0,
        counts: m.counts || {},
        restore_drill: m.restore_drill || null,
        ok: !!(m.restore_drill && m.restore_drill.ok)
      });
    } catch {}
  }
  backups.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
} catch {}

const latest = backups[0] || null;
const backupAgeDays = latest ? (Date.now() - Date.parse(latest.created_at)) / 86400000 : null;
// 恢复演练状态：优先读 BASE/last-restore-drill.json（2026-12-08 新增）。
//   演练常跑在「从 GitHub 取回的副本目录」里，那个目录不在标准备份目录列表中，
//   只扫 manifest 会永远显示「无」——正是本项目此前 manifest.restore_drill 一直是 null 的原因。
//   读不到再回退到最新备份目录 manifest 里自带的 restore_drill。
let latestDrill = null;
try {
  const drillFile = path.join(BASE, "last-restore-drill.json");
  if (fs.existsSync(drillFile)) latestDrill = JSON.parse(fs.readFileSync(drillFile, "utf8"));
} catch {}
if (!latestDrill && latest && latest.restore_drill) latestDrill = latest.restore_drill;
const drillAgeDays = latestDrill ? (Date.now() - Date.parse(latestDrill.checked_at)) / 86400000 : null;
const backupTotalBytes = backups.reduce((s, b) => s + b.sql_bytes, 0);

// 原始层：只统计文件数/字节与清单年龄，不在这里重算 491 MB 哈希（那是 raw_manifest.mjs 的事）。
let raw = { dir: RAW_DIR, exists: fs.existsSync(RAW_DIR), files: 0, bytes: 0, manifest: null, manifest_age_days: null, status: "red" };
if (raw.exists) {
  try { Object.assign(raw, dirStats(RAW_DIR)); } catch {}
}
try {
  const rm = JSON.parse(fs.readFileSync(path.join(BASE, "raw-manifest.json"), "utf8"));
  raw.manifest = {
    generated_at: rm.generated_at, total_files: Number(rm.total_files || 0),
    total_bytes: Number(rm.total_bytes || 0), digest: rm.digest
  };
  raw.manifest_age_days = (Date.now() - Date.parse(rm.generated_at)) / 86400000;
  const sameCounts = Number(rm.total_files) === raw.files && Number(rm.total_bytes) === raw.bytes;
  raw.status = raw.manifest_age_days > 30 ? "yellow" : sameCounts ? "green" : "yellow";
} catch {
  raw.status = "red";
}
const sameDrive = path.parse(RAW_DIR).root.toLowerCase() === path.parse(BASE).root.toLowerCase();

const d1Pct = d1Bytes / D1_LIMIT;
const d1Status = d1Bytes <= D1_TARGET ? "green" : d1Bytes <= D1_LIMIT * 0.85 ? "yellow" : "red";
const backupStatus = !latest ? "red" : backupAgeDays > 30 ? "red" : backupAgeDays > 8 ? "yellow" : "green";
const drillStatus = !latestDrill ? "red" : !latestDrill.ok ? "red" : drillAgeDays > 45 ? "yellow" : "green";

const report = {
  kind: "lifeos-storage-report",
  checked_at: new Date().toISOString(),
  d1: {
    bytes: d1Bytes, limit_bytes: D1_LIMIT, target_bytes: D1_TARGET,
    pct_of_limit: d1Pct, headroom_to_limit: D1_LIMIT - d1Bytes,
    headroom_to_target: D1_TARGET - d1Bytes, status: d1Status
  },
  documents: {
    total: Number(totals.docs || 0), canonical: Number(totals.canonical || 0),
    noncanonical: Number(totals.noncanonical || 0), chars: Number(totals.chars || 0),
    layers, top_categories: cats.slice(0, 8)
  },
  kv: kvInfo,
  raw,
  backups: {
    dir: BASE, count: backups.length, total_bytes: backupTotalBytes,
    latest: latest ? {
      backup_id: latest.backup_id, created_at: latest.created_at,
      sql_bytes: latest.sql_bytes, age_days: backupAgeDays,
      restore_drill: latestDrill, drill_age_days: drillAgeDays, status: backupStatus
    } : null,
    all: backups.map((b) => ({ backup_id: b.backup_id, created_at: b.created_at, sql_bytes: b.sql_bytes, drill_ok: b.ok }))
  },
  warnings: []
};
if (d1Status !== "green") report.warnings.push("D1 已超过目标容量 350 MB");
if (backupStatus !== "green") report.warnings.push("全量备份缺失或超过 8 天");
if (drillStatus !== "green") report.warnings.push("恢复演练缺失、失败或超过 45 天");
if (raw.status === "red") report.warnings.push("原始层或 raw-manifest.json 缺失，先跑 npm run raw:manifest");
if (raw.status === "yellow") report.warnings.push("原始层清单过期或文件数与清单不一致，需要复核");
if (sameDrive) report.warnings.push("备份目录与原始层在同一个盘符，无法抵御整盘损坏；请把 LIFEOS_BACKUP_DIR 指到外置盘/另一块盘");
if (kvInfo.versions && Object.keys(kvInfo.versions).length > 2) {
  report.warnings.push("KV 索引历史版本超过 2 个，需要人工确认清理");
}

fs.mkdirSync(BASE, { recursive: true });
fs.writeFileSync(path.join(BASE, "storage-report.json"), JSON.stringify(report, null, 2), "utf8");

if (JSON_OUT) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const mb = (n) => (n / 1048576).toFixed(1) + " MB";
  console.log("D1 " + mb(d1Bytes) + " / 500 MB（" + (d1Pct * 100).toFixed(1) + "%） · " + d1Status);
  console.log("  目标 ≤350 MB：剩余 " + mb(D1_TARGET - d1Bytes) + "；离 500 MB 红线 " + mb(D1_LIMIT - d1Bytes));
  console.log("  文档 " + report.documents.total + " 篇 / canonical " + report.documents.canonical + " / 非 canonical " + report.documents.noncanonical + " / " + report.documents.chars + " 字");
  console.log("  分层：");
  for (const l of layers) console.log("    " + l.layer + " / canonical=" + l.canonical + " / " + l.quality_state + "：" + l.docs + " 篇 " + (l.chars / 10000).toFixed(0) + " 万字");
  console.log("  KV：" + kvInfo.keys + " key" + (kvInfo.current ? "，当前索引 " + kvInfo.current.v + " / " + kvInfo.current.n + " 篇" : "") +
    (kvInfo.versions ? "，历史版本 " + Object.keys(kvInfo.versions).length + " 个" : ""));
  console.log("  备份：" + (latest ? latest.backup_id + "（" + mb(latest.sql_bytes) + "，age " + backupAgeDays.toFixed(1) + " 天）" : "无"));
  console.log("  恢复演练：" + (latestDrill ? (latestDrill.ok ? "通过" : "失败") + "（" + drillAgeDays.toFixed(1) + " 天前" + (latestDrill.backup_source ? "，来源 " + latestDrill.backup_source : "") + "）" : "无"));
  console.log("  备份总数 " + backups.length + " / 合计 " + mb(backupTotalBytes));
  console.log("  原始层：" + raw.dir + " / " + raw.files + " 文件 " + mb(raw.bytes) +
    " / 清单 " + (raw.manifest ? raw.manifest_age_days.toFixed(1) + " 天前" : "缺失") + " / " + raw.status);
  if (report.warnings.length) console.log("  ⚠ " + report.warnings.join("；"));
  console.log("报告：" + path.join(BASE, "storage-report.json"));
}

if (GATE && (d1Status === "red" || backupStatus === "red" || drillStatus === "red" || raw.status === "red")) process.exitCode = 1;
