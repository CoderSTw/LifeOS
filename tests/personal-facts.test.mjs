// V6.2 · 个人事实查询层回归测试
// 全部用合成数据 + 假 DB，不碰生产；年龄由传入的"今天"算出，绝不写死结果。
import assert from "node:assert/strict";
import { computeAge, birthFromIdNumber, birthFromText, detectFactIntent, factTerms, createPersonalFacts } from "../src/personal-facts.js";
import { ageAnswerFromPinned, tryFactAnswer } from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(() => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; });

// —— 纯函数：周岁 ——
await t("生日已过：按今年减出生年", () => {
  const a = computeAge("1995-08-11", "2026-11-02");
  assert.equal(a.kind, "exact");
  assert.equal(a.years, 31);
  assert.equal(a.hadBirthday, true);
  assert.equal(a.next_birthday, "8-11/2027");
  assert.equal(a.turning, 32);
});
await t("生日还没到：必须少一岁", () => {
  const a = computeAge("1995-08-11", "2026-05-01");
  assert.equal(a.years, 30);
  assert.equal(a.hadBirthday, false);
  assert.equal(a.next_birthday, "8-11/2026");
});
await t("生日正好是今天：算已过", () => {
  assert.equal(computeAge("1995-08-11", "2026-08-11").years, 31);
});
await t("只有出生年份：只给范围，不给精确值", () => {
  const a = computeAge("1995", "2026-11-02");
  assert.equal(a.kind, "range");
  assert.deepEqual([a.min, a.max], [30, 31]);
  assert.match(a.basis, /只有出生年份/);
});
await t("只到月份：标 year_month 并说明可能差 1 岁", () => {
  const a = computeAge("1995-08", "2026-11-02");
  assert.equal(a.kind, "year_month");
  assert.equal(a.years, 31);
});
await t("日期不可解析时不编造年龄", () => {
  assert.equal(computeAge("不详", "2026-11-02"), null);
});

// —— 纯函数：从证件与正文提取 ——
await t("身份证号可派生出生日期，但函数不返回号码本身", () => {
  assert.equal(birthFromIdNumber("410821199507160090"), "1995-07-16");
  assert.equal(birthFromIdNumber("410821199513160090"), null); // 月份 13 非法
  assert.equal(birthFromIdNumber("abc"), null);
});
await t("正文里的「出生于1995年8月11日」能被识别", () => {
  const b = birthFromText("我出生于1995年8月11日，在北京海淀");
  assert.equal(b.date, "1995-08-11");
  assert.equal(b.precision, "day");
  assert.equal(birthFromText("我出生于1995年").precision, "year");
});

// —— 年龄直答：小抄出生日期优先于检索片段 ——
function fakePinnedEnv(rows) {
  return {
    DB: {
      prepare() {
        return {
          bind() { return this; },
          async all() { return { results: rows }; },
          async first() { return null; }
        };
      }
    }
  };
}
await t("年龄：小抄的出生日期 + 今天 = 31 周岁，旧聊天里的 26 不能采信", async () => {
  const rows = [{ fact_key: "出生|生日|哪年出生|生于",
    value: "你生于 1995-08-11（公历，北京海淀，酉时）。身份证上写 1995-07-16，写的是当天的阴历生日。" }];
  const hit = ageAnswerFromPinned(rows, "2026-11-14");
  assert.ok(hit);
  assert.match(hit.answer, /31 周岁/);
  assert.doesNotMatch(hit.answer, /26/);
  const r = await tryFactAnswer(fakePinnedEnv(rows), "我多少岁了");
  assert.equal(r.retrieval, "pinned_fact_age");
  assert.equal(r.model_used, "none");
  assert.match(r.answer, /31 周岁/);
});
await t("年龄：不把「房子多大」误当成年龄", async () => {
  const rows = [{ fact_key: "出生|生日|生于", value: "1995-08-11" }];
  const r = await tryFactAnswer(fakePinnedEnv(rows), "我买的房子多大");
  assert.equal(r, null);
});
await t("年龄：不把「我老婆多少岁」答成用户自己的年龄", async () => {
  const rows = [{ fact_key: "出生|生日|生于", value: "1995-08-11" }];
  const r = await tryFactAnswer(fakePinnedEnv(rows), "我老婆多少岁");
  assert.notEqual(r && r.retrieval, "pinned_fact_age");
  assert.doesNotMatch(String(r && r.answer || ""), /31 周岁/);
});

