// P0-3 文档版本快照单测：真跑 SQL 语义（node:sqlite），不碰线上 D1。
// 覆盖：首次快照、递增、同 sha 去重、空正文跳过、可重入（重跑不重复）、
//       列表不含正文、指定版本可取回完整正文（回滚前提）。
// 运行：node tests/doc-version.test.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  snapshotDocumentVersion, listDocumentVersions, getDocumentVersion, maxDocumentVersion
} from "../src/doc-version.js";

let n = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

// Workers 风格 env.DB 适配：prepare(sql).bind(...).all/first/run
function asWorkersDb(sqlite) {
  return {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...v) { binds = v; return stmt; },
          async all() { return { results: sqlite.prepare(sql).all(...binds) }; },
          async first() { return sqlite.prepare(sql).get(...binds) || null; },
          async run() { const r = sqlite.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes || 0) } }; }
        };
        return stmt;
      }
    }
  };
}

const MEM = new DatabaseSync(":memory:");
MEM.exec(`CREATE TABLE document_versions (
  version_row_id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL, version INTEGER NOT NULL,
  path TEXT, title TEXT, content TEXT NOT NULL, sha256 TEXT, bytes INTEGER,
  change_type TEXT NOT NULL DEFAULT 'update', change_reason TEXT, changed_by TEXT,
  task_id TEXT, source_ref TEXT, snapshot_at TEXT NOT NULL,
  UNIQUE (doc_id, version)
)`);
const env = asWorkersDb(MEM);

async function sha(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s)));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

console.log("doc-version");

await t("首次重要修改：旧版存为 v1，字段齐全（含来源与操作者）", async () => {
  const r = await snapshotDocumentVersion(env,
    { doc_id: "D1", path: "微信/a.md", title: "A 篇", content: "第一段原始正文", sha256: await sha("第一段原始正文") },
    { change_type: "correct", change_reason: "更正测试", changed_by: "kit/correct", source_ref: "logical|1" });
  assert.equal(r.ok, true);
  assert.equal(r.version, 1);
  const row = await getDocumentVersion(env, "D1", 1);
  assert.equal(row.content, "第一段原始正文");
  assert.equal(row.change_type, "correct");
  assert.equal(row.changed_by, "kit/correct");
  assert.equal(row.source_ref, "logical|1");
  assert.equal(row.sha256, await sha("第一段原始正文"));
});

await t("第二次修改：递增到 v2，v1 不被覆盖", async () => {
  const r = await snapshotDocumentVersion(env,
    { doc_id: "D1", path: "微信/a.md", title: "A 篇", content: "第二段被替换的正文" },
    { change_type: "update", changed_by: "kit/daily_update" });
  assert.equal(r.ok, true);
  assert.equal(r.version, 2);
  assert.equal((await getDocumentVersion(env, "D1", 1)).content, "第一段原始正文");
  assert.equal((await getDocumentVersion(env, "D1", 2)).content, "第二段被替换的正文");
  assert.equal(await maxDocumentVersion(env, "D1"), 2);
});

await t("同一版本内容（最新版 sha 相同）：跳过，不堆版本", async () => {
  const before = await maxDocumentVersion(env, "D1");
  const r = await snapshotDocumentVersion(env,
    { doc_id: "D1", content: "第二段被替换的正文", sha256: await sha("第二段被替换的正文") },
    { change_type: "update" });
  assert.equal(r.ok, true);
  assert.equal(r.skipped, "same_as_latest");
  assert.equal(await maxDocumentVersion(env, "D1"), before, "版本数不得增长");
});

await t("空正文（未启用/占位行）：跳过，不写空壳版本", async () => {
  const r = await snapshotDocumentVersion(env, { doc_id: "D2", content: "" }, {});
  assert.equal(r.ok, true);
  assert.equal(r.skipped, "empty_content");
  assert.equal((await listDocumentVersions(env, "D2")).length, 0);
});

await t("可重入：同一旧版重复快照不产生重复行（UNIQUE 兜底）", async () => {
  const r = await snapshotDocumentVersion(env,
    { doc_id: "D3", content: "唯一旧版", sha256: await sha("唯一旧版") }, { change_type: "correct" });
  assert.equal(r.version, 1);
  // 再次尝试同样的旧版：应命中 same_as_latest
  const r2 = await snapshotDocumentVersion(env,
    { doc_id: "D3", content: "唯一旧版", sha256: await sha("唯一旧版") }, { change_type: "correct" });
  assert.equal(r2.skipped, "same_as_latest");
  const rows = MEM.prepare("SELECT COUNT(*) AS c FROM document_versions WHERE doc_id='D3'").get();
  assert.equal(Number(rows.c), 1);
});

await t("列表轻量：不含正文列，按版本倒序", async () => {
  const list = await listDocumentVersions(env, "D1");
  assert.equal(list.length, 2);
  assert.equal(list[0].version, 2);
  assert.ok(!("content" in list[0]), "列表不应带完整正文（防响应过大）");
});

await t("坏参数安全：无 DB / 无 doc_id 不抛异常", async () => {
  assert.equal((await snapshotDocumentVersion(null, { doc_id: "x", content: "y" })).ok, false);
  assert.equal((await snapshotDocumentVersion(env, { content: "y" })).ok, false);
});

console.log("doc-version: " + n + " tests passed" + (bad ? (", " + bad + " FAILED") : ""));
if (bad) process.exit(1);
