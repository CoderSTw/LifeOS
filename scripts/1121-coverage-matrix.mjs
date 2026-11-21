// 2026-11-21 · 档案覆盖矩阵（Task #32/#35 设计证据，只读，合并为 5 条 SQL 防超时）
import fs from "node:fs";
import cp from "node:child_process";

function q(sql) {
  const j = cp.execSync(`npx wrangler d1 execute lifeos-v2 --remote --json --command ${JSON.stringify(sql)}`, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024, shell: "cmd.exe" });
  const p = JSON.parse(j);
  const arr = Array.isArray(p) ? p : [p];
  if (!arr[0] || !arr[0].success) throw new Error("query failed: " + JSON.stringify(arr && arr[0] && arr[0].error).slice(0, 200));
  return arr[0].results || [];
}
const sleep = (ms) => { const t = Date.now(); while (Date.now() - t < ms); };

const STAGES = [
  { name: "童年", y0: 1995, y1: 2002 },
  { name: "小学", y0: 2003, y1: 2008 },
  { name: "初中", y0: 2009, y1: 2011 },
  { name: "高中", y0: 2012, y1: 2014 },
  { name: "大学", y0: 2015, y1: 2018 },
  { name: "毕业—2019", y0: 2019, y1: 2019 },
  { name: "2020—2022", y0: 2020, y1: 2022 },
  { name: "2023至今", y0: 2023, y1: 2026 }
];
const DIMS = [
  { key: "music", cn: "听歌/音乐", like: "(content LIKE '%听歌%' OR content LIKE '%耳机%' OR content LIKE '%MP3%' OR content LIKE '%周杰伦%' OR content LIKE '%磁带%' OR content LIKE '%演唱会%' OR content LIKE '%网易云%' OR content LIKE '%QQ音乐%')" },
  { key: "love", cn: "恋爱/性", like: "(content LIKE '%暗恋%' OR content LIKE '%女朋友%' OR content LIKE '%恋爱%' OR content LIKE '%分手%' OR content LIKE '%表白%' OR content LIKE '%开房%')" },
  { key: "study", cn: "学习/升学", like: "(content LIKE '%高考%' OR content LIKE '%中考%' OR content LIKE '%艺考%' OR content LIKE '%成绩%' OR content LIKE '%录取%' OR content LIKE '%考研%')" },
  { key: "hobby", cn: "爱好/运动", like: "(content LIKE '%竹笛%' OR content LIKE '%篮球%' OR content LIKE '%足球%' OR content LIKE '%游泳%' OR content LIKE '%游戏%' OR content LIKE '%健身%' OR content LIKE '%跑步%')" },
  { key: "friend", cn: "朋友/人际", like: "(content LIKE '%室友%' OR content LIKE '%同学%' OR content LIKE '%兄弟%' OR content LIKE '%聚会%' OR content LIKE '%喝酒%')" },
  { key: "family", cn: "家庭/亲人", like: "(content LIKE '%爷爷%' OR content LIKE '%奶奶%' OR content LIKE '%姥姥%' OR content LIKE '%姥爷%' OR content LIKE '%姐姐%' OR content LIKE '%弟弟%')" },
  { key: "money", cn: "钱/工作", like: "(content LIKE '%工资%' OR content LIKE '%房租%' OR content LIKE '%辞职%' OR content LIKE '%创业%' OR content LIKE '%买房%' OR content LIKE '%攒钱%')" },
  { key: "travel", cn: "旅行/移动", like: "(content LIKE '%旅游%' OR content LIKE '%火车%' OR content LIKE '%飞机%' OR content LIKE '%海南%' OR content LIKE '%青岛%' OR content LIKE '%北京%')" }
];

// 1) 事件：按年计数
const evRows = q("SELECT substr(date,1,4) AS y, COUNT(*) AS n FROM lifeos_event WHERE COALESCE(deleted_at,'')='' GROUP BY y");
sleep(500);
// 2) 微信：按年计数（occurred_at 缺失回退 updated）
const wxRows = q("SELECT substr(COALESCE(occurred_at, updated),1,4) AS y, COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')='' AND category='微信' GROUP BY y");
sleep(500);
// 3) 账单：按年计数
const blRows = q("SELECT substr(COALESCE(occurred_at, updated),1,4) AS y, COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')='' AND category='账单' GROUP BY y");
sleep(500);
// 4) 回忆录派生层：维度×文档数（一次 CASE 全出）
const dimSql = "SELECT " + DIMS.map((d) => `SUM(CASE WHEN ${d.like} THEN 1 ELSE 0 END) AS ${d.key}`).join(", ") +
  ", COUNT(*) AS total FROM documents WHERE COALESCE(deleted_at,'')='' AND category='回忆录'";
const dimRow = q(dimSql)[0];
sleep(500);
// 5) L0 原文：时期关键词提及密度（一次 CASE 全出）
const L0K = ["童年", "小学", "初中", "高中", "艺考", "大学", "毕业", "工作", "买房", "结婚", "竹笛", "听歌", "演唱会", "2020", "2021", "2022", "2023", "2024", "2025"];
const l0Sql = "SELECT " + L0K.map((k) => `SUM(CASE WHEN content LIKE '%${k}%' THEN 1 ELSE 0 END) AS "${k}"`).join(", ") +
  " FROM documents WHERE COALESCE(deleted_at,'')='' AND batch_id='memoir_l0_20261121'";
const l0Row = q(l0Sql)[0];

const byYear = (rows) => { const m = {}; for (const r of rows) if (r.y) m[r.y] = Number(r.n); return m; };
const evY = byYear(evRows), wxY = byYear(wxRows), blY = byYear(blRows);
const sumRange = (m, a, b) => { let s = 0; for (let y = a; y <= b; y++) s += m[String(y)] || 0; return s; };

const out = { day: "2026-11-21", stages: [], memoir_dim_docs: dimRow, l0_mentions: l0Row };
for (const s of STAGES) {
  const cell = {
    stage: s.name, y0: s.y0, y1: s.y1,
    events: sumRange(evY, s.y0, s.y1),
    wechat_docs: sumRange(wxY, s.y0, s.y1),
    bill_docs: sumRange(blY, s.y0, s.y1)
  };
  out.stages.push(cell);
  console.log(s.name, "事件", cell.events, "微信", cell.wechat_docs, "账单", cell.bill_docs);
}
console.log("回忆录维度:", JSON.stringify(dimRow));
console.log("L0 提及:", JSON.stringify(l0Row));
fs.writeFileSync("C:/Users/13071/WorkBuddy AI/2026-11-21-13-56-25/archive_coverage_20261121.json", JSON.stringify(out, null, 2));
console.log("written");
