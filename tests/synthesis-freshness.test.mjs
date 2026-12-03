// U-048：综合的两道门槛（2026-12-02）
//
// 起因：今天页「整理」卡里长期挂着一句「今天仍在持续戒烟」。
// 查线上库是 2026-11-20 那篇综合（doc_syn_20261120_0xap），只基于 1 条记录生成，
// 模型把原话复述了一遍；而 latestSynthesis 只取「最新一篇」不看日期，
// 于是 12 天前的复述被当成今天的结论一直显示。
//
// 两道门槛各有一条测试守着：
//   1. 取用：超过 SYNTHESIS_FRESH_DAYS 天的综合不再返回（stale）；
//   2. 生成：记录 + 想法不足 2 条就不生成（too_thin）——1 条凑不出关联，只会复述。
import assert from "node:assert/strict";
import { latestSynthesis, buildDailySynthesis, SYNTHESIS_FRESH_DAYS } from "../src/synthesis.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 北京日期（与 src/health.js 的 beijingDate 同口径）
function bjDay(offsetDays = 0) {
  const ms = Date.now() + 8 * 3600 * 1000 + offsetDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

function synDoc(day, points) {
  const body = [
    "# 综合", "",
    "- 日期：" + day,
    "- 来源：daily_synthesis（model）",
    "- 依据：1 条记录 / 0 条想法", "",
    "## 今天的结论",
    points.map((p, i) => (i + 1) + ". " + p).join("\n"), ""
  ].join("\n");
  return { doc_id: "doc_syn_" + day.replace(/-/g, ""), title: day + " 综合", content: body, created_at: day + "T15:10:00.000Z" };
}

// 极简假 DB：documents 查询回放固定行；日常记录 / 妙想按表名分流
function fakeEnv({ doc = null, records = [], ideas = [] } = {}) {
  const writes = [];
  return {
    writes,
    env: {
      DB: {
        prepare(sql) {
          const step = {
            binds: [],
            bind(...v) { step.binds = v; return step; },
            async first() {
              if (/FROM documents WHERE category='综合'/.test(sql)) return doc;
              if (/FROM documents WHERE logical_key=\?1/.test(sql)) return null;
              if (/FROM health_daily WHERE date=\?1/.test(sql)) return null;
              if (/FROM lifeos_idea WHERE record_date=\?1/.test(sql)) return null;
              return null;
            },
            async all() {
              if (/category='日常记录'/.test(sql)) return { results: records.map((r) => ({ title: "", content: "- Inbox：x\n\n" + r })) };
              if (/FROM lifeos_idea/.test(sql)) return { results: ideas.map((i) => ({ content: i })) };
              if (/FROM health_daily ORDER BY date DESC/.test(sql)) return { results: [] };
              return { results: [] };
            },
            async run() { writes.push(sql); return { meta: { changes: 1 } }; }
          };
          return step;
        }
      }
    }
  };
}

t("取用门槛：12 天前的综合判为过期，不再当成今天的结论", async () => {
  const old = synDoc(bjDay(-12), ["今天仍在持续戒烟。（依据：'还在持续戒烟'）"]);
  const { env } = fakeEnv({ doc: old });
  const r = await latestSynthesis(env);
  assert.equal(r.ok, true);
  assert.equal(r.stale, true, "应标记 stale");
  assert.equal(r.age, 12, "应算出 12 天");
  assert.deepEqual(r.points, [], "过期综合不能返回任何结论");
});

t("取用门槛：昨天的综合照常返回", async () => {
  const fresh = synDoc(bjDay(-1), ["昨晚睡了 7.2 小时，比前天多 20 分钟。"]);
  const { env } = fakeEnv({ doc: fresh });
  const r = await latestSynthesis(env);
  assert.equal(r.ok, true);
  assert.ok(!r.stale, "新鲜的综合不应被标记过期");
  assert.equal(r.points.length, 1);
  assert.match(r.points[0], /7\.2 小时/);
});

t("取用门槛：刚好卡在保质期边界上仍算新鲜", async () => {
  const edge = synDoc(bjDay(-SYNTHESIS_FRESH_DAYS), ["边界那天的一条结论。"]);
  const { env } = fakeEnv({ doc: edge });
  const r = await latestSynthesis(env);
  assert.ok(!r.stale, "第 " + SYNTHESIS_FRESH_DAYS + " 天仍应可用");
  assert.equal(r.points.length, 1);
});

t("生成门槛：只有 1 条记录时不生成综合（1 条凑不出关联，只会复述）", async () => {
  const { env, writes } = fakeEnv({ records: ["还在持续戒烟"] });
  const r = await buildDailySynthesis(env, { day: bjDay(0), call: async () => { throw new Error("不该调模型"); } });
  assert.equal(r.ok, true);
  assert.equal(r.skipped, "too_thin");
  assert.equal(r.records, 1);
  assert.equal(writes.length, 0, "不该写库");
});

t("生成门槛：0 条时同样跳过（原来叫 nothing_today，现在统一 too_thin）", async () => {
  const { env, writes } = fakeEnv({});
  const r = await buildDailySynthesis(env, { day: bjDay(0) });
  assert.equal(r.skipped, "too_thin");
  assert.equal(writes.length, 0);
});

t("生成门槛：记录 + 想法凑够 2 条才生成", async () => {
  const { env, writes } = fakeEnv({ records: ["还在持续戒烟"], ideas: ["想把跑步捡回来"] });
  const r = await buildDailySynthesis(env, {
    day: bjDay(0),
    call: async () => ({ ok: true, text: JSON.stringify({ points: [{ text: "戒烟和想跑步是同一件事的两面。", basis: "依据：两条原话" }] }) })
  });
  assert.equal(r.ok, true);
  assert.ok(!r.skipped, "够 2 条不该跳过");
  assert.equal(r.source, "model");
  assert.equal(r.points.length, 1);
  assert.ok(writes.length >= 1, "应写库");
});

process.on("exit", () => {
  console.log(bad ? "综合门槛测试：" + bad + " 项失败" : "综合门槛测试全部通过（" + n + " 项）");
});
