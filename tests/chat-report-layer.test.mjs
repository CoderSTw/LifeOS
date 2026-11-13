// 分层召回：聊天衍生报告常态不进 RAG 候选池，只在升档时才可见。
// 用 node:sqlite 真跑 SQL 语义，不碰线上 D1（省额度）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { CHAT_REPORT_SQL, RAW_STREAM_SQL } from "../src/lifeos-kit.js";

const DB = new DatabaseSync(":memory:");
DB.exec(`CREATE TABLE documents (
  doc_id TEXT PRIMARY KEY, title TEXT, path TEXT, category TEXT,
  content TEXT, updated TEXT DEFAULT '2026-11-01', deleted_at TEXT,
  canonical INTEGER NOT NULL DEFAULT 1,
  quality_state TEXT NOT NULL DEFAULT 'verified'
)`);
const seed = [
  ["d1", "团团_分析报告.md", "C:/x/微信/团团/团团_分析报告.md", "微信", "团团的身份与关系。"],
  ["d2", "总时间线_全量版_v2.md", "C:/x/时间线/总时间线_全量版_v2.md", "时间线", "团团 2025 年的时间线。"],
  ["d3", "庄_多维报告_重大事件时间线_20261106.md", "C:/x/reports/发布/庄/庄_多维报告_重大事件时间线_20261106.md", "微信", "团团相关重大事件。"],
  ["d4", "团团_多维报告_情绪冲突_20261109.md", "C:/x/reports/发布/团团/团团_多维报告_情绪冲突_20261109.md", "微信", "团团吵架的原话条目。"],
  ["d5", "团团_多维报告_工作日程_20261106.md", "C:/x/reports/发布/团团/团团_多维报告_工作日程_20261106.md", "微信", "团团工作日程条目。"],
  ["d6", "团团_清洗版_part09.md", "C:/x/微信/团团/团团_清洗版_part09.md", "微信", "团团的一条逐条聊天流水。"]
];
const ins = DB.prepare("INSERT INTO documents (doc_id, title, path, category, content) VALUES (?,?,?,?,?)");
for (const r of seed) ins.run(...r);

// 与 queryDocsOnce 的常态 SQL 同形：排除 system_status、流水层、聊天报告层
function search(excludeChatReports) {
  const sql = "SELECT doc_id, title FROM documents " +
    "WHERE COALESCE(deleted_at,'')='' AND category != 'system_status' " +
    "AND NOT " + RAW_STREAM_SQL + " " +
    (excludeChatReports ? "AND NOT " + CHAT_REPORT_SQL + " " : "") +
    "AND (content LIKE '%团团%' OR title LIKE '%团团%') " +
    "ORDER BY updated DESC LIMIT 24";
  return DB.prepare(sql).all().map((r) => r.doc_id);
}

test("常态：提纯层与时间线报告可见，维度条目表全部排除", () => {
  const ids = search(true);
  assert.ok(ids.includes("d1"), "提纯层分析报告要命中");
  assert.ok(ids.includes("d2"), "总时间线要命中");
  assert.ok(ids.includes("d3"), "重大事件时间线是结论层，始终保留");
  assert.ok(!ids.includes("d4"), "20261109 维度报告常态排除");
  assert.ok(!ids.includes("d5"), "20261106 维度报告常态排除");
  assert.ok(!ids.includes("d6"), "逐条聊天流水仍被排除");
});

test("升档：放开排除后维度报告可见，流水层依然排除", () => {
  const ids = search(false);
  assert.ok(ids.includes("d4") && ids.includes("d5"), "升档时维度报告要能召回");
  assert.ok(!ids.includes("d6"), "升档不等于放开逐条流水");
});

test("主链路确实挂了排除与升档两处，且升档限 3 篇", () => {
  const src = fs.readFileSync("src/index.js", "utf8");
  assert.match(src, /CHAT_REPORT_SQL/, "queryDocsOnce 没引用分层条件");
  assert.match(src, /includeChatReports/, "没有升档开关");
  assert.match(src, /chatReportCap/, "升档没限制报告篇数（会费模型上下文 token）");
  assert.match(src, /curated\+chat_reports|TIER\.CURATED_CHAT_REPORTS/, "升档没标来源层级");
});
