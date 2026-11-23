// P2-B 影子测试单测：旧管线冻结快照行为、双闸口差集、端到端只读红线。
// 红线（比功能更重要）：runShadowRound 绝不允许出现对生产档案表的写 SQL——
// pinned_proposal / lifeos_person / lifeos_event / documents / confirm_cards。
// 出现一次就是事故（影子跑错一千次也不能污染档案）。
import assert from "node:assert/strict";
import {
  oldJunkVerdict, oldFactGate, newFactGate, oldVerifyNarrative, looksReal,
  runShadowRound, shadowSummary, SHADOW_DAILY_CAP
} from "../src/shadow-diff.js";
import { junkVerdict } from "../src/daily-batch.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// ---------------------------------------------------------------- 旧四条冻结快照
t("旧 junkVerdict 四条与 P1-9 之前一致：四类垃圾照拦", () => {
  assert.ok(oldJunkVerdict("371700201110000698"), "纯编号");
  assert.ok(oldJunkVerdict("邮件 2017-08-23 ～ 2026-09-07"), "时间范围");
  assert.ok(oldJunkVerdict("湖北省武汉市"), "行政区划");
  assert.ok(oldJunkVerdict("拾光35岁"), "网名人设");
});
t("旧 junkVerdict 不误伤真事实（历史踩坑三条照旧放行）", () => {
  assert.equal(oldJunkVerdict("2014-06-05 打钱 500"), null);
  assert.equal(oldJunkVerdict("2016-08首台iPhone"), null);
  assert.equal(oldJunkVerdict("金色港湾"), null);
});
t("影子意义所在：新闸口拦的（问句/客套）旧闸口放行——差额就是净拦截", () => {
  // Owner 点名的真实垃圾：旧管线会写进候选，新管线在源头拦下。
  const junk = ["在哪里可以找到体检报告？", "好的，收到，谢谢！", "对方提到了王五"];
  for (const v of junk) {
    assert.equal(oldJunkVerdict(v), null, "旧四条应放行: " + v);
    assert.ok(junkVerdict(v), "新全量应拦截: " + v);
  }
});

// ---------------------------------------------------------------- 双闸口差集
t("oldFactGate/newFactGate 同一输入：新闸口按 value 拦、别名去重不产生假拦截", () => {
  const items = [
    { key: "彭婷|彭婷|彭婷", value: "彭婷是我大学室友的老婆", person: "彭婷" }, // 别名复读：改 key 不丢条目
    { key: "体检", value: "在哪里可以找到体检报告？", person: "" },              // 问句：新拦旧放
    { key: "体重", value: "体重70公斤", person: "" }                              // 两代都放行
  ];
  const oldKept = oldFactGate(items), newKept = newFactGate(items);
  assert.equal(oldKept.length, 3);
  assert.equal(newKept.length, 2, "问句被新闸口拦截");
  const caught = oldKept.filter((x) => !new Set(newFactGate(items).map((y) => y.value)).has(x.value));
  assert.equal(caught.length, 1);
  assert.equal(caught[0].value, "在哪里可以找到体检报告？");
  assert.equal(looksReal(caught[0].value), false, "问句不该算疑似误杀");
});
t("叙事双闸口：假人名（女）与垃圾标题旧放新拦", () => {
  const body = "档案表格 | 女 与你是助手关系 | 2023 |";
  const items = [
    { kind: "person", name: "女", relation: "助手", quote: "女 与你是助手关系" },
    { kind: "event", title: "提醒事项和足球有什么关系？", quote: "档案表格 | 女 与你是助手关系 | 2023 |" },
    { kind: "event", title: "考过了教师资格证", quote: "档案表格 | 女 与你是助手关系 | 2023 |" }
  ];
  const docs = [{ doc_id: "D1", title: "T", category: "", body }];
  const oldKept = oldVerifyNarrative(items, docs), newKept = verifyNarrativeItemsShim(items, docs);
  assert.equal(oldKept.length, 3, "旧闸口三条全放行");
  assert.equal(newKept.length, 1, "新闸口只留真事件");
  assert.equal(newKept[0].title, "考过了教师资格证");
});
// 与 shadow-diff 内部同一口径：直接引生产闸口
import { verifyNarrativeItems } from "../src/daily-batch.js";
function verifyNarrativeItemsShim(items, docs) { return verifyNarrativeItems(items, docs); }

// ---------------------------------------------------------------- 端到端假环境
const NOW_IN_WINDOW = Date.parse("2026-11-23T18:00:00Z");  // 北京 11-24 02:00（窗口内）
const NOW_OUT_WINDOW = Date.parse("2026-11-23T06:00:00Z");  // 北京 14:00（窗口外）

