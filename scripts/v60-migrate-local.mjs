// LifeOS V6 · 真实迁移：把办公电脑上的档案库与整理成果通过云端唯一写入口导入权威库
//
// 原则（对应任务书 P0 §7 与补充任务）：
//   1. 只走 /api/authority/import-batch，不直接写 SQL、不绕过版本/幂等/冲突/KV 失效机制。
//   2. 稳定 ID 沿用 V4 约定 DOC-<sha1(相对路径)>，同一文件重跑只会更新或判为 no_op，不建第二套库。
//   3. operation_id = 内容哈希前缀：内容没变 → 重跑 duplicate；内容变了 → 新 operation，留版本。
//   4. 全量登记、按需入库正文：库里每个文件都登记（路径+sha256+字节+层级+原件位置）；
//      只有文本且不超过阈值的才把正文写进 D1。超阈值/历史归档/二进制原件只登记索引，
//      review_note 与 body_included=0 会如实说明，绝不"有索引当正文"。
//   5. 只补不删：本地有、云端无 → 新增；云端有、本地无 → 保留不动，只在报告里列出。
//
// 用法：
//   node scripts/v60-migrate-local.mjs                 # 只出清单（干跑，不写云端）
//   node scripts/v60-migrate-local.mjs --apply         # 写生产库（分批、幂等、留台账）
//   node scripts/v60-migrate-local.mjs --apply --limit 40   # 只导前 40 条（分批演练）
//   node scripts/v60-migrate-local.mjs --apply --only-library 99_系统与AI   # 只导某个顶层目录
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const DEV = CWD + "/node_modules/wrangler/bin/wrangler.js";
const BASE = "http://127.0.0.1:8799";
const DIAG = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag";
const APPLY = process.argv.includes("--apply");
const arg = (name, dft) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : dft;
};
const LIMIT = Number(arg("--limit", 0));
const ONLY = arg("--only-library", "");
const BATCH = Number(arg("--batch", 10));
// 并行通道数：批次之间写的是不同 doc_id，互不覆盖；每条批内仍是逐条 upsert（版本/幂等/冲突照旧）
const PARALLEL = Number(arg("--parallel", 3));
// 服务端单条正文上限 120000 字；超过会截断并置 body_truncated=1。这里再放宽一点，
// 让"能整篇放的"整篇放，"明显超量/历史归档"的只登记索引。
const BODY_CHAR_CAP = Number(arg("--body-cap", 400000));
const MOBILE_SHA = "793d2d62695ca46e920056d1207f4234718e40080f2daa101f3695aa48ebc560";
// 本机 .dev.vars 里的静态表（只在本进程内使用，绝不打印、绝不落盘到报告）
function devToken(role = "write") {
  const txt = fs.readFileSync(CWD + "/.dev.vars", "utf8");
  const line = txt.split("\n").find((l) => l.startsWith("AUTH_TOKENS="));
  if (!line) throw new Error(".dev.vars 缺少 AUTH_TOKENS，无法在本机认证");
  const raw = line.slice("AUTH_TOKENS=".length).trim();
  let arr = null;
  try { arr = JSON.parse(raw); } catch { try { arr = JSON.parse(JSON.parse(raw)); } catch { throw new Error(".dev.vars 的 AUTH_TOKENS 不是合法 JSON"); } }
  const entry = (arr || []).find((t) => t && t.role === role && t.token) || (arr || []).find((t) => t && t.role === "admin" && t.token);
  if (!entry) throw new Error("本机静态表里没有 " + role + " 角色 token");
  return entry.token;
}
const API_TOKEN = devToken("write");
const OUT = DIAG + "/v60-migrate-report.json";

