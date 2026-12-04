// 每日免费额度批处理：用假 DB / 假 KV 跑通「记录任务行 + 读视图」的链路。
// 不连生产、不调模型（无 AI 配置时 callModel 会自然降级，job 记为 skipped/partial）。
import assert from "node:assert/strict";
import { runDailyBatch, dailyOverview, INTENT_SAMPLES, trackBudget, nextCursor, cursorValue, parseCursor, RESUME_MAX, parseJsonArray, NARRATIVE_SYSTEM, NARRATIVE_TOPICS, deriveNarrativeTopics } from "../src/daily-batch.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

function fakeEnv() {
  const inserted = [];
  const store = new Map();
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() { return { results: [] }; },
    async first() { return null; },
    async run() {
      if (/INSERT INTO lifeos_daily_job|INSERT INTO lifeos_job_state/.test(sql)) inserted.push({ sql, binds: binds || [] });
      return { success: true, meta: { changes: 1, last_row_id: inserted.length } };
    }
  });
  return {
    inserted,
    DB: { prepare: (sql) => stmt(sql, []), batch: async (arr) => { for (const s of arr) await s.run(); return []; } },
    KV: {
      async get(k) { return store.has(k) ? store.get(k) : null; },
      async put(k, v) { store.set(k, v); },
      getJson: (k) => store.get(k)
    },
    // 没有 AI / 付费配置：callModel 自然走不可用，批处理降级，但不应抛错。
    ENVIRONMENT: "test"
  };
}

await t("runDailyBatch 每个 job 都落一行台账（执行落流水，skipped 只落汇总），且不抛错", async () => {
  const env = fakeEnv();
  // 这条测的是「每个 job 都要有台账行」，不是预算本身，所以把子请求上限放开。
  // 真实上限见下面两条：一次请求 40 条子请求左右，跑不满八件事是设计如此，靠轮转补齐。
  const r = await runDailyBatch(env, { jobs: ["insights", "record_extract", "doc_digest", "intent_hardening"], budget: 3, maxSubrequests: 200 });
  assert.equal(r.ok, true);
  assert.equal(r.results.length, 4, "四个 job 都要有结果");
  // insights 0 调用；其余在无模型时要么 capped 要么 skipped，调用数不超过预算
  assert.ok(r.calls <= 3, "调用数不能超过预算，实际 " + r.calls);
  const day = r.results.map((x) => x.job);
  assert.deepEqual(day.slice().sort(), ["doc_digest", "insights", "intent_hardening", "record_extract"]);
  assert.ok(env.inserted.length === 4, "每个 job 各写一行台账");
});

await t("子请求预算用完就收手：不抛错、如实标 halted，并把断点记进 KV", async () => {
  const env = fakeEnv();
  const r = await runDailyBatch(env, {
    jobs: ["insights", "record_extract", "doc_digest", "intent_hardening"], budget: 3, maxSubrequests: 12
  });
  assert.equal(r.ok, true, "预算到了是正常收手，不是失败");
  assert.equal(r.halted, "subrequest_budget", "要如实写明为什么没跑完");
  assert.ok(r.jobs_skipped > 0, "后面的 job 这轮不再进来");
  assert.ok(r.subrequest_est <= 12 + 6, "记账不能大幅超过上限，实际 " + r.subrequest_est);
  assert.ok(env.inserted.length === r.results.length, "跑过的 job 才有台账行，未进来的不写");
  assert.notEqual(env.KV.getJson("dq:batch:cursor"), null, "断点要存下来，下一轮接着轮");
});

await t("公平轮转：这一轮被预算打断，下一轮从没跑过的那件事接着跑", async () => {
  const env = fakeEnv();
  const jobs = ["insights", "proposals", "gaps", "followups", "weekly_recap", "record_extract", "intent_hardening", "doc_digest"];
  const first = await runDailyBatch(env, { jobs, budget: 3, maxSubrequests: 12 });
  assert.ok(first.results.length < jobs.length, "第一轮跑不完是设计如此");
  const done = first.results.map((x) => x.job);
  const second = await runDailyBatch(env, { jobs, budget: 3, maxSubrequests: 12 });
  assert.notEqual(second.results[0].job, done[0], "第二轮必须从断点开始，不能每次都从同一件事起手");
  const third = await runDailyBatch(env, { jobs, budget: 3, maxSubrequests: 12 });
  const seen = new Set([].concat(done, second.results.map((x) => x.job), third.results.map((x) => x.job)));
  assert.ok(seen.size > done.length, "连着几轮下来，覆盖面必须在往前走（否则排在后面的永远饿死）");
});

