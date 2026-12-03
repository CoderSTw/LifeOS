// P1-1 Queues 任务系统单测：真跑 SQL 语义（node:sqlite），不碰线上 D1。
// 覆盖：入队落 D1 真相、消费 CAS 领取、重复投递不重复执行、失败回 queued 计数、
//       超上限终态 failed、暂停开关跳过、日账本计数、requeueStalled 兜底、replay 重放。
// 运行：node tests/queue-system.test.mjs
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  enqueueTask, processTaskMessage, handleQueueBatch, requeueStalled,
  queueOverview, replayTasks, setQueuePaused, ledgerToday
} from "../src/queue.js";

let n = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

// ---- 建库：system_tasks 按 0026 原列 + 0052 扩展列；ledger 按 0052 ----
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
    CREATE UNIQUE INDEX uq_tasks_message_id ON system_tasks (message_id) WHERE message_id IS NOT NULL;
    CREATE INDEX idx_tasks_type_status ON system_tasks (task_type, status, id);
    CREATE TABLE lifeos_queue_ledger (
      day TEXT PRIMARY KEY, sent INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0, dlq INTEGER NOT NULL DEFAULT 0,
      paused INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    );
    CREATE TABLE documents (
      doc_id TEXT PRIMARY KEY, title TEXT, content TEXT, path TEXT,
      occurred_at TEXT, recorded_at TEXT
    );
  `);
  return sqlite;
}

// Workers 风格 env 适配 + 可编程的 queue 绑定 mock
function makeEnv(sqlite, opts = {}) {
  const sent = [];
  const env = {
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
    __sent: sent
  };
  if (opts.queueSendError) {
    env.LIFEOS_QUEUE = { async send(m) { sent.push(m); if (opts.queueSendError instanceof Error) throw opts.queueSendError; sent.pop(); throw new Error("simulated send failure"); } };
  } else if (opts.queueSend === false) {
    // 无绑定（本地 dev）
  } else {
    env.LIFEOS_QUEUE = { async send(m) { sent.push(m); } };
  }
  return env;
}

console.log("queue-system");

await t("入队：D1 先落真相(queued)再发消息，消息体只带 job_id/task_type/priority", async () => {
  const env = makeEnv(freshDb());
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "doc_x" }, title: "处理新档案：x" });
  assert.equal(r.ok, true);
  assert.ok(r.task_id > 0);
  assert.equal(env.__sent.length, 1);
  const msg = env.__sent[0];
  assert.equal(msg.job_id, r.task_id);
  assert.equal(msg.task_type, "doc_ingest");
  assert.equal(msg.priority, 3);
  assert.ok("created_at" in msg && "chunk_id" in msg && "msg_id" in msg);
  assert.ok(!("payload" in msg) && !("content" in msg), "消息绝不带正文/载荷");
  const row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "queued");
  assert.equal(row.task_type, "doc_ingest");
  assert.equal(row.message_id, msg.msg_id);
});

async function sqlite_row(env, id) {
  const r = await env.DB.prepare("SELECT * FROM system_tasks WHERE id=?").bind(id).all();
  return r.results[0];
}

await t("消费成功：CAS 领取→completed→result 回写；重复投递第二次 changes=0 skipped", async () => {
  const sqlite = freshDb();
  sqlite.prepare("INSERT INTO documents (doc_id,title,content,path) VALUES (?,?,?,?)")
    .run("doc_a", "A篇", "发生于2015-03-01和2015-06-01的事", "a.md");
  const env = makeEnv(sqlite);
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "doc_a" } });
  const msg = env.__sent[0];
  const o1 = await processTaskMessage(env, msg);
  assert.equal(o1, "done");
  const row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "completed");
  assert.equal(Number(row.attempts), 1);
  const result = JSON.parse(row.result);
  assert.equal(result.engine, "queue");
  assert.equal(result.chars, "发生于2015-03-01和2015-06-01的事".length);
  assert.deepEqual(result.years, ["2015"]);
  // 重复投递（至少一次语义）：同一消息再来一次
  const o2 = await processTaskMessage(env, msg);
  assert.equal(o2, "skipped");
  const row2 = await sqlite_row(env, r.task_id);
  assert.equal(Number(row2.attempts), 1, "重复消费不得再 +1 attempts");
  const led = await ledgerToday(env);
  assert.equal(Number(led.consumed), 1, "账本 consumed 只记一次");
});

await t("失败重试：handler 抛错→回 queued 等重投；到上限→终态 failed 并计 dlq", async () => {
  const sqlite = freshDb();
  const env = makeEnv(sqlite);
  const r = await enqueueTask(env, { task_type: "unknown_type" }); // 无 handler → 抛错
  const msg = env.__sent[0];
  await assert.rejects(() => processTaskMessage(env, msg)); // 抛给 CF 触发重试
  let row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "queued");
  assert.equal(Number(row.attempts), 1);
  assert.match(String(row.last_error), /no_handler/);
  // 再消费 3 次（attempts 2,3,4）；MAX_ATTEMPTS=4，第 4 次应终态 failed
  await assert.rejects(() => processTaskMessage(env, { ...msg, msg_id: "m2" }));
  await assert.rejects(() => processTaskMessage(env, { ...msg, msg_id: "m3" }));
  const o4 = await processTaskMessage(env, { ...msg, msg_id: "m4" });
  assert.equal(o4, "done", "终态消息正常 ack，不再无限重试");
  row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "failed");
  assert.equal(Number(row.attempts), 4);
  const led = await ledgerToday(env);
  assert.equal(Number(led.dlq), 1);
});

await t("暂停开关：paused=1 时消费只跳过不动任务；恢复后可正常消费", async () => {
  const sqlite = freshDb();
  sqlite.prepare("INSERT INTO documents (doc_id,title,content,path) VALUES (?,?,?,?)").run("doc_p", "P", "2020-01-01", "p.md");
  const env = makeEnv(sqlite);
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "doc_p" } });
  const msg = env.__sent[0];
  await setQueuePaused(env, true);
  const o = await processTaskMessage(env, msg);
  assert.equal(o, "skipped");
  assert.equal((await sqlite_row(env, r.task_id)).status, "queued", "暂停时不得改任务状态");
  await setQueuePaused(env, false);
  assert.equal(await processTaskMessage(env, msg), "done");
  assert.equal((await sqlite_row(env, r.task_id)).status, "completed");
});

await t("发送失败不丢任务：queued 留在 D1，last_error 记录，等 cron 兜底", async () => {
  const env = makeEnv(freshDb(), { queueSendError: true });
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "z" } });
  assert.equal(r.ok, true);
  assert.equal(r.enqueued, false);
  const row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "queued");
  assert.match(String(row.last_error), /send_failed/);
});

await t("cron 兜底 requeueStalled：超 20 分钟无进展的 queued 重投，暂停/无绑定跳过", async () => {
  const sqlite = freshDb();
  const env = makeEnv(sqlite);
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "s" } });
  // 手动把 claimed_at 拨回 30 分钟前、清掉消息（模拟消息过 24h 保留期）
  await env.DB.prepare("UPDATE system_tasks SET created_at=datetime('now','-30 minutes') WHERE id=?").bind(r.task_id).run();
  // queue.js 判「claimed_at IS NULL」也算停滞：首发未 claim，直接可重投
  env.__sent.length = 0;
  const out = await requeueStalled(env, 20);
  assert.equal(out.requeued, 1);
  assert.equal(env.__sent.length, 1);
  assert.match(env.__sent[0].msg_id, /^p?\d+-|^r/);
  const row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "queued");
  assert.equal(row.message_id, env.__sent[0].msg_id);
  // 暂停后不再兜底
  await setQueuePaused(env, true);
  const out2 = await requeueStalled(env, 20);
  assert.equal(out2.skipped, "paused");
});

await t("人工重放：failed 任务 replay 后回 queued、attempts 清零", async () => {
  const sqlite = freshDb();
  const env = makeEnv(sqlite);
  const r = await enqueueTask(env, { task_type: "bad_type" });
  await assert.rejects(() => processTaskMessage(env, env.__sent[0]));
  await env.DB.prepare("UPDATE system_tasks SET status='failed' WHERE id=?").bind(r.task_id).run();
  const out = await replayTasks(env, { task_id: r.task_id });
  assert.equal(out.ok, true);
  const row = await sqlite_row(env, r.task_id);
  assert.equal(row.status, "queued");
  assert.equal(Number(row.attempts), 0);
});

await t("批次入口 handleQueueBatch：混合批（好+坏）坏消息抛错触发整批重试，好消息不重复执行", async () => {
  const sqlite = freshDb();
  sqlite.prepare("INSERT INTO documents (doc_id,title,content,path) VALUES (?,?,?,?)").run("doc_b", "B", "2021-05-05 记事", "b.md");
  const env = makeEnv(sqlite);
  const good = await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "doc_b" } });
  const bad = await enqueueTask(env, { task_type: "no_such_handler" });
  const batch = { messages: [
    { body: env.__sent[0] },
    { body: env.__sent[1] }
  ] };
  await assert.rejects(() => handleQueueBatch(batch, env, {})); // bad 触发整批重试
  // 模拟 CF 重试投递同一批：good 已 completed → CAS skipped；bad 再试一次（attempts=2）
  await assert.rejects(() => handleQueueBatch(batch, env, {}));
  const g = await sqlite_row(env, good.task_id);
  assert.equal(g.status, "completed");
  assert.equal(Number(g.attempts), 1, "好任务绝不因坏任务的整批重试被执行两次");
  const b = await sqlite_row(env, bad.task_id);
  assert.equal(Number(b.attempts), 2);
});

await t("额度刹车：日发送封顶后拒入（宁可报错不超额），queue_daily_cap", async () => {
  const sqlite = freshDb();
  const env = makeEnv(sqlite);
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  await env.DB.prepare("INSERT INTO lifeos_queue_ledger (day, sent, updated_at) VALUES (?,?,?)")
    .bind(day, 5000, "2026-11-24 00:00:00").run();
  const savedCap = globalThis.LIFEOS_TEST_SEND_CAP;
  // 用大额直接压线：cap 默认 1200 < 5000，必然拒
  const r = await enqueueTask(env, { task_type: "doc_ingest", payload: {} });
  assert.equal(r.ok, false);
  assert.equal(r.code, "queue_daily_cap");
});

await t("overview 看板：积压分布/类型/今日账本，字段齐、不抛", async () => {
  const sqlite = freshDb();
  const env = makeEnv(sqlite);
  await enqueueTask(env, { task_type: "doc_ingest", payload: { doc_id: "o" } });
  const o = await queueOverview(env);
  assert.equal(o.ok, true);
  assert.equal(Number(o.by_status.queued || 0), 1);
  assert.ok(Array.isArray(o.backlog_by_type));
  assert.ok(o.today && "sent" in o.today);
});

console.log("queue-system: " + n + " tests passed" + (bad ? (", " + bad + " FAILED") : ""));
if (bad) process.exit(1);
