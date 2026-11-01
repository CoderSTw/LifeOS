// 单元测试：AI 助理 L1 相关度过滤（纯函数，不访问 D1/KV/模型）。
// 运行：node tests/assistant-relevance.test.mjs
// 夹具全部是合成数据，不含任何真实档案内容。
import assert from "node:assert/strict";
import { topicTerms, relevantSources, matchStrength, ASK_GENERIC_TERMS } from "../src/assistant-relevance.js";

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("  ok - " + name); };

console.log("assistant-relevance");

t("剔除由提问方式带来的指令词，保留主题词", () => {
  const got = topicTerms(["公务员", "考公", "准备", "考试", "出相", "事件", "资料", "2022"]);
  assert.deepEqual(got, ["公务员", "考公", "准备", "考试", "2022"]);
});

t("4 位年份保留，数字碎片丢弃", () => {
  assert.deepEqual(topicTerms(["2022", "22", "2年", "1997年"]), ["2022", "2年", "1997年"]);
});

t("无主题词时不返回任何条目（宁缺毋滥）", () => {
  const sources = [{ type: "event", id: "EVT-1995-0001", title: "示例出生事件" }];
  assert.deepEqual(relevantSources(sources, topicTerms(["事件", "资料", "来源"])), []);
});

t("指令词命中的无关事件会被过滤掉", () => {
  // 复刻故障形态：notes 里普遍含「事件」二字的无关事件，与目标事件同分并列。
  const sources = [
    { type: "event", id: "EVT-1997-0001", title: "示例家庭迁移事件" },
    { type: "event", id: "EVT-2000-0003", title: "示例婚姻状况事件" },
    { type: "event", id: "EVT-2022-0001", title: "示例入职体检（目标主题）" }
  ];
  const kept = relevantSources(sources, topicTerms(["事件", "示例入职体检"]));
  assert.deepEqual(kept.map((s) => s.id), ["EVT-2022-0001"]);
});

t("年份词可命中 EVT-YYYY-… 编号", () => {
  const sources = [
    { type: "event", id: "EVT-2022-0006", title: "示例省考事件" },
    { type: "event", id: "EVT-2017-0004", title: "示例毕业事件" }
  ];
  const kept = relevantSources(sources, topicTerms(["2022"]));
  assert.deepEqual(kept.map((s) => s.id), ["EVT-2022-0006"]);
});

t("路径与来源引用也参与命中判定", () => {
  const sources = [
    { type: "document", id: "DOC-a", title: "示例文档甲", source_path: "99_系统与AI/示例/考公成绩单.md" },
    { type: "document", id: "DOC-b", title: "示例文档乙", source_path: "99_系统与AI/示例/其他.md" }
  ];
  const kept = relevantSources(sources, topicTerms(["考公成绩单"]));
  assert.deepEqual(kept.map((s) => s.id), ["DOC-a"]);
});

t("指令词表覆盖常见提问套话", () => {
  for (const w of ["事件", "资料", "来源", "原始", "相关", "时间", "记录"]) {
    assert.ok(ASK_GENERIC_TERMS.has(w), "缺少指令词：" + w);
  }
});

t("命中强度按最长主题词计算", () => {
  assert.equal(matchStrength({ id: "EVT-2022-0001", title: "示例入职体检（公务员）" }, ["公务员", "考公", "准备"]), 3);
  assert.equal(matchStrength({ id: "EVT-UNK-0015", title: "示例拿零花钱准备去网吧" }, ["公务员", "考公", "准备"]), 2);
  assert.equal(matchStrength({ id: "X", title: "示例无关" }, ["公务员"]), 0);
});

t("弱词命中的条目排在强词命中之后，但不被删除", () => {
  const sources = [
    { type: "event", id: "EVT-UNK-0015", title: "示例拿零花钱准备去网吧" },
    { type: "event", id: "EVT-2022-0001", title: "示例公务员入职体检" },
    { type: "document", id: "DOC-a", title: "示例考公成绩单" }
  ];
  const kept = relevantSources(sources, topicTerms(["公务员", "考公", "准备", "事件"]));
  assert.equal(kept.length, 3, "只排序，不删除条目");
  assert.equal(kept[0].id, "EVT-2022-0001", "最长主题词命中的条目排最前");
});

t("短主题词不会被长度筛误杀（考公/公务员都要能命中）", () => {
  const sources = [
    { type: "document", id: "DOC-a", title: "示例考公成绩单" },
    { type: "event", id: "EVT-b", title: "示例公务员录用" }
  ];
  const kept = relevantSources(sources, topicTerms(["准备公务员考试", "考公", "公务员"]));
  assert.equal(kept.length, 2);
});

console.log("assistant-relevance: " + n + " tests passed");
