// P3-B 数据源/日历单测：ICS 解析纯函数、导入覆盖式去重、同步打点与连续失败、完整性口径。
import assert from "node:assert/strict";
import {
  parseIcs, importCalendarIcs, sourcesOverview, sourceBegin, sourceDone, BUILTIN_SOURCES
} from "../src/data-sources.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

const ICS_SAMPLE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:evt-001@example.com",
  "DTSTAMP:20261101T090000Z",
  "DTSTART:20261125T190000Z",
  "DTEND:20261125T210000Z",
  "SUMMARY:同学聚会（老教室）",
  "LOCATION:六中老校区",
  "DESCRIPTION:带上 2016 年的毕业照\\, 老师也想看",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:evt-002@example.com",
  "DTSTART;VALUE=DATE:20261201",
  "DTEND;VALUE=DATE:20261202",
  "SUMMARY:体检报告复查",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:evt-003@example.com",
  "DTSTART;TZID=Asia/Shanghai:20261210T140000",
  "SUMMARY:这条很长要折叠的描述",
  "DESCRIPTION:第一行",
  " 第二行（折叠续行，应拼回同一值）",
  "END:VEVENT",
  "END:VCALENDAR"
].join("\r\n");

// ---------------------------------------------------------------- 解析纯函数
t("parseIcs：事件抽取、UTC/日期/TZID 三种时间形态、转义与折叠行还原", () => {
  const r = parseIcs(ICS_SAMPLE);
  assert.equal(r.ok, true);
  assert.equal(r.events.length, 3);
  const [a, b, c] = r.events;
  assert.equal(a.uid, "evt-001@example.com");
  assert.equal(a.title, "同学聚会（老教室）");
  assert.equal(a.start_at, "2026-11-25T19:00:00Z");
  assert.equal(a.location, "六中老校区");
  assert.equal(a.note, "带上 2016 年的毕业照, 老师也想看"); // \\, 还原成逗号
  assert.equal(b.all_day, 1);
  assert.equal(b.start_at, "2026-12-01T00:00:00"); // 纯日期：不猜时刻，挂 0 点
  assert.equal(c.start_at, "2026-12-10T14:00:00"); // TZID 无偏移：存本地挂钟
  assert.ok(/第二行（折叠续行/.test(c.note), "RFC5545 折叠行必须拼回原值");
});
t("parseIcs：无 UID 事件用生成键兜底（重复导入仍按内容去重）", () => {
  const r = parseIcs("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:没有UID\r\nDTSTART:20261130T100000Z\r\nEND:VEVENT\r\nEND:VCALENDAR");
  assert.equal(r.events.length, 1);
  assert.ok(r.events[0].uid.startsWith("gen-"));
});
t("parseIcs：垃圾输入不炸、超限拒收", () => {
  assert.equal(parseIcs("").ok, true);
  assert.equal(parseIcs("").events.length, 0);
  assert.equal(parseIcs("<html>不是ics</html>").events.length, 0);
  const big = "BEGIN:VCALENDAR\r\n" + "X".repeat(2 * 1024 * 1024);
  assert.equal(parseIcs(big).code, "too_large");
});

// ---------------------------------------------------------------- 导入与打点
function makeEnv(kv = {}) {
  const writes = [];
  const rows = {};
  const db = {
    _rows: rows, writes,
    prepare(sql) {
      const step = {
        bind(...v) { step.binds = v; return step; },
        async first() {
          if (/FROM lifeos_data_source WHERE key/ .test(sql)) return rows[step.binds[0]] || null;
          return rows._first || null;
        },
        async all() {
          if (/FROM lifeos_data_source/.test(sql)) return { results: Object.values(rows).filter((r) => r && r.key) };
          if (/FROM health_daily/.test(sql)) return { results: [] };
          return { results: [] };
        },
        async run() {
          writes.push({ sql: sql.slice(0, 90), binds: step.binds });
          if (/INSERT INTO lifeos_data_source/.test(sql)) {
            rows[step.binds[0]] = Object.assign({ key: step.binds[0], fail_streak: 0, sync_count: 0 }, rows[step.binds[0]] || {});
          }
          if (/last_status='ok'/.test(sql)) {
            const r = rows[step.binds[1]];
            if (r) { r.last_sync_at = step.binds[0]; r.last_status = "ok"; r.fail_streak = 0; r.sync_count = (r.sync_count || 0) + 1; }
          }
          if (/last_status='fail'/.test(sql)) {
            const r = rows[step.binds[1]];
            if (r) { r.last_status = "fail"; r.last_error = step.binds[0]; r.fail_streak = (r.fail_streak || 0) + 1; }
          }
          if (/lifeos_calendar_event/.test(sql)) {
            rows["cal:" + step.binds[0]] = { uid: step.binds[0], title: step.binds[1] };
          }
          return { meta: { changes: 1 } };
        }
      };
      return step;
    }
  };
  return { DB: db, KV: { async get(k) { return kv[k] ?? null; }, async put(k, v) { kv[k] = String(v); } }, _rows: rows };
}

