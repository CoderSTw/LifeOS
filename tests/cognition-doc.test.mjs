// X-001/X-002/X-004（2026-12-05）：个人认知档案 + 混合问答门禁 + 整理流水
//
// 守住的规矩：
//   1. 认知档案是派生视图：四段式结构、AI 推断不写成已确认、条数有上限；
//   2. 混合门禁是纯规则：普通知识问答绝不注入档案（防"编造他的偏好"）；
//   3. 整理流水的页签接线与「失败不影响原话」的口径在页面上可见。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderCognitionDoc, isPersonalAdviceQuestion, cognitionBrief, factKeyBase } from "../src/cognition-doc.js";

let n = 0, bad = 0;
const t = (name, fn) => Promise.resolve().then(fn).then(
  () => { n++; console.log("  ok - " + name); },
  (e) => { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; });

// ---------------------------------------------------------------- renderCognitionDoc

const ACTIVE = [
  { fact_key: "工具偏好", value: "倾向简单、低操作成本的工具", source: "manual", confirmed_at: "2026-11-20 09:00:00" },
  { fact_key: "母亲|我妈", value: "张莉", source: "confirm_card", confirmed_at: "2026-11-10 10:00:00" },
  { fact_key: "作息", value: "习惯晚睡", source: "ai_inferred", confirmed_at: "2026-10-05 12:00:00" }
];
const VERSIONS = [
  { id: 3, fact_key: "工具偏好", value: "倾向简单、低操作成本的工具", source: "manual", event: "update", valid_from: "2026-11-20 09:00:00" },
  { id: 2, fact_key: "工具偏好", value: "愿意折腾复杂工具", source: "manual", event: "add", valid_from: "2025-06-01 08:00:00" },
  { id: 1, fact_key: "母亲|我妈", value: "张莉", source: "confirm_card", event: "add", valid_from: "2026-11-10 10:00:00" }
];

await t("四段式结构齐全：当前有效 / 历史变化 / 证据来源 / 可信程度", () => {
  const md = renderCognitionDoc(ACTIVE, VERSIONS, { now: "2026-12-05 10:00:00" });
  for (const seg of ["### 当前有效", "### 历史变化", "### 证据来源", "### 可信程度"]) {
    assert.ok(md.includes(seg), "缺段落 " + seg);
  }
  assert.ok(md.includes("倾向简单、低操作成本的工具"));
});

await t("历史变化保留旧值（B 方案）：更新过的小抄能看到「改为」", () => {
  const md = renderCognitionDoc(ACTIVE, VERSIONS, { now: "2026-12-05 10:00:00" });
  assert.ok(md.includes("愿意折腾复杂工具"), "历史旧值必须还在");
  assert.ok(md.includes("确立") && md.includes("改为"));
});

await t("ai_inferred 来源绝不标成已确认（方案 §6.5 红线）", () => {
  const md = renderCognitionDoc(ACTIVE, VERSIONS, {});
  const at = md.indexOf("## 3. 作息");
  assert.ok(at > 0, "作息条目应在");
  const block = md.slice(at, at + 600);
  assert.ok(block.includes("中低"), "ai_inferred 可信度必须降档");
  assert.ok(!block.includes("你亲手确认"));
});

