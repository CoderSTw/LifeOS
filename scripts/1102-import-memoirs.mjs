// 1102 · 两份核心回忆录入云端权威库（走 V6 唯一权威写路径），并逐字节回读验证
// 用法：node scripts/1102-import-memoirs.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const ROOT = "C:/Users/13071/WorkBuddy AI/我的个人数据库";
const tok = fs.readFileSync("C:/Users/13071/Documents/LifeOS-Cloud/.dev.vars.1102", "utf8")
  .split("\n").find((l) => l.startsWith("LIFEOS_ADMIN_TOKEN=")).slice(19).trim();

const H = { "Authorization": "Bearer " + tok, "Content-Type": "application/json" };

async function api(p, payload) {
  const r = await fetch(BASE + p, { method: "POST", headers: H, body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, json: j };
}

function localStats(file) {
  const buf = fs.readFileSync(file);
  return {
    bytes: buf.length,
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    chars: buf.toString("utf8").length,
    text: buf.toString("utf8")
  };
}

const DOCS = [
  {
    id: "DOC-memoir-raw-1102", pin: 1, file: "王磊口述回忆录原话.md",
    title: "王磊口述回忆录原话.md", doc_type: "原话", origin_layer: "L-Raw",
    review_status: "approved", source_grade: "self_dictation",
    note: "本人口述原始权威档案，本人手工整理；AI 只读",
    operation_id: "1102-memoir-raw-v1"
  },
  {
    id: "DOC-memoir-clean-1102", pin: 2, file: "我的回忆录clean.md",
    title: "我的回忆录clean.md", doc_type: "整理版回忆录", origin_layer: "L-Clean",
    review_status: "pending", source_grade: "ai organized from self dictation",
    note: "以《王磊口述回忆录原话.md》为唯一基础，按人生时间线重建（v2.0）",
    operation_id: "1102-memoir-clean-v1"
  }
];

for (const d of DOCS) {
  const p = path.join(ROOT, d.file);
  const st = localStats(p);
  const res = await api("/api/authority/upsert", {
    entity: "document", id: d.id, operation_id: d.operation_id,
    actor: "qoder-1102", client: "admin-console", reason: d.note,
    fields: {
      path: d.file, title: d.title, category: "核心档案", doc_kind: "human", doc_type: d.doc_type,
      adoption_status: "fact", sensitive: 1, sync_level: 1,
      body_md: st.text, body_included: 1, sha256: st.sha256, bytes: st.bytes,
      storage_location: "cloud_d1", source_kind: "self_dictation",
      origin_layer: d.origin_layer, origin_location: p.replace(/\//g, "\\"),
      source_grade: d.source_grade, review_status: d.review_status,
      review_note: d.note, v4_updated: "2026-11-02", pin_rank: d.pin
    }
  });
  console.log("写入 " + d.file + " → HTTP " + res.status + " " +
    (res.json.ok ? "v" + res.json.version + (res.json.created ? " (新建)" : " (更新)") : JSON.stringify(res.json).slice(0, 220)));
  console.log("   本地：" + st.bytes + " B / " + st.chars + " 字 / sha256 " + st.sha256.slice(0, 16) + "…");
}

// 旧正本行：逻辑删除（可恢复），不覆盖内容；正文仍留在库里与备份里
const LEGACY = [
  { id: "DOC-ddc2a06997af", what: "我的原话Raw.md", op: "1102-retire-raw" },
  { id: "DOC-b7152dc7f0f4", what: "我的回忆录Clean.md", op: "1102-retire-clean" }
];
for (const l of LEGACY) {
  const r = await api("/api/authority/delete-mark", {
    entity: "document", id: l.id, operation_id: l.op,
    actor: "qoder-1102", client: "admin-console",
    reason: "2026-11-02 本人已将口述合并整理为《王磊口述回忆录原话.md》，" + l.what + " 停止作为权威位置；逻辑删除，正文与历史版本保留可恢复"
  });
  console.log("退役 " + l.what + " → HTTP " + r.status + " " + (r.json.ok ? "已逻辑删除（可恢复）" : JSON.stringify(r.json).slice(0, 200)));
}

// 逐字节回读验证：分页取回云端正文，重算 sha256 与本地比对
async function verify(d) {
  const p = path.join(ROOT, d.file);
  const local = fs.readFileSync(p);
  let offset = 0, acc = "", guard = 0, total = null;
  while (guard++ < 30) {
    const r = await fetch(BASE + "/api/documents/" + encodeURIComponent(d.id) +
      "?max_chars=200000&offset=" + offset, { headers: H });
    const j = await r.json();
    if (!j.ok) { console.log("回读失败 " + d.file + "：" + JSON.stringify(j).slice(0, 200)); return; }
    acc += j.body || "";
    total = j.body_chars_total;
    if (!j.truncated) break;
    offset = j.next_offset;
  }
  const remote = Buffer.from(acc, "utf8");
  const remoteSha = crypto.createHash("sha256").update(remote).digest("hex");
  const ok = remoteSha === crypto.createHash("sha256").update(local).digest("hex");
  console.log("回读 " + d.file + "：云端 " + remote.length + " B / " + acc.length + " 字（声明 " + total + " 字）" +
    " → " + (ok ? "逐字节一致 ✅" : "不一致 ❌ 云端 sha " + remoteSha.slice(0, 16) + "…"));
  return ok;
}
for (const d of DOCS) await verify(d);
