// AI 助理 L1 相关度判定（纯函数，可单测，不访问任何存储）。
//
// 背景：用户常把"请给出相关事件、时间和原始资料来源"这类指令写进问题。
// askTerms 会把「事件」「资料」也当检索词，而档案的事件 notes 里普遍含"事件"二字
// （126 条事件中 32 条含"事件"），于是无关事件与目标事件同分并列，
// 又因为事件 SQL 没有 ORDER BY、JS 排序稳定，最终按表顺序（≈时间顺序）取前 8 条，
// 1995/1997/2000 年的家庭事件就被塞进了考公问题的答案里。
//
// 这里只在助理 L1 快速路径上剔除这类"由提问方式带来的指令词"，
// 不改动 /api/ask 的检索口径（该通道已单独做过 A–D 验收）。

export const ASK_GENERIC_TERMS = new Set([
  "事件", "资料", "来源", "原始", "相关", "时间", "记录", "内容", "情况", "信息",
  "问题", "答案", "给出", "请给", "出相", "关事", "件和", "间和", "和原", "始资",
  "料来", "一下", "介绍", "说明", "回答", "帮我", "请问", "需要", "可以", "什么"
]);

// 主题词：长度 >=2、不是指令词、不是纯数字碎片（4 位年份要保留，用于命中 EVT-YYYY-…）。
export function topicTerms(terms) {
  return (terms || []).filter((t) => typeof t === "string" && t.length >= 2 &&
    !ASK_GENERIC_TERMS.has(t) && !(/^\d+$/.test(t) && t.length !== 4));
}

// 命中强度：匹配到的最长主题词长度。用于排序，让最相关的条目排在前面。
// 只排序、不删除——「考公」「公务员」这类 2—3 字词是真正有用的检索词，
// 按长度硬筛会把它们误杀；而「准备」命中的无关事件靠排序沉到底部即可。
export function matchStrength(source, topics) {
  const blob = [source && source.id, source && source.title, source && source.source_path, source && source.source_ref]
    .filter(Boolean).join(" ");
  let best = 0;
  for (const t of topics || []) if (blob.includes(t) && t.length > best) best = t.length;
  return best;
}

export function relevantSources(sources, topics) {
  const tt = topics || [];
  if (!tt.length) return [];
  return (sources || [])
    .map((s) => ({ s, k: matchStrength(s, tt) }))
    .filter((x) => x.k > 0)
    .sort((a, b) => b.k - a.k)
    .map((x) => x.s);
}
