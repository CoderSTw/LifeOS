// 1102 · 实测云端单条正文可写入的上限（决定分卷策略，不做猜测）
// 用完即软删，不留测试数据。
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
import fs from "node:fs";
const tok = fs.readFileSync("C:/Users/13071/Documents/LifeOS-Cloud/.dev.vars.1102", "utf8")
  .split("\n").find((l) => l.startsWith("LIFEOS_ADMIN_TOKEN=")).slice("LIFEOS_ADMIN_TOKEN=".length).trim();

async function put(n) {
  const body = "测".repeat(Math.floor(n / 2)) + "x".repeat(n % 2); // 中文为主，贴近真实档案
  const id = "DOC-1102SIZETEST" + n;
  const res = await fetch(BASE + "/api/authority/upsert", {
    method: "POST",
    headers: { "Authorization": "Bearer " + tok, "Content-Type": "application/json" },
    body: JSON.stringify({
      entity: "document", id,
      operation_id: "1102-sizetest-" + n,
      actor: "qoder-1102", client: "admin-console",
      change_reason: "1102 正文上限实测（用完即删）",
      fields: {
        path: "系统测试/1102-正文上限-" + n + ".md", category: "系统测试", doc_kind: "system",
        title: "1102 正文上限实测 " + n, body_md: body, body_included: 1,
        sha256: "0".repeat(64), content_hash: "0".repeat(64), bytes: Buffer.byteLength(body, "utf8"),
        sensitive: 0, sync_level: 0, adoption_status: "test"
      }
    })
  });
  const j = await res.json().catch(() => ({}));
  let readback = null, trunc = null;
  if (res.ok) {
    const rb = await fetch(BASE + "/m/api/archive/document?id=" + id + "&offset=0&max_chars=2000000",
      { headers: { "Authorization": "Bearer " + tok } });
    const rj = await rb.json().catch(() => ({}));
    readback = rj.body_chars_total ?? null;
    trunc = rj.body_note ? "ok" : "no-body";
  }
  console.log(n + " 字符 → HTTP " + res.status + " " + (j.code || j.ok || "") +
    (j.detail ? " / " + j.detail : "") + (j.note ? " / " + j.note : "") +
    " | 云端回读总长=" + readback + " | 截断标记=" + (j.body_truncated ?? j.result?.body_truncated ?? "") + " " + trunc);
  return { n, status: res.status, ok: res.ok, readback };
}

for (const n of [200000, 400000, 800000, 1600000]) { await put(n); }