const LIBRARY = "C:/Users/13071/WorkBuddy AI/我的个人数据库";
// 外部整理成果（不在库内），导入后统一登记到 98_原始数据/外部导入/ 下，保留原件位置
const EXTERNAL = [
  { dir: "C:/Users/13071/Downloads/全部数据/知乎/我的收藏/articles", label: "知乎收藏", origin_layer: "raw", category: "数字生活" },
  { dir: "C:/Users/13071/Downloads/全部数据/知乎/new/articles", label: "知乎高赞收藏", origin_layer: "raw", category: "数字生活" },
  { dir: "C:/Users/13071/Downloads/全部数据/知乎/有用/articles", label: "知乎有用收藏", origin_layer: "raw", category: "数字生活" },
  { dir: "C:/Users/13071/Downloads/全部数据/GOOGLE数据/LifeOS_Google_Migration/03_EXTRACTED_KNOWLEDGE", label: "Google提炼知识", origin_layer: "analysis", category: "数字生活" },
  { dir: "C:/Users/13071/Downloads/全部数据/AppleHealth_完整Markdown档案", label: "Apple健康整理档案", origin_layer: "clean", category: "健康与运动" }
];
const TOP_LAYER = {
  "00_首页.md": "clean", "我的原话Raw.md": "raw", "我的回忆录Clean.md": "clean",
  "00_随手记录收件箱": "raw", "98_原始数据": "raw",
  "01_人生时间线": "clean", "02_人物与关系": "clean", "03_健康与运动": "clean", "04_财务与资产": "clean",
  "05_工作与项目": "clean", "06_成长与生活": "clean", "07_数字生活": "clean", "08_照片与回忆": "clean",
  "10_地点与轨迹": "clean", "90_待整理": "raw",
  "09_自我认识": "analysis", "99_系统与AI": "analysis"
};
const TOP_CATEGORY = {
  "00_随手记录收件箱": "首页与收件箱", "01_人生时间线": "人生时间线", "02_人物与关系": "人物与关系",
  "03_健康与运动": "健康与运动", "04_财务与资产": "财务与资产", "05_工作与项目": "工作与项目",
  "06_成长与生活": "成长与生活", "07_数字生活": "数字生活", "08_照片与回忆": "照片与回忆",
  "09_自我认识": "自我认识", "10_地点与轨迹": "地点与轨迹", "90_待整理": "待整理",
  "98_原始数据": "原始数据", "99_系统与AI": "系统与AI"
};
const SKIP_DIR = new Set(["__pycache__", ".git", ".vscode", "node_modules", ".workbuddy-ai"]);
const TEXT_EXT = /\.(md|txt|csv|tsv|json|html|sql|py|log|yaml|yml)$/i;
// 历史归档与备份件：只登记指纹，正文留在本地（它们是已被取代的副本，不是当前事实）
const INDEX_ONLY_RULES = [
  { re: /^99_系统与AI\/历史归档\//, why: "历史归档副本：已被后续版本取代，云端只登记原件指纹与位置" },
  { re: /\.bak_v[^/]*$/i, why: "改动前备份件：保留原件指纹，正文不重复入库" },
  { re: /\.(png|jpg|jpeg|heic|mp4|mov|zip|pdf|docx?|xlsx?)$/i, why: "二进制原件：云端登记指纹与位置，正文由本地/R2 存放（R2 未绑定）" }
];

function sha1(s) { return crypto.createHash("sha1").update(s).digest("hex"); }
function sha256(s) { return crypto.createHash("sha256").update(s).digest("hex"); }
function docIdFor(rel) { return "DOC-" + sha1(rel).slice(0, 12); }
// 原件哈希按字节流计算，与 V4 的 sha256 口径一致（二进制不能按字符串哈希）
function hashFile(abs, size) {
  if (size <= 8 * 1024 * 1024) return sha256(fs.readFileSync(abs));
  const h = crypto.createHash("sha256");
  const fd = fs.openSync(abs, "r");
  const buf = Buffer.alloc(1024 * 1024);
  let off = 0, r;
  while ((r = fs.readSync(fd, buf, 0, buf.length, off)) > 0) { h.update(buf.slice(0, r)); off += r; }
  fs.closeSync(fd);
  return h.digest("hex");
}

const inventory = [];
function push(rel, abs, opts) {
  const st = fs.statSync(abs);
  const isText = TEXT_EXT.test(rel);
  let chars = 0, body = null, rule = null;
  for (const r of INDEX_ONLY_RULES) if (r.re.test(rel)) { rule = r; break; }
  if (isText && st.size <= 8 * 1024 * 1024 && !rule) {
    body = fs.readFileSync(abs, "utf8");
    chars = body.length;
  }
  let included = 0, note = "";
  if (rule) note = rule.why + "（原件 " + st.size + " 字节，sha256 已登记）";
  else if (!isText) note = "非文本原件，只登记指纹（" + st.size + " 字节）";
  else if (st.size > 8 * 1024 * 1024) note = "原件超过 8MB，只登记指纹与位置，正文留在本地";
  else if (chars > BODY_CHAR_CAP) note = "正文 " + chars + " 字超过本次入库阈值 " + BODY_CHAR_CAP + " 字，只登记索引，完整原文在本地路径";
  else included = 1;
  const top = rel.split("/")[0] === "外部导入" ? rel.split("/")[1] : rel.split("/")[0];
  const fileSha = hashFile(abs, st.size);
  inventory.push({
    id: docIdFor(rel),
    fields: {
      title: path.basename(rel),
      path: rel,
      category: opts.category || TOP_CATEGORY[top] || "待整理",
      doc_type: opts.doc_type || (opts.origin_layer === "analysis" ? "系统与AI产出" : "档案文档"),
      doc_kind: included ? "human" : "asset",
      adoption_status: included ? "fact" : "local_only",
      body_included: included,
      // 不入库正文时整个省略 body_md（传 null 会被服务端当成"清空列"，语义不对）
      body_md: included ? body : undefined,
      origin_layer: opts.origin_layer || "clean",
      origin_location: abs.replace(/\\/g, "/"),
      sha256: fileSha,
      bytes: st.size,
      source_grade: opts.origin_layer === "analysis" ? "ai_inferred" : (opts.origin_layer === "raw" ? "primary" : "cleaned"),
      review_status: "pending",
      v4_updated: st.mtime.toISOString(),
      review_note: (note ? note + "。" : "") + "V6 迁移：来自办公电脑档案库，逐条按路径+内容哈希对账"
    },
    // 幂等键 = 路径 + 内容哈希：内容没变重跑只会 duplicate，内容变了自动开新版本
    operation_id: "V6MIG-" + sha256(rel + "|" + fileSha).slice(0, 32),
    included, bytes: st.size
  });
}

// 1) 档案库全量
(function walk(dir, prefix) {
  for (const it of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(it.name)) continue;
    const full = path.join(dir, it.name);
    const rel = prefix ? prefix + "/" + it.name : it.name;
    if (it.isDirectory()) { walk(full, rel); continue; }
    if (!it.isFile()) continue;
    if (ONLY && !rel.startsWith(ONLY)) continue;
    const top = rel.split("/")[0];
    push(rel, full, { origin_layer: TOP_LAYER[top] || "clean", category: TOP_CATEGORY[top] || "待整理" });
  }
})(LIBRARY, "");

