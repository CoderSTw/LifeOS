// 文档身份与生命周期：canonical / layer / authority / batch 的规则与检索门禁。
// 用纯函数 + node:sqlite 真跑 SQL，不碰线上 D1。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  deriveDocumentMeta, statusTitleNewer, prepareMetaForInsert, insertDocumentRow, deriveOccurredAt
} from "../src/document-meta.js";
import { contentSearch } from "../src/lifeos-kit.js";

test("两代多维报告：1106 是 canonical，1109 是 supplement", () => {
  const a = deriveDocumentMeta({
    doc_id: "a", title: "庄_多维报告_工作日程_20261106.md",
    path: "C:/x/reports/发布/庄/庄_多维报告_工作日程_20261106.md", category: "微信"
  });
  const b = deriveDocumentMeta({
    doc_id: "b", title: "庄_多维报告_工作日程_20261109.md",
    path: "C:/x/reports/发布/庄/庄_多维报告_工作日程_20261109.md", category: "微信"
  });
  assert.equal(a.layer, "derived");
  assert.equal(a.canonical, 1);
  assert.equal(a.quality_state, "verified");
  assert.equal(a.batch_id, "qwen_20261106");
  assert.equal(b.canonical, 0);
  assert.equal(b.quality_state, "supplement");
  assert.equal(b.batch_id, "code_20261109");
  assert.equal(a.logical_key, b.logical_key, "同一维度必须落在同一 logical_key");
});

test("时间线与画像：v2 canonical，v1 archived", () => {
  const v2 = deriveDocumentMeta({ doc_id: "t2", title: "总时间线_全量版_v2.md", category: "时间线", path: "x" });
  const v1 = deriveDocumentMeta({ doc_id: "t1", title: "总时间线_微信版_v1.md", category: "时间线", path: "x" });
  assert.equal(v2.canonical, 1);
  assert.equal(v1.canonical, 0);
  assert.equal(v1.quality_state, "archived");
});

test("微信清洗版是 raw，分析报告是 curated；正文都默认 canonical", () => {
  const clean = deriveDocumentMeta({ doc_id: "c", title: "庄_清洗版_part01.md", category: "微信", path: "x" });
  const report = deriveDocumentMeta({ doc_id: "r", title: "庄_分析报告.md", category: "微信", path: "x" });
  assert.equal(clean.layer, "raw");
  assert.equal(clean.authority, "L2");
  assert.equal(clean.canonical, 1);
  assert.equal(report.layer, "curated");
  assert.equal(report.authority, "L3");
  assert.equal(report.canonical, 1);
});

test("状态快照只让最新一份顶掉旧的", async () => {
  assert.equal(statusTitleNewer("SYSTEM_STATUS-20261105-125909.md", "SYSTEM_STATUS-20261105-122734.md"), true);
  assert.equal(statusTitleNewer("SYSTEM_STATUS-20261104-220452.md", "SYSTEM_STATUS-20261105-125909.md"), false);
  const env = {
    DB: {
      prepare() {
        return {
          bind() { return this; },
          async first() { return { title: "SYSTEM_STATUS-20261105-125909.md" }; }
        };
      }
    }
  };
  const older = deriveDocumentMeta({ doc_id: "o", title: "SYSTEM_STATUS-20261104-220452.md", category: "system_status", path: "x" });
  const newer = deriveDocumentMeta({ doc_id: "n", title: "SYSTEM_STATUS-20261106-090000.md", category: "system_status", path: "x" });
  assert.equal((await prepareMetaForInsert(env, older, "SYSTEM_STATUS-20261104-220452.md")).canonical, 0);
  assert.equal((await prepareMetaForInsert(env, newer, "SYSTEM_STATUS-20261106-090000.md")).canonical, 1);
});

test("检索默认排除 archived / supplement，canonical 照常返回", async () => {
  const DB = new DatabaseSync(":memory:");
  DB.exec(`CREATE TABLE documents (
    doc_id TEXT PRIMARY KEY, title TEXT, path TEXT, category TEXT,
    content TEXT, updated TEXT DEFAULT '2026-11-01', deleted_at TEXT,
    canonical INTEGER NOT NULL DEFAULT 1,
    quality_state TEXT NOT NULL DEFAULT 'verified'
  )`);
  DB.prepare("INSERT INTO documents (doc_id,title,path,category,content,canonical,quality_state) VALUES (?,?,?,?,?,?,?)")
    .run("d1", "母亲_分析报告.md", "C:/x/母亲_分析报告.md", "微信", "母亲张莉", 1, "verified");
  DB.prepare("INSERT INTO documents (doc_id,title,path,category,content,canonical,quality_state) VALUES (?,?,?,?,?,?,?)")
    .run("d2", "母亲_多维报告_20261109.md", "C:/x/母亲_多维报告_20261109.md", "微信", "母亲张莉 另一版", 0, "supplement");
  DB.prepare("INSERT INTO documents (doc_id,title,path,category,content,canonical,quality_state) VALUES (?,?,?,?,?,?,?)")
    .run("d3", "母亲_旧版.md", "C:/x/母亲_旧版.md", "微信", "母亲张莉 旧版", 0, "archived");

  const env = {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...v) { binds = v; return stmt; },
          async all() { return { results: DB.prepare(sql).all(...binds) }; },
          async first() { return DB.prepare(sql).get(...binds) || null; }
        };
        return stmt;
      }
    },
    KV: null
  };
  const r = await contentSearch(env, "母亲", { withWhere: false });
  const ids = r.rows.map((x) => x.doc_id);
  assert.deepEqual(ids, ["d1"], "只应返回 canonical；supplement 与 archived 都不进默认检索");
});