await t("断点游标：干到一半被打断的 job 要留在断点上，没进来新 job 才越过", async () => {
  // ③ 整轮跑完：清零
  assert.deepEqual(nextCursor(3, 4, false, null, 9), { cursor: 0, stuck: 0 });
  // ② 账在 job 之间就满了：从下一件开始
  assert.deepEqual(nextCursor(3, 2, false, "subrequest_budget", 9), { cursor: 5, stuck: 0 });
  // ① 最后一件自己报了 budget_cut（手里还有没干完的活）：退回这一件重干
  assert.deepEqual(nextCursor(3, 2, true, "subrequest_budget", 9), { cursor: 4, stuck: 1 });
  // 回绕：off+executed 超过长度要取模，不能把游标存成越界值
  assert.equal(nextCursor(8, 2, false, "subrequest_budget", 9).cursor, 1);
  assert.equal(nextCursor(0, 3, true, "subrequest_budget", 3).cursor, 2);
  // 退回有上限：同一件连退 RESUME_MAX 轮后让开，免得一个长 job 把别的事饿死
  let st = { cursor: 2, stuck: 0 };
  for (let i = 0; i < RESUME_MAX; i++) {
    const nx = nextCursor(2, 1, true, "subrequest_budget", 5, st.stuck);
    st = nx;
    assert.equal(st.cursor, 2, "没到上限前一直退回同一件");
  }
  const beyond = nextCursor(2, 1, true, "subrequest_budget", 5, st.stuck);
  assert.equal(beyond.cursor, 3, "到上限后先让开一轮");
  assert.equal(beyond.stuck, 0, "让开之后重新计数");
  // 游标值的编解码："2*1" 这种带退回计数的写法要能原样读回
  assert.deepEqual(parseCursor(cursorValue(2, 1)), { cursor: 2, stuck: 1 });
  assert.deepEqual(parseCursor(cursorValue(2, 0)), { cursor: 2, stuck: 0 });
  assert.deepEqual(parseCursor("0"), { cursor: 0, stuck: 0 });
});

