// P1-6 人名错字自动归一单测：纯函数 + 注入查询，不连库。
import assert from "node:assert/strict";
import { normalizeWho, refreshNameEquiv } from "../src/name-normalize.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// 等价表：磊→蕾(hits 2 学到)，来→磊(hits 3 学到)，刚→钢(hits 1 未达门槛)
const EQUIV = { "磊": [{ to_char: "蕾", hits: 2 }], "来": [{ to_char: "磊", hits: 3 }], "刚": [{ to_char: "钢", hits: 1 }] };
const PEOPLE = new Set(["王蕾", "张刚", "李梅"]);
const L = {
  async equivOf(ch) { return EQUIV[ch] || []; },
  async personExists(name) { return PEOPLE.has(name); }
};

await t("同音错字+档案唯一命中 → 自动纠正", async () => {
  const r = await normalizeWho("王磊", L);   // 磊→蕾 hits=2，王蕾在档案
  assert.ok(r); assert.equal(r.to, "王蕾"); assert.equal(r.diff, 1);
});
await t("等价对未达学习门槛（hits<2）→ 不动", async () => {
  const r = await normalizeWho("李刚", L);   // 刚→钢只有 1 次
  assert.equal(r, null);
});
await t("纠正后档案里没有这个名字 → 不动（绝不凭空造人名）", async () => {
  const r = await normalizeWho("赵磊", L);   // 磊→蕾得赵蕾，档案没有
  assert.equal(r, null);
});
await t("歧义命中两个档案人名 → 不动，交人工", async () => {
  // "王东"的"东"既可换成档案里的"王甲"也可换成"王B"→ 两个命中 → 拒绝
  const L3 = {
    async equivOf(ch) { return ch === "东" ? [{ to_char: "甲", hits: 3 }, { to_char: "乙", hits: 3 }] : []; },
    async personExists(name) { return name === "王甲" || name === "王乙"; }
  };
  const r = await normalizeWho("王东", L3);
  assert.equal(r, null, "多个人名命中必须拒绝");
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
          bind() { return st; },
          async all() {
            if (/doc_corrections/.test(sql)) return { results: corrections };
            if (/lifeos_person/.test(sql)) return { results: names.map((canonical_name) => ({ canonical_name })) };
            return { results: [] };
          },
          async run() { return { meta: { changes: 1 } }; }
        };
        return st;
      }
    }
  };
}

await t("人工更正「王磊→王蕾」两次后学到 (磊→蕾)", async () => {
  const env = fakeEnvForCorrections([
    { id: 2, old_text: "王磊", new_text: "王蕾", edited_at: "2026-11-20" },
    { id: 1, old_text: "王磊", new_text: "王蕾", edited_at: "2026-11-19" }
  ], ["王蕾"]);
  const r = await refreshNameEquiv(env, {});
  assert.equal(r.ok, true);
  assert.equal(r.learned, 2);
});
await t("目标不是档案人名 / 差两个字的更正不学", async () => {
  const env = fakeEnvForCorrections([
    { id: 3, old_text: "王磊", new_text: "王芳", edited_at: "" },      // 王芳不在档案
    { id: 4, old_text: "王磊", new_text: "张刚", edited_at: "" },      // 差两个字
    { id: 5, old_text: "今天", new_text: "明天", edited_at: "" }       // 不是人名级更正（目标不在人名集）
  ], ["王蕾"]);
  const r = await refreshNameEquiv(env, {});
  assert.equal(r.learned, 0);
});

console.log("name-normalize: " + n + " tests, " + bad + " failed");
if (bad) process.exitCode = 1;
