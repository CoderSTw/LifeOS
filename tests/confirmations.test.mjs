// P1-5 确认中心逻辑视图单测：纯函数 + 假桥接，不连库、不 import lifeos-kit（避长依赖链）。
import assert from "node:assert/strict";
import {
  classifyImpact, isLowRiskAdoptable, confirmationsList,
  confirmationDecide, adoptLowRiskBatch, undoConfirmBatch, dismissDropProposals,
  eventMergeDups, recycleJunkCard
} from "../src/confirmations.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// ---------------------------------------------------------------- 假数据与假桥接
const PROPS = [
  { id: 1, fact_key: "常用手机", value: "iPhone 15", sources: 2, audit_json: '{"verdict":"adopt","score":90}',
    evidence_json: '[{"title":"回忆录一"}]', created_at: "2026-11-22 01:00:00", status: "pending" },
  { id: 2, fact_key: "体重", value: "70公斤", sources: 1, audit_json: '{"verdict":"adopt","score":90}',
    evidence_json: '[]', created_at: "2026-11-21 01:00:00", status: "pending" },       // sources=1 不低风险
  { id: 3, fact_key: "婚姻状况", value: "已婚", sources: 3, audit_json: '{"verdict":"adopt","score":95}',
    evidence_json: '[{"title":"微信"}]', created_at: "2026-11-20 01:00:00", status: "pending" }, // 高危拦截
  { id: 4, fact_key: "爱好", value: "登山", sources: 2, audit_json: '{"verdict":"doubt","score":30}',
    evidence_json: '[]', created_at: "2026-11-19 01:00:00", status: "pending" },       // doubt 不低风险
  { id: 5, fact_key: "性别", value: "男", sources: 9, audit_json: '{"verdict":"adopt","score":99}',
    evidence_json: '[]', created_at: "2026-11-18 01:00:00", status: "pending" }        // 垃圾值直接不进中心
];
const EVENTS = [
  { event_id: "EV-1", title: "做了胃镜", date: "2026-05-01", category: "健康", notes: "结果正常",
    evidence_json: '[{"doc_id":"d1","title":"报告"}]', confidence: "mid", created_at: "2026-11-21" },
  { event_id: "EV-2", title: "换工作", date: "2026-07-01", category: "工作", notes: "调入新部门",
    evidence_json: '[]', confidence: "high", created_at: "2026-11-22" }
];
const CARDS = [
  { id: 7, kind: "user_report", original_text: "AI把妈名字安到配偶", ai_claim: "这条回答不对",
    status: "pending", created_at: "2026-11-22 10:00:00" }
];

function makeKit() {
  const decided = [];
  return {
    decided,
    async all(env, sql) {
      if (/pinned_proposal/.test(sql)) return PROPS;
      if (/lifeos_event/.test(sql)) return EVENTS;
      if (/confirm_cards/.test(sql)) return CARDS;
      if (/lifeos_confirm_batch/.test(sql)) return makeKit._batchRows || [];
      return [];
    },
    async one(env, sql, ...binds) {
      if (/FROM pinned_proposal WHERE id/.test(sql)) return PROPS.find((p) => p.id === binds[0]) || null;
      if (/lifeos_confirm_batch/.test(sql)) return null;
      return null;
    },
    async run(env, sql, ...binds) {
      (makeKit._writes = makeKit._writes || []).push({ sql, binds });
      return { success: true };
    },
    isJunkProposalValue(v) { return /^(男|女|我|你|他|她|它|对方|本人)$/.test(String(v).trim()); },
    async proposalDecide(env, body) { decided.push(["prop", body.id, body.action]); return { ok: true }; },
    async eventDecide(env, body) { decided.push(["event", body.event_id, body.action]); return { ok: true }; },
    async confirmDecide(env, body) { decided.push(["card", body.id, body.action]); return { ok: true }; },
    async pinnedSet(env, body) { decided.push(["pin", body.fact_key, body.remove ? "remove" : "set"]); return { ok: true }; }
  };
}