await t("候选预检一轮只取「扣掉预留还装得下」的条数，别的事还能分到预算", async () => {
  // 预检一条 ≈4 个子请求。一轮 40 条预算：take = min(10, (40-16)/4) = 6。
  // 不限量的话它会把整轮吃满，别的事全被 skip；排最后又只能捡前面剩下的——两种偏科都实测过。
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: 100 + i, fact_key: "k" + i, value: "事实 " + i, sources: 2, evidence_json: "[]"
  }));
  const binds = [];
  const stmt = (sql, bs) => ({
    bind(...xs) { return stmt(sql, bs.concat(xs)); },
    async all() {
      if (!/audit_json IS NULL/.test(sql)) return { results: [] };
      const lim = Number(bs[0]) > 0 ? Number(bs[0]) : rows.length;   // 按 LIMIT 取，测的才是真实条数
      return { results: rows.slice(0, lim) };
    },
    async first() { return null; },
    async run() { return { success: true, meta: {} }; }
  });
  const env = {
    ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
    DB: { prepare: (sql) => stmt(sql, []), batch: async () => [] },
    KV: { get: async () => null, put: async () => {} },
    ENVIRONMENT: "test"
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: '{"verdict":"adopt","score":80,"why":"稳定"}' } }]
  }), { status: 200 });
  try {
    const r = await runDailyBatch(env, { jobs: ["proposal_audit"], budget: 30, maxSubrequests: 40 });
    const auditRow = r.results.find((x) => x.job === "proposal_audit");
    assert.ok(auditRow, "预检必须真的跑了");
    assert.equal(auditRow.rows, 6, "40 条子请求的预算，一轮该只判 (40-16)/4=6 条，实际 " + auditRow.rows);
    assert.equal(r.halted, null, "切好的量不该撞到子请求预算");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await t("候选预检不参与轮转：每一轮第一件都是它，积压才不会被零头拖死", async () => {
  // 这条防的是实测过的偏科：预检排在轮转里时，每轮只能捡前面剩下的零头，
  // 一轮判 1–2 条、三百多条要拖一天多。现在它每轮先跑，判够一批再把预算让给别的事。
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: 100 + i, fact_key: "k" + i, value: "事实 " + i, sources: 2, evidence_json: "[]"
  }));
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, binds.concat(xs)); },
    async all() { return { results: /audit_json IS NULL/.test(sql) ? rows : [] }; },
    async first() { return null; },
    async run() { return { success: true, meta: {} }; }
  });
  const kvStore = new Map();
  const env = {
    ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
    DB: { prepare: (sql) => stmt(sql, []), batch: async () => [] },
    KV: {
      get: async (k) => (kvStore.has(k) ? kvStore.get(k) : null),
      put: async (k, v) => { kvStore.set(k, String(v)); },
      getJson: (k) => kvStore.get(k)
    },
    ENVIRONMENT: "test"
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: '{"verdict":"adopt","score":80,"why":"稳定"}' } }]
  }), { status: 200 });
  try {
    const jobs = ["insights", "proposals", "proposal_audit"];
    const first = await runDailyBatch(env, { jobs, budget: 20, maxSubrequests: 12 });
    assert.equal(first.results[0].job, "proposal_audit", "第一件就得是预检");
    assert.ok(Number(first.results[0].rows) >= 1, "预算再紧也要判出至少一条，不能整轮空转");
    // 游标只数轮转队列（这里 insights/proposals 两件），预检不占格
    const cur = Number(String(env.KV.getJson("dq:batch:cursor")).split("*")[0]);
    assert.ok(cur === 0 || cur === 1, "游标必须落在轮转队列的 0–1 之间，实际 " + cur);
    const second = await runDailyBatch(env, { jobs, budget: 20, maxSubrequests: 12 });
    assert.equal(second.results[0].job, "proposal_audit", "第二轮第一件还是预检——积压不清零它就一直排在最前");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await t("预算=0 时不调模型，job 仍被记录（降级但不卡死）", async () => {
  const env = fakeEnv();
  const r = await runDailyBatch(env, { jobs: ["record_extract", "doc_digest"], budget: 0 });
  assert.equal(r.calls, 0, "预算为 0 绝不能打模型");
});

await t("dailyOverview 读得到今天的 job 行与额度模型清单", async () => {
  const env = fakeEnv();
  await runDailyBatch(env, { jobs: ["insights"], budget: 0 });
  const ov = await dailyOverview(env);
  assert.equal(ov.ok, true);
  assert.ok(Array.isArray(ov.models) && ov.models.length > 0, "至少列出一个免费模型");
  assert.ok(Array.isArray(ov.jobs), "jobs 是数组");
  assert.equal(typeof ov.totals.calls, "number");
});

await t("意图复核样本集与门禁口径一致：问句/日期不是 task，交付物才是 task", async () => {
  const taskWant = INTENT_SAMPLES.filter((s) => s.want === "task").map((s) => s.t);
  const askWant = INTENT_SAMPLES.filter((s) => s.want === "ask").map((s) => s.t);
  assert.ok(taskWant.includes("把这些记录导出成 csv 文件"));
  assert.ok(askWant.includes("今天是几号"), "「今天是几号」绝不能被当成 task 样本");
  assert.ok(askWant.includes("帮我写个方案"), "光「写个方案」不该是 task 样本");
});

await t("候选预检：只写 audit_json，绝不改 status；判不出来的留着下一轮", async () => {
  const realFetch = globalThis.fetch;
  const writes = [];
  const rows = [
    { id: 11, fact_key: "母亲|妈妈|我妈", value: "母亲叫李秀兰", sources: 3, evidence_json: '[{"category":"人物画像","title":"妈妈_分析报告.md"}]' },
    { id: 12, fact_key: "今天|状态", value: "今天很累", sources: 2, evidence_json: "[]" }
  ];
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, binds.concat(xs)); },
    async all() { return { results: /audit_json IS NULL/.test(sql) ? rows : [] }; },
    async first() { return null; },
    async run() { if (/UPDATE|INSERT/.test(sql)) writes.push({ sql, binds }); return { success: true, meta: {} }; }
  });
  const env = {
    ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
    DB: { prepare: (sql) => stmt(sql, []), batch: async (arr) => { for (const s of arr) await s.run(); return []; } },
    KV: { get: async () => null, put: async () => {} },
    ENVIRONMENT: "test"
  };
  // 模型每次都回一个像样的判断（真线上失败时返回不可用，走"留着下轮"那条路）
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: '{"verdict":"adopt","score":88,"why":"亲属稳定事实"}' } }]
  }), { status: 200, headers: { "content-type": "application/json" } });
  try {
    const r = await runDailyBatch(env, { jobs: ["proposal_audit"], budget: 5, maxSubrequests: 200 });
    const job = r.results.find((x) => x.job === "proposal_audit");
    assert.ok(job, "proposal_audit 必须已经挂进每日批量清单");
    assert.equal(job.rows, 2, "两条候选都该被预检到");
    assert.equal(r.halted, null, "两条的量不该撞到子请求预算");
    const audit = writes.filter((w) => /UPDATE pinned_proposal SET audit_json/.test(w.sql));
    assert.equal(audit.length, 2, "每条候选各写一次预检结论");
    for (const w of audit) {
      assert.match(w.sql, /status='pending'/, "只能改还挂在待确认队列里的行");
      assert.match(w.sql, /audit_json IS NULL/, "不能覆盖已有结论（重跑也不改写）");
      assert.doesNotMatch(w.sql, /SET status/, "预检绝不能改 status——确认权只在人");
      const j = JSON.parse(w.binds[0]);
      assert.equal(j.verdict, "adopt");
      assert.equal(j.score, 88);
      assert.ok(j.why.length <= 40);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

await t("候选预检：分数缺失时按结论兜底，脏 JSON 不写脏结论", async () => {
  const realFetch = globalThis.fetch;
  const writes = [];
  const rows = [{ id: 21, fact_key: "房", value: "有一套 89 平的房子", sources: 2, evidence_json: "[]" }];
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, binds.concat(xs)); },
    async all() { return { results: /audit_json IS NULL/.test(sql) ? rows : [] }; },
    async first() { return null; },
    async run() { if (/UPDATE/.test(sql)) writes.push({ sql, binds }); return { success: true, meta: {} }; }
  });
  const env = {
    ZHIPU_API_KEY: "zhipu-test-key-012345678901234567890",
    DB: { prepare: (sql) => stmt(sql, []), batch: async () => [] },
    KV: { get: async () => null, put: async () => {} },
    ENVIRONMENT: "test"
  };
  globalThis.fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: '{"verdict":"drop"}' } }]
  }), { status: 200 });
  try {
    await runDailyBatch(env, { jobs: ["proposal_audit"], budget: 3, maxSubrequests: 200 });
    const audit = writes.filter((w) => /UPDATE pinned_proposal/.test(w.sql));
    assert.equal(audit.length, 1);
    const j = JSON.parse(audit[0].binds[0]);
    assert.equal(j.verdict, "drop", "结论照原样存");
    assert.equal(j.score, 20, "没回分数时按结论兜底，排序才不会卡住");
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: "我觉得这条不太行" } }] }), { status: 200 });
    writes.length = 0;
    await runDailyBatch(env, { jobs: ["proposal_audit"], budget: 3, maxSubrequests: 200 });
    assert.equal(writes.filter((w) => /UPDATE pinned_proposal/.test(w.sql)).length, 0, "模型没回 JSON 就不写结论，留到下一轮重判");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await t("记账包装：DB.batch 收到的是语句本体（不是 Proxy），AI 绑定原样透传", async () => {
  const got = { batch: null, ai: null };
  const makeStmt = (sql) => ({ __real: sql, bind: (...xs) => makeStmt(sql), run: async () => ({}) });
  const rawEnv = {
    DB: {
      prepare: (sql) => makeStmt(sql),
      batch: (list) => { got.batch = list; return []; }
    },
    KV: { get: async () => null, put: async () => {} },
    AI: { run: async () => ({}) }
  };
  const state = { subreq: 0, halted: null };
  const tenv = trackBudget(rawEnv, state, 100);
  assert.equal(tenv.AI, rawEnv.AI, "AI 绑定必须是同一个对象，不能被展开丢失");
  await tenv.DB.batch([tenv.DB.prepare("a").bind(1), tenv.DB.prepare("b")]);
  assert.ok(Array.isArray(got.batch) && got.batch.length === 2, "batch 应收到两条");
  for (const s of got.batch) {
    assert.ok(s && s.__real, "D1.batch 只认语句本体；Proxy 会被整批拒绝");
    assert.ok(s.__real === "a" || s.__real === "b");
  }
  await tenv.KV.put("k", "v");
  await tenv.DB.prepare("c").run();
  assert.equal(state.subreq, 4, "batch 2 条 + KV 1 次 + run 1 次 = 4");
});

