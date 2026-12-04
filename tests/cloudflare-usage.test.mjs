// D1 剩余额度读数（U-066）：算得对、拿不到时静默降级、10 分钟内只查一次外部接口。
import assert from "node:assert/strict";
import { d1Usage, D1_FREE_ROWS_READ, D1_FREE_ROWS_WRITTEN } from "../src/cloudflare-usage.js";

let n = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

// 极简快照表桩（同 snapshot.test.mjs）
function fakeEnv() {
  const rows = new Map();
  return {
    CF_ANALYTICS_TOKEN: "test-token",
    DB: {
      prepare(sql) {
        const st = {
          binds: [],
          bind(...v) { st.binds = v; return st; },
          async first() {
            if (/SELECT body, built_at, dirty FROM lifeos_snapshot/.test(sql)) {
              const r = rows.get(st.binds[0]);
              return r ? { body: r.body, built_at: r.built_at, dirty: r.dirty } : null;
            }
            return null;
          },
          async all() { return { results: [] }; },
          async run() {
            if (/INSERT INTO lifeos_snapshot/.test(sql)) {
              const [key, body, builtAt] = st.binds;
              rows.set(key, { body, built_at: builtAt, dirty: 0 });
            }
            return { meta: { changes: 1 } };
          }
        };
        return st;
      }
    }
  };
}

const NOW = Date.parse("2026-12-04T02:00:00Z");
const originalFetch = globalThis.fetch;

const mockFetch = (payload, status = 200) => {
  const calls = [];
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, opts });
    return { ok: status < 400, status, json: async () => payload };
  };
  return calls;
};

const good = (rowsRead, rowsWritten = 7) => ({
  data: { viewer: { accounts: [{ d1AnalyticsAdaptiveGroups: [
    { sum: { rowsRead, rowsWritten }, dimensions: { date: "2026-12-04" } }
  ] }] } }
});

await t("没配密钥时不发请求，明确返回 no_token", async () => {
  const calls = mockFetch(good(0));
  try {
    const r = await d1Usage({ DB: fakeEnv().DB }, NOW);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "no_token");
    assert.equal(calls.length, 0);
  } finally { globalThis.fetch = originalFetch; }
});

await t("正确换算剩余百分比，并保留原始行数", async () => {
  mockFetch(good(259089));
  try {
    const r = await d1Usage(fakeEnv(), NOW);
    assert.equal(r.ok, true);
    assert.equal(r.rows_read, 259089);
    assert.equal(r.pct_read, 95); // 1 - 259089/5000000 = 94.8%
    assert.equal(r.pct_remaining, 95); // 旧字段继续表示「读」剩余
    assert.equal(r.pct_write, 100); // 1 - 7/100000 = 99.99%
    assert.equal(r.day, "2026-12-04"); // UTC 日，与 D1 重置口径一致
  } finally { globalThis.fetch = originalFetch; }
});

await t("读和写按各自额度换算，不混用分母", async () => {
  mockFetch(good(2500000, 25000));
  try {
    const r = await d1Usage(fakeEnv(), NOW);
    assert.equal(r.pct_read, 50);  // 250 万 / 500 万
    assert.equal(r.pct_write, 75); // 2.5 万 / 10 万（不是 500 万）
  } finally { globalThis.fetch = originalFetch; }
});

await t("超过免费额度不会显示负数", async () => {
  mockFetch(good(D1_FREE_ROWS_READ * 1.2, D1_FREE_ROWS_WRITTEN * 1.2));
  try {
    const r = await d1Usage(fakeEnv(), NOW);
    assert.equal(r.pct_read, 0);
    assert.equal(r.pct_write, 0);
  } finally { globalThis.fetch = originalFetch; }
});

await t("GraphQL 报错时降级，不抛异常", async () => {
  mockFetch({ errors: [{ message: "forbidden" }] });
  try {
    const r = await d1Usage(fakeEnv(), NOW);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "graphql_error");
  } finally { globalThis.fetch = originalFetch; }
});

await t("10 分钟内只查一次外部接口（第二次读快照）", async () => {
  const calls = mockFetch(good(100000));
  try {
    const env = fakeEnv();
    const a = await d1Usage(env, NOW);
    const b = await d1Usage(env, NOW + 5 * 60 * 1000);
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    assert.equal(calls.length, 1, "第二次不该再打 GraphQL");
    assert.equal(b.rows_read, a.rows_read);
  } finally { globalThis.fetch = originalFetch; }
});

await t("前端一眼额度行按约定格式显示，且不会编造百分比", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.ok(page.includes('class="d1m"'), "缺少 D1 读写小环容器");
  assert.ok(page.includes("d1Meter('d1m-r', '读', pr)"), "缺少读环");
  assert.ok(page.includes("d1Meter('d1m-w', '写', pw)"), "缺少写环");
  assert.ok(page.includes("--pct:"), "环填充比例没写进 style");
  assert.ok(page.includes(".d1m-good{--d1c:#2f9e6f}"), "剩余充足应是绿色");
  assert.ok(page.includes(".d1m-warn{--d1c:#d9a227}"), "剩余偏少应是黄色");
  assert.ok(page.includes(".d1m-bad{--d1c:#d24b4b}"), "剩余见底应是红色");
  assert.ok(page.includes("v >= 60 ? 'd1m-good' : (v > 20 ? 'd1m-warn' : 'd1m-bad')"), "分档阈值应是 60 / 20");
  assert.ok(page.includes(".d1m-n{font-variant-numeric:tabular-nums}"), "百分比文字不应有特殊字号字重");
  assert.ok(page.includes("'模型调用 '"), "缺少模型调用文案");
  assert.ok(page.includes("d1Text + '<br>' + callText"), "模型调用应换到第二行");
  assert.ok(page.includes("d.d1 && d.d1.ok"), "拿不到 D1 数据时必须降级，不能用 0% 占位");
  assert.ok(page.includes("d1.pct_read != null ? d1.pct_read : d1.pct_remaining"), "旧快照要能退回成读");
});

console.log("cloudflare-usage: " + n + " 项通过" + (bad ? "，" + bad + " 项失败" : ""));
