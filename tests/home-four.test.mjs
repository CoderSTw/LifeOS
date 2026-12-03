// P5-B 首页四问：结构契约 + 全表失败降级（绝不因单表缺失挂掉）。
import assert from "node:assert/strict";
import { homeFour } from "../src/lifeos-kit.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 假 env：可选让所有查询 throw（模拟老库/表缺失）
function envAll(rowsByTable, mode = "ok") {
  return {
    KV: { async get() { return null; }, async put() {} },
    DB: {
      prepare(sql) {
        const step = {
          binds: [],
          bind(...v) { step.binds = v; return step; },
          async all() {
            if (mode === "throw") throw new Error("no such table");
            for (const [re, rows] of Object.entries(rowsByTable || {})) {
              if (new RegExp(re).test(sql)) return { results: rows };
            }
            return { results: [] };
          },
          async first() { const r = await step.all(); return r.results[0] || null; },
          async run() { return { meta: { changes: 0 } }; }
        };
        return step;
      }
    }
  };
}

// U-049（2026-12-02）：从四句砍到两句。
// 砍掉的：「我最近怎么样」（一眼卡的天气行 + 健康卡的「今天记了」已覆盖，重复）、
//         「它了解到什么」（人物/事件/事实计数是工程指标，Owner 说对他没用）。
// 留下的是真需要他动手/留意的两句。
t("一眼两句：恒为 2 条，每条有 q/a/anchor", async () => {
  const r = await homeFour(envAll({}));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2, "只留两句");
  for (const it of r.items) {
    assert.ok(it.q && typeof it.a === "string" && it.anchor, JSON.stringify(it));
  }
  assert.deepEqual(r.items.map((x) => x.q), ["要我确认什么", "值得关注"]);
  // 砍掉的两句不能再回来
  assert.ok(!r.items.some((x) => x.q === "我最近怎么样"));
  assert.ok(!r.items.some((x) => x.q === "它了解到什么"));
  // 锚点必须指今天页真实存在的 id
  for (const it of r.items) {
    assert.ok(["tcardSec", "tdecSec", "tintSec", "tdigestSec", "tsysSec"].includes(it.anchor), "锚点异常：" + it.anchor);
  }
});

t("表全缺（老库）：不抛异常，两句照样出", async () => {
  const r = await homeFour(envAll({}, "throw"));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 2);
  for (const it of r.items) assert.ok(it.q && typeof it.a === "string" && it.anchor);
});

t("有积压数据：待确认数进第①句、复盘到期进第②句", async () => {
  const env = envAll({
    "FROM lifeos_person WHERE": [{ persons: 5, events: 8, facts: 12 }],
    "confirm_cards WHERE status='pending'": [{ n: 3 }],
    "pinned_proposal WHERE status='pending'": [{ n: 90 }],
    "lifeos_gap WHERE status='pending'": [{ n: 11 }],
    "FROM lifeos_decisions WHERE review_at IS NOT NULL": [
      { decision_id: "DC-X", problem: "要不要接 offer", review_at: "2026-11-20", status: "confirmed" }
    ],
    "lifeos_cron_run": [], "lifeos_daily_job": [], "lifeos_ai_usage": [],
    "lifeos_backup_heartbeat": [{ ok: 1, finished_at: "2026-11-23 10:00:00" }],
    "lifeos_data_source": [], "FROM documents": [{ approx_bytes: 1000 }],
    "lifeos_shadow_run": [], "FROM lifeos_gap WHERE status IN": []
  });
  // interviewNext 需要 lifeos_gap 行——返回一条待问题
  env.DB._ = true;
  const r = await homeFour(env);
  assert.equal(r.ok, true);
  assert.match(r.items[0].a, /93 条待确认|有 93 条等确认/, "要报积压数: " + r.items[0].a);
  assert.equal(r.items[0].anchor, "tcardSec", "无访谈题时锚点须指常驻的确认板块");
  assert.match(r.items[1].a, /1 个决策到复盘时间/, "第②句优先报复盘到期: " + r.items[1].a);
});

t("有 AI 决策提议待拍板：第①句点名提议数、锚点指常显的决策板块", async () => {
  const env = envAll({
    "FROM lifeos_person WHERE": [{ persons: 5, events: 8, facts: 12 }],
    "confirm_cards WHERE status='pending'": [{ n: 1 }],
    "pinned_proposal WHERE status='pending'": [{ n: 40 }],
    "lifeos_gap WHERE status='pending'": [{ n: 2 }],
    "FROM lifeos_gap WHERE kind='decision' AND status IN": [
      { id: 9, question: "你在做一个决定：「要不要接 offer」", hint: "decision_proposal|{\"problem\":\"要不要接 offer\"}", created_at: "2026-11-23T10:00:00Z" }
    ],
    "FROM lifeos_gap WHERE status IN": [],
    "lifeos_cron_run": [], "lifeos_daily_job": [], "lifeos_ai_usage": [],
    "lifeos_backup_heartbeat": [], "lifeos_data_source": [],
    "FROM documents": [{ approx_bytes: 1000 }], "lifeos_shadow_run": []
  });
  const r = await homeFour(env);
  assert.match(r.items[0].a, /1 条决策提议等你拍板/, "须点名提议数: " + r.items[0].a);
  assert.equal(r.items[0].anchor, "tdecSec", "有提议时锚点必须指决策板块（常显，跳了不空）");
});

setTimeout(() => {
  console.log("home-four: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