// ---------------------------------------------------------------- 影响级别
await t("健康/财务/身份类判 high，一般事实判 mid", () => {
  assert.equal(classifyImpact("fact", { fact_key: "血压", value: "130/85" }), "high");
  assert.equal(classifyImpact("fact", { fact_key: "婚姻状况", value: "已婚" }), "high");
  assert.equal(classifyImpact("fact", { fact_key: "常用手机", value: "iPhone 15" }), "mid");
  assert.equal(classifyImpact("event", { category: "健康" }), "high");
  assert.equal(classifyImpact("event", { category: "工作" }), "mid");
  assert.equal(classifyImpact("correction", { ai_claim: "这条回答不对" }), "mid");
});

await t("低风险=adopt≥80+双来源+值≤30字+非高危，五道门槛缺一不可", () => {
  assert.equal(isLowRiskAdoptable({ sources: 2, value: "iPhone 13" }, { audit: { verdict: "adopt", score: 80 }, impact: "mid" }), true);
  assert.equal(isLowRiskAdoptable({ sources: 2, value: "iPhone 13" }, { audit: { verdict: "adopt", score: 70 }, impact: "mid" }), false); // 分不够
  assert.equal(isLowRiskAdoptable({ sources: 1, value: "iPhone 13" }, { audit: { verdict: "adopt", score: 90 }, impact: "mid" }), false); // 来源不够
  assert.equal(isLowRiskAdoptable({ sources: 3, value: "已婚" }, { audit: { verdict: "adopt", score: 95 }, impact: "high" }), false);   // 高危
  assert.equal(isLowRiskAdoptable({ sources: 2 }, { audit: null, impact: "mid" }), false);                                              // 未预检
  const long = "x".repeat(31);
  assert.equal(isLowRiskAdoptable({ sources: 2, value: long }, { audit: { verdict: "adopt", score: 90 }, impact: "mid" }), false);      // 超长句
});

// ---------------------------------------------------------------- 统一列表
const kit = makeKit();
const list = await confirmationsList({}, kit, { limit: 10 });
await t("三表合成统一卡片形状，高危置顶，垃圾值不进中心", () => {
  assert.equal(list.total_pending, 7);   // 提案 4 条（id5 垃圾被排除）+ 事件 2 + 卡 1
  const types = new Set(list.items.map((x) => x.item_id.split("#")[0]));
  assert.deepEqual([...types].sort(), ["card", "event", "fact"]);
  assert.ok(list.items.every((x) => !String(x.item_id).endsWith("#5")), "垃圾候选不该在");
  assert.equal(list.items[0].impact_level, "high", "高危必须排最前");
});
await t("counts 分型分档正确", () => {
  assert.equal(list.counts.fact, 4);
  assert.equal(list.counts.event, 2);
  assert.equal(list.counts.correction, 1);
  assert.equal(list.counts.high, 3, "婚姻状况提案 + 健康事件 + 含「配偶」的纠错卡");
  assert.equal(list.counts.low_risk, 1, "只有 id1 常用手机够低风险");
});

// ---------------------------------------------------------------- 处置路由
await t("decide 把统一动作路由回各表原生函数", async () => {
  const k = makeKit();
  await confirmationDecide({}, k, { item_id: "fact#1", action: "accept" });
  await confirmationDecide({}, k, { item_id: "event#EV-1", action: "accept" });
  await confirmationDecide({}, k, { item_id: "card#7", action: "reject" });
  assert.deepEqual(k.decided, [
    ["prop", 1, "accept"], ["event", "EV-1", "confirm"], ["card", 7, "reject"]
  ]);
});
await t("item_id 非法/动作非法直接拒，不碰任何表", async () => {
  const k = makeKit();
  const a = await confirmationDecide({}, k, { item_id: "bogus#1", action: "accept" });
  const b = await confirmationDecide({}, k, { item_id: "fact#1", action: "nuke" });
  assert.equal(a.ok, false); assert.equal(b.ok, false);
  assert.equal(k.decided.length, 0);
});
await t("source=auto 的机器路径一律拒绝（高影响必须人工）", async () => {
  const k = makeKit();
  const r = await confirmationDecide({}, k, { item_id: "card#7", action: "accept", source: "auto" });
  assert.equal(r.code, "high_impact_requires_human");
  assert.equal(k.decided.length, 0);
});

