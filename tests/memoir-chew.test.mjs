// P0-B 回忆通读式咀嚼单测：纯函数 + 注入桩，不连库、不调真实模型。
import assert from "node:assert/strict";
import { MEMOIR_CHEW_SYSTEM, buildMemoirUser, parseMemoirItems, chewMemoirChunk } from "../src/memoir-chew.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

const CHUNK = { chunk_id: "DOC1#000", doc_id: "DOC1", title: "口述回忆录", seq: 0, char_start: 0, char_end: 200,
  body: "2015年我考入江南大学，室友叫赵鑫，他来自山东。我那年天天听周杰伦的歌。" };

function memDb(existing = {}) {
  const writes = [];
  const stmt = (sql) => ({
    bind(...xs) { writes.push({ sql, xs }); return this; },
    async run() { return { success: true }; },
    async first() {
      if (/FROM lifeos_person/.test(sql)) return existing.person || null;
      if (/FROM lifeos_event/.test(sql)) return existing.event || null;
      return null;
    },
    async all() { return { results: [] }; }
  });
  const DB = { prepare: stmt };
  return { DB, writes };
}

await t("提示词要求 quote 逐字可摘、只抽他本人、无则 []", async () => {
  assert.match(MEMOIR_CHEW_SYSTEM, /逐字找到/);
  assert.match(MEMOIR_CHEW_SYSTEM, /没有可抽的就返回 \[\]/);
});

await t("buildMemoirUser 带片出处与原文全文", async () => {
  const s = buildMemoirUser(CHUNK);
  assert.match(s, /DOC1/);
  assert.ok(s.includes("赵鑫"), "正文要送进去");
});

await t("parseMemoirItems：quote 不在原文逐字出现的条目被丢弃", async () => {
  const reply = JSON.stringify([
    { kind: "person", name: "赵鑫", relation: "室友", quote: "室友叫赵鑫" },
    { kind: "person", name: "编造的人", relation: "同学", quote: "这个人原文里根本没有这句话" }
  ]);
  const { raw, items } = parseMemoirItems(reply, CHUNK);
  assert.equal(raw, 2);
  assert.equal(items.length, 1, "只有 quote 能在原文逐字找到的才留下");
  assert.equal(items[0].name, "赵鑫");
});

await t("parseMemoirItems：代码块包裹也能解析；无数组返回空", async () => {
  const r = parseMemoirItems('```json\n[{"kind":"event","title":"考入江南大学","date":"2015","quote":"2015年我考入江南大学"}]\n```', CHUNK);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].date, "2015");
  assert.deepEqual(parseMemoirItems("不是 JSON", CHUNK), { raw: 0, items: [] });
});

await t("chewMemoirChunk：人物/事件进 pending，quote 校验后写库，chunk 标 done", async () => {
  const { DB, writes } = memDb();
  const reply = JSON.stringify([
    { kind: "person", name: "赵鑫", relation: "室友", quote: "室友叫赵鑫" },
    { kind: "event", title: "考入江南大学", date: "2015", quote: "2015年我考入江南大学", note: "本科入学" }
  ]);
  const doCall = async () => ({ ok: true, provider: "workersai-llama", text: reply });
  const shaHex = async (s) => "h" + Buffer.from(s).toString("hex").slice(0, 20);
  const st = await chewMemoirChunk({ DB }, CHUNK, { doCall, shaHex, chain: ["workersai-llama"] });
  assert.equal(st.status, "done");
  assert.equal(st.persons, 1);
  assert.equal(st.events, 1);
  const insP = writes.filter((w) => /INSERT INTO lifeos_person/.test(w.sql));
  const insE = writes.filter((w) => /INSERT INTO lifeos_event/.test(w.sql));
  assert.equal(insP.length, 1); assert.equal(insE.length, 1);
  assert.ok(insP[0].sql.includes("'pending'") && insP[0].sql.includes("'candidate'"), "人物候选 pending/candidate");
  assert.ok(insE[0].sql.includes("'draft'") && insE[0].sql.includes("'pending'"), "事件候选 draft/pending");
  assert.ok(!writes.some((w) => /pinned_facts|SET status='accepted'/.test(w.sql)), "绝不自动确认");
  const mark = writes.filter((w) => /UPDATE lifeos_memoir_chunk SET status/.test(w.sql));
  assert.equal(mark.length, 1); assert.equal(mark[0].xs[0], "done");
});

await t("chewMemoirChunk：重名条目去重、不重复写库", async () => {
  const { DB, writes } = memDb({ person: { per_id: "PER-EXIST" } });
  const reply = JSON.stringify([{ kind: "person", name: "赵鑫", relation: "室友", quote: "室友叫赵鑫" }]);
  const doCall = async () => ({ ok: true, text: reply });
  const shaHex = async (s) => "h" + Buffer.from(s).toString("hex").slice(0, 20);
  const st = await chewMemoirChunk({ DB }, CHUNK, { doCall, shaHex, chain: ["workersai-llama"] });
  assert.equal(st.dup, 1); assert.equal(st.persons, 0);
  assert.equal(writes.filter((w) => /INSERT INTO lifeos_person/.test(w.sql)).length, 0);
});

await t("chewMemoirChunk：所有模型都失败则标 skipped，不写业务表", async () => {
  const { DB, writes } = memDb();
  const doCall = async () => ({ ok: false, code: "timeout" });
  const shaHex = async (s) => "h" + s.length;
  const st = await chewMemoirChunk({ DB }, CHUNK, { doCall, shaHex, chain: ["a", "b"] });
  assert.equal(st.status, "skipped"); assert.equal(st.fail, "timeout");
  assert.ok(!writes.some((w) => /INSERT INTO lifeos_person|INSERT INTO lifeos_event/.test(w.sql)));
});

console.log("memoir-chew: " + n + " 项通过");
if (bad) { console.log("有 " + bad + " 项失败"); process.exit(1); }
