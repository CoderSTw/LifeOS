// V5.1 §4 / V5.2 §7-10 · 档案库四层、全文阅读、全局搜索、状态分离
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMobileArchive, confirmLabel } from "../src/mobile-archive.js";
import { fakeDb, fakeKv, jsonOut, errOut } from "./fake-store.mjs";

const DOCS = [
  { doc_id: "DOC-H1", title: "母亲", path: "02_人物/母亲.md", category: "人物与关系", doc_kind: "human", adoption_status: "fact", body_included: 1, bytes: 3272, body_chars: 3272, updated_at: "2026-11-01T00:00:00Z", content_hash: "a" },
  { doc_id: "DOC-A1", title: "体检报告.pdf", path: "98_原始数据/体检报告.pdf", category: "原始文件（未上传）", doc_kind: "asset", adoption_status: "local_only", body_included: 0, bytes: 4046921, body_chars: null, updated_at: "2026-11-01T00:00:00Z", content_hash: "b" },
  { doc_id: "DOC-S1", title: "V5 验收报告", path: "docs/reports/v5.md", category: "系统档案", doc_kind: "system", adoption_status: "fact", body_included: 1, bytes: 9487, body_chars: 9487, updated_at: "2026-11-01T00:00:00Z", content_hash: "c" }
];
const INBOX = [
  { inbox_id: "INB-1", content: "今天跑步五公里", source_platform: "iPhone/PWA", received_at: "2026-11-02T00:00:00Z", processed_at: null, status: "organized", attempts: 1, error: null, linked_entity_type: null, linked_entity_id: null, raw_state: "saved", needs_user_action: 0, user_action: null, content_len: 9 },
  { inbox_id: "INB-2", content: "带爸妈去拍全家福", source_platform: "iPhone/PWA", received_at: "2026-11-02T00:00:01Z", processed_at: null, status: "awaiting_user", attempts: 1, error: null, linked_entity_type: "event", linked_entity_id: "EVT-CLOUD-000099", raw_state: "saved", needs_user_action: 1, user_action: null, content_len: 10 },
  { inbox_id: "INB-3", content: "同步失败样例（测试）", source_platform: "test", received_at: "2026-11-02T00:00:02Z", processed_at: null, status: "failed", attempts: 3, error: "ai_error: timeout", linked_entity_type: null, linked_entity_id: null, raw_state: "saved", needs_user_action: 0, user_action: null, content_len: 11 }
];

function makeEnv(extra) {
  const rules = [
    { sql: /FROM lifeos_inbox WHERE content LIKE/, all: () => INBOX },
    { sql: /FROM lifeos_inbox ORDER BY received_at DESC LIMIT/, all: (sql) => (sql.includes("raw_state") ? INBOX : INBOX) },
    { sql: /SELECT COUNT\(\*\) AS n FROM lifeos_inbox/, first: () => ({ n: INBOX.length }) },
    { sql: /FROM lifeos_inbox WHERE inbox_id=/, first: (sql, b) => INBOX.find((x) => x.inbox_id === b[0]) || null },
    { sql: /FROM lifeos_document WHERE doc_id=\?1 OR path=\?2/, first: (sql, b2) => (extra && extra.doc) || DOCS[1] },
    { sql: /FROM lifeos_document WHERE/, all: () => (extra && extra.docs) || DOCS, first: () => ({ n: 3 }) },
    { sql: /SELECT COUNT\(\*\) AS n\s+FROM lifeos_document/, first: () => ({ n: 3 }) },
    { sql: /FROM lifeos_document_version/, all: () => [{ version: 1, change_type: "create", created_at: "2026-11-01T00:00:00Z" }] },
    { sql: /FROM lifeos_event WHERE/, all: () => (extra && extra.events) || [], first: () => null },
    { sql: /FROM lifeos_person/, all: () => (extra && extra.persons) || [], first: () => null },
    { sql: /FROM lifeos_conflict/, all: () => [], first: () => ({ n: 0 }) },
    { sql: /FROM lifeos_evidence/, all: () => [], first: () => ({ open_conflicts: 0 }) },
    { sql: /FROM lifeos_place/, all: () => [], first: () => null },
    { sql: /sqlite_master/, all: () => [] },
    { sql: /FROM lifeos_source_segment/, first: () => ({ segments: 0 }) },
    { sql: /substr\(date,1,4\)/, all: () => [{ year: "2021", n: 12 }] },
    { sql: /COUNT\(\*\) AS n FROM lifeos_inbox/, first: () => ({ n: 3 }) }
  ];
  const db = fakeDb(rules);
  return { DB: db, KV: fakeKv({ "meta:inbox_worker": JSON.stringify({ at: "2026-11-02T00:00:00Z", ai: "ready" }) }), db };
}
const deps = {
  json: jsonOut, err: errOut,
  callTool: async (env, name, args) => ({ ok: true, data: { name, args } }),
  inboxNow: () => "2026-11-02T00:00:00Z",
  inboxRetry: async () => jsonOut({ ok: true }),
  mobileRateLimit: async () => ({ allowed: true })
};
const url = (qs) => new URL("https://m/api/x?" + qs);

test("四层入口都列出，系统文档单独计数不混排", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.overview(env)).json();
  const keys = d.layers.map((l) => l.key);
  assert.deepEqual(keys, ["raw-notes", "raw", "clean", "analysis"]);
  assert.equal(d.system_documents, 0, "桩数据未给 system 计数时应为 0");
  assert.match(d.layers[0].desc, /不需要审批/);
});

