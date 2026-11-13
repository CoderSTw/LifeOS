// LifeOS · 今日一句（2026-11-13）
// 每天一句，按北京日期确定；不存“已读”状态，不重复推送。
// 句子存在 lifeos_quote；用户自己的摘抄优先由导入脚本写入。

const FALLBACK = { text: "少抽一根，也是赢。", source: "自订", tags: "戒烟" };

// 一段摘抄 → 一句一句。按中文/英文句末标点和换行切；去掉编号、列表符和空行。
// 太长的不硬拆（可能拆坏原意），先跳过并在返回里报数量。
export function splitQuoteText(input) {
  const raw = String(input || "").replace(/\r\n?/g, "\n");
  const chunks = raw.split(/(?<=[。！？!?；;])|\n+/);
  const seen = new Set();
  const quotes = [];
  let tooShort = 0, tooLong = 0, duplicate = 0;
  for (let c of chunks) {
    let s = String(c || "").trim();
    if (!s) continue;
    if (/^#{1,6}\s/.test(s)) continue;            // 标题不是摘抄
    s = s.replace(/^>\s*/, "");                    // 引用符号
    s = s.replace(/^\s*(?:[-*•·]|\d+[.、)）]|[（(]\d+[）)]|第\s*\d+\s*[条句])\s*/, "");
    s = s.replace(/^[“”"'‘’「」『』]+/, "").replace(/[“”"'‘’「」『』]+$/, "");
    s = s.replace(/\s+/g, " ").trim();
    if (!s) continue;
    if (/^https?:\/\//i.test(s)) continue;
    if (s.length < 4) { tooShort++; continue; }
    if (s.length > 200) { tooLong++; continue; }
    if (seen.has(s)) { duplicate++; continue; }
    seen.add(s);
    quotes.push(s);
  }
  return {
    quotes: quotes.slice(0, 300),
    total: Math.min(quotes.length, 300),
    tooShort, tooLong, duplicate,
    truncated: quotes.length > 300
  };
}

export async function importQuotes(env, text) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const parsed = splitQuoteText(text);
  if (!parsed.quotes.length) return Object.assign({ ok: true, added: 0 }, parsed);
  let added = 0;
  const now = new Date().toISOString();
  try {
    for (let i = 0; i < parsed.quotes.length; i += 40) {
      const chunk = parsed.quotes.slice(i, i + 40);
      const stmts = chunk.map((q) => env.DB.prepare(
        "INSERT OR IGNORE INTO lifeos_quote (text,source,tags,enabled,created_at) VALUES (?1,'摘抄','',1,?2)"
      ).bind(q, now));
      const rs = await env.DB.batch(stmts);
      added += (rs || []).reduce((a, x) => a + Number((x && x.meta && x.meta.changes) || 0), 0);
    }
  } catch (e) {
    return Object.assign({ ok: false, code: "write_failed", detail: String(e).slice(0, 200) }, parsed);
  }
  return Object.assign({ ok: true, added, duplicate: parsed.duplicate + (parsed.quotes.length - added) }, parsed);
}

export async function quoteOfDay(env, date) {
  if (!env || !env.DB) return { ok: true, quote: FALLBACK, source: "fallback" };
  const d = String(date || "").slice(0, 10);
  try {
    const r = await env.DB.prepare(
      "SELECT id,text,source,tags FROM lifeos_quote WHERE enabled=1 ORDER BY id"
    ).all();
    const rows = (r && r.results) || [];
    if (!rows.length) return { ok: true, quote: FALLBACK, source: "fallback" };
    const n = Number(d.replace(/\D/g, "")) || 0;
    const q = rows[Math.abs(n) % rows.length];
    return { ok: true, quote: { text: q.text, source: q.source || "", tags: q.tags || "" }, source: "db" };
  } catch (e) {
    return { ok: true, quote: FALLBACK, source: "fallback", detail: String(e).slice(0, 120) };
  }
}
