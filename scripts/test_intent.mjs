// 验收：Phase 0 意图分类器（10 句，纯规则口径）
// 用法：node scripts/test_intent.mjs
// 规则层必须 ≥8/10；模型层只在规则拿不准时介入，所以这张表也用来标定
// 「哪些句子会花钱」——命中 low 的行数就是每天实际会产生的免费调用数。
import { ruleClassify, normalizeUtterance, fallbackKeywords, understandingLine } from "../src/intent.js";

const CASES = [
  ["我老婆叫什么名字", "query"],
  ["今天把文化宫的排练搞完了，累死了", "record"],
  ["我 2019 年买房花了多少钱", "query"],
  ["明天想去海边，你觉得去哪比较好", "ask"],
  ["把 2026 年支付宝账单按类别汇总成一张表", "task"],
  ["团团是谁", "query"],
  ["我记得我考公考过几次来着", "query"],
  ["记一下：2011 年我在花园村中学读初二", "record"],
  ["我父亲是做什么的", "query"],
  ["帮我写一份 2026 年秋季开学通知的稿子", "task"],
  // 追加的真实起居注样本（来自生产 chat_logs），用来验证不会把日记误判成问题
  ["今天下午在文化宫排练情景剧，晚上回了家", "record"],
  ["把接口重构做完了，明天继续", "record"],
  ["我妈妈今年多大", "query"],
  ["我哪一年大学毕业的", "query"],
  ["你帮我分析分析我这个人", "ask"]
];

let hit = 0, low = 0;
const rows = [];
for (const [text, want] of CASES) {
  const norm = normalizeUtterance(text);
  const r = ruleClassify(norm);
  const ok = r.intent === want;
  if (ok) hit++;
  if (r.confidence < 0.8) low++;
  rows.push({
    输入: norm.slice(0, 22),
    期望: want,
    判成: r.intent,
    置信: r.confidence.toFixed(2),
    判定: ok ? "✓" : "✗",
    理解: understandingLine({ intent: r.intent, keywords: fallbackKeywords(norm) }, norm)
  });
}
console.table(rows);
console.log(`规则层命中 ${hit}/${CASES.length}（验收线 10 句 ≥8）`);
console.log(`其中低置信（会去叫免费模型）${low} 句`);
process.exit(hit >= 8 ? 0 : 1);
