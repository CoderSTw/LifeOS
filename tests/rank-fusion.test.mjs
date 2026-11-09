// P1/P2 的纯函数回归：证据分级、时间匹配、意图调节、RRF、MMR。
// 不碰 D1/KV，不调模型。
import test from "node:test";
import assert from "node:assert/strict";
import {
  docKind, evidenceTier, temporalFit, intentKind, intentBoost,
  fuseRrf, normRrf, bigramSim, mmrSelect
} from "../src/rank-fusion.js";

test("文档类型与证据等级", () => {
  assert.equal(docKind({ __event: true }), "event");
  assert.equal(docKind({ category: "回忆录", title: "口述原话" }), "memoir");
  assert.equal(docKind({ category: "时间线", title: "总时间线" }), "timeline");
  assert.equal(docKind({ category: "画像", title: "人物画像" }), "profile");
  assert.equal(docKind({ category: "微信", title: "庄_分析报告" }), "derived");
  assert.equal(docKind({ category: "微信", title: "庄_清洗版_part01" }), "wechat");
  assert.equal(docKind({ category: "账单", path: "/账单/逐笔.csv" }), "ledger");
  assert.equal(docKind({ category: "健康", title: "体检" }), "evidence");
  assert.equal(docKind({ category: "system_status", title: "系统" }), "system");
  assert.equal(docKind({ category: "其他", title: "随手记" }), "other");

  assert.equal(evidenceTier({ __event: true }), "L1");
  assert.equal(evidenceTier({ category: "回忆录", title: "口述" }), "L2");
  assert.equal(evidenceTier({ category: "微信", title: "庄_分析报告" }), "L3");
  assert.equal(evidenceTier({ category: "system_status", title: "系统" }), "L4");
});

test("时间匹配：问哪年就偏哪年", () => {
  assert.equal(temporalFit("2019 年暑假", { time_range: "2019" }, 2026), 1.25);
  assert.equal(temporalFit("2019 年", { time_range: "2020" }, 2026), 1.05);
  assert.equal(temporalFit("2019 年", { time_range: "2022" }, 2026), 0.85);
  assert.equal(temporalFit("我母亲叫什么", { time_range: "2019" }, 2026), 1.0);
  assert.equal(temporalFit("我母亲叫什么", {}, 2026), 1.0);
  assert.equal(temporalFit("去年换工作", { title: "2025 年记录" }, 2026), 1.25);
  assert.equal(temporalFit("最近在忙什么", { updated: new Date().toISOString() }, 2026), 1.2);
});

test("意图分类与调节", () => {
  assert.equal(intentKind("我和赵鑫在一起几年了"), "relation");
  assert.equal(intentKind("我考公考了几次"), "stat");
  assert.equal(intentKind("我哪一年考公的"), "fact");
  assert.equal(intentKind("庄是谁"), "relation");
  assert.equal(intentKind("那段经历怎么样"), "narrative");
  assert.equal(intentKind("随便聊聊"), "default");

  assert.equal(intentBoost("fact", { category: "健康", title: "体检" }), 1.2);
  assert.equal(intentBoost("narrative", { category: "回忆录", title: "口述" }), 1.2);
  assert.equal(intentBoost("relation", { category: "时间线", title: "总时间线" }), 1.15);
  assert.equal(intentBoost("default", { category: "回忆录", title: "口述" }), 1.0);
});

test("RRF：两路都第一 = 1，单路第一约 0.5", () => {
  const a = { doc_id: "A", title: "A" };
  const b = { doc_id: "B", title: "B" };
  const fused = fuseRrf([
    { name: "deck", weight: 1, items: [a, b] },
    { name: "sql", weight: 1, items: [a] }
  ], 60);
  assert.equal(fused.map.get("A").ranks.deck, 1);
  assert.equal(fused.map.get("A").ranks.sql, 1);
  assert.equal(normRrf(fused.map.get("A"), fused), 1);
  assert.equal(fused.map.get("B").ranks.sql, undefined);
  assert.ok(normRrf(fused.map.get("B"), fused) < 0.5);
});

test("MMR：相似的会被不同的挤掉", () => {
  const items = [
    { norm: 1.0, text: "母亲 张莉 青岛 家" },
    { norm: 0.9, text: "母亲 张莉 青岛 家 生活" },
    { norm: 0.8, text: "足球 比赛 球场 队友" }
  ];
  const picked = mmrSelect(items, 2, 0.7);
  assert.equal(picked.length, 2);
  assert.equal(picked[0].text.includes("母亲"), true);
  assert.equal(picked[1].text.includes("足球"), true, "第二篇应选不相似的");
  assert.ok(bigramSim("母亲 张莉 青岛", "母亲 张莉 青岛 家") > 0.5);
  assert.equal(bigramSim("母亲 张莉", "足球 比赛"), 0);
});
