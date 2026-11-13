// 2026-11-06 回归：连点「上一条不对」不再生成 #92/#93/#94 那样一字不差的重复卡。
// 旧版 action==='report' 直接 INSERT，既不去重也绕过 CARD_DAILY_LIMIT。
import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmDecide } from "../src/lifeos-kit.js";
import { fakeDb } from "./fake-store.mjs";

function makeEnv(rows = [], pending = 0) {
  const rules = [
    {
      sql: /SELECT id FROM confirm_cards WHERE kind='user_report'/,
      first: (sql, b) => rows.find((r) => r.original_text === b[0] && r.ai_claim === b[1]) || null
    },
    {
      sql: /SELECT COUNT\(\*\) AS n FROM confirm_cards WHERE status='pending'/,
      first: () => ({ n: pending })
    },
    {
      sql: /ORDER BY created_at ASC/,
      first: () => (rows.length ? { id: rows[0].id } : { id: 1 })
    }
  ];
  const db = fakeDb(rules);
  return { DB: db, KV: null, db };
}

const Q = "我的生日是哪天";
const A = "LifeOS你生于 1995-08-11（公历）";
const inserts = (env) => env.db.writes.filter((w) => /INSERT INTO confirm_cards/.test(w.sql));

test("首次报「不对」正常入库，原话与回答都写对", async () => {
  const env = makeEnv([], 0);
  const r = await confirmDecide(env, { action: "report", content: Q, claim: A });
  assert.equal(r.reported, true);
  assert.equal(inserts(env).length, 1);
  assert.equal(inserts(env)[0].binds[0], Q);
  assert.equal(inserts(env)[0].binds[1], A);
});

test("同一问句 + 同一回答只留一张，不再插第二张", async () => {
  const env = makeEnv([{ id: 92, original_text: Q, ai_claim: A }], 1);
  const r = await confirmDecide(env, { action: "report", content: Q, claim: A });
  assert.equal(r.reported, false);
  assert.equal(r.reason, "duplicate_pending");
  assert.equal(r.id, 92);
  assert.equal(inserts(env).length, 0);
});

test("回答变了就允许再报一次（去重按内容，不按问句一刀切）", async () => {
  const env = makeEnv([{ id: 92, original_text: Q, ai_claim: A }], 1);
  const r = await confirmDecide(env, { action: "report", content: Q, claim: "改过的回答" });
  assert.equal(r.reported, true);
  assert.equal(inserts(env).length, 1);
  assert.equal(inserts(env)[0].binds[1], "改过的回答");
});

test("池子满了先收起最旧的一张，再收新反馈（不删数据）", async () => {
  const env = makeEnv([{ id: 80, original_text: Q, ai_claim: A }], 10);
  await confirmDecide(env, { action: "report", content: "另一句问话", claim: "另一条回答" });
  const shelf = env.db.writes.filter((w) => /status='shelved'/.test(w.sql));
  assert.equal(shelf.length, 1);
  assert.equal(shelf[0].binds[1], 80);
  assert.equal(inserts(env).length, 1);
});

test("没给原话就拒掉", async () => {
  const env = makeEnv([], 0);
  const res = await confirmDecide(env, { action: "report", content: "   ", claim: A });
  assert.ok(res instanceof Response);
  assert.equal((await res.json()).error, "content_required");
  assert.equal(inserts(env).length, 0);
});
