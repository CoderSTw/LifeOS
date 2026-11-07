// 校验器：千问办公交回来的"事实条目"，逐条回原文比对。对不上的不进正文。
// 为什么需要它：长文档抽取最容易出的三类错是①句子是自己顺出来的（原文没有）、
// ②日期串了、③编号记错。这三种都能用字符串比对当场抓住，不需要人盯。
// 用法：node scripts/verify_qwen_entries.mjs            （默认校验 reports/qwen 下全部）
//       node scripts/verify_qwen_entries.mjs 庄         （只校验一个会话）
import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = "C:/Users/13071/Desktop/本地库/工作区/01_转换中/微信";
// 默认校验 20261106 批次；补跑批次用 QWEN_OUT=reports/qwen_补跑 单独验，命中率不与旧包混算。
const OUT = process.env.QWEN_OUT || "reports/qwen";
const DIMS = ["重要事件", "关系称谓", "承诺约定", "他与他人", "情绪冲突", "工作日程", "健康身体", "新经历", "未决问题", "性"];

// 归一化：去空白与标点、全角转半角，只留汉字/数字/字母 —— 引号、空格、标点差异不该算错
function norm(s) {
  let out = "";
  for (const ch of String(s || "")) {
    const c = ch.codePointAt(0);
    let k = ch;
    if (c >= 0xff01 && c <= 0xff5e) k = String.fromCharCode(c - 0xfee0);           // 全角→半角
    if (/[　-〿＀-￯\s]/.test(k)) continue;
    if (!/[\u3400-\u9fff0-9A-Za-z]/.test(k)) continue;
    out += k;
  }
  return out;
}

// 读清洗版：编号 → { 日期, 说话人, 文本 }，外加"整篇归一化文本"兜底比对
function loadSource(who) {
  const dir = path.join(SRC_ROOT, who);
  const map = new Map();
  if (!fs.existsSync(dir)) return { map, dir: null };
  for (const f of fs.readdirSync(dir).filter((x) => /清洗版/.test(x) && x.endsWith(".md")).sort()) {
    const m = f.match(/part(\d+)/i);
    const part = m ? m[1] : "-";
    let day = "";
    for (const raw of fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)) {
      const d = raw.match(/^##\s+(\d{4}-\d{2}-\d{2})/);
      if (d) { day = d[1]; continue; }
      const g = raw.match(/^\[(\d+)\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(本人|对方)[：:]\s*(.*)$/);
      if (!g) continue;
      map.set(`${part}:${g[1]}`, { part, no: g[1], day, time: g[2], who: g[3], text: g[4].trim() });
    }
  }
  return { map, dir };
}

// 编号列允许「42」「01·42」「01#42」「01:42」三种写法：候选行包里是分卷·编号
const ROW_RE = /^\|\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(\d{1,6})(?:\s*[·#:：]\s*(\d{1,6}))?\s*\|\s*(本人|对方)\s*\|\s*(.+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|\s*(.*?)\s*\|/;

function parseEntries(file) {
  const rows = [];
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  for (const l of lines) {
    const m = l.match(ROW_RE);
    if (!m) continue;
    const a = m[2], b = m[3];
    const partHint = b ? String(a).padStart(2, "0") : null;
    const no = b ? b : a;
    rows.push({ date: m[1], partHint, no, speaker: m[4], quote: m[5].replace(/^["“」』]|["”「『]$/g, "").trim(), dim: m[6].trim(), tag: m[7].trim(), note: m[8].trim() });
  }
  return rows;
}

const wanted = process.argv.slice(2).filter(Boolean);
const contacts = fs.existsSync(OUT)
  ? fs.readdirSync(OUT).filter((d) => fs.statSync(path.join(OUT, d)).isDirectory() && (!wanted.length || wanted.includes(d)))
  : [];
if (!contacts.length) { console.log(`没找到待校验文件。放好后重试：${OUT}/<会话>/<会话>_partNN_条目.md`); process.exit(0); }

const summary = [];
const byFile = [];
for (const who of contacts) {
  const src = loadSource(who);
  const files = fs.readdirSync(path.join(OUT, who)).filter((f) => /条目\.md$/.test(f)).sort();
  let ok = 0, bad = 0;
  const problems = [];
  const passed = [];
  const perFile = [];
  for (const f of files) {
    const beforeOk = ok, beforeBad = bad;
    const pm = f.match(/part(\d+)/i);
    const filePart = pm ? String(pm[1]).padStart(2, "0") : null;
    for (const r of parseEntries(path.join(OUT, who, f))) {
      // 优先级：条目自带的「分卷·编号」 > 文件名里的 part > 全库找唯一编号
      const wantPart = r.partHint || filePart;
      const key = `${wantPart || ""}:${r.no}`;
      const hit = src.map.get(wantPart ? key : (Array.from(src.map.keys()).find((k) => k.endsWith(":" + r.no)) || key));
      if (!hit) { bad++; problems.push([f, r.no, "编号不存在", r.quote.slice(0, 30)]); continue; }
      if (!DIMS.includes(r.dim)) { bad++; problems.push([f, r.no, "维度不在名单内", r.dim]); continue; }
      const a = norm(hit.text), b = norm(r.quote).replace(/…$/g, "");
      if (!a || !b || a.indexOf(b) < 0) { bad++; problems.push([f, r.no, "原话对不上原文", r.quote.slice(0, 30)]); continue; }
      if (r.date && hit.day && r.date !== hit.day) { bad++; problems.push([f, r.no, `日期串了（原文 ${hit.day}）`, r.quote.slice(0, 30)]); continue; }
      ok++;
      passed.push(Object.assign({}, r, { part: hit.part, day: hit.day, time: hit.time, file: f }));
    }
    const fOk = ok - beforeOk, fBad = bad - beforeBad;
    perFile.push({
      who, file: f, total: fOk + fBad, ok: fOk, bad: fBad,
      rate: (fOk + fBad) ? Number((100 * fOk / (fOk + fBad)).toFixed(1)) : 0
    });
  }
  const total = ok + bad;
  fs.writeFileSync(path.join(OUT, who, `_通过条目.jsonl`), passed.map((p) => JSON.stringify(p)).join("\n") + "\n");
  const rate = total ? (100 * ok / total).toFixed(1) : "0.0";
  summary.push({ who, total, ok, bad, rate });
  console.log(`\n【${who}】条目 ${total}，通过 ${ok}（${rate}%），存疑 ${bad}`);
  if (problems.length) {
    console.log("  前 12 条不通过的，就是你抽查该看的地方：");
    for (const [f, no, why, q] of problems.slice(0, 12)) console.log(`   ${f} [${no}] ${why}：${q}`);
  }
  console.log("  逐包命中率（验收按单包，不按会话累计）：");
  for (const p of perFile) {
    if (!p.total) continue;
    console.log(`   ${p.rate >= 95 ? "✅" : "❌"} ${p.file} ${p.rate}%（${p.ok}/${p.total}）`);
  }
  console.log(Number(rate) >= 95 ? "  ✅ 会话过验收线（≥95%）" : "  ⚠️ 未过线：别硬用");
  byFile.push(...perFile);
}
console.log("\n命中率汇总：" + summary.map((s) => `${s.who} ${s.rate}%（${s.ok}/${s.total}）`).join("　"));
fs.writeFileSync(path.join(OUT, "_逐包命中率.json"), JSON.stringify(byFile, null, 2) + "\n");
console.log("逐包明细 → " + path.join(OUT, "_逐包命中率.json"));
