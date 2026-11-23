// P5-A 可观测性单测：假台账喂数据，钉死 5 条阈值的触发/不触发边界。
import assert from "node:assert/strict";
import { makeHealth } from "../src/observability.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 假 D1：每条 SQL 用正则路由到数据集；表缺失 = throw（模块应按 null 处理）
// 假 KV：Map 语义（get 支持 "json" 型），供 backlog prev 轮转用
function fakeKV(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    _m: m,
    async get(k, type) { const v = m.get(k); if (v == null) return null; return type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { m.set(k, String(v)); },
  };
}
function fakeEnv(tables, kv = fakeKV()) {
  return {
    KV: kv,
    DB: {
      prepare(sql) {
        const step = {
          binds: [],
          bind(...v) { step.binds = v; return step; },
          async all() {
            for (const [re, rows] of Object.entries(tables || {})) {
              if (rows === "THROW") { if (new RegExp(re).test(sql)) throw new Error("no such table"); }
              if (new RegExp(re).test(sql)) return { results: typeof rows === "function" ? rows(step.binds) : rows };
            }
            throw new Error("unmatched sql in test: " + sql.slice(0, 80));
          },
          async first() { const r = await step.all(); return r.results[0] || null; }
        };
        return step;
      }
    }
  };
}
const HOUR = 3600000;
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();

t("健康态：一切正常时 healthy=true、alerts 空", async () => {
  const env = fakeEnv({
    "FROM lifeos_cron_run": [{ runs: 120, fails: 1, last_at: isoAgo(HOUR) }],
    "FROM lifeos_daily_job WHERE day >=": [],
    "FROM lifeos_backup_heartbeat": [{ backup_id: "x", ok: 1, finished_at: isoAgo(5 * HOUR).replace("T", " ").slice(0, 19) }],
    "confirm_cards WHERE status='pending'": [{ c: 4, p: 2, g: 6 }],
    "fails FROM lifeos_ai_usage WHERE ts": [{ total: 40, fails: 2 }],
    "FROM lifeos_data_source": [{ source_id: "health_shortcuts", last_status: "ok", last_sync_at: isoAgo(2 * HOUR).replace("T", " ").slice(0, 19), fail_streak: 0 }],
    "approx_bytes": [{ approx_bytes: 80 * 1048576 }],
    "FROM lifeos_shadow_run": [{ rounds: 12, caught: 3 }]
  });
  const s = await makeHealth(env).healthSummary();
  assert.equal(s.ok, true);
  assert.equal(s.healthy, true, "alerts=" + JSON.stringify(s.alerts));
  assert.equal(s.ai.rate, 0.05);
  assert.equal(s.db_bytes, 80 * 1048576);
  assert.equal(s.shadow.caught, 3);
});

t("阈值1：同一任务连续 3 次 error → job_streak_fail", async () => {
  const mk = (sts) => sts.map((s, i) => ({ job: "insights", status: s, started_at: isoAgo((i + 1) * HOUR) }));
  const env = fakeEnv({
    "FROM lifeos_cron_run": [{ runs: 10, fails: 0, last_at: null }],
    "FROM lifeos_daily_job WHERE day >=": [
      ...mk(["error", "error", "error"]),
      { job: "gaps", status: "ok", started_at: isoAgo(2 * HOUR) }, { job: "gaps", status: "error", started_at: isoAgo(3 * HOUR) }, { job: "gaps", status: "ok", started_at: isoAgo(4 * HOUR) }
    ],
    "FROM lifeos_backup_heartbeat": [{ ok: 1, finished_at: isoAgo(1 * HOUR).replace("T", " ").slice(0, 19) }],
    "confirm_cards WHERE status='pending'": [{ c: 1, p: 1, g: 1 }],
    "fails FROM lifeos_ai_usage WHERE ts": [{ total: 5, fails: 0 }],
    "FROM lifeos_data_source": [],
    "approx_bytes": [{ approx_bytes: 1 }],
    "FROM lifeos_shadow_run": [{ rounds: 0, caught: 0 }]
  });
  const s = await makeHealth(env).healthSummary();
  const a = s.alerts.find((x) => x.code === "job_streak_fail");
  assert.ok(a, "insights 三连败要报警: " + JSON.stringify(s.alerts));
  assert.match(a.message, /insights/);
  assert.ok(!s.alerts.some((x) => x.message.indexOf("gaps") >= 0), "gaps 不是连续失败，不报");
});

