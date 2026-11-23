// 回忆录查漏补缺（Task #35，2026-11-21）
//
// Owner 的原始主张：「反复咀嚼我的个人口述回忆录原文 → 人物/时间/事件档案 →
// 匹配微信、账单等多维度信息 → 整合」，以及「在我的回忆录中查漏补缺，看我缺的
// 时间线、缺的细节（听歌历程、性爱历程、学习历程、爱好历程…），这才是真的需要
// 在 UI 重点展示、帮助我输入的」。
//
// 这个模块把「缺什么」变成可计算的事实：人生阶段 × 主题维度，每格用库里真实
// 存在的数据打分（事件数 / L0 原文提及 / 微信按年对齐 / 账单按年对齐），空格
// 自动变成一条引导提问写进 lifeos_gap(kind='recall')，用户在今天页回答一句
// 就走统一写入口入档（answer_inbox_id）。回答本身又是新的咀嚼素材。
//
// 红线：这里只做「发现空白 + 提问」，绝不编造内容；候选进 pending，确认权只在人。
import { beijingDate } from "./health.js";

// 人生阶段：以本人回忆里自己说过的节点为准（1995 出生、2008 小学毕业、
// 2011 升初三前学竹笛、2014 艺考、2015 入江南大学、2019 前后毕业工作）。
export const LIFE_STAGES = [
  { name: "童年", y0: 1995, y1: 2002, cue: "出生到上小学前：最早的记忆、家、幼儿园" },
  { name: "小学", y0: 2003, y1: 2008, cue: "小学六年：转学金色港湾、启蒙的老师同学" },
  { name: "初中", y0: 2009, y1: 2011, cue: "初中：开始学竹笛、最初的喜欢" },
  { name: "高中", y0: 2012, y1: 2014, cue: "高中与艺考：六中、培训、联考" },
  { name: "大学", y0: 2015, y1: 2018, cue: "江南大学四年：室友、恋爱、挂科、游戏" },
  { name: "毕业—2019", y0: 2019, y1: 2019, cue: "毕业到回山东：第一份工作、租房" },
  { name: "2020—2022", y0: 2020, y1: 2022, cue: "疫情三年：换工作、感情、买房决定" },
  { name: "2023至今", y0: 2023, y1: 2026, cue: "这几年：婚姻、孩子、文化宫工作、财务" }
];

// 主题维度 = Owner 点名的历程 + 档案已有维度。pats 用于在文本里找「这个话题出现过」。
export const RECALL_DIMS = [
  { key: "music", cn: "听歌历程", pats: ["听歌", "耳机", "MP3", "周杰伦", "磁带", "演唱会", "网易云", "QQ音乐", "歌手", "单曲循环"] },
  { key: "love", cn: "恋爱与性", pats: ["暗恋", "喜欢过", "女朋友", "恋爱", "分手", "表白", "开房", "相亲"] },
  { key: "study", cn: "学习升学", pats: ["考试", "高考", "中考", "艺考", "成绩", "录取", "考研", "考证", "专升本"] },
  { key: "hobby", cn: "爱好历程", pats: ["竹笛", "篮球", "足球", "游泳", "游戏", "健身", "跑步", "钓鱼", "摄影"] },
  { key: "friend", cn: "朋友人际", pats: ["兄弟", "室友", "同学", "朋友", "聚会", "喝酒", "绝交"] },
  { key: "family", cn: "家庭亲人", pats: ["爷爷", "奶奶", "姥姥", "姥爷", "姐姐", "弟弟", "爸妈", "家里"] },
  { key: "money", cn: "钱与工作", pats: ["工资", "房租", "辞职", "创业", "买房", "攒钱", "上班", "面试"] },
  { key: "travel", cn: "旅行移动", pats: ["旅游", "火车", "飞机", "海南", "青岛", "北京", "山东", "去了趟"] }
];

// 覆盖打分：只算「真正匹配这个维度」的证据。
// 2026-11-21 第一版用阶段级事件总数，童年有 2 条杂事就把「听歌历程」染成有记录——
// 用户点名要看的就是这种格子，必须按维度关键词逐条匹配，否则整张表全是绿的、板块失去意义。
//   dimEvents   事件正文含该维度关键词（且落在阶段年份内）
//   memoirHits  L0 原文同时含维度关键词与阶段锚（×2：口述原文是最强证据）
//   微信/账单只做阶段级旁证（低权重），它们按年对齐、分不出主题。
export function scoreCell(cell) {
  const c = cell || {};
  // 微信/账单是阶段级旁证、分不出主题维度，不参与打分（第一版让旁证把全表抬成 rich）。
  // memoir_near 是「独立原文份数」：一份文件提到=1（thin，仍会问——历程需要多源交叉），
  // 多份都提=ok。Owner 关心的是"听歌历程"这类编年级记录，孤证不该染绿。
  const s = (Number(c.dim_events) || 0) + (Number(c.memoir_near) || 0);
  if (s >= 3) return { level: "rich", score: s };
  if (s >= 2) return { level: "ok", score: s };
  if (s >= 1) return { level: "thin", score: s };
  return { level: "blank", score: 0 };
}