await t("记账包装：超预算立刻抛 subrequest_budget，并把 halted 留在状态里", async () => {
  const rawEnv = { DB: { prepare: () => ({ run: async () => ({}) }) } };
  const state = { subreq: 0, halted: null };
  const tenv = trackBudget(rawEnv, state, 2);
  await tenv.DB.prepare("a").run();
  await tenv.DB.prepare("b").run();
  assert.equal(state.subreq, 2);
  await assert.rejects(() => tenv.DB.prepare("c").run(), /subrequest_budget/, "第 3 条必须被拦下");
  assert.equal(state.halted, "subrequest_budget", "停手原因要留在状态里，面板才说得清");
});

await t("截断 JSON 数组仍能救回完整对象（人物层为0的根因）", async () => {
  // 生产实测：300 字输出被 maxTokens 截断，没有收尾的 "]"。
  const truncated = '[\n{"kind":"person","name":"赵鑫","relation":"大学室友","quote":"我和赵鑫就在外面租了个房"},\n' +
    '{"kind":"person","name":"束磊","relation":"挚友","quote":"天河机场接机"},\n' +
    '{"kind":"event","name":"","title":"搬到隔断房"'; // 最后一个对象被截断
  const got = parseJsonArray(truncated);
  assert.equal(got.length, 2, "截断前两个完整对象必须救回来，不能整批丢成 0");
  assert.equal(got[0].name, "赵鑫");
  assert.equal(got[1].name, "束磊");
});

