// LifeOS V6 · 本地库 ↔ 云端权威库逐条对账
//
// 为什么需要它：任务要求"不能只看数量，要用稳定 ID + 内容哈希 + 来源 + 关联 + 版本"。
// 之前一次审计把"本地没有 V4 档案库"写进了结论，原因是只扫了 Documents/Downloads/
// Desktop/Pictures 四个目录；真正的库在 `C:\Users\13071\WorkBuddy AI\我的个人数据库`
//（本机工作副本）与 `C:\Users\13071\Nutstore\2\LifeOS`（派生镜像）。本脚本以真实扫描为准。
//
// 用法：node scripts/v60-reconcile.mjs [本地库根目录] [云端 dump 目录]
// 只读：不写库、不改文件，只产出 reconcile.json / reconcile.md。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = (process.argv[2] && !process.argv[2].startsWith("--"))
  ? process.argv[2] : "C:/Users/13071/WorkBuddy AI/我的个人数据库";
const DUMP = (process.argv[3] && !process.argv[3].startsWith("--"))
  ? process.argv[3] : "C:/Users/13071/Documents/lifeos-backups/2026-11-02/dump";
const OUT_JSON = path.join(DUMP, "reconcile.json");
const OUT_MD = path.join(DUMP, "reconcile.md");

