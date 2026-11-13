// V5.1 §2.3 · 确认机制真实可用的回归测试（确认 / 拒绝 / 修改后确认 / 幂等 / 审计）
import { test } from "node:test";
import assert from "node:assert/strict";
import { createMobileReview } from "../src/mobile-review.js";
import { fakeDb, fakeKv, jsonOut, errOut } from "./fake-store.mjs";

function makeEnv(state) {
  const rules = [
    {
      // 待确认列表
      sql: /FROM lifeos_inbox WHERE needs_user_action=1/,
      all: () => state.inbox
    },
    {
      // 开放冲突
      sql: /FROM lifeos_conflict WHERE resolution_status='open'/,
      all: () => state.conflicts || []
    },
    {
      sql: /SELECT conflict_key.*FROM lifeos_conflict WHERE conflict_key=/,
      first: (sql, b) => (state.conflicts || []).find((c) => c.conflict_key === b[0]) || null
    },
    {
      sql: /FROM lifeos_inbox WHERE inbox_id=/,
      first: (sql, b) => state.inbox.find((x) => x.inbox_id === b[0]) || null
    },
    {
      sql: /FROM lifeos_event WHERE event_id=/,
      first: (sql, b) => (state.events || []).find((e) => e.event_id === b[0]) || null
    },
    {
      // 新事件 ID 探测：返回 null 表示候选 ID 可用
      sql: /SELECT event_id FROM lifeos_event WHERE event_id=/,
      first: () => null
    },
    { sql: /COUNT\(\*\).*FROM lifeos_event/, first: () => ({ n: (state.events || []).length }) },
    { sql: /INSERT INTO lifeos_action_log/, all: () => [] },
    { sql: /FROM lifeos_action_log/, all: () => state.logs || [] }
  ];
  const db = fakeDb(rules);
  return { DB: db, KV: fakeKv(), db };
}

function deps() {
  return {
    json: jsonOut,
    err: errOut,
    callTool: async () => ({ ok: true, data: {} }),
    inboxNow: () => "2026-11-02T00:00:00Z",
    mobileRateLimit: async () => ({ allowed: true })
  };
}

const DRAFT = {
  event_id: "EVT-CLOUD-000099", title: "AI 起的标题", date: null, date_precision: "unknown",
  life_stage: null, category: null, notes: "AI 摘要", status: "draft", review_status: "pending",
  provenance: "云端整理（AI）", source_ref: "INBOX:INB-TEST-1"
};
const INBOX = {
  inbox_id: "INB-TEST-1", content: "今天去看了牙医，明天要复诊", source_platform: "iPhone/PWA",
  received_at: "2026-11-02T00:00:00Z", status: "awaiting_user", needs_user_action: 1, user_action: null,
  linked_entity_type: "event", linked_entity_id: "EVT-CLOUD-000099",
  clean_json: JSON.stringify({ kind: "event", confidence: "high", needs_review: false, event: { title: "看牙医" } })
};

function req(body) {
  return { text: async () => JSON.stringify(body), json: async () => body, headers: new Headers({ authorization: "Bearer test-key-1234567890" }) };
}

test("队列只收需要定夺的项，原话不在里面", async () => {
  const env = makeEnv({ inbox: [INBOX], events: [DRAFT] });
  const review = createMobileReview(deps());
  const res = await review.list(env, new URL("https://m/api/review/list").searchParams ? new URL("https://m/api/review/list") : null);
  const d = await res.json();
  assert.equal(d.ok, true);
  assert.equal(d.items.length, 1);
  assert.equal(d.items[0].item_type, "draft_event");
  assert.equal(d.items[0].raw_text, INBOX.content);
  assert.match(d.note, /原话不在这里出现/);
});

test("确认：草稿事件真的改成 confirmed，并写入操作日志", async () => {
  const env = makeEnv({ inbox: [INBOX], events: [DRAFT] });
  const review = createMobileReview(deps());
  const res = await review.decide(req({ item_key: "inb:INB-TEST-1", action: "confirm" }), env);
  const d = await res.json();
  assert.equal(d.ok, true);
  assert.equal(d.applied_to, "EVT-CLOUD-000099");
  const sqls = env.db.writes.map((w) => String(w.sql));
  assert.ok(sqls.some((s) => /UPDATE lifeos_event SET status=/.test(s)), "应更新事件状态");
  assert.ok(sqls.some((s) => /UPDATE lifeos_inbox SET needs_user_action=0/.test(s)), "应清除待确认标记");
  assert.ok(sqls.some((s) => /INSERT INTO lifeos_action_log/.test(s)), "应留操作日志");
  const upd = env.db.writes.find((w) => /UPDATE lifeos_event/.test(String(w.sql)));
  assert.match(String(upd.sql), /status='confirmed'/, "应把草稿改成 confirmed");
  assert.match(String(upd.sql), /review_status='approved'/, "审核状态一并落地");
});