// —— 意图识别 ——
await t("年龄类问法识别为 age，而不是靠关键词碰运气", () => {
  for (const q of ["我今年多少岁？", "我现在几岁了", "我的年龄多大", "我多大年纪了"]) {
    const i = detectFactIntent(q);
    assert.equal(i.key, "age", q);
  }
});
await t("出生/上学/考公/父母/工作/房产都能识别", () => {
  assert.equal(detectFactIntent("我出生于哪一年").key, "birth");   // 出生类：只报日期，不做周岁
  assert.equal(detectFactIntent("我今年多少岁了").key, "age");     // 同时命中出生与岁 → 按年龄算
  assert.equal(detectFactIntent("我什么时候上的大学").key, "school_start");
  assert.equal(detectFactIntent("我什么时候开始准备考公").key, "exam_prep");
  assert.equal(detectFactIntent("我父母叫什么").key, "parents");
  assert.equal(detectFactIntent("我过去在哪些地方工作过").key, "work_history");
  assert.equal(detectFactIntent("我什么时候买的房").key, "house");
  assert.equal(detectFactIntent("今天天气怎么样"), null, "非个人事实问题不该被误判");
  assert.equal((detectFactIntent("我什么时候上的大学") || {}).key, "school_start");
});
await t("检索词用档案里真实存在的说法，不是用户原词", () => {
  const terms = factTerms("age", "我今年多少岁");
  assert.ok(terms.includes("出生"), "必须包含「出生」");
  assert.equal(terms.includes("多少岁"), false, "用户原词「多少岁」在档案里根本不存在");
});

// —— 带假 DB 的完整检索 ——
function fakeDb(rows) {
  return {
    async all(sql) {
      if (/FROM pinned_facts/.test(sql)) return rows.pf || [];
      if (/FROM lifeos_event/.test(sql)) return rows.events || [];
      if (/FROM lifeos_evidence/.test(sql)) return rows.evidences || [];
      if (/FROM lifeos_document/.test(sql) || /FROM documents/.test(sql)) return rows.docs || [];
      if (/FROM lifeos_person/.test(sql)) return rows.persons || [];
      return [];
    },
    async first(sql) { return (await this.all(sql))[0] || null; }
  };
}
const mk = (rows, todayISO) => createPersonalFacts({
  all: (sql) => fakeDb(rows).all(sql), first: (sql) => fakeDb(rows).first(sql), today: () => todayISO
});

