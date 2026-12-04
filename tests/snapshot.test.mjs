// 快照层（U-064）：命中/过期/脏/表缺失四种情况，以及「只在未命中时才重算」。
// 这层的意义是：页面打开只读 1 行，不再每次把整表重算一遍；
// 但必须保证「有人动过就立刻重算」，否则用户会看到旧数字。
import assert from "node:assert/strict";
import { readSnapshot, writeSnapshot, markDirty, getOrBuild, snapshotLabel } from "../src/snapshot.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 极简快照表桩：支持 SELECT / INSERT..ON CONFLICT / UPDATE
function fakeEnv({ throwAll = false } = {}) {
  const rows = new Map();
  const env = {
    _rows: rows,
    DB: {
      prepare(sql) {
        const st = {
          binds: [],
          bind(...v) { st.binds = v; return st; },
          async first() {
            if (throwAll) throw new Error("no such table: lifeos_snapshot");
            if (/SELECT body, built_at, dirty FROM lifeos_snapshot/.test(sql)) {
              const r = rows.get(st.binds[0]);
              return r ? { body: r.body, built_at: r.built_at, dirty: r.dirty } : null;
            }
            return null;
          },
          async all() { return { results: [] }; },
          async run() {
            if (throwAll) throw new Error("no such table: lifeos_snapshot");
            if (/INSERT INTO lifeos_snapshot/.test(sql)) {
              const [key, body, builtAt] = st.binds;
              const dirty = /dirty\) VALUES \(\?1,'\{\}',\?2,1\)/.test(sql) ? 1 : 0;
              rows.set(key, { body, built_at: builtAt, dirty });
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
        };
        return st;
      }
    }
  };
  return env;
}

const NOW = Date.parse("2026-12-03T08:00:00Z");

await t("写进去、没过期：读得到，并带上 snapshot_at", async () => {
  const env = fakeEnv();
  await writeSnapshot(env, "k1", { a: 1 }, NOW);
  const got = await readSnapshot(env, "k1", 600, NOW + 1000);
  assert.equal(got.a, 1);
  assert.equal(got.snapshot_at, "2026-12-03T08:00:00.000Z");
});

await t("过期了：读不到（必须重算）", async () => {
  const env = fakeEnv();
  await writeSnapshot(env, "k1", { a: 1 }, NOW);
  const got = await readSnapshot(env, "k1", 600, NOW + 601000);
  assert.equal(got, null);
});

await t("被标脏：即使没过期也读不到（刚确认完要立刻看到新数字）", async () => {
  const env = fakeEnv();
  await writeSnapshot(env, "home_four", { a: 1 }, NOW);
  await markDirty(env, ["home_four"]);
  const got = await readSnapshot(env, "home_four", 86400, NOW + 1000);
  assert.equal(got, null);
  assert.equal(env._rows.get("home_four").dirty, 1);
});

await t("表不存在（老库/未迁移）：静默降级，不抛异常", async () => {
  const env = fakeEnv({ throwAll: true });
  assert.equal(await readSnapshot(env, "k1", 600, NOW), null);
  await writeSnapshot(env, "k1", { a: 1 }, NOW);   // 不抛
  await markDirty(env, ["k1"]);                    // 不抛
  const out = await getOrBuild(env, "k1", 600, async () => ({ v: 42 }), NOW);
  assert.equal(out.v, 42, "降级后仍然返回真实计算结果");
});

await t("命中时不调用 producer（这才是省额度的地方）", async () => {
  const env = fakeEnv();
  await writeSnapshot(env, "k1", { v: 1 }, NOW);
  let called = 0;
  const out = await getOrBuild(env, "k1", 600, async () => { called++; return { v: 2 }; }, NOW + 1000);
  assert.equal(called, 0);
  assert.equal(out.v, 1);
});

await t("未命中时调一次 producer，并写回快照", async () => {
  const env = fakeEnv();
  let called = 0;
  const out = await getOrBuild(env, "k1", 600, async () => { called++; return { v: 7 }; }, NOW);
  assert.equal(called, 1);
  assert.equal(out.v, 7);
  assert.equal(env._rows.get("k1").dirty, 0);
  // 第二次同样时间再读，不再调 producer
  await getOrBuild(env, "k1", 600, async () => { called++; return { v: 8 }; }, NOW + 1000);
  assert.equal(called, 1);
});

await t("producer 抛错：原样抛出，不吞（交给调用方原有降级）", async () => {
  const env = fakeEnv();
  let threw = false;
  try {
    await getOrBuild(env, "k1", 600, async () => { throw new Error("boom"); }, NOW);
  } catch (e) { threw = /boom/.test(String(e)); }
  assert.equal(threw, true);
});

await t("snapshotLabel：快照时间按北京时间显示 HH:MM", async () => {
  assert.equal(snapshotLabel("2026-12-03T07:18:00.000Z"), "15:18");
  assert.equal(snapshotLabel(""), "");
  assert.equal(snapshotLabel("not-a-date"), "");
});

console.log("snapshot: " + n + " 项，" + (bad ? bad + " 失败" : "全部通过"));