// 一条记录（事件/文本）里是否提到这个维度。
function textHasDim(text, pats) {
  const t = String(text || "");
  for (const p of pats) { if (t.includes(p)) return true; }
  return false;
}

// 阶段年份是否落在事件/文档的年份桶里。
function inStage(yearStr, st) {
  const y = Number(String(yearStr || "").slice(0, 4));
  return Number.isFinite(y) && y >= st.y0 && y <= st.y1;
}

// L0 原文邻近匹配：按「每份原文 × 每个阶段」拼锚点窗口串（阶段名/年份 ±400 字），
// 主题词落在窗口内的那份原文计数。为什么必须邻近+分份：口述原文一份就 8–10 万字，
// 「含主题词」+「全文任意位置出现过年份」几乎恒真——前两版分别栽在窗口太松与
// 二值化太粗上（全 blank → 全 rich）；孤证一份算 thin，多份互证才算 ok。
function stageWindows(texts, st) {
  const anchors = [st.name];
  for (let y = st.y0; y <= st.y1; y++) anchors.push(String(y));
  const WIN = 400;
  const perDoc = [];
  for (const t of texts) {
    const parts = [];
    for (const a of anchors) {
      let from = 0;
      for (;;) {
        const ai = t.indexOf(a, from);
        if (ai < 0) break;
        parts.push(t.slice(Math.max(0, ai - WIN), Math.min(t.length, ai + a.length + WIN)));
        from = ai + a.length;
        if (parts.length > 80) break; // 年份数字出现极多，封顶防爆内存
      }
      if (parts.length > 80) break;
    }
    if (parts.length) perDoc.push(parts.join("\n"));
  }
  return perDoc;
}

// 纯函数：由原始行算出矩阵。单测直接喂行，不碰数据库。
// eventRows: [{date,title,notes,category}]（已限定近 600 条）；
// wechatYears/billYears: [{y,n}]（旁证，不参与打分）；l0Texts: [{content}]。
export function buildMatrix({ eventRows, wechatYears, billYears, l0Texts }) {
  const yearCount = (rows) => {
    const m = {};
    for (const r of rows || []) if (r && r.y) m[String(r.y).slice(0, 4)] = Number(r.n) || 0;
    return m;
  };
  const wxY = yearCount(wechatYears), blY = yearCount(billYears);
  const sumBy = (m, st) => Object.entries(m).reduce((s, [y, n]) => s + (inStage(y, st) ? n : 0), 0);
  const texts = (l0Texts || []).map((t) => String((t && t.content) || t || ""));
  const events = (eventRows || []).filter((e) => e && e.date);
  const cells = [];
  for (const st of LIFE_STAGES) {
    const stageEvents = events.filter((e) => inStage(e.date, st));
    const wins = stageWindows(texts, st);
    for (const d of RECALL_DIMS) {
      const dimEvents = stageEvents.filter((e) =>
        textHasDim((e.title || "") + " " + (e.notes || "") + " " + (e.category || ""), d.pats)).length;
      const memoirNearDocs = wins.reduce((n, w) => n + (textHasDim(w, d.pats) ? 1 : 0), 0);
      const cell = {
        stage: st.name, dim: d.key, dim_cn: d.cn, cue: st.cue,
        dim_events: dimEvents, stage_events: stageEvents.length,
        memoir_near: memoirNearDocs,
        wechat: sumBy(wxY, st), bills: sumBy(blY, st)
      };
      cell.cover = scoreCell(cell);
      cells.push(cell);
    }
  }
  return cells;
}

// 提问话术：空白格按维度给一句具体、可回答的引导（避免"讲讲你的XX"这种大空话）。
export function gapQuestion(st, d, ev) {
  const win = st.y0 === st.y1 ? st.y0 + " 年" : st.y0 + "–" + st.y1 + " 年";
  const byDim = {
    music: "那几年你听谁的歌、用什么听（MP3/电脑/手机）？有没有一首歌让你一想就回到那段时间？",
    love: "那几年有没有让你记到现在的人或事？哪怕只记得一个名字、一个场景都行。",
    study: "那几年最重要的几次考试/升学决定，结果怎样、当时谁陪着你？",
    hobby: "那几年你把时间花在哪件事上最久？从什么时候开始、什么时候放下的？",
    friend: "那几年走得最近的朋友是谁？你们常一起干什么，后来怎么散的？",
    family: "那几年家里发生过什么大事？爸妈/老人在你记忆里是什么样子？",
    money: "那几年你的钱花在哪、谁发工资给你？有没有一次决定跟钱直接有关？",
    travel: "那几年你去过最远的地方是哪里、怎么去、跟谁？"
  };
  return st.name + "（" + win + "）几乎没有「" + d.cn + "」的记录。" + (byDim[d.key] || "补几句那段时间的事？");
}

