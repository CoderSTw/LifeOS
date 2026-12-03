// 本周对照卡：数据层单元测试（fake D1 喂行，验证纯计算逻辑）。
// 契约（2026-11-26 Owner 判旧词频卡无效后重写）：
//  1. 标题叫"本周对照"，evidence 必须写明 7 天窗口；
//  2. 只数 role='user'（旧卡把 AI 回声数进"你的词频"）；
//  3. 变化过阈值才报，不过阈值明说"都在日常波动内"，不硬凑；
//  4. 身体段两周各 <4 天有数就不做比值；记录段只并排报两周条数、不吹倍数；
//  5. 缺数据的天数如实标注（"本周 N 天有数"）；
//  6. 欠账 0 也要说"没有欠账"，不能沉默。
import { test } from "node:test";
import assert from "node:assert/strict";

// cardWeekly 不导出，经 insightGenerate 走；用 fake env 拦截 SQL。
const { insightGenerate } = await import("../src/lifeos-kit.js");

// 按 SQL 特征返回预置行。rows: { 匹配正则 -> 返回值 }
function fakeDb(rows) {
  return {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...xs) { binds = xs; return stmt; },
          async first() {
            for (const [re, val] of rows) if (re.test(sql)) return typeof val === "function" ? val(sql, binds) : val;
            return null;
          },
          async all() {
            // all() 辅助函数会解包 .results，fake 必须返回 {results:[...]}
            for (const [re, val] of rows) if (re.test(sql)) return { results: (typeof val === "function" ? val(sql, binds) : val) || [] };
            return { results: [] };
          },
          async run() { return { meta: { changes: 1 } }; }
        };
        return stmt;
      },
      async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }
    }
  };
}

const HEALTH_WEEKLY = [
  /FROM health_daily/,
  [
    { wk: 0, steps_d: 7, steps: 4679, sleep_d: 6, sleep: 425, rhr_d: 7, rhr: 77, hrv_d: 7, hrv: 43 },
    { wk: 1, steps_d: 7, steps: 8646, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 75, hrv_d: 7, hrv: 37 }
  ]
];
const CHAT_WEEKLY = [/role='user'[\s\S]*w0, |SELECT SUM\(CASE WHEN created_at/, { w0: 42, w1: 30 }];

test("对照卡：步数大跌要报，带百分比与天数", async () => {
  const env = fakeDb([
    HEALTH_WEEKLY,
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 3, done7: 5 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []],
    [/INSERT INTO insight_cards/, null]
  ]);
  const r = await insightGenerate(env, "weekly");
  assert.equal(r.generated[0].kind, "weekly");
  // 直接重算一次拿 body：insightGenerate 只回 title，改用私有路径——
  // 通过 weeklyLatest 的 SQL 拿不到 fake 内容，所以这里断言 title 即可，
  // 正文细节在下面的 cardBodyViaGenerate 辅助里取。
  assert.match(r.generated[0].title, /本周对照/);
});

// insightGenerate 不落 body 的引用，直接调导出函数不行——用 monkey 方式取：
// 重新构造 env 并捕获 INSERT 的 bind 值。
function captureEnv(extraRows) {
  let captured = null;
  const env = {
    DB: {
      prepare(sql) {
        let binds = [];
        const stmt = {
          bind(...xs) { binds = xs; return stmt; },
          async first() { for (const [re, val] of extraRows) if (re.test(sql)) return val; return null; },
          async all() { for (const [re, val] of extraRows) if (re.test(sql)) return { results: val || [] }; return { results: [] }; },
          async run() { if (/INSERT INTO insight_cards/.test(sql)) captured = binds; return { meta: { changes: 1 } }; }
        };
        return stmt;
      },
      async batch(stmts) { const out = []; for (const st of stmts) out.push(await st.run()); return out; }
    }
  };
  return { env, get: () => captured };
}

test("对照卡：身体段报变化最大指标 + 记录 + 欠账", async () => {
  const c = captureEnv([
    HEALTH_WEEKLY,
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 3, done7: 5 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, [{ content: "今天真累" }, { content: "还是累" }, { content: "钱不够花" }]]
  ]);
  await insightGenerate(c.env, "weekly");
  const [kind, title, body, evidence] = c.get();
  assert.equal(kind, "weekly");
  assert.match(title, /本周对照/);
  assert.match(body, /身体 · 日均步数这周 4,679 步，上周 8,646 步（-46%）/);
  assert.match(body, /本周 7 天有数/);
  assert.doesNotMatch(body, /平均睡眠/);   // 睡眠只差 23 分没到 30 分阈值；就算到了，相对变化也排不过步数
  assert.match(body, /记录 · 这 7 天输入 42 条（记一笔 \/ 提问都算），上周 30 条。/);
  assert.match(body, /拍板 · 本周确认了 5 张候选卡，还有 3 张等你点头/);
  assert.match(body, /附注 · 这 7 天你的话里：累 2 次/);
  assert.match(body, /只数了你的/);
  assert.match(evidence, /近 7 天窗口/);
});

