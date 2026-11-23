// P1-8 治理第一轮：导出抽样清单（一次性脚本，跑完可删）
const fs = require("fs");
const j = JSON.parse(fs.readFileSync("docs/reports/p1-triage/list-full.json", "utf8"));
const items = j.items || [];
console.log("items:", items.length, " total:", j.total_pending);
const mids = items.filter((x) => x.impact_level === "mid" && !x.low_risk).slice(0, 20);
const lows = items.filter((x) => x.low_risk);
const batchId = fs.readFileSync("docs/reports/p1-triage/batch-id.txt", "utf8").trim();
const lines = [
  "# 治理第一轮 · 抽样与低风险清单（待你过目）",
  "",
  "> 生成 2026-11-23 20:45（P1-9 修复后重出） · drop 档 146 条已忽略（批次 " + batchId + "，台账 146 行，可整批撤销）",
  "",
  "## 中价值抽样 20 条（mid 档前 20）",
  "",
  "| # | 类型 | 问法/主题 | 候选内容 | 对照 | 预检 |",
  "|---|---|---|---|---|---|"
];
const esc = (s) => String(s == null ? "" : s).replace(/\|/g, "/");
mids.forEach((x, i) => {
  lines.push("| " + (i + 1) + " | " + (x.item_type === "event" ? "事件" : "事实") +
    " | " + esc(x.subject).slice(0, 22) + " | " + esc(x.candidate).slice(0, 56) +
    " | " + (x.evidence_count || 0) + " | " + (x.audit_verdict || "未检") +
    (x.confidence == null ? "" : " " + x.confidence) + " |");
});
lines.push("", "## 低风险可批量采纳：共 " + lows.length + " 条（示例前 10）", "",
  "| # | 问法 | 值 | 对照 | 预检分 |", "|---|---|---|---|---|");
lows.slice(0, 10).forEach((x, i) => {
  lines.push("| " + (i + 1) + " | " + esc(x.subject).slice(0, 22) + " | " +
    esc(x.candidate).slice(0, 40) + " | " + x.evidence_count + " | " + x.confidence + " |");
});
lines.push("", "## 你怎么处置", "",
  "1. 中价值表：对的告诉我编号（或在手机确认中心点采纳）；不对的报编号，我批量标 rejected（留痕）；",
  "2. 低风险表：回复「低风险采纳」，我分批（每批≤20）执行批量采纳，全程台账可撤销；",
  "3. 都没意见：回复「抽样通过」，剩余 mid 档我按同样分批规则继续。", "");
fs.writeFileSync("docs/reports/p1-triage/mid-sample-20.md", lines.join("\n"));
console.log("mids:", mids.length, "lows:", lows.length, "→ mid-sample-20.md 已重写");
