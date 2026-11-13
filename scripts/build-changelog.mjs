// LifeOS · 升级记录构建：把 docs/CHANGELOG.md 变成 App 里读到的同一份内容
//
// 为什么要构建而不是让 App 自己写一份：
//   他要求「手册里有一个板块就是历次升级变动」。文案一旦有两份，很快就会互相打脸。
//   做法与 build-manual.mjs 一致：Markdown 是唯一权威，App 读的是它构建出来的产物，
//   带源文件指纹；改了 md 忘了构建，manual-check 会报错（已并入 npm test）。
//
// 用法：node scripts/build-changelog.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const SRC = path.join(ROOT, "docs/CHANGELOG.md");
const OUT = path.join(ROOT, "src/changelog-content.js");

const md = fs.readFileSync(SRC, "utf8");

// 顶层说明（第一个 "## " 之前）当作导语
const lines = md.split(/\r?\n/);
const intro = [];
const days = [];
let cur = null;
let item = null;

const flushItem = () => {
  if (item && cur) cur.items.push(item);
  item = null;
};
const flushDay = () => {
  flushItem();
  if (cur && cur.items.length) days.push(cur);
  cur = null;
};

for (const raw of lines) {
  const line = raw.replace(/\r$/, "");
  const h2 = line.match(/^##\s+(.+?)\s*$/);
  if (h2) {
    flushDay();
    const head = h2[1];
    const date = (head.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || "";
    const note = (head.match(/[（(]([^）)]*)[)）]/) || [])[1] || "";
    if (!date) {                 // 不是日期标题（例如"还没做"）→ 当作一天，date 留空
      cur = { date: "", note: head, items: [] };
    } else {
      cur = { date, note, items: [] };
    }
    continue;
  }
  if (/^#\s/.test(line)) continue;
  if (/^---\s*$/.test(line)) continue;

  const m = line.match(/^-\s+\*\*(.+?)\*\*\s*(.*)$/);
  if (m) {
    flushItem();
    const tag = (m[1].match(/^(界面|数据|架构|修复|事故与加固|事故)\s*·\s*(.+)$/) || [])[1] || "改动";
    const title = (m[1].match(/^(?:界面|数据|架构|修复|事故与加固|事故)\s*·\s*(.+)$/) || [])[1] || m[1];
    item = { kind: tag, title, body: m[2] ? m[2].trim() + "\n" : "" };
    if (!cur) cur = { date: "", note: "补充", items: [] };
    continue;
  }
  if (item) { item.body += line + "\n"; continue; }
  if (!cur) intro.push(line);
}
flushDay();

const payload = {
  kind: "lifeos-changelog",
  updated: (days[0] && days[0].date) || "",
  source: "docs/CHANGELOG.md",
  source_sha256: crypto.createHash("sha256").update(md, "utf8").digest("hex"),
  built_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  intro: intro.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
  days: days.map((d) => ({
    date: d.date, note: d.note,
    items: d.items.map((i) => ({
      kind: i.kind, title: i.title,
      body: i.body.replace(/\n{3,}/g, "\n\n").trim()
    }))
  }))
};

const total = payload.days.reduce((n, d) => n + d.items.length, 0);
const out =
  "// 由 scripts/build-changelog.mjs 从 docs/CHANGELOG.md 构建，不要手工编辑这个文件。\n" +
  "// 改了记录请改 Markdown，然后重新构建（npm run changelog）；manual-check 会核对指纹。\n" +
  "export const CHANGELOG = " + JSON.stringify(payload) + ";\n";
fs.writeFileSync(OUT, out, "utf8");
console.log("changelog 构建完成：" + payload.days.length + " 天 / " + total + " 条 · 源指纹 " +
  payload.source_sha256.slice(0, 12) + " · 最新 " + payload.updated);