test("对照卡：波动内不硬凑，如实说没什么可报", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 8500, sleep_d: 7, sleep: 445, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8646, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 75, hrv_d: 7, hrv: 37 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 4 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  assert.match(body, /都在日常波动内/);
  assert.match(body, /没有欠账/);
  assert.doesNotMatch(body, /附注/);   // 词没到 2 次不硬报
});

test("对照卡：记录段不做倍数对比，只照实报两周条数", async () => {
  const c = captureEnv([
    HEALTH_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 0 }],
    [/SELECT SUM\(CASE WHEN created_at/, { w0: 177, w1: 6 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, [{ content: "a" }, { content: "b" }]]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  // 上周 6 条 vs 本周 177 条——不能吹成"多了 29 倍"，只并排报两个数
  assert.match(body, /记录 · 这 7 天输入 177 条（记一笔 \/ 提问都算），上周 6 条。/);
  assert.doesNotMatch(body, /倍|多 171/);
});

test("对照卡：本周零输入要给出路", async () => {
  const c = captureEnv([
    HEALTH_WEEKLY,
    [/FROM confirm_cards/, { pend: 1, done7: 0 }],
    [/SELECT SUM\(CASE WHEN created_at/, { w0: 0, w1: 9 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  assert.match(body, /这 7 天没往输入框写过东西/);
  assert.match(body, /回忆/);
});

test("对照卡：健康缺天如实标注", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 5, steps: 4679, sleep_d: 3, sleep: 425, rhr_d: 5, rhr: 77, hrv_d: 5, hrv: 43 },
      { wk: 1, steps_d: 7, steps: 8646, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 75, hrv_d: 7, hrv: 37 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 1 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  assert.match(body, /本周 5 天有数/);
});

test("对照卡：睡眠缺太多天数时不报睡眠", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 8500, sleep_d: 2, sleep: 300, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8600, sleep_d: 7, sleep: 450, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 0 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  // 睡眠两周差 150 分，但本周只有 2 天有数 → 必须不报睡眠，落到"波动内"
  assert.doesNotMatch(body, /平均睡眠/);
  assert.match(body, /都在日常波动内/);
});

test("对照卡：只有睡眠过阈值时报睡眠，用『少 N 分钟』的人话", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 8200, sleep_d: 6, sleep: 396, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8600, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 0 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  // 步数差 4.6%（不过 20% 阈值），睡眠差 52 分（过 30 分阈值）→ 报睡眠
  assert.match(body, /身体 · 平均睡眠这周 6 小时 36 分，上周 7 小时 28 分（少 52 分钟）。本周 6 天有数。/);
});

test("对照卡：多项过阈值时报相对变化最大的", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 4679, sleep_d: 7, sleep: 380, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8646, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 0 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const body = c.get()[2];
  // 步数 -46% vs 睡眠 -15%：都过阈值，报步数（排名用相对变化，不是自然单位差）
  assert.match(body, /身体 · 日均步数/);
  assert.doesNotMatch(body, /平均睡眠/);
});

// —— 2026-12-01 精美卡：结构化数据落 data_json（第 5 个 bind），前端按它渲染 ——
test("对照卡：结构化数据 data_json 齐备（headline/record/confirm/words）", async () => {
  const c = captureEnv([
    HEALTH_WEEKLY,
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 3, done7: 5 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, [{ content: "今天真累" }, { content: "还是累" }, { content: "钱不够花" }]]
  ]);
  await insightGenerate(c.env, "weekly");
  const binds = c.get();
  assert.equal(binds.length, 6, "INSERT 多了 data_json 列");
  const data = JSON.parse(binds[4]);
  assert.equal(data.headline.label, "日均步数");
  assert.equal(data.headline.key, "steps");
  assert.equal(data.headline.now, "4,679 步");
  assert.equal(data.headline.delta, "-46%");
  assert.equal(data.headline.bad, true, "步数下降按负向标红");
  assert.equal(data.flat, false);
  assert.deepEqual(data.record, { now: 42, prev: 30 });
  assert.deepEqual(data.confirm, { done: 5, pending: 3 });
  assert.equal(data.words[0].w, "累");
});

test("对照卡：波动内时 headline 为空、flat=true", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 8500, sleep_d: 7, sleep: 445, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8646, sleep_d: 7, sleep: 448, rhr_d: 7, rhr: 76, hrv_d: 7, hrv: 38 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 4 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const data = JSON.parse(c.get()[4]);
  assert.equal(data.headline, null);
  assert.equal(data.flat, true);
});

test("对照卡：静息心率升了标红（bad 方向按指标语义，不是一刀切）", async () => {
  const c = captureEnv([
    [/FROM health_daily/, [
      { wk: 0, steps_d: 7, steps: 8500, sleep_d: 7, sleep: 445, rhr_d: 7, rhr: 85, hrv_d: 7, hrv: 38 },
      { wk: 1, steps_d: 7, steps: 8500, sleep_d: 7, sleep: 445, rhr_d: 7, rhr: 75, hrv_d: 7, hrv: 38 }
    ]],
    CHAT_WEEKLY,
    [/FROM confirm_cards/, { pend: 0, done7: 0 }],
    [/FROM chat_logs WHERE role='user' AND created_at/, []]
  ]);
  await insightGenerate(c.env, "weekly");
  const data = JSON.parse(c.get()[4]);
  assert.equal(data.headline.label, "静息心率");
  assert.equal(data.headline.bad, true, "心率升=负向");
});

// —— 前端：精美卡渲染 + 空态留白 + localStorage 防重弹 ——
test("前端：本周卡走 wk-card 结构化渲染，不再摊纯文本", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.match(html, /function buildWeeklyCard\(c\)/);
  assert.match(html, /el\('div', 'wk-card'\)/);
  assert.match(html, /wk-delta d-bad|d\.headline\.bad \? 'd-bad'/, "环比胶囊按方向变色");
  assert.match(html, /\.wk-card\{[\s\S]*?linear-gradient/, "卡片有渐变底");
});

test("前端：已弹过记 localStorage（PWA 重开不丢，解决每次都弹）", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.match(html, /localStorage\.getItem\('lifeos_weekly_' \+ c\.id\)/);
  assert.match(html, /localStorage\.setItem\('lifeos_weekly_' \+ c\.id, '1'\)/);
  assert.doesNotMatch(html, /sessionStorage\.getItem\('lifeos_weekly_/, "不再用 sessionStorage");
});

test("前端：空态纯白，没有标语和使用说明按钮", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.doesNotMatch(html, /一段新对话。说一句/, "标语已删");
  assert.doesNotMatch(html, /id="emptyGuide"/, "使用说明按钮已删");
  assert.doesNotMatch(html, /第一次用？看使用说明/, "文案彻底移除");
});

// —— 2026-12-01 二轮：空态 logo 居中 + 摘抄导入两步 AI 流程 ——
test("前端：空态有品牌图标居中（静态 HTML 与动态重绘两处都有）", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  // 静态空态：empty 容器里内嵌 svg.brand（开口圆环+轨道点）
  assert.match(html, /id="empty" class="empty"><svg class="brand" viewBox="0 0 180 180"/);
  assert.match(html, /M115 47A50 50 0 1 0 139 99/, "品牌图形路径（与 /m/icon.svg 同源）");
  // renderConversation 空态分支也画同一图形
  assert.match(html, /lg\.setAttribute\('class', 'brand'\)/);
});

