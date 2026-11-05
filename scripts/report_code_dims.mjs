// 代码可得的维度：不叫模型、不碰 D1，纯解析清洗版聊天记录，产出四类"零编造"报告。
// 为什么先做这四类：它们的证据是**行本身**（消息编号 [N] 就是锚点），
// 不需要任何语义判断，所以不会有幻觉；模型要做的 9 个维度（事件命名/情绪/承诺…）留在后面。
// 用法：node scripts/report_code_dims.mjs 庄 团团
// 输出：reports/<会话>/<会话>_<维度>_v1.md
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = "C:/Users/13071/Desktop/本地库/工作区/01_转换中/微信";
const OUT = "reports";
const contacts = process.argv.slice(2).filter(Boolean);
if (!contacts.length) { console.error("用法：node scripts/report_code_dims.mjs 庄 团团"); process.exit(1); }

const MSG_RE = /^\[(\d+)\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(本人|对方)[：:]\s*(.*)$/;
const DAY_RE = /^##\s+(\d{4})-(\d{2})-(\d{2})（(周.)）/;
const MONEY_RE = /(\d+(?:[.,]\d+)?)\s*(元|块钱|块|万元|万|千元|千)/;
const TRANSFER_RE = /转账|红包|付款|付了|付过|支付|转给|转你|转我|给你钱|借|还你|还了|还款|报销|AA|分摊|退给你|退款/;
// 重要事件信号：宁可宽一点，漏了就没机会看；误报的条目在报告里也只是"待你判断的信号行"
const EVENT_RE = /(结婚|婚礼|领证|订婚|分手|复合|拉黑|删了|见家长|家长|考试|考公|报名|入职|辞职|工作|加班|生病|住院|手术|发烧|体检|生日|搬家|买房|房价|租房|买车|旅游|出差|回家|回来|见面|吃饭|怀孕|孩子|前任|戒指|礼物|送给我|钱|借|承诺|保证|答应|说好|约定|下次|以后|吵架|生气|委屈|对不起|道歉)/;
const STOP_LINE = /^(嗯+|哦+|噢+|啊+|哎+|好的?|行吧|行|可以|没事|收到|知道了|是的|对的|哈哈+|呵呵|嘿嘿|OK|ok|在吗|在干嘛|早点休息|晚安|早安|早上好|辛苦了?|注意安全|注意身体|去吧|来吧|走吧)\s*[！!。~、\s]*$/;

const sha12 = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 12);
const pad = (x, w) => String(x).padStart(w, "0");

function parseContact(name) {
  const dir = path.join(ROOT, name);
  if (!fs.existsSync(dir)) { console.log("跳过（目录不存在）：" + name); return null; }
  const files = fs.readdirSync(dir).filter((f) => /清洗版/.test(f) && f.endsWith(".md")).sort();
  const msgs = [];
  const meta = { name, files: [], time_range: "", sha: {}, parts: 0 };
  for (const f of files) {
    const abs = path.join(dir, f);
    const text = fs.readFileSync(abs, "utf8");
    meta.files.push(f);
    meta.sha[f] = sha12(text);
    const tr = text.match(/time_range:\s*"([^"]+)"/);
    if (tr) meta.time_range = meta.time_range || tr[1];
    const part = f.match(/part(\d+)/i);
    if (part) meta.parts++;
    let day = "", year = "";
    for (const raw of text.split(/\r?\n/)) {
      const d = raw.match(DAY_RE);
      if (d) { year = d[1]; day = `${d[1]}-${pad(d[2], 2)}-${pad(d[3], 2)}`; continue; }
      const m = raw.match(MSG_RE);
      if (!m) continue;
      msgs.push({
        file: f, part: part ? part[1] : "-", no: Number(m[1]), date: day, year,
        time: m[2], who: m[3], text: m[4].trim()
      });
    }
  }
  msgs.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.no - b.no));
  const ds = msgs.map((m) => m.date).filter(Boolean).sort();
  meta.span = ds.length ? ds[0] + " ~ " + ds[ds.length - 1] : (meta.time_range || "未标注");
  return { meta, msgs };
}

function head(meta, dim, extra) {
  return [
    `# ${meta.name} · ${dim}`,
    "",
    `> 版本：v1（代码生成，零模型调用）｜生成时间：${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC（北京 +8）`,
    `> 来源：${meta.files.length} 个清洗版文件（分卷 ${meta.parts} 个），实际跨度 ${meta.span}`,
    `> 口径：锚点写法 partNN#N：分卷号 + 清洗版原消息编号，可直接回原文那一行；本报告不含推测结论。`,
    `> 文件指纹（sha256 前 12 位）：${Object.entries(meta.sha).slice(0, 6).map(([k, v]) => k.replace(/\.(md|txt)$/i, "") + "=" + v).join("，")}${Object.keys(meta.sha).length > 6 ? "…" : ""}`,
    extra ? `> ${extra}` : "",
    ""
  ].filter((l) => l !== "").join("\n") + "\n\n";
}

