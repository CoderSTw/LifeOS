// ============================================================
// LifeOS v3 · 理解层（intent）
//
// 一句话进来，先弄清「他到底要我干什么」，再决定走哪条链路。
// 四类：
//   query  —— 查我自己的档案（要检索、要有出处）
//   record —— 记一笔（原话落库，不打断、不追问）
//   ask    —— 要观点/陪伴/建议（不检索档案，直接对话）
//   task   —— 要电脑干的活儿（生成方案 → 进悬赏池，不在手机里硬答）
//
// 成熟方案对照（2026-11-05 查证）：
//   · RouteLLM / FrugalGPT：先便宜后贵，本层用「规则优先、免费模型兜底」实现同一目标。
//   · Semantic Router：能用确定性判据解决的，不要花钱问模型。
//   · LlamaIndex / LangChain 的 router 节点：分类与检索词扩写合并成一次调用，
//     省一次往返（这里也合并：一次调用同时返回 intent + keywords + rewritten）。
//   · 自建 KV 结果缓存：同一句话短期内重复问不重复计费。
// 不采用：向量路由（要嵌入模型 + 训练集，当前样本量不足以调阈值）。
// ============================================================

import { maskForRouter } from "./redact.js";
import { parseReminder } from "./reminders.js";
import { beijingDate } from "./health.js";

export const INTENTS = ["query", "record", "ask", "task", "remind", "correct"];

export const INTENT_LABELS = {
  query: "查询",
  record: "记录",
  ask: "问答",
  task: "问答 · 执行",
  remind: "记录 · 待办",
  correct: "更正"
};

const IDEA_RE = /(我突然想到|我想到|突然想到|想到|我觉得|我认为|我感觉|我意识到|意识到|突然意识到|才发现|才意识到|我发现|原来|也许|或许|如果|是不是|我有个想法|一个想法|点子|复盘|反思|我不想|我不喜欢|不喜欢|讨厌|再也不|以后不|我猜|依我看|我看|很重要|最重要|在意|重视)/;
const PAST_RE = /(昨天|前天|上周|上个月|去年|前年|大学时|小时候|当时|后来|那年|初一|初二|初三|初中|高中|20\d{2}年|20\d{2}[-/])/;
const STATE_RE = /(很累|累|困|疲惫|没劲|烦|焦虑|难受|心情|状态|压力|失眠|睡不好|身体不舒服|不舒服)/;
// 句末疑问标记：吗/呢/？ 结尾就是问句，绝不能默认记成日记（「你说世界上有鬼吗」教训）。
const QUESTION_TAIL_RE = /(吗|呢|吧)[。！!]?$|[？?]$/;
const RECORD_LABELS = { past: "往事", now: "当下", idea: "妙想", todo: "待办" };

export function isQuestionText(text) {
  const s = String(text == null ? "" : text).trim();
  return QUESTION_TAIL_RE.test(s) || QUERY_RE.some((re) => re.test(s));
}

// 更正句：「不是 2022 年，是 2021 年」「把 X 改成 Y」「我说错了，是…」。
// 以前这些会被当成一条新记录存进去——他说「不能通过我的输入来改正」就是这个
// （2026-11-19）。这里只认明确的更正句式；普通否定（我不是不想去，是没时间）
// 没有数字也没有更正词，不会命中。
export function parseCorrection(text) {
  const s = String(text || "").trim();
  if (!s) return { matched: false };
  let m = s.match(/^(?:把|将)(.{2,40}?)(?:改成|改为|更正为|纠正为|写成|记成)(.{1,60})$/);
  if (m) {
    const oldText = m[1].replace(/^(把|将)/, "").trim();
    const newText = m[2].trim();
    if (oldText && newText) return { matched: true, oldText, newText };
  }
  m = s.match(/不是(.{2,40}?)[，,。；;\s]*(?:而是|应该是|是)(.{1,60})$/);
  if (m) {
    const oldText = m[1].trim(), newText = m[2].trim();
    if (/\d/.test(oldText + newText) || /(说错|记错|写错|更正|纠正|档案|记录)/.test(s)) {
      return { matched: true, oldText, newText };
    }
  }
  if (/(说错|记错|写错)了/.test(s)) return { matched: true, oldText: "", newText: "" };
  return { matched: false };
}

export function detectRecordKind(text, nowMs = Date.now()) {
  const s = String(text || "");
  const today = beijingDate(nowMs);
  const state = STATE_RE.test(s);
  if (IDEA_RE.test(s)) return { kind: "idea", date: today, state };
  if (PAST_RE.test(s)) return { kind: "past", date: today, state };
  return { kind: "now", date: today, state };
}