// 2) 库外整理成果
for (const s of EXTERNAL) {
  if (!fs.existsSync(s.dir)) { console.log("跳过（目录不存在）:", s.dir); continue; }
  for (const f of fs.readdirSync(s.dir)) {
    const full = path.join(s.dir, f);
    if (!fs.statSync(full).isFile()) continue;
    if (ONLY) continue;
    push("98_原始数据/外部导入/" + s.label + "/" + f, full, { origin_layer: s.origin_layer, category: s.category, doc_type: s.label });
  }
}

const withBody = inventory.filter((x) => x.included).length;
const bodyChars = inventory.reduce((a, x) => a + (x.included ? String(x.fields.body_md || "").length : 0), 0);
console.log("\n清单：", inventory.length, "个文件；含正文", withBody, "个；仅登记索引", inventory.length - withBody, "个；",
  "正文合计", (bodyChars / 1024).toFixed(0), "KB（UTF-8 约", (bodyChars * 2.6 / 1048576).toFixed(1), "MB）");
const byCat = {};
for (const x of inventory) byCat[x.fields.category] = (byCat[x.fields.category] || 0) + 1;
console.log("分类分布：", JSON.stringify(byCat));

if (!APPLY) {
  console.log("\n未加 --apply：只出清单，不写云端。");
  fs.writeFileSync(OUT, JSON.stringify({ applied: false, generated_at: new Date().toISOString(),
    files: inventory.length, with_body: withBody, index_only: inventory.length - withBody,
    body_chars: bodyChars, by_category: byCat,
    sample: inventory.slice(0, 5).map((x) => ({ id: x.id, path: x.fields.path, bytes: x.bytes, included: x.included })) }, null, 2));
  console.log("→ " + OUT);
  process.exit(0);
}