// ---------------------------------------------------------------- P1-11 人物候选
await t("人物分级：亲属/恋爱类 high，室友/同事类 mid", () => {
  assert.equal(classifyImpact("person", { relation: "配偶" }), "high");
  assert.equal(classifyImpact("person", { relation: "父母" }), "high");
  assert.equal(classifyImpact("person", { relation: "室友" }), "mid");
  assert.equal(classifyImpact("person", { relation: null }), "mid");
});
await t("统一列表纳入人物：真人候选进卡、假人名（男/女/我）就地剔除", async () => {
  const PERSONS = [
    { per_id: "P-1", canonical_name: "束磊", relation: "室友", first_seen: "2013", provenance: "夜间叙事抽取（AI）", evidence_json: '[{"title":"原话原件"}]', confidence: "low", created_at: "2026-11-22" },
    { per_id: "P-2", canonical_name: "王磊", relation: null, first_seen: null, provenance: "回忆录通读抽取（AI）", evidence_json: '[]', confidence: "low", created_at: "2026-11-21" },
    { per_id: "P-3", canonical_name: "女", relation: "助手/工作人员", first_seen: null, provenance: "夜间叙事抽取（AI）", evidence_json: '[]', confidence: "low", created_at: "2026-11-20" }
  ];
  const k = makeKit();
  k._persons = PERSONS;
  const origAll = k.all;
  k.all = async function (env, sql, ...b) {
    if (/lifeos_person/.test(sql)) return PERSONS;
    return origAll.call(this, env, sql, ...b);
  };
  const l = await confirmationsList({}, k, { limit: 650 });
  const personItems = l.items.filter((x) => x.item_type === "person");
  assert.equal(personItems.length, 2, "束磊/王磊进卡，「女」被假人名门禁剔除");
  assert.ok(l.items.find((x) => x.subject === "束磊" && x.item_id === "person#P-1"));
  assert.equal(l.counts.person, 2);
  // 假人名必须被就地标 rejected（写库留痕）
  const rej = (makeKit._writes || []).find((x) => /UPDATE lifeos_person SET status='rejected'/.test(x.sql));
  assert.ok(rej, "「女」必须被标 rejected 留痕");
});
await t("person# 处置路由到 personDecide 语义（accept 转正/reject 驳回）", async () => {
  const env = {
    DB: {
      prepare(sql) {
        const st = { binds: [], bind(...a) { st.binds = a; return st; }, async first() { return null; }, async run() { return { meta: { changes: 1 }, success: true }; } };
        return st;
      }
    }
  };
  const k = makeKit();
  const r1 = await confirmationDecide(env, k, { item_id: "person#P-1", action: "accept" });
  assert.equal(r1.ok, true); assert.equal(r1.status, "active", "采纳即转正，归一才认它");
  const r2 = await confirmationDecide(env, k, { item_id: "person#P-2", action: "reject" });
  assert.equal(r2.ok, true); assert.equal(r2.status, "rejected");
});

