// 生产 D1 真实 schema ↔ migrations/0002..0025 声明的 schema 差异比对。
//
// 为什么需要它（2026-11-05 审计）：
//   生产 D1 里**根本没有 d1_migrations 表**——`wrangler d1 migrations apply` 从未跑过，
//   生产 schema 是手工用 d1 execute 建起来的。所以「哪些迁移已应用」在 D1 侧无从查起，
//   只能拿真实 schema 去和迁移文件声明的东西对。
//   这也意味着：直接把补建脚本抄成 0026 并不能让两边对齐，反而会在将来
//   第一次跑 migrations apply 时把 0002..0025 全部重放——其中 43 条
//   ALTER TABLE ADD COLUMN 会因为列已存在而失败并中断（SQLite 没有 ADD COLUMN IF NOT EXISTS）。
//
// 用法：node scripts/schema_diff.mjs
// 只读：只跑 SELECT sqlite_master，不写生产库。
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function d1(sql) {
  // 必须用 --command，不能用 --file：--file 的 --json 只回执行统计
  // （{"Total queries executed":1,"Rows read":1,…}），拿不到真正的结果行。
  // 而 --command 在 Windows + shell:true 下会被按空格拆成位置参数，
  // 所以这里自己拼命令行并把 SQL 整体加双引号（SQL 内不含双引号）。
  const q = String(sql).replace(/\s+/g, " ").trim();
  if (q.includes('"')) throw new Error("SQL 里不能含双引号，否则命令行拼接会断");
  const cmd =
    'npx wrangler d1 execute lifeos-v2 --remote -c wrangler.production.jsonc --json --command "' +
    (q.endsWith(";") ? q : q + ";") + '"';
  const out = execSync(cmd, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const arr = JSON.parse(out.slice(out.indexOf("[")));
  return arr[0].results || [];
}

// 从 CREATE TABLE 语句里抽列名（跳过约束行）
function colsOf(createSql) {
  const m = String(createSql).match(/\(([\s\S]*)\)\s*(?:STRICT\s*)?;?\s*$/);
  if (!m) return [];
  const cols = [];
  for (const raw of m[1].split(/\n/)) {
    const line = raw.trim().replace(/,$/, "");
    if (!line) continue;
    if (/^(PRIMARY KEY|UNIQUE|FOREIGN KEY|CHECK|CONSTRAINT)\b/i.test(line)) continue;
    const cm = line.match(/^["`\[]?([A-Za-z_][A-Za-z0-9_]*)["`\]]?\s+/);
    if (cm) cols.push(cm[1]);
  }
  return cols;
}

const prod = d1("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name;");
const prodTables = new Map();
const prodOthers = [];
for (const r of prod) {
  if (r.type === "table" && !r.name.startsWith("sqlite_")) prodTables.set(r.name, colsOf(r.sql));
  else prodOthers.push(r.type + ":" + r.name);
}

// 解析迁移文件里声明的表与列
const migDir = path.join(ROOT, "migrations");
const declared = new Map();
const declaredOrder = [];
for (const f of fs.readdirSync(migDir).filter((x) => x.endsWith(".sql")).sort()) {
  const txt = fs.readFileSync(path.join(migDir, f), "utf8");
  const re = /CREATE\s+(?:TABLE|VIRTUAL\s+TABLE)\s+(?:IF\s+NOT\s+EXISTS\s+)?["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s*(\([\s\S]*?\))\s*;/gi;
  let m;
  while ((m = re.exec(txt))) {
    const name = m[1];
    const cols = colsOf("CREATE TABLE x " + m[2] + ";");
    if (!declared.has(name)) { declared.set(name, { cols, from: f }); declaredOrder.push(name); }
    else declared.get(name).cols.push(...cols.filter((c) => !declared.get(name).cols.includes(c)));
  }
  // ALTER TABLE ADD COLUMN 也算声明
  const are = /ALTER\s+TABLE\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?\s+ADD\s+(?:COLUMN\s+)?["`]?([A-Za-z_][A-Za-z0-9_]*)/gi;
  while ((m = are.exec(txt))) {
    if (!declared.has(m[1])) { declared.set(m[1], { cols: [], from: f }); declaredOrder.push(m[1]); }
    const d = declared.get(m[1]);
    if (!d.cols.includes(m[2])) d.cols.push(m[2]);
  }
}

console.log(`生产：${prodTables.size} 张表，${prodOthers.filter((x) => x.startsWith("index")).length} 个索引，${prodOthers.filter((x) => x.startsWith("view")).length} 个视图`);
console.log(`迁移文件声明：${declared.size} 张表（来自 ${fs.readdirSync(migDir).filter((x) => x.endsWith(".sql")).length} 个文件）\n`);

const missingTables = declaredOrder.filter((t) => !prodTables.has(t));
console.log(`【A】迁移声明了、但生产没有的表：${missingTables.length}`);
missingTables.forEach((t) => console.log(`    - ${t}  (来自 ${declared.get(t).from})`));

const extraTables = [...prodTables.keys()].filter((t) => !declared.has(t));
console.log(`\n【B】生产有、但迁移文件里查不到声明的表：${extraTables.length}`);
extraTables.forEach((t) => console.log(`    - ${t}  (${prodTables.get(t).length} 列)`));

let colGaps = 0;
console.log(`\n【C】两边都有的表，列级差异：`);
for (const [t, d] of declared) {
  if (!prodTables.has(t)) continue;
  const have = new Set(prodTables.get(t));
  const lack = d.cols.filter((c) => !have.has(c));
  if (lack.length) { colGaps += lack.length; console.log(`    - ${t}: 缺 ${lack.join(", ")}`); }
}
if (!colGaps) console.log("    （无）");
