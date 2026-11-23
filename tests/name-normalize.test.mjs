// P1-6/P1-10 人名错字自动归一单测：纯函数 + 注入查询，不连库。
import assert from "node:assert/strict";
import { normalizeWho, refreshNameEquiv } from "../src/name-normalize.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 整名等价对：王磊→王蕾(hits 2)、王来→王磊(hits 3)、李大→李刚(hits 1 未达门槛)
const PAIRS = {
  "王磊": [{ to_name: "王蕾", hits: 2 }],
  "王来": [{ to_name: "王磊", hits: 3 }],
  "李大": [{ to_name: "李刚", hits: 1 }],
  "束磊": [{ to_name: "王磊", hits: 5 }]    // 即使被学到，源名是真人也必须拒绝（红线用例）
};
const PEOPLE = new Set(["王蕾", "王磊", "束磊", "张刚", "李梅"]);   // 束磊/王磊都是档案真人
const L = {
  async pairOf(name) { return PAIRS[name] || []; },
  async personExists(name) { return PEOPLE.has(name); }
};

await t("同音错字（档案外的串）+目标唯一命中 → 自动纠正", async () => {
  const r = await normalizeWho("王来", L);   // 王来不在档案；王来→王磊 hits=3；王磊 active
  assert.ok(r); assert.equal(r.to, "王磊"); assert.equal(r.diff, 1);
});
await t("P1-10 红线：源名本身是档案真人 → 永不纠正（束磊≠王磊，Owner 点名）", async () => {
  // 就算等价表里真有一条 束磊→王磊（旧版单字逻辑能造出来的东西），
  // 束磊在人物表里活着 → 登记过的姓名＝正确拼写，直接不动。
  const r = await normalizeWho("束磊", L);
  assert.equal(r, null, "两个都是真人时必须原样保留");
});
await t("等价对未达学习门槛（hits<2）→ 不动", async () => {
  const r = await normalizeWho("李大", L);   // 李大→李刚 只有 1 次
  assert.equal(r, null);
});
await t("纠正目标不在档案 → 不动（绝不凭空造人名）", async () => {
  const L2 = {
    async pairOf() { return [{ to_name: "赵蕾", hits: 3 }]; },
    async personExists() { return false; }
  };
  assert.equal(await normalizeWho("赵磊", L2), null);
});
await t("目标歧义（两个不同档案人名）→ 不动，交人工", async () => {
  const L3 = {
    async pairOf() { return [{ to_name: "王蕾", hits: 3 }, { to_name: "王甲", hits: 3 }]; },
    async personExists(name) { return name === "王蕾" || name === "王甲"; }
  };
  assert.equal(await normalizeWho("王来", L3), null, "多个目标命中必须拒绝");
});
await t("非中文名/过长过短一律跳过", async () => {
  assert.equal(await normalizeWho("", L), null);
  assert.equal(await normalizeWho("Tom", L), null);
  assert.equal(await normalizeWho("我", L), null);
  assert.equal(await normalizeWho("ABCDEFGH", L), null);
});

// ---------------------------------------------------------------- 学习刷新
function fakeEnvForCorrections(corrections, names) {
  return {
    DB: {
      prepare(sql) {
        const st = {
          bind(...args) { st._args = args; return st; },
          async all() {
            if (/doc_corrections/.test(sql)) return { results: corrections };
            if (/lifeos_person/.test(sql)) return { results: names.map((canonical_name) => ({ canonical_name })) };
            return { results: [] };
          },
          async run() {
            if (/lifeos_name_pair/.test(sql)) {
              const [from, to] = st._args;
              // 红线模拟：等价对里出现两个都是真人的组合，直接算测试失败
              if (names.includes(from) && names.includes(to)) throw new Error("真人对撞被学进表：" + from + "→" + to);
              learnedPairs.push(from + "→" + to);
            }
            return { meta: { changes: 1 } };
          }
        };
        return st;
      }
    }
  };
}
let learnedPairs = [];

await t("人工更正「王来→王磊」两次后学到整名对（不是单字对）", async () => {
  learnedPairs = [];
  const env = fakeEnvForCorrections([
    { id: 2, old_text: "王来", new_text: "王磊", edited_at: "2026-11-20" },
    { id: 1, old_text: "王来", new_text: "王磊", edited_at: "2026-11-19" }
  ], ["王磊"]);
  const r = await refreshNameEquiv(env, {});
  assert.equal(r.ok, true);
  assert.equal(r.learned, 2);
  assert.deepEqual(learnedPairs, ["王来→王磊", "王来→王磊"]);   // 学的是具体姓名对
});
await t("P1-10 红线：源名也是档案真人 → 拒绝学习（束磊→王磊 永远学不进去）", async () => {
  learnedPairs = [];
  const env = fakeEnvForCorrections([
    { id: 7, old_text: "束磊", new_text: "王磊", edited_at: "" }
  ], ["王磊", "束磊"]);
  const r = await refreshNameEquiv(env, {});
  assert.equal(r.learned, 0, "两个真人的更正绝不能变成等价对");
  assert.equal(r.skipped_known_person, 1);
  assert.deepEqual(learnedPairs, []);
});
await t("目标不是档案人名 / 差两个字 / 非人名更正一律不学", async () => {
  learnedPairs = [];
  const env = fakeEnvForCorrections([
    { id: 3, old_text: "王磊", new_text: "王芳", edited_at: "" },      // 王芳不在档案
    { id: 4, old_text: "王磊", new_text: "张阿刚", edited_at: "" },    // 差两个字
    { id: 5, old_text: "今天", new_text: "明天", edited_at: "" }       // 目标不在人名集
  ], ["王磊", "束磊"]);
  const r = await refreshNameEquiv(env, {});
  assert.equal(r.learned, 0);
});

console.log("name-normalize: " + n + " tests, " + bad + " failed");
if (bad) process.exitCode = 1;
