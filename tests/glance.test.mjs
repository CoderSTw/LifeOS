// 一眼（U-049）：昨晚汇报 + 今日天气
//
// Owner 要的不是日志，是一句能读完的汇报：
//   做了些什么（成果）、额度用掉多少（比例）、有什么改进空间（一条建议）。
// 这里守着三条规矩：
//   1. 只算有产出的，skipped 不算成果；
//   2. 数字来自台账，不估不编；拿不到就不显示；
//   3. 建议只给一条，一周内干成过的不算问题。
import assert from "node:assert/strict";
import { nightReport, weatherText, airText, MS_DAILY_LIMIT } from "../src/glance.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

function bjDay(offsetDays = 0) {
  const ms = Date.now() + 8 * 3600 * 1000 + offsetDays * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

// jobRows: [{job, ok_runs, skip_runs, calls, rows}]
// lastOk:  [{job, last_ok}]
function fakeEnv({ jobRows = [], lastOk = [] } = {}) {
  return {
    DB: {
      prepare(sql) {
        const step = {
          bind() { return step; },
          async all() {
            if (/last_ok_day AS last_ok/.test(sql)) return { results: lastOk };
            if (/FROM lifeos_job_state WHERE day=\?1/.test(sql)) return { results: jobRows };
            return { results: [] };
          },
          async first() { return null; },
          async run() { return { meta: { changes: 0 } }; }
        };
        return step;
      }
    }
  };
}

t("有产出：成果按数量倒序，最多三条，拼成一句人话", async () => {
  const env = fakeEnv({
    jobRows: [
      { job: "interview_refresh", ok_runs: 1, skip_runs: 0, calls: 0, rows: 11 },
      { job: "insights", ok_runs: 1, skip_runs: 0, calls: 0, rows: 1 },
      { job: "intent_hardening", ok_runs: 6, skip_runs: 0, calls: 7, rows: 0 },
      { job: "doc_digest", ok_runs: 0, skip_runs: 101, calls: 0, rows: 0 },
      { job: "gaps", ok_runs: 0, skip_runs: 102, calls: 0, rows: 0 }
    ]
  });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.ok, true);
  assert.equal(r.night.items.length, 2, "只有两条真产出");
  assert.match(r.night.headline, /访谈题 11 道/, r.night.headline);
  assert.match(r.night.headline, /健康洞察 1 条/, r.night.headline);
  // 空转的 job 不能进成果
  assert.doesNotMatch(r.night.headline, /文档摘要/);
  assert.doesNotMatch(r.night.headline, /补缺口/);
  // 自检任务不算成果（意图加固是自检，不是给用户的产出）
  assert.doesNotMatch(r.night.headline, /意图加固/);
});

t("全空转：不编成果，headline 为空", async () => {
  const env = fakeEnv({
    jobRows: [
      { job: "doc_digest", ok_runs: 0, skip_runs: 101, calls: 0, rows: 0 },
      { job: "gaps", ok_runs: 0, skip_runs: 102, calls: 0, rows: 0 }
    ]
  });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.ok, true);
  assert.equal(r.night.headline, "", "没成果就空着，不能凑");
  assert.equal(r.night.items.length, 0);
});

t("额度比例：按魔搭调用次数除以每日发放量", async () => {
  const env = fakeEnv({
    jobRows: [{ job: "modelscope_spend", ok_runs: 36, skip_runs: 0, calls: 108, rows: 0 }]
  });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.night.quota.used, 108);
  assert.equal(r.night.quota.limit, MS_DAILY_LIMIT);
  assert.equal(r.night.quota.pct, 43, "108/250 约 43%");
  assert.match(r.night.quotaText, /108\/250（43%），还剩 142 次/, r.night.quotaText);
});

t("额度没用：说「还没动」，不写 0%", async () => {
  const env = fakeEnv({ jobRows: [] });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.night.quota.used, 0);
  assert.equal(r.night.quotaText, "额度还没动");
});

t("建议：连续 7 天以上没干成活的才提，只提最久那一条", async () => {
  const env = fakeEnv({
    jobRows: [{ job: "interview_refresh", ok_runs: 1, skip_runs: 0, calls: 0, rows: 5 }],
    lastOk: [
      { job: "doc_digest", last_ok: bjDay(-12) },
      { job: "gaps", last_ok: bjDay(-20) },
      { job: "insights", last_ok: bjDay(-2) }      // 两天前干成过，不算问题
    ]
  });
  const r = await nightReport(env, bjDay(0));
  assert.match(r.night.tip, /补缺口已 20 天没产出/, r.night.tip);
  assert.doesNotMatch(r.night.tip, /健康洞察/, "一周内干成过的不提");
});

t("建议：都在一周内干成过，就不给建议（不硬凑）", async () => {
  const env = fakeEnv({
    jobRows: [],
    lastOk: [{ job: "doc_digest", last_ok: bjDay(-3) }]
  });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.night.tip, "");
});

t("没登记的 job 不显示，避免冒工程术语", async () => {
  const env = fakeEnv({
    jobRows: [{ job: "some_internal_job", ok_runs: 1, skip_runs: 0, calls: 0, rows: 99 }]
  });
  const r = await nightReport(env, bjDay(0));
  assert.equal(r.night.headline, "");
  assert.doesNotMatch(r.night.headline, /some_internal_job/);
});

t("天气文案：温度区间 + 降水 + 空气，缺哪个不说哪个", async () => {
  assert.equal(weatherText({ temp_max_c: 15.3, temp_min_c: 7.8, precipitation_mm: 0, pm25: 29.6 }),
    "8~15℃ · 空气 30 优");
  assert.match(weatherText({ temp_max_c: 15, temp_min_c: 8, precipitation_mm: 12 }), /有雨 12mm/);
  assert.match(weatherText({ temp_max_c: 15, temp_min_c: 8, precipitation_mm: 0.4 }), /零星小雨/);
  assert.equal(weatherText({}), "", "全缺就返回空串，不写「未知」");
});

t("空气质量分档按国标 24 小时均值", () => {
  assert.equal(airText(20), "优");
  assert.equal(airText(35), "优");
  assert.equal(airText(60), "良");
  assert.equal(airText(100), "轻度污染");
  assert.equal(airText(140), "中度污染");
  assert.equal(airText(200), "重度污染");
  assert.equal(airText(300), "严重污染");
});

process.on("exit", () => {
  console.log(bad ? "一眼测试：" + bad + " 项失败" : "一眼测试全部通过（" + n + " 项）");
});
