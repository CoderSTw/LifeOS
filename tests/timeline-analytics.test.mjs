import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBillRows, parseWechatRows, moneyCurve, relationCurve, timelineMonth, filterBillRowsByMonth, filterWechatRowsByMonth } from "../src/timeline-analytics.js";

test("账单逐笔：按年月聚合、剔除重复行、收入支出分列", () => {
  const md = [
    "| 日期 | 时间 | 收/支 | 金额 | 交易类型 | 对方 | 摘要 | 支付方式 | 状态 | 余额 | 单号 | 自动分类 | 事件 | 来源 | 重复 |",
    "| 2017-04-25 |  | 收入 | 2,198.28 | 代发款项 | 武汉网幂 | 代发 | CNY | 已入账 | 2198.28 |  | 收入-工资 |  | 招商 | 否 |",
    "| 2017-04-25 |  | 支出 | 2,198.28 | 清算 | 内部户 | 清算 | CNY | 已入账 | 0 |  | 清算 |  | 招商 | 是 |",
    "| 2017-05-25 |  | 收入 | 1,551.72 | 劳务费 | 武汉网幂 | 劳务 | CNY | 已入账 | 1551.72 |  | 收入-工资 |  | 招商 | 否 |"
  ].join("\n");
  const out = parseBillRows(md);
  assert.equal(out.length, 2);
  assert.equal(out[0].ym, "2017-04");
  assert.equal(out[0].income, 2198.28, "重复行 2198.28 支出必须剔除");
  assert.equal(out[0].expense, 0);
  assert.equal(out[1].income, 1551.72);
  assert.equal(out[1].byCat["收入-工资"], 1551.72);
});

test("微信条目：按年月统计条数/说话人/维度", () => {
  const md = [
    "| 日期 | 编号 | 说话人 | 原话照抄 | 维度 | 事件标签 | 要点 |",
    "| 2024-01-03 | 12·34 | 本人 | 彩礼12万8 | 承诺约定 | 彩礼 | 谈彩礼 |",
    "| 2024-01-07 | 12·35 | 对方 | 你加油 | 情绪冲突 | 安慰 | 对方鼓励 |",
    "| 2024-02-01 | 12·36 | 本人 | 取钱10万 | 重要事件 | 取钱 | 取钱 |"
  ].join("\n");
  const out = parseWechatRows(md);
  assert.equal(out.length, 2);
  assert.equal(out[0].ym, "2024-01");
  assert.equal(out[0].msgs, 2);
  assert.equal(out[0].self, 1);
  assert.equal(out[0].other, 1);
  assert.equal(out[0].dims["承诺约定"], 1);
});

test("云端契约：moneyCurve/relationCurve 走 documents 正文只读聚合", async () => {
  const bills = [
    { source: "建设银行_逐笔", content: "| 2013-08-15 |  | 支出 | 100.00 | 消费 | A | x | CNY | ok | 0 |  | 餐饮 |  | 建行 | 否 |" },
    { source: "建设银行_逐笔", content: "| 2013-09-15 |  | 收入 | 200.00 | 工资 | B | x | CNY | ok | 200 |  | 收入-工资 |  | 建行 | 否 |" }
  ];
  const wx = [
    { content: "| 2021-11-19 | 01 | 庄 | 系统消息 | 系统 | 问候 | x |" },
    { content: "| 2021-12-01 | 02 | 本人 | 你好 | 情绪冲突 | 问候 | x |" },
    { content: "| 2021-12-02 | 03 | 庄 | 哈哈 | 情绪冲突 | 闲聊 | x |" }
  ];
  const env = { DB: { prepare(sql) { return { bind() { return this; }, async all() {
    if (sql.includes("category='账单'")) return { results: bills };
    if (sql.includes("category='微信'")) return { results: wx };
    return { results: [] };
  } }; } } };
  const money = await moneyCurve(env);
  assert.equal(money.months.length, 2);
  assert.equal(money.months[0].ym, "2013-08");
  const rel = await relationCurve(env, null);
  assert.equal(rel.months.length, 2);
  assert.equal(rel.months[1].msgs, 2);
  assert.match(rel.note, /代理指标/);
});

test("手机端：历程曲线在健康卡内二级折叠，且绑定 timeline/money + timeline/relation", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync("src/mobile-page.js", "utf8");
  assert.match(html, /lifeCurveFold/);
  assert.match(html, /timeline\/money/);
  assert.match(html, /timeline\/relation/);
  assert.match(html, /互动量代理指标/);
  assert.match(html, /lifeCurveFold:\s*function/);
  const a = html.indexOf('id="thealthSec"');
  const b = html.indexOf('id="trecSec"');
  const fold = html.indexOf('id="lifeCurveFold"');
  assert.ok(a > 0 && fold > a && fold < b, "lifeCurveFold 必须在健康卡内");
  assert.match(html, /\['#setDrawer', '#thealthSec', '#teventSec'\]\.forEach/);
});

