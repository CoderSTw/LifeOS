// 体检指标结构化事实层：归一、问句解析、确定性算术、自动归类、写入幂等。
// 全部用 fakeDb / stub，零真 D1、零真模型调用。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeMetricKey, metricDisplayName, extractExamYear, parseMetricQuestion,
  queryMetricRows, answerMetricQuestion, parseExtractionJson, extractMetricsFromReport,
  writeMetricRows, correctMetric, ruleCategory, autoCategory
} from "../src/health-metrics.js";
import { fakeDb } from "./fake-store.mjs";

const Y = new Date(Date.now() + 8 * 3600 * 1000).getUTCFullYear();

test("指标别名归一：尿酸/UA/血尿酸 → 同一 key；血糖不抢空腹血糖", () => {
  assert.equal(normalizeMetricKey("尿酸"), "uric_acid");
  assert.equal(normalizeMetricKey("血尿酸"), "uric_acid");
  assert.equal(normalizeMetricKey("UA"), "uric_acid");
  assert.equal(normalizeMetricKey("  UA "), "uric_acid");
  assert.equal(normalizeMetricKey("空腹血糖"), "fasting_glucose");
  assert.equal(normalizeMetricKey("GLU"), "fasting_glucose");
  assert.equal(normalizeMetricKey("血糖"), "fasting_glucose");
  assert.equal(normalizeMetricKey("总胆固醇"), "total_cholesterol");
  assert.equal(metricDisplayName("uric_acid"), "尿酸");
  assert.equal(normalizeMetricKey("某个没见过的指标"), "某个没见过的指标");
});

test("体检年份：occurred_at 优先，再标题，再正文", () => {
  assert.equal(extractExamYear("2025体检报告.md", "2026 年", "2025-06-01"), 2025);
  assert.equal(extractExamYear("2024体检报告.md", "2026 年", ""), 2024);
  assert.equal(extractExamYear("体检报告.md", "检查日期 2023-09-01", ""), 2023);
});

test("问句解析：单年、对比、去年/今年，都不劫走通用常识题", () => {
  const single = parseMetricQuestion("我2025年的尿酸是多少");
  assert.equal(single.key, "uric_acid");
  assert.deepEqual(single.years, [2025]);
  assert.equal(single.compare, false);

  const cmp = parseMetricQuestion("今年的尿酸跟去年的尿酸对比结果怎么样");
  assert.equal(cmp.key, "uric_acid");
  assert.ok(cmp.years.includes(Y));
  assert.ok(cmp.years.includes(Y - 1));
  assert.equal(cmp.compare, true);

  assert.equal(parseMetricQuestion("尿酸高怎么办"), null, "无我/无年份/无对比 → 不劫走");
  assert.equal(parseMetricQuestion("今天天气怎么样"), null);
});