// ---------------------------------------------------------------- 批量采纳与撤销
// 治理第一轮：drop 档忽略（游标续跑 + 台账留痕，不碰小抄）
await t("dismiss-drop 每批≤20、写台账 before_status=pending、不碰小抄；回收卡有日配额", async () => {
  const dropRows = Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, fact_key: "k" + i, value: "v" + i }));
  const writes = [];
  const k = {
    async all(env, sql, ...binds) {
      if (/pinned_proposal/.test(sql) && /drop/.test(sql)) {
        const after = Number(binds[0]) || 0;
        return dropRows.filter((r) => r.id > after).slice(0, 20);
      }
      return [];
    },
    async one(env, sql) {
      // 当天已有回收卡数：返回 0（额度全给本批）
      if (/COUNT\(\*\) AS n FROM confirm_cards/.test(sql)) return { n: 0 };
      return null;
    },
    async run(env, sql, ...binds) { writes.push({ sql, binds }); return { success: true }; }
  };
  const r = await dismissDropProposals({}, k, { after_id: 0 });
  assert.equal(r.done, 20);
  assert.equal(r.has_more, true);
  assert.equal(r.after_id, 119);
  assert.match(r.batch_id, /^TRG-\d{14}$/);
  const ledger = writes.filter((w) => /lifeos_confirm_batch/.test(w.sql));
  assert.equal(ledger.length, 20, "每条一行台账");
  assert.equal(ledger[0].binds[4], "dismiss");
  assert.equal(ledger[0].binds[5], "pending");
  assert.equal(ledger[0].binds[6], 0, "wrote_fact 必须为 0（不碰小抄）");
  const cards = writes.filter((w) => /junk_recycle/.test(w.sql));
  assert.equal(cards.length, 10, "回收卡受日配额：本批只出 10 张（存量已被假数据占用为 0）");
  assert.match(cards[0].binds[1], /退回待确认清单/, "卡文案要说清留着会去哪");
});
await t("dismiss-drop 当天已有 10 张回收卡：一条不再出卡，台账照写", async () => {
  const dropRows = [{ id: 200, fact_key: "k", value: "v" }];
  const writes = [];
  const k = {
    async all(env, sql) { if (/pinned_proposal/.test(sql) && /drop/.test(sql)) return dropRows; return []; },
    async one(env, sql) { if (/COUNT\(\*\) AS n FROM confirm_cards/.test(sql)) return { n: 10 }; return null; },
    async run(env, sql, ...binds) { writes.push({ sql, binds }); return { success: true }; }
  };
  const r = await dismissDropProposals({}, k, { after_id: 0 });
  assert.equal(r.done, 1);
  assert.equal(writes.filter((w) => /junk_recycle/.test(w.sql)).length, 0, "配额满了不再出卡");
  assert.equal(writes.filter((w) => /lifeos_confirm_batch/.test(w.sql)).length, 1, "台账照写（不丢）");
});
await t("回收卡处置：accept=提案退回 pending；reject=提案维持 dismissed", async () => {
  const writes = [];
  const k = {
    async one(env, sql, ...b) {
      if (/FROM confirm_cards WHERE id/.test(sql)) {
        return { id: b[0], kind: "junk_recycle", status: "pending", context_text: '{"proposal_id":55}' };
      }
      if (/COUNT\(\*\) AS n FROM pinned_proposal/.test(sql)) return { n: 0 };
      return null;
    },
    async all() { return []; },
    async run(env, sql, ...binds) { writes.push({ sql, binds }); return { success: true }; }
  };
  const a = await recycleJunkCard({}, k, 77, "accept");
  assert.equal(a.ok && a.recycled, true);
  const back = writes.find((w) => /UPDATE pinned_proposal SET status='pending'/.test(w.sql));
  assert.ok(back && back.binds[0] === 55, "提案 55 退回 pending");
  const ok = writes.find((w) => /UPDATE confirm_cards SET status='accepted'/.test(w.sql));
  assert.ok(ok, "卡关账");
  const b = await recycleJunkCard({}, k, 77, "reject");
  assert.equal(b.ok && b.recycled, false);
  assert.ok(writes.find((w) => /UPDATE confirm_cards SET status='rejected'/.test(w.sql)));
});
await t("批量采纳只吃低风险（1条），写批次审计行，上限20", async () => {
  makeKit._writes = [];
  const k = makeKit();
  const r = await adoptLowRiskBatch({}, k, {});
  assert.equal(r.done, 1);
  assert.match(r.batch_id, /^CFB-\d{14}$/);
  assert.equal(k.decided[0][1], 1, "只采纳了 id1");
  const w = makeKit._writes.find((x) => /INSERT OR REPLACE INTO lifeos_confirm_batch/.test(x.sql));
  assert.ok(w, "必须先写批次审计行");
});
await t("撤销批次=移除小抄条目+提案退回 pending+台账标 undone", async () => {
  makeKit._writes = [];
  makeKit._batchRows = [{
    item_type: "fact", target_ref: "1", fact_key: "出生年份", before_status: "pending", wrote_fact: 1
  }];
  const k = makeKit();
  const r = await undoConfirmBatch({}, k, { batch_id: "CFB-X" });
  assert.equal(r.undone, 1);
  assert.deepEqual(k.decided[0], ["pin", "出生年份", "remove"]);
  const back = makeKit._writes.find((x) => /UPDATE pinned_proposal SET status/.test(x.sql));
  assert.equal(back.binds[0], "pending");
  makeKit._batchRows = [];
});