// P2（2026-11-22）：补问题的优先级——最容易回答的维度先问（听歌/学习/旅行…），
// 恋爱/性这类最私密的排最后。每天最多补 8 条，所以顺序直接决定用户先看到什么。
// P3（2026-11-23）：这份顺序升为**唯一本体**（recallEaseRank 也搬了进来）——
// lifeos-kit 从这里 re-export（旧调用零改动），interview.js 直接 import 这里。
// 以前两处各有一份导致要么成环要么漂移，现在依赖方向只有  kit→recall-gaps、interview→recall-gaps。
export const RECALL_EASE_ORDER = ["music", "study", "travel", "friend", "hobby", "family", "money", "love"];

// recall 问题按"最容易回答先问"排序的打分函数（0 最好答；非 recall 返回 999 不参与重排）。
export function recallEaseRank(g) {
  if (!g || g.kind !== "recall") return 999;
  const d = String(g.domain || "");
  const i = RECALL_EASE_ORDER.indexOf(d);
  if (i >= 0) return i;
  // domain 不是标准维度 key 时，用问题文本兜底识别
  const q = String(g.question || "");
  for (let j = 0; j < RECALL_EASE_ORDER.length; j++) {
    const kw = { music: "歌", study: "考试", travel: "旅行", friend: "朋友", hobby: "爱好", family: "家里", money: "工资", love: "恋爱" }[RECALL_EASE_ORDER[j]];
    if (kw && q.includes(kw)) return j;
  }
  return RECALL_EASE_ORDER.length;
}

export function recallInsertOrder(cells) {
  const rank = (c) => { const i = RECALL_EASE_ORDER.indexOf(c.dim); return i < 0 ? 99 : i; };
  return (cells || []).slice().sort((a, b) => rank(a) - rank(b));
}

// 主入口：读真实数据 → 算矩阵 → 空白/稀薄格补一行 lifeos_gap(kind='recall')。
// 幂等：question 全文唯一（hint 存 stage|dim）。每天最多补 8 条，防一次刷屏。
export async function syncRecallGaps(env, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const now = Number(opts.now) || Date.now();
  const day = beijingDate(now);
  const at = new Date(now).toISOString();
  let eventRows = [], wechatYears = [], billYears = [], l0Texts = [];
  try {
    // 带正文的事件行（600 条上限足够覆盖 1995–2026 全部现存 130 条），
    // 打分时按维度关键词逐条匹配——总数聚合会掩盖「这个主题一条都没有」的事实。
    eventRows = (await env.DB.prepare(
      "SELECT date, title, notes, category FROM lifeos_event WHERE COALESCE(deleted_at,'')='' AND date IS NOT NULL ORDER BY date DESC LIMIT 600"
    ).all()).results || [];
  } catch {}
  try {
    wechatYears = (await env.DB.prepare(
      "SELECT substr(occurred_at,1,4) AS y, COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')='' AND category='微信' AND occurred_at IS NOT NULL GROUP BY y"
    ).all()).results || [];
  } catch {}
  try {
    billYears = (await env.DB.prepare(
      "SELECT substr(occurred_at,1,4) AS y, COUNT(*) AS n FROM documents WHERE COALESCE(deleted_at,'')='' AND category='账单' AND occurred_at IS NOT NULL GROUP BY y"
    ).all()).results || [];
  } catch {}
  try {
    // L0 原文只 6 份，直接全量拿；以后多了改成按阶段窗口取段
    l0Texts = (await env.DB.prepare(
      "SELECT substr(content,1,40000) AS content FROM documents WHERE COALESCE(deleted_at,'')='' AND batch_id='memoir_l0_20261121'"
    ).all()).results || [];
  } catch {}
  const cells = buildMatrix({ eventRows, wechatYears, billYears, l0Texts });
  const blanks = cells.filter((c) => c.cover.level === "blank" || c.cover.level === "thin");
  // 只补真正没问过的（question 唯一），已回答的不再骚扰
  let inserted = 0;
  const asked = await env.DB.prepare(
    "SELECT hint, status FROM lifeos_gap WHERE kind='recall'"
  ).all().then((r) => (r && r.results) || []).catch(() => ({ results: [] }));
  const askedMap = {};
  for (const a of (asked.results || asked || [])) askedMap[a.hint] = a.status;
  for (const c of recallInsertOrder(blanks).slice(0, 24)) {
    const hint = c.stage + "|" + c.dim;
    if (askedMap[hint]) continue; // 问过（含已回答）都不再插
    const st = LIFE_STAGES.find((s) => s.name === c.stage);
    const d = RECALL_DIMS.find((x) => x.key === c.dim);
    const q = gapQuestion(st, d, c);
    try {
      await env.DB.prepare(
        "INSERT INTO lifeos_gap (kind,domain,question,hint,status,created_at) VALUES ('recall',?1,?2,?3,'pending',?4)"
      ).bind(c.dim, q, hint, at).run();
      inserted++;
      if (inserted >= (Number(opts.maxInsert) || 8)) break;
    } catch { break; }
  }
  const pending = await env.DB.prepare(
    "SELECT id, domain, question, hint, created_at FROM lifeos_gap WHERE kind='recall' AND status='pending' ORDER BY id LIMIT 24"
  ).all().then((r) => (r && r.results) || []).catch(() => []);
  return { ok: true, day, cells, blanks: blanks.length, inserted, pending };
}