function writeReport(name, dim, body) {
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}_${dim}_v1.md`);
  fs.writeFileSync(file, body);
  return { file, bytes: Buffer.byteLength(body), chars: body.length };
}

for (const name of contacts) {
  const parsed = parseContact(name);
  if (!parsed) continue;
  const { meta, msgs } = parsed;
  const total = msgs.length;
  const extraReports = [];
  const mine = msgs.filter((m) => m.who === "本人").length;
  const days = new Map(), months = new Map(), years = new Map();
  for (const m of msgs) {
    if (m.date) days.set(m.date, (days.get(m.date) || 0) + 1);
    if (m.date) { const mo = m.date.slice(0, 7); months.set(mo, (months.get(mo) || 0) + 1); }
    if (m.year) years.set(m.year, (years.get(m.year) || 0) + 1);
  }
  const substantive = msgs.filter((m) => m.text.length >= 8 && !STOP_LINE.test(m.text));

  // ---------- 1) 统计概览 ----------
  let s = head(meta, "统计概览") + "## 一句话\n\n";
  s += `${name}：${total.toLocaleString()} 条消息，本人 ${mine.toLocaleString()} 条（${(100 * mine / total).toFixed(0)}%），` +
    `对方 ${(total - mine).toLocaleString()} 条；涉及 ${days.size.toLocaleString()} 天、${months.size} 个月；` +
    `平均每活跃日 ${(total / Math.max(1, days.size)).toFixed(0)} 条。\n\n## 按年\n\n| 年份 | 条数 |\n|---|---:|\n`;
  for (const [y, n] of [...years].sort()) s += `| ${y} | ${n.toLocaleString()} |\n`;
  s += "\n## 按活跃月（只列条数最多的 12 个月）\n\n| 月份 | 条数 |\n|---|---:|\n";
  for (const [mo, n] of [...months].sort((a, b) => b[1] - a[1]).slice(0, 12)) s += `| ${mo} | ${n.toLocaleString()} |\n`;
  s += "\n## 消息量最大的日子（前 20，值得先看）\n\n| 日期 | 条数 |\n|---|---:|\n";
  for (const [d, n] of [...days].sort((a, b) => b[1] - a[1]).slice(0, 20)) s += `| ${d} | ${n} |\n`;
  s += `\n## 有实质内容的比例\n\n≥8 字且非套话的行：${substantive.length.toLocaleString()} 条（${(100 * substantive.length / total).toFixed(0)}%）。` +
    `其余是应答与表情类，抽取时按维度需要再回看。\n\n## 口径与限制\n\n` +
    `- 条数以清洗版为准，原始导出条数在文件头另有标注（含系统消息、图片占位等）。\n` +
    `- 本文件全部由代码统计得出，**没有任何推测**。\n`;
  const r1 = writeReport(name, "统计概览", s);

  // ---------- 2) 时间线骨架（代码版：按日聚合 + 信号标记）----------
  const byDay = new Map();
  for (const m of msgs) if (m.date) (byDay.get(m.date) || byDay.set(m.date, []).get(m.date)).push(m);
  let t = head(meta, "时间线骨架_代码版", "后续模型版会在这份骨架上补事件命名与因果，两者不互相覆盖。") + "## 用法\n\n" +
    `共 ${days.size.toLocaleString()} 个活跃日。下面只展开**有信号的日期**（条数靠前，或出现事件关键词），其余日期按月份折叠。\n\n## 阶段划分\n\n| 年月 | 活跃日 | 条数 |\n|---|---:|---:|\n`;
  const monthDays = new Map();
  for (const d of days.keys()) { const mo = d.slice(0, 7); monthDays.set(mo, (monthDays.get(mo) || 0) + 1); }
  for (const [mo, n] of [...months].sort()) t += `| ${mo} | ${monthDays.get(mo)} | ${n.toLocaleString()} |\n`;
  t += "\n## 有信号的日期\n\n";
  const topDays = new Set([...days].sort((a, b) => b[1] - a[1]).slice(0, 30).map((e) => e[0]));
  let sigCount = 0;
  for (const [d, list] of [...byDay].sort()) {
    const sig = list.filter((m) => EVENT_RE.test(m.text));
    if (!topDays.has(d) && sig.length < 2) continue;
    if (sigCount >= 220) { t += "\n（信号日按条数与关键词密度取前 220 天；其余信号日可用同一脚本调大上限重跑，一行不删）\n"; break; }
    sigCount++;
    t += `### ${d}（${list.length} 条${list.length >= 200 ? "，重度对话日" : ""}）\n\n`;
    for (const m of (sig.length ? sig : list).slice(0, 6)) {
      t += `- ${m.time} ${m.who}：${m.text.slice(0, 60).replace(/\s+/g, " ")} ｜part${m.part}#${m.no}\n`;
    }
    t += "\n";
  }
  const r2 = writeReport(name, "时间线骨架_代码版", t);

  // ---------- 3) 金钱与物件 ----------
  // 有金额一定算；没金额时要求句子够长且确实在谈转账/借贷，避免把应答词当账目
  const money = msgs.filter((m) => MONEY_RE.test(m.text) || (TRANSFER_RE.test(m.text) && m.text.length >= 8));
  let mm = head(meta, "金钱与物件", "金额一律照原文抄录（玩笑、夸大、别人托转的都算线索），不做换算、不判断是否实际发生、**不猜方向**：这是账，不是我能替他定的事。每一行带 partNN#N 锚点可回原文。") +
    `## 命中 ${money.length.toLocaleString()} 行\n\n按时间顺序列出。` +
    `每行都是原话照录 + 金额 + 锚点；是否是账、谁给谁，由你判断。\n\n| 日期 | 时间 | 谁 | 原话 | 金额 | 锚点 |\n|---|---|---|---|---|---|\n`;
  for (const m of money.slice(0, 1200)) {
    const amt = String((m.text.match(MONEY_RE) || [""])[0]).replace(/\s+/g, "");
    // 方向不猜：机器按字面猜方向错过显眼（玩笑句也会被判成转账），只留原话与金额让他自己看
    mm += `| ${m.date || ""} | ${m.time} | ${m.who} | ${m.text.slice(0, 46).replace(/[|\n]/g, " ")} | ${amt || "—"} | part${m.part}#${m.no} |\n`;
  }
  // 超过 1,200 行的部分另起一份 part02：宁可分卷，不删一行
  const r3 = writeReport(name, "金钱与物件", mm);
  if (money.length > 1200) {
    const rest = money.slice(1200);
    let m2 = head(meta, "金钱与物件_part02", "本篇是第 1,201 行起余下的 " + rest.length + " 行，与 part01 同一口径、一条未删。") +
      "\n| 日期 | 时间 | 谁 | 原话 | 金额 | 锚点 |\n|---|---|---|---|---|---|\n";
    for (const m of rest) {
      const amt2 = String((m.text.match(MONEY_RE) || [""])[0]).replace(/\s+/g, "");
      m2 += "| " + (m.date || "") + " | " + m.time + " | " + m.who + " | " +
        m.text.slice(0, 46).replace(/[|\n]/g, " ") + " | " + (amt2 || "—") +
        " | part" + m.part + "#" + m.no + " |\n";
    }
    extraReports.push(writeReport(name, "金钱与物件_part02", m2));
  }

  // ---------- 4) 我的表达（本人原话抽样）----------
  const pool = substantive.filter((m) => m.who === "本人" && m.text.length >= 14);
  const byMonth = new Map();
  for (const m of pool) { const mo = (m.date || "未知").slice(0, 7); (byMonth.get(mo) || byMonth.set(mo, []).get(mo)).push(m); }
  let ex = head(meta, "我的表达", "只做抽样与照录，不总结、不解读；每句都能按锚点回到原文那一行。") +
    `## 抽样规则\n\n本人 ≥14 字且非套话的行共 ${pool.length.toLocaleString()} 条，按月份轮转抽样，每月最多 ${Math.min(6, Math.max(1, Math.ceil(120 / byMonth.size)))} 条，总量控制在 120 条内。\n\n`;
  let picked = 0;
  for (const [mo, list] of [...byMonth].sort()) {
    const step = Math.max(1, Math.floor(list.length / 6));
    ex += `### ${mo}（本人长句 ${list.length} 条）\n\n`;
    for (let i = 0; i < list.length && picked < 120; i += step) {
      const m = list[i]; picked++;
      ex += `- ${m.date} ${m.time}：${m.text.replace(/\s+/g, " ").slice(0, 90)} ｜part${m.part}#${m.no}\n`;
    }
    ex += "\n";
  }
  const r4 = writeReport(name, "我的表达", ex);

  console.log(`\n【${name}】${total.toLocaleString()} 条消息 / ${days.size.toLocaleString()} 个活跃日 / 有实质 ${substantive.length.toLocaleString()} 条`);
  for (const r of [r1, r2, r3, r4, ...extraReports]) {
    console.log(`  ${path.basename(r.file).padEnd(34)} ${(r.bytes / 1024).toFixed(1)} KB`);
  }
}
console.log("\n（全部本地生成：0 次模型调用、0 行 D1 读写）");