await t("一页小抄的出生日期（lifeos_event 空壳时）仍能算出周岁", async () => {
  const pf = mk({ pf: [{ fact_key: "出生|生日|哪年出生|生于",
    value: "你生于 1995-08-11（公历，北京海淀，酉时）。身份证上写 1995-07-16，写的是当天的阴历生日。" }] }, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.equal(r.tier, "confirmed");
  assert.match(r.statement, /31 周岁/);
  assert.equal(r.computed.birth, "1995-08-11");
  assert.ok(r.searched.some((s) => s.table === "pinned_facts" && s.matched >= 1));
});

await t("已确认出生事件 → 直接给周岁并附计算依据与来源 ID", async () => {
  const pf = mk({ events: [{ event_id: "EVT-1", title: "出生于北京海淀", date: "1995-08-11", date_precision: "day",
    category: "人生起点", status: "confirmed", provenance: "本人记忆 + 官方文件", confidence: "A+C", source_ref: "SELF-1", notes: null }] }, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.equal(r.tier, "confirmed");
  assert.match(r.statement, /31 周岁/);
  assert.equal(r.computed.years, 31);
  assert.match(r.computed.basis, /今年生日已过/);
  assert.equal(r.evidence[0].id, "EVT-1");
  assert.equal(r.evidence[0].table, "lifeos_event");
  assert.ok(r.searched.find((s) => s.table === "lifeos_event").matched >= 1);
});
await t("只有出生年份 → 只给范围，不给单一数字", async () => {
  const pf = mk({ events: [{ event_id: "EVT-2", title: "出生", date: "1995", date_precision: "year",
    category: "人生起点", status: "confirmed", provenance: "本人记忆", confidence: null, source_ref: null, notes: null }] }, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.match(r.statement, /30–31 岁/);
  assert.doesNotMatch(r.statement, /你现在 31 岁/);
});
await t("两个出生日期间 → 报冲突，两版都留，不替用户选", async () => {
  const pf = mk({
    events: [{ event_id: "EVT-3", title: "出生于北京海淀", date: "1995-08-11", date_precision: "day",
      category: "人生起点", status: "confirmed", provenance: "本人记忆", confidence: null, source_ref: null, notes: null }],
    evidences: [{ evd_id: "EVD-1", title: "本人身份证号 410821199507160090", evidence_type: "证件", date: null,
      original_location: "扫描件", notes: null }]
  }, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.deepEqual(r.all_dates, ["1995-07-16", "1995-08-11"]);
  assert.match(r.conflict_note, /两版都保留/);
  assert.match(r.conflict_note, /1995-07-16/);
  assert.doesNotMatch(JSON.stringify(r.evidence), /410821199507160090/, "绝不能把身份证号回显出来");
  assert.match(JSON.stringify(r.conflict_note), /号码已隐藏|EVD-1/);
});
await t("完全没有出生证据 → 说未命中而不是让用户提供已有信息", async () => {
  const pf = mk({}, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.equal(r.tier, "not_found");
  assert.match(r.statement, /本次在一页小抄、事件、证据、文档四层都没有检索到/);
  assert.match(r.uncertainty, /本次检索未命中/);
  assert.doesNotMatch(r.statement + r.uncertainty, /请提供你的出生日期/);
});
await t("只有文档正文表述 → 标为待确认，不冒充已确认事实", async () => {
  const pf = mk({ docs: [{ doc_id: "DOC-9", title: "回忆录", path: "01/回忆录.md",
    body: "我出生于1995年8月11日" }] }, "2026-11-02");
  const r = await pf.answerAge(false);
  assert.equal(r.tier, "text_only");
  assert.match(r.statement, /待你确认/);
});
await t("大学入学：事件层没有时，用证据层原始材料回答并标推算", async () => {
  // 假 DB 返回的是 SQL 别名后的列名（id/name/kind/...），与真实 D1 一致
  const pf = mk({
    events: [],
    evidences: [
      { id: "EVD-2026-0011", name: "2013 年河南省高考成绩证书", date: "2013", kind: "证书", status: "evidence", provenance: "扫描件", excerpt: "" },
      { id: "EVD-2026-0010", name: "大学回忆口述：入学—大四上", date: "2013-09", kind: "口述", status: "evidence", provenance: "便签", excerpt: "" }
    ],
    docs: []
  }, "2026-11-02");
  const r = await pf.answerFact("school_start", "我什么时候上的大学");
  assert.equal(r.tier, "evidence_only");
  assert.match(r.statement, /证据层有原始材料/);
  assert.match(r.statement, /2013/);
  assert.match(r.uncertainty, /不当作已确认事实/);
  assert.equal(r.counts.evidence, 2);
});
await t("父母：直接读人物表登记值", async () => {
  const pf = mk({
    events: [], evidences: [], docs: [],
    persons: [{ id: "PER-0001", name: "张莉", date: null, kind: "母亲", status: "active", provenance: "本人记忆", excerpt: null }]
  }, "2026-11-02");
  const r = await pf.answerFact("parents", "我母亲是谁");
  assert.equal(r.tier, "confirmed");
  assert.match(r.statement, /张莉/);
  assert.match(r.statement, /PER-0001/);
});
await t("工作经历：多条已确认事件按时间排列", async () => {
  const pf = mk({
    events: [
      { id: "EVT-A", name: "考入新乡县职工学校——第一份编制工作", date: "2021-12-15", precision: "day", kind: "工作", status: "confirmed", provenance: "官方文件", excerpt: "" },
      { id: "EVT-B", name: "考入青岛市工人文化宫音乐教学岗", date: "2022-06-25", precision: "range", kind: "工作", status: "confirmed", provenance: "官方文件", excerpt: "" }
    ], evidences: [], docs: []
  }, "2026-11-02");
  const r = await pf.answerFact("work_history", "我过去在哪些地方工作过");
  assert.equal(r.tier, "confirmed");
  assert.match(r.statement, /2021-12-15/);
  assert.match(r.statement, /2022-06-25/);
  assert.ok(r.statement.indexOf("2021-12-15") < r.statement.indexOf("2022-06-25"), "应按时间先后");
});
await t("检索全空时不得说成「全库不存在」", async () => {
  const pf = mk({}, "2026-11-02");
  const r = await pf.answerFact("house", "我什么时候买的房");
  assert.equal(r.tier, "not_found");
  assert.match(r.uncertainty, /不等于「全库不存在」/);
});

await t("路由：个人经历类问法绝不能被当成「通用问题」跳过档案", async () => {
  const { routeByHeuristic } = await import("../src/assistant-tools.js");
  for (const q of ["我过去在哪些地方工作过？", "我今年多少岁？", "我什么时候上的大学", "我父母叫什么名字", "我哪一年买的房"]) {
    const r = routeByHeuristic(q);
    assert.equal(r.archive, true, q + " 必须读档案");
    assert.equal(r.general, false, q + " 不该被归为通用问题");
  }
  const g = routeByHeuristic("帮我把这句话翻译得更礼貌一点");
  assert.equal(g.archive, false, "真正的通用问题才允许不读档案");
});
await t("路由：事实意图会带上结构化检索工具", async () => {
  const { routeByHeuristic } = await import("../src/assistant-tools.js");
  const r = routeByHeuristic("我今年多少岁？");
  assert.equal(r.fact_intent, "age");
  assert.ok(r.tools.some((x) => x.name === "archive.facts"), "必须先给结构化事实工具");
});

await t("问大学入学时不把初中录取事件当答案（主题不符要排除）", async () => {
  const pf = mk({
    events: [{ id: "EVT-J", name: "另有一所初中也录取本人（凭奖章可直接入学）", date: "2005", precision: "approximate", kind: "教育", status: "confirmed", provenance: "本人记忆", excerpt: "" }],
    evidences: [{ id: "EVD-2026-0011", name: "2013 年河南省高考成绩证书", date: "2013", kind: "证书", status: "evidence", provenance: "扫描件", excerpt: "" }],
    docs: []
  }, "2026-11-02");
  const r = await pf.answerFact("school_start", "我什么时候上的大学");
  assert.notEqual(r.tier, "confirmed", "初中事件不能回答大学入学");
  assert.match(r.statement, /2013/);
  assert.match(r.statement, /推算/);
});

console.log("personal-facts: " + n + " 项通过" + (bad ? "，" + bad + " 项失败" : ""));
if (bad) process.exitCode = 1;
