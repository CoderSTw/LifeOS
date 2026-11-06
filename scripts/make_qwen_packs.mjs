// 千问办公用的输入包（v2）：按年切小 + 每包限字节 + 单独的"性"维度包 + 去重 + 只跑剩余分卷。
// 昨天的整包 405 KB 太贵；按年切、去重、限 120 KB/包之后，单次输入约 1/3，且不会因为某一年
// 特别能聊（2024 年 6,435 行）而把成本顶上去。
// 用法：
//   node scripts/make_qwen_packs.mjs 庄 --parts 06-18
//   node scripts/make_qwen_packs.mjs 团团
// 输出：reports/qwen_packs/<会话>/<会话>_<年>_全维度_候选[_a|_b].md 与 <会话>_性_候选.md
import fs from "node:fs";
import path from "node:path";


const args = process.argv.slice(2);
const who = args[0];
if (!who) { console.error("用法：node scripts/make_qwen_packs.mjs <会话> [--parts 06-18] [--maxkb 120] | 新来源：--dir <目录> --out <输出> --pattern <正则> --flat"); process.exit(1); }
const opt = (name, dflt) => {
  const i = args.indexOf("--" + name);
  if (i >= 0) return args[i + 1];
  const inline = args.find((a) => a.startsWith("--" + name + "="));
  return inline ? inline.split("=")[1] : dflt;
};
const partsArg = String(opt("parts", "") || "");
const ROOT = opt("dir", "C:/Users/13071/Desktop/本地库/工作区/01_转换中/微信");
const OUT = opt("out", "reports/qwen_packs");
const FLAT = args.includes("--flat");   // --flat：会话文件直接放在 --dir 下（小红书导出常见）
const MAXKB = Number(opt("maxkb", 120));
// 补跑用：--exclude <jsonl>[,<jsonl>…] 传入已产出条目的 `_通过条目.jsonl`，
// 按「分卷:编号」把处理过的行剔掉，只生成当年被字节预算挤掉的差集包。
// 2026-11-06 那轮按 300 KB/年封顶，约 21,268 行候选完全没有对应条目。
const EXCLUDE = String(opt("exclude", "") || "").split(",").filter(Boolean);
// --exclude-packs <目录>：把上一轮实际进包的候选行按 [分卷·编号] 剔掉。
// 差集必须用「进过包的行」而不是「产出过的条目」——包里还有寒暄/误命中/未收的行，
// 那些已经被人（或模型）读过一遍，不该再算成被挤掉的量。
const EXCLUDE_PACKS = String(opt("exclude-packs", "") || "");

function inRange(p) {
  if (!partsArg) return true;
  const m = partsArg.match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return true;
  const a = Number(m[1]), b = Number(m[2] || m[1]);
  const n = Number(p);
  return n >= a && n <= b;
}

const SIGNAL = new RegExp([
  "结婚|婚礼|领证|订婚|分手|复合|拉黑|删了?好友|见家长|家长会",
  "考试|考公|报名|笔试|面试|入职|辞职|离职|调岗|加班|值班|请假|出差|上课|培训",
  "生病|发烧|住院|手术|体检|怀孕|流产|医院|吃药|失眠|减肥",
  "搬家|买房|卖房|房价|租房|装修|交房|车位|过户|贷款|首付",
  "生日|纪念日|礼物|戒指|项链|惊喜|求婚",
  "借钱|还钱|转账|红包|付款|付了|报销|AA|分摊|退款|工资|奖金",
  "吵架|生气|冷战|道歉|对不起|委屈|哭|闹|不理|哄",
  "答应|保证|说好|约定|下次|以后|一定|必须|承诺|带你去|请你",
  "第一次|头一回|从来没|居然|原来|竟然|没想到",
  "去世|葬礼|车祸|摔倒"
].join("|"));
// 性维度：强信号命中即收；弱信号（胸/乳/腿/疼）必须同时出现床/睡/摸/亲/做才算
const SEX_STRONG = /做爱|上床|亲热|裸|硬了|湿了|避孕|套套|安全套|安全期|例假|月经|想要你|要你|睡你|摸你|亲你|舌吻|接吻|呻吟|高潮|自慰|进入你|脱衣|内裤|胸罩|屁股/;
const SEX_WEAK = /胸|乳|腿|疼/;
const SEX_CONTEXT = /床|睡|摸|亲|做|插/;
const MONEY = /(\d+(?:[.,]\d+)?)\s*(元|块钱|块|万元|万|千元|千)/;
const LONG = 40;