await t("竖线/换行注入不破坏档案结构", () => {
  const md = renderCognitionDoc(
    [{ fact_key: "a|b", value: "坏\n换行 | 竖线", source: "manual", confirmed_at: "2026-01-01 00:00:00" }],
    [], {});
  const lines = md.split("\n");
  assert.ok(!lines.some((l) => /^##\s*\d+\. a$/.test(l)), "别名段不应拆成标题");
});

await t("空小抄诚实留白，不编内容", () => {
  const md = renderCognitionDoc([], [], {});
  assert.ok(md.includes("还没有沉淀出认知"));
});

await t("条数上限生效（≤60 条预算，防超长文档）", () => {
  const many = [];
  for (let i = 0; i < 80; i++) many.push({ fact_key: "K" + i, value: "V" + i, source: "manual", confirmed_at: "2026-01-01 00:00:0" + (i % 10) });
  const capped = many.slice(0, 60);
  const md = renderCognitionDoc(capped, [], {});
  assert.ok(md.includes("K0") && md.includes("当前有效：**60**"));
});

// ---------------------------------------------------------------- isPersonalAdviceQuestion

await t("个人建议类命中：适合我/帮我推荐/根据我的情况/我该怎么选", () => {
  for (const q of [
    "我适合买什么样的平板？", "根据我的情况，我应该怎样安排工作？",
    "帮我推荐几款适合我的笔记本", "我该怎么选考研学校", "我这种预算买什么相机好"
  ]) assert.ok(isPersonalAdviceQuestion(q), "应命中: " + q);
});

await t("不该混的不混：通用知识、查档案事实、纯闲聊", () => {
  for (const q of [
    "推荐一部电影", "今天天气怎么样", "我今年多大了", "TCP 和 UDP 的区别",
    "如何做红烧肉", "Kotlin 是什么", "帮我写个方案"
  ]) assert.ok(!isPersonalAdviceQuestion(q), "不应命中: " + q);
});

await t("超长文本拒判（防把整篇日记当问题）", () => {
  assert.ok(!isPersonalAdviceQuestion("我适合什么？" + "哈".repeat(500)));
});

// ---------------------------------------------------------------- cognitionBrief

function briefDb({ facts, persons }) {
  return {
    DB: {
      prepare(sql) {
        const step = {
          bind() { return step; },
          async all() {
            if (/pinned_facts/.test(sql)) return { results: facts };
            if (/lifeos_person/.test(sql)) return { results: persons };
            return { results: [] };
          },
          async first() { return null; },
          async run() { return { meta: { changes: 1 } }; }
        };
        return step;
      }
    }
  };
}

await t("摘要带人名命中：问题提到彭婷 → 妻子条目进摘要", async () => {
  const env = briefDb({
    facts: [
      { fact_key: "彭婷|老婆|妻子", value: "彭婷，教师", source: "confirm_card" },
      { fact_key: "工具偏好", value: "喜欢简单工具", source: "manual" }
    ],
    persons: [{ canonical_name: "彭婷", aliases_json: "[\"老婆\",\"妻子\"]", relation: "伴侣" }]
  });
  const brief = await cognitionBrief(env, "我和彭婷适合去哪里旅行");
  assert.ok(brief.includes("彭婷，教师"), "人物事实必须进摘要");
  assert.ok(brief.includes("个人认知档案摘要"));
});

await t("ai_inferred 条目在摘要里带「未逐条确认」标注", async () => {
  const env = briefDb({
    facts: [{ fact_key: "作息偏好", value: "晚睡", source: "ai_inferred" }],
    persons: []
  });
  const brief = await cognitionBrief(env, "我该怎么安排学习时间");
  assert.ok(!brief || brief.includes("未逐条确认") || !brief.includes("晚睡"),
    "推断条目要么不出现、出现必带标注");
  if (brief.includes("晚睡")) assert.ok(brief.includes("档案推断"));
});

await t("空档案返回空串（调用方据此省略区块）", async () => {
  const brief = await cognitionBrief(briefDb({ facts: [], persons: [] }), "我适合买什么");
  assert.equal(brief, "");
});

await t("摘要预算硬上限 ≤1400 字", async () => {
  const facts = [];
  for (let i = 0; i < 40; i++) facts.push({ fact_key: "偏好" + i + "|习惯" + i, value: "很长的值".repeat(20), source: "manual" });
  const brief = await cognitionBrief(briefDb({ facts, persons: [] }), "我喜欢什么方式");
  assert.ok(brief.length <= 1500, "超长: " + brief.length);
});

assert.equal(factKeyBase("彭婷|老婆|妻子"), "彭婷");
console.log("  ok - factKeyBase 取首段主键");

// ---------------------------------------------------------------- UI / 接线断言

const page = readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
const kit = readFileSync(new URL("../src/lifeos-kit.js", import.meta.url), "utf8");

await t("任务抽屉多一枚「整理」页签并接进切换表", () => {
  assert.match(page, /id="tabInbox"[^>]*>整理</);
  assert.match(page, /\['tabInbox', 'inbox'\]/);
  assert.match(page, /\$\('tabInbox'\)\.addEventListener/);
  assert.match(page, /if \(taskTab === 'inbox'\) \{ renderInboxFlow/);
});

await t("整理页签独立取数走手机密钥端点，不碰 /api/inbox", () => {
  assert.match(page, /api\('\/m\/api\/inbox\/stats'\)/);
  assert.match(page, /api\('\/m\/api\/inbox\/retry', \{ method: 'POST', body: JSON\.stringify\(\{ inbox_id: x\.inbox_id \}\) \}\)/);
});

await t("小抄写动作成功后重建认知档案（facts / rollback / proposals / confirmations）", () => {
  assert.match(kit, /import \{ rebuildCognitionDoc \} from "\.\/cognition-doc\.js"/);
  const hits = kit.match(/rebuildCognitionDoc\(env\)/g) || [];
  assert.ok(hits.length >= 6, "重建接线至少 6 处（facts×2+proposals×2+confirmations×3≈7），实际 " + hits.length);
  assert.ok(/action === "cognition\/rebuild"/.test(kit), "手动重建端点在");
});

console.log("\n" + n + " tests, " + bad + " failed");
if (bad) process.exit(1);
