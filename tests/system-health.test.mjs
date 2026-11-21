// 系统健康看板：只读、不调模型、不写库；表缺失时降级为 null 不让整块挂掉。
import assert from "node:assert/strict";
import { systemHealth } from "../src/system-health.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

function env(rows = {}, jobSummary = []) {
  const db = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (/lifeos_daily_job/.test(sql)) return { n: 0 };
          for (const [k, v] of Object.entries(rows)) if (sql.includes(k)) return { n: v };
          return { n: 0 };
        },
        async all() { return { results: [] }; }
      };
    }
  };
  return { DB: db, __jobSummary: jobSummary };
}

try {
  await t("看板返回结构齐全，人物层成果如实进三句话结论", async () => {
    const h = await systemHealth(env({
      "lifeos_person": 5, "lifeos_event": 3, "pinned_facts": 22
    }));
    assert.equal(h.ok, true);
    assert.equal(h.archive.persons, 5);
    assert.equal(h.archive.events, 3);
    assert.ok(h.lines.some((x) => /人物层已长出 5/.test(x)), "要报人物层成果：" + h.lines.join(" | "));
    assert.ok(h.lines.every((x) => typeof x === "string"));
    assert.ok(h.jobs && Array.isArray(h.jobs));
  });

  await t("人物层为 0 时如实说明，不粉饰成成功", async () => {
    const h = await systemHealth(env({ "lifeos_person": 0 }));
    assert.ok(h.lines.some((x) => /人物层还是 0/.test(x)), "0 就要说 0：" + h.lines.join(" | "));
  });

  await t("空库/表缺失不抛异常，造影出 null 由前端显示「—」", async () => {
    const bare = { DB: { prepare() { return { bind() { return this; }, async first() { throw new Error("no table"); }, async all() { return { results: [] }; } }; } } };
    const h = await systemHealth(bare);
    assert.equal(h.ok, true);
    assert.equal(h.archive.persons, null);
    assert.ok(Array.isArray(h.lines));
  });

  console.log("system-health: " + n + " 项通过");
} catch (e) { console.error(e); process.exitCode = 1; }
