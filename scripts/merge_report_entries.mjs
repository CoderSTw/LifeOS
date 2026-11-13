// 合并器：把通过校验的条目按 9 个维度合成报告。全程确定性，不叫模型、不碰云端。
// 每条都带 partNN#N 锚点，你在 App 里点出处就能回到原文那一行；
// 「待补」列是条目里的要点，不是结论——结论要你自己下。
// 用法：node scripts/merge_report_entries.mjs          （处理 reports/qwen 下所有已校验会话）
import fs from "node:fs";
import path from "node:path";

// QWEN_OUT：读哪个批次的 _通过条目.jsonl；QWEN_REPORT_DIR：合出的报告放哪。
// 默认值保持 20261106 批次不变，补跑批次用环境变量独立产出、不覆盖旧报告。
const OUT = process.env.QWEN_OUT || "reports/qwen";
const REPORT_DIR = process.env.QWEN_REPORT_DIR || "reports";
// 补跑批次是机械抽取，「要点」列 99.8% 是「原话直述X / 记X：原话片段」这类模板，
// 零信息增量。QWEN_DROP_NOTE=1 时把它从报告里去掉，不把废话伪装成分析结论。
const DROP_NOTE = process.env.QWEN_DROP_NOTE === "1";
const COLS = DROP_NOTE
  ? "| 日期 | 时间 | 谁 | 原话照抄 | 标签 | 出处 |\n|---|---|---|---|---|---|\n"
  : "| 日期 | 时间 | 谁 | 原话照抄 | 标签 | 要点 | 出处 |\n|---|---|---|---|---|---|---|\n";
const DIMS = ["重要事件", "关系称谓", "承诺约定", "他与他人", "情绪冲突", "工作日程", "健康身体", "新经历", "未决问题", "性"];
const now = () => new Date().toISOString().slice(0, 16).replace("T", " ");

if (!fs.existsSync(OUT)) { console.log("还没有千问办公的产出：" + OUT); process.exit(0); }

const contacts = fs.readdirSync(OUT).filter((d) => fs.statSync(path.join(OUT, d)).isDirectory());
for (const who of contacts) {
  const file = path.join(OUT, who, "_通过条目.jsonl");
  if (!fs.existsSync(file)) { console.log(`【${who}】还没跑校验器，先执行 node scripts/verify_qwen_entries.mjs ${who}`); continue; }
  const rows = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
  if (!rows.length) { console.log(`【${who}】通过条目为 0，先看校验报告里的存疑清单`); continue; }

  const dir = path.join(REPORT_DIR, who);
  fs.mkdirSync(dir, { recursive: true });
  const dates = rows.map((r) => r.day || r.date).filter(Boolean).sort();
  const made = [];
  for (const dim of DIMS) {
    const list = rows.filter((r) => r.dim === dim).sort((a, b) => String(a.day || a.date).localeCompare(String(b.day || b.date)));
    if (!list.length) continue;
    const tags = {};
    for (const r of list) tags[r.tag || "未标注"] = (tags[r.tag || "未标注"] || 0) + 1;
    let t = `# ${who} · ${dim}\n\n` +
      `> 版本：v1（千问办公抽取 + 代码合并）｜生成时间：${now()} UTC（北京 +8）\n` +
      `> 口径：每条都是原文照录，已通过逐条回原文校验；未通过的条目不在本报告内。\n` +
      (DROP_NOTE ? `> 本批为机械抽取：维度是关键词初分、未经语义复核（人工抽查约 10–15% 误判）；抽取器生成的「要点」列 99.8% 是原话模板，已移除。每条带锚点，可回原文核对。\n` : "") +
      `> 覆盖：${list.length} 条，时间跨度 ${dates[0] || ""} ~ ${dates[dates.length - 1] || ""}\n` +
      `> 标签分布：${Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => k + "×" + v).join("、")}\n\n` +
      `## 条目\n\n${COLS}`;
    for (const r of list) {
      t += `| ${r.day || r.date || ""} | ${r.time || ""} | ${r.speaker} | ${r.quote.replace(/\|/g, " ")} | ${r.tag || ""} |` +
        (DROP_NOTE ? "" : ` ${(r.note || "").replace(/\|/g, " ")} |`) +
        ` part${r.part}#${r.no} |\n`;
    }
    t += `\n## 这份还没回答的问题\n\n- 同一件事若在多个 part 里出现，此处按原样并列，未做合并判断；\n` +
      `- 「要点」是抽取时的备注，不等于结论；要不要定性、怎么定性，由你决定；\n` +
      `- 未通过校验的条目在 \`${OUT}/${who}/\` 校验报告里，可以逐条回原文人工复核。\n`;
    const f = path.join(dir, `${who}_${dim}_v1.md`);
    fs.writeFileSync(f, t);
    made.push(`${path.basename(f)}（${list.length} 条）`);
  }
  console.log(`\n【${who}】通过条目 ${rows.length} 条 → 合出 ${made.length} 份维度报告`);
  for (const m of made) console.log("  " + m);
}
console.log("\n（合并阶段：0 次模型调用、0 行 D1 读写）");