test("唯一写入门禁：同一 logical_key 插第二份 canonical 时，旧版自动归档", async () => {
  const DB = new DatabaseSync(":memory:");
  DB.exec(`CREATE TABLE documents (
    doc_id TEXT PRIMARY KEY, path TEXT NOT NULL, title TEXT, category TEXT NOT NULL,
    source TEXT, time_range TEXT, content TEXT, body_md TEXT NOT NULL DEFAULT '',
    body_bytes INTEGER NOT NULL DEFAULT 0, sha256 TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active', created TEXT NOT NULL DEFAULT '',
    updated TEXT NOT NULL DEFAULT '', created_at TEXT, updated_at TEXT, deleted_at TEXT,
    occurred_at TEXT, recorded_at TEXT,
    logical_key TEXT, layer TEXT NOT NULL DEFAULT 'raw', authority TEXT NOT NULL DEFAULT 'L3',
    canonical INTEGER NOT NULL DEFAULT 0, quality_state TEXT NOT NULL DEFAULT 'draft',
    batch_id TEXT, source_model TEXT, supersedes_doc_id TEXT, meta_note TEXT
  );
  CREATE UNIQUE INDEX idx_doc_key ON documents(logical_key) WHERE canonical=1 AND logical_key IS NOT NULL;
  `);
  const env = {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...v) { binds = v; return stmt; },
          async run() { const r = DB.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; }
        };
        return stmt;
      },
      async batch(stmts) {
        return Promise.all(stmts.map((s) => s.run()));
      }
    }
  };
  const rec = (id, title) => ({
    doc_id: id, path: "C:/x/" + title, title, category: "微信",
    content: "正文", body_md: "正文", body_bytes: 6, sha256: id + "0".repeat(64),
    created: "2026-11-10", updated: "2026-11-10",
    created_at: "2026-11-10", updated_at: "2026-11-10"
  });
  const m1 = deriveDocumentMeta({ doc_id: "v1", title: "庄_分析报告.md", category: "微信", path: "C:/x/a" });
  const m2 = deriveDocumentMeta({ doc_id: "v2", title: "庄_分析报告.md", category: "微信", path: "C:/x/b" });
  await insertDocumentRow(env, rec("v1", "庄_分析报告.md"), m1);
  await insertDocumentRow(env, rec("v2", "庄_分析报告.md"), m2);
  const rows = DB.prepare("SELECT doc_id, canonical, quality_state FROM documents ORDER BY doc_id").all();
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.doc_id === "v1").canonical, 0);
  assert.equal(rows.find((r) => r.doc_id === "v1").quality_state, "archived");
  assert.equal(rows.find((r) => r.doc_id === "v2").canonical, 1);
  assert.equal(rows.find((r) => r.doc_id === "v2").quality_state, "verified");
});

// 2026-11-22 审计回归：上传入口必须从原文自己写明的日期兜底取 occurred_at，不推算。
test("deriveOccurredAt：显式值优先", () => {
  assert.equal(deriveOccurredAt("2020-05-06", "2017-04 ~ 2026-10", "| 2019-01-01 |"), "2020-05-06");
});
test("deriveOccurredAt：time_range 完整日/年月 → 起点", () => {
  assert.equal(deriveOccurredAt(null, "2013-08-15 ~ 2026-10-15", ""), "2013-08-15");
  assert.equal(deriveOccurredAt(null, "2015-05 ~ 2025-05", ""), "2015-05-01");
});
test("deriveOccurredAt：正文首个完整日期（微信表格/账单逐笔）", () => {
  assert.equal(deriveOccurredAt(null, null, "| 日期 |\n| 2021-11-19 | 庄 | 系统 |"), "2021-11-19");
});
test("deriveOccurredAt：原文没写就 null，绝不臆造", () => {
  assert.equal(deriveOccurredAt(null, null, "没有日期的正文"), null);
});
