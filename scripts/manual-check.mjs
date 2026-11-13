// LifeOS · 手册一致性检查（并入 npm test，功能改了忘了更手册会直接失败）
//
// 检查四件事：
//   1. Markdown 与 App 读取的内容是否同一份（正文指纹必须相等，否则提示重新构建）；
//   2. 手册里写到的接口路径是否真的存在于代码路由里（防止"写了但点不到"）；
//   3. 《功能状态清单》的状态取值是否合法、是否填了验证日期；
//   4. 清单声明的手册版本是否与实际手册一致。
// 只读检查，不改任何文件。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const MD = path.join(ROOT, "docs/manual/LifeOS_用户操作手册.md");
const STATE = path.join(ROOT, "docs/manual/LifeOS_功能状态清单.md");
const GEN = path.join(ROOT, "src/manual-content.js");
const INDEX = path.join(ROOT, "src/index.js");

const ALLOWED_STATUS = ["已实现", "部分实现", "待验收", "未实现", "规划中"];
const fails = [];
const ok = [];

if (!fs.existsSync(MD)) fails.push("缺手册文件：" + MD);
if (!fs.existsSync(STATE)) fails.push("缺功能状态清单：" + STATE);
if (!fs.existsSync(GEN)) fails.push("App 读取的手册内容未生成，请跑 node scripts/build-manual.mjs");

const md = fs.existsSync(MD) ? fs.readFileSync(MD, "utf8") : "";
const gen = fs.existsSync(GEN) ? fs.readFileSync(GEN, "utf8") : "";
const state = fs.existsSync(STATE) ? fs.readFileSync(STATE, "utf8") : "";
const code = fs.readFileSync(INDEX, "utf8");

// 1. 同一份内容
if (gen) {
  const now = crypto.createHash("sha256").update(md, "utf8").digest("hex");
  const embedded = (gen.match(/"source_sha256":"([0-9a-f]{64})"/) || [])[1];
  if (!embedded) fails.push("App 内容文件里找不到正文指纹，无法判断是否与 Markdown 同源");
  else if (embedded !== now) fails.push("Markdown 已改动但 App 内容未重建（期望 " + embedded.slice(0, 12) + "，实际 " + now.slice(0, 12) + "）：跑 node scripts/build-manual.mjs");
  else ok.push("手册 Markdown 与 App 内容同源（指纹一致）");
}

// 2. 手册里提到的接口必须真的存在
const routes = new Set();
for (const m of code.matchAll(/path === "(\/[^"]+)"/g)) routes.add(m[1]);
for (const m of code.matchAll(/path\.startsWith\("(\/[^"]+)"\)/g)) routes.add(m[1] + "*");
const mentioned = new Set();
for (const m of md.matchAll(/`(\/(?:m\/)?api\/[a-z0-9\/-]+)/gi)) mentioned.add(m[1]);
for (const p of mentioned) {
  const direct = routes.has(p);
  const prefix = [...routes].some((r) => r.endsWith("*") && p.startsWith(r.slice(0, -1)));
  if (!direct && !prefix) fails.push("手册写到 " + p + "，但代码路由里没有这个接口");
}
if (mentioned.size) ok.push("手册提到的 " + mentioned.size + " 个接口都在代码路由里找到");

// 3. 功能状态清单：状态取值合法 + 有验证日期
const rows = state.split(/\r?\n/).filter((l) => /^\s*\|/.test(l) && !/^\s*\|[-\s:|]+\|?\s*$/.test(l));
let counted = 0;
for (const r of rows) {
  const cells = r.split("|").map((c) => c.trim()).filter(Boolean);
  if (cells.length < 6) continue;
  if (/^功能名称$/.test(cells[0])) continue;
  counted++;
  const status = cells[1];
  const date = cells[cells.length - 1];
  if (!ALLOWED_STATUS.some((s) => status.startsWith(s))) fails.push("清单里「" + cells[0] + "」的状态「" + status + "」不在允许取值中");
  if (!/\d{4}-\d{2}-\d{2}/.test(date)) fails.push("清单里「" + cells[0] + "」没填最近验证时间");
  if (/已实现/.test(status) && !/生产|测试|代码|报告|接口|日志/.test(cells[2])) fails.push("清单里「" + cells[0] + "」标了已实现，但验证依据太弱（不能只凭主观判断）");
}
if (counted >= 20) ok.push("功能状态清单 " + counted + " 项，状态取值与验证时间合规");
else if (counted > 0) fails.push("功能状态清单只有 " + counted + " 项，少于任务要求的覆盖面（≥20 项）");

// 4. 清单声明的手册版本必须与实际一致
const claimed = (state.match(/手册版本：\s*(\S+)/) || [])[1];
const actual = (md.match(/手册版本：\s*(\S+)/) || [])[1];
if (claimed && claimed !== actual) fails.push("功能状态清单写的版本是 " + claimed + "，手册实际是 " + actual);
else if (claimed) ok.push("清单与手册版本一致（" + claimed + "）");

// 3.5 升级记录同源检查：改了 docs/CHANGELOG.md 忘了构建，App 里就会讲旧故事
const CL_MD = path.join(ROOT, "docs/CHANGELOG.md");
const CL_JS = path.join(ROOT, "src/changelog-content.js");
if (fs.existsSync(CL_MD) && fs.existsSync(CL_JS)) {
  const clMd = fs.readFileSync(CL_MD, "utf8");
  const clGen = fs.readFileSync(CL_JS, "utf8");
  const clNow = crypto.createHash("sha256").update(clMd, "utf8").digest("hex");
  const clEmbedded = (clGen.match(/"source_sha256":"([0-9a-f]{64})"/) || [])[1];
  if (!clEmbedded) fails.push("升级记录内容文件里没有源指纹：跑 node scripts/build-changelog.mjs");
  else if (clEmbedded !== clNow) fails.push("docs/CHANGELOG.md 已改动但 App 里的升级记录未重建（期望 " + clEmbedded.slice(0, 12) + "，实际 " + clNow.slice(0, 12) + "）：跑 npm run changelog");
  else {
    const days = (clGen.match(/"date":"\d{4}-\d{2}-\d{2}"/g) || []).length;
    if (days < 1) fails.push("升级记录没解析出任何一天，构建脚本可能坏了");
    else ok.push("升级记录 Markdown 与 App 内容同源（" + days + " 天）");
  }
} else if (!fs.existsSync(CL_JS)) {
  fails.push("缺少 src/changelog-content.js（先跑 npm run changelog）");
}

console.log("manual-check：");
ok.forEach((s) => console.log("  ok - " + s));
fails.forEach((s) => console.log("  FAIL - " + s));
if (fails.length) { console.log("手册一致性检查未通过：" + fails.length + " 项"); process.exitCode = 1; }
else console.log("手册一致性检查通过（" + ok.length + " 项）");
