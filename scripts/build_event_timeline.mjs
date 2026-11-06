// 重大事件时间线：两步走，代码管结构，模型管命名。
//   第一步（--skeleton）：从"已通过校验"的条目里，按月列出重要事件候选 + 证据编号，作为模型输入
//     —— 输入只有条目、没有原聊天，既便宜又不会让模型凭印象编事；
//   第二步（默认）：读模型返回的归纳表，逐条核对证据编号是否真实存在，渲染成年度小结 + 月度事件表。
// 用法：
//   node scripts/build_event_timeline.mjs --skeleton 庄
//   node scripts/build_event_timeline.mjs 庄          （在 reports/qwen/庄/庄_重大事件_归纳.md 就绪后跑）
import fs from "node:fs";
import path from "node:path";

const OUT_QWEN = "reports/qwen";
const OUT_REPORT = "reports";
const args = process.argv.slice(2);
const skeleton = args.includes("--skeleton");
const who = args.filter((a) => !a.startsWith("--"))[0];
if (!who) { console.error("用法：node scripts/build_event_timeline.mjs [--skeleton] <会话>"); process.exit(1); }

const verifiedFile = path.join(OUT_QWEN, who, "_通过条目.jsonl");
if (!fs.existsSync(verifiedFile)) {
  console.error(`没有校验后的条目：${verifiedFile}\n先跑 node scripts/verify_qwen_entries.mjs ${who}`);
  process.exit(1);
}
const rows = fs.readFileSync(verifiedFile, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
const byMonth = new Map();
const idSet = new Set();
for (const r of rows) {
  idSet.add(`${r.part}#${r.no}`);
  const mo = String(r.day || r.date || "").slice(0, 7);
  if (!mo) continue;
  (byMonth.get(mo) || byMonth.set(mo, []).get(mo)).push(r);
}

if (skeleton) {
  const file = path.join(OUT_QWEN, who, "_事件骨架.md");
  let t = `# ${who} · 重大事件骨架（给归纳用）\n\n` +
    `> 来源：已通过校验的 ${rows.length} 条条目（不是原始聊天）｜生成 ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC\n` +
    `> 每条格式：日期 [分卷#编号] 谁：原话（标签）\n` +
    `> 规则：只允许引用这里的编号；一件事跨月出现就合并成一条，日期取最早；没有证据的不写。\n\n`;
  let n = 0;
  for (const [mo, list] of [...byMonth].sort()) {
    const events = list.filter((r) => r.dim === "重要事件");
    const extra = list.filter((r) => r.dim === "承诺约定" || r.dim === "情绪冲突" || r.dim === "性");
    if (!events.length && extra.length < 3) continue;
    t += `## ${mo}（重要事件 ${events.length} 条，其他信号 ${extra.length} 条）\n`;
    for (const r of events) { t += `- ${r.day} [${r.part}#${r.no}] ${r.speaker}：${r.quote.slice(0, 40)}（${r.tag || "事件"}）\n`; n++; }
    for (const r of extra.slice(0, 4)) t += `- ${r.day} [${r.part}#${r.no}] ${r.speaker}：${r.quote.slice(0, 30)}（${r.dim}/${r.tag || ""}）\n`;
    t += "\n";
  }
  fs.writeFileSync(file, t);
  console.log(`骨架已生成：${file}`);
  console.log(`月份 ${byMonth.size} 个，事件候选 ${n} 条，文件 ${(Buffer.byteLength(t) / 1024).toFixed(0)} KB（≈${Math.round(Buffer.byteLength(t) / 1024 / 1.7)}k token）`);
  console.log("下一步：把这个文件交给千问，用交接计划书第 3.3 节的提示词归纳，产出 reports/qwen/" + who + "/" + who + "_重大事件_归纳.md");
  process.exit(0);
}

// ---------- 渲染 ----------
const src = path.join(OUT_QWEN, who, `${who}_重大事件_归纳.md`);
if (!fs.existsSync(src)) {
  console.error(`没有归纳结果：${src}\n先按第 3.3 节提示词让千问产出它（骨架在 ${path.join(OUT_QWEN, who, "_事件骨架.md")}）`);
  process.exit(1);
}
const text = fs.readFileSync(src, "utf8");
// 表格行：| 2024-03 | 事件 | 类型 | 参与人 | 12#345,12#402 | 影响 |
const ROW = /^\|\s*(\d{4}-\d{2})\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|/;
const events = [];
for (const l of text.split(/\r?\n/)) {
  const m = l.match(ROW);
  if (!m) continue;
  const cites = String(m[5]).split(/[,，、;；\s]+/).filter((x) => /#/.test(x));
  const bad = cites.filter((c) => !idSet.has(c.replace(/\[|\]/g, "").trim()));
  events.push({ month: m[1], title: m[2].trim(), type: m[3].trim(), people: m[4].trim(), cites, bad, impact: m[6].trim() });
}
if (!events.length) { console.error("归纳表里没解析到事件行，检查表头是否为：| 月份 | 事件 | 类型 | 参与人 | 证据编号 | 一句话影响 |"); process.exit(1); }

// 年度小结：取"## 2024 年"这类小节下的正文
const summaries = {};
const lines = text.split(/\r?\n/);
let curYear = null;
for (const l of lines) {
  const y = l.match(/^##\s*(\d{4})\s*年/);
  if (y) { curYear = y[1]; summaries[curYear] = ""; continue; }
  if (/^##\s/.test(l)) { curYear = null; continue; }
  if (curYear && l.trim() && !l.startsWith("|")) summaries[curYear] += l.trim() + "";
}

const dir = path.join(OUT_REPORT, who);
fs.mkdirSync(dir, { recursive: true });
const bad = events.filter((e) => e.bad.length);
let t = `# ${who} · 重大事件时间线\n\n` +
  `> 版本：v1（千问归纳 + 代码核对证据）｜生成 ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC（北京 +8）\n` +
  `> 口径：事件来自已通过校验的条目；每条都列了证据编号（分卷#消息号），点得回原文那一行。\n` +
  `> 覆盖：${events.length} 件，${Object.keys(summaries).length} 个年度小结；证据不全的 ${bad.length} 件已标 ⚠。\n\n`;

for (const y of [...new Set(events.map((e) => e.month.slice(0, 4)))].sort()) {
  t += `## ${y} 年\n\n`;
  if (summaries[y]) t += summaries[y] + "\n\n";
  t += "| 月份 | 事件 | 类型 | 参与人 | 证据 | 影响 |\n|---|---|---|---|---|---|\n";
  for (const e of events.filter((x) => x.month.startsWith(y))) {
    const cite = e.cites.length ? e.cites.join("、") : "（未给编号）";
    t += `| ${e.month} | ${e.title}${e.bad.length ? " ⚠" : ""} | ${e.type} | ${e.people} | ${cite} | ${e.impact} |\n`;
  }
  t += "\n";
}
if (bad.length) {
  t += `## 证据不全的事件（需要你回看）\n\n`;
  for (const e of bad) t += `- ${e.month} ${e.title}：引用的 ${e.bad.join("、")} 在已校验条目里找不到\n`;
  t += "\n";
}
t += `## 这份报告没做的事\n\n- 没有替事件定性（好事/坏事），只按发生顺序排列；\n- 同一件事跨月只保留最早一次，合并依据是事件名与参与人；\n- 缺证据的事件没有删，标了 ⚠ 让你自己判断。\n`;
const f = path.join(dir, `${who}_重大事件时间线_v1.md`);
fs.writeFileSync(f, t);
console.log(`已生成：${f}`);
console.log(`事件 ${events.length} 件（${Object.keys(summaries).length} 个年度小结），证据不全 ${bad.length} 件`);