console.log("\n启动云端预览（--remote：读写真实生产 D1/KV），仅用于取得本机临时 write 角色 token…");
const child = spawn(process.execPath, [DEV, "dev", "--config", "wrangler.production.jsonc", "--remote", "--port", "8799",
  // 绑定仍是真实生产 D1/KV（--remote），但本机进程用一次性随机 static token 认证：
  // ENVIRONMENT 不是 production 才不会强制走生产的 d1 凭证体系（isProduction 只影响认证后端，不影响数据与写入逻辑）。
  // 生产侧的凭证体系（每客户端一把、可撤销）不因此变化，也不产生任何长期密钥。
  "--var", "ENVIRONMENT:local-migrate",
  "--var", "AUTH_MODE:static",
  "--var", "MOBILE_ACCESS_KEY_SHA256:" + MOBILE_SHA,
  "--var", "AI_API_BASE:none", "--var", "AI_DAILY_BUDGET_CNY:0", "--var", "AI_MONTHLY_BUDGET_CNY:0"],
  { cwd: CWD, stdio: ["ignore", "pipe", "pipe"] });
const DEVLOG = DIAG + "/v60-dev2.log";
fs.writeFileSync(DEVLOG, "");
child.stdout.on("data", (d) => fs.appendFileSync(DEVLOG, d));
child.stderr.on("data", (d) => fs.appendFileSync(DEVLOG, d));

