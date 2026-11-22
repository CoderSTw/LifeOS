// P0-B · 回忆通读式咀嚼（2026-11-22）
//
// 与"主题浅嚼"的分工：
//   主题段（daily-batch.js NARRATIVE_TOPICS）按关键词取 1200 字窗口，回答"某个话题附近有什么"；
//   本模块按 lifeos_memoir_chunk 的整片原文（3000 字）逐片通读，回答"这 38 万字里到底有什么"，
//   覆盖率可计算（done+skipped / 总片数），啃完全部 pending 为止。
//
// 红线（与叙事段完全一致）：
//   · 只认原文明写的 quote——verifyNarrativeItems 逐字回该片正文比对，摘不出就丢；
//   · 模型输出一律 candidate/draft/pending，绝不写 pinned_facts、绝不自动生效；
//   · 确认权只在本人。chunk 状态 done 表示"嚼过"，不等于"抽出的条目被确认"。
//
// 本文件无副作用 import：不连库、不调模型，全部通过入参注入，纯函数可单测。
import { verifyNarrativeItems } from "./daily-batch.js";

// 提示词：明确要求输出该片里出现的人物/事件/时间/引语，且 quote 必须逐字可摘。
export const MEMOIR_CHEW_SYSTEM = [
  "你在通读一个人的中文回忆录原文片段，抽取其中「关于他自己的」人物与事件，补进人物表和时间线。",
  "只输出一个 JSON 数组，不要代码块、不要解释。每个元素：",
  '{"kind":"person" 或 "event","name":"人物名（kind=person 必填）",',
  '"relation":"原文写明的与他的关系（室友/女朋友/老师…），没写就空串",',
  '"title":"一句话事件标题≤30字（kind=event 必填）",',
  '"date":"原文明写的日期 YYYY-MM-DD / YYYY-MM / YYYY，没写空串，绝不推测",',
  '"quote":"支撑这条的原话，必须逐字出自给定正文",',
  '"note":"一句补充，没有空串"}',
  "铁律：",
  "1) quote 必须能在给定正文里逐字找到，找不到就别输出这条。",
  "2) 绝不新增原文没有的时间、人物、关系、因果；只抽他本人的事。",
  "3) 正文常是口述录音转写或表格行；引号内的原话、表格单元格、整行文字，只要逐字可摘都可作 quote。",
  "4) 没有可抽的就返回 []。宁可少给，也不要编。"
].join("\n");

// 把一片原文拼成给模型的 user 消息（带片序号，便于诊断哪一片出了什么）。
export function buildMemoirUser(chunk) {
  const c = chunk || {};
  const loc = c.doc_id ? "（出处 " + c.doc_id + " 第 " + (Number(c.seq) + 1) + " 片）" : "";
  return "回忆录片段" + loc + "：\n\n" + String(c.body || "").slice(0, 6000);
}

