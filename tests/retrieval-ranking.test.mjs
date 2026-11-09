// 检索排序 P0 的回归测试：权重表同源、意图边界、关键词切分。
// 全部纯函数，不碰 D1/KV，不调模型。
import test from "node:test";
import assert from "node:assert/strict";
import {
  LAYER_RULES, LAYER_DEFAULT, docLayerWeight, layerCondSql, SEARCH_LAYER_SQL
} from "../src/lifeos-kit.js";
import { ruleClassify, fallbackKeywords } from "../src/intent.js";

const CASES = [
  ["回忆录", "王磊口述回忆录原话", "/x/回忆录/原话.md", 1.80],
  ["回忆录", "回忆录_分析报告", "/x/回忆录/分析报告.md", 1.45],
  ["时间线", "总时间线", "/x/时间线.md", 1.60],
  ["画像", "人物画像", "/x/画像.md", 1.60],
  ["correction", "纠正记录", "/x/correction.md", 1.60],
  ["微信", "庄_分析报告", "/x/微信/庄_分析报告.md", 1.20],
  ["微信", "庄_清洗版_part01", "/x/微信/庄_清洗版_part01.md", 1.25],
  ["账单", "支付宝逐笔", "/x/账单/逐笔.csv", 0.90],
  ["账单", "支付宝账单汇总", "/x/账单/汇总.csv", 1.10],
  ["健康", "体检报告", "/x/健康/2024.md", 1.10],
  ["命理", "大运流年表", "/x/命理/大运流年表.md", 0.90],
  ["system_status", "系统状态", "/x/system.md", 0.60],
  ["其他", "随手记", "/x/misc.md", 1.00]
];

test("层级权重与设计表一致", () => {
  for (const [cat, title, path, want] of CASES) {
    assert.equal(docLayerWeight(cat, title, path), want, `${cat} / ${title}`);
  }
});

test("SQL 与 JS 同源：规则顺序一致，且都有 ELSE 兜底", () => {
  let from = -1;
  for (const rule of LAYER_RULES) {
    const at = SEARCH_LAYER_SQL.indexOf("WHEN " + layerCondSql(rule) + " THEN");
    assert.ok(at > from, "SQL 里的规则顺序必须与 LAYER_RULES 一致：" + rule.note);
    from = at;
  }
  assert.ok(SEARCH_LAYER_SQL.includes("ELSE " + LAYER_DEFAULT.toFixed(2) + " END"));
});

test("派生报告不再与回忆录同权", () => {
  const memoir = docLayerWeight("回忆录", "口述原话", "/x/回忆录/原话.md");
  const derived = docLayerWeight("微信", "庄_分析报告", "/x/微信/庄_分析报告.md");
  assert.ok(memoir > derived, `回忆录 ${memoir} 必须高于派生报告 ${derived}`);
});

test("祈使式查询：运势不再被存成日记", () => {
  const r = ruleClassify("我想知道我今年的运势");
  assert.equal(r.intent, "query");
  assert.ok(r.confidence >= 0.8, "应直接采纳，不再花一次模型调用");
});

test("通用知识不被误判成查档案", () => {
  assert.notEqual(ruleClassify("我想知道怎么做饭").intent, "query");
  assert.notEqual(ruleClassify("如何做一张表格").intent, "query");
});

test("记一笔与硬问句的边界没被破坏", () => {
  assert.equal(ruleClassify("记录一下2019年的暑假去赵鑫家").intent, "record");
  assert.equal(ruleClassify("我和赵鑫在一起几年了？").intent, "query");
  assert.equal(ruleClassify("哈哈哈").noise, true);
});

test("关键词按空白切分，不再吐出带空格的长串", () => {
  const kws = fallbackKeywords("我和赵鑫在一起几年了");
  assert.ok(kws.includes("赵鑫"), "必须抽到人名");
  assert.ok(kws.every((k) => !/\s/.test(k)), "关键词里不应含空白：" + JSON.stringify(kws));
});