t("导入：3 事件全入库；同一 ICS 再导入按 UID 覆盖不翻倍", async () => {
  const env = makeEnv();
  const r1 = await importCalendarIcs(env, { ics_text: ICS_SAMPLE });
  assert.equal(r1.ok, true);
  assert.equal(r1.imported, 3);
  const before = env.DB.writes.filter((w) => /lifeos_calendar_event/.test(w.sql)).length;
  const r2 = await importCalendarIcs(env, { ics_text: ICS_SAMPLE });
  assert.equal(r2.imported, 3, "覆盖式 UPSERT");
  const after = env.DB.writes.filter((w) => /lifeos_calendar_event/.test(w.sql)).length;
  assert.equal(after, before + 3, "再导入只走 UPSERT 覆盖（3 条），不会 INSERT 新行翻倍");
});
t("空 ICS：报 empty_ics 并记失败打点，绝不写事件", async () => {
  const env = makeEnv();
  const r = await importCalendarIcs(env, { ics_text: "BEGIN:VCALENDAR\r\nEND:VCALENDAR" });
  assert.equal(r.code, "empty_ics");
  assert.equal(env.DB.writes.filter((w) => /lifeos_calendar_event/.test(w.sql)).length, 0);
});
t("打点：成功清 fail_streak，失败累加；连续失败进 overview 的 failing", async () => {
  const env = makeEnv();
  await sourceBegin(env, "health_shortcuts");
  await sourceDone(env, "health_shortcuts", true);
  await sourceDone(env, "health_shortcuts", false, "timeout");
  await sourceDone(env, "health_shortcuts", false, "timeout");
  await sourceDone(env, "health_shortcuts", false, "timeout");
  const o = await sourcesOverview(env, { now: Date.parse("2026-11-23T16:00:00Z") });
  assert.equal(o.ok, true);
  const h = o.sources.find((s) => s.key === "health_shortcuts");
  assert.equal(h.fail_streak, 3);
  assert.equal(h.state, "failing", "连续失败 3 次即异常态（P5 阈值同源）");
  assert.ok(o.sources.length >= BUILTIN_SOURCES.length, "未同步过的内置来源也在列（never/disabled）");
});
t("stale：期望 2 天、上次成功在 5 天前 → stale", async () => {
  const env = makeEnv();
  await sourceBegin(env, "health_shortcuts");
  await sourceDone(env, "health_shortcuts", true);
  env._rows["health_shortcuts"].last_sync_at = new Date(Date.parse("2026-11-23T16:00:00Z") - 5 * 86400000).toISOString();
  const o = await sourcesOverview(env, { now: Date.parse("2026-11-23T16:00:00Z") });
  assert.equal(o.sources.find((s) => s.key === "health_shortcuts").state, "stale");
});
t("完整性口径：0 污染单独报（红线监测），缺测 NULL 分开算", async () => {
  const env = makeEnv();
  env.DB.prepare = ((orig) => function (sql) {
    const step = orig.call(this, sql);
    if (/FROM health_daily/.test(sql)) {
      step.first = async () => ({ days: 12, steps_missing: 2, steps_zero: 0, sleep_missing: 3, newest: "2026-11-23" });
    }
    return step;
  })(env.DB.prepare);
  const o = await sourcesOverview(env, {});
  assert.equal(o.health_integrity.steps_missing, 2);
  assert.equal(o.health_integrity.steps_zero_pollution, 0);
  assert.equal(o.health_integrity.sleep_missing, 3);
});
t("打点函数对坏 env 静默（绝不把业务带崩）", async () => {
  await sourceBegin(null, "x");
  await sourceDone({ DB: { prepare: () => { throw new Error("boom"); } } }, "x", true);
  // 表全缺：prepare 返回的对象所有终端方法都 throw
  const brokenStep = { bind() { return brokenStep; }, async all() { throw new Error("no table"); }, async run() { throw new Error("no"); }, async first() { throw new Error("no"); } };
  const o = await sourcesOverview({ DB: { prepare: () => brokenStep } }, {});
  assert.equal(o.ok, true, "表全缺时 overview 仍返回内置注册表");
});

setTimeout(() => {
  console.log("data-sources: " + n + " tests, " + bad + " failed");
  if (bad) process.exitCode = 1;
}, 300);
