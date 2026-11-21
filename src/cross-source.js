// 跨源对账（2026-11-21 接管审计新增，报告 P1）
// 解决用户最核心的抱怨：卡巴的工作时间交易报告写 2016、回忆录写 2017-06，
// 没有任何机制发现，靠人肉翻 8 年档案才查出来。
// 做法：对一组「高频事实主题」，从权威层 canonical 文档里抽含该主题的原文行，
// 再找同一句里出现的年份；同一主题出现 ≥2 个不同年份就报一处「待你对账」。
// 纯只读、不调模型、不写库：它只负责把矛盾摆到你面前，裁决权永远在你（红线的价值观）。
import { NARRATIVE_SOURCE_PRIORITY_SQL, digestSkipSql } from "./daily-batch.js";

// 默认对账主题：都是从真实审计里发现的「容易各说各话」的实体。
// 可外部传入覆盖；不写死在前端，方便以后从 candidates 表驱动。
const DEFAULT_TOPICS = ["卡巴", "第一份工作", "毕业", "入职", "竹笛", "赵鑫"];

// 只认「YYYY年」「YYYY-MM」「YYYY 年」这种明确年份写法；不认裸 4 位数字。
// 微信表格里全是 `08·200045`、`2025-08-29` 这种消息编号/日期，裸数字误报严重（实测 1900/2056）。
const YEAR_RE = /((?:19|20)\d{2})\s*年|(?:19|20)\d{2}(?=\s*[-–—~至]\s*(?:19|20)?\d{2}\s*年)|(?:19|20)\d{2}(?=\s*[-/.]\s*\d{1,2}\s*[-/.])/g;

function yearsIn(text) {
  const out = new Set();
  for (const m of String(text || "").matchAll(YEAR_RE)) {
    const y = Number(m[1] || (m[0].match(/^(19|20)\d{2}/) || [])[0]);
    if (y >= 1900 && y <= 2100) out.add(y);
  }
  return [...out].sort((a, b) => a - b);
}

// 从一段正文里截出含主题的那句（比整篇更适合展示，也避免年份是别的事的）。
// 跳过微信表格行（含 | 且太多列）和资源 ID 行——它们的时间戳不是「这件事的时间」。
function sentenceWith(text, topic) {
  const t = String(text || "").replace(/\s+/g, " ");
  const parts = t.split(/(?<=[。；;！？\n])/);
  return parts.find((p) =>
    p.includes(topic) &&
    (p.match(/\|/g) || []).length < 4 &&
    !/EVT-\d|MSG|·\d{6}/.test(p)
  ) || "";
}

export async function reconcileSources(env, topicsArg) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const topics = Array.isArray(topicsArg) && topicsArg.length ? topicsArg.slice(0, 12) : DEFAULT_TOPICS;
  const findings = [];

  for (const topic of topics) {
    let rows = [];
    try {
      const r = await env.DB.prepare(
        "SELECT doc_id, title, category, authority, " +
        "substr(content, max(instr(content, ?1) - 120, 1), 360) seg FROM documents " +
        "WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND quality_state IN ('verified','canonical') " +
        "AND " + digestSkipSql() + " AND content LIKE ?1 " +
        "ORDER BY " + NARRATIVE_SOURCE_PRIORITY_SQL + ", updated DESC LIMIT 8"
      ).bind("%" + topic + "%").all();
      rows = (r && r.results) || [];
    } catch { continue; }

    // 收集「(年份 → 出处)」，只认含主题的那句，避免表格里别的年份串进来。
    const byYear = new Map();
    for (const row of rows) {
      const sent = sentenceWith(row.seg, topic);
      if (!sent) continue;
      for (const y of yearsIn(sent)) {
        if (!byYear.has(y)) byYear.set(y, []);
        const list = byYear.get(y);
        if (list.length < 3) list.push({ year: y, title: row.title || "未命名", category: row.category || "",
          authority: row.authority || "", doc_id: row.doc_id, quote: sent.slice(0, 160) });
      }
    }

    if (byYear.size >= 2) {
      const years = [...byYear.keys()].sort((a, b) => a - b);
      // 年份跨度太大（>15 年）多半是列表罗列，不是同一件事的矛盾，标 low 不误导。
      const spread = years[years.length - 1] - years[0];
      findings.push({
        topic, years, spread,
        severity: spread <= 6 ? "high" : "medium",
        evidence: [...byYear.values()].slice(0, 4).flat().slice(0, 6)
      });
    }
  }

  findings.sort((a, b) => (a.severity === "high" ? -1 : 1) - (b.severity === "high" ? -1 : 1));
  return {
    ok: true,
    checked: topics.length,
    findings,
    note: "只列出『同一主题出现不同年份』的候选矛盾，需你回原文裁决；不自动改任何档案。"
  };
}
