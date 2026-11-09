// 把庄 / 团团本轮的多维报告发到云端 documents（并存、不覆盖旧分析报告）。
//
// 为什么单独写一个发布器：
//   /api/upload 用 path 的最后一段当 title，没法单独传标题。要让「新旧一眼能分」，
//   就得先把报告复制成带批次标识的新文件名，再用那个真实路径入库 —— 出处可回查，
//   旧的 庄_分析报告.md / 团团_分析报告.md 一篇都不动。
//
// 命名：<会话>_多维报告_<维度>_20261106.md
//   · 带「报告」二字 → 进提纯层（build_deck.mjs 的 weightOf 给 1.5，STREAM_SQL 也不排除）
//   · 带批次日期 → 以后补跑 21,268 行出新版本时不会撞名
//
// 用法（默认 DRY-RUN，不发任何请求）：
//   node scripts/publish_report_docs.mjs
//   node scripts/publish_report_docs.mjs --batch 1 --execute    # 2 份重大事件时间线
//   node scripts/publish_report_docs.mjs --batch 2 --execute    # 其余 24 份
//   node scripts/publish_report_docs.mjs --batch all --execute
//
// 本轮不入库（旧版 / 分片，等补跑 21,268 行时一并处理）：
//   统计概览、时间线骨架_代码版、金钱与物件、我的表达、金钱与物件_part02
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { readToken, authHeaders } from "./_token.mjs";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const PUB = path.join(ROOT, "reports", "发布");
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const SKIP_DIMS = new Set(["统计概览", "时间线骨架_代码版", "金钱与物件", "我的表达"]);

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf("--" + name);
  if (i >= 0) return String(argv[i + 1] || dflt);
  const inline = argv.find((a) => a.startsWith("--" + name + "="));
  return inline ? inline.split("=")[1] : dflt;
};
// 默认 20261106 批次；补跑批次用 --src reports/补跑 --stamp 20261109，并存不覆盖。
const STAMP = opt("stamp", "20261106");
const SRC_REL = opt("src", "reports");
const EXEC = argv.includes("--execute");
const bi = argv.indexOf("--batch");
const BATCH = bi >= 0 ? String(argv[bi + 1] || "all") : "all";
if (!["1", "2", "all"].includes(BATCH)) { console.error("--batch 只能是 1 / 2 / all"); process.exit(1); }

const items = [];
for (const who of ["庄", "团团"]) {
  const dimDir = path.join(ROOT, SRC_REL, who);
  for (const f of fs.readdirSync(dimDir).filter((x) => x.endsWith(".md")).sort()) {
    const m = f.match(/^(庄|团团)_(.+?)(_part\d+)?_v1\.md$/);
    if (!m || m[3]) continue;                       // 分片不入
    if (SKIP_DIMS.has(m[2])) continue;               // 本轮未重跑的纯代码维度
    items.push({
      who, src: path.join(dimDir, f), dim: m[2],
      batch: /重大事件时间线/.test(m[2]) ? 1 : 2,
      name: `${who}_多维报告_${m[2]}_${STAMP}.md`
    });
  }
  const sexDir = path.join(ROOT, "reports", "qwen", who, "性专用");
  if (SRC_REL === "reports" && fs.existsSync(sexDir)) {
    for (const f of fs.readdirSync(sexDir).filter((x) => x.endsWith(".md")).sort()) {
      const m = f.match(/^(庄|团团)_性_(分析|条目)\.md$/);
      if (!m) continue;
      items.push({
        who, src: path.join(sexDir, f), dim: `性·${m[2]}`,
        batch: 2,
        name: `${who}_多维报告_性_${m[2] === "分析" ? "成文" : "条目"}_${STAMP}.md`
      });
    }
  }
}

const picked = items.filter((x) => BATCH === "all" || String(x.batch) === BATCH);
const totalBytes = picked.reduce((s, x) => s + fs.statSync(x.src).size, 0);
console.log(`清单 ${items.length} 份｜本批 ${picked.length} 份｜${(totalBytes / 1024).toFixed(0)} KB｜模式 ${EXEC ? "EXECUTE" : "DRY-RUN"}`);
for (const x of picked) console.log(`  #${x.batch} ${x.name}  ← ${path.relative(ROOT, x.src).replace(/\\/g, "/")}`);
if (!EXEC) { console.log("\n未发任何请求。确认无误后加 --execute。"); process.exit(0); }

const H = authHeaders(readToken());
const logPath = path.join(PUB, "_发布日志.jsonl");
fs.mkdirSync(PUB, { recursive: true });
let ok = 0, skipped = 0, failed = 0;

for (const x of picked) {
  const destDir = path.join(PUB, x.who);
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, x.name);
  fs.copyFileSync(x.src, dest);                      // 内容一字不改，只换文件名
  const buf = fs.readFileSync(dest);
  const content = buf.toString("utf8");
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  const payload = {
    path: dest.replace(/\\/g, "/"),
    category: "微信",
    source: `庄团团多维报告_${STAMP}`,
    time_range: x.who === "庄" ? "2021-11~2025-12" : "2024-11~2026-10",
    content, sha256
  };
  let res, body;
  try {
    res = await fetch(BASE + "/api/upload", { method: "POST", headers: H, body: JSON.stringify(payload) });
    body = await res.json();
  } catch (e) {
    body = { ok: false, error: "network", detail: String(e) };
  }
  const state = body.ok && body.skipped ? "skipped" : body.ok ? "ok" : "failed";
  if (state === "ok") ok++; else if (state === "skipped") skipped++; else failed++;
  fs.appendFileSync(logPath, JSON.stringify({
    at: new Date().toISOString(), batch: x.batch, name: x.name, bytes: buf.length, sha256,
    state, http: res && res.status, response: body
  }) + "\n");
  console.log(`  ${state.toUpperCase().padEnd(7)} ${x.name} ${(buf.length / 1024).toFixed(0)}KB ${body.error || ""}`);
  if (state === "failed") { console.error("本批中止：先查原因，别继续烧额度。详情见", logPath); break; }
}
console.log(`\n本批：新增 ${ok}／已存在跳过 ${skipped}／失败 ${failed}`);
if (failed) process.exit(1);
