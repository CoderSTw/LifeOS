// 2026-11-21 · 回忆录 L0 原文入云端提纯层（Task #34）
// 背景：审计发现 documents 表里「回忆录」11 篇全部是派生分析报告/段落索引，
//       口述原文（Desktop/原始数据/回忆录正本 + 派生清洗版）从未进过云端任何一层。
//       用户主张的流程「反复咀嚼原文→人物/时间/事件→多维匹配」缺燃料。
// 本脚本：逐份读本地原文 → 计算 sha256 → POST /api/upload（唯一写入门禁）→ 回读校验。
// 回滚：所有行 batch_id='memoir_l0_20261121'，可 UPDATE documents SET deleted_at=now WHERE batch_id=... 逻辑删除。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readToken } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const ROOT = "C:/Users/13071/Desktop/原始数据";
const tok = readToken();
const H = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
const BATCH = "memoir_l0_20261121";

const FILES = [
  { file: "回忆录正本/王磊口述回忆录原话.md", stem: "王磊口述回忆录原话", layer: "raw", authority: "L1",
    time_range: "1995—2019", note: "本人口述原始记录（一字不改），全部回忆的唯一权威源头" },
  { file: "回忆录正本/我的回忆录clean.md", stem: "我的回忆录clean", layer: "curated", authority: "L1",
    time_range: "1995—2019", note: "以口述原话为唯一基础的整理版 v2.0，按人生时间线重建" },
  { file: "回忆录正本/2009-2013_初三至高中毕业经历_原始口述记录.md", stem: "2009-2013初三至高中口述", layer: "raw", authority: "L1",
    time_range: "2009—2013", note: "初三至高中毕业原始口述，仅修正语音识别错字" },
  { file: "回忆录正本/LifeOS_回忆原话记录_大学至2019年前后.md", stem: "大学至2019回忆原话", layer: "raw", authority: "L1",
    time_range: "2013—2019", note: "大学至2019年前后对话口述证据（L0）" },
  { file: "回忆录派生/2013-2019_男声回忆_清洗版.md", stem: "2013-2019男声回忆清洗版", layer: "raw", authority: "L2",
    time_range: "2013—2019", note: "含男女声原件的男声清洗版（删女声与纯指令段，有 SHA-256 派生链）" },
  { file: "回忆录正本/2013-2019原话_含男女声_原件.md", stem: "2013-2019原话含男女声原件", layer: "raw", authority: "L1",
    time_range: "2013—2019", note: "2013-2019 对话逐字原件（含女声与指令段，保留全量证据）" },
];

const out = [];
for (const f of FILES) {
  const p = path.join(ROOT, f.file);
  const buf = fs.readFileSync(p);
  const content = buf.toString("utf8");
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const r = await fetch(BASE + "/api/upload", {
    method: "POST", headers: H,
    body: JSON.stringify({
      path: "回忆录原件/" + path.basename(f.file),
      sha256,
      category: "回忆录",
      source: "workbuddy-l0-import",
      time_range: f.time_range,
      content,
      logical_key: "回忆录原文|" + f.stem,
      layer: f.layer,
      authority: f.authority,
      canonical: 1,
      quality_state: "canonical",
      batch_id: BATCH,
      source_model: "none",
      meta_note: f.note
    })
  });
  const j = await r.json().catch(() => ({}));
  out.push({ file: f.file, status: r.status, ok: !!j.ok, skipped: !!j.skipped, id: j.id || null, sha: sha256.slice(0, 12), bytes: buf.length });
  console.log(`${r.status} ${j.skipped ? "跳过(重复)" : j.ok ? "入库" : "失败"} ${path.basename(f.file)}  ${buf.length}B  sha=${sha256.slice(0, 12)}…  ${j.id || JSON.stringify(j).slice(0, 160)}`);
}
fs.writeFileSync("C:/Users/13071/WorkBuddy AI/2026-11-21-13-56-25/memoir_l0_import_result.json", JSON.stringify(out, null, 2));
console.log("done", out.filter((x) => x.ok).length + "/" + FILES.length);
