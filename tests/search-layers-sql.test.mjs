// 用 node:sqlite 真跑一遍生成的 SQL，验证"流水层退出检索"在**语义**上成立，
// 而不只是字符串形状对（LIKE 大小写、正/反斜杠两种 Windows 写法、NULL 处理这些只有真引擎会给答案）。
// D1 今天的读额度是满的，这类验证只能在本地做：本地跑通 SQL 语义，线上验收仍按 CORE_INDEX_PLAN §9。
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { contentSearch, contentSearchLadder } from "../src/lifeos-kit.js";

let n = 0;
async function ok(label, fn) { await fn(); n++; console.log("ok -", label); }

const DB = new DatabaseSync(":memory:");
DB.exec(`CREATE TABLE documents (
  doc_id TEXT PRIMARY KEY, title TEXT, path TEXT, category TEXT,
  content TEXT, updated TEXT DEFAULT '2026-11-01', deleted_at TEXT,
  canonical INTEGER NOT NULL DEFAULT 1,
  quality_state TEXT NOT NULL DEFAULT 'verified'
)`);
const seed = [
  ["d1", "我的回忆录clean.md", "C:/x/01_转换中/回忆录/我的回忆录clean.md", "回忆录",
    "母亲庄谨瑜在武汉长大，我父亲开搅拌罐车。"],
  ["d2", "庄_精读报告.md", "C:/x/01_转换中/微信/庄/庄_精读报告.md", "wechat_report",
    "庄谨瑜：金色港湾，声乐课，母亲。庄谨瑜 出现很多次 庄谨瑜。"],
  ["d3", "庄_清洗版_part09.md", "C:/x/01_转换中/微信/庄/庄_清洗版_part09.md", "wechat",
    "庄谨瑜 的一条聊天流水。"],
  ["d4", "支付宝_逐笔_part01.md", "C:/x/01_转换中/交易数据/逐笔/支付宝_逐笔_part01.md", "账单",
    "母亲 支付宝 转账 ZFB9007 记录 若干。"],
  ["d5", "足迹数据_清洗版.md", "C:/x/01_转换中/足迹数据/足迹数据_清洗版.md", "足迹",
    "按天聚合的足迹，与母亲无关。"],
  // 反斜杠 Windows 路径：LIKE 不认转义，判定式里必须只有一个反斜杠才命中（今天真踩过）
  ["d6", "团团_清洗版.md", "C:\\x\\01_转换中\\微信\\团团\\团团_清洗版.md", "wechat",
    "庄谨瑜 与团团的对话流水。"]
];
const ins = DB.prepare("INSERT INTO documents (doc_id, title, path, category, content) VALUES (?,?,?,?,?)");
for (const r of seed) ins.run(...r);

// 把 node:sqlite 伪装成 D1 绑定的形状
const env = {
  DB: {
    prepare(sql) {
      let binds = [];
      const stmt = {
        bind(...v) { binds = v; return stmt; },
        async all() { return { results: DB.prepare(sql).all(...binds) }; },
        async first() { const r = DB.prepare(sql).get(...binds); return r || null; },
        async run() { return { meta: { changes: DB.prepare(sql).run(...binds).changes } }; }
      };
      return stmt;
    }
  },
  KV: null
};

await ok("「庄谨瑜」：提纯层能命中，微信逐条流水被挡在外面", async () => {
  const r = await contentSearch(env, "庄谨瑜", { withWhere: false });
  const ids = r.rows.map((x) => x.doc_id);
  assert.ok(ids.includes("d1"), "回忆录要命中");
  assert.ok(ids.includes("d2"), "微信目录下的精读报告也要命中（它属于提纯层）");
  assert.ok(!ids.includes("d3"), "正斜杠微信流水必须被排除");
  assert.ok(!ids.includes("d6"), "反斜杠微信流水也必须被排除（这是刚才那个 bug 的回归）");
});

await ok("只有流水里才有的暗号：提纯层空了才自动升档把原文找回来", async () => {
  const narrow = await contentSearch(env, "ZFB9007", { withWhere: false });
  assert.equal(narrow.rows.length, 0, "提纯层里不该有这个暗号");
  const r = await contentSearchLadder(env, "ZFB9007", { minRows: 2, withWhere: false });
  assert.equal(r.tier, "curated+stream", "补扫必须发生，实际 tier=" + r.tier);
  assert.ok(r.rows.map((x) => x.doc_id).includes("d4"), "升档后要命中逐笔那条");
});

await ok("非微信的「清洗版」不受影响（足迹/健康/交易汇总照常可搜）", async () => {
  const r = await contentSearch(env, "足迹", { withWhere: false });
  assert.ok(r.rows.map((x) => x.doc_id).includes("d5"), "足迹数据_清洗版 不该被误伤");
});

await ok("环境变量能把流水放回来（一个开关退回旧行为）", async () => {
  const r = await contentSearch({ ...env, RAW_STREAM_SEARCHABLE: "1" }, "庄谨瑜", { withWhere: false });
  const ids = r.rows.map((x) => x.doc_id);
  assert.ok(ids.includes("d3") || ids.includes("d6"), "打开开关后流水层应重新参与检索");
});

console.log(`\n${n} 项通过（真实 SQL 语义）`);