function makeEnv() {
  const writes = [];
  const kv = {};
  const docs = [
    { doc_id: "D-A", title: "回忆录一", body: "我在江南大学学过竹笛，后来放弃了。2014年买过第一部iPhone。在哪里可以找到体检报告？" },
    { doc_id: "D-B", title: "时间线", body: "2019年考过了教师资格证。女 与你是助手关系。提醒事项和足球有什么关系？" }
  ];
  const db = {
    prepare(sql) {
      const step = {
        bind(...v) { step.binds = v; return step; },
        async all() {
          if (/FROM documents/.test(sql)) {
            const need = Number(step.binds[0]) || 0, off = Number(step.binds[1]) || 0;
            return { results: docs.slice(off, off + need) };
          }
          if (/FROM lifeos_shadow_run/.test(sql)) return { results: (step.rows || []) };
          return { results: [] };
        },
        async run() { writes.push({ sql, binds: step.binds }); return { meta: { changes: 1 } }; },
        async first() { return null; }
      };
      return step;
    },
    writes
  };
  const env = {
    DB: db,
    KV: {
      async get(k) { return kv[k] === undefined ? null : kv[k]; },
      async put(k, v) { kv[k] = String(v); },
      async delete(k) { delete kv[k]; }
    },
    _kv: kv, _docs: docs
  };
  return env;
}
// 固定"模型输出"：旧提示词抽 3 条（含 1 条问句垃圾），新提示词抽 2 条（规矩生效后），
// 叙事抽 3 条（含假人名与问句标题——新闸口该拦 2 条）。
function fakeCall() {
  const seen = [];
  return async (system, doc, maxTokens, taskTag) => {
    seen.push(taskTag);
    if (taskTag === "shadow_fact_old") {
      return '[{"key":"竹笛","value":"我在江南大学学过竹笛"},{"key":"体检|体检","value":"在哪里可以找到体检报告？"},{"key":"iPhone","value":"2014年买过第一部iPhone"}]';
    }
    if (taskTag === "shadow_fact_new") {
      return '[{"key":"竹笛","value":"我在江南大学学过竹笛"},{"key":"iPhone","value":"2014年买过第一部iPhone"}]';
    }
    return '[{"kind":"person","name":"女","relation":"助手","quote":"女 与你是助手关系"},' +
      '{"kind":"event","title":"提醒事项和足球有什么关系？","quote":"提醒事项和足球有什么关系？"},' +
      '{"kind":"event","title":"考过了教师资格证","quote":"2019年考过了教师资格证。"}]';
  };
}

t("端到端：窗口内跑一班，只写 lifeos_shadow_run，caught 双链合计 3", async () => {
  const env = makeEnv();
  const r = await runShadowRound(env, { now: NOW_IN_WINDOW, call: fakeCall() });
  assert.equal(r.ok, true);
  assert.equal(r.status, "ok");
  assert.equal(r.fact.caught, 1, "事实链：问句被新闸口拦");
  assert.equal(r.narr.caught, 2, "叙事链：假人名+问句标题被新闸口拦");
  assert.equal(r.caught, 3);
  // 红线：全部写 SQL 只允许碰 lifeos_shadow_run
  for (const w of env.DB.writes) {
    assert.ok(/INSERT INTO lifeos_shadow_run/.test(w.sql),
      "影子写库越界（污染生产档案）: " + w.sql.slice(0, 80));
  }
  assert.equal(env._kv["dq:shadow:2026-11-24"], "3", "封顶计数 +3");
  assert.equal(env._kv["dq:shadow:cursor"], "2", "语料游标前进 2 篇");
});
t("窗口外且非 force：直接跳过，一次模型都不调", async () => {
  const env = makeEnv();
  let calls = 0;
  const call = async () => { calls++; return "[]"; };
  const r = await runShadowRound(env, { now: NOW_OUT_WINDOW, call });
  assert.equal(r.skipped, "out_of_window");
  assert.equal(calls, 0);
});
t("日封顶硬红线：余额 78 时 78+3>80 收手——force 也绕不过（Owner 成本红线）", async () => {
  const env = makeEnv();
  env._kv["dq:shadow:2026-11-24"] = "78";
  const r = await runShadowRound(env, { now: NOW_IN_WINDOW, call: fakeCall(), force: true });
  assert.equal(r.skipped, "daily_cap");
  assert.equal(r.cap, SHADOW_DAILY_CAP);
});
t("同班幂等：第二班进入被 tick 键挡下", async () => {
  const env = makeEnv();
  const r1 = await runShadowRound(env, { now: NOW_IN_WINDOW, call: fakeCall() });
  assert.equal(r1.ok, true);
  const r2 = await runShadowRound(env, { now: NOW_IN_WINDOW + 1000, call: fakeCall() });
  assert.equal(r2.skipped, "tick_done", "同一 20 分钟班不双跑");
});
t("汇总查询形状：shadowSummary 返回 by_day/total/cap", async () => {
  const env = makeEnv();
  env.DB.prepare = (orig => (sql) => {
    const step = orig(sql);
    const first = step.all;
    step.all = async () => (/lifeos_shadow_run/.test(sql) ? { results: [{ day: "2026-11-24" }] } : { results: [] });
    return step;
  })(env.DB.prepare.bind(env.DB));
  const s = await shadowSummary(env, 7);
  assert.equal(s.ok, true);
  assert.equal(s.cap_per_day, 80);
  assert.ok(Array.isArray(s.by_day));
});

setTimeout(() => {
  console.log("shadow-diff: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 500);
