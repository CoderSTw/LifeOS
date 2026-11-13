// V5.1 §3.3 · 工具注册/校验/权限/真实执行 的回归测试
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TOOL_DEFS, toolNames, toolCatalogText, validateToolCall, executeTool,
  routeByHeuristic, buildArchiveToolsForQuestion, parseToolPlan, ASSISTANT_GENERAL_SYSTEM
} from "../src/assistant-tools.js";

test("每个工具都有名称、说明、参数与权限档", () => {
  assert.ok(TOOL_DEFS.length >= 12);
  TOOL_DEFS.forEach((t) => {
    assert.ok(/^[a-z]+\.[a-z_]+$/.test(t.name), t.name);
    assert.ok(t.description.length > 8);
    assert.ok(["read", "write_direct", "write_confirm"].includes(t.permission), t.name + " " + t.permission);
    assert.equal(typeof t.params, "object");
  });
});

test("写操作只有三档：直接读、直接存原话、确认后改档案", () => {
  const w = TOOL_DEFS.filter((t) => t.permission !== "read").map((t) => t.name);
  assert.deepEqual(w, ["review.decide", "record.save_note"]);
});

test("未知工具、缺必填、超长参数一律拒绝执行", () => {
  assert.equal(validateToolCall({ name: "archive.nope" }).ok, false);
  assert.equal(validateToolCall({ name: "archive.search", args: {} }).code, "missing_arg");
  const v = validateToolCall({ name: "archive.search", args: { query: "x".repeat(500), limit: 999 } });
  assert.ok(v.ok);
  assert.equal(v.args.query.length, 80);
  assert.equal(v.args.limit, 30);
});

test("review.decide 的 action 只接受枚举值", () => {
  assert.equal(validateToolCall({ name: "review.decide", args: { item_key: "inb:1", action: "drop_table" } }).code, "bad_arg_enum");
  assert.ok(validateToolCall({ name: "review.decide", args: { item_key: "inb:1", action: "confirm" } }).ok);
});

test("未授权时改档案的工具不会执行，且返回可读原因", async () => {
  const call = validateToolCall({ name: "review.decide", args: { item_key: "inb:1", action: "confirm" } });
  const r = await executeTool({}, call, { authorized: false, callTool: async () => ({ ok: true, data: {} }) });
  assert.equal(r.ok, false);
  assert.equal(r.code, "needs_authorization");
});

test("工具执行器真的调用注入的执行函数", async () => {
  let hits = [];
  const ctx = {
    authorized: true,
    callTool: async (env, name, args) => { hits.push([name, args]); return { ok: true, data: { results: [] } }; },
    saveNote: async (c) => ({ ok: true, data: { inbox_id: "INB-TEST", content_len: c.length } })
  };
  const a = await executeTool({}, validateToolCall({ name: "archive.search", args: { query: "考试" } }), ctx);
  assert.ok(a.ok);
  assert.equal(hits[0][0], "lifeos_search");
  const b = await executeTool({}, validateToolCall({ name: "record.save_note", args: { content: "测试文本，非真实档案" } }), ctx);
  assert.ok(b.ok);
  assert.equal(b.data.inbox_id, "INB-TEST");
});

test("工具抛错时返回失败而不是伪造成功", async () => {
  const ctx = { callTool: async () => { throw new Error("boom"); } };
  const r = await executeTool({}, validateToolCall({ name: "archive.stats", args: {} }), ctx);
  assert.equal(r.ok, false);
  assert.equal(r.code, "tool_exception");
  assert.match(r.detail, /boom/);
});

test("档案上下文关闭时，第三方通道拿不到档案类工具", () => {
  const names = toolNames({ archiveContext: false, mode: "readonly" });
  assert.ok(names.indexOf("archive.search") < 0);
  assert.ok(names.indexOf("models.status") >= 0);
});

test("目录文本不含未登记工具，且提示词说明未执行不得声称完成", () => {
  const text = toolCatalogText(toolNames({ archiveContext: true }));
  assert.match(text, /archive\.search/);
  assert.doesNotMatch(text, /drop_table/);
  assert.match(ASSISTANT_GENERAL_SYSTEM, /不得声称已经保存/);
});

test("启发式分流：保存、确认、模型、健康、档案、通用", () => {
  assert.equal(routeByHeuristic("帮我记一下：今天和王老师聊了很久").write, "save_note");
  assert.equal(routeByHeuristic("把我今天的记录都确认").write, "review_decide");
  assert.ok(routeByHeuristic("我2022年参加了哪些考试？").archive);
  assert.equal(routeByHeuristic("帮我设计一个待办应用的技术方案").general, true);
  assert.ok(routeByHeuristic("哪些模型还没配置").tools.some((t) => t.name === "models.status"));
});

test("档案类问题会自动补齐检索工具（模型不给工具时）", () => {
  const calls = buildArchiveToolsForQuestion("我2021年在哪个单位工作？");
  assert.ok(calls.length >= 1);
  assert.ok(calls.some((c) => c.name === "archive.search"));
});

test("路由 JSON 解析容错：非法 JSON 返回 null，不猜意图", () => {
  assert.equal(parseToolPlan("我需要先了解你的需求"), null);
  const p = parseToolPlan('前缀噪声 {"archive":true,"tools":[{"name":"archive.search","args":{"query":"x"}}],"write":"none"} 后缀');
  assert.ok(p.archive);
  assert.equal(p.tools.length, 1);
});