// 云端把正文放在 body_md；本地 sha256 是整文件哈希。两处都比对：
// 先比文件哈希（同规范时最可靠），不一致再比"正文文本哈希"排除换行/BOM 差异。
function sha(buf) { return crypto.createHash("sha256").update(buf).digest("hex"); }
function normRel(p) { return p.split(path.sep).join("/").replace(/^\.\//, ""); }
function textHash(s) { return sha(Buffer.from(String(s || "").replace(/\r\n/g, "\n").trim(), "utf8")); }
// V4 导入有一部分是把 YAML frontmatter 去掉之后才存正文并算哈希的：
// 口径不同不等于内容冲突，必须分开写，否则对账表会虚报"不一致"。
function stripFrontmatter(s) {
  const t = String(s || "").replace(/\r\n/g, "\n");
  const m = t.match(/^---\n[\s\S]*?\n---\n?/);
  return textHash(m ? t.slice(m[0].length) : t);
}

const rows = (f) => fs.existsSync(path.join(DUMP, f))
  ? fs.readFileSync(path.join(DUMP, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  : [];

// ---------- 1. 本地扫描 ----------
const skipDir = new Set(["__pycache__", ".git", ".vscode", "node_modules"]);
const local = [];
(function walk(dir) {
  let items;
  try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const it of items) {
    const full = path.join(dir, it.name);
    if (it.isDirectory()) { if (!skipDir.has(it.name)) walk(full); continue; }
    if (!it.isFile()) continue;
    let st;
    try { st = fs.statSync(full); } catch { continue; }
    if (st.size > 8 * 1024 * 1024) {           // 超大原件只登记，不算内容比对
      local.push({ rel: normRel(path.relative(ROOT, full)), bytes: st.size, mtime: st.mtime.toISOString(),
        sha: null, sha_body: null, too_big: true });
      continue;
    }
    const buf = fs.readFileSync(full);
    const isText = /\.(md|txt|csv|json|html|sql|py|tsv)$/i.test(it.name);
    local.push({
      rel: normRel(path.relative(ROOT, full)), bytes: st.size, mtime: st.mtime.toISOString(),
      sha: sha(buf), sha_body: isText ? textHash(buf.toString("utf8")) : null, too_big: false
    });
  }
})(ROOT);
const byRel = new Map(local.map((r) => [r.rel, r]));

// ---------- 2. 云端读取 ----------
const docs = rows("lifeos_document.jsonl");
const cloudByPath = new Map(docs.map((d) => [normRel(String(d.path || "")), d]));
const events = rows("lifeos_event.jsonl");
const persons = rows("lifeos_person.jsonl");
const evPerson = rows("lifeos_event_person.jsonl");
const evidence = rows("lifeos_evidence.jsonl");
const personIds = new Set(persons.map((p) => p.per_id));
const eventIds = new Set(events.map((e) => e.event_id));
const evdIds = new Set(evidence.map((e) => e.evd_id));

// ---------- 3. 逐条比对 ----------
const same = [], bodySameOnly = [], contentDiff = [], localOnly = [], cloudOnly = [], bigOnly = [], cloudExternal = [];
for (const d of docs) {
  const rel = normRel(String(d.path || ""));
  if (!rel) { cloudOnly.push({ doc_id: d.doc_id, title: d.title, why: "云端记录没有 path，无法定位本地原件" }); continue; }
  const l = byRel.get(rel);
  if (!l) {
    // 云端命名路径（外部导入 / 云端自产）在库内本来就没有同名文件：改按 origin_location 回到真实原件核对
    const loc = String(d.origin_location || "").replace(/\\/g, "/");
    if (loc && fs.existsSync(loc)) {
      let fileSha = null;
      try { fileSha = sha(fs.readFileSync(loc)); } catch { fileSha = null; }
      const sameSha = !!fileSha && String(d.sha256 || "") === fileSha;
      cloudExternal.push({ doc_id: d.doc_id, path: rel, origin_location: loc, content_match: sameSha,
        why: sameSha ? "外部导入：原件已按真实路径核对，内容哈希一致" : "外部导入：原件在，但哈希与云端登记不同（需定夺）" });
      continue;
    }
    if (/^云端文档|^00_随手记录收件箱/.test(rel)) { cloudOnly.push({ doc_id: d.doc_id, title: d.title, path: rel, why: "云端自产（手机/系统写入），无本地原件，属正常" }); }
    else cloudOnly.push({ doc_id: d.doc_id, title: d.title, path: rel, why: "云端有、本地无 → 可能本地已改名/移动/删除，不自动删云端" });
    continue;
  }
  if (l.too_big) { bigOnly.push({ doc_id: d.doc_id, path: rel, bytes: l.bytes, cloud_sha: d.sha256, body_included: d.body_included }); continue; }
  const cloudSha = String(d.sha256 || "");
  if (cloudSha && cloudSha === l.sha) { same.push({ doc_id: d.doc_id, path: rel, bytes: l.bytes }); continue; }
  if (l.sha_body && cloudSha && (cloudSha === l.sha_body)) { bodySameOnly.push({ doc_id: d.doc_id, path: rel, why: "内容一致，云端存的是正文文本哈希" }); continue; }
  // 都不等于：分清是"本地更新过"还是"云端只存去 frontmatter 的正文"还是"真的对不上"
  let why = "内容确实不同（需逐条定夺）";
  try {
    const raw = fs.readFileSync(path.join(ROOT, rel));
    if (cloudSha && cloudSha === stripFrontmatter(raw.toString("utf8"))) why = "口径差异：云端 sha256 是去掉 YAML frontmatter 后的正文哈希";
    else if (String(d.updated_at || "") && String(l.mtime || "") && l.mtime > String(d.updated_at)) why = "本地在云端导入之后又改过";
  } catch { why = "本地文件读不到（路径已变）"; }
  contentDiff.push({
    doc_id: d.doc_id, path: rel, cloud_sha: cloudSha.slice(0, 16), local_sha: l.sha.slice(0, 16), why,
    local_mtime: l.mtime, cloud_updated: d.updated_at || d.created_at,
    local_bytes: l.bytes, cloud_body_len: String(d.body_md || d.content || "").length,
    cloud_has_body: Number(d.body_included) ? 1 : 0
  });
}
for (const l of local) if (!cloudByPath.has(l.rel)) localOnly.push({ path: l.rel, bytes: l.bytes, mtime: l.mtime, sha: l.sha, too_big: !!l.too_big });

// ---------- 4. 关联一致性（关系不一致）----------
const relBroken = [];
for (const r of evPerson) {
  if (r.per_id && !personIds.has(r.per_id)) relBroken.push({ type: "event_person→person", id: r.event_id + "/" + r.per_id });
  if (r.event_id && !eventIds.has(r.event_id)) relBroken.push({ type: "event_person→event", id: r.event_id + "/" + r.per_id });
}
for (const e of evidence) {
  for (const id of String(e.event_id || "").split(",").map((x) => x.trim()).filter(Boolean)) {
    if (!eventIds.has(id)) relBroken.push({ type: "evidence→event", id: e.evd_id + "/" + id });
  }
}
for (const d of docs) {
  const refs = String(d.source_ref || "").split(",").map((x) => x.trim()).filter(Boolean);
  for (const r of refs) if (!evdIds.has(r) && !/^EVD-/.test(r)) relBroken.push({ type: "document→evidence", id: d.doc_id + "/" + r });
}

// ---------- 5. 版本与来源覆盖 ----------
const versions = rows("lifeos_record_version.jsonl");
const coverage = {
  documents_total: docs.length,
  documents_with_body: docs.filter((d) => Number(d.body_included)).length,
  documents_with_sha: docs.filter((d) => d.sha256).length,
  documents_with_origin_layer: docs.filter((d) => d.origin_layer).length,
  events_total: events.length,
  events_with_source_ref: events.filter((e) => e.source_ref).length,
  events_with_evidence: events.filter((e) => e.evidence_json && e.evidence_json !== "[]").length,
  events_no_date: events.filter((e) => !e.date).length,
  persons_total: persons.length,
  persons_with_alias: persons.filter((p) => p.aliases_json && p.aliases_json !== "[]").length,
  import_batches: rows("lifeos_import_batch.jsonl").length,
  record_versions: versions.length
};

const summary = {
  generated_at: new Date().toISOString(),
  local_root: ROOT, cloud_dump: DUMP,
  local_files: local.length, local_md: local.filter((r) => r.rel.endsWith(".md")).length,
  cloud_documents: docs.length,
  match: {
    same_hash: same.length, same_body_text_only: bodySameOnly.length,
    content_diff: contentDiff.length, local_only: localOnly.length,
    local_only_md: localOnly.filter((r) => r.path.endsWith(".md")).length,
    cloud_only: cloudOnly.length, cloud_only_no_local_by_design: cloudOnly.filter((c) => /云端自产/.test(c.why)).length,
    external_imported_verified: cloudExternal.length,
    external_imported_content_match: cloudExternal.filter((c) => c.content_match).length,
    too_big_to_hash: bigOnly.length
  },
  relation_broken: relBroken.length, relation_broken_sample: relBroken.slice(0, 20),
  coverage
};
fs.writeFileSync(OUT_JSON, JSON.stringify({ summary, same, bodySameOnly, contentDiff, localOnly, cloudOnly, cloudExternal, bigOnly }, null, 2));

const md = [];
md.push("# LifeOS 本地库 ↔ 云端逐条对账（" + summary.generated_at.slice(0, 16).replace("T", " ") + "）\n");
md.push("本地根目录：`" + ROOT + "`（" + summary.local_files + " 个文件，其中 md " + summary.local_md + " 个）");
md.push("云端快照：`" + DUMP + "`（lifeos_document " + docs.length + " 行）\n");
md.push("| 对账项 | 数量 | 结论 |");
md.push("|---|---:|---|");
md.push("| 路径一致 + 内容哈希一致 | " + same.length + " | 已上云且内容一致 |");
md.push("| 正文文本哈希一致（云端只存正文哈希） | " + bodySameOnly.length + " | 一致，登记为待复核 |");
md.push("| 路径一致但内容不一致 | " + contentDiff.length + " | 需按 mtime/updated_at 判定，只补不删 |");
md.push("| 本地有、云端无 | " + localOnly.length + "（其中 md " + summary.match.local_only_md + "） | 待补传 |");
md.push("| 云端有、本地无 | " + cloudOnly.length + "（其中云端自产 " + summary.match.cloud_only_no_local_by_design + "） | 自产属正常，其余保留不动 |");
md.push("| 外部导入（云端命名路径）按真实原件核对 | " + cloudExternal.length + "（内容哈希一致 " + summary.match.external_imported_content_match + "） | 原件在 Downloads，云端按 origin_location 可回溯 |");
md.push("| 超过 8MB 未参与哈希比对 | " + bigOnly.length + " | 只登记原件指纹 |");
md.push("| 内部引用断链 | " + relBroken.length + " | 关系不一致，逐条修复 |");
md.push("\n## 覆盖度\n");
md.push("```json\n" + JSON.stringify(coverage, null, 2) + "\n```\n");
md.push("## 内容不一致明细（前 20）\n");
const whyCount = {};
for (const c of contentDiff) whyCount[c.why] = (whyCount[c.why] || 0) + 1;
md.push("按原因分类：" + Object.entries(whyCount).map(([k, v]) => k + " " + v + " 条").join("；") + "\n");
md.push("| 路径 | 本地哈希 | 云端哈希 | 原因 | 本地改动时间 | 云端更新时间 | 本地字节 | 云端正文字数 |");
md.push("|---|---|---|---|---|---|---:|---:|");
for (const c of contentDiff.slice(0, 20)) md.push("| " + c.path + " | " + c.local_sha + " | " + c.cloud_sha + " | " + c.why + " | " + (c.local_mtime || "").slice(0, 16) + " | " + String(c.cloud_updated || "").slice(0, 16) + " | " + c.local_bytes + " | " + c.cloud_body_len + " |");
md.push("\n## 本地有、云端无（前 40）\n");
for (const l of localOnly.slice(0, 40)) md.push("- " + l.path + "（" + l.bytes + " B，" + (l.mtime || "").slice(0, 10) + "）");
md.push("\n共 " + localOnly.length + " 条，完整清单见 `reconcile.json` 的 `localOnly`。\n");
fs.writeFileSync(OUT_MD, md.join("\n"));

console.log(md.join("\n"));
console.log("\n→ " + OUT_JSON + "\n→ " + OUT_MD);