test("拒绝：草稿标记 rejected，但原话保留", async () => {
  const env = makeEnv({ inbox: [INBOX], events: [DRAFT] });
  const review = createMobileReview(deps());
  const d = await (await review.decide(req({ item_key: "inb:INB-TEST-1", action: "reject", note: "标题不对" }), env)).json();
  assert.equal(d.ok, true);
  assert.equal(d.raw_kept, true);
  const upd = env.db.writes.find((w) => /UPDATE lifeos_event/.test(String(w.sql)));
  assert.match(String(upd.sql), /status='rejected'/, "拒绝只改状态，不删除记录");
  assert.ok(upd.binds.some((b) => /本人拒绝/.test(String(b))), "状态说明要写清是谁的决定");
});

test("修改后确认：只接受白名单字段，非法日期被拒", async () => {
  const env = makeEnv({ inbox: [INBOX], events: [DRAFT] });
  const review = createMobileReview(deps());
  const bad = await (await review.decide(req({ item_key: "inb:INB-TEST-1", action: "revise_confirm", patch: { date: "上周三" } }), env)).json();
  assert.equal(bad.error, "invalid_date");
  const good = await (await review.decide(req({
    item_key: "inb:INB-TEST-1", action: "revise_confirm", patch: { title: "去看牙医", date: "2026-11-01", notes: "复诊安排" }
  }), env)).json();
  assert.equal(good.ok, true);
  assert.deepEqual(good.changed, { title: "去看牙医", date: "2026-11-01", notes: "复诊安排" });
  const upd = env.db.writes.find((w) => /UPDATE lifeos_event SET/.test(String(w.sql)));
  assert.doesNotMatch(upd.sql, /DROP|DELETE/i, "不允许拼出破坏性语句");
});

test("未知动作与未知 item_key 明确拒绝", async () => {
  const env = makeEnv({ inbox: [INBOX], events: [DRAFT] });
  const review = createMobileReview(deps());
  const r1 = await review.decide(req({ item_key: "inb:INB-TEST-1", action: "approve_all" }), env);
  assert.equal(r1.status, 400);
  assert.equal((await r1.json()).error, "unknown_action");
  const d = await (await review.decide(req({ item_key: "zzz:1", action: "confirm" }), env)).json();
  assert.equal(d.error, "unknown_item_key");
  assert.equal(env.db.writes.filter((w) => /UPDATE lifeos_event/.test(w.sql)).length, 0, "被拒的动作不能留下写入");
});

test("冲突处理：保留两版，系统不自行裁定", async () => {
  const state = {
    inbox: [],
    conflicts: [{
      conflict_key: "event:EVT-1:1", entity_type: "event", entity_id: "EVT-1", seq: 1,
      previous_claim: "1995-07-16", current_claim: "1995-08-11", correction_source: "本人", resolution_status: "open", note: ""
    }],
    events: [{ event_id: "EVT-1", date: "1995-07-16", title: "出生" }]
  };
  const env = makeEnv(state);
  const review = createMobileReview(deps());
  const d = await (await review.decide(req({ item_key: "cf:event:EVT-1:1", action: "confirm", apply_to_entity: true }), env)).json();
  assert.equal(d.ok, true);
  assert.equal(d.chosen, "current");
  assert.deepEqual(d.entity_updated, { event_id: "EVT-1", from: "1995-07-16", to: "1995-08-11" });
  const upCf = env.db.writes.find((w) => /UPDATE lifeos_conflict/.test(w.sql));
  assert.ok(upCf, "冲突记录应被更新");
  assert.equal(upCf.binds[0], "event:EVT-1:1");
  assert.match(upCf.binds[1], /以当前版本为准/, "备注应记录本人选择");
  assert.ok(env.db.writes.some((w) => /INSERT INTO lifeos_action_log/.test(w.sql)), "两版都保留但也留下定夺日志");
});

test("非日期的冲突记载不会写回实体字段", async () => {
  const env = makeEnv({
    inbox: [],
    conflicts: [{
      conflict_key: "event:EVT-2:1", entity_type: "event", entity_id: "EVT-2", seq: 1,
      previous_claim: "AI 判断家里穷", current_claim: "收入中上但极度节俭", resolution_status: "open", note: ""
    }],
    events: [{ event_id: "EVT-2", date: null, title: "家庭消费观" }]
  });
  const review = createMobileReview(deps());
  const d = await (await review.decide(req({ item_key: "cf:event:EVT-2:1", action: "confirm", apply_to_entity: true }), env)).json();
  assert.ok(d.entity_updated.skipped, "不可校验的记载不应被硬塞进字段");
});
