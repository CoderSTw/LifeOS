// 单元测试：assistantReadArchive 的正文读取与"读不到就如实报告"行为。
// 用桩 D1，不访问任何真实存储、不调用模型。
// 运行：node tests/assistant-read.test.mjs
import assert from "node:assert/strict";
import { assistantReadArchive } from "../src/index.js";

let n = 0;
const t = async (name, fn) => { await fn(); n++; console.log("  ok - " + name); };

// 按 SQL 命中的 doc_id / event_id 返回固定行，模拟 D1 只读查询。
function stubEnv(docs, events, evidences, persons) {
  return {
    DB: {
      prepare(sql) {
        return {
          bind(...ids) {
            return {
              async all() {
                if (/FROM lifeos_document/.test(sql)) {
                  return { results: ids.map((i) => docs[i]).filter(Boolean) };
                }
                if (/FROM lifeos_event/.test(sql)) {
                  return { results: ids.map((i) => events[i]).filter(Boolean) };
                }
                if (/FROM lifeos_evidence/.test(sql)) {
                  return { results: ids.map((i) => evidences[i]).filter(Boolean) };
                }
                return { results: ids.map((i) => (persons || {})[i]).filter(Boolean) };
              }
            };
          }
        };
      }
    }
  };
}

console.log("assistantReadArchive");

await t("有正文的文档：整篇读入并标记完整", async () => {
  const env = stubEnv({ "DOC-a": { doc_id: "DOC-a", title: "示例报告", path: "p/a.md", body_included: 1, len: 20, body_md: "示例正文内容" } }, {}, {}, {});
  const r = await assistantReadArchive(env, [{ type: "document", id: "DOC-a", title: "示例报告" }]);
  assert.equal(r.read.length, 1);
  assert.equal(r.read[0].truncated, false);
  assert.equal(r.unreadable.length, 0);
  assert.ok(r.context.includes("示例正文内容"));
  assert.ok(r.context.includes("DOC-a"), "上下文里要带档案 ID，便于引用");
});

await t("只有索引没有正文：记入 unreadable，不假装读过", async () => {
  const env = stubEnv({ "DOC-b": { doc_id: "DOC-b", title: "IMG_0001.jpg", path: "assets/b.jpg", body_included: 0, len: null, body_md: null } }, {}, {}, {});
  const r = await assistantReadArchive(env, [{ type: "document", id: "DOC-b", title: "IMG_0001.jpg" }]);
  assert.equal(r.read.length, 0);
  assert.equal(r.unreadable.length, 1);
  assert.match(r.unreadable[0].why, /正文未入库/);
  assert.ok(!r.context.includes("IMG_0001"), "没有正文就不该出现在正文上下文里");
});

await t("记录不存在：也记入 unreadable", async () => {
  const env = stubEnv({}, {}, {}, {});
  const r = await assistantReadArchive(env, [{ type: "document", id: "DOC-x", title: "缺失文档" }]);
  assert.equal(r.unreadable.length, 1);
  assert.match(r.unreadable[0].why, /记录不存在/);
});

await t("超长正文：截断并如实标记 truncated（V5.1 起单篇上限 4500 字，降低轻量模式延迟）", async () => {
  const long = "字".repeat(9000);
  const env = stubEnv({ "DOC-c": { doc_id: "DOC-c", title: "长报告", body_included: 1, len: long.length, body_md: long } }, {}, {}, {});
  const r = await assistantReadArchive(env, [{ type: "document", id: "DOC-c", title: "长报告" }]);
  assert.equal(r.read[0].truncated, true);
  assert.equal(r.read[0].chars, 4500);
  assert.equal(r.read[0].total, long.length);
});

await t("事件/证据正文与日期一并读入", async () => {
  const env = stubEnv({}, {
    "EVT-1": { event_id: "EVT-1", title: "示例事件", date: "2022-01-01", date_precision: "day", status: "confirmed", source_ref: "EVD-1", notes: "示例事件备注" }
  }, { "EVD-1": { evd_id: "EVD-1", title: "示例证据", evidence_type: "体检报告", date: "2022-01-01", notes: "证据摘要" } }, {});
  const r = await assistantReadArchive(env, [
    { type: "event", id: "EVT-1", title: "示例事件" },
    { type: "evidence", id: "EVD-1", title: "示例证据" }
  ]);
  assert.equal(r.read.length, 2);
  assert.ok(r.context.includes("示例事件备注"));
  assert.ok(r.context.includes("证据摘要"));
  assert.ok(r.context.includes("2022-01-01"));
});

await t("总上下文封顶，放不下的块被记为 dropped 而不是静默丢弃", async () => {
  // V5.1：单篇正文上限 4500、最多读 3 篇文档；再加 5 条长备注事件后总量必然超过 16000 封顶。
  const docs = {};
  const rel = [];
  for (let i = 0; i < 5; i++) {
    const id = "DOC-" + i;
    docs[id] = { doc_id: id, title: "报告" + i, body_included: 1, len: 5000, body_md: "字".repeat(5000) };
    rel.push({ type: "document", id, title: "报告" + i });
  }
  const events = {};
  for (let i = 0; i < 5; i++) {
    const id = "EVT-" + i;
    events[id] = { event_id: id, title: "事件" + i, date: "2020-01-0" + (i + 1), date_precision: "day", status: "confirmed", source_ref: "INBOX:X", notes: "备".repeat(2000) };
    rel.push({ type: "event", id, title: "事件" + i });
  }
  const env = stubEnv(docs, events, {}, {});
  const r = await assistantReadArchive(env, rel);
  assert.ok(r.chars <= 16000, "不得超过上下文上限");
  assert.ok(r.dropped.length >= 1, "放不下的块必须被记录，而不是静默丢弃");
  assert.ok(r.read.length >= 4, "封顶前已读到的条目仍要如实报告");
});

console.log("assistantReadArchive: " + n + " tests passed");