t("阈值2：备份 30h 前成功 → backup_stale；从未上报 → no_heartbeat 不报警", async () => {
  const base = {
    "FROM lifeos_cron_run": [{ runs: 1, fails: 0, last_at: null }],
    "FROM lifeos_daily_job WHERE day >=": [],
    "confirm_cards WHERE status='pending'": [{ c: 0, p: 0, g: 0 }],
    "fails FROM lifeos_ai_usage WHERE ts": [{ total: 0, fails: 0 }],
    "FROM lifeos_data_source": [],
    "approx_bytes": [{ approx_bytes: 1 }],
    "FROM lifeos_shadow_run": [{ rounds: 0, caught: 0 }]
  };
  const s1 = await makeHealth(fakeEnv({ ...base, "FROM lifeos_backup_heartbeat": [{ ok: 1, finished_at: isoAgo(30 * HOUR).replace("T", " ").slice(0, 19) }] })).healthSummary();
  assert.ok(s1.alerts.some((x) => x.code === "backup_stale"), "30 小时要报");
  assert.equal(s1.healthy, false);
  const s2 = await makeHealth(fakeEnv({ ...base, "FROM lifeos_backup_heartbeat": "THROW" })).healthSummary();
  assert.ok(s2.alerts.some((x) => x.code === "backup_no_heartbeat"), "无表时给提示级");
  assert.equal(s2.healthy, true, "无心跳只提示不算不健康");
});

t("阈值3：积压 prev=10 → 今天 20 涨超 50% 且差≥5 报；14 不报（prev 来自 KV 轮转）", async () => {
  const base = {
    "FROM lifeos_cron_run": [{ runs: 1, fails: 0, last_at: null }],
    "FROM lifeos_daily_job WHERE day >=": [],
    "FROM lifeos_backup_heartbeat": [{ ok: 1, finished_at: isoAgo(HOUR).replace("T", " ").slice(0, 19) }],
    "fails FROM lifeos_ai_usage WHERE ts": [{ total: 0, fails: 0 }],
    "FROM lifeos_data_source": [],
    "approx_bytes": [{ approx_bytes: 1 }],
    "FROM lifeos_shadow_run": [{ rounds: 0, caught: 0 }]
  };
  const prevDay = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const kv1 = fakeKV({ "dq:backlog:prev": JSON.stringify({ day: prevDay, total: 10 }) });
  const s1 = await makeHealth(fakeEnv({ ...base, "confirm_cards WHERE status='pending'": [{ c: 8, p: 7, g: 5 }] }, kv1)).healthSummary();
  assert.equal(s1.backlog.prev, 10, "昨天的 prev 要读到");
  assert.ok(s1.alerts.some((x) => x.code === "backlog_growth"), "20 vs 10 要报");
  const kv2 = fakeKV({ "dq:backlog:prev": JSON.stringify({ day: prevDay, total: 10 }) });
  const s2 = await makeHealth(fakeEnv({ ...base, "confirm_cards WHERE status='pending'": [{ c: 6, p: 4, g: 4 }] }, kv2)).healthSummary();
  assert.ok(!s2.alerts.some((x) => x.code === "backlog_growth"), "14 vs 10 涨幅不够不报");
  // 当天重复调用不许把 prev 刷成今天值（否则永远不涨）
  const todayKey = "dq:backlog:written:" + new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const kv3 = fakeKV({ "dq:backlog:prev": JSON.stringify({ day: prevDay, total: 10 }), [todayKey]: "1" });
  const s3 = await makeHealth(fakeEnv({ ...base, "confirm_cards WHERE status='pending'": [{ c: 8, p: 7, g: 5 }] }, kv3)).healthSummary();
  assert.equal(s3.backlog.prev, 10, "第二次调用 prev 仍是昨天的 10");
});

