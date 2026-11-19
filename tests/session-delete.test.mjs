// 会话删除回归：删除后不能"又出现"。
// 根因链：删除只删 D1 没清本地 localStorage + 定时器竞态把旧消息用新 id 写回。
// 这里验证两道防线：后端 KV 墓碑挡住迟到写入；前端源码含清本地/封禁逻辑。
import assert from "node:assert/strict";
import { MOBILE_HTML } from "../src/mobile-page.js";
import { sessionSave, sessionSaveAnswer, markSessionDeleted } from "../src/v3-pipeline.js";

// 最小 D1/KV mock：只实现 sessionSave / sessionSaveAnswer / markSessionDeleted 用到的接口。
function makeEnv() {
  const rows = [];
  const kv = Object.create(null);
  const env = {
    DB: {
      prepare() {
        return {
          bind(...args) {
            return {
              async run() {
                rows.push({ sql: "run", args });
                return { meta: { changes: 1 } };
              },
              async all() { return { results: [] }; },
              async first() { return null; }
            };
          }
        };
      },
      async batch(statements) {
        for (const _ of statements) rows.push({ sql: "batch" });
        return statements.map(() => ({ meta: { changes: 1 } }));
      }
    },
    KV: {
      async put(k, v, opt) { kv[k] = { v, opt }; },
      async get(k) { return kv[k] ? kv[k].v : null; }
    },
    _rows: rows,
    _kv: kv
  };
  return env;
}

let n = 0;
const cases = [];
const t = (name, fn) => cases.push([name, fn]);

t("删除前：sessionSave 正常写入 D1", async () => {
  const env = makeEnv();
  const r = await sessionSave(env, { session_id: "S-delete-test", messages: [{ r: "u", t: "测试问题" }] });
  assert.equal(r.ok, true);
  assert.equal(r.saved, 1);
  assert.equal(env._rows.length, 1);
});

t("立墓碑后：sessionSave 被挡住，不再写 D1", async () => {
  const env = makeEnv();
  await markSessionDeleted(env, "S-delete-test");
  const r = await sessionSave(env, { session_id: "S-delete-test", messages: [{ r: "u", t: "测试问题" }] });
  assert.equal(r.ok, true);
  assert.equal(r.saved, 0);
  assert.equal(r.deleted, true);
  assert.equal(env._rows.length, 0, "墓碑期内不应有任何 INSERT");
});

t("立墓碑后：后端流式回答落库(sessionSaveAnswer)也被挡住", async () => {
  const env = makeEnv();
  await markSessionDeleted(env, "S-delete-test");
  const r = await sessionSaveAnswer(env, "S-delete-test", "迟到的回答");
  assert.equal(r.ok, true);
  assert.equal(r.saved, 0);
  assert.equal(r.deleted, true);
  assert.equal(env._rows.length, 0, "迟到的 assistant 不能复活已删会话");
});

t("墓碑对不同会话无效：别的会话仍能正常写", async () => {
  const env = makeEnv();
  await markSessionDeleted(env, "S-delete-test");
  const r = await sessionSave(env, { session_id: "S-other", messages: [{ r: "u", t: "别的问题" }] });
  assert.equal(r.saved, 1);
  assert.equal(env._rows.length, 1);
});

t("前端：renderConversation 空分支写空盘（刷新不再读回旧聊天）", () => {
  assert.match(MOBILE_HTML, /saveChat\(\);\s*\/\/ 必须写空盘/, "清空对话时必须显式写空 localStorage");
});

t("前端：上传路径检查 deletedSids，封住删除竞态", () => {
  assert.match(MOBILE_HTML, /deletedSids\[sidAtPush\]/, "pushSession 定时器需跳过已删会话");
  assert.match(MOBILE_HTML, /deletedSids\[s\]/, "pushSessionNow 需跳过已删会话");
  assert.match(MOBILE_HTML, /deletedSids\[id\] = 1/, "删除开始时要立即封禁该会话");
});

t("前端：删除成功后显式清空本地聊天", () => {
  assert.match(MOBILE_HTML, /renderConversation\(\[\]\);\s*saveChat\(\);/, "删当前会话后需 renderConversation([]) + saveChat 双保险");
});

const run = async () => {
  for (const [name, fn] of cases) { await fn(); n++; console.log("  ok - " + name); }
  console.log("会话删除回归：" + n + " 项通过");
};
run().catch((e) => { console.error(e); process.exit(1); });
