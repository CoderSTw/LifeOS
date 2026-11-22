// 第三轮定向回填：只处理"有真实事发时间语义"的存量文档。
// 2026-11-22 用户要求："存量里有真实事发语义的（OCR 票据 12 篇、小红书 11 篇、健康 4 篇）去做。"
//
// 分层处理（关键：不能一刀切）：
//   A. 小红书笔记：正文有笔记发布日期（YYYY-MM-DD）= 真事发时间 → 可填
//   B. OCR 票据：time_range 起点（YYYY-MM-DD 或 YYYY-MM）或正文标准 YYYY-MM-DD = 文件签发日 → 可填
//      但正文里"2022年元月25日"这类中文日期不解析（避免把年份/页码误当日）；
//      "山东省2022年度"这种纯年份标题也不填 → 保持 NULL
//   C. 健康/Google分析/系统类等跨年汇总报告：time_range 是"覆盖范围"不是"事发日" → 明确跳过
// 只生成 SQL，不直接写库；备份 + 回滚 SQL 留痕。
import { execFileSync } from "node:child_process";
import fs from "node:fs";

function q(sql) {
  const out = execFileSync(process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "lifeos-v2", "--remote", "-c", "wrangler.production.jsonc", "--command", sql, "--json"],
    { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  return (j[0] && j[0].results) || [];
}

const rows = q("SELECT doc_id, category, title, time_range, substr(content,1,8000) AS body FROM documents " +
  "WHERE COALESCE(deleted_at,'')='' AND (occurred_at IS NULL OR occurred_at='') " +
  "AND category IN ('小红书','OCR')");

// 事发日期：小红书取正文第一个 YYYY-MM-DD（笔记发布日）；OCR 取 time_range 起点
function pick(r) {
  if (r.category === "小红书") {
    const m = String(r.body).match(/(20\d{2})-(\d{2})-(\d{2})/);
    return m ? m[0] : null;
  }
  // OCR：只认 time_range 起点；没有就跳过（正文中文日期不做猜测）
  // 排除派生汇总报告：它们的 time_range 是"覆盖范围"（如 OCR_分析报告 1995-07~2026-08），
  // 把覆盖范围起点当事发日会污染时间线——这类保持 NULL。
  if (/分析报告|总览|盘点|统计|清单|索引|报告$/.test(String(r.title || ""))) return null;
  const tr = String(r.time_range || "");
  const full = tr.match(/(19|20)\d{2}-\d{2}-\d{2}/);
  if (full) return full[0];
  const mon = tr.match(/(19|20)\d{2}-\d{2}(?!\d)/);
  return mon ? mon[0] + "-01" : null;
}

const up = [], rb = [], stat = { scanned: rows.length, xhs: 0, ocr: 0, skipped: 0, samples: [] };
for (const r of rows) {
  const d = pick(r);
  if (!d) { stat.skipped++; continue; }
  up.push(`UPDATE documents SET occurred_at='${d}' WHERE doc_id='${r.doc_id}' AND (occurred_at IS NULL OR occurred_at='');`);
  rb.push(`UPDATE documents SET occurred_at=NULL WHERE doc_id='${r.doc_id}' AND occurred_at='${d}';`);
  if (r.category === "小红书") stat.xhs++; else stat.ocr++;
  if (stat.samples.length < 10) stat.samples.push({ cat: r.category, title: r.title, date: d, tr: r.time_range });
}
fs.writeFileSync("scripts/1122_phase3_backfill.sql", up.join("\n") + "\n");
fs.writeFileSync("scripts/1122_phase3_rollback.sql", rb.join("\n") + "\n");
console.log(JSON.stringify(stat, null, 2));
