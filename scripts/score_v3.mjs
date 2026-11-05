// 10 项可用度自评（能自动跑的 7 项）
// 用法：node scripts/score_v3.mjs
import { readToken, authHeaders } from "./_token.mjs";
const B = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());

async function chat(content) {
  const t = Date.now();
  const r = await fetch(B + "/api/ai-chat", {
    method: "POST", headers: H, body: JSON.stringify({ content })
  });
  const o = await r.json().catch(() => ({}));
  return { ms: Date.now() - t, o };
}
async function search(q) {
  const t = Date.now();
  const r = await fetch(B + "/api/search?q=" + encodeURIComponent(q), { headers: H });
  const o = await r.json().catch(() => ({}));
  return { ms: Date.now() - t, list: (o.results || []).slice(0, 3).map((x) => x.title) };
}

const scores = [];
function rec(n, ok, why) { scores.push({ 项: n, 得分: ok ? 1 : 0, 依据: why }); }

// 1
const a = [];
for (const q of ["我叫什么", "我母亲叫什么", "我父亲叫什么"]) a.push(await chat(q));
rec("1 姓名/父母 0-token", a.every((x) => x.o.model_used === "none" && /王磊|张莉|王天云/.test(x.o.answer || "")),
  a.map((x) => (x.o.model_used || "") + ":" + (x.o.answer || "").slice(0, 18)).join(" | "));

// 2
const b = [];
for (const q of ["我哪年出生", "我住哪", "我在哪上班"]) b.push(await chat(q));
rec("2 出生/住址/单位", b.every((x) => /1995|青岛|文化宫/.test(x.o.answer || "")),
  b.map((x) => (x.o.answer || "").slice(0, 22)).join(" | "));

// 3
const c1 = await chat("我老婆叫什么");
rec("3 配偶不张冠李戴", /没有记录|未记录|添加/.test(c1.o.answer || "") || /庄谨瑜/.test(c1.o.answer || ""),
  (c1.o.answer || "").slice(0, 40));

// 4
const c2 = await chat("我是不是在青岛买的房");
rec("4 青岛买房被驳斥", /从未|没有|不是|2019|武汉/.test(c2.o.answer || ""), (c2.o.answer || "").slice(0, 46));

// 5
const s5 = [];
for (const q of ["母亲", "庄谨瑜", "金色港湾"]) s5.push(await search(q));
rec("5 搜索 top-3 相关", s5.every((x) => x.list.length >= 2),
  s5.map((x) => x.ms + "ms:" + x.list.slice(0, 2).join(",")).join(" | "));

// 8
const d = await chat("今天下班后在辽宁路买了点水果");
rec("8 说一句日记被存下", d.o.type === "record" && !!d.o.inbox_id, d.o.msg + " " + d.o.inbox_id);

// 10（接口侧：密钥仍有效 + 会话可读写）
const sid = "score-" + Date.now().toString(36);
const sv = await fetch(B + "/api/session/save", {
  method: "POST", headers: H,
  body: JSON.stringify({ session_id: sid, messages: [{ r: "u", t: "评分探针", k: "p1" }] })
}).then((r) => r.json());
const ld = await fetch(B + "/api/session/load?session_id=" + sid, { headers: H }).then((r) => r.json());
rec("10 会话可推可拉", sv.saved === 1 && ld.count === 1, "saved=" + sv.saved + " load=" + ld.count);

console.table(scores);
const got = scores.reduce((x, y) => x + y.得分, 0);
console.log(`自动可测 ${scores.length} 项得分 ${got}；另有 3 项（长文渲染 / 上传入库 / 确认卡来源）需要界面里人工核对。`);
