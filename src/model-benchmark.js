// 免费模型实测台（2026-11-21）
// 目的：用同一份真实档案样本，逐条钉住免费通道跑「叙事抽取」，比较能否出结构化条目、耗时和失败原因。
// 只读：不写任何业务表、不改游标、不触发冷却写入之外的状态（callModel 自身的健康记忆照常）。
// 合成任务不进档案、不代表已确认事实——这只是一个选型的测量工具。
import { NARRATIVE_SYSTEM, parseJsonArray, verifyNarrativeItems, digestSkipSql, NARRATIVE_SOURCE_PRIORITY_SQL } from "./daily-batch.js";
import { callModel } from "./model-router.js";

// 覆盖免费池里所有配置好的通道；不预设谁行谁不行。
export const BENCH_KEYS = [
  "zhipu-free",
  "siliconflow-free",
  "modelscope-free",
  "workersai-llama",
  "tencent-mimo-free",
  "radeon-deepseek",
  "openrouter-free",
  "qwen-gw-auto",
  "workbuddy-flash"
];

// 短摘要样本：用来判断某个通道适合"长抽取"还是只适合"短活"。
const DIGEST_SYSTEM = "你是档案摘要器。只输出一句不超过30字的中文摘要，不要解释、不要JSON。";

async function sampleDocs(env, topic) {
  try {
    if (!env.DB || !env.DB.prepare) return [];
    const r = await env.DB.prepare(
      "SELECT doc_id, title, category, substr(content, max(instr(content, ?1) - 300, 1), 1200) body FROM documents " +
      "WHERE COALESCE(deleted_at,'')='' AND canonical=1 AND quality_state IN ('verified','canonical') AND " +
      digestSkipSql() + " AND content LIKE ?2 ORDER BY " + NARRATIVE_SOURCE_PRIORITY_SQL + ", updated DESC LIMIT 2"
    ).bind(topic, "%" + topic + "%").all();
    return (r && r.results) || [];
  } catch { return []; }
}

export async function benchmarkNarrative(env, keys, opts = {}) {
  const want = Array.isArray(keys) && keys.length ? keys.slice(0, 12) : BENCH_KEYS;
  const topic = String(opts.topic || "王齐铭").slice(0, 20);
  const docs = await sampleDocs(env, topic);
  if (!docs.length) return { ok: true, code: "no_sample", topic, results: [] };

  const merged = docs.map((d) =>
    "【" + (d.category || "") + " · " + (d.title || "") + "】\n" + String(d.body || "")
  ).join("\n---\n").slice(0, 2600);

  const results = [];
  for (const key of want) {
    const t0 = Date.now();
    const r = await callModel(env, {
      messages: [
        { role: "system", content: NARRATIVE_SYSTEM },
        { role: "user", content: "主题：" + topic + "\n\n" + merged }
      ],
      maxTokens: 700, temperature: 0,
      pinProvider: String(key).slice(0, 40), freeOnly: true,
      timeoutMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 90000
    });
    const raw = r.ok ? (parseJsonArray(r.text) || []) : [];
    const valid = r.ok ? verifyNarrativeItems(raw, docs) : [];
    results.push({
      key: String(key),
      ok: !!r.ok,
      code: r.code || null,
      ms: Date.now() - t0,
      provider: r.provider || null,
      model: r.model || null,
      raw: raw.length,
      valid: valid.length,
      detail: r.ok ? null : String(r.detail || "").slice(0, 180)
    });
  }
  return {
    ok: true, topic, sample_docs: docs.length, sample_chars: merged.length,
    task: "narrative", results
  };
}

// 同一批通道跑短摘要，用来找"魔搭也能稳定干"的活。
export async function benchmarkDigest(env, keys, opts = {}) {
  const want = Array.isArray(keys) && keys.length ? keys.slice(0, 12) : BENCH_KEYS;
  const docs = await sampleDocs(env, String(opts.topic || "王齐铭").slice(0, 20));
  if (!docs.length) return { ok: true, code: "no_sample", results: [] };
  const body = String(docs[0].body || "").slice(0, 1800);
  const results = [];
  for (const key of want) {
    const t0 = Date.now();
    const r = await callModel(env, {
      messages: [
        { role: "system", content: DIGEST_SYSTEM },
        { role: "user", content: "【" + (docs[0].title || "") + "】\n" + body }
      ],
      maxTokens: 60, temperature: 0,
      pinProvider: String(key).slice(0, 40), freeOnly: true,
      timeoutMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 60000
    });
    results.push({
      key: String(key), ok: !!r.ok, code: r.code || null,
      ms: Date.now() - t0, provider: r.provider || null, model: r.model || null,
      text: r.ok ? String(r.text || "").slice(0, 80) : null,
      detail: r.ok ? null : String(r.detail || "").slice(0, 180)
    });
  }
  return { ok: true, task: "digest", sample_chars: body.length, results };
}