t("阈值4：AI 失败率 40% 且样本≥10 → ai_fail_rate；样本 5 次不报", async () => {
  const base = {
    "FROM lifeos_cron_run": [{ runs: 1, fails: 0, last_at: null }],
    "FROM lifeos_daily_job WHERE day >=": [],
    "FROM lifeos_backup_heartbeat": [{ ok: 1, finished_at: isoAgo(HOUR).replace("T", " ").slice(0, 19) }],
    "FROM lifeos_data_source": [],
    "approx_bytes": [{ approx_bytes: 1 }],
    "FROM lifeos_shadow_run": [{ rounds: 0, caught: 0 }]
  };
  const s1 = await makeHealth(fakeEnv({ ...base, "fails FROM lifeos_ai_usage WHERE ts": [{ total: 10, fails: 4 }] })).healthSummary();
  assert.ok(s1.alerts.some((x) => x.code === "ai_fail_rate"), "4/10 要报");
  const s2 = await makeHealth(fakeEnv({ ...base, "fails FROM lifeos_ai_usage WHERE ts": [{ total: 5, fails: 3 }] })).healthSummary();
  assert.ok(!s2.alerts.some((x) => x.code === "ai_fail_rate"), "样本太小不报");
});

t("阈值5：3 个源 failing → sync_outage", async () => {
  const srcs = [1, 2, 3].map((i) => ({ source_id: "s" + i, last_status: "failing", last_sync_at: isoAgo(HOUR).replace("T", " ").slice(0, 19), fail_streak: 3 }));
  const env = fakeEnv({
    "FROM lifeos_cron_run": [{ runs: 1, fails: 0, last_at: null }],
    "FROM lifeos_daily_job WHERE day >=": [],
    "FROM lifeos_backup_heartbeat": [{ ok: 1, finished_at: isoAgo(HOUR).replace("T", " ").slice(0, 19) }],
    "fails FROM lifeos_ai_usage WHERE ts": [{ total: 0, fails: 0 }],
    "FROM lifeos_data_source": srcs,
    "approx_bytes": [{ approx_bytes: 1 }],
    "FROM lifeos_shadow_run": [{ rounds: 0, caught: 0 }]
  });
  const s = await makeHealth(env).healthSummary();
  assert.ok(s.alerts.some((x) => x.code === "sync_outage"), JSON.stringify(s.alerts));
});

t("表全缺（老库）：healthSummary 不抛异常，仍返回结构", async () => {
  const env = fakeEnv({ "": "THROW" });
  const s = await makeHealth(env).healthSummary();
  assert.equal(s.ok, true);
  assert.equal(typeof s.healthy, "boolean");
});

t("backupHeartbeat 写 lifeos_backup_heartbeat（只 INSERT）", async () => {
  const writes = [];
  const env = { DB: { prepare(sql) { const st = { bind(...v) { st.b = v; return st; }, async run() { writes.push({ sql, b: st.b }); return { meta: { changes: 1 } }; }, async all() { return { results: [] }; }, async first() { return null; } }; return st; } } };
  const r = await makeHealth(env).backupHeartbeat({ backup_id: "20261124-0000", ok: true, sql_bytes: 123, sql_sha256: "ab", documents: 9 });
  assert.equal(r.ok, true);
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /^INSERT INTO lifeos_backup_heartbeat/);
  assert.ok(!/UPDATE|DELETE/.test(writes[0].sql), "心跳不许改写历史");
});

console.log("observability loaded");
setTimeout(() => {
  console.log("observability: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