const dir = FLAT ? ROOT : path.join(ROOT, who);
if (!fs.existsSync(dir)) { console.error("没有这个会话目录：" + dir); process.exit(1); }

let rows = [];
const FILE_RE = new RegExp(opt("pattern", "清洗版"), "i");
for (const f of fs.readdirSync(dir).filter((x) => FILE_RE.test(x) && x.endsWith(".md")).sort()) {
  const part = (f.match(/part(\d+)/i) || [])[1];
  if (!part || !inRange(part)) continue;
  let day = "";
  for (const raw of fs.readFileSync(path.join(dir, f), "utf8").split(/\r?\n/)) {
    const d = raw.match(/^##\s+(\d{4})-(\d{2})-(\d{2})/);
    if (d) { day = `${d[1]}-${d[2]}-${d[3]}`; continue; }
    const m = raw.match(/^\[(\d+)\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(本人|对方)[：:]\s*(.*)$/);
    if (!m) continue;
    rows.push({ part, no: m[1], time: m[2], sp: m[3], text: m[4].trim(), day, year: day.slice(0, 4) });
  }
}
if (EXCLUDE.length || EXCLUDE_PACKS) {
  const done = new Set();
  for (const f of EXCLUDE) {
    if (!fs.existsSync(f)) { console.error("找不到已处理清单：" + f); continue; }
    for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line);
        if (r.no) done.add(String(r.part || r.partHint || "").padStart(2, "0") + ":" + String(r.no));
      } catch { /* 跳过坏行，不影响整批 */ }
    }
  }
  if (EXCLUDE_PACKS && fs.existsSync(EXCLUDE_PACKS)) {
    for (const f of fs.readdirSync(EXCLUDE_PACKS).filter((x) => x.endsWith(".md"))) {
      const txt = fs.readFileSync(path.join(EXCLUDE_PACKS, f), "utf8");
      for (const m of txt.matchAll(/\[(\d+)·(\d+)\]/g)) {
        done.add(String(m[1]).padStart(2, "0") + ":" + String(m[2]));
      }
    }
  }
  const before = rows.length;
  rows = rows.filter((r) => !done.has(String(r.part).padStart(2, "0") + ":" + String(r.no)));
  console.log(`差集：${before} 行 → ${rows.length} 行（排除已读过的 ${done.size} 个编号，实际命中 ${before - rows.length} 行）`);
}
if (!rows.length) { console.error("这些分卷里没有消息，检查 --parts 写法"); process.exit(1); }

const norm = (s) => s.replace(/\s+/g, "").replace(/[，。！？、…~～]/g, "");
function dedupe(list) {
  const seen = new Map();
  const out = [];
  for (const r of list) {
    const k = norm(r.text);
    const n = seen.get(k) || 0;
    if (n >= 2) continue;
    seen.set(k, n + 1);
    out.push(r);
  }
  return out;
}
// 分级：越"重"的行越先保。字节预算用完之前，宁可扔长句，也不扔钱/性/冲突。
function weight(r) {
  let w = 0;
  if (SEX_STRONG.test(r.text)) w += 6;
  if (MONEY.test(r.text)) w += 4;
  if (/吵架|生气|冷战|道歉|对不起|哭|闹/.test(r.text)) w += 3;
  if (/答应|保证|说好|约定|承诺/.test(r.text)) w += 3;
  if (/生病|住院|手术|怀孕|流产|去世|葬礼/.test(r.text)) w += 3;
  if (/结婚|婚礼|领证|订婚|分手|复合/.test(r.text)) w += 4;
  if (/搬家|买房|租房|装修|过户|首付/.test(r.text)) w += 2;
  if (/第一次|头一回|从来没/.test(r.text)) w += 2;
  w += Math.min(3, Math.floor(r.text.length / 60));
  return w;
}
const lineOf = (r) => `- [${r.part}·${r.no}] ${r.time} ${r.sp}：${r.text.replace(/\s+/g, " ").slice(0, 180)}\n`;
function render(list) {
  let last = "", t = "";
  for (const r of list) {
    if (r.day !== last) { t += `\n## ${r.day}\n`; last = r.day; }
    t += lineOf(r);
  }
  return t;
}
const head = (title, note) =>
  `# ${title}\n\n> 生成：${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC｜纯代码筛选，原文一字未改\n` +
  `> ${note}\n> 每行格式：[分卷·编号] 日期 时间 谁：原话 —— 引用时连着方括号里的编号一起抄。\n\n`;

