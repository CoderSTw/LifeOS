// 逐字节回读校验：documents.content vs 本地原文（sha256 双向比对）
import fs from "node:fs";
import cp from "node:child_process";
import cr from "node:crypto";

const res = JSON.parse(fs.readFileSync("C:/Users/13071/WorkBuddy AI/2026-11-21-13-56-25/memoir_l0_import_result.json", "utf8"));
let pass = 0;
for (const r of res) {
  const sql = `SELECT content, sha256, layer, authority, canonical, quality_state FROM documents WHERE doc_id="${r.id}"`;
  const j = cp.execSync(`npx wrangler d1 execute lifeos-v2 --remote --json --command ${JSON.stringify(sql)}`, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: "cmd.exe" });
  const parsed = JSON.parse(j);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const row = (arr[0] && arr[0].results && arr[0].results[0]) || (arr.results && arr.results[0]);
  if (!row) { console.log("FAIL", r.file, "云端查询无结果", j.slice(0, 200)); continue; }
  const local = fs.readFileSync("C:/Users/13071/Desktop/原始数据/" + r.file);
  const localSha = cr.createHash("sha256").update(local).digest("hex");
  const remoteBuf = Buffer.from(row.content, "utf8");
  const remoteSha = cr.createHash("sha256").update(remoteBuf).digest("hex");
  const ok = remoteSha === localSha && row.sha256 === localSha;
  if (ok) pass++;
  console.log((ok ? "PASS" : "FAIL"), r.file.split("/").pop(), "本地", local.length + "B", "云端", remoteBuf.length + "B", "layer=" + row.layer, "auth=" + row.authority, "canon=" + row.canonical, row.quality_state);
}
console.log("校验通过", pass + "/" + res.length);
process.exit(pass === res.length ? 0 : 1);
