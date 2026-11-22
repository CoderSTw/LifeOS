// 2026-11-22 · P0-B 通读式咀嚼：把 6 份 L0 原文切成 3000 字片，写入 lifeos_memoir_chunk。
//
// 为什么需要它：夜间叙事段原来每天只对 38 万字看 6 个关键词各 1200 字（约 2%），
//   98% 原文从未被针对性抽人物/事件。切成片后每轮啃一片全文，覆盖可计算、可到 100%。
//
// 数据源：生产 documents(batch_id='memoir_l0_20261121') 的 content（唯一权威原文）。
//   按 doc_id 分页读（D1 单次 SELECT content 有 50MB 上限），本地切片段。
// 输出：scripts/1122_memoir_chunk_seed.sql（INSERT OR IGNORE，幂等）
//       scripts/1122_memoir_chunk_rollback.sql（按 batch_id 逻辑回滚）
// 本脚本只生成 SQL、不直接写库——执行走 wrangler d1 execute --file，留痕可回滚。
//
// 用法：node scripts/1122-seed-memoir-chunks.mjs
//   CHUNK_SIZE 环境变量可覆盖默认 3000。
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const CHUNK_SIZE = Number(process.env.CHUNK_SIZE) || 3000;
const BATCH = "memoir_l0_20261122";
const SOURCE_BATCH = "memoir_l0_20261121";
const WRANGLER = "node_modules/wrangler/bin/wrangler.js";
const CFG = "wrangler.production.jsonc";

function q(sql) {
  const out = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", "lifeos-v2", "--remote", "-c", CFG, "--command", sql, "--json"],
    { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  return (j[0] && j[0].results) || [];
}

// SQL 字面量转义：单引号加倍；换行压成 \n 由 D1 解析（其实 SQL 字符串可直接含换行，
// 这里统一替换成真实换行更利于核对；仅单引号必须转义）。
function sq(s) { return "'" + String(s ?? "").replace(/'/g, "''") + "'"; }

// 与 chunk-index.js splitChunks 同策略：优先在段落/句子边界断，避免在句中折断。
function split(text, size) {
  const s = String(text || "");
  const out = [];
  let pos = 0;
  while (pos < s.length) {
    let end = Math.min(s.length, pos + size);
    if (end < s.length) {
      const window = s.slice(pos, end);
      let cut = -1;
      for (const br of ["\n\n", "\n", "。", "！", "？", "；"]) {
        const i = window.lastIndexOf(br);
        if (i >= size - 400) { cut = i + br.length; break; }
      }
      if (cut > 0 && cut < size) end = pos + cut;
    }
    const body = s.slice(pos, end);
    if (body.trim()) out.push({ start: pos, end, body });
    pos = end;
  }
  return out;
}

// 按 doc_id 游标分页读原文（50MB 上限保护）
const docs = [];
let after = "", guard = 0;
while (guard++ < 50) {
  const rows = q("SELECT doc_id, title, content FROM documents WHERE COALESCE(deleted_at,'')='' " +
    "AND batch_id='" + SOURCE_BATCH + "' AND doc_id > '" + after.replace(/'/g, "''") + "' ORDER BY doc_id LIMIT 1");
  if (!rows.length) break;
  const r = rows[0];
  docs.push(r);
  after = r.doc_id;
}
if (!docs.length) {
  console.error("没有读到源批次的 L0 原文（batch_id=" + SOURCE_BATCH + "），终止。");
  process.exit(1);
}

const at = new Date().toISOString();
const ins = [];
const stat = { docs: docs.length, chunks: 0, chars: 0, perDoc: [] };
for (const d of docs) {
  const parts = split(d.content, CHUNK_SIZE);
  let n = 0;
  for (const p of parts) {
    const cid = d.doc_id + "#" + String(n).padStart(3, "0");
    ins.push("INSERT OR IGNORE INTO lifeos_memoir_chunk " +
      "(chunk_id, doc_id, batch_id, seq, char_start, char_end, body, status, created_at) VALUES (" +
      [sq(cid), sq(d.doc_id), sq(BATCH), n, p.start, p.end, sq(p.body), sq("pending"), sq(at)].join(",") + ");");
    n++;
  }
  const chars = d.content.length;
  stat.chunks += parts.length;
  stat.chars += chars;
  stat.perDoc.push({ doc_id: d.doc_id, title: d.title, chunks: parts.length, chars });
}

const seed = "-- P0-B memoir chunk seed · " + at + " · size=" + CHUNK_SIZE + " · " + stat.chunks + " 片\n" +
  ins.join("\n") + "\n";
const rollback = "-- P0-B memoir chunk rollback · 逻辑删除本批切片\n" +
  "DELETE FROM lifeos_memoir_chunk WHERE batch_id='" + BATCH + "';\n";
fs.writeFileSync("scripts/1122_memoir_chunk_seed.sql", seed);
fs.writeFileSync("scripts/1122_memoir_chunk_rollback.sql", rollback);
console.log(JSON.stringify(stat, null, 2));
console.log("生成 scripts/1122_memoir_chunk_seed.sql（" + ins.length + " 条 INSERT OR IGNORE）与回滚 SQL。");
