// 回归测试：回抽候选（proposals）的标题范围放宽，时间线年份扫描仍严格。
// 背景（2026-11-18 生产实测）：旧黑名单把库里剩下 217 篇未抽文档全部挡在门外
//   （清洗版 162 / 多维报告 26 / 全维度 14 / 逐笔 7 / 其余 8），proposals 整天 138 轮 scanned=0，
//   计划里的 P4「回抽 220 篇」根本无从推进。Owner 2026-11-19 拍板：放宽标题规则。
// 口径：回抽只继续挡「原始流水 / 内部索引 / 敏感标记」，已提纯的派生文档一律可抽；
//       时间线年份扫描是 group_concat 整篇正文，800KB 清洗版进去会淹掉年份信号，必须保持严格。
// 不连生产、不调模型。
import assert from "node:assert/strict";
import { TITLE_SKIP, PROPOSE_TITLE_SKIP, proposeTitleSkipSql, runDailyBatch } from "../src/daily-batch.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

// SQL 的 NOT LIKE '%x%' 就是"标题里不含 x"，这里按同一语义在 JS 里判定
const allowedBy = (list, title) => !list.some((tok) => String(title).includes(tok));

// 真实生产标题样本（2026-11-19 从 documents 表只读取出）
const SHOULD_SCAN = [
  "庄_清洗版_part04.md",
  "团团_多维报告_关系称谓_20261106.md",
  "庄_2023全维度_条目.md",
  "团团_2025全维度_补跑_条目.md",
  "Lea_分析素材.md",
  "AppleHealth_每日摘要.md"
];
const SHOULD_SKIP = [
  "微信支付_逐笔_part01.md",
  "招商银行_逐笔.md",
  "AppleHealth_训练总表_分析报告.md",
  "附录_另一套解析对账与分类.md",
  "导出_SENSITIVE.md",
  "清洗_进度.md"
];

function fakeEnv() {
  const sqls = [];
  const store = new Map();
  const stmt = (sql, binds) => ({
    bind(...xs) { return stmt(sql, xs); },
    async all() { sqls.push(sql); return { results: [] }; },
    async first() { sqls.push(sql); return null; },
    async run() { sqls.push(sql); return { success: true, meta: { changes: 1 } }; }
  });
  return {
    sqls,
    DB: { prepare: (sql) => stmt(sql, []), batch: async (arr) => { for (const s of arr) await s.run(); return []; } },
    KV: { async get(k) { return store.has(k) ? store.get(k) : null; }, async put(k, v) { store.set(k, v); } },
    ENVIRONMENT: "test"
  };
}

try {
  await t("放宽后：清洗版/多维报告/全维度/补跑/分析素材/每日摘要 都能进回抽", async () => {
    for (const title of SHOULD_SCAN) {
      assert.ok(allowedBy(PROPOSE_TITLE_SKIP, title), "应该可抽：" + title);
    }
  });

  await t("这 6 类正是旧规则全挡住的那批（证明放宽确实解了堵）", async () => {
    for (const title of SHOULD_SCAN) {
      assert.ok(!allowedBy(TITLE_SKIP, title), "旧规则本该挡住：" + title);
    }
  });

  await t("原始流水/内部索引/敏感标记仍然一律不抽", async () => {
    for (const title of SHOULD_SKIP) {
      assert.ok(!allowedBy(PROPOSE_TITLE_SKIP, title), "不该抽：" + title);
    }
    assert.deepEqual(PROPOSE_TITLE_SKIP, ["逐笔", "训练总表", "附录", "SENSITIVE", "_进度"]);
  });

  await t("时间线年份扫描仍用严格黑名单（清洗版/多维报告不进年份扫描）", async () => {
    for (const tok of ["清洗版", "多维报告", "全维度", "每日摘要", "补跑", "分析素材"]) {
      assert.ok(TITLE_SKIP.includes(tok), "时间线黑名单必须继续包含 " + tok);
    }
    assert.ok(!PROPOSE_TITLE_SKIP.includes("清洗版"), "两份名单必须是分开的，不能共用一份");
  });

  await t("proposeTitleSkipSql 生成的 SQL 与名单一致、带表别名", async () => {
    const sql = proposeTitleSkipSql("d");
    for (const tok of PROPOSE_TITLE_SKIP) {
      assert.ok(sql.includes("d.title NOT LIKE '%" + tok + "%'"), "缺条件：" + tok);
    }
    for (const tok of ["清洗版", "多维报告", "全维度"]) {
      assert.ok(!sql.includes(tok), "不该再挡：" + tok);
    }
    assert.equal(sql.split(" AND ").length, PROPOSE_TITLE_SKIP.length);
  });

  await t("proposals 真正下发的取数 SQL 用的是放宽后的名单", async () => {
    const env = fakeEnv();
    await runDailyBatch(env, { jobs: ["proposals"], budget: 2, maxSubrequests: 200 });
    const sel = env.sqls.find((s) => /FROM documents d/i.test(s) && /kind='propose'/i.test(s));
    assert.ok(sel, "应该有一条回抽取数 SQL：" + env.sqls.join(" | ").slice(0, 300));
    assert.ok(sel.includes("NOT LIKE '%逐笔%'"), "原始流水仍要挡");
    assert.ok(!sel.includes("清洗版") && !sel.includes("多维报告"), "已提纯派生文档不该再被挡");
    assert.ok(sel.includes("substr(d.content,1,3000)"), "每篇仍只读开头，不整篇灌进模型");
  });

  console.log("propose-title-scope: " + n + " 项通过");
} catch (e) {
  console.log("FAIL " + (e && e.stack || e));
  process.exitCode = 1;
}