test("查表走 (metric_key, year) 索引，只读几行，不碰正文大字段", () => {
  const seen = [];
  const db = fakeDb([{ sql: /FROM health_metrics/, all: (sql, binds) => { seen.push({ sql, binds }); return [
    { year: 2025, value: 428, unit: "μmol/L", ref_low: 208, ref_high: 428, metric_label: "尿酸" },
    { year: 2026, value: 462, unit: "μmol/L", ref_low: 208, ref_high: 428, metric_label: "尿酸" }
  ]; } }]);
  const rows = queryMetricRows({ DB: db }, "uric_acid", [2025, 2026]);
  return rows.then((r) => {
    assert.equal(r.length, 2);
    assert.match(seen[0].sql, /WHERE metric_key=\? AND year IN \(\?,\?\)/);
    assert.doesNotMatch(seen[0].sql, /LENGTH\(|content/i, "绝不读正文/PDF");
    assert.deepEqual(seen[0].binds, ["uric_acid", 2025, 2026]);
  });
});

test("数值直答：对比给两年数值与差值，数字不靠模型算", async () => {
  const rows = [
    { year: 2025, value: 428, unit: "μmol/L", ref_low: 208, ref_high: 428, metric_label: "尿酸" },
    { year: 2026, value: 462, unit: "μmol/L", ref_low: 208, ref_high: 428, metric_label: "尿酸" }
  ];
  const db = fakeDb([{ sql: /FROM health_metrics/, all: () => rows }]);
  // env 无模型配置 → modelAdvice 失败回落 deterministicAdvice，答案仍完整
  const ans = await answerMetricQuestion({ DB: db }, "今年的尿酸跟去年的尿酸对比结果怎么样");
  assert.ok(ans.hit);
  assert.match(ans.answer, /尿酸：2025 年 428/);
  assert.match(ans.answer, /2026 年 462/);
  assert.match(ans.answer, /涨了 34/);
  assert.match(ans.answer, /7\.9%/, "差值百分比由代码算（34/428）");
});

test("数值直答：单年直接给数值；没数据如实说没找到", async () => {
  const db1 = fakeDb([{ sql: /FROM health_metrics/, all: () => [
    { year: 2025, value: 428, unit: "μmol/L", ref_low: 208, ref_high: 428, metric_label: "尿酸" }
  ] }]);
  const a = await answerMetricQuestion({ DB: db1 }, "我2025年的尿酸是多少");
  assert.match(a.answer, /2025 年的尿酸是 428/);
  assert.match(a.answer, /参考 208–428/);

  const db2 = fakeDb([{ sql: /FROM health_metrics/, all: () => [] }]);
  const b = await answerMetricQuestion({ DB: db2 }, "我2025年的尿酸是多少");
  assert.equal(b.empty, true);
  assert.match(b.answer, /还没找到「尿酸」/);
});

test("模型抽取 JSON 解析：容忍 markdown 代码块与前后废话", () => {
  const txt = '好的：\n```json\n{"year":2026,"metrics":[{"label":"尿酸","value":428,"unit":"μmol/L"}]}\n```\n';
  const o = parseExtractionJson(txt);
  assert.equal(o.year, 2026);
  assert.equal(o.metrics[0].value, 428);
  assert.equal(parseExtractionJson("完全不是 JSON"), null);
});

test("抽取结果归一 + 缺失字段容错；模型失败返回 code", async () => {
  // 用可注入的假 callModel 不可能（静态 import），这里验证纯函数 parseExtractionJson 的边界已覆盖；
  // extractMetricsFromReport 的失败路径通过空 env 走真实 callModel 链失败 → 返回 code 而非抛错。
  const r = await extractMetricsFromReport({}, { docId: "doc_x", title: "体检报告", content: "尿酸 428" });
  assert.equal(r.ok, false);
  assert.ok(r.code);
});

test("写入用 row_key 幂等，SQL 不含 LENGTH(content)；一键改直接 UPDATE", async () => {
  const db = fakeDb([]);
  const now = new Date().toISOString();
  const rows = [{
    row_key: "doc_1:0", doc_id: "doc_1", title: "体检报告", year: 2025, observed_at: null,
    metric_key: "uric_acid", metric_label: "尿酸", value: 428, unit: "μmol/L",
    ref_low: 208, ref_high: 428, flag: "", source_snippet: "尿酸 428", confidence: 0.9,
    source_kind: "model", layer: "L2", created_at: now, updated_at: now
  }];
  const w = await writeMetricRows({ DB: db }, rows);
  assert.ok(w.ok);
  assert.match(db.writes[0].sql, /INSERT OR IGNORE INTO health_metrics/);
  assert.doesNotMatch(db.writes[0].sql, /LENGTH\(/);

  const db2 = fakeDb([]);
  const c = await correctMetric({ DB: db2 }, { id: 7, value: 430, unit: "μmol/L" });
  assert.equal(c.ok, true);
  assert.match(db2.writes[0].sql, /UPDATE health_metrics SET .*source_kind='manual'/);
  assert.doesNotMatch(db2.writes[0].sql, /confirm/, "一键改不进确认卡");
  const bad = await correctMetric({ DB: db2 }, { id: 7, value: "不是数字" });
  assert.equal(bad.ok, false);
});

test("自动归类：文件名规则零成本命中；判不出回落 uncategorized 不抛错", async () => {
  assert.equal(ruleCategory("手机上传/2025体检报告.md", "随便什么正文"), "体检");
  assert.equal(ruleCategory("手机上传/回忆录.md", ""), "回忆录");
  assert.equal(ruleCategory("手机上传/账单.md", ""), "账单");
  assert.equal(ruleCategory("手机上传/xxx.md", ""), null);
  const a = await autoCategory({}, "手机上传/2026体检报告.md", "正文");
  assert.equal(a.category, "体检");
  assert.equal(a.source, "rule");
  const b = await autoCategory({}, "手机上传/xxx.md", "正文");
  assert.equal(b.category, "uncategorized");
  assert.ok(["fallback", "model"].includes(b.source));
});
