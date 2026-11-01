// LifeOS V6 · 重新审计此前 199 项导入阻断（不许用 --allow-partial 绕过）
//
// 背景：Phase 4.1/4.2 曾把 199 条对象判为"未审核/未解决"，导入器在没有 --allow-partial 时直接拒绝，
// 用了则逐条跳过，最终只进了 279/520。任务要求重新审计这些阻断项的当前真实状态，而不是继续沿用旧结论。
//
// 做法：拿 Phase4/p42_ledger.json 的 199 条稳定 ID，逐条到生产导出快照里核对：
//   云端有没有 → 有正文还是只有索引 → 内容哈希与本地原件是否一致 → 冲突/待确认状态是否还开着。
// 只读，不改任何数据。
//
// 用法：node scripts/v60-blockers-reaudit.mjs [dump目录] [本地库根目录]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DUMP = (process.argv[2] && !process.argv[2].startsWith("--"))
  ? process.argv[2] : "C:/Users/13071/Documents/lifeos-backups/2026-11-02-postv6/dump";
const LIB = (process.argv[3] && !process.argv[3].startsWith("--"))
  ? process.argv[3] : "C:/Users/13071/WorkBuddy AI/我的个人数据库";
const LEDGER = "C:/Users/13071/Documents/LifeOS-Cloud/Phase4/p42_ledger.json";
const OUT = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v60-blockers-reaudit.json";

const rows = (f) => fs.existsSync(path.join(DUMP, f))
  ? fs.readFileSync(path.join(DUMP, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const ledger = JSON.parse(fs.readFileSync(LEDGER, "utf8"));

const docs = rows("lifeos_document.jsonl");
const events = rows("lifeos_event.jsonl");
const persons = rows("lifeos_person.jsonl");
const places = rows("lifeos_place.jsonl");
const evidence = rows("lifeos_evidence.jsonl");
const conflicts = rows("lifeos_conflict.jsonl");

const byId = {
  document: new Map(docs.map((d) => [d.doc_id, d])),
  event: new Map(events.map((e) => [e.event_id, e])),
  person: new Map(persons.map((p) => [p.per_id, p])),
  place: new Map(places.map((p) => [p.plc_id, p])),
  evidence: new Map(evidence.map((e) => [e.evd_id, e]))
};
const byPath = new Map(docs.map((d) => [String(d.path || "").replace(/\\/g, "/"), d]));
const openConflict = new Set(conflicts.filter((c) => c.resolution_status === "open").map((c) => c.entity_type + ":" + c.entity_id));

function localFile(rel) {
  if (!rel) return null;
  const p = path.join(LIB, String(rel).replace(/\\/g, "/"));
  if (!fs.existsSync(p)) return null;
  try {
    const buf = fs.readFileSync(p);
    return { bytes: buf.length, sha: crypto.createHash("sha256").update(buf).digest("hex") };
  } catch { return null; }
}

const buckets = {};
const detail = [];
for (const item of ledger) {
  const t = item.entity_type || "document";
  const id = item.stable_id;
  const rec = { stable_id: id, entity_type: t, v4_path: item.v4_path, p41_status: item.p41_status,
    p42_status: item.p42_status, reason: String(item.reason || "").slice(0, 60), needs_human: !!item.needs_human };
  const cloud = (byId[t] || new Map()).get(id) || (t === "document" ? byPath.get(String(item.v4_path || "").replace(/\\/g, "/")) : null);
  rec.cloud_doc_id = cloud ? cloud.doc_id : null;

  let bucket;
  if (!cloud) {
    const loc = localFile(item.v4_path);
    bucket = loc ? "云端仍缺（本地有原件，待补传）" : "云端与本地都找不到（需人工指认）";
    rec.local = loc ? { bytes: loc.bytes, sha: loc.sha.slice(0, 16) } : null;
  } else {
    rec.in_cloud = true;
    rec.deleted = !!cloud.deleted_at;
    if (openConflict.has(t + ":" + (cloud.doc_id || cloud.event_id || cloud.per_id || cloud.plc_id || cloud.evd_id))) bucket = "已入库但冲突仍未定夺";
    else if (t === "document" && !Number(cloud.body_included)) bucket = "已入库，只有索引（正文仍在本地）";
    else if (t === "document") {
      const loc = localFile(cloud.path || item.v4_path);
      if (!loc) bucket = "已入库有正文，但本地原件路径已变（需重新指认）";
      else bucket = (String(cloud.sha256) === loc.sha) ? "已入库且与本地原件内容一致" : "已入库但内容与本地不一致（需按时间定夺）";
    } else if (rec.deleted) bucket = "云端已逻辑删除";
    else if (String(cloud.status || "") === "confirmed" || String(cloud.review_status || "") === "approved") bucket = "已入库且已确认";
    else bucket = "已入库但仍未确认（等本人定夺）";
  }
  rec.bucket = bucket;
  buckets[bucket] = (buckets[bucket] || 0) + 1;
  detail.push(rec);
}

const summary = {
  audited_at: new Date().toISOString(), dump: DUMP, library: LIB, total: ledger.length,
  buckets,
  still_open_conflicts: conflicts.filter((c) => c.resolution_status === "open").length,
  conflicts_total: conflicts.length,
  note: "本审计不使用 --allow-partial：没有任何条目被静默跳过，每条都给出当前云端与本地的实际状态。"
};
fs.writeFileSync(OUT, JSON.stringify({ summary, detail }, null, 2));
console.log("199 项阻断重新审计：", JSON.stringify(buckets, null, 1));
console.log("生产仍 open 的冲突：" + summary.still_open_conflicts + " / 冲突记录 " + summary.conflicts_total);
console.log("→ " + OUT);