// ---------------- 规范化 ----------------
// 去掉首尾空白、全角空格、连续空行、中文引号外壳。
// 幂等键必须建立在规范化后的文本上，否则「多打一个空格」就会存成两条。
export function normalizeUtterance(text) {
  let s = String(text == null ? "" : text);
  s = s.replace(/\r\n?/g, "\n");
  s = s.replace(/[\u00a0\u3000\u200b]/g, " ");
  s = s.replace(/[ \t]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n").trim();
  // 整条被引号包住时剥掉外壳
  const q = s.match(/^[「“"'](.*)[」”"']$/s);
  if (q && q[1].trim()) s = q[1].trim();
  return s;
}

// ---------------- 确定性判据 ----------------
// task = 要交给电脑慢慢做的「交付物」。必须命中硬信号，否则一律不当 task。
// 2026-11-14 实测：「今天是几号」「我多少岁了」「帮我写个方案」被免费模型判成 task，
// 建了 system_tasks #14/#15。根因是旧 TASK_RE 里有光杆「任务」和宽泛「写份方案」，
// 且模型结果无门禁。现在 task 必须过 taskHard()，模型判 task 但没硬信号一律降级。
const TASK_HARD_RE = [
  // 明确的文件 / 表格 / 脚本类交付物
  /(导出|下载|打包|压缩|转成|转换)\s*(成|为)?\s*(一)?(份|个|张)?\s*(文件|表格|excel|csv|pdf|md|markdown|zip|清单)/i,
  /把.{0,28}(表|清单|报告|汇总|csv|xlsx|excel|pdf|md|markdown|账单|流水|数据)/i,
  /(整理|汇总|统计|归纳|做成|生成|输出|导出)\s*(一)?(份|张|个)?\s*.{0,10}(表|表格|excel|csv|报告|清单|pdf|md|markdown)/i,
  /(写|生成|做)\s*(一)?(个|份)?\s*.{0,6}(程序|脚本|代码|工具|网页|页面|app)/i,
  // 用户明确说要派给电脑执行
  /(交给电脑|派给电脑|让电脑(做|跑|执行)|建(个|立)?(任务)|派(个|立)?任务|排(个|入)?任务队列)/
];
// 光要一份「方案/总结/文档」而没有文件/表格信号，是聊天里先问清楚，不是电脑交付物。
const SOFT_WRITE_RE = /(写|做|出|整|来|想)\s*(一)?(个|份|篇|下)?\s*(方案|计划|规划|报告|总结|汇报|提纲|大纲|文档|材料|稿子|发言稿|周报|月报)/;

// 短写作/翻译/润色是聊天能力，不是交给电脑的交付物。
const WRITE_RE = /(写|改|润色|翻译|总结|续写|起个|想个).{0,16}(文案|句子|一段|短文|标题|祝福|邮件|话术|名字|开头|结尾|朋友圈|这段话|这段|这句|这段文字|这段内容|以下|下面)/;

// task 唯一硬门禁：命中交付物信号才算 task。给分类器与主链路共用，避免两处口径漂移。
export function taskHardSignal(text) {
  const s = String(text == null ? "" : text);
  return TASK_HARD_RE.some((re) => re.test(s));
}

const QUERY_RE = [
  /(什么|啥|哪|多少|多大|多高|几岁|几个|几位|多久|多钱|几|谁|是否|有没有|是不是|怎么|为什么|咋)/,
  /(叫(什么)?名?|名字|姓名|多少钱|哪年|哪一天|什么时候|几点)/,
  /(查(一下|查)?|找(一下|找)?|看看|翻一下|搜|检索|回忆一下|想起来|记不记得)/,
  /(档案|小抄|记录|流水|账单|便签|足迹)(里|中|上)/
];

const ASK_RE = [
  /(怎么办|该不该|要不要|值不值|你觉得|你认为|给(我)?(点|些)?建议|帮(我)?分析|怎么破|如何)/,
  /(好累|烦|难受|焦虑|开心|爽|无聊|压力|失眠| emo|郁闷|委屈|生气|上火)/,
  /(谢谢|晚安|早安|在吗|陪我|聊聊|吐槽)/
];

// 「档案里的既有事实」特征：所有格 + 具体客体
const POSSESSIVE_RE = /(我|俺|咱)(的|老婆|媳妇|妻子|爸|妈|父亲|母亲|哥|姐|弟|妹|儿子|女儿)/;
// 带“我”的个人指向：用于把普通知识问题留在聊天，不误判成查档案。
const PERSONAL_REF = /(我的|我今年|我去|我过去|我曾经|我这|我这段|我家|我在|我那次|我和|我跟|我同|我妈|我爸|我老婆|我媳妇|我母亲|我父亲|我姐|我妹|我哥|我弟|我儿子|我女儿)/;

// 档案指向信号：这句话是要「把他档案里已有的事实翻出来」，而不是「给我一段回答」。
// 只给门禁用（见 classifyIntent 的 ask_gate），不参与规则分类本身，避免动到既有判据顺序。
export function archivePointerSignal(text) {
  const s = String(text == null ? "" : text);
  return /(我想知道|想了解|帮我看看|帮我查|查查我的|看一下我的|看看我的)/.test(s)
    || PERSONAL_REF.test(s)
    || POSSESSIVE_RE.test(s)
    || /(档案|小抄|记录|流水|账单|便签|足迹)(里|中|上)/.test(s)
    || /(查(一下|查)?|找(一下|找)?|翻一下|搜一下|检索|回忆一下|想起来|记不记得)/.test(s);
}

// 「答案不可能存在于他自己档案里」的那类句子，分两种：
//   ① 日历/时间本身（今天是几号、现在几点）——答案是此刻的时间，不是他记过的事；
//   ② 要现写一段内容或问通用做法（写个方案/翻译这段/怎么做表格）——答案是产出，不是检索。
// 只给 query 门禁用。刻意不写成"凡规则判 ask 就挡"：
// 「我记得我考公考过几次来着」规则也判 ask（没有"我的"这种字面指向），
// 但那确实是查档案，模型的 query 结论必须保留。
const TIME_ASK_RE = /(今天|明天|后天|昨天|这周|这个月)(是|几|多少)|现在几点|星期几|第几周|今年是哪年/;
export function selfContainedAsk(text) {
  const s = String(text == null ? "" : text);
  return TIME_ASK_RE.test(s)
    || SOFT_WRITE_RE.test(s)
    || WRITE_RE.test(s)
    || (/(怎么做|如何做|怎么才能|怎样才|怎么弄)/.test(s) && !PERSONAL_REF.test(s));
}

// 陈述句里的事件标记（记一笔的强信号）
const RECORD_MARK_RE = [
  // 含未来时间词：2026-11-19 实测「明天去拍情侣照」不含今天/昨晚，规则置信只有 0.55，
  // 交给免费模型后被判成 remind，接着 handleReminder 又说「没找到提醒内容」。
  // 「明天去…」是计划，是记录，不是待办；待办只认「提醒我/别忘了」。
  /^(今天|昨天|前天|刚才|刚刚|明天|明早|明晚|明儿|后天|大后天|下周|下个星期|下个月|上周|这周|本周|上个月|最近|今晚|早上|中午|下午|晚上|周末)/,
  /(了|过|完)(。|！|$)/,
  /^(我|俺|咱)/,
  /(打算|准备|计划|决定|以后|下次)/
];

export function ruleClassify(text) {
  const rawText = String(text || "");
  const rk = detectRecordKind(rawText);
  // 明确说“提醒我/别忘了/记得要”的，先走待办；不要让“的事/那段”把它抢成查询。
  const rem = parseReminder(rawText);
  if (rem.matched) {
    return { intent: "remind", confidence: 0.92, reminder: rem, record_kind: "todo", record_date: rem.today, is_state: false, why: { remind: true } };
  }
  // 更正优先于一切：它必须去改已有档案，绝不能又存一条新记录。
  const corr = parseCorrection(rawText);
  if (corr.matched) {
    return { intent: "correct", confidence: 0.92, correction: corr, why: { correct: true } };
  }
  // 纯应答/笑声：不该落库、也不该叫模型（实测「哈哈哈」曾花 8 秒还存了一条）
  const noise = /^[\s，。！？、~～]*(哈+|嗯+|哦+|噢+|啊+|好的?|行|可以|收到|知道了|在吗|在干嘛|晚安|早安|早|辛苦了?|OK|ok)[\s！!。~～，、]*$/.test(rawText.trim());
  // 信息披露请求：不是"记一笔"，而是"要不要把某人的信息交出去"，要先确认
  // 「…的事 / …的经历 / 那段」是名词化的问句：他是在要我讲这段，不是要记一笔。
  // 2026-11-19 实测：「段奇闻应该算是我谈的第一个女朋友，初吻也是她，在初二的时候」
  // 因为句尾「的时候」被判成 query，整句只进了对话流水、没进档案。含"的时候"的陈述句太常见
  // （初二的时候/午饭后的时候/调试的时候），不能拿它当问句信号，已移除。
  const nounQuery = /(的事|的经历|的故事|的情况|的过程|那段|那次经历)/.test(String(text||"")) && String(text||"").length >= 6;

  const disclose = /(发给|转给|告诉|导出|截图|打印)/.test(String(text||"")) && /(电话|号码|身份证|银行卡|地址|住址|照片|聊天记录|体检报告|病历)/.test(String(text||""));
  if (noise) return { intent: "record", confidence: 0.99, noise: true, record_kind: rk.kind, record_date: rk.date, is_state: rk.state, why: { noise: true } };
  if (nounQuery) return { intent: "query", confidence: 0.86, why: { nounQuery: true } };
  if (disclose) return { intent: "query", confidence: 0.9, needs_confirm: true, why: { disclose: true } };
  const s = String(text || "");
  // 「我想知道 / 想了解 / 帮我看看」是祈使式查询，不是日记。但它必须带个人指向，
  // 否则「我想知道怎么做饭」会被误判成查档案（那是 ask，不是 query）。
  // 2026-11-09 实测：「我想知道我今年的运势」旧规则给 0.85 直接判 record，
  // 连小模型都不问，问题被当成日记存进起居注，用户什么答案也没拿到。
  const personalQuery = /(我想知道|想了解|帮我看看|帮我查|查查我的|看一下我的|看看我的)/.test(s) &&
    /(我的|我今年|我去|我过去|我那次|我曾经|我这|我这些年|我这段|我家|我在)/.test(s);
  // 通用知识类「怎么做饭 / 如何做表格」不是查档案。只有带个人指向时才可能是查询。
  const howTo = /(怎么做|如何做|怎么才能|怎样才|怎么弄)/.test(s) &&
    !/(我的|我今年|我去|我过去|我那次|我曾经|我这|我家)/.test(s);
  // 「怎么把体检报告加入档案」问的是操作办法，不是要从档案里翻既有事实。
  // 2026-11-19 实测这句被带上"我今年的"判成 query，白跑检索后回了段没用的东西。
  const methodQuestion = /(怎么|如何|怎样|咋).{0,14}(加入|导入|上传|分析|使用|操作|录入|整理|弄)/.test(s);
  const writeChat = WRITE_RE.test(s);
  const hardTask = taskHardSignal(s);
  const softWrite = SOFT_WRITE_RE.test(s);
  const hits = [];
  if (hardTask) hits.push("task");
  const isQuestion = QUERY_RE.some((re) => re.test(s)) || personalQuery || QUESTION_TAIL_RE.test(s);
  const isAsk = ASK_RE.some((re) => re.test(s));
  const possess = POSSESSIVE_RE.test(s);
  const personalRef = PERSONAL_REF.test(s);
  const recordMark = RECORD_MARK_RE.filter((re) => re.test(s)).length;
  const long = s.length >= 45;
  // 「我是什么时间从卡巴离开的」：个人化的事实问句，不必花一次模型往返。
  const personalFactQ = /(我|俺|咱)(是什么时间|是什么时候|什么时间|什么时候|哪一年|哪年|哪一天|哪天|多少岁|多大|几岁)/.test(s);

  // 「我觉得抽烟不好」这类是他单方面表态，不是要和他辩观点：实测被判 ask 后只留在
  // 对话流水里，档案根本没进去——可他真正要的就是"记下来"。
  // 刻意只认 表态动词（觉得/认为/感觉/看/估计）与 决定动词（打算/计划/决定/以后/再也不/准备），
  // 不含光杆「我想」，否则「我想你了」会被当成一条起居注存起来。
  const opinionStatement = !isQuestion &&
    (/^(我|俺|咱)(觉得|认为|感觉|看|估计)/.test(s.trim())
      || /^(我|俺|咱)(打算|计划|决定|以后|今后|再也不会?|再也不|准备)/.test(s.trim()));

  // 判定顺序刻意是「任务 > 查询 > 聊观点 > 记一笔」：
  // 任务必须过硬信号（"把账单整理成表"），光「写份方案」先当聊天问清楚，问句式其次。
  let intent = "record";
  if (hardTask) intent = "task";
  else if (softWrite && !isQuestion && !isAsk) intent = "ask";
  else if (writeChat) intent = "ask";
  else if (howTo) intent = "ask";
  else if (methodQuestion) intent = "ask";
  else if (isQuestion && (possess || personalRef || personalFactQ || long || /档案|哪年|哪一年|哪一天|什么时候|多少|多大|几岁|多久|名字|谁/.test(s))) intent = "query";
  else if (isQuestion && isAsk) intent = "ask";
  else if (isAsk && !recordMark && !opinionStatement) intent = "ask";
  else if (isQuestion) intent = "ask";

  // 陈述句 = 记录，不再交给模型改命（2026-11-19 十条实测吞掉两条）：
  // 「段奇闻应该算是我谈的第一个女朋友…」被判 query、「灵魂共鸣真的很重要」被判 ask，
  // 两句都只留在对话流水里，档案里根本没进去。只要没有疑问词、不是在要建议/要我写东西/
  // 派活儿，它就是一句记录，规则给 0.85 直接落库，省掉一次免费模型往返。
  const requesty = /(帮我|给我|替我|告诉你|告诉我|讲讲|说说|解释|介绍|翻译|聊聊|推荐|来一?个)/.test(s);
  // 「结合体检报告和昨天的数据给个结论」这种没有问号的分析请求，是在要答案，不是在记事情。
  // 2026-11-20 审计：这句被陈述句规则判成 record，直接写进起居注（测试后已撤销）。
  const analysisReq = /(结合|对比|分析一下|分析下|总结一下|评估|给个?(结论|建议|判断|分析|方案|思路)|给点建议|怎么样|该不该|要不要|有没有必要)/.test(s);
  const declarative = !isQuestion && !isAsk && !writeChat && !howTo && !methodQuestion && !softWrite && !hardTask && !requesty && !analysisReq;
  if (declarative) intent = "record";
  else if (analysisReq && !recordMark && !opinionStatement) intent = "ask";
  // 「结合我的体检报告…给个结论」要走查档案：那条路有体检守卫，直接说清有没有本人报告 + 昨日数据。
  // 走 ask 会白等免费模型 20~30 秒（2026-11-20 实测）。怎么入库/manual 问题仍归 ask。
  // 守卫 declarative/opinionStatement：「我的体检报告去年就做好了」是陈述句，该落库成起居注，
  // 不能被夺走 record 归属（2026-11-21 接管审计实测：修复前它被强制判 query）。
  // declarative 已排除 analysisReq，「结合体检报告给个结论」仍是 query，不受影响。
  if (/体检/.test(s) && /(我的|我今年|我去年|我自己|我前年|我上次)/.test(s)
      && !howTo && !methodQuestion && !declarative && !opinionStatement) intent = "query";

  // 置信度：多条判据一致才高。低置信才值得花钱问免费模型。
  let confidence = 0.55;
  if (intent === "task") confidence = 0.9;
  else if (intent === "query" && isQuestion && possess) confidence = 0.88;
  else if (intent === "query" && personalQuery) confidence = 0.82;
  else if (intent === "query" && personalRef) confidence = 0.82;
  else if (intent === "query" && personalFactQ) confidence = 0.85;
  else if (intent === "ask" && writeChat) confidence = 0.82;
  else if (intent === "ask" && softWrite) confidence = 0.8;
  else if (intent === "ask" && howTo) confidence = 0.8;
  else if (intent === "ask" && methodQuestion) confidence = 0.85;
  // 分析请求（结合/对比/给个结论）是明确要答案，别让免费小模型把它降回 record 写进档案。
  else if (intent === "ask" && analysisReq && !recordMark) confidence = 0.84;
  else if (intent === "query" && /体检/.test(s)) confidence = 0.86;
  else if (intent === "ask" && isAsk && !isQuestion) confidence = 0.8;
  else if (intent === "record" && declarative) confidence = 0.85;
  else if (intent === "record" && recordMark >= 1 && !isQuestion && !isAsk) confidence = 0.85;
  else if (intent === "query" || intent === "ask") confidence = 0.72;

  return { intent, confidence, record_kind: intent === "record" ? rk.kind : undefined, record_date: intent === "record" ? rk.date : undefined, is_state: intent === "record" ? rk.state : undefined, why: { isQuestion, isAsk, possess, personalRef, recordMark, long, writeChat, methodQuestion, declarative, task: hits[0] === "task" } };
}

// ---------------- 免费模型的分类提示词 ----------------
const CLASSIFY_SYSTEM = [
  "你要做两件事：判断这句话的意图，并给出更好的检索词。",
  "只输出一个 JSON 对象，不要 markdown 代码块，不要解释。",
  '格式：{"intent":"query|record|ask|task|remind","keywords":["词1","词2"],"rewritten":"更完整的一句指令"}',
  "",
  "intent 定义：",
  "query=用户要我从他的个人档案里找出既有事实（人名/时间/金额/地点/关系/经历）。",
  "record=用户在陈述自己的一天、想法、计划，不需要我查任何东西。",
  "ask=用户要我的看法、建议、情绪陪伴或通用知识，答案不在他的档案里。",
  "task=用户要我产出一个交付物（表格/报告/汇总/导出/脚本），需要电脑慢慢做。",
  "写一段文案/翻译/润色/起标题属于 ask，不是 task；只有要文件、表格、报告、脚本才算 task。",
  "remind=用户明确说“提醒我/别忘了/记得要”，要记一条带日期的一次性待办。",
  "",
  "keywords：3~5 个「档案原文里可能真的出现」的词，含同义词与人名书面写法。",
  "例：母亲叫什么 → 母亲 妈妈 张莉；哪年考公 → 考公 考编 省考 上岸",
  "record / ask 时 keywords 给 1~3 个主题词即可。",
  "拿不准 query 还是 record 时选 record（多存一条无损，误判成查询会白跑检索）。",
  "普通知识/通用问题（什么是…、为什么…、怎么理解…）且没有“我的/我今年/我的档案”等个人指向时选 ask，不要选 query。",
  "「帮我写个方案/计划/总结/发言稿」要的是我现写一段内容，不是从他档案里翻既有事实 → ask；只有答案本来就存在于他的记录里才是 query。",
  "拿不准 ask 还是 task 时：这句话要的是「一段回答」还是「一个文件/表格/成型的产出」？后者才是 task。",
  "用户在陈述自己经历、想法、身体感受或计划（哪怕句中有「应该/可能/很重要」这类词），一律 record，不要判 query 或 ask。",
  "「怎么把体检报告加入档案/怎么分析」是在问操作方法 → ask；「结合我的体检报告和健康数据给个结论」是要我翻他的档案 → query（并只看档案里真实存在的报告）。"
].join("\n");

// ---------------- 关键词抽取（不依赖模型，永远有一份兜底）----------------
// 做法抄 index.js 的 extractEntities：先删虚词（不留空格，"买的房"能粘回"买房"），
// 再用疑问短语当切分边界。整句当关键词去 LIKE 等于查不到。
const KW_DROP = ["的", "了", "是", "在", "有", "吗", "呢", "吧", "啊", "呀", "哦", "嗯",
  "把", "被", "我", "你", "他", "她", "它", "咱", "们", "叫", "做", "请", "帮", "给",
  "和", "与", "跟", "就", "都", "也", "还", "很", "太", "会", "能", "要", "去", "来", "过"];

const KW_SPLIT = ["什么时候", "什么时间", "哪一年", "哪年", "几几年", "多大", "多少",
  "几个", "几岁", "什么", "怎么样", "怎么", "为什么", "哪些", "哪个", "哪里", "是否",
  "有没有", "是不是", "能不能", "可不可以", "能否", "请问", "帮我", "我想知道", "我想",
  "告诉我", "查一下", "查查", "找一下", "看看", "关于", "一下", "以及", "还有", "名字",
  "姓名", "情况", "信息", "记一下", "记得", "想起来"];

export function fallbackKeywords(text) {
  let s = String(text || "");
  // 先切疑问短语再删虚词：反了的话「能不能」会先被删掉「能」变成「不能」，
  // 关键词就成了「不结合体检报告」——实测 #9 检索词带否定前缀，召回直接跑偏。
  const split = KW_SPLIT.slice().sort((a, b) => b.length - a.length);
  for (const w of split) s = s.split(w).join(" ");
  const drop = KW_DROP.slice().sort((a, b) => b.length - a.length);
  for (const w of drop) s = s.split(w).join("");
  s = s.replace(/[^一-龥A-Za-z0-9]+/g, " ").trim();
  const parts = s.split(/\s+/).filter((x) => x.length >= 2);
  const out = [];
  for (const p of parts) {
    out.push(p);
    // 长块补 2 字词组：单查「年支付宝账单按类别汇总」这种长串必输
    if (p.length > 4) {
      for (let i = 0; i + 2 <= p.length && out.length < 14; i++) out.push(p.slice(i, i + 2));
    }
  }
  return Array.from(new Set(out)).slice(0, 5);
}

function safeJson(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/s, "").trim();
  const a = raw.indexOf("{");
  const b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}

// ---------------- 主入口 ----------------
// opts.model / opts.kv 由调用方传入，保持本模块无副作用、可单测。
// 计费策略：规则置信 ≥0.8 直接采纳（0 token）；只有拿不准时才调免费模型。
//           这就是 RouteLLM 的「便宜优先」，但比它更省——能不问就不问。
export async function classifyIntent(env, text, opts = {}) {
  const normalized = normalizeUtterance(text);
  const rule = ruleClassify(normalized);
  const base = {
    intent: rule.intent,
    keywords: fallbackKeywords(normalized),
    rewritten: "",
    source: "rule",
    confidence: rule.confidence,
    record_kind: rule.record_kind,
    record_date: rule.record_date,
    is_state: rule.is_state,
    correction: rule.correction,
    model: null,
    ms: 0
  };
  if (!normalized) return { ...base, intent: "record", confidence: 1, source: "empty" };

  // 高置信规则直接采纳：省一次模型往返（实测一次免费分类 300~900ms）
  if (rule.confidence >= 0.8 && !opts.force) return base;

  // v2：分类口径改过一次（硬问句不被模型降级成 record），键必须换版本，
  // 否则旧缓存会把错判一直供下去——实测「我记得我考公考过几次来着」就是这么连续判错的。
  // v6：键必须带原文哈希。2026-11-06 曾把 `+ simpleHash(normalized)` 误写进行尾注释，
  // 使 cacheKey 退化成常量，一小时内全站共用第一次的理解结果（问 2023 年经历却答「团团是谁」）。
  // 回归测试：tests/v3-pipeline.test.mjs「不同提问必须落在不同 KV 键」。
  // v7：task 改成必须过硬信号门禁；旧缓存里被判成 task 的句子必须作废，否则会继续误建任务。
  // v8：加了 query 门禁（无档案指向的写作/时间类问句不许被升级成查档案）。
  // v9：门禁条件改成"档案指向 + 自足问句"双判据（不再要求规则置信 ≥0.8），
  //     并加了反方向门禁（规则笃定是查档案时，模型不许降回 ask）。
  //     口径每变一次键就必须换一次版本——实测「今天是几号」就是被 v8 缓存里的旧 query 结论供着，
  //     门禁当场形同虚设（缓存 TTL 1 小时，期间每次问都白跑检索）。
  // v12：陈述句直接落地为 record（不再交给模型改命），「的时候/那次」不再当问句信号。
  //      十条真实语料实测：段奇闻那句被判 query、灵魂共鸣被判 ask，都没进档案。
  // v13：更正句（不是X是Y / 把X改成Y）单独成类，去改已有档案而不是再存一条。
  const cacheKey = "intent:v16:" + simpleHash(normalized);
  if (env && env.KV) {
    try {
      const hit = await env.KV.get(cacheKey, "json");
      if (hit) {
        const parsed = typeof hit === "string" ? JSON.parse(hit) : hit;
        if (parsed && INTENTS.includes(parsed.intent)) {
          return { ...parsed, source: "cache", confidence: parsed.confidence || rule.confidence };
        }
      }
    } catch { /* 缓存坏了就重新判，不影响主链路 */ }
  }

  if (!opts.callModel) return base;
  const started = Date.now();
  // 发给外部小模型前先脱敏：分类只需要句式，不需要人名/金额/证件号
  const routed = await maskForRouter(env, normalized);
  const r = await opts.callModel(env, {
    messages: [
      { role: "system", content: CLASSIFY_SYSTEM },
      { role: "user", content: String((routed && routed.masked) || normalized).slice(0, 600) }
    ],
    maxTokens: 120,
    temperature: 0,
    timeoutMs: 9000,
    freeOnly: true,
    task: "classify",
    role: "small"
  });
  const ms = Date.now() - started;
  if (!r || !r.ok) return { ...base, ms, source: "rule_fallback_after_model_fail" };
  const j = safeJson(r.text);
  if (!j || !INTENTS.includes(String(j.intent))) return { ...base, ms };

  const kws = Array.isArray(j.keywords)
    ? j.keywords.map((x) => String(x).trim()).filter((x) => x.length >= 2 && x.length <= 14).slice(0, 6)
    : [];
  // 第二意见（2026-11-19）：只有模型给出「会触发动作」的意图、且和规则判断不一致时，
  // 才多问另一个免费模型一次。两个模型不一致时保守处理：规则说记录就记录，
  // 否则按问答（宁可少跑一次检索，也不要乱查档案或乱建任务）。他说的「多模型发散」花在这里。
  const modelIntent = String(j.intent);
  let vote = null;
  if (!opts.noSecond && !opts.force && ["query", "task", "remind"].includes(modelIntent) && modelIntent !== rule.intent) {
    try {
      const r2 = await opts.callModel(env, {
        messages: [
          { role: "system", content: CLASSIFY_SYSTEM },
          { role: "user", content: String((routed && routed.masked) || normalized).slice(0, 600) }
        ],
        maxTokens: 120, temperature: 0, timeoutMs: 7000, freeOnly: true,
        task: "classify_vote", role: "small", prefer: "radeon-deepseek"
      });
      if (r2 && r2.ok) {
        const j2 = safeJson(r2.text);
        if (j2 && INTENTS.includes(String(j2.intent))) vote = String(j2.intent);
      }
    } catch { /* 第二意见拿不到就按第一意见 + 门禁处理 */ }
  }
  // 硬问句不被模型降级成 record：
  // 「我记得我考公考过几次来着」线上实测被 glm 判成 record，问题就被吞掉了。
  // 「你说世界上有鬼吗」被判 record 后存成一条“当下”，还生成了候选事实——问句永远不该进账本。
  // 只要规则识别出这是问句，模型说 record 一律以规则为准。
  if (rule.why.isQuestion && (rule.intent === "query" || rule.intent === "ask") && j.intent === "record") {
    return { ...base, source: "rule_override_model", confidence: 0.8,
      keywords: Array.from(new Set(fallbackKeywords(normalized).concat(kws))).slice(0, 6),
      model: r.model || null, provider: r.provider || null, ms };
  }
  // task 硬门禁：模型判成 task 但句子里没有交付物信号 → 一律降级为 ask。
  // 「今天是几号 / 我多少岁 / 帮我写个方案」都是这一类被模型带跑的例子。
  // 真正的交付物（"把账单导出成 Excel"）有硬信号，保持 task 不变。
  let finalIntent = String(j.intent);
  let source = "model";
  if (vote && vote !== modelIntent) {
    finalIntent = rule.intent === "record" ? "record" : "ask";
    source = "vote_split";
  }
  if (finalIntent === "task" && !taskHardSignal(normalized)) {
    finalIntent = "ask";
    source = "task_gate";
  }
  // query 门禁（2026-11-18 线上复核抓到两例）：「帮我写个方案」「今天是几号」被模型升级成 query，
  // 于是一句"给我一份方案"/"报个日期"白跑一趟档案检索，答案还变成"没查到"。
  // 收手条件三个同时成立：规则判的是聊天（ask）、整句没有任何档案指向、
  // 且这属于"答案不可能在他档案里"的那类句子（时间本身 / 要现写内容 / 通用做法）。
  // 刻意不写成"凡规则判 ask 就挡"——「我记得我考公考过几次来着」规则也判 ask（没有"我的"这种字面指向），
  // 但那确实是查档案，模型的 query 结论必须保留，否则检索就被挡死了。
  if (finalIntent === "query" && rule.intent === "ask"
      && !archivePointerSignal(normalized) && selfContainedAsk(normalized)) {
    finalIntent = "ask";
    source = "ask_gate";
  }
  // 反方向同一类病（2026-11-18 复核抓到「我今年运势怎么样」）：规则已笃定这是查档案
  // （带"我今年/我的/我妈"这类个人指向，置信 ≥0.8），模型却说 ask——
  // 于是根本不跑检索，答案变成"我不知道/没记录"，而这句的答案确实在他自己档案里。
  // 只在规则高置信 + 确有档案指向时收手，低置信的模糊句仍听模型的。
  if (finalIntent === "ask" && rule.intent === "query" && rule.confidence >= 0.8 && archivePointerSignal(normalized)) {
    finalIntent = "query";
    source = "query_kept";
  }
  // 外部世界的问题不许去翻他档案（2026-11-19 线上实测）：
  // 「qoder 今天开始免费会员不能签到领积分了吗」被免费模型判成 query，
  // 检索一圈只捞到 Apple/Gmail 报告，最后回一句"档案里没有记录"——
  // 用户要的是外部事实，档案里当然没有。两个信号任一条成立就拉回 ask：
  //   ① 出现英文专有名词（qoder / iPhone / DeepSeek…）；
  //   ② 问的是"今天/最近/今年"这类时效信息，且整句没有档案指向。
  const externalSignal = /[A-Za-z][A-Za-z0-9_.-]{2,}/.test(normalized)
    || /(今天|最近|今年|现在|这两天|本周|这周|最新).{0,16}(吗|呢|怎么样|如何|能不能|[？?])/.test(normalized);
  if (finalIntent === "query" && rule.intent === "ask" && !archivePointerSignal(normalized)
      && (selfContainedAsk(normalized) || externalSignal)) {
    finalIntent = "ask";
    source = "ask_gate";
  }
  // remind 硬门禁：模型看到「明天/下周三」爱判成待办，但句子里没有「提醒我/别忘了」这种
  // 明确指令时，它只是一句计划——按记录处理。
  // 2026-11-19 线上实测「明天去拍情侣照，这是第二年拍摄」：模型判 remind，
  // handleReminder 拿不到标题日期，回一句「没找到提醒内容」，用户只看到一句废话。
  if (finalIntent === "remind" && !parseReminder(normalized).matched) {
    finalIntent = "record";
    source = "remind_gate";
  }
  const out = {
    intent: finalIntent,
    record_kind: finalIntent === "remind" ? "todo" : (rule.record_kind || (finalIntent === "record" ? "now" : undefined)),
    record_date: rule.record_date || ((finalIntent === "record" || finalIntent === "remind") ? beijingDate(Date.now()) : undefined),
    is_state: finalIntent === "record" ? !!rule.is_state : false,
    keywords: Array.from(new Set(kws.concat(fallbackKeywords(normalized)))).slice(0, 6),
    rewritten: String(j.rewritten || "").slice(0, 400),
    source,
    confidence: source === "vote_split" ? 0.7 : 0.75,
    model: r.model || null,
    provider: r.provider || null,
    vote: vote || null,
    ms
  };
  if (env && env.KV) {
    try { await env.KV.put(cacheKey, JSON.stringify(out), { expirationTtl: 3600 }); } catch {}
  }
  return out;
}

// 「我理解成…」这条理解文案：给用户一眼看得懂的复述，而不是英文标签。
export function understandingLine(c, text) {
  const raw = (c.keywords || []).filter(Boolean);
  // 只展示完整词块，不展示切出来的二字碎片：「年体」「闻应」「不结合体检报告」这种
  // 看着像乱码，也是他说「乱乱的」的一部分（2026-11-19）。
  const full = raw.filter((k) => k.length >= 3 && !raw.some((o) => o !== k && o.length > k.length && o.includes(k)));
  const kw = (full.length ? full : raw).slice(0, 2).join("、");
  if (c.intent === "remind") {
    const r = c.reminder || {};
    const topic = r.whenLabel || r.title || r.ask || "";
    return topic ? "记录 · 待办 · " + topic : "记录 · 待办";
  }
  if (c.intent === "correct") {
    const k = c.correction || {};
    return k.oldText && k.newText ? "更正 · " + k.oldText + " → " + k.newText : "更正 · 等你说改哪条";
  }
  if (c.intent === "record") {
    return "记录 · " + (RECORD_LABELS[c.record_kind] || "当下");
  }
  const topic = c.rewritten || (kw ? "关键词：" + kw : "");
  const head = c.intent === "query" ? "查询"
    : c.intent === "ask" ? "问答"
    : c.intent === "remind" ? "记录 · 待办"
    : "问答 · 执行";
  return topic ? head + " · " + topic : head;
}

// 32 位 FNV-1a：只做缓存键，不用于安全场景（安全场景一律 sha256Hex）。
export function simpleHash(s) {
  let h = 0x811c9dc5;
  const str = String(s || "");
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
