// occurred_at 精确化：把 11-22 首轮回填的 YYYY-01-01 升级为原文里写明的具体日期。
// 精度策略（只用原文明示、不推算）：
//   1) time_range 有完整起点（YYYY-MM-DD 或 YYYY-MM）→ 用起点，月缺失补 -01 仅用于排序锚，不伪装成"事件发生在1日"；
//   2) 否则从正文取第一个完整日期（微信条目表/账单逐笔/小红书，都是行首明示）；
//   3) 都没有 → 保留年份粗填，不臆造月日。
// 生成 UPDATE + 回滚 SQL，不直接写库。
import { execFileSync } from "node:child_process";
import fs from "node:fs";

function q(sql) {
  const out = execFileSync(process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "lifeos-v2", "--remote", "-c", "wrangler.production.jsonc", "--command", sql, "--json"],
    { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  return (j[0] && j[0].results) || [];
}

// 只看上一轮回填的 428 条（occurred_at 恰好是 YYYY-01-01）
const rows = q("SELECT doc_id, title, time_range, occurred_at, substr(content,1,12000) AS body FROM documents " +
  "WHERE COALESCE(deleted_at,'')='' AND category IN ('微信','账单') " +
  "AND occurred_at LIKE '%-01-01'");

function preciseDate(r) {
  const tr = String(r.time_range || "");
  // 起点：优先 time_range 里的第一个日期（完整或月精度）
  const mFull = tr.match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (mFull) return mFull[0];
  const mMon = tr.match(/(20\d{2})-(\d{2})(?!\d)/);
  if (mMon) return mMon[0] + "-01"; // 月精度：只在缺日时补 -01（D1 排序需要），语义=该月
  // 正文里第一个完整日期（行首表格/逐笔）
  const b = String(r.body).match(/(20\d{2})-(\d{2})-(\d{2})/);
  if (b) return b[0];
  return null; // 保底：维持原年份
}

const up = [], rb = [], stat = { total: rows.length, upgraded: 0, kept: 0, sample: [] };
for (const r of rows) {
  const d = preciseDate(r);
  if (!d || d === r.occurred_at) { stat.kept++; continue; }
  up.push(`UPDATE documents SET occurred_at='${d}' WHERE doc_id='${r.doc_id}' AND occurred_at='${r.occurred_at}';`);
  rb.push(`UPDATE documents SET occurred_at='${r.occurred_at}' WHERE doc_id='${r.doc_id}' AND occurred_at='${d}';`);
  stat.upgraded++;
  if (stat.sample.length < 8) stat.sample.push({ title: r.title, from: r.occurred_at, to: d, tr: r.time_range });
}
fs.writeFileSync("scripts/1122_occurred_at_precise.sql", up.join("\n") + "\n");
fs.writeFileSync("scripts/1122_occurred_at_precise_rollback.sql", rb.join("\n") + "\n");
console.log(JSON.stringify(stat, null, 2));
