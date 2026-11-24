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

t("四问结构：恒为 4 条，每条有 q/a/anchor", async () => {
  const r = await homeFour(envAll({}));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 4);
  for (const it of r.items) {
    assert.ok(it.q && typeof it.a === "string" && it.anchor, JSON.stringify(it));
  }
  assert.deepEqual(r.items.map((x) => x.q), ["我最近怎么样", "它了解到什么", "要我确认什么", "值得关注"]);
  // 锚点回归：第①问的观察文本渲染在健康板块（tstate 在 thealthSec），
  // 不能指 hidden 的 tsynSec——点了跳空是体验 bug
  assert.equal(r.items[0].anchor, "thealthSec");
});

t("表全缺（老库）：不抛异常，四问照样出（数字为—）", async () => {
  const r = await homeFour(envAll({}, "throw"));
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 4);
  assert.match(r.items[1].a, /人物 —/);
});

t("有积压数据：待确认数进第③问、复盘到期进第④问", async () => {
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
  assert.match(r.items[1].a, /人物 5 · 事件 8 · 事实 12/);
  assert.match(r.items[2].a, /93 条待确认|有 93 条等确认/, "第③问要报积压数: " + r.items[2].a);
  assert.equal(r.items[2].anchor, "tcardSec", "无访谈题时第③问锚点须指常驻的确认板块");
  assert.match(r.items[3].a, /1 个决策到复盘时间/, "第④问优先报复盘到期: " + r.items[3].a);
});

t("有 AI 决策提议待拍板：第③问点名提议数、锚点指常显的决策板块", async () => {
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
  assert.match(r.items[2].a, /1 条决策提议等你拍板/, "第③问须点名提议数: " + r.items[2].a);
  assert.equal(r.items[2].anchor, "tdecSec", "有提议时锚点必须指决策板块（常显，跳了不空）");
});

setTimeout(() => {
  console.log("home-four: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
