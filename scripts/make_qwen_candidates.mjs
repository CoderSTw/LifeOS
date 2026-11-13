// 给千问办公做"候选行包"：只喂有信息量的行，别喂 40 万字。
// 依据：昨天实测两人 85 万行里，真正带事件/钱/冲突/承诺信号的是少数；
// 寒暄与表情占绝大多数。把候选行挑出来，token 直接降到原来的几十分之一。
// 输出 reports/qwen_candidates/<会话>_候选行.md，保持 [编号] 前缀，模型照抄就有锚点。
import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Users/13071/Desktop/本地库/工作区/01_转换中/微信";
const OUT = "reports/qwen_candidates";
const CAP = Number(process.env.CAP || 4000);          // 每人最多给多少行，防止又被撑爆
const contacts = process.argv.slice(2).filter(Boolean);
if (!contacts.length) { console.error("用法：node scripts/make_qwen_candidates.mjs 庄 团团"); process.exit(1); }

const SIGNAL = new RegExp([
  "结婚|婚礼|领证|订婚|分手|复合|拉黑|删了?好友|见家长|家长会",
  "考试|考公|报名|笔试|面试|入职|辞职|离职|调岗|加班|值班|请假|出差|上课|培训",
  "生病|发烧|住院|手术|体检|怀孕|流产|医院|吃药|失眠|减肥",
  "搬家|买房|卖房|房价|租房|装修|交房|车位|过户|贷款|首付",
  "生日|纪念日|礼物|戒指|项链|惊喜|求婚",
  "借钱|还钱|转账|红包|付款|付了|报销|AA|分摊|退款|工资|奖金",
  "吵架|生气|冷战|道歉|对不起|委屈|哭|吵|闹|不理|哄",
  "答应|保证|说好|约定|下次|以后|一定|必须|承诺|带你去|请你",
  "第一次|头一回|从来没|居然|原来|竟然|没想到",
  "去世|葬礼|生病|车祸|摔倒|住院|手术"
].join("|"));
const MONEY = /(\d+(?:[.,]\d+)?)\s*(元|块钱|块|万元|万|千元|千)/;
const LONG = 40;                                        // 长句往往带叙述，整行保留

const day = (s) => s.match(/^##\s+(\d{4}-\d{2}-\d{2})/);

fs.mkdirSync(OUT, { recursive: true });
for (const who of contacts) {
  const dir = path.join(ROOT, who);
  if (!fs.existsSync(dir)) { console.log("跳过：" + who); continue; }
  const picked = [];
  let totalLines = 0, totalChars = 0;
  for (const f of fs.readdirSync(dir).filter((x) => /清洗版/.test(x) && x.endsWith(".md")).sort()) {
    const part = (f.match(/part(\d+)/i) || [])[1] || "-";
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    totalChars += text.length;
    let d = "";
    for (const raw of text.split(/\r?\n/)) {
      const dd = day(raw); if (dd) { d = dd[1]; continue; }
      const m = raw.match(/^\[(\d+)\]\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(本人|对方)[：:]\s*(.*)$/);
      if (!m) continue;
      totalLines++;
      const line = m[4];
      if (line.length < 4) continue;
      const hit = SIGNAL.test(line) || MONEY.test(line) || line.length >= LONG;
      if (!hit) continue;
      picked.push({ part, no: m[1], time: m[2], who: m[3], d, line });
    }
  }
  // 超上限就按月均匀抽，保证每个阶段都有代表
  let list = picked;
  if (picked.length > CAP) {
    const byMonth = new Map();
    for (const p of picked) { const mo = (p.d || "").slice(0, 7); (byMonth.get(mo) || byMonth.set(mo, []).get(mo)).push(p); }
    const months = [...byMonth.keys()].sort();
    const quota = Math.max(1, Math.floor(CAP / months.length));
    list = [];
    for (const mo of months) list.push(...byMonth.get(mo).slice(0, quota));
    list = list.slice(0, CAP);
  }
  let t = `# ${who} · 候选行（给千问办公用）\n\n` +
    `> 生成：${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC｜纯代码筛选，未改动任何原文\n` +
    `> 原始：${totalLines.toLocaleString()} 行 / ${(totalChars / 10000).toFixed(0)} 万字符；本包：${list.length.toLocaleString()} 行\n` +
    `> 筛选口径：含事件/钱/冲突/承诺/健康/工作/第一次等信号词，或长于 ${LONG} 字（叙述句）。寒暄与表情已剔除。\n` +
    `> 每行格式：\`[分卷·编号] 日期 时间 谁：原话\` —— 引用时请连着方括号里的编号一起抄。\n\n`;
  let lastDay = "";
  for (const p of list) {
    if (p.d && p.d !== lastDay) { t += `\n## ${p.d}\n`; lastDay = p.d; }
    t += `- [${p.part}·${p.no}] ${p.time} ${p.who}：${p.line.replace(/\s+/g, " ").slice(0, 200)}\n`;
  }
  const file = path.join(OUT, `${who}_候选行.md`);
  fs.writeFileSync(file, t);
  const kb = (Buffer.byteLength(t) / 1024).toFixed(0);
  console.log(`${who}：原 ${totalLines.toLocaleString()} 行 / ${(totalChars / 10000).toFixed(0)} 万字符 → 候选 ${list.length.toLocaleString()} 行 / ${kb} KB（约 1/${Math.max(1, Math.round(totalChars / Buffer.byteLength(t)))} 的体积）`);
}
console.log("\n（纯代码筛选：0 次模型调用、0 行 D1 读写）");