test("P3 下钻：按月过滤账单/微信行，与曲线口径一致", () => {
  const bill = [
    "| 日期 | 时间 | 收/支 | 金额 | 交易类型 | 对方 | 摘要 | 支付方式 | 状态 | 余额 | 单号 | 自动分类 | 事件 | 来源 | 重复 |",
    "| 2026-04-01 |  | 支出 | 230000.00 | 转账 | 开发商 | 房款 | CNY | ok | 0 |  | 住房 |  | 招商 | 否 |",
    "| 2026-05-01 |  | 支出 | 100.00 | 消费 | A | x | CNY | ok | 0 |  | 餐饮 |  | 招商 | 否 |"
  ].join("\n");
  const m = filterBillRowsByMonth(bill, "2026-04");
  assert.equal(m.expense, 230000);
  assert.equal(filterBillRowsByMonth(bill, "2020-01"), null);
  const wx = [
    "| 2025-03-01 | 01 | 庄 | 在吗 | 问候 | 闲聊 | x |",
    "| 2025-04-01 | 02 | 庄 | 哈哈 | 问候 | 闲聊 | x |"
  ].join("\n");
  assert.equal(filterWechatRowsByMonth(wx, "2025-03", new Set()).msgs, 1);
});

test("P3 timelineMonth：参数校验 + 汇总当月账单/微信/事件，关系只报条目数", async () => {
  const bad = await timelineMonth({ DB: {} }, "not-a-ym");
  assert.equal(bad.ok, false);
  let billSourceServed = false;
  const env = { DB: { prepare(sql) {
    return { bind() { return this; }, async all() {
      if (sql.includes("category='账单'")) {
        // 5 个 source 各查一次，只让第一份返回数据（模拟真实：每个 source 内容不同、不重复）
        if (billSourceServed) return { results: [] };
        billSourceServed = true;
        return { results: [
          { content: "| 日期 | 时间 | 收/支 | 金额 | 交易类型 | 对方 | 摘要 | 支付方式 | 状态 | 余额 | 单号 | 自动分类 | 事件 | 来源 | 重复 |\n| 2026-04-01 |  | 支出 | 230000.00 | 转账 | 开发商 | 房款 | CNY | ok | 0 |  | 住房 |  | 招商 | 否 |" }
        ] };
      }
      if (sql.includes("category='微信'")) return { results: [
        { doc_id: "w1", content: "| 2025-01-01 | 01 | 庄 | 在吗 | 问候 | 闲聊 | x |" },
        { doc_id: "w2", content: "| 2026-04-01 | 02 | 庄 | 搬家了吗 | 问候 | 闲聊 | x |" }
      ] };
      if (sql.includes("FROM lifeos_event")) return { results: [
        { event_id: "E1", title: "付房款", date: "2026-04-01", category: "财务", notes: "月底付首付", review_status: "draft" }
      ] };
      return { results: [] };
    } };
  } } };
  const d = await timelineMonth(env, "2026-04");
  assert.equal(d.ok, true);
  assert.equal(d.bills.expense, 230000);
  assert.equal(d.bills.topCat[0].key, "住房");
  assert.equal(d.wechat.msgs, 1, "只算 2026-04 的微信条目");
  assert.equal(d.events.length, 1);
  assert.equal(d.events[0].title, "付房款");
  assert.match(d.note, /代理指标/);
});

test("手机端柱子可点下钻 timeline/month", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync("src/mobile-page.js", "utf8");
  assert.match(html, /timeline\/month\?ym=/);
  assert.match(html, /curveDrill/);
  assert.match(html, /drillMonth/);
});

test("微信去重：同一原话在多份报告重复出现只算一次", () => {
  const a = "| 2024-01-03 | 12·34 | 本人 | 彩礼12万8 | 承诺约定 | 彩礼 | x |";
  const b = "| 2024-01-03 | 12·34 | 本人 | 彩礼12万8 | 承诺约定 | 彩礼 | y |"; // 要点不同但原话同
  const seen = new Set();
  const one = parseWechatRows(a, seen);
  const two = parseWechatRows(b, seen);
  assert.equal(one[0].msgs, 1);
  assert.equal(two.length, 0, "重复条目必须被 seen 拦掉");
});
