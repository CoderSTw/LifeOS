// V5.1/V5.2 · 统一可信度与状态分离的回归测试
import { test } from "node:test";
import assert from "node:assert/strict";
import { credibility, documentCredibility, CRED_LABEL } from "../src/credibility.js";

test("六档可信度标签齐备且互不混用", () => {
  assert.deepEqual(Object.keys(CRED_LABEL), ["raw", "confirmed", "organized", "ai_inferred", "to_verify", "conflict"]);
});

test("原话永远是原始记录，不被标成待确认", () => {
  const c = credibility({ inbox_id: "INB-1", content: "今天记一件事", status: "organized" }, "inbox");
  assert.equal(c.state, "raw");
  assert.equal(c.label, "原始记录");
});

test("AI 生成的草稿事件是 AI 推断，不是已确认事实", () => {
  const c = credibility({ status: "draft", provenance: "云端整理（AI）", source_ref: "INBOX:INB-1" });
  assert.equal(c.state, "ai_inferred");
});

test("本人记忆 + confirmed 记为已确认", () => {
  const c = credibility({ status: "confirmed", provenance: "本人记忆" });
  assert.equal(c.state, "confirmed");
});

test("官方文件来源记为已确认，AI 推断来源不得冒充", () => {
  assert.equal(credibility({ status: "confirmed", provenance: "官方文件（扫描件）" }).state, "confirmed");
  assert.equal(credibility({ status: "confirmed", provenance: "AI 归纳" }).state, "ai_inferred");
});

test("存在未解决冲突时优先显示冲突", () => {
  const c = credibility({ status: "confirmed", provenance: "本人记忆", _conflicts: 2 });
  assert.equal(c.state, "conflict");
});

test("D 级置信或状态说明含待核实时标待核实", () => {
  assert.equal(credibility({ status: "confirmed", confidence: "D" }).state, "to_verify");
  assert.equal(credibility({ status: "confirmed", provenance: "本人记忆", status_note: "日期待核实" }).state, "to_verify");
});

test("修正旧 bug：review_status=pending 不再把全库事件标成草稿待审", () => {
  // 生产数据里 126 条事件的 review_status 全是 pending（历史遗留字段）。
  const confirmed = credibility({ status: "confirmed", review_status: "pending", provenance: "本人记忆" });
  assert.equal(confirmed.state, "confirmed");
  const draft = credibility({ status: "draft", review_status: "pending" });
  assert.equal(draft.state, "ai_inferred");
});

test("文档层：系统文档不与个人原始资料混为一类", () => {
  assert.equal(documentCredibility({ doc_kind: "system", body_included: 1, category: "系统档案", title: "验收报告" }).label, "系统文档");
  assert.equal(documentCredibility({ doc_kind: "asset", body_included: 0 }).state, "raw");
  assert.match(documentCredibility({ doc_kind: "asset", body_included: 0 }).label, /正文未导入/);
  assert.equal(documentCredibility({ doc_kind: "human", body_included: 1, category: "财务", title: "账单摘要" }).state, "organized");
  assert.equal(documentCredibility({ doc_kind: "human", body_included: 1, category: "自我认识", title: "决策模式" }).state, "ai_inferred");
  assert.equal(documentCredibility({ doc_kind: "human", body_included: 1, category: "原话与回忆录", title: "回忆" }).state, "raw");
});