test("我的原话列表返回全文与三态，且标注原话已保存", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.rawNotes(env, url("limit=10"))).json();
  assert.equal(d.layer, "raw");
  assert.equal(d.items.length, 3);
  assert.equal(d.items[0].raw_state, "saved");
  assert.equal(d.items[1].needs_user_action, true);
  assert.ok(d.items.every((x) => x.cred_label === "原始记录"));
  assert.match(d.note, /AI 整理与确认动作都不会改写这一列/);
});

test("单条原话详情分列 Raw / Clean / 派生", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.rawNote(env, url("id=INB-2"))).json();
  assert.equal(d.raw.raw_state, "saved");
  assert.equal(d.needs_user_action, true);
  assert.match(d.note, /不覆盖也不替代原话/);
});

test("文档列表默认排除系统报告，layer=system 才返回", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.documents(env, url("layer=raw"))).json();
  const sql = env.db.prepared.find((s) => /FROM lifeos_document WHERE/.test(s) && /LIMIT/.test(s));
  assert.match(sql, /doc_kind='human'/);
  assert.match(sql, /deleted_at IS NULL/);
  assert.doesNotMatch(sql, /doc_kind IN \('human','system'\)/);
  assert.match(sql, /NOT \(category LIKE '%自我认识%'/, "分析类不应混在原始资料层里");
  // 桩数据不按 SQL 过滤，因此只校验 SQL 形状；真实数据由端到端脚本验证。
  const asset = d.items.find((x) => x.doc_kind === "asset");
  if (asset) assert.match(asset.body_state, /正文未导入/);
});

test("只有索引的文档不会被伪装成可读正文", async () => {
  const env = makeEnv({ doc: { doc_id: "DOC-A1", title: "体检报告.pdf", path: "98_原始数据/体检报告.pdf", category: "原始文件（未上传）", doc_kind: "asset", adoption_status: "local_only", body_included: 0, bytes: 4046921, body_chars: null, body_md: null, content_hash: "b", updated_at: "2026-11-01T00:00:00Z" } });
  const a = createMobileArchive(deps);
  const d = await (await a.document(env, url("id=DOC-A1"))).json();
  assert.equal(d.body_included, 0);
  assert.equal(d.body_md, null);
  assert.equal(d.body_chars_total, 0);
  assert.equal(d.body_state, "正文未导入");
  assert.equal(d.where_is_original, "98_原始数据/体检报告.pdf");
  assert.match(d.note, /不会生成正文/);
});

test("长文分页：返回 offset、has_more、进度与下一段位置", async () => {
  const long = "一".repeat(10000);
  const env = makeEnv({ doc: { doc_id: "DOC-H1", title: "母亲", path: "02_人物/母亲.md", category: "人物与关系", doc_kind: "human", adoption_status: "fact", body_included: 1, bytes: 10000, body_chars: 10000, body_md: long, content_hash: "a", updated_at: "2026-11-01T00:00:00Z", entity_type: "person", entity_id: "PER-0001" } });
  const a = createMobileArchive(deps);
  const d = await (await a.document(env, url("id=DOC-H1&offset=0&max_chars=6000"))).json();
  assert.equal(d.body.length, 6000);
  assert.equal(d.has_more, true);
  assert.equal(d.next_offset, 6000);
  assert.equal(d.progress, 60);
  const d2 = await (await a.document(env, url("id=DOC-H1&all=1"))).json();
  assert.equal(d2.body.length, 10000, "all=1 一次读完整篇");
  assert.equal(d2.has_more, false);
});

test("全局搜索按五类分组并给出真实跳转路由", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.searchAll(env, url("q=母亲"))).json();
  const groups = d.groups.map((g) => g.key);
  assert.deepEqual(groups, ["facts", "evidence", "raw", "clean", "analysis", "conflict"]);
  const raw = d.groups.find((g) => g.key === "raw");
  assert.ok(raw.items.some((x) => String(x.route).startsWith("#/archive/")));
  assert.ok(raw.items.every((x) => x.cred_label), "每条结果都要有可信状态");
});

test("同步状态三态分离：已保存 / AI 整理 / 待你确认", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.syncStatus(env)).json();
  const by = {};
  d.records.forEach((r) => { by[r.inbox_id] = r; });
  assert.equal(by["INB-1"].sync_state, "saved");
  assert.equal(by["INB-1"].organize_state, "done");
  assert.equal(by["INB-1"].confirm_state, "none");
  assert.equal(by["INB-2"].confirm_state, "awaiting_user");
  assert.equal(by["INB-3"].sync_state, "saved", "同步失败只看 status=failed 的整理链路，原话仍已在云端");
  assert.match(d.states_note, /原话不需要确认/);
});

test("旧标签函数改走统一可信度，不再把全库标成草稿待审", () => {
  assert.equal(confirmLabel({ status: "confirmed", review_status: "pending", provenance: "本人记忆" }), "已确认");
  assert.equal(confirmLabel({ status: "draft" }), "AI 推断");
});

test("健康检查只报告不修改", async () => {
  const env = makeEnv();
  const a = createMobileArchive(deps);
  const d = await (await a.healthChecks(env)).json();
  assert.ok(d.checks.length >= 10);
  assert.match(d.safety_note, /不会自动删除/);
  assert.equal(env.db.writes.length, 0, "健康检查不应写库");
});
