// LifeOS · 手册构建：把 docs/manual 的 Markdown 变成 App 读取的同一份内容
//
// 为什么要有这一步：任务要求"App 页面读取同一套手册内容，不维护另一套独立副本"。
// 权威来源只有 Markdown 文件；App 里看到的文字是它构建出来的，带正文指纹与版本时间。
// Markdown 改了但忘了重新构建，manual-check 会直接报错，不会让 App 悄悄展示过期文案。
//
// 用法：node scripts/build-manual.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const SRC = path.join(ROOT, "docs/manual/LifeOS_用户操作手册.md");
const OUT = path.join(ROOT, "src/manual-content.js");

const md = fs.readFileSync(SRC, "utf8");
const head = md.split(/\r?\n/).slice(0, 6).join("\n");
const versionLine = (head.match(/手册版本：\s*(\S+)/) || [])[1] || "unknown";
const updatedLine = (head.match(/更新时间：\s*([0-9-]+)/) || [])[1] || "unknown";

// 章节：以 "## " 为界；第一章之前的引言单独作为 preface
const lines = md.split(/\r?\n/);
const chapters = [];
let cur = { key: "preface", title: "说明", body: [] };
for (const line of lines) {
  const m = line.match(/^##\s+(.+?)\s*$/);
  if (m) {
    if (cur.body.join("\n").trim()) chapters.push(cur);
    const title = m[1].trim();
    const num = (title.match(/第([一二三四五六七八九十]+)章/) || [])[1] || "";
    cur = { key: num ? "ch" + "一二三四五六七八九十".indexOf(num) : title.slice(0, 8), title, body: [] };
    continue;
  }
  if (/^# \s*/.test(line)) continue;                    // 文件主标题不进正文
  cur.body.push(line);
}
if (cur.body.join("\n").trim()) chapters.push(cur);

const payload = {
  kind: "lifeos-user-manual",
  version: versionLine,
  updated: updatedLine,
  source: "docs/manual/LifeOS_用户操作手册.md",
  source_sha256: crypto.createHash("sha256").update(md, "utf8").digest("hex"),
  built_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  chapters: chapters.map((c) => ({
    key: c.key, title: c.title,
    words: c.body.join("\n").replace(/\s/g, "").length,
    body: c.body.join("\n").replace(/\n{3,}/g, "\n\n").trim()
  }))
};

const js = "// 本文件由 scripts/build-manual.mjs 自动生成，请勿手改。\n" +
  "// 权威来源：docs/manual/LifeOS_用户操作手册.md（改文案请改那个文件，然后重新构建）\n" +
  "export const MANUAL = " + JSON.stringify(payload) + ";\n" +
  "export const MANUAL_SOURCE_SHA256 = MANUAL.source_sha256;\n" +
  // 原文整份（Markdown）：手机端「没密钥 / 云端读不到」时的兜底直接用它，
  // 不再在 mobile-page.js 里另写一套精简文案——两套说法迟早对不上（2026-12-01）。
  "export const MANUAL_MD = " + JSON.stringify(md) + ";\n";
fs.writeFileSync(OUT, js, "utf8");
console.log("手册构建完成：", payload.chapters.length, "章，版本", payload.version, "更新于", payload.updated,
  "，正文指纹", payload.source_sha256.slice(0, 12), "→", OUT);
console.log(payload.chapters.map((c) => "  " + c.key.padEnd(9) + c.title + "（" + c.words + " 字）").join("\n"));
