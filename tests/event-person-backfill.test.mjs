// P1-5 人物↔事件回填集成测试：真跑 SQL（node:sqlite），不碰线上 D1。
// 覆盖：source_doc 直接回填、mention 只进候选、Queue 链式续批与收尾、
//       幂等重跑、decide 转正/驳回、rollback 只删自动行、health 口径。
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { processTaskMessage, enqueueTask } from "../src/queue.js";
import { decideEventPerson, eventPersonHealth, rollbackSourceDocLinks, scanEventPersonBatch, EP_SCAN_SIZE } from "../src/event-person.js";

let n = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

function freshDb() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE system_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL, level TEXT NOT NULL DEFAULT 'green',
      title TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      payload TEXT, result TEXT, claimed_by TEXT, claimed_at TEXT, expires_at TEXT,
      task_type TEXT, priority INTEGER NOT NULL DEFAULT 3, attempts INTEGER NOT NULL DEFAULT 0,
      message_id TEXT, last_error TEXT
    );
    CREATE TABLE lifeos_queue_ledger (
      day TEXT PRIMARY KEY, sent INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0, dlq INTEGER NOT NULL DEFAULT 0,
      paused INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    );
    CREATE TABLE lifeos_person (
      per_id TEXT PRIMARY KEY, canonical_name TEXT NOT NULL, relation TEXT,
      aliases_json TEXT NOT NULL DEFAULT '[]', evidence_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active', deleted_at TEXT
    );
    CREATE TABLE lifeos_event (
      event_id TEXT PRIMARY KEY, title TEXT NOT NULL, notes TEXT,
      source_ref TEXT, date TEXT, deleted_at TEXT
    );
    CREATE TABLE lifeos_event_person (
      event_id TEXT NOT NULL, per_id TEXT NOT NULL, origin TEXT NOT NULL, role TEXT,
      confidence TEXT, source_ref TEXT, content_hash TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY (event_id, per_id)
    );
    CREATE TABLE lifeos_relation (
      rel_id TEXT PRIMARY KEY, person_id TEXT NOT NULL, person_name TEXT NOT NULL,
      other_kind TEXT NOT NULL, other_id TEXT NOT NULL, other_title TEXT,
      occurred_at TEXT, gap_days INTEGER NOT NULL DEFAULT 0, batch_id TEXT NOT NULL,
      confidence TEXT NOT NULL DEFAULT 'low', status TEXT NOT NULL DEFAULT 'pending',
      evidence_json TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE lifeos_operation (
      operation_id TEXT PRIMARY KEY, actor TEXT NOT NULL, client TEXT, action TEXT NOT NULL,
      entity_type TEXT, entity_id TEXT, status TEXT NOT NULL, result_json TEXT,
      base_version INTEGER, detail TEXT, created_at TEXT NOT NULL, updated_at TEXT
    );
  `);
  return sqlite;
}

function seed(small = true) {
  const sqlite = freshDb();
  sqlite.exec(`
    INSERT INTO lifeos_person (per_id, canonical_name, relation, aliases_json, evidence_json, status) VALUES
      ('PER-wl','王磊',NULL,'[]','[{"doc_id":"doc_wl","title":"王磊口述回忆录原话.md"}]','active'),
      ('PER-sl','束磊','室友','[]','[{"doc_id":"doc_men","title":"2013-2019原话_含男女声_原件.md"}]','active'),
      ('PER-man','男',NULL,'[]','[]','rejected'),
      ('PER-per','程豪','室友','[]','[]','candidate');
    INSERT INTO lifeos_event (event_id, title, notes, source_ref, date) VALUES
      ('EVT-001','王磊出生','我出生于1995年','doc_wl','1995-08-09'),
      ('EVT-002','入职网密科技','面试顺利就入职了','doc_wl','2017-06-01'),
      ('EVT-003','暑假贴吧认识新朋友','认识了我的第一个室友叫束磊','doc_men','2013-08-01'),
      ('EVT-004','男声回忆开始','男生先说话','doc_men','2013-01-01'),
      ('EVT-005','在六中认识程豪','认识了程豪','doc_men','2014-05-01');
  `);
  if (!small) {
    // 再造一批事件把总数推过 EP_SCAN_SIZE，验证链式续批
    const ins = sqlite.prepare("INSERT INTO lifeos_event (event_id, title, notes, source_ref, date) VALUES (?,?,?,?,?)");
    for (let i = 6; i <= EP_SCAN_SIZE + 10; i++) {
      ins.run("EVT-" + String(i).padStart(3, "0"), "普通事件" + i, "", "doc_men", "2020-01-01");
    }
  }
  return sqlite;
}

function makeEnv(sqlite) {
  const sent = [];
  return {
    __sqlite: sqlite, __sent: sent,
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...v) { binds = v; return stmt; },
          async all() { return { results: sqlite.prepare(sql).all(...binds) }; },
          async first() { return sqlite.prepare(sql).get(...binds) || null; },
          async run() { const r = sqlite.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes || 0) }, changes: Number(r.changes || 0) }; }
        };
        return stmt;
      }
    },
    KV: null,
    LIFEOS_QUEUE: { async send(m) { sent.push(m); } }
  };
}

console.log("event-person-backfill");

await t("入队消费全流程：source_doc 回填 2 行、mention 候选 1 行、通名/候选人零关联", async () => {
  const env = makeEnv(seed());
  const r = await enqueueTask(env, { task_type: "event_person_backfill", payload: { after_id: "", hop: 0 } });
  assert.equal(r.ok, true);
  const msg = env.__sent[env.__sent.length - 1];
  assert.equal(msg.task_type, "event_person_backfill");
  await processTaskMessage(env, msg);
  const rows = env.__sqlite.prepare("SELECT event_id, per_id, origin, confidence FROM lifeos_event_person ORDER BY event_id").all();
  assert.deepEqual(rows.map((x) => x.event_id), ["EVT-001", "EVT-002"]);
  assert.ok(rows.every((x) => x.origin === "source_doc" && x.confidence === "high"));
  assert.ok(rows.every((x) => x.per_id === "PER-wl"), "束磊绝不能被直接回填——他的证据文档不是主体原件");
  const cands = env.__sqlite.prepare("SELECT other_id, confidence, batch_id, person_id FROM lifeos_relation WHERE status='pending'").all();
  assert.equal(cands.length, 1, "只有束磊备注命中进候选；程豪是 candidate 人物不参与");
  assert.equal(cands[0].other_id, "EVT-003");
  assert.equal(cands[0].confidence, "low");
  assert.equal(cands[0].batch_id, "ep_backfill_v1");
});

await t("不足一批即 done：result 记录统计且不再投递续批", async () => {
  const env = makeEnv(seed());
  const r = await enqueueTask(env, { task_type: "event_person_backfill", payload: { after_id: "", hop: 0 } });
  await processTaskMessage(env, env.__sent[env.__sent.length - 1]);
  const chained = env.__sent.filter((m) => m.task_type === "event_person_backfill").length;
  assert.equal(chained, 1, "5 条 < 50，不应有第二批");
  const task = env.__sqlite.prepare("SELECT status, result FROM system_tasks WHERE id=?").get(r.task_id);
  assert.equal(task.status, "completed");
  const res = JSON.parse(task.result);
  assert.equal(res.done, true);
  assert.equal(res.direct_inserted, 2);
  assert.equal(res.candidates_new, 1);
});

await t("超过一批：handler 链式投递下一跳（after_id 续跑）", async () => {
  const env = makeEnv(seed(false));
  const r = await enqueueTask(env, { task_type: "event_person_backfill", payload: { after_id: "", hop: 0 } });
  await processTaskMessage(env, env.__sent[0]);
  const msgs = env.__sent.filter((m) => m.task_type === "event_person_backfill");
  assert.equal(msgs.length, 2, "第一批满 50 → 自动投第二跳");
  // 消息只带元数据（铁律），payload 在 D1 任务行里：第二跳的 payload 应带 after_id
  const hop2 = env.__sqlite.prepare("SELECT payload, title FROM system_tasks WHERE task_type='event_person_backfill' ORDER BY id DESC LIMIT 1").get();
  assert.match(hop2.payload, /"hop":1/);
  assert.match(hop2.payload, /"after_id":"EVT-/);
  // 第二跳消费（消费需要对应任务行存在，enqueueTask 已落库）
  await processTaskMessage(env, msgs[1]);
  const tail = env.__sqlite.prepare("SELECT status, result FROM system_tasks ORDER BY id DESC LIMIT 1").get();
  const res2 = JSON.parse(tail.result);
  assert.equal(res2.done, true, "剩余 " + res2.scanned + " 条 < 50，链收尾");
});

await t("幂等重跑：同批重放零新增（INSERT OR IGNORE + changes 统计）", async () => {
  const sqlite = seed();
  const env = makeEnv(sqlite);
  await scanEventPersonBatch(env, { afterId: "" });
  const r = await scanEventPersonBatch(env, { afterId: "" });
  assert.equal(r.direct_inserted, 0);
  assert.equal(r.direct_already, 2);
  assert.equal(r.candidates_already, 1);
  const c = env.__sqlite.prepare("SELECT COUNT(*) AS c FROM lifeos_event_person").get();
  assert.equal(c.c, 2);
});

await t("decide accept：候选转正 origin='confirmed_backfill'，候选置 confirmed", async () => {
  const env = makeEnv(seed());
  await scanEventPersonBatch(env, { afterId: "" });
  const rel = env.__sqlite.prepare("SELECT rel_id FROM lifeos_relation WHERE batch_id='ep_backfill_v1'").get();
  const r = await decideEventPerson(env, { rel_id: rel.rel_id, action: "accept" });
  assert.equal(r.ok, true);
  const link = env.__sqlite.prepare("SELECT origin, confidence FROM lifeos_event_person WHERE event_id='EVT-003'").get();
  assert.equal(link.origin, "confirmed_backfill");
  assert.equal(link.confidence, "confirmed_by_user");
  const st = env.__sqlite.prepare("SELECT status FROM lifeos_relation WHERE rel_id=?").get(rel.rel_id);
  assert.equal(st.status, "confirmed");
});

await t("decide reject：候选关闭 dismissed，绝不写 event_person", async () => {
  const env = makeEnv(seed());
  await scanEventPersonBatch(env, { afterId: "" });
  const rel = env.__sqlite.prepare("SELECT rel_id FROM lifeos_relation WHERE batch_id='ep_backfill_v1'").get();
  const r = await decideEventPerson(env, { rel_id: rel.rel_id, action: "reject" });
  assert.equal(r.ok, true);
  const c = env.__sqlite.prepare("SELECT COUNT(*) AS c FROM lifeos_event_person WHERE event_id='EVT-003'").get();
  assert.equal(c.c, 0);
  const st = env.__sqlite.prepare("SELECT status FROM lifeos_relation WHERE rel_id=?").get(rel.rel_id);
  assert.equal(st.status, "dismissed");
});

await t("rollback：只删 source_doc 自动行，人工确认行保留", async () => {
  const env = makeEnv(seed());
  await scanEventPersonBatch(env, { afterId: "" });
  const rel = env.__sqlite.prepare("SELECT rel_id FROM lifeos_relation WHERE batch_id='ep_backfill_v1'").get();
  await decideEventPerson(env, { rel_id: rel.rel_id, action: "accept" });
  const r = await rollbackSourceDocLinks(env, {});
  assert.equal(r.removed, 2);
  const rest = env.__sqlite.prepare("SELECT origin FROM lifeos_event_person").all();
  assert.deepEqual(rest.map((x) => x.origin), ["confirmed_backfill"]);
});

await t("eventPersonHealth：覆盖率与候选积压口径", async () => {
  const env = makeEnv(seed());
  await scanEventPersonBatch(env, { afterId: "" });
  const h = await eventPersonHealth(env);
  assert.equal(h.ok, true);
  assert.equal(h.events, 5);
  assert.equal(h.persons, 2, "active 只有王磊束磊");
  assert.equal(h.links, 2);
  assert.equal(h.pending_candidates, 1);
  assert.equal(h.by_person.find((x) => x.per_id === "PER-sl").events, 0, "候选未转正前人物事件数为 0");
});

console.log(`\n${n - bad}/${n} passed`);
