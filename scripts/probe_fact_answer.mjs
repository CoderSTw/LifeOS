// tryFactAnswer 零污染本地测试：直接 import 生产代码，喂真实 D1 数据。
// 不打线上，因此不会往 chat_logs / 档案里写任何东西。
//
// 用法：node scripts/probe_fact_answer.mjs
// 数据来源：2026-11-04 从生产 D1 只读导出的 pinned_facts(12 行) 与 fact_index(2 行)。
import { tryFactAnswer, looksLikeFactQuestion } from "../src/lifeos-kit.js";

const PINNED = [
  { fact_key: "确认9", value: "时间范围: 2026-06-19 09:27 ～ 2026-08-12 16:32" },
  { fact_key: "确认3", value: "这条还准吗？" },
  { fact_key: "姓名|叫什么|我叫什么", value: "你叫王磊。" },
  { fact_key: "出生|生日|哪年出生|生于", value: "你生于 1995-08-11（公历，北京海淀，酉时）。身份证上写 1995-07-16。" },
  { fact_key: "母亲|妈妈|妈", value: "你母亲叫张莉，1971 年生。" },
  { fact_key: "父亲|爸爸|爸", value: "你父亲叫王天云，1952 年生，开搅拌罐车。" },
  { fact_key: "工作|单位|在哪上班|职业", value: "你在青岛市工人文化宫（职工学校）工作。" },
  { fact_key: "考公|考编|公务员|哪年考公|考试", value: "你从 2020-12-19 起开始考编，到 2022-07-09 共 15 场考试。" },
  { fact_key: "买房|购房|房产|买的房|不动产|什么时候买房", value: "2019 年在武汉购房：金色港湾·MIMI 空间，2019-07-22 不动产登记，总价 426 万。" },
  { fact_key: "籍贯|老家|祖籍", value: "籍贯河南新乡辉县吴村镇王放营村。" },
  { fact_key: "现居|住哪|住在", value: "现居青岛。" },
  { fact_key: "八字|命理|排盘", value: "八字 乙亥 甲申 甲戌 癸酉，日主甲木。" },
];
const FACT_INDEX = [
  { subject: "文化宫教师钟凡瑜伽", value: "这条还准吗？", occurred_at: "2023-06-09" },
  { subject: "大春", value: "时间范围: 2026-06-19 09:27 ～ 2026-08-12 16:32", occurred_at: "2026-06-19" },
];

function fakeEnv() {
  return {
    DB: {
      prepare(sql) {
        return {
          bind() {
            return {
              async all() {
                if (sql.includes("pinned_facts")) return { results: PINNED };
                if (sql.includes("fact_index")) return { results: FACT_INDEX };
                return { results: [] };
              },
            };
          },
        };
      },
    },
  };
}

// 与 src/index.js 里 aiChatRouter / aiChatStream 用的是同一个门禁（已收敛成一份导出）。
const asksFact = looksLikeFactQuestion;

// 期望类型：
//   FACT   必须命中小抄，且答案里必须含 want 这个字符串
//   MISS   必须不命中小抄（让模型诚实回答「档案里没有记录」），绝不能答成别的事实
//   RECORD 必须门禁不放行，走日记存起来——这是「宁可多存一条也不要丢用户的话」
// [问题, 期望类型, 期望包含的字符串]
const CASES = [
  ["我叫什么", "FACT", "王磊"],
  ["我叫什么名字", "FACT", "王磊"],
  ["我老婆叫什么", "MISS", ""],
  ["我媳妇是谁", "MISS", ""],
  ["我妈叫什么", "FACT", "张莉"],
  ["我母亲叫什么", "FACT", "张莉"],
  ["我妈是谁", "FACT", "张莉"],
  ["我爸叫什么", "FACT", "王天云"],
  ["我父亲是谁", "FACT", "王天云"],
  ["什么时候买房", "FACT", "金色港湾"],
  ["我买房了吗", "FACT", "金色港湾"],
  ["我在哪上班", "FACT", "文化宫"],
  ["我住哪", "FACT", "青岛"],
  ["我哪年出生", "FACT", "1995-08-11"],
  ["考公考了几次", "FACT", "15 场"],
  ["我姐叫什么", "MISS", ""],
  // ---- 二级兜底（fact_index）污染：这两条是确认卡写进来的垃圾 ----
  // 生产 fact_index 只有 2 行，值分别是「这条还准吗？」和
  // 「时间范围: 2026-06-19 09:27 ～ 2026-08-12 16:32」，都是 UI 文案/文件头，不是事实。
  // tryFactAnswer 第二级的判据是「问题里任意 2-4 字连续片段出现在 value 里」，
  // 命中就 0 token 直答——不经过模型、不经过检索，也没有任何下游校验。
  //
  // 实测校正（2026-11-05）：我原先猜「凡问题里带『时间』都会被那串时间范围截胡」，
  // 这个猜测**错了，作废**。因为 q.match(/[一-龥]{2,4}/g) 是贪婪切块，
  // 「我婚礼的时间是什么时候」切出来是 [我婚礼的, 时间是什, 么时候]，
  // 没有一块等于「时间」，所以不命中。真实暴露面比猜的窄：
  // 只有当问题的某个 2-4 字连续片段**逐字**出现在垃圾 value 里时才会误答。
  // 「这条还准吗」这一条证明这条线是活的（见下）。
  ["这条还准吗", "MISS", ""],
  ["我婚礼的时间是什么时候", "MISS", ""],
  // 下面两条按现状是 RECORD，不是 MISS：门禁正则 FACT_QUESTION_RE 里没有光杆「什么」，
  // 所以「大春那段时间发生了什么」这种真问句被判成日记存起来。
  // 这是门禁的漏，不是二级兜底的漏，期望值照实写 RECORD，别把两个问题混成一个。
  ["我领证的时间", "RECORD", ""],
  ["大春那段时间发生了什么", "RECORD", ""],
  // ---- 日记保护：这些必须被存下来，不能被小抄截胡 ----
  ["今天我妈打电话来了", "RECORD", ""],
  ["今天去算了八字", "RECORD", ""],
  ["下午在单位加班到九点", "RECORD", ""],
  ["周末回老家看爸", "RECORD", ""],
];

const env = fakeEnv();
let bad = 0;
for (const [q, want, needle] of CASES) {
  const pass = asksFact(q);
  const hit = pass ? await tryFactAnswer(env, q) : null;
  let got, verdict;
  if (!pass) got = "RECORD";
  else if (!hit) got = "MISS";
  else got = "FACT";

  if (got !== want) { verdict = "不符"; bad++; }
  else if (want === "FACT" && needle && !String(hit.answer).includes(needle)) { verdict = "答错内容"; bad++; }
  // MISS 必须严格是「一级二级都没命中」。原来只检查答案里有没有 王磊/张莉/王天云，
  // 那样二级兜底（fact_index）吐出来的垃圾不算失败——正是这次要抓的东西。
  else verdict = "符合";

  const ans = hit
    ? String(hit.answer).slice(0, 46).replace(/\s+/g, " ") + "  [" + (hit.retrieval || "?") + "]"
    : (pass ? "→ 交给模型" : "→ 存为日记");
  console.log(`${verdict.padEnd(5)} ${q.padEnd(12)} 期望=${want.padEnd(6)} 实际=${got.padEnd(6)} ${ans}`);
}
console.log(`\n=== ${CASES.length} 个用例，不符 ${bad} 个 ===`);
process.exit(bad ? 1 : 0);
