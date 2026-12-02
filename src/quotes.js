// LifeOS · 今日一句（2026-11-13；2026-12-01 加 AI 提取）
// 每天一句，按北京日期确定；不存“已读”状态，不重复推送。
// 句子存在 lifeos_quote；用户自己的摘抄优先由导入入口写入。
//
// 2026-12-01 Owner：粘贴的摘抄常常是「一段话」而不是「一句句」——
// 里面有提问、有过渡、有被换行截断的半句。光靠标点切会切出一堆碎渣，
// 所以主路径改成 AI 提取，标点切分退成兜底（AI 不可用时仍能入库）。

import { callModel } from "./model-router.js";

const FALLBACK = { text: "少抽一根，也是赢。", source: "自订", tags: "戒烟" };

const MIN_LEN = 4;          // 短于此不成句（「好。」「加油」）
const MAX_LEN = 200;        // 规则切分的上限：太长说明整段没标点，宁可不收
const MAX_LEN_AI = 300;     // AI 提取允许稍长：它给的是「完整一句」，不是标点碎片
const MAX_QUOTES = 300;     // 单次入库上限
const AI_CHUNK = 3000;      // 每次喂给模型的字数
const AI_CHUNKS = 6;        // 单次最多几刀（防 subrequest 超限）

// 一段里的单行清洗：去编号、列表符、引用号、首尾引号。规则与 AI 两条路共用。
function cleanLine(s) {
  let t = String(s || "").trim();
  if (!t) return "";
  if (/^#{1,6}\s/.test(t)) return "";              // 标题不是摘抄
  t = t.replace(/^>\s*/, "");                       // 引用符号
  t = t.replace(/^\s*(?:[-*•·]|\d+[.、)）]|[（(]\d+[）)]|第\s*\d+\s*[条句])\s*/, "");
  t = t.replace(/^[“”"'‘’「」『』]+/, "").replace(/[“”"'‘’「」『』]+$/, "");
  t = t.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (/^https?:\/\//i.test(t)) return "";
  return t;
}

// 候选列表 → 去重、限长、限条数。返回 { quotes, tooShort, tooLong, duplicate, truncated }
export function normalizeQuotes(list, opts = {}) {
  const maxLen = Number(opts.maxLen) > 0 ? Number(opts.maxLen) : MAX_LEN;
  const seen = new Set();
  const quotes = [];
  let tooShort = 0, tooLong = 0, duplicate = 0, dropped = 0;
  for (const c of Array.isArray(list) ? list : []) {
    const s = cleanLine(typeof c === "string" ? c : (c && c.text));
    if (!s) { dropped++; continue; }
    if (s.length < MIN_LEN) { tooShort++; continue; }
    if (s.length > maxLen) { tooLong++; continue; }
    if (seen.has(s)) { duplicate++; continue; }
    seen.add(s);
    quotes.push(s);
  }
  return {
    quotes: quotes.slice(0, MAX_QUOTES),
    total: Math.min(quotes.length, MAX_QUOTES),
    tooShort, tooLong, duplicate, dropped,
    truncated: quotes.length > MAX_QUOTES
  };
}

// 兜底路径：一段摘抄 → 一句一句。按中文/英文句末标点和换行切；去掉编号、列表符和空行。
// 太长的不硬拆（可能拆坏原意），先跳过并在返回里报数量。
export function splitQuoteText(input) {
  const raw = String(input || "").replace(/\r\n?/g, "\n");
  const chunks = raw.split(/(?<=[。！？!?；;])|\n+/);
  const r = normalizeQuotes(chunks, { maxLen: MAX_LEN });
  r.mode = "rule";
  return r;
}

// 喂模型前先按空行/长度切成小块，避免一次塞进超长文本被截。
export function chunkQuoteText(input, size = AI_CHUNK, cap = AI_CHUNKS) {
  const raw = String(input || "").replace(/\r\n?/g, "\n").trim();
  if (!raw) return { chunks: [], droppedChars: 0 };
  const paras = raw.split(/\n{2,}/);
  const out = [];
  let buf = "";
  for (const p of paras) {
    if ((buf + "\n\n" + p).length > size && buf) { out.push(buf); buf = p; }
    else buf = buf ? buf + "\n\n" + p : p;
    while (buf.length > size * 1.4) { out.push(buf.slice(0, size)); buf = buf.slice(size); }
  }
  if (buf) out.push(buf);
  const kept = out.slice(0, cap);
  return { chunks: kept, droppedChars: out.slice(cap).join("").length, droppedChunks: Math.max(0, out.length - kept.length) };
}

const EXTRACT_SYSTEM = [
  "你在帮一个人把随手粘贴的摘抄整理成「今日一句」的候选库。",
  "规则：",
  "1. 只挑值得反复读、离开上下文也能独立成立的话。",
  "2. 跳过提问、标题、章节名、纯过渡语、寒暄、表情符号。",
  "3. 保留原文用词，逐字照抄。不要改写、不要总结、不要润色、不要把两句拼成一句。",
  "4. 原文因为换行断成半句的，把半句接回完整的一句。",
  "5. 逗号结尾但下一行明显是它的下半句，合并成一句。",
  "6. 同一层意思只留最好的一条，不要重复。",
  "7. 每句 4~300 字。整段都是废话就返回空数组。",
  "只输出 JSON 字符串数组，不要解释、不要代码块围栏。例：[\"沉肩坠肘，嘴角微翘。\"]"
].join("\n");

// 模型的回复 → 数组。容错：围栏、前后废话、对象数组。
export function parseQuoteJson(text) {
  const s = String(text || "").trim()
    .replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const a = s.indexOf("["), b = s.lastIndexOf("]");
  if (a < 0 || b <= a) return null;
  try {
    const v = JSON.parse(s.slice(a, b + 1));
    return Array.isArray(v) ? v : null;
  } catch {
    // 模型偶尔漏逗号/多尾逗号，退一行一行抠
  }
  const inner = s.slice(a + 1, b);
  const rows = inner.split(/\n+/).map((x) => cleanLine(x.replace(/,\s*$/, "").replace(/^["“”]\s*/, ""))).filter(Boolean);
  return rows.length ? rows : null;
}

// 主路径：AI 提取候选。不落库，只回给前端挑。
// call 可注入（测试用），默认走日常免费链。
export async function extractQuotes(env, text, opts = {}) {
  const raw = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!raw) return { ok: true, mode: "empty", quotes: [] };
  const call = typeof opts.call === "function" ? opts.call : (e, a) => callModel(e, a);
  const { chunks, droppedChunks } = chunkQuoteText(raw);
  const candidates = [];
  let aiErrors = 0, aiAnswered = false;
  for (const c of chunks) {
    try {
      const r = await call(env, {
        messages: [
          { role: "system", content: EXTRACT_SYSTEM },
          { role: "user", content: c.slice(0, AI_CHUNK * 1.4) }
        ],
        maxTokens: 1600, temperature: 0, timeoutMs: 25000, freeOnly: true, task: "quote_split", role: "small"
      });
      const arr = parseQuoteJson(r && r.text);
      if (arr) { aiAnswered = true; candidates.push(...arr); }
      else aiErrors++;
    } catch (e) {
      aiErrors++;
      console.warn("quote_ai_error", String(e).slice(0, 160));
    }
  }
  // AI 一句都没提出（明确返回空数组）→ 如实回 0 句，不硬凑。
  if (aiAnswered && !candidates.length) {
    return { ok: true, mode: "ai", quotes: [], total: 0, tooShort: 0, tooLong: 0, duplicate: 0, truncated: false, ai_failed: aiErrors > 0 };
  }
  // AI 全挂（没接上/回话解析不出）→ 退回标点切分，保证「能进库」这条底线不破。
  if (!candidates.length) {
    const fb = splitQuoteText(raw);
    return Object.assign(fb, {
      ok: true, mode: "rule",
      ai_failed: true,
      note: chunks.length > 0 && aiErrors === chunks.length
        ? "AI 这次没接上，已按标点粗分，可以先存，回头再试"
        : "没提取出句子，已按标点粗分"
    });
  }
  const norm = normalizeQuotes(candidates, { maxLen: MAX_LEN_AI });
  return Object.assign(norm, {
    ok: true, mode: "ai",
    ai_failed: aiErrors > 0,
    partial_chunks: droppedChunks || 0
  });
}

// 入库：quotes 给了就用它（前端勾选后的结果），否则回退解析 text。
export async function importQuotes(env, text, opts = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const fromList = Array.isArray(opts.quotes) || Array.isArray(text);
  const parsed = fromList
    ? normalizeQuotes(Array.isArray(opts.quotes) ? opts.quotes : text, { maxLen: MAX_LEN_AI })
    : splitQuoteText(text);
  if (!parsed.quotes.length) return Object.assign({ ok: true, added: 0 }, parsed);
  let added = 0;
  const now = new Date().toISOString();
  const source = String((fromList && opts.source) || "摘抄").slice(0, 40);
  try {
    for (let i = 0; i < parsed.quotes.length; i += 40) {
      const chunk = parsed.quotes.slice(i, i + 40);
      const stmts = chunk.map((q) => env.DB.prepare(
        "INSERT OR IGNORE INTO lifeos_quote (text,source,tags,enabled,created_at) VALUES (?1,?2,'',1,?3)"
      ).bind(q, source, now));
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
