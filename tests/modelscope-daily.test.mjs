// 单元测试：魔搭每日魔粒签到与花完（Owner 2026-11-18 批准，已知悉条款灰区）。
// 全部用桩 fetch / 桩 callModel / 内存 KV，不发真实请求、不触发真实发放、不烧额度。
import assert from "node:assert/strict";
import { checkin, readTodayLedger, spendRemainder } from "../src/modelscope-daily.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

function memKv() {
  const store = new Map();
  return { store, KV: {
    get: async (k, type) => { if (!store.has(k)) return null; const v = store.get(k); return type === "json" ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, typeof v === "string" ? v : JSON.stringify(v)); },
    delete: async (k) => { store.delete(k); }
  } };
}
const cookieEnv = (extra = {}) => ({ MODELSCOPE_SESSION_COOKIE: "ms-" + "a".repeat(32), MODELSCOPE_API_KEY: "ms-" + "b".repeat(32), ...extra });
const NOW = Date.parse("2026-11-18T10:00:00Z"); // 北京 18:00
const NIGHT = Date.parse("2026-11-18T13:00:00Z"); // 北京 21:00
const DAY = "2026-11-18";
const ledger = (records) => ({ success: true, data: { records, total: records.length } });

// 按 SQL 形状分派的内存库：只回桩数据，绝不连生产。writes 记下每一次 bind（含读），
// 断言时按 SQL 过滤即可分辨"写了什么"和"只是读了一下"。
function fakeDb(t = {}) {
  const writes = [];
  const DB = {
    prepare(sql) {
      const stmt = {
        bind(...xs) { writes.push({ sql, xs }); return stmt; },
        async run() { return { success: true }; },
        async first() {
          if (/FROM lifeos_(person|event)/.test(sql) && t.exists) return t.exists[0] || null;
          return null;
        },
        async all() {
          if (/instr\(content/.test(sql)) return { results: t.narrDocs || [] };
          if (/FROM documents/.test(sql)) return { results: t.docs || [] };
          if (/FROM pinned_facts/.test(sql)) return { results: t.facts || [] };
          if (/audit_json IS NULL/.test(sql)) return { results: t.unaudited || [] };
          if (/FROM pinned_proposal/.test(sql)) return { results: t.pending || [] };
          if (/FROM lifeos_(person|event)/.test(sql)) return { results: t.exists || [] };
          return { results: [] };
        }
      };
      return stmt;
    }
  };
  return { DB, writes };
}
const proposals = (n) => Array.from({ length: n }, (_, i) => ({
  id: i + 1, fact_key: "别名" + (i + 1), value: "候选事实第" + (i + 1) + "条", sources: 2, evidence_json: "[]"
}));
// 按系统提示词分派的模型桩：一次测试里四段活各有各的回答
function msStub(handlers = {}) {
  const seen = [];
  const fn = async (body) => {
    const sys = String((body.messages && body.messages[0] && body.messages[0].content) || "");
    const user = String((body.messages && body.messages[1] && body.messages[1].content) || "");
    seen.push({ sys, user });
    const ms = (text) => ({ ok: true, provider: "modelscope", text });
    if (/值得写进他的一页小抄/.test(sys)) return ms(handlers.audit ? handlers.audit(user) : '{"verdict":"adopt","score":80,"why":"长期稳定"}');
    if (/做体检/.test(sys)) return ms(handlers.health ? handlers.health(user) : "[]");
    if (/可能是同一件事的不同说法/.test(sys)) return ms(handlers.merge ? handlers.merge(user) : "[]");
    if (/概括这份档案/.test(sys)) return ms(handlers.digest ? handlers.digest(user) : "一句话摘要");
    if (/用来补人物表和时间线/.test(sys)) return ms(handlers.narrative ? handlers.narrative(user) : "[]");
    return ms(handlers.classify ? handlers.classify(user) : '{"intent":"ask","keywords":["测试"]}');
  };
  fn.seen = seen;
  return fn;
}

try {
  await t("没配 Cookie 直接拒绝，不发请求", async () => {
    const r = await checkin({}, NOW);
    assert.equal(r.ok, false); assert.equal(r.code, "no_session");
  });

  await t("账单解析：只认北京当天、区分 daily_active(+200)/bindlogin(+50)/api_inference", async () => {
    const l = await readTodayLedger(cookieEnv(), NOW, ledger([
      { gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 },
      { gmt_created: "2026-11-18", type: "EARN", rule_key: "aliyun_bindlogin", total_amount: 50 },
      { gmt_created: "2026-11-18", type: "SPEND_CONFIRM", rule_key: "api_inference", total_amount: 24 },
      { gmt_created: "2026-11-17", type: "EARN", rule_key: "daily_active", total_amount: 200 }
    ]));
    assert.equal(l.ok, true); assert.equal(l.active, true); assert.equal(l.bind, true);
    assert.equal(l.earned, 250); assert.equal(l.spent, 24);
  });

  await t("签到：早上未领 → 调 login/info → 账单确认到账，写 KV 幂等", async () => {
    const { KV, store } = memKv();
    const env = cookieEnv({ KV });
    let loginCalls = 0;
    const out = await checkin(env, NOW, {
      ledgerBefore: ledger([]),
      login: { status: 200, ok: true, body: { success: true } },
      ledgerAfter: ledger([
        { gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 },
        { gmt_created: "2026-11-18", type: "EARN", rule_key: "aliyun_bindlogin", total_amount: 50 }
      ])
    });
    assert.equal(out.ok, true); assert.equal(out.earned, 250); assert.equal(out.bind, true);
    assert.ok(store.has("dq:ms:checkin:2026-11-18"), "签到结果必须写 KV");
    // 第二次同一天：直接回读，不再重复登录（防风控）
    const again = await checkin(env, NOW, { login: () => { loginCalls++; return { status: 200 }; } });
    assert.equal(again.already, true);
    assert.equal(loginCalls, 0, "已签到不该再调 login/info");
  });

  await t("签到：已领当天不重复登录，只读账单记账", async () => {
    const { KV } = memKv();
    const env = cookieEnv({ KV });
    let loginCalls = 0;
    const out = await checkin(env, NOW, {
      ledgerBefore: ledger([{ gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 }]),
      login: () => { loginCalls++; return { status: 200 }; },
      ledgerAfter: ledger([{ gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 }])
    });
    assert.equal(out.ok, true); assert.equal(loginCalls, 0, "当天已领就不该再登录");
    assert.equal(out.login, "skipped_already_earned");
  });

  await t("签到：401/403 如实报错，不误报成功", async () => {
    for (const st of [401, 403]) {
      const { KV } = memKv();
      const out = await checkin(cookieEnv({ KV }), NOW, {
        ledgerBefore: ledger([]),
        login: { status: st, ok: false, body: null }
      });
      assert.equal(out.ok, false);
      assert.equal(out.code, st === 401 ? "session_expired" : "risk_control");
    }
  });

  await t("花完：北京 20:00 跳过（窗口 21:00–06:00 之外）", async () => {
    const out = await spendRemainder(cookieEnv(), Date.parse("2026-11-18T12:00:00Z")); // 北京 20:00
    assert.equal(out.skipped, "before_21"); assert.equal(out.calls, 0);
  });

  await t("花完：北京 02:00（跨零点后半窗）放行，不再被 before_21 弹回", async () => {
    const { KV } = memKv();
    const out = await spendRemainder(cookieEnv({ KV }), Date.parse("2026-11-18T18:00:00Z"), { // 北京 02:00
      force: true, balance: 4, reserve: 0, spendPerRun: 2,
      callModel: async () => ({ ok: true, provider: "modelscope", text: "摘要" })
    });
    assert.equal(out.skipped, undefined, "02:00 在 21–06 窗口内，不该被挡");
    assert.equal(out.calls, 2);
  });

  await t("花完：北京 21:00 整就该开跑，不再被门禁挡掉", async () => {
    const { KV } = memKv();
    const out = await spendRemainder(cookieEnv({ KV }), Date.parse("2026-11-18T13:00:00Z"), { // 北京 21:00
      force: true, balance: 4, reserve: 0, spendPerRun: 2,
      callModel: async () => ({ ok: true, provider: "modelscope", text: "摘要" })
    });
    assert.equal(out.skipped, undefined, "21:00 不该再回 before_21");
    assert.equal(out.calls, 2);
  });

  await t("花完：单轮上限 30（默认也是 30），传更大也压回 30", async () => {
    const { KV } = memKv();
    const { DB } = fakeDb({ unaudited: proposals(40) });
    let called = 0;
    const stub = msStub();
    // subreqCap 放大是为了单独验"单轮上限"这一条；真实天花板另有专项测试
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 500, reserve: 0, spendPerRun: 99, subreqCap: 4000,
      callModel: async (b) => { called++; return stub(b); }
    });
    assert.equal(out.calls, 30, "单轮最多 30 次");
    assert.equal(called, 30);
    assert.equal(out.cut, "per_run", "停下来的原因要如实记成单轮上限");
    const dflt = await spendRemainder(cookieEnv({ KV: memKv().KV, DB: fakeDb({ unaudited: proposals(40) }).DB }), NIGHT, {
      force: true, balance: 500, reserve: 0, subreqCap: 4000, callModel: stub
    });
    assert.equal(dflt.calls, 30, "不传 spendPerRun 时默认 30");
  });

  await t("花完：每轮留一行 modelscope_spend 台账，余额/花掉几粒可核验", async () => {
    const { KV } = memKv();
    const rows = [];
    const env = cookieEnv({ KV, DB: { prepare(sql) { return {
      bind(...xs) { rows.push({ sql, xs }); return this; },
      async run() { return { success: true }; },
      async all() { return { results: [] }; }
    }; } } });
    const out = await spendRemainder(env, Date.parse("2026-11-18T13:00:00Z"), {
      force: true, balance: 5, reserve: 0, spendPerRun: 3,
      callModel: async () => ({ ok: true, provider: "modelscope", text: "摘要" })
    });
    assert.equal(out.calls, 3);
    const spendRows = rows.filter((r) => /modelscope_spend/.test(r.sql));
    assert.equal(spendRows.length, 1, "一轮一行台账");
    const detail = JSON.parse(spendRows[0].xs[5]);
    assert.equal(detail.spent, 3);
    assert.equal(detail.balance_before, 5);
    assert.equal(detail.balance_after, 2);
    assert.equal(spendRows[0].xs[3], 3, "calls 列要写真实次数");
  });

  await t("花完：21 点后、签到未成功就不花；只走魔搭，非魔搭立刻停", async () => {
    const night = Date.parse("2026-11-18T15:00:00Z"); // 北京 23:00
    // 签到失败（无 Cookie）→ 不花
    const skip = await spendRemainder({}, night, {
      balance: 100,
      callModel: async () => ({ ok: true, provider: "modelscope", text: "x" })
    });
    assert.equal(skip.skipped, "checkin_failed");
    assert.equal(skip.calls, 0);

    const { KV } = memKv();
    const env = cookieEnv({ KV });
    const out = await spendRemainder(env, night, {
      force: true, balance: 10, spendPerRun: 3,
      callModel: async () => ({ ok: true, provider: "zhipu", text: "错模型" }) // 故意返回非魔搭
    });
    assert.equal(out.calls, 0, "非魔搭结果必须立刻停，不能拿别的模型凑数");
  });

  await t("花完：魔搭成功则按 1 魔粒/次扣减，次数受 perRun 限制", async () => {
    const night = Date.parse("2026-11-18T15:00:00Z");
    const { KV } = memKv();
    let called = 0;
    const out = await spendRemainder(cookieEnv({ KV }), night, {
      force: true, balance: 5, reserve: 0, spendPerRun: 3,
      callModel: async () => { called++; return { ok: true, provider: "modelscope", text: "摘要" }; }
    });
    assert.equal(out.calls, 3, "perRun=3 就只跑 3 次");
    assert.equal(out.spent, 3, "每次 1 魔粒，共花 3");
    assert.equal(called, 3);
  });

  // —— 2026-11-19「第二条」：摘要池空了改跑已派生数据的活 ——
  await t("榨干：摘要池空了绝不烧「榨干额度的意义」空句，也绝不捞微信/账单正文", async () => {
    const { KV } = memKv();
    const { DB, writes } = fakeDb({ unaudited: proposals(2) });
    const stub = msStub();
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 20, reserve: 0, subreqCap: 4000, callModel: stub
    });
    assert.ok(out.calls > 0);
    assert.ok(!stub.seen.some((x) => /避免过期浪费/.test(x.user) || /榨干/.test(x.sys)), "固定空句必须彻底删掉");
    const docSql = writes.find((w) => /FROM documents/.test(w.sql));
    assert.ok(docSql, "还是要先看一眼摘要池");
    assert.ok(/微信/.test(docSql.sql) && /账单/.test(docSql.sql), "微信/账单原文绝不发给魔搭");
    assert.ok(/system_status/.test(docSql.sql) && /manual/.test(docSql.sql), "内部快照/说明书不进摘要池");
    assert.ok(!writes.some((w) => /UPDATE documents|DELETE FROM documents/.test(w.sql)), "档案只读");
  });

  await t("榨干①：夜里就地预检未判候选，只写 audit_json，绝不改 status", async () => {
    const { KV } = memKv();
    const { DB, writes } = fakeDb({ unaudited: proposals(3) });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 20, reserve: 0, subreqCap: 4000, callModel: msStub()
    });
    assert.equal(out.stages.audit.audited, 3);
    assert.equal(out.marked, 3, "写库条数要进台账 rows_written");
    const ups = writes.filter((w) => /UPDATE pinned_proposal SET audit_json/.test(w.sql));
    assert.equal(ups.length, 3);
    assert.equal(JSON.parse(ups[0].xs[0]).verdict, "adopt");
    assert.ok(!writes.some((w) => /SET status|UPDATE pinned_facts|INSERT INTO pinned_facts/.test(w.sql)), "确认权只在人，绝不自动采纳");
  });

  await t("榨干①：模型回大白话＝没判出来，不写库、不兜底成 doubt", async () => {
    const { KV } = memKv();
    const { DB, writes } = fakeDb({ unaudited: proposals(2) });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 20, reserve: 0, subreqCap: 4000,
      callModel: msStub({ audit: () => "这条我觉得挺好的，你看着办" })
    });
    assert.equal(out.stages.audit.audited, 0);
    assert.equal(writes.filter((w) => /UPDATE pinned_proposal/.test(w.sql)).length, 0);
  });

  await t("榨干②：小抄体检只产出建议写 KV，编造的 key 丢弃，绝不动 pinned_facts", async () => {
    const { KV, store } = memKv();
    const facts = [
      { fact_key: "出生|生日|生于", value: "你生于 1995-08-11" },
      { fact_key: "出生日期|生日", value: "1995年8月11日出生" }
    ];
    const { DB, writes } = fakeDb({ facts });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 20, reserve: 0, subreqCap: 4000,
      callModel: msStub({ health: () => JSON.stringify([
        { key: "出生|生日|生于", issue: "duplicate", why: "与另一条同一天", merge_to: "出生日期|生日" },
        { key: "出生日期|生日", issue: "duplicate", why: "重复挂载", merge_to: "出生|生日|生于" },
        { key: "我编造的键", issue: "conflict", why: "不存在" },
        { key: "出生|生日|生于", issue: "胡说", why: "非法 issue" }
      ]) })
    });
    assert.equal(out.stages.fact_health.findings, 2, "编造 key 与非法 issue 必须丢掉");
    const saved = JSON.parse(store.get("dq:fact-health:" + DAY));
    assert.equal(saved.findings.length, 2);
    assert.equal(saved.findings[0].issue, "duplicate");
    assert.ok(!writes.some((w) => /pinned_facts/.test(w.sql) && /UPDATE|DELETE|INSERT/.test(w.sql)), "体检绝不下架/改写小抄");
  });

  await t("榨干③：候选归并分两档——同文不花模型，疑似同事才问魔搭；编造 id 丢弃", async () => {
    const { KV, store } = memKv();
    const pending = [
      { id: 1, fact_key: "出生|生日|生于", value: "出生日期是一九九五年八月十一日", audit_json: '{"verdict":"adopt","score":80}' },
      { id: 2, fact_key: "出生日期|生日", value: "他的出生日期是一九九五年八月十一", audit_json: null },
      { id: 3, fact_key: "买房|房产", value: "2019 年在武汉购房", audit_json: '{"verdict":"adopt","score":60}' },
      { id: 4, fact_key: "购房|房产", value: "2019年在武汉购房", audit_json: null },
      { id: 5, fact_key: "职业|工作", value: "匡晓亮是音乐教育系毕业的声乐高级教师", audit_json: null },
      { id: 6, fact_key: "职业|工作", value: "文化宫于娜负责开班准备和学员手册发放", audit_json: null }
    ];
    const { DB, writes } = fakeDb({ pending });
    const stub = msStub({ merge: () => JSON.stringify([
      { ids: [1, 2], keep: 1, why: "同一天生日" },
      { ids: [1, 99], keep: 99, why: "编造的 id" }
    ]) });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 60, reserve: 0, subreqCap: 4000, callModel: stub
    });
    const pm = out.stages.prop_merge;
    assert.equal(pm.exact_groups, 1, "3/4 正文同文，确定性可判");
    assert.equal(pm.clusters, 1, "5/6 别名同为职业但正文毫不相干，不该成簇白烧魔粒");
    assert.equal(pm.groups, 2);
    const mergeCalls = stub.seen.filter((x) => /可能是同一件事的不同说法/.test(x.sys));
    assert.equal(mergeCalls.length, 1, "同文那一档一次模型都不该花");
    assert.ok(!/匡晓亮/.test(mergeCalls[0].user), "不相干的两条不该被送去问模型");
    const saved = JSON.parse(store.get("dq:prop-merge:" + DAY));
    const auto = saved.groups.find((g) => g.auto);
    assert.deepEqual(auto.ids, [3, 4]);
    assert.equal(auto.keep, 3, "保留预检分数高的那条");
    const judged = saved.groups.find((g) => !g.auto);
    assert.deepEqual(judged.ids, [1, 2]);
    assert.equal(judged.keep, 1);
    assert.ok(!writes.some((w) => /UPDATE pinned_proposal|DELETE FROM pinned_proposal/.test(w.sql)), "归并只是建议，绝不自动执行");
  });

  await t("榨干④：意图复核魔搭对照真跑 20 条样本（绕开缓存），结果落 KV", async () => {
    const { KV, store } = memKv();
    const { DB } = fakeDb({});
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 60, reserve: 0, subreqCap: 4000, callModel: msStub()
    });
    assert.equal(out.stages.intent_ms.tested, 20, "样本集就是 20 条，不是计划书写的 40+");
    assert.equal(out.stages.intent_ms.model_n, 20, "必须真打魔搭，不能吃白天别的模型的缓存结论");
    assert.equal(out.stages.intent_ms.complete, true);
    const saved = JSON.parse(store.get("dq:intent-ms:" + DAY));
    assert.equal(saved.n, 20);
    assert.ok(Number.isFinite(saved.acc));
  });

  await t("榨干：子请求天花板先到就收手，cut/subreq/stages 全写进台账", async () => {
    const { KV } = memKv();
    const { DB, writes } = fakeDb({ unaudited: proposals(40) });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 500, reserve: 0, callModel: msStub()   // 不传 subreqCap，用生产默认 28
    });
    assert.ok(out.calls > 0 && out.calls < 30, "默认天花板下不可能真跑满 30");
    assert.equal(out.cut, "subrequest_cap");
    assert.ok(out.subreq <= 28, "记账不能超上限");
    const row = writes.filter((w) => /modelscope_spend/.test(w.sql)).pop();
    const detail = JSON.parse(row.xs[5]);
    assert.equal(detail.cut, "subrequest_cap");
    assert.ok(detail.subreq > 0);
    assert.ok(detail.stages && detail.stages.audit, "各阶段干了多少要能看见");
  });

  await t("榨干：五段活都没得干就如实记 no_work，一次模型都不烧", async () => {
    const { KV, store } = memKv();
    for (const stage of ["fact-health", "prop-merge", "intent"]) {
      store.set("dq:ms:derived:" + stage + ":" + DAY, JSON.stringify({ day: DAY, done: true }));
    }
    const { DB, writes } = fakeDb({});
    const stub = msStub();
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 200, reserve: 0, subreqCap: 4000, callModel: stub
    });
    assert.equal(out.calls, 0);
    assert.equal(out.no_work, true);
    assert.equal(stub.seen.length, 0, "没活干就不该烧粒，更不该烧空句");
    assert.equal(writes.filter((w) => /modelscope_spend/.test(w.sql)).length, 1, "calls=0 也要留证据");
  });

  await t("榨干：日锁生效，同一天第二轮不重复体检/归并/复核", async () => {
    const { KV } = memKv();
    const facts = [{ fact_key: "出生|生日", value: "1995-08-11" }];
    const pending = [
      { id: 1, fact_key: "生日|出生", value: "出生日期是一九九五年八月十一日", audit_json: null },
      { id: 2, fact_key: "出生日期|生日", value: "他的出生日期是一九九五年八月十一", audit_json: null }
    ];
    const env = cookieEnv({ KV, DB: fakeDb({ facts, pending }).DB });
    const stub = msStub();
    const first = await spendRemainder(env, NIGHT, { force: true, balance: 200, reserve: 0, subreqCap: 4000, callModel: stub });
    assert.ok(first.calls >= 22, "第一轮把三段活都干完");
    const before = stub.seen.length;
    const second = await spendRemainder(env, NIGHT, { force: true, balance: 200, reserve: 0, subreqCap: 4000, callModel: stub });
    assert.equal(second.calls, 0);
    assert.equal(second.no_work, true);
    assert.equal(stub.seen.length, before, "第二轮一次模型都不该再打");
  });

  await t("榨干⑤：本人叙事只读提纯层，quote 回不了原文就整条丢，入库一律 pending", async () => {
    const { KV, store } = memKv();
    // 让前四段先靠日锁空转，单独验第五段
    for (const st of ["fact-health", "prop-merge", "intent"]) {
      store.set("dq:ms:derived:" + st + ":" + DAY, JSON.stringify({ day: DAY, done: true }));
    }
    const narrDocs = [{
      doc_id: "d1", title: "竹笛学习经历梳理", category: "分析报告",
      body: "2019 年 3 月他跟赵鑫在金色港湾一起练竹笛，那段日子是他艺考前后最投入的时期。"
    }];
    const { DB, writes } = fakeDb({ narrDocs });
    const stub = msStub({ narrative: () => JSON.stringify([
      { kind: "person", name: "赵鑫", relation: "女朋友", title: "", date: "",
        quote: "他跟赵鑫在金色港湾一起练竹笛", note: "" },
      { kind: "event", name: "", title: "2019 年与赵鑫合练竹笛", date: "2019-03",
        quote: "那段日子是他艺考前后最投入的时期", note: "" },
      { kind: "event", name: "", title: "2018 年考上音乐学院", date: "2018",
        quote: "2018 年他以专业第二考入音乐学院", note: "编的" }
    ]) });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 60, reserve: 0, subreqCap: 4000, callModel: stub
    });
    const st = out.stages.narrative;
    assert.equal(st.topic, "竹笛", "一轮只啃一个主题");
    assert.equal(st.raw, 3);
    assert.equal(st.dropped, 1, "摘不出原话的那条必须丢掉，一个字都不写库");
    assert.equal(st.persons, 1); assert.equal(st.events, 1);
    assert.equal(st.proposed, 1, "抽到有关系的人物，要顺手投一条他能点「采纳」的候选");
    const propIns = writes.find((w) => /INSERT INTO pinned_proposal/.test(w.sql));
    assert.ok(propIns, "候选必须进 pinned_proposal 的 pending 池，而不是别的地方");
    assert.ok(/女朋友/.test(propIns.xs[1]), "候选正文里要带关系：" + propIns.xs[1]);
    assert.ok(!writes.some((w) => /INSERT INTO pinned_facts|UPDATE pinned_facts/.test(w.sql)), "只投候选，绝不写小抄");
    const nq = writes.find((w) => /instr\(content/.test(w.sql));
    assert.ok(nq, "第五段确实去捞了正文窗口");
    assert.ok(/canonical=1/.test(nq.sql) && /quality_state/.test(nq.sql), "只读 canonical 提纯层");
    assert.ok(/微信/.test(nq.sql) && /账单/.test(nq.sql), "微信/账单原文绝不发给魔搭");
    assert.ok(/substr\(content, max\(instr\(content/.test(nq.sql), "只取关键词附近窗口，不发整篇");
    assert.ok(/ORDER BY CASE WHEN category IN \('回忆录'/.test(nq.sql),
      "取文必须优先他自己写的层——实测按 updated 排会让「竹笛」全捞成 Google 分析里的偶然提及");
    const pIns = writes.find((w) => /INSERT INTO lifeos_person/.test(w.sql));
    const eIns = writes.find((w) => /INSERT INTO lifeos_event/.test(w.sql));
    assert.ok(pIns && eIns, "人物与事件各插一条候选");
    assert.ok(/'candidate','pending'/.test(pIns.sql), "人物只能进候选态，不许 active");
    assert.ok(/'draft','夜间叙事抽取（AI）','low'/.test(eIns.sql), "事件必须标 draft + 出处 provenance");
    assert.deepEqual(JSON.parse(pIns.xs.find((x) => /^\[/.test(String(x)))).map((x) => x.doc_id), ["d1"], "必须带出处 doc_id");
    assert.ok(!writes.some((w) => /pinned_facts/.test(w.sql)), "绝不碰小抄");
    assert.equal(JSON.parse(store.get("dq:ms:topic-cursor")).i, 1, "游标要前进，否则会卡在第 0 个主题白烧");
  });

  await t("榨干⑤：已存在的人物/事件不重复插，游标照样前进", async () => {
    const { KV, store } = memKv();
    for (const s2 of ["fact-health", "prop-merge", "intent"]) {
      store.set("dq:ms:derived:" + s2 + ":" + DAY, JSON.stringify({ day: DAY, done: true }));
    }
    const narrDocs = [{ doc_id: "d1", title: "T", category: "分析报告", body: "他跟赵鑫在金色港湾一起练竹笛。" }];
    const { DB, writes } = fakeDb({ narrDocs, exists: [{ per_id: "PER-old", event_id: "EVT-old" }] });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 60, reserve: 0, subreqCap: 4000,
      callModel: msStub({ narrative: () => JSON.stringify([
        { kind: "person", name: "赵鑫", quote: "他跟赵鑫在金色港湾一起练竹笛" },
        { kind: "event", title: "合练竹笛", quote: "他跟赵鑫在金色港湾一起练竹笛" }
      ]) })
    });
    const st = out.stages.narrative;
    assert.equal(st.dup, 2, "查得到就不该造第二条");
    assert.equal(st.persons, 0); assert.equal(st.events, 0);
    assert.ok(!writes.some((w) => /INSERT INTO lifeos_(person|event)/.test(w.sql)));
    assert.equal(st.cursor, 1);
  });

  await t("榨干⑤：模型回大白话（不是 JSON）不写库、不崩", async () => {
    const { KV, store } = memKv();
    for (const s2 of ["fact-health", "prop-merge", "intent"]) {
      store.set("dq:ms:derived:" + s2 + ":" + DAY, JSON.stringify({ day: DAY, done: true }));
    }
    const narrDocs = [{ doc_id: "d1", title: "T", category: "分析报告", body: "他跟赵鑫在金色港湾一起练竹笛。" }];
    const { DB, writes } = fakeDb({ narrDocs });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 60, reserve: 0, subreqCap: 4000,
      callModel: msStub({ narrative: () => "这段主要讲他练竹笛很认真。" })
    });
    assert.equal(out.stages.narrative.persons, 0);
    assert.equal(out.stages.narrative.events, 0);
    assert.ok(!writes.some((w) => /INSERT INTO lifeos_(person|event)/.test(w.sql)));
  });

  await t("榨干：每一次模型调用都钉死魔搭，prefer 那种会自动降级的写法彻底退出", async () => {
    const { KV } = memKv();
    const seen = [];
    const out = await spendRemainder(cookieEnv({ KV }), NIGHT, {
      force: true, balance: 10, reserve: 0, spendPerRun: 2,
      callModel: async (b) => { seen.push(b); return { ok: true, provider: "modelscope", text: "摘要" }; }
    });
    assert.equal(out.calls, 2);
    assert.ok(seen.length >= 2, "该有调用发生");
    for (const b of seen) {
      assert.equal(b.pinProvider, "modelscope", "夜间榨干必须钉住魔搭，不许靠顺序赌它排第一");
      assert.equal(b.freeOnly, true);
      assert.equal(b.prefer, undefined, "prefer 失败会自动降级到整条免费链——正是要根除的那个行为");
    }
  });

  await t("榨干：拿不到魔搭时停下来，并把真实原因写进台账而不是只留一个词", async () => {
    const { KV } = memKv();
    const rows = [];
    const env = cookieEnv({ KV, DB: { prepare(sql) { return {
      bind(...xs) { rows.push({ sql, xs }); return this; },
      async run() { return { success: true }; },
      async all() { return { results: [] }; },
      async first() { return null; }
    }; } } });
    const out = await spendRemainder(env, NIGHT, {
      force: true, balance: 300, reserve: 0,
      callModel: async () => ({ ok: false, code: "pinned_unavailable", attempts: [], provider: null, detail: "没配 MODELSCOPE_API_KEY" })
    });
    assert.equal(out.calls, 0, "钉不到目标就一次都不算花过");
    assert.equal(out.cut, "modelscope_unavailable");
    assert.equal(out.fail.code, "pinned_unavailable");
    assert.match(out.fail.detail, /MODELSCOPE/);
    const row = rows.filter((r) => /modelscope_spend/.test(r.sql)).pop();
    assert.ok(row, "即使 0 次也要留一行");
    assert.ok(/modelscope_unavailable/.test(row.xs[6]), "error 列要能直接 SELECT 出原因：" + row.xs[6]);
  });

  await t("榨干④：样本游标跨轮续跑——修掉「每轮重烧前 9 条」", async () => {
    const { KV, store } = memKv();
    // 叙事段已提为最高优先级且会先花预算（见下一条测试）；这里锁掉它，专注验意图游标续跑。
    store.set("dq:ms:derived:narrative:" + DAY, JSON.stringify({ day: DAY, done: true }));
    const { DB } = fakeDb({});
    const env = cookieEnv({ KV, DB });
    const stub = msStub();
    // 第一轮只给 16 子请求：扣掉各段固定开销，20 条样本肯定跑不完
    const r1 = await spendRemainder(env, NIGHT, { force: true, balance: 60, reserve: 0, subreqCap: 16, callModel: stub });
    const s1 = r1.stages.intent_ms;
    assert.ok(s1, "第一轮就该跑到意图段");
    assert.ok(s1.tested > 0 && s1.tested < s1.total, "预算本该不够：" + s1.tested + "/" + s1.total);
    assert.equal(s1.complete, false);
    assert.equal(s1.from_cursor, 0, "第一轮从第 0 条开始");
    const first = s1.tested;
    assert.ok(store.has("dq:ms:intent-cursor"), "没跑完必须留游标");
    const before = stub.seen.length;
    // 第二轮放宽预算：必须从断点接着跑完，而不是又从第 0 条重烧
    const r2 = await spendRemainder(env, NIGHT, { force: true, balance: 60, reserve: 0, subreqCap: 400, callModel: stub });
    const s2 = r2.stages.intent_ms;
    assert.equal(s2.from_cursor, first, "第二轮必须从第 " + first + " 条接着跑");
    assert.ok(s2.tested >= s2.total, "第二轮该凑齐 20 条了，实得 " + s2.tested);
    assert.equal(s2.complete, true);
    assert.equal(stub.seen.length - before, s2.total - first, "只该测剩下的样本，一条都不能重烧");
    assert.ok(!store.has("dq:ms:intent-cursor"), "跑完要删游标，别让明天从中间开始");
  });

  await t("榨干⑤P0：叙事段最先跑，低预算下也先拿独立配额——修掉 lifeos_person 恒为 0", async () => {
    const { KV, store } = memKv();
    const narrDocs = [{ doc_id: "d1", title: "竹笛", category: "回忆录",
      body: "2019 年 3 月他跟赵鑫在金色港湾一起练竹笛。" }];
    // 前四段全部锁死；只给 10 个子请求（低于默认 28）：旧代码里叙事段排最后会被饿死。
    for (const stg of ["fact-health", "prop-merge", "intent"]) {
      store.set("dq:ms:derived:" + stg + ":" + DAY, JSON.stringify({ day: DAY, done: true }));
    }
    const { DB, writes } = fakeDb({ narrDocs });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 30, reserve: 0, subreqCap: 10,
      callModel: msStub({ narrative: () => JSON.stringify([
        { kind: "person", name: "赵鑫", relation: "朋友", quote: "他跟赵鑫在金色港湾一起练竹笛" }
      ]) })
    });
    assert.ok(out.stages.narrative, "低预算下叙事段也必须被走到（旧代码这里恒为空）");
    assert.equal(out.stages.narrative.topic, "竹笛");
    assert.ok(out.stages.narrative.persons >= 1, "人物层必须从 0 变成真实候选");
    assert.ok(writes.some((w) => /INSERT INTO lifeos_person/.test(w.sql)), "确实写了人物表");
    // 独立配额的语义：叙事段优先，不受被人为压低的全局 cap 饿死；但消耗仍如实计入台账。
    // 生产 cap=28 时 叙事16 + 签到7 = 23 < 28，不会突破天花板（此处 force 跳过签到）。
    assert.ok(out.subreq > 0, "全局账本如实记录叙事段的真实消耗，不能隐形");
  });

  await t("榨干：不自带超时的段拿到 40 秒（15:30 实测正好卡死在 15000）", async () => {
    const { KV } = memKv();
    // 用摘要分支验：它是唯一不自己声明 timeoutMs 的段，超时完全由夜间这一层决定。
    const { DB } = fakeDb({ docs: [{ doc_id: "d1", title: "某份档案", body: "正文" }, { doc_id: "d2", title: "另一份", body: "正文" }] });
    const seen = [];
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 10, reserve: 0, spendPerRun: 2,
      callModel: async (b) => { seen.push(b); return { ok: true, provider: "modelscope", text: "摘要" }; }
    });
    assert.ok(seen.length >= 1, "该发生调用");
    for (const b of seen) {
      assert.ok(Number(b.timeoutMs) >= 40000, "夜间提示词四五千字，15 秒会正好截断：" + b.timeoutMs);
      assert.equal(b.pinProvider, "modelscope", "放宽超时的前提仍然是只打魔搭，不许借机降级");
      assert.equal(b.freeOnly, true);
    }
    assert.equal(out.calls, 2);
  });

  await t("榨干：段里自己写了超时就用它自己的（意图样本 9 秒，别一律拖到 40 秒）", async () => {
    const { KV } = memKv();
    const { DB } = fakeDb({});
    const seen = [];
    await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 30, reserve: 0, subreqCap: 400,
      callModel: async (b) => { seen.push(b); return { ok: true, provider: "modelscope", text: "好" }; }
    });
    const intentCalls = seen.filter((b) => /分类意图|intent|判断这句/i.test(String((b.messages || [])[0] || {}).content || ""));
    if (!intentCalls.length) {
      // 兜不住具体提示词也要钉住"更短的自有超时没被覆盖成 40 秒"
      const shortOnes = seen.filter((b) => Number(b.timeoutMs) < 40000);
      assert.ok(shortOnes.length > 0, "意图段的自有短超时被夜间层覆盖了，白等 40 秒");
      return;
    }
    for (const b of intentCalls) assert.ok(Number(b.timeoutMs) <= 20000, "意图样本不该等到 40 秒：" + b.timeoutMs);
  });

  await t("榨干：墙上时间到点就收手，绝不让两轮叠在一起跑", async () => {
    const { KV } = memKv();
    const { DB } = fakeDb({ unaudited: proposals(40) });
    let calls = 0;
    const stub = msStub();
    const r = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 500, reserve: 0, subreqCap: 4000, wallMs: 1,
      callModel: async (b) => { calls++; await new Promise((x) => setTimeout(x, 2)); return stub(b); }
    });
    assert.equal(r.cut, "wall_clock", "该因为时间预算收手，实得 " + r.cut);
    assert.ok(calls <= 3, "到点后不该继续排调用，实得 " + calls);
    assert.equal(r.no_work, false, "是预算收手，不是没活可干，两者不能混记");
  });

  await t("榨干：钉死后上游不回＝modelscope_unresponsive（别再叫 non_modelscope）", async () => {
    const { KV } = memKv();
    const rows = [];
    const env = cookieEnv({ KV, DB: { prepare(sql) { return {
      bind(...xs) { rows.push({ sql, xs }); return this; },
      async run() { return { success: true }; },
      async all() { return { results: [] }; },
      async first() { return null; }
    }; } } });
    const out = await spendRemainder(env, NIGHT, {
      force: true, balance: 299, reserve: 0,
      callModel: async () => ({ ok: false, code: "timeout", attempts: [
        { key: "modelscope-free", ok: false, code: "timeout", ms: 40000 }
      ], detail: "魔搭 Qwen3.8-Flash-Next（免费）=timeout" })
    });
    assert.equal(out.cut, "modelscope_unresponsive",
      "2026-11-20 15:50 真实形态：钉死了、试了、超时了，不是落到别的池子");
    assert.equal(out.calls, 0);
    assert.equal(out.fail.code, "timeout");
    assert.equal(out.fail.tried.length, 1);
    assert.equal(out.no_work, false);
    const row = rows.filter((r) => /modelscope_spend/.test(r.sql)).pop();
    assert.match(row.xs[6], /modelscope_unresponsive/, "error 列要能看出是上游不回");
  });


  await t("榨干：上游在冷却里就记 modelscope_cooling，与「没配 key」分得开", async () => {
    const { KV } = memKv();
    const rows = [];
    const env = cookieEnv({ KV, DB: { prepare(sql) { return {
      bind(...xs) { rows.push({ sql, xs }); return this; },
      async run() { return { success: true }; },
      async all() { return { results: [] }; },
      async first() { return null; }
    }; } } });
    const out = await spendRemainder(env, NIGHT, {
      force: true, balance: 299, reserve: 0,
      callModel: async () => ({ ok: false, code: "pinned_cooling", attempts: [], cooling_until: "2026-11-20T15:50:00.000Z", detail: "魔搭 Qwen3.8-Flash-Next（免费） 正在冷却，还剩 480 秒" })
    });
    assert.equal(out.cut, "modelscope_cooling");
    assert.equal(out.calls, 0);
    assert.equal(out.fail.cooling_until, "2026-11-20T15:50:00.000Z");
    assert.equal(out.no_work, false, "是上游在冷却，不是没活干，两种记法不能混");
    const row = rows.filter((r) => /modelscope_spend/.test(r.sql)).pop();
    assert.match(row.xs[6], /modelscope_cooling/);
  });

    await t("榨干：签到没成功也要留一行台账（昨晚就是这样隐形断了 6 小时）", async () => {
    const rows = [];
    const DB = { prepare(sql) {
      const st = { bind(...xs) { rows.push({ sql, xs }); return st; }, async run() { return { success: true }; },
        async all() { return { results: [] }; }, async first() { return null; } };
      return st;
    } };
    const { KV } = memKv();
    // 不给 Cookie：checkin 直接 no_session 失败，以前这条路 return 掉、一行不写
    const out = await spendRemainder({ KV, DB }, NIGHT);
    assert.equal(out.skipped, "checkin_failed");
    assert.equal(out.calls, 0);
    const spendRows = rows.filter((r) => /modelscope_spend/.test(r.sql));
    assert.equal(spendRows.length, 1, "签到失败也必须留下一行，否则台账上跟没跑过一模一样");
    assert.equal(JSON.parse(spendRows[0].xs[5]).calls ?? 0, 0);
    assert.equal(spendRows[0].xs[3], 0, "calls 列写 0，不是不写");
  });

  await t("榨干②：小抄体检按 6 条一块切，不再一次吐 700 token", async () => {
    const { KV } = memKv();
    const facts = Array.from({ length: 19 }, (_, i) => ({
      fact_key: "键" + (i + 1), value: "事实" + (i + 1) + "，内容够长以便看出真的分了块"
    }));
    const { DB } = fakeDb({ facts });
    const stub = msStub({ health: () => "[]" });
    const out = await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 200, reserve: 0, subreqCap: 4000, callModel: stub
    });
    const calls = stub.seen.filter((x) => /做体检/.test(x.sys));
    assert.equal(calls.length, 4, "19 条按 6 一块该是 4 次调用，实得 " + calls.length);
    assert.equal(out.stages.fact_health.scanned, 19, "扫描条数仍然是全量");
    for (const c of calls) {
      const keys = (String(c.user).match(/键\d+/g) || []);
      assert.ok(keys.length <= 6, "单块不该超过 6 条：" + keys.length);
    }
  });

  await t("叙事段改走实测稳定的免费链，魔搭只留短摘要，余额见底也照样能抽人物", async () => {
    const fs = await import("node:fs");
    const src = fs.readFileSync(new URL("../src/modelscope-daily.js", import.meta.url), "utf8");
    // 2026-11-21 22:50 岗位表落地修正：Workers AI 提首选。
    // 依据：截断容错上线后同题实测——Workers AI 4.6s 救回 raw=11/valid=10（含 3 条 person），
    // Radeon 赵鑫主题 60s 超时；23:00 强制补跑实锤：任务卡在 radeon 上直到回收 timeout。
    assert.match(src, /NARRATIVE_MODEL_CHAIN\s*=\s*\["workersai-llama",\s*"radeon-deepseek"\]/,
      "叙事首选 Workers AI（实测 4.6s、救回 10 条含 3 条 person），Radeon 兜底（叙事样本常超时）");
    assert.match(src, /narrCan\(6, true\)/, "叙事不扣魔粒，不该被魔搭余额卡住");
    assert.match(src, /pinProvider: body\.pinProvider \|\| "modelscope"/, "默认仍钉魔搭，只有叙事段显式换通道");
    assert.match(src, /micro_digest/, "魔搭短摘要要留下来，不能让魔粒空转过期");
  });

  await t("P0-C：micro_digest 关键事实除写 KV，还投 pinned_proposal(pending) 可回溯出处", async () => {
    const { KV, store } = memKv();
    const writes = [];
    const microDocs = [{ doc_id: "D-CANON-1", title: "回忆录·童年", body: "我出生在山东济南，小时候住金色港湾" }];
    const DB = {
      prepare(sql) {
        const stmt = {
          bind(...xs) { writes.push({ sql, xs }); return stmt; },
          async run() { return { success: true, meta: { changes: 1 } }; },
          async first() { return null; }, // 去重查：还没提过
          async all() {
            if (/NOT IN \(SELECT doc_id FROM ai_marker/.test(sql)) return { results: [] }; // digest 池空 → 走 else/micro
            if (/canonical=1/.test(sql) && /LIMIT 3/.test(sql)) return { results: microDocs };
            if (/instr\(content/.test(sql)) return { results: [] }; // 叙事取文空
            return { results: [] };
          }
        };
        return stmt;
      }
    };
    const callModel = async (b) => {
      const sys = String((b.messages && b.messages[0] && b.messages[0].content) || "");
      if (/关键事实/.test(sys)) return { ok: true, provider: "modelscope", text: "他出生在山东济南" };
      return { ok: true, provider: "modelscope", text: "[]" }; // 其余派生段安静
    };
    await spendRemainder(cookieEnv({ KV, DB }), NIGHT, {
      force: true, balance: 300, reserve: 0, subreqCap: 4000, callModel
    });
    const ins = writes.filter((w) => /INSERT INTO pinned_proposal/.test(w.sql));
    assert.ok(ins.length >= 1, "micro 摘要应投一条 pinned_proposal 候选");
    const w = ins[0];
    assert.ok(String(w.sql).includes("'pending'"), "候选必须 pending，不自动生效");
    assert.equal(w.xs[0], "digest|D-CANON-1", "fact_key 带 doc_id 去重、可回溯");
    assert.equal(w.xs[1], "他出生在山东济南", "value 是那句关键事实");
    assert.ok(JSON.parse(w.xs[2]).some((e) => e.doc_id === "D-CANON-1"), "evidence 带 doc_id");
    assert.ok(!writes.some((x) => /UPDATE pinned_proposal SET status|INSERT INTO pinned_facts/.test(x.sql)), "确认权只在人");
  });

  console.log("modelscope-daily: " + n + " 项通过");
} finally {}
