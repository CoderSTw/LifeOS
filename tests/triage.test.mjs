// P1-4 候选六类分档测试（纯函数，零依赖真实 D1）
import { test } from "node:test";
import assert from "node:assert/strict";
import { triageProposals, bucketCounts, pickBatch, BUCKET_ORDER } from "../src/triage.js";

const facts = [
  { fact_key: "住哪里", value: "武汉" },
  { fact_key: "生日", value: "1990-05-01" },
  { fact_key: "工作|职业", value: "工程师" }
];

test("duplicate：与小抄现值一字不差", () => {
  const props = [{ id: 1, fact_key: "现居", value: "武汉", sources: 2, evidence: [{ title: "a" }], audit: { verdict: "adopt", score: 90 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "duplicate");
});

test("conflict：同问法主键已有不同现值", () => {
  const props = [{ id: 2, fact_key: "生日|阳历", value: "1991-06-02", sources: 2, evidence: [{ title: "a" }], audit: { verdict: "adopt", score: 88 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "conflict");
});

test("accepted：adopt 高分 + 多源 + 有证据 + 无冲突", () => {
  const props = [{ id: 3, fact_key: "学历", value: "本科", sources: 3, evidence: [{ title: "a" }, { title: "b" }], audit: { verdict: "adopt", score: 85 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "accepted");
});

test("ignorable：预检 drop", () => {
  const props = [{ id: 4, fact_key: "今天心情", value: "还行", sources: 2, evidence: [{ title: "a" }], audit: { verdict: "drop", score: 10 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "ignorable");
});

test("insufficient：无来源", () => {
  const props = [{ id: 5, fact_key: "某事", value: "据说要去北京", sources: 0, evidence: [], audit: { verdict: "doubt", score: 40 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "insufficient");
});

test("needs_confirm：adopt 中分（<80）落人工确认", () => {
  const props = [{ id: 6, fact_key: "常去的店", value: "老王面馆", sources: 2, evidence: [{ title: "a" }], audit: { verdict: "adopt", score: 70 } }];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "needs_confirm");
});

test("pending 内部互斥：同值第二条归 duplicate", () => {
  const props = [
    { id: 7, fact_key: "a", value: "养了一只猫", sources: 2, evidence: [{ title: "x" }], audit: { verdict: "adopt", score: 90 } },
    { id: 8, fact_key: "b", value: "养了一只猫", sources: 2, evidence: [{ title: "y" }], audit: { verdict: "adopt", score: 88 } }
  ];
  const t = triageProposals(props, facts);
  assert.equal(t[0].bucket, "accepted");
  assert.equal(t[1].bucket, "duplicate");
});

test("分档绝不改动 status/输入对象（纯函数视图）", () => {
  const props = [{ id: 9, fact_key: "k", value: "v", sources: 1, status: "pending", evidence: [{ title: "a" }], audit: null }];
  const snap = JSON.stringify(props);
  triageProposals(props, facts);
  assert.equal(JSON.stringify(props), snap, "输入数组不能被就地修改");
});

test("bucketCounts + pickBatch 翻页", () => {
  const props = [];
  for (let i = 0; i < 12; i++) props.push({ id: i, fact_key: "f" + i, value: "值" + i, sources: 2, evidence: [{ title: "a" }], audit: { verdict: "adopt", score: 85 } });
  const t = triageProposals(props, facts);
  const c = bucketCounts(t);
  assert.equal(c.accepted, 12);
  const p1 = pickBatch(t, "accepted", 0, 5);
  assert.equal(p1.items.length, 5);
  const p2 = pickBatch(t, "accepted", 5, 5);
  assert.equal(p2.items.length, 5);
  assert.equal(p1.items[0].id, props[0].id);
  assert.equal(p2.items[0].id, props[5].id);
  const p3 = pickBatch(t, "accepted", 10, 5);
  assert.equal(p3.items.length, 2);
  assert.equal(p3.total, 12);
});

test("六类桶名与前端约定一致", () => {
  assert.deepEqual([...BUCKET_ORDER].sort(), ["accepted", "conflict", "duplicate", "ignorable", "insufficient", "needs_confirm"].sort());
});