test("前端：摘抄导入必须走 AI——extract 接口 + 勾选列表 + 数组入库", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.match(html, /quotes\/extract/, "前端调 AI 提取接口");
  assert.match(html, /id="quoteExtractBtn"/, "AI 分句按钮");
  assert.match(html, /qs-item/, "候选勾选列表");
  assert.match(html, /post\('quotes\/import', \{ quotes: picked \}\)/, "入库传勾选数组");
  assert.match(html, /AI 读稿中/, "提取中有状态提示");
});

// —— 2026-12-01 三轮：重复退出键清除 + 主色蓝跟着步骤走（Apple HIG）——
test("前端：弹窗不再同时有 ✕ 和功能重复的取消键", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  // 四个「有右上角 ✕ 的弹窗」底部退出键全删：导入摘抄 / 添加事实 / 补充上下文 / 划词更正
  assert.doesNotMatch(html, /id="quoteImportCancel"/, "导入摘抄取消键已删");
  assert.doesNotMatch(html, /id="factCancel"/, "添加事实取消键已删");
  assert.doesNotMatch(html, /id="cardCancel"/, "补充上下文取消键已删");
  assert.doesNotMatch(html, /id="sgCancel"/, "划词更正取消键已删");
  // 已删按钮不留 JS 监听（否则启动即 TypeError）
  assert.doesNotMatch(html, /\$\('quoteImportCancel'\)\.addEventListener/);
  assert.doesNotMatch(html, /\$\('factCancel'\)\.addEventListener/);
  assert.doesNotMatch(html, /\$\('cardCancel'\)\.addEventListener/);
  assert.doesNotMatch(html, /\$\('sgCancel'\)\.addEventListener/);
});

test("前端：主色蓝只给当前该点的按钮，随步骤切换", async () => {
  const fs = await import("node:fs");
  const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
  assert.match(html, /function quotePrimaryOn\(saveStep\)/, "主色切换函数");
  // 初始 HTML：第一步 AI 分句是蓝(btn)，保存勾选是灰(btn ghost)
  assert.match(html, /id="quoteExtractBtn" class="btn"/, "第一步蓝在 AI 分句");
  assert.match(html, /id="quoteImportSave" class="btn ghost"/, "保存勾选初始为灰");
  // 候选出来后切到保存勾选为蓝
  assert.match(html, /quotePrimaryOn\(true\)/);
});

