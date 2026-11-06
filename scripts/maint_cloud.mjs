// 云端整理任务（干跑优先）：只读不写，先出清单。
// 为什么单独一个脚本：这些活和"报告生成"不同——它们是在库里做一致性检查，
// 不需要本地文件，所以能在云端口径上跑（读完即判，不调模型）。
// 用法：
//   node scripts/maint_cloud.mjs timeline --dry
//   node scripts/maint_cloud.mjs quotes --dry      （待实现）
//   node scripts/maint_cloud.mjs dedupe --dry      （待实现）
//   node scripts/maint_cloud.mjs cards --dry       （待实现）
// 额度护栏：读 ≤50,000 行/次、写 0 行、模型 0 次；超限立即停并报出已用量。
import { execFileSync } from "node:child_process";

const READS_MAX = 50000;
const WRITES_MAX = 0;
const WRANGLER = "node_modules/wrangler/bin/wrangler.js";
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";

let readsUsed = 0, writesUsed = 0;

function query(sql) {
  if (readsUsed > READS_MAX || writesUsed > WRITES_MAX) {
    throw new Error(`超出预算：读 ${readsUsed}/${READS_MAX}，写 ${writesUsed}/${WRITES_MAX}`);
  }
  const out = execFileSync(process.execPath, [WRANGLER, "d1", "execute", DB, "--remote", "-c", CFG, "--command", sql, "--json"], {
    encoding: "utf8", maxBuffer: 256 * 1024 * 1024
  });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  const meta = (j[0] && j[0].meta) || {};
  readsUsed += Number(meta.rows_read || 0);
  writesUsed += Number(meta.rows_written || 0);
  return (j[0] && j[0].results) || [];
}

const [, , task, ...rest] = process.argv;
const dry = rest.includes("--dry") || true;   // 目前一律干跑

if (task === "timeline") {
  // 只取标题/正文；时间线类文档不多（个位数），行读很小
  const rows = query("SELECT title, LENGTH(content) AS len, content FROM documents WHERE COALESCE(deleted_at,'')='' AND (title LIKE '%时间线%' OR category='时间线') ORDER BY len DESC");
  const months = new Map();   // "2023-05" -> 命中次数
  let totalDates = 0;
  for (const r of rows) {
    const c = String(r.content || "");
    const re = /(20(?:21|22|23|24|25|26))[-年](\d{1,2})/g;
    let m;
    while ((m = re.exec(c))) {
      const key = m[1] + "-" + String(m[2]).padStart(2, "0");
      months.set(key, (months.get(key) || 0) + 1);
      totalDates++;
    }
  }
  const years = {};
  for (const [k, n] of months) {
    const y = k.slice(0, 4);
    years[y] = (years[y] || 0) + n;
  }
  console.log(`【干跑·时间线】读到 ${rows.length} 篇时间线，共 ${totalDates} 处日期标记`);
  for (const r of rows) console.log(`  ${String(r.len).padStart(7)} 字  ${r.title}`);
  console.log("\n按年：" + Object.keys(years).sort().map((y) => `${y}=${years[y]}`).join("  "));
  // 断档：2021-01 起逐月检查，没有命中即缺口
  const gaps = [];
  for (let y = 2021; y <= 2026; y++) {
    for (let mo = 1; mo <= 12; mo++) {
      const k = y + "-" + String(mo).padStart(2, "0");
      const n = months.get(k) || 0;
      if (n === 0) gaps.push(k);
    }
  }
  console.log(`\n缺口月份（0 次命中）：${gaps.length} 个`);
  console.log("  " + gaps.join("、"));
  const low = [...months].filter(([, n]) => n < 2).map(([k]) => k).sort();
  console.log(`\n稀疏月份（<2 次）：${low.length} 个`);
  console.log("  " + low.slice(0, 40).join("、") + (low.length > 40 ? " …" : ""));
} else if (task === "quotes" || task === "dedupe" || task === "cards") {
  console.log(`【${task}】尚未实现（骨架已留位）。当前可跑：timeline --dry`);
} else {
  console.log("用法：node scripts/maint_cloud.mjs timeline --dry");
}

console.log(`\n[预算] 读 ${readsUsed}/${READS_MAX} 行，写 ${writesUsed}/${WRITES_MAX} 行；模型调用 0 次；${dry ? "干跑，未写入任何数据" : ""}`);