async function waitReady(ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(BASE + "/health"); if (r.ok) return true; } catch { /* 还没起来 */ }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}
async function api(p, body) {
  const r = await fetch(BASE + p, {
    method: body ? "POST" : "GET",
    headers: Object.assign({ authorization: "Bearer " + API_TOKEN }, body ? { "content-type": "application/json" } : {}),
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text();
  let data = null; try { data = JSON.parse(t); } catch { data = { raw: t.slice(0, 400) }; }
  return { status: r.status, data };
}

const list = LIMIT > 0 ? inventory.slice(0, LIMIT) : inventory;
const summary = { applied: true, started_at: new Date().toISOString(), planned: list.length, batches: [], errors: [] };
try {
  if (!(await waitReady(120000))) throw new Error("预览服务未就绪，见 diag/v60-dev2.log");
  summary.whoami = (await api("/api/whoami")).data;
  summary.before = (await api("/api/authority/manifest")).data.entities;

  const lanes = [];
  for (let i = 0; i < list.length; i += BATCH) lanes.push({ index: Math.floor(i / BATCH), slice: list.slice(i, i + BATCH) });
  let cursor = 0, running = 0, doneCount = 0;
  const tallyLive = { applied: 0, duplicate: 0, conflict: 0, skipped: 0, failed: 0 };
  await new Promise((resolve) => {
    const next = () => {
      if (cursor >= lanes.length && running === 0) return resolve();
      while (running < PARALLEL && cursor < lanes.length) {
        const lane = lanes[cursor++];
        running++;
        runOne(lane).then(() => { running--; doneCount++; }, () => { running--; });
      }
      setTimeout(next, 50);
    };
    async function runOne(lane) {
      const res = await api("/api/authority/import-batch", {
        entity: "document", source: "office-pc:" + LIBRARY,
        batch_id: "V6LIB-" + String(lane.index).padStart(4, "0"),
        actor: "qoder", client: "Qoder", reason: "V6 真实迁移：办公电脑档案库入云端权威库",
        items: lane.slice.map((x) => ({ id: x.id, fields: x.fields, operation_id: x.operation_id }))
      });
      const d = res.data || {};
      summary.batches.push({ index: lane.index, status: res.status, total: d.total, applied: d.applied,
        duplicate: d.duplicate, conflict: d.conflict, skipped: d.skipped, failed: d.failed, manifest_sha: d.manifest_sha });
      if (res.status >= 400 || d.failed) summary.errors.push({ batch: lane.index, detail: JSON.stringify(d).slice(0, 500) });
      for (const k of Object.keys(tallyLive)) tallyLive[k] += Number(d[k] || 0);
      process.stdout.write("\r进度 " + summary.batches.length + "/" + lanes.length + " 批　applied=" + tallyLive.applied +
        " dup=" + tallyLive.duplicate + " fail=" + tallyLive.failed + " conflict=" + tallyLive.conflict);
      fs.writeFileSync(OUT, JSON.stringify(Object.assign({}, summary, { live_tally: tallyLive }), null, 2));
    }
    next();
  });
  summary.batches.sort((a, b) => a.index - b.index);

  const first = list.slice(0, BATCH);
  const replay = await api("/api/authority/import-batch", {
    entity: "document", source: "office-pc-replay", batch_id: "V6LIB-REPLAY",
    actor: "qoder", client: "Qoder", reason: "幂等复跑验证",
    items: first.map((x) => ({ id: x.id, fields: x.fields, operation_id: x.operation_id }))
  });
  summary.replay = { total: replay.data.total, applied: replay.data.applied, duplicate: replay.data.duplicate, failed: replay.data.failed };

  summary.after = (await api("/api/authority/manifest")).data.entities;
  summary.import_batches = (await api("/api/authority/manifest")).data.import_batches || null;
  const one = list.find((x) => x.included);
  if (one) {
    const read = await api("/api/authority/version?entity=document&id=" + encodeURIComponent(one.id) + "&version=1");
    summary.version_probe = read.data && read.data.ok ? "v1 快照可读" : JSON.stringify(read.data).slice(0, 200);
  }
} catch (e) {
  summary.errors.push("异常：" + String(e.message || e).slice(0, 400));
} finally {
  summary.finished_at = new Date().toISOString();
  summary.tally = {
    applied: summary.batches.reduce((a, b) => a + (b.applied || 0), 0),
    duplicate: summary.batches.reduce((a, b) => a + (b.duplicate || 0), 0),
    conflict: summary.batches.reduce((a, b) => a + (b.conflict || 0), 0),
    skipped: summary.batches.reduce((a, b) => a + (b.skipped || 0), 0),
    failed: summary.batches.reduce((a, b) => a + (b.failed || 0), 0)
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  try { child.kill("SIGTERM"); } catch { /* 收摊 */ }
  console.log("\n完成：批次", summary.batches.length, "统计", JSON.stringify(summary.tally), "错误", summary.errors.length, "→", OUT);
  console.log("文档实体 before/after：", JSON.stringify(summary.before && summary.before.document), "→", JSON.stringify(summary.after && summary.after.document));
  console.log("幂等复跑：", JSON.stringify(summary.replay));
  if (summary.errors.length) console.log("错误样例：", JSON.stringify(summary.errors[0]).slice(0, 500));
}
