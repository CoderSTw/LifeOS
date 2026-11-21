// 跨源对账：只读找「同一主题不同年份」的候选矛盾，交用户裁决，不写库不调模型。
import assert from "node:assert/strict";
import { reconcileSources } from "../src/cross-source.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};
function dbWith(docs) {
  return { DB: { prepare() { return { bind(v) { this.v = v; return this; },
    async all() { const kw = String(this.v || "").replace(/%/g, "");
      return { results: docs.filter((d) => d.seg.includes(kw)) }; } }; } } };
}

try {
  await t("抓到卡巴 2016 vs 2017 矛盾，标 high 并给出两条出处", async () => {
    const env = dbWith([
      { doc_id: "d1", title: "交易分析", category: "财务", authority: "L3", seg: "卡巴教育与兼职期（2016年-2017年）。" },
      { doc_id: "d2", title: "回忆录", category: "回忆录", authority: "L1", seg: "2017年6月毕业后入职卡巴机器人。" }
    ]);
    const r = await reconcileSources(env, ["卡巴"]);
    assert.equal(r.ok, true);
    assert.equal(r.findings.length, 1);
    assert.equal(r.findings[0].severity, "high");
    assert.deepEqual(r.findings[0].years, [2016, 2017]);
    assert.ok(r.findings[0].evidence.length >= 2, "要摆出两条出处");
    assert.ok(/不自动改/.test(r.note), "明确裁决权在用户");
  });

  await t("微信表格行里的消息编号/日期不误报成年份", async () => {
    const env = dbWith([
      { doc_id: "d1", title: "微信", category: "微信", authority: "L2",
        seg: "2025-08-29 | 08·200045 | 看毕业情况吧 | 2025-05-15 | 17·495083 | 谈毕业" }
    ]);
    const r = await reconcileSources(env, ["毕业"]);
    assert.equal(r.ok, true);
    assert.equal(r.findings.length, 0, "表格行不该产生年份冲突");
  });

  await t("同一主题只有一个年份就不报矛盾", async () => {
    const env = dbWith([
      { doc_id: "d1", title: "回忆录", category: "回忆录", authority: "L1", seg: "2017年6月入职竹笛协会。" },
      { doc_id: "d2", title: "画像", category: "画像", authority: "L2", seg: "2017年他开始学竹笛。" }
    ]);
    const r = await reconcileSources(env, ["竹笛"]);
    assert.equal(r.findings.length, 0);
  });

  await t("无 DB 时返回 db_missing 而不是抛异常", async () => {
    const r = await reconcileSources({}, ["卡巴"]);
    assert.equal(r.ok, false);
    assert.equal(r.code, "db_missing");
  });

  console.log("cross-source: " + n + " 项通过");
} catch (e) { console.error(e); process.exitCode = 1; }
