// 把手册正文同步到云端（App 的「怎么用」读的就是库里这一份）
//
// 为什么单独要一个脚本：手册有三个地方——docs/manual/*.md（权威）、src/manual-content.js
// （随页面下发的副本，build-manual 生成）、云端 documents 里 category='manual' 那一篇（App 优先读的）。
// 前两个由 npm run manual 管，第三个必须有人推，否则代码改了、App 里还念旧文案。
//
// 用法：
//   node scripts/push_manual.mjs            # 自动找库里那一篇的 path 并覆盖
//   node scripts/push_manual.mjs --path 系统与AI/使用手册.md
//
// 额度影响：1 次文档读（取现有 path）+ 1 次 upsert。
// 走 /api/upload，sha256 相同会直接跳过，所以重复跑不会白烧额度。
import fs from "node:fs";
import path from "node:path";
import { readToken, authHeaders } from "./_token.mjs";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const SRC_MD = path.join(ROOT, "docs/manual/LifeOS_用户操作手册.md");
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
const pathArg = process.argv.indexOf("--path");
const FIXED_PATH = pathArg > 0 ? process.argv[pathArg + 1] : "";

const body = fs.readFileSync(SRC_MD, "utf8");
const version = (body.match(/手册版本：\s*(\S+)/) || [])[1] || "unknown";

async function get(u) {
  const r = await fetch(BASE + u, { headers: H });
  const t = await r.text();
  try { return { status: r.status, json: JSON.parse(t) }; }
  catch { return { status: r.status, text: t.slice(0, 200) }; }
}

let target = FIXED_PATH;
if (!target) {
  const g = await get("/api/kit/guide");
  if (g.status === 200 && g.json && g.json.guide) {
    const d = await get("/api/kit/doc?id=" + encodeURIComponent(g.json.guide.doc_id || ""));
    target = (d.json && d.json.doc && d.json.doc.path) || "";
  }
  if (!target) {
    // 读不到（今天就是这样：D1 当日读额度用尽）也不瞎猜路径，避免造出第二份手册
    console.log("拿不到云端那一篇的路径，先不推。错误：", JSON.stringify(g.json || g.text || g.status).slice(0, 200));
    console.log("等额度恢复后重跑，或者手动指定：node scripts/push_manual.mjs --path 系统与AI/使用手册.md");
    process.exit(1);
  }
}

const up = await fetch(BASE + "/api/upload", {
  method: "POST", headers: H,
  body: JSON.stringify({
    path: target, category: "manual", source: "docs/manual/LifeOS_用户操作手册.md",
    time_range: version, content: body
  })
});
const res = await up.text();
console.log("上传结果", up.status, res.slice(0, 300));
console.log("验证：跑 node scripts/manual-check.mjs，或看 App 的「怎么用」是否已变成", version);