// 解析模型输出 + 逐字校验：复用叙事段同一套 verifyNarrativeItems，保证 quote 可溯源。
export function parseMemoirItems(text, chunk) {
  let raw = [];
  try {
    const t = String(text || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const j = JSON.parse(t);
    if (Array.isArray(j)) raw = j;
  } catch {}
  const docs = [{ doc_id: chunk && chunk.doc_id, title: chunk && chunk.title || "回忆录原文", category: "回忆录", body: chunk && chunk.body || "" }];
  return { raw: raw.length, items: verifyNarrativeItems(raw, docs) };
}

// 驱动一片：注入 doCall / shaHex / at，DB 由 env 提供。
// 返回统计给台账；任何异常都吞掉并把 chunk 标 skipped（不无限卡在同一片）。
export async function chewMemoirChunk(env, chunk, ctx = {}) {
  const st = { chunk_id: chunk && chunk.chunk_id, doc_id: chunk && chunk.doc_id, seq: chunk && chunk.seq,
    raw: 0, valid: 0, persons: 0, events: 0, dup: 0, status: "pending", model: "", fail: "" };
  const doCall = ctx.doCall, shaHex = ctx.shaHex;
  const at = ctx.at || new Date().toISOString();
  const chain = Array.isArray(ctx.chain) && ctx.chain.length ? ctx.chain : ["workersai-llama", "radeon-deepseek"];
  if (!env || !env.DB || !env.DB.prepare || typeof doCall !== "function" || typeof shaHex !== "function") {
    st.status = "skipped"; st.fail = "no_deps"; return st;
  }
  let res = null, lastFail = null;
  for (const pin of chain) {
    try {
      const r = await doCall({
        messages: [ { role: "system", content: MEMOIR_CHEW_SYSTEM }, { role: "user", content: buildMemoirUser(chunk) } ],
        maxTokens: 700, temperature: 0, pinProvider: pin
      });
      if (r && r.ok && r.text) { res = r; st.model = pin; break; }
      lastFail = r;
    } catch (e) { lastFail = { code: String(e && e.message || e).slice(0, 80) }; }
  }
  if (!res) {
    st.status = "skipped"; st.fail = (lastFail && lastFail.code) || "no_model";
    await markChunk(env, chunk, st.status, at);
    return st;
  }
  const { raw, items } = parseMemoirItems(res.text, chunk);
  st.raw = raw; st.valid = items.length;
  for (const it of items.slice(0, 8)) {
    try {
      const hash = await shaHex("memoir|" + it.kind + "|" + (it.name || it.title) + "|" + it.doc_id);
      const evidence = JSON.stringify([{ doc_id: it.doc_id, title: it.doc_title, category: it.doc_category,
        quote: it.quote, chunk_id: chunk.chunk_id, seq: chunk.seq }]);
      if (it.kind === "person") {
        const ex = await env.DB.prepare(
          "SELECT per_id FROM lifeos_person WHERE canonical_name=?1 AND COALESCE(deleted_at,'')='' LIMIT 1"
        ).bind(it.name).first();
        if (ex) { st.dup++; continue; }
        await env.DB.prepare(
          "INSERT INTO lifeos_person (per_id, canonical_name, display_name, aliases_json, relation, first_seen, " +
          "provenance, confidence, status, review_status, evidence_json, content_hash, created_at, updated_at) " +
          "VALUES (?1,?2,?2,'[]',?3,?4,'回忆录通读抽取（AI）','low','candidate','pending',?5,?6,?7,?7)"
        ).bind("PER-MEM-" + hash.slice(0, 12), it.name, it.relation || null, it.date || null, evidence, hash, at).run();
        st.persons++;
      } else {
        const ex = await env.DB.prepare(
          "SELECT event_id FROM lifeos_event WHERE title=?1 AND COALESCE(deleted_at,'')='' LIMIT 1"
        ).bind(it.title).first();
        if (ex) { st.dup++; continue; }
        const prec = it.date.length === 10 ? "day" : it.date.length === 7 ? "month" : it.date.length === 4 ? "year" : null;
        await env.DB.prepare(
          "INSERT INTO lifeos_event (event_id, title, date, date_precision, category, notes, status, provenance, " +
          "confidence, source_ref, review_status, evidence_json, content_hash, created_at, updated_at) " +
          "VALUES (?1,?2,?3,?4,?5,?6,'draft','回忆录通读抽取（AI）','low',?7,'pending',?8,?9,?10,?10)"
        ).bind("EVT-MEM-" + hash.slice(0, 12), it.title, it.date || null, prec,
          "回忆录通读·" + (chunk.doc_id || "L0"), it.note || it.quote, chunk.doc_id, evidence, hash, at).run();
        st.events++;
      }
    } catch {}
  }
  st.status = "done";
  await markChunk(env, chunk, "done", at);
  return st;
}

export async function markChunk(env, chunk, status, at) {
  try {
    await env.DB.prepare("UPDATE lifeos_memoir_chunk SET status=?1, done_at=?2 WHERE chunk_id=?3 AND status='pending'")
      .bind(status, at || new Date().toISOString(), chunk && chunk.chunk_id).run();
  } catch {}
}
