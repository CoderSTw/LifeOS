// LifeOS · 今日一句（2026-11-13）
// 每天一句，按北京日期确定；不存“已读”状态，不重复推送。
// 句子存在 lifeos_quote；用户自己的摘抄优先由导入脚本写入。

const FALLBACK = { text: "少抽一根，也是赢。", source: "自订", tags: "戒烟" };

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
