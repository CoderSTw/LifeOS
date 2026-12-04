// 单元测试：时间口径（存 UTC，显示北京时间）
// 运行：node tests/time.test.mjs
import assert from "node:assert/strict";
import { utcMs, bjLabel, bjDay, bjToday, BJ_DAY_SQL, BJ_TODAY_SQL } from "../src/time.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok - " + name); };

console.log("time (北京时间口径)");

t("D1 的 datetime('now') 是 UTC 无标记串，按 UTC 解析", () => {
  assert.equal(utcMs("2026-11-05 00:20:00"), Date.UTC(2026, 10, 5, 0, 20, 0));
});

t("ISO 带 Z 与带毫秒也能解析", () => {
  assert.equal(utcMs("2026-11-05T00:20:00.123Z"), Date.UTC(2026, 10, 5, 0, 20, 0));
});

t("UTC 00:20 → 北京 08:20，同一天", () => {
  assert.equal(bjDay("2026-11-05 00:20:00"), "2026-11-05");
});

t("UTC 16:00 之后日期要跨到北京第二天，今日额度必须按北京日界算", () => {
  assert.equal(bjDay("2026-11-04 16:30:00"), "2026-11-05");
  assert.equal(bjDay("2026-11-05 15:59:00"), "2026-11-05");
  assert.equal(bjDay("2026-11-05 16:00:00"), "2026-11-06");
});

t("bjDay 认毫秒时间戳，bjToday 不能是空串", () => {
  // 2026-11-05 00:20 UTC = 北京 2026-11-05 08:20
  assert.equal(bjDay(Date.UTC(2026, 10, 5, 0, 20, 0)), "2026-11-05");
  // 回归：早先 bjDay 只走 utcMs(String(value))，传数字会被 Date.parse 判成 NaN
  // 静默返回空串，于是 bjToday() 恒为空——按"今天"过滤的地方一条也查不到。
  assert.match(bjToday(), /^\d{4}-\d{2}-\d{2}$/);
});

t("给人看的标签：今天 / 昨天 / 带日期", () => {
  const nowBJ = Date.UTC(2026, 10, 5, 10, 0, 0) - 8 * 3600 * 1000;  // 北京 2026-11-05 10:00
  assert.equal(bjLabel("2026-11-05 01:05:00", nowBJ), "今天 09:05");
  assert.equal(bjLabel("2026-11-04 01:05:00", nowBJ), "昨天 09:05");
  assert.equal(bjLabel("2026-10-28 01:05:00", nowBJ), "2026-10-28 09:05");
});

t("解析不了的值原样返回，绝不显示 NaN 或空白", () => {
  assert.equal(bjLabel("2011 年前后"), "2011 年前后");
  assert.equal(bjLabel(""), "");
});

t("SQL 里的日界一律 +8 小时", () => {
  assert.equal(BJ_DAY_SQL("ts"), "date(ts, '+8 hours')");
  assert.equal(BJ_TODAY_SQL, "date('now', '+8 hours')");
});

console.log("time: " + n + " 项通过");
