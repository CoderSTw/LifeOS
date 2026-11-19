// 检索契约与评测集的结构门禁：不跑网络、不读 D1，防止评测集被悄悄删题/放水。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  RETRIEVAL_VERSION, TIER, STAGE, RETRIEVAL_LIMITS, makeTrace
} from "../src/retrieval-contract.js";

const spec = JSON.parse(fs.readFileSync("tests/fixtures/retrieval_eval.json", "utf8"));
const dailySpec = JSON.parse(fs.readFileSync("tests/fixtures/retrieval_daily.json", "utf8"));

test("评测集不少于 40 问、5 类各不少于 8 题（只许加不许减）", () => {
  // 2026-11-19：原断言是"正好 40 / 每类正好 8"。这道守卫的目的写在文件头——
  // 防止被悄悄删题/放水，而不是禁止扩容。当天把 Owner 有独立证据的真实问句
  // （聊聊我学竹笛那段时间 / 我想起大二那天特别热 / 我和赵鑫在一起几年了）加了进来，
  // 题数变 43。改成下界后：删题、放水照样挡得住，加题不再需要顺手改守卫。
  assert.ok(spec.cases.length >= 40, "评测集被删题：" + spec.cases.length + " < 40");
  const counts = {};
  for (const c of spec.cases) counts[c.category] = (counts[c.category] || 0) + 1;
  assert.deepEqual(Object.keys(spec.categories).sort(), Object.keys(counts).sort());
  for (const [cat, n] of Object.entries(counts)) assert.ok(n >= 8, cat + " 不该少于 8 题，实得 " + n);
});

test("每题都有唯一 id、问句和至少一个期望来源词", () => {
  const ids = new Set();
  for (const c of spec.cases) {
    assert.ok(c.id && !ids.has(c.id), "id 缺失或重复：" + c.id);
    ids.add(c.id);
    assert.ok(c.q && c.q.trim().length >= 4, c.id + " 问句太短");
    assert.ok(Array.isArray(c.want) && c.want.length > 0, c.id + " 没有 want");
    assert.ok(c.want.every((w) => typeof w === "string" && w.trim()), c.id + " want 有空值");
  }
});

test("日常记录评测集有题、有期望来源", () => {
  assert.ok(dailySpec.cases.length >= 4);
  for (const c of dailySpec.cases) {
    assert.ok(c.id && c.q && Array.isArray(c.want) && c.want.length > 0);
  }
  assert.ok(Number(dailySpec.thresholds.recall_at_3) >= 0.8);
});

test("门禁阈值没有被放水", () => {
  assert.ok(Number(spec.thresholds.recall_at_3) >= 0.8);
  assert.ok(Number(spec.thresholds.mrr_at_5) >= 0.5);
});

test("契约常量唯一且 trace 形状稳定", () => {
  assert.equal(RETRIEVAL_VERSION, "retrieval-v1-20261110");
  assert.equal(new Set(Object.values(TIER)).size, Object.values(TIER).length);
  assert.equal(new Set(Object.values(STAGE)).size, Object.values(STAGE).length);
  assert.equal(RETRIEVAL_LIMITS.finalHits, 12);
  assert.equal(RETRIEVAL_LIMITS.mmrKeep, 5);
  const t = makeTrace({ terms: ["母亲"], tier: TIER.CURATED, stage: STAGE.PHRASE, found: true, paths: ["sql"], counts: { sql: 3 } });
  assert.equal(t.version, RETRIEVAL_VERSION);
  assert.equal(t.canonical_only, true);
  assert.deepEqual(t.paths, ["sql"]);
  assert.equal(t.counts.sql, 3);
});

test("主链路引用契约，不再散落 ad-hoc tier 字符串", () => {
  const src = fs.readFileSync("src/index.js", "utf8");
  assert.match(src, /RETRIEVAL_VERSION|makeTrace/);
  assert.match(src, /trace: r\.trace/, "rank-probe 没返回 trace");
  assert.match(src, /retrieval_trace: trace/, "问答响应没带 retrieval_trace");
  assert.doesNotMatch(src, /tier = "curated\+/, "还有 ad-hoc tier 字符串");
  assert.doesNotMatch(src, /stage = "deck\+sql"/, "还有 ad-hoc stage 字符串");
});