fs.mkdirSync(path.join(OUT, who), { recursive: true });
const made = [];

// 1) 按年 + 限字节
const byYear = new Map();
for (const r of rows) {
  const hit = SIGNAL.test(r.text) || MONEY.test(r.text) || r.text.length >= LONG ||
    SEX_STRONG.test(r.text) || (SEX_WEAK.test(r.text) && SEX_CONTEXT.test(r.text));
  if (!hit) continue;
  (byYear.get(r.year) || byYear.set(r.year, []).get(r.year)).push(r);
}
for (const [year, list0] of [...byYear].sort()) {
  const deduped = dedupe(list0);
  // 按权重挑，直到字节预算用完；再按时间重排
  const scored = deduped.map((r) => [weight(r), r]).sort((a, b) => b[0] - a[0]);
  const budget = MAXKB * 1024;
  const keep = [];
  let used = 0;
  for (const [, r] of scored) {
    const bytes = Buffer.byteLength(lineOf(r));
    if (used + bytes > budget) continue;
    keep.push(r); used += bytes;
  }
  keep.sort((a, b) => (a.day === b.day ? Number(a.part) - Number(b.part) || Number(a.no) - Number(b.no) : a.day.localeCompare(b.day)));
  // 超预算就再对半分（每份 ≤ maxkb）
  const chunks = [];
  let cur = [], curBytes = 0;
  for (const r of keep) {
    const bytes = Buffer.byteLength(lineOf(r));
    if (curBytes + bytes > budget && cur.length) { chunks.push(cur); cur = []; curBytes = 0; }
    cur.push(r); curBytes += bytes;
  }
  if (cur.length) chunks.push(cur);
  chunks.forEach((list, i) => {
    const suffix = chunks.length > 1 ? "_" + String.fromCharCode(97 + i) : "";
    const t = head(`${who} · ${year}${suffix ? "（" + (i + 1) + "/" + chunks.length + "）" : ""} · 全维度候选`,
      `原命中 ${list0.length} 行 → 去重 ${deduped.length} → 本包 ${list.length} 行（按信号强度优先保留，预算 ${MAXKB} KB）。`) + render(list);
    const f = path.join(OUT, who, `${who}_${year}全维度${suffix}_候选.md`);
    fs.writeFileSync(f, t);
    made.push([path.basename(f), Buffer.byteLength(t), list.length]);
  });
}

// 2) 性维度专用包（不切年、限字节 250 KB）
const sexAll = rows.filter((r) => SEX_STRONG.test(r.text) || (SEX_WEAK.test(r.text) && SEX_CONTEXT.test(r.text)));
const sex = dedupe(sexAll);
let sexKeep = sex, used = 0;
const sexBudget = 250 * 1024;
sexKeep = [];
for (const r of sex) {
  const b = Buffer.byteLength(lineOf(r));
  if (used + b > sexBudget) continue;
  sexKeep.push(r); used += b;
}
const st = head(`${who} · 性与亲密 · 候选`, `原命中 ${sexAll.length} 行 → 去重 ${sex.length} → 本包 ${sexKeep.length} 行。这一包只做"性"这一个维度。`) + render(sexKeep);
const sf = path.join(OUT, who, `${who}_性_候选.md`);
fs.writeFileSync(sf, st);
made.push([path.basename(sf), Buffer.byteLength(st), sexKeep.length]);

console.log(`【${who}】读入 ${rows.length.toLocaleString()} 行（分卷 ${partsArg || "全部"}）`);
for (const [name, bytes, n] of made) {
  console.log(`  ${name.padEnd(32)} ${String(n).padStart(5)} 行  ${(bytes / 1024).toFixed(0).padStart(4)} KB  ≈${Math.round(bytes / 1024 / 1.7)}k token`);
}
console.log("\n（纯代码：0 次模型调用、0 行 D1 读写）");
