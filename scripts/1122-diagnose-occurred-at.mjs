// 微信/账单 occurred_at 回填：只读诊断 + 生成可回滚 SQL，绝不直接写生产。
// 背景（2026-11-22 用户质疑 → 本地原始数据核对）：
//   原始数据里微信聊天记录每行都是 "YYYY-MM-DD HH:MM:SS" 时间戳（庄 62 万行从 2021-11-19 起），
//   账单 39 个文件覆盖 2013–2026，且云端 documents 已全部上传（time_range 明写 2013-08~2026-10）。
//   但两个上传入口（/api/upload、kit/upload）只从请求体 occurred_at 取值，没有从正文/文件名解析，
//   上传时没带这个字段 → 100% 留空 → 按年统计只能回退 updated（导入时间）→ 全算 2026。
// 本脚本：从已入库文档的 time_range / 正文首个日期解析年份，生成 UPDATE + 回滚 SQL，供人工审阅后执行。
import { execFileSync } from "node:child_process";

const CFG = "wrangler.production.jsonc";
const WRANGLER = "node_modules/wrangler/bin/wrangler.js";
const DB = "lifeos-v2";

function q(sql) {
  const out = execFileSync(process.execPath,
    [WRANGLER, "d1", "execute", DB, "--remote", "-c", CFG, "--command", sql, "--json"],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  return (j[0] && j[0].results) || [];
}

// 年份解析优先级：time_range 起点 → 正文第一个 YYYY-MM-DD → 文件名里的年份
function pickYear(row) {
  const s = (v) => String(v || "");
  const tr = s(row.time_range).match(/(19|20)\d{2}/);
  if (tr) return Number(tr[0]);
  const body = s(row.body).match(/(19|20)\d{2}-\d{2}-\d{2}/);
  if (body) return Number(body[0].slice(0, 4));
  const fn = s(row.title).match(/(19|20)\d{2}/);
  if (fn) return Number(fn[0]);
  return null;
}

const rows = q("SELECT doc_id, title, category, time_range, substr(content,1,3000) AS body FROM documents " +
  "WHERE COALESCE(deleted_at,'')='' AND (occurred_at IS NULL OR occurred_at='') " +
  "AND category IN ('微信','账单')");

const updates = [], rollback = [], stats = { total: rows.length, year: {}, skip: 0 };
for (const r of rows) {
  const y = pickYear(r);
  if (!y || y < 1990 || y > 2027) { stats.skip++; continue; }
  const date = y + "-01-01"; // 保守：只标年份精度，日/月不臆造（Owner 红线）
  updates.push(`UPDATE documents SET occurred_at='${date}' WHERE doc_id='${r.doc_id}' AND (occurred_at IS NULL OR occurred_at='');`);
  rollback.push(`UPDATE documents SET occurred_at=NULL WHERE doc_id='${r.doc_id}' AND occurred_at='${date}';`);
  stats.year[y] = (stats.year[y] || 0) + 1;
}
const fs = await import("node:fs");
fs.writeFileSync("scripts/1122_occurred_at_backfill.sql", updates.join("\n") + "\n");
fs.writeFileSync("scripts/1122_occurred_at_rollback.sql", rollback.join("\n") + "\n");
console.log(JSON.stringify({ ...stats, generated: updates.length, sql: "scripts/1122_occurred_at_backfill.sql", rollback: "scripts/1122_occurred_at_rollback.sql" }, null, 2));
