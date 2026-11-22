// P4 多维联动单测：纯函数 + 假 DB，不连库。
import assert from "node:assert/strict";
import { normalizeDate, daysBetween, nearbyMatch, buildRelationCandidates, healthLifeCross } from "../src/cross-link.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

await t("normalizeDate：支持日/月/年精度，无效返回 null", async () => {
  assert.equal(normalizeDate("2026-04-15"), "2026-04-15");
  assert.equal(normalizeDate("2026-04"), "2026-04-01");
  assert.equal(normalizeDate("2026"), "2026-01-01");
  assert.equal(normalizeDate("2026-13-01"), null);
  assert.equal(normalizeDate("垃圾"), null);
  assert.equal(normalizeDate(null), null);
});

await t("daysBetween：跨月天数正确，无效日期 Infinity", async () => {
  assert.equal(daysBetween("2026-04-10", "2026-04-15"), 5);
  assert.equal(daysBetween("2026-04-15", "2026-04-10"), 5, "取绝对值");
  assert.equal(daysBetween("2026-03-25", "2026-04-02"), 8);
  assert.equal(daysBetween("2026-04-10", null), Infinity);
});

await t("nearbyMatch：只挑窗口内的，按 gap 升序", async () => {
  const anchor = "2021-06-10";
  const items = [
    { id: "a", date: "2021-06-12" },   // 2 天
    { id: "b", date: "2021-07-20" },   // 40 天，超窗
    { id: "c", date: "2021-06-05" },   // 5 天
    { id: "d", date: null }            // 无日期
  ];
  const got = nearbyMatch(anchor, items, 7);
  assert.deepEqual(got.map((x) => x.id), ["a", "c"]);
  assert.equal(got[0].gap_days, 2);
});

function fakeEnv(data) {
  const inserted = [];
  const DB = {
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...xs) { binds = xs; return stmt; },
        async all() {
          if (/FROM lifeos_person/.test(sql)) return { results: data.persons || [] };
          if (/FROM lifeos_event/.test(sql)) return { results: data.events || [] };
          if (/FROM documents/.test(sql)) return { results: data.docs || [] };
          return { results: [] };
        },
        async run() {
          if (/INSERT OR IGNORE INTO lifeos_relation/.test(sql)) inserted.push(binds);
          return { success: true };
        }
      };
      return stmt;
    }
  };
  return { env: { DB }, inserted };
}

await t("buildRelationCandidates：按 first_seen 锚 + ±7 天生成候选（事件/微信/账单）", async () => {
  const { env, inserted } = fakeEnv({
    persons: [
      { per_id: "P1", canonical_name: "赵鑫", first_seen: "2016-03-10" },
      { per_id: "P2", canonical_name: "没有日期的人", first_seen: null }
    ],
    events: [
      { event_id: "E1", title: "一起练竹笛", date: "2016-03-12", category: "爱好" },
      { event_id: "E2", title: "八个月后的事", date: "2016-11-12", category: "其它" }
    ],
    docs: [
      { doc_id: "W1", title: "庄的聊天", category: "微信", occurred_at: "2016-03-15" },
      { doc_id: "B1", title: "支付宝2016", category: "账单", occurred_at: "2016-03-08" }
    ]
  });
  const out = await buildRelationCandidates(env, { days: 7 });
  assert.equal(out.ok, true);
  assert.equal(out.skipped, 1, "无 first_seen 的人跳过");
  const kinds = inserted.map((b) => b[3]).sort();
  assert.deepEqual(kinds, ["bill", "event", "wechat"], "三类都要配、超窗的不配");
  for (const b of inserted) {
    assert.equal(String(b[0]).startsWith("REL-"), true, "rel_id 有前缀");
    assert.equal(b[7] <= 7, true, "gap_days 在窗口内：" + b[7]);
    // status/confidence 是 SQL 字面量 'low'/'pending'（VALUES 里硬编码），binds 里第 10 位是 evidence
    const ev = JSON.parse(b[9]);
    assert.ok(ev.gap_days !== undefined && ev.source, "evidence 可回溯（gap_days + source）");
  }
});

await t("buildRelationCandidates：SQL 用 INSERT OR IGNORE，重跑不产生重复", async () => {
  const { env, inserted } = fakeEnv({
    persons: [{ per_id: "P1", canonical_name: "赵鑫", first_seen: "2016-03-10" }],
    events: [{ event_id: "E1", title: "一起练竹笛", date: "2016-03-12" }],
    docs: []
  });
  const out = await buildRelationCandidates(env, { at: "2026-11-22T00:00:00Z" });
  assert.equal(out.candidates, 1);
  assert.ok(String(inserted[0][0]).startsWith("REL-"), "rel_id 确定性前缀");
  // 同一 (person,kind,other) 二次运行仍走 OR IGNORE：rel_id 由三元组哈希，两次必须相同
  const out2 = await buildRelationCandidates(env, { at: "2026-11-22T00:00:00Z" });
  assert.equal(out2.candidates, 1, "第二次也会尝试插入，但 INSERT OR IGNORE 在真库不产生重复行");
  assert.equal(inserted[1][0], inserted[0][0], "rel_id 幂等：同一匹配两次哈希一致");
});

await t("healthLifeCross：只读报告 + 事件，不写库、声明非因果", async () => {
  const writes = [];
  const env = { DB: { prepare(sql) {
    let binds = [];
    const stmt = {
      bind(...xs) { binds = xs; return stmt; },
      async all() {
        if (/documents/.test(sql)) return { results: [{ doc_id: "H1", title: "06_健康与生活交叉报告.md",
          body: "1. 2021-05 失眠 与 微信：那阵子天天吵架\n| 2021-06 | 胃炎 | 换工作压力 |" }] };
        if (/lifeos_event/.test(sql)) return { results: [{ event_id: "E9", title: "胃病复发", date: "2021-06-02", category: "健康", notes: "去了医院" }] };
        return { results: [] };
      },
      async run() { writes.push(sql); return { success: true }; }
    };
    return stmt;
  } } };
  const d = await healthLifeCross(env);
  assert.equal(d.ok, true);
  assert.equal(d.report_doc_id, "H1");
  assert.ok(d.cross_lines.length >= 1, "对照行要提出来");
  assert.equal(d.events.length, 1);
  assert.match(d.note, /不判定因果/);
  assert.equal(writes.length, 0, "只读，绝不写库");
});

console.log("p4-cross-link: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
