// 日常闭环：记一句 → 同时落 inbox 和可检索 documents；首页“今天”一行能读出来。
// 用 node:sqlite 真跑，不碰线上 D1。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { recordUtterance } from "../src/v3-pipeline.js";
import { todayLine, factFromRecord, dailyUpdate, dailyDelete } from "../src/lifeos-kit.js";

function makeEnv(DB) {
  return {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...v) { binds = v; return stmt; },
          async first() { return DB.prepare(sql).get(...binds) || null; },
          async all() { return { results: DB.prepare(sql).all(...binds) }; },
          async run() { const r = DB.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; }
        };
        return stmt;
      },
      async batch(stmts) { return Promise.all(stmts.map((s) => s.run())); }
    },
    KV: null
  };
}

function schema() {
  const DB = new DatabaseSync(":memory:");
  DB.exec(`
    CREATE TABLE documents (
      doc_id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, title TEXT, category TEXT NOT NULL,
      source TEXT, time_range TEXT, content TEXT, body_md TEXT NOT NULL DEFAULT '',
      body_bytes INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active', created TEXT NOT NULL DEFAULT '',
      updated TEXT NOT NULL DEFAULT '', created_at TEXT, updated_at TEXT, deleted_at TEXT,
      occurred_at TEXT, recorded_at TEXT,
      logical_key TEXT NOT NULL DEFAULT '', layer TEXT NOT NULL DEFAULT 'raw',
      authority TEXT NOT NULL DEFAULT 'L3', canonical INTEGER NOT NULL DEFAULT 1,
      quality_state TEXT NOT NULL DEFAULT 'verified', batch_id TEXT,
      source_model TEXT, supersedes_doc_id TEXT, meta_note TEXT
    );
    CREATE TABLE lifeos_inbox (
      inbox_id TEXT PRIMARY KEY, content TEXT, source_platform TEXT, client_created_at TEXT,
      received_at TEXT, status TEXT, idempotency_key TEXT UNIQUE, content_hash TEXT, raw_state TEXT,
      record_kind TEXT, record_date TEXT
    );
    CREATE TABLE chat_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT, content TEXT, model_used TEXT,
      provider TEXT, elapsed_ms INTEGER, is_archived INTEGER DEFAULT 0, session_id TEXT, msg_key TEXT
    );
    CREATE TABLE doc_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT, old_text TEXT, new_text TEXT, edited_at TEXT
    );
    CREATE TABLE fact_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT, subject TEXT, predicate TEXT, value TEXT NOT NULL,
      occurred_at TEXT, recorded_at TEXT, doc_id TEXT, evidence TEXT,
      source TEXT NOT NULL DEFAULT 'human_confirmed', created_at TEXT NOT NULL
    );
  `);
  return DB;
}

test("记一句：inbox 与 documents 同时落，重复提交不造第二篇", async () => {
  const DB = schema();
  const env = makeEnv(DB);
  const rec = await recordUtterance(env, { content: "今天把车定了", source: "test", operationId: "test-op-1" });
  assert.equal(rec.ok, true);
  assert.ok(rec.doc_id, "必须同时生成可检索文档");
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM lifeos_inbox").get().n, 1);
  const doc = DB.prepare("SELECT title, category, canonical, quality_state, content FROM documents").get();
  assert.equal(doc.category, "日常记录");
  assert.equal(doc.canonical, 1);
  assert.equal(doc.quality_state, "verified");
  assert.match(doc.content, /今天把车定了/);

  const again = await recordUtterance(env, { content: "今天把车定了", source: "test", operationId: "test-op-1" });
  assert.equal(again.duplicate, true);
  assert.equal(again.doc_id, rec.doc_id);
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM documents").get().n, 1);
});

test("今天一行：有今天的记录就说今天记了几条", async () => {
  const DB = schema();
  const env = makeEnv(DB);
  await recordUtterance(env, { content: "今天把车定了", source: "test", operationId: "test-op-2" });
  const t = await todayLine(env);
  assert.equal(t.ok, true);
  assert.match(t.line, /今天 · 1 条/);
  assert.equal(t.counts.today, 1);
  assert.equal(t.items.length, 1, "今天一行要把当天的记录都带出来");
});

test("今天一行：没有记录时给一个可执行的下一步", async () => {
  const DB = schema();
  const env = makeEnv(DB);
  const t = await todayLine(env);
  assert.equal(t.ok, true);
  assert.match(t.line, /今天还没有记录/);
});

test("点“记住”才进 fact_index；重复点不造第二条", async () => {
  const DB = schema();
  const env = makeEnv(DB);
  const rec = await recordUtterance(env, { content: "今天把车定了", source: "test", operationId: "test-op-3" });
  const f1 = await factFromRecord(env, { doc_id: rec.doc_id, text: "今天把车定了" });
  assert.equal(f1.ok, true);
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM fact_index").get().n, 1);
  const f2 = await factFromRecord(env, { doc_id: rec.doc_id, text: "今天把车定了" });
  assert.equal(f2.duplicate, true);
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM fact_index").get().n, 1);
});

test("日常记录可改：保留 doc_id、写更正留痕；可删：软删除并退出今天", async () => {
  const DB = schema();
  const env = makeEnv(DB);
  const rec = await recordUtterance(env, { content: "今天花 268", source: "test", operationId: "test-op-4" });
  const up = await dailyUpdate(env, { doc_id: rec.doc_id, text: "今天花 286，记错了" });
  assert.equal(up.ok, true);
  const row = DB.prepare("SELECT title, content, deleted_at FROM documents WHERE doc_id=?").get(rec.doc_id);
  assert.match(row.content, /今天花 286，记错了/);
  assert.equal(DB.prepare("SELECT COUNT(*) n FROM doc_corrections WHERE doc_id=?").get(rec.doc_id).n, 1);
  const del = await dailyDelete(env, { doc_id: rec.doc_id });
  assert.equal(del.ok, true);
  assert.ok(DB.prepare("SELECT deleted_at FROM documents WHERE doc_id=?").get(rec.doc_id).deleted_at);
  const t = await todayLine(env);
  assert.match(t.line, /今天还没有记录/);
});