await t("完整数组照常解析，混杂坏对象不影响好对象", async () => {
  const good = '[{"kind":"person","name":"A"},{"kind":"event","title":"B"}]';
  assert.equal(parseJsonArray(good).length, 2);
  const mixed = '```json\n[{"kind":"person","name":"A"},{坏对象}, {"kind":"event","title":"B"}]\n```';
  const got = parseJsonArray(mixed);
  assert.equal(got.length, 2, "坏对象跳过，好的两条仍要救回");
  assert.deepEqual(parseJsonArray("纯文本没有数组"), [], "无数组文本应返回空数组");
});

await t("叙事提示词明确允许表格单元格作 quote（否则人物条目 quote 全空）", async () => {
  assert.ok(NARRATIVE_SYSTEM.includes("表格"), "提示词要说明表格行也能摘 quote");
  assert.ok(NARRATIVE_SYSTEM.includes("quote 留空"), "要明确禁止把 quote 留空，这是人物层为 0 的直接触发点");
});

await t("P0-A：叙事主题表从 6 扩到 24-40，老主题在前保证游标平滑", async () => {
  assert.ok(NARRATIVE_TOPICS.length >= 24 && NARRATIVE_TOPICS.length <= 40,
    "主题数应在 24-40，实际 " + NARRATIVE_TOPICS.length);
  assert.deepEqual(NARRATIVE_TOPICS.slice(0, 6), ["竹笛", "赵鑫", "金色港湾", "大二", "买房", "王齐铭"],
    "老 6 个主题必须在前，游标停在 i=6 时才能自然续到新维度");
  assert.equal(new Set(NARRATIVE_TOPICS).size, NARRATIVE_TOPICS.length, "主题不能重复");
});

await t("P0-A：主题覆盖此前空白的听歌/恋爱/学习维度，且都非空词", async () => {
  const s = new Set(NARRATIVE_TOPICS);
  assert.ok(["周杰伦", "MP3", "耳机"].some((w) => s.has(w)), "听歌维度应有代表词");
  assert.ok(["暗恋", "女朋友", "分手"].some((w) => s.has(w)), "恋爱维度应有代表词");
  assert.ok(["高考", "艺考", "考研"].some((w) => s.has(w)), "学习维度应有代表词");
  assert.ok(NARRATIVE_TOPICS.every((w) => typeof w === "string" && w.trim().length > 0), "不得有空主题");
  assert.deepEqual(deriveNarrativeTopics(), NARRATIVE_TOPICS, "派生函数应稳定可复现");
});

console.log("daily-batch: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