// ---------------------------------------------------------------- 事件重复合并（Owner 2026-11-24 批准）
// 假事件：A1/A2 指纹+日期同值（可并）；B1/B2 同指纹不同日期（泛标题两次发生，不可并）；
// C1 无重复。normalizeEventTitle 会把"教师资格证认定/认证/获得教师资格证"归一到同指纹。
const MERGE_ROWS = [
  { event_id: "A1", title: "教师资格证认定", date: "2019-05-13", category: "夜间叙事", status: "draft", created_at: "2026-11-20T01:00:00Z" },
  { event_id: "A2", title: "获得教师资格证", date: "2019-05-13", category: "夜间叙事", status: "draft", created_at: "2026-11-21T01:00:00Z" },
  { event_id: "B1", title: "同一天两件事", date: "2022-07-09", category: "工作", status: "draft", created_at: "2026-11-20T01:00:00Z" },
  { event_id: "B2", title: "同一天两件事", date: "2022-08-06", category: "工作", status: "draft", created_at: "2026-11-21T01:00:00Z" },
  { event_id: "C1", title: "做了胃镜", date: "2026-05-01", category: "健康", status: "draft", created_at: "2026-11-22T01:00:00Z" }
];
function mergeKit() {
  const writes = [];
  return {
    writes,
    async all(env, sql) { if (/FROM lifeos_event/.test(sql)) return MERGE_ROWS; return []; },
    async one(env, sql, ...b) {
      if (/SELECT COUNT\(\*\) AS n FROM lifeos_event/.test(sql)) return { n: MERGE_ROWS.length };
      if (/SELECT notes FROM lifeos_event WHERE event_id/.test(sql)) return { notes: "原注" };
      return null;
    },
    async run(env, sql, ...binds) { writes.push({ sql, binds }); return { success: true }; }
  };
}
await t("event-merge 默认 dry_run：只报清单不动库，且日期不同的同名事件不并", async () => {
  const k = mergeKit();
  const r = await eventMergeDups({}, k, {});
  assert.equal(r.dry_run, true);
  assert.equal(k.writes.length, 0, "dry_run 不许写库");
  assert.equal(r.merged, 0);
  assert.equal(r.pending, 1, "只 A1/A2 一组可并；B1/B2 日期不同被排除");
  assert.equal(r.plan[0].primary, "A1");
  assert.equal(r.plan[0].dup, "A2");
});
await t("event-merge 执行：副行 merged 指回主行 + 台账 event_merge，主行不动", async () => {
  const k = mergeKit();
  const r = await eventMergeDups({}, k, { dry_run: false });
  assert.equal(r.merged, 1);
  const upd = k.writes.find((x) => /UPDATE lifeos_event SET status='merged'/.test(x.sql));
  assert.ok(upd, "副行改 merged");
  assert.equal(upd.binds[0], "A1", "canonical 指回主行");
  assert.equal(upd.binds[upd.binds.length - 1], "A2", "只动副行");
  assert.ok(!k.writes.some((x) => /UPDATE lifeos_event/.test(x.sql) &&
    x.binds[x.binds.length - 1] === "A1"), "主行 A1 不被改写（UPDATE 的目标只能是副行）");
  const led = k.writes.find((x) => /INSERT OR REPLACE INTO lifeos_confirm_batch/.test(x.sql));
  assert.ok(led && led.binds[1] === "event_merge" && led.binds[2] === "A2" && led.binds[3] === "A1");
});
await t("undo 支持 event_merge 分支：副行退回 draft、canonical 清空", async () => {
  makeKit._writes = [];
  makeKit._batchRows = [{
    item_type: "event_merge", target_ref: "A2", fact_key: "A1", before_status: "draft", wrote_fact: 0
  }];
  const k = makeKit();
  const r = await undoConfirmBatch({}, k, { batch_id: "EVM-X" });
  assert.equal(r.undone, 1);
  const back = makeKit._writes.find((x) => /UPDATE lifeos_event SET status/.test(x.sql));
  assert.ok(back, "有事件回退写入");
  assert.equal(back.binds[0], "draft");
  assert.equal(back.binds[2], "A2");
  assert.ok(!k.decided.some((d) => d[0] === "pin"), "合并撤销不碰小抄");
  makeKit._batchRows = [];
});

setTimeout(() => {}, 300);
console.log("confirmations: " + n + " tests, " + bad + " failed");if (bad) process.exitCode = 1;
