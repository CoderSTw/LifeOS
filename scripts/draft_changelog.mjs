// 从 git 提交生成升级记录草稿（机器出料，人定口径）
//
// 为什么不是全自动：提交信息是写给改代码的人看的，不是写给 Owner 看的。
// 成熟做法（Linear / Raycast 的 changelog）也是"自动出草稿 + 人工定稿"。
// 这个脚本只做三件事：找出没写进记录的提交、猜一个分类、按天铺成草稿；
// 「对你有什么用」这句话必须人工改写，脚本永远不替你写完。
//
// 用法：
//   node scripts/draft_changelog.mjs              # 只看草稿，不动文件
//   node scripts/draft_changelog.mjs --append     # 写进 docs/CHANGELOG.md 顶部草稿区
//   node scripts/draft_changelog.mjs --days 3     # 只看最近 3 天
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const MD = path.join(ROOT, "docs/CHANGELOG.md");
const APPEND = process.argv.includes("--append");
const fromArg = process.argv.indexOf("--from");
const forceFrom = fromArg > 0 ? process.argv[fromArg + 1] : "";

const KIND_RULES = [
  ["修复", /(fix|修复|不再|避免|错|漏|重复|fail|typo|guard|防止)/i],
  ["界面", /(ui|界面|按钮|页面|弹窗|排版|mobile|文案|面板|入口)/i],
  ["数据", /(index|索引|search|检索|同步|导入|dedup|幂等|迁移|migration|数据)/i],
  ["架构", /(refactor|api|endpoint|worker|d1|kv|quota|额度|鉴权|路由|性能|cost|测试|test)/i]
];

function kindOf(text) {
  for (const [k, re] of KIND_RULES) if (re.test(text)) return k;
  return "架构";
}

// 已有记录里出现过的标题（用于跳过写过的）
const existing = fs.existsSync(MD) ? fs.readFileSync(MD, "utf8") : "";
// 默认起点 = 记录里已有的最新一天，只补这天之后的提交。
// 不加这个约束就会把两周前的提交又列一遍（第一版就是这么吵）。
const recordedDates = [...existing.matchAll(/^##\s+(\d{4}-\d{2}-\d{2})/gm)].map((m) => m[1]);
const lastRecorded = forceFrom || (recordedDates.length ? recordedDates.sort().pop() : "");
const seenTitles = new Set(
  [...existing.matchAll(/^-\s+\*\*[^*]*?·\s*(.+?)\*\*/gm)].map((m) => m[1].trim())
);

const since = lastRecorded ? `"{lastRecorded} 00:00:00"` .replace(/"/g, "") : "14 days ago";
let log = "";
try {
  log = execFileSync("git", [
    "log", `--since=${since}`, "--date=short",
    "--date=format-local:%Y-%m-%d", "--pretty=%ad\t%s"
  ], { cwd: ROOT, encoding: "utf8", env: { ...process.env, TZ: "Asia/Shanghai" } });
} catch (e) {
  console.error("读 git 日志失败：", String(e).slice(0, 160));
  process.exit(1);
}

const byDay = new Map();
let skipped = 0;
for (const line of log.split("\n")) {
  if (!line.trim()) continue;
  const [date, subject] = line.split("\t");
  if (!date || !subject) continue;
  // 已经记过的那一天不再生成草稿（当天的内容以人工写的为准），只补记录之后的日子
  if (lastRecorded && date <= lastRecorded) continue;
  if (subject.startsWith("Merge") || /^wip/i.test(subject)) continue;
  const first = subject.split("：")[0].split(":")[0].trim();
  const titleGuess = subject
    .replace(/^(add|fix|refactor|feat|chore|docs|test|scope)\b[:\s]*/i, "")
    .replace(/\s+/g, " ")
    .trim();
  // 同一条改动可能被拆成多个提交；标题重复就不再添
  const key = (first + "|" + titleGuess).toLowerCase();
  if (seenTitles.has(titleGuess) || seenTitles.has(first)) { skipped++; continue; }
  seenTitles.add(titleGuess);
  if (!byDay.has(date)) byDay.set(date, []);
  byDay.get(date).push({ kind: kindOf(subject), title: titleGuess, subject });
}

const days = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
if (!days.length) {
  console.log(`没有需要补的提交：记录已覆盖到 ${lastRecorded || "(空)"}，之后没有新提交。` +
    `（要强制重看某天起，加 --from 2026-11-05）`);
  process.exit(0);
}

const blocks = days.map(([date, items]) => [
  `## ${date}`,
  ``,
  ...items.map((it) => `- **${it.kind} · ${it.title}**\n  待润色（机器草稿，来自提交 "${it.subject.slice(0, 60)}"）：这条对你有什么用？`)
].join("\n")).join("\n\n");

console.log(`草稿：${days.length} 天 / ${days.reduce((n, d) => n + d[1].length, 0)} 条` +
  (skipped ? `（跳过已在记录里的 ${skipped} 条）` : "") + "\n\n" + blocks);

if (APPEND) {
  const MARK = "<!-- 下面的草稿由 git 提交生成，改成人话后删掉本行标记 -->";
  let doc = existing || "# LifeOS 升级记录\n";
  const at = doc.indexOf("\n---\n");
  const insertAt = at >= 0 ? at + 5 : doc.length;
  const body = (doc.includes(MARK) ? doc.replace(MARK, "").trim() : doc);
  const head = body.slice(0, insertAt).trimEnd();
  const tail = body.slice(insertAt);
  doc = head + "\n\n" + MARK + "\n\n" + blocks + "\n" + tail;
  fs.writeFileSync(MD, doc, "utf8");
  console.log("\n已写入 docs/CHANGELOG.md 的草稿区。改成人话后记得 npm run changelog。");
}
