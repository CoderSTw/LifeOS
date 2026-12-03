// P1-5 人物↔事件关联分级：纯函数单测（零 DB、零模型）
import test from "node:test";
import assert from "node:assert/strict";
import { preparePerson, matchOne, classifyEventPersons, EP_BATCH_ID } from "../src/event-person.js";

const wangLei = {
  per_id: "PER-f46fa798b556", canonical_name: "王磊", relation: null,
  aliases_json: "[]",
  evidence_json: JSON.stringify([
    { doc_id: "doc_8477384c", title: "王磊口述回忆录原话.md", category: "回忆录", quote: "我出生于1995年……" }
  ])
};
const shuLei = {
  per_id: "PER-0a615c74e08e", canonical_name: "束磊", relation: "室友",
  aliases_json: "[]",
  evidence_json: JSON.stringify([
    { doc_id: "doc_74ae3336", title: "2013-2019原话_含男女声_原件.md", category: "回忆录", quote: "……认识了我的第一个室友叫束磊……" }
  ])
};
const fakeMan = {
  per_id: "PER-deca3f8d9899", canonical_name: "男", relation: null,
  aliases_json: "[]", evidence_json: "[]"
};
const aliased = {
  per_id: "PER-x", canonical_name: "程豪", relation: "室友",
  aliases_json: JSON.stringify(["程哥", "豪哥"]),
  evidence_json: JSON.stringify([{ doc_id: "doc_other", title: "回忆录原文" }])
};

const pWL = preparePerson(wangLei);
const pSL = preparePerson(shuLei);
const pAL = preparePerson(aliased);

test("preparePerson：主体文档识别（标题含本名的证据文档）", () => {
  assert.deepEqual(pWL.subjectDocIds, ["doc_8477384c"]);
  assert.deepEqual(pWL.evidenceDocIds, ["doc_8477384c"]);
  // 束磊的证据文档标题不含「束磊」——不是他的主体文档（普通口述里提到室友）
  assert.deepEqual(pSL.subjectDocIds, []);
  assert.deepEqual(pSL.evidenceDocIds, ["doc_74ae3336"]);
});

test("preparePerson：单字通名被剔除、别名并入", () => {
  assert.deepEqual(pAL.names, ["程豪", "程哥", "豪哥"]);
  const p = preparePerson(fakeMan);
  assert.equal(p.names.length, 0, "「男」是通名，不参与任何命中");
});

test("matchOne source_doc 强证据：事件抽自本人主体文档", () => {
  const ev = { event_id: "E1", title: "王磊出生", notes: "我出生于1995年", source_ref: "doc_8477384c" };
  const m = matchOne(pWL, ev);
  assert.equal(m.layer, "source_doc");
  assert.equal(m.confidence, "high");
  assert.match(m.quote, /原件/);
});

test("matchOne mention：标题命中=medium、仅备注命中=low、自称句式=high", () => {
  const t = matchOne(pWL, { event_id: "E2", title: "妈妈会话中出现 王磊已经有女朋友了", notes: "", source_ref: "doc_mom" });
  assert.equal(t.layer, "mention");
  assert.equal(t.confidence, "medium");
  assert.equal(t.where, "title");

  const n = matchOne(pSL, { event_id: "E3", title: "暑假在贴吧认识新朋友", notes: "认识了我的第一个室友叫束磊，结束的束", source_ref: "doc_74ae3336" });
  assert.equal(n.layer, "mention");
  assert.equal(n.confidence, "low", "仅备注命中不能高于 medium");
  assert.equal(n.where, "notes");

  // 文档不是本人主体，但文本出现「我叫王磊」句式 → mention/high（仍只是候选）
  const h = matchOne(pWL, { event_id: "E4", title: "自我介绍", notes: "会上我叫王磊，做后端", source_ref: "doc_meeting" });
  assert.equal(h.layer, "mention");
  assert.equal(h.confidence, "high");
});

test("matchOne：无关事件不关联；别名参与命中", () => {
  assert.equal(matchOne(pWL, { event_id: "E5", title: "毕业音乐会", notes: "在音乐厅", source_ref: "doc_a" }), null);
  assert.equal(matchOne(pAL, { event_id: "E6", title: "和程哥吃了顿饭", notes: "", source_ref: "doc_b" }).confidence, "medium");
});

test("classifyEventPersons：direct/mentions 分流、通名人物零命中", () => {
  const events = [
    { event_id: "A", title: "王磊入职网密科技", notes: "", source_ref: "doc_8477384c" },
    { event_id: "B", title: "男声回忆开始", notes: "男生先说话", source_ref: "doc_74ae3336" },
    { event_id: "C", title: "认识室友", notes: "室友叫束磊", source_ref: "doc_74ae3336" }
  ];
  const out = classifyEventPersons(events, [pWL, pSL, preparePerson(fakeMan)]);
  assert.equal(out.direct.length, 1);
  assert.equal(out.direct[0].event_id, "A");
  assert.equal(out.mentions.length, 1);
  assert.equal(out.mentions[0].event_id, "C", "「男」绝不能产生关联");
});

test("纯函数不可变性：输入对象不被改写", () => {
  const ev = { event_id: "Z", title: "王磊毕业", notes: "王磊", source_ref: "doc_8477384c" };
  const snap = JSON.stringify(ev);
  classifyEventPersons([ev], [pWL]);
  assert.equal(JSON.stringify(ev), snap);
});

test("EP_BATCH_ID 与批大小常量稳定", () => {
  assert.equal(EP_BATCH_ID, "ep_backfill_v1");
});
