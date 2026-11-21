// 个人健康看板：只读规则、不调模型、不写库；每条建议都有真实数字与样本天数。
import assert from "node:assert/strict";
import { personalHealth } from "../src/personal-health.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

function fakeEnv({ anchor = "2026-11-20", recent = [], baseline = null, insight = null } = {}) {
  const writes = [];
  const db = {
    prepare(sql) {
      if (/\b(INSERT|UPDATE|DELETE)\b/i.test(sql)) writes.push(sql);
      return {
        bind() { return this; },
        async first() {
          if (/FROM health_daily ORDER BY date DESC/.test(sql)) return { date: anchor };
          if (/FROM health_daily WHERE date </.test(sql)) return baseline;
          if (/FROM health_insights/.test(sql)) return insight;
          return null;
        },
        async all() {
          if (/FROM health_daily WHERE date <=/.test(sql)) return { results: recent };
          return { results: [] };
        }
      };
    }
  };
  return { env: { DB: db }, writes };
}

const week = (sleep = 420, steps = 5000, hr = 70, hrv = 50) =>
  Array.from({ length: 5 }, (_, i) => ({
    date: "2026-11-1" + (6 + i),
    steps, sleep_total_min: sleep, resting_hr: hr, hrv_ms: hrv
  }));

try {
  await t("无健康数据时如实说缺数据，不编造建议", async () => {
    const { env } = fakeEnv({ anchor: null });
    const h = await personalHealth(env);
    assert.equal(h.ok, true);
    assert.equal(h.focus, null);
    assert.equal(h.reason, "no_health_data");
    assert.match(h.lines[0], /还没有健康数据/);
  });

  await t("睡眠比基线少 40 分钟时，focus 锁定睡眠并给出动作", async () => {
    const { env, writes } = fakeEnv({
      recent: week(380, 5000, 70, 50),
      baseline: { steps: 6000, sleep_total_min: 420, resting_hr: 70, hrv_ms: 50 }
    });
    const h = await personalHealth(env);
    assert.equal(h.focus.key, "sleep");
    assert.match(h.focus.title, /40 分钟/);
    assert.match(h.focus.action, /提前 30 分钟/);
    assert.match(h.focus.why, /近 5 天/);
    assert.equal(writes.length, 0, "只读看板不能写库");
  });

  await t("指标都在基线内时说'没有明显要调整的事'，不硬凑问题", async () => {
    const { env } = fakeEnv({
      recent: week(440, 6000, 70, 50),
      baseline: { steps: 6200, sleep_total_min: 430, resting_hr: 70, hrv_ms: 52 }
    });
    const h = await personalHealth(env);
    assert.equal(h.focus.key, "stable");
    assert.match(h.focus.action, /保持现在的节奏/);
  });

  await t("已有健康分析时附上摘要，但 focus 仍由规则独立给出", async () => {
    const { env } = fakeEnv({
      recent: week(380, 5000, 70, 50),
      baseline: { steps: 6000, sleep_total_min: 430, resting_hr: 70, hrv_ms: 50 },
      insight: { date: "2026-11-20", summary: "睡眠偏短", bullets_json: '["早点睡"]', flag: "yellow" }
    });
    const h = await personalHealth(env);
    assert.equal(h.focus.key, "sleep");
    assert.equal(h.insight.summary, "睡眠偏短");
    assert.deepEqual(h.insight.bullets, ["早点睡"]);
  });

  console.log("personal-health: " + n + " 项通过");
} catch (e) { console.error(e); process.exitCode = 1; }
