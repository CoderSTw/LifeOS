// 2026-11-21 接管审计 · 两处过宽正则回归测试
// 起因：
//  ① intent.js 的「体检强制 query」分支缺 declarative 守卫，把陈述句「我的体检报告去年就做好了」
//     夺走 record 归属——这类话是该落库的起居注，不是要查档案。
//  ② lifeos-kit.js 小抄历史黑名单含「什么工作/哪些工作/做过什么/干过什么」，
//     「我在文化宫做什么工作」问的是当前状态，却被拦出不走小抄，与小抄里正确的当前工作条目冲突。
// 全部纯函数 + 假 DB，不连生产、不调模型。
import assert from "node:assert/strict";
import { ruleClassify } from "../src/intent.js";
import { tryFactAnswer } from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; });

console.log("审计回归 · 意图分类");

await t("体检陈述句必须落 record，不能被强制判成 query", () => {
  for (const s of ["我的体检报告去年就做好了", "体检报告我去年存过一份"]) {
    const r = ruleClassify(s);
    assert.equal(r.intent, "record", s + " → 实得 " + r.intent);
    assert.ok(r.confidence >= 0.8, s + " 的置信度应足够高以跳过模型：" + r.confidence);
  }
});

await t("分析请求仍走 query，不能被新守卫误伤成 record", () => {
  const r = ruleClassify("结合我的体检报告和昨天的数据给个结论");
  assert.equal(r.intent, "query", "实得 " + r.intent);
});

await t("真正的体检问句仍需 query", () => {
  const r = ruleClassify("我的体检报告怎么看");
  assert.equal(r.intent, "query", "实得 " + r.intent);
});

console.log("审计回归 · 一页小抄黑名单");

const WORK_ROWS = [
  { fact_key: "工作|单位|在哪上班|职业", value: "你在青岛市工人文化宫（青岛市职工学校）工作。" },
  { fact_key: "卡巴机器人|卡巴工作|卡巴离开|离开卡巴|卡巴工资",
    value: "2017 年进入武汉经开区万达广场四楼的卡巴机器人做市场；2018 年初离开。" }
];
const fakeEnv = (rows) => ({
  KV: null,
  DB: {
    prepare(sql) {
      return {
        bind() { return this; },
        async all() {
          if (/FROM pinned_facts/.test(sql)) return { results: rows };
          if (/FROM fact_index/.test(sql)) return { results: [] };
          return { results: [] };
        },
        async first() { return null; }
      };
    }
  }
});

await t("当前工作问句应命中一页小抄（不再被历史黑名单拦掉）", async () => {
  const r = await tryFactAnswer(fakeEnv(WORK_ROWS), "我在文化宫做什么工作");
  assert.ok(r, "不应返回 null——修复前正是被黑名单拦掉");
  assert.equal(r.retrieval, "pinned_fact");
  assert.match(r.answer, /文化宫/);
});

await t("历史工作问句仍必须被拦（交给档案检索，不能拿当前工作糊弄）", async () => {
  for (const q of ["我第一份工作是什么", "我最早在哪工作", "我以前做过什么工作"]) {
    const r = await tryFactAnswer(fakeEnv(WORK_ROWS), q);
    assert.equal(r, null, q + " 应被历史黑名单拦掉，实得：" + JSON.stringify(r));
  }
});

console.log("\n" + n + " passed" + (bad ? ", " + bad + " FAILED" : ""));
