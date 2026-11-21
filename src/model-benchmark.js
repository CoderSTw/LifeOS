// 免费模型实测台（2026-11-21）
// 目的：用同一份真实档案样本，逐条钉住免费通道跑多类任务，比较能否出结构化条目、耗时和失败原因。
// 只读：不写任何业务表、不改游标、不触发冷却写入之外的状态（callModel 自身的健康记忆照常）。
// 合成任务不进档案、不代表已确认事实——这只是一个选型的测量工具。
//
// 2026-11-21 扩展为多任务矩阵：
//   原来的 narrative / digest 两项保留不动（历史结果、旧测试都依赖它们）。
//   新增 classify / keywords / qa / polish / json / reasoning / rewrite 七项，
//   每项都用 BENCH_KEYS 同一组通道、同一份样本、公开判分规则跑一遍。
//   判分只看"能不能按要求输出"和"关键得分点命中没有"，不凭主观印象打分。
import { NARRATIVE_SYSTEM, parseJsonArray, verifyNarrativeItems, digestSkipSql, NARRATIVE_SOURCE_PRIORITY_SQL } from "./daily-batch.js";
import { callModel, FREE_CHAIN, GENERAL_CHAIN } from "./model-router.js";

// 覆盖免费池里所有配置好的通道；不预设谁行谁不行。
// 2026-11-21 补齐 workbuddy-free / radeon-qwen：用户明确要求"不要躺在那里不做事"，
// 只测常用 9 条会让另外两条永远没有证据。上限相应从 12 提到 16。
export const BENCH_KEYS = [
  "zhipu-free",
  "workbuddy-flash",
  "qwen-gw-auto",
  "workbuddy-free",
  "siliconflow-free",
  "modelscope-free",
  "openrouter-free",
  "tencent-mimo-free",
  "radeon-deepseek",
  "workersai-llama",
  "radeon-qwen"
];
// 所有可钉住的通道清单（给面板/调用方用，避免重复维护）
export const BENCH_KEYS_ALL = BENCH_KEYS.slice();
export const BENCH_TASKS = ["narrative", "digest", "classify", "keywords", "qa", "polish", "json", "reasoning", "rewrite"];

// 短摘要样本：用来判断某个通道适合"长抽取"还是只适合"短活"。
const DIGEST_SYSTEM = "你是档案摘要器。只输出一句不超过30字的中文摘要，不要解释、不要JSON。";

// ---- 多任务样本的公开判分规则 ----
// 每条任务自带 system/user 提示词与命中词；score 用"命中几个关键点"算，满分 = 关键点数。
// 关键点全部来自下面写死的样本，不来自模型输出，避免循环论证。
const TASKS = {
  classify: {
    system: "你是意图分类器。只输出 RECORD、QUERY、TASK 三个英文大写词之一，不要任何解释。",
    user: "判断这句话的意图：帮我查一下我大学学的是什么专业",
    expects: ["QUERY"],
    check: (t) => {
      const s = String(t || "").trim().toUpperCase();
      const m = s.match(/\b(RECORD|QUERY|TASK)\b/);
      return { score: m && m[1] === "QUERY" ? 1 : 0, detail: m ? m[1] : "no_label" };
    },
    maxTokens: 20
  },
  keywords: {
    system: "你是关键词提取器。只输出 3 个中文关键词，用顿号分隔，不要解释。",
    user: "11月7日演唱会后喝多了，头痛难受，决定戒酒并准备戒烟。",
    expects: ["演唱会", "戒酒", "戒烟"],
    check: (t) => {
      const s = String(t || "");
      const hit = TASKS.keywords.expects.filter((k) => s.includes(k));
      return { score: hit.length, detail: hit.join("、") || "none" };
    },
    maxTokens: 60
  },
  qa: {
    // 档案问答：答案必须来自上下文，不许凭常识编。
    // 判分修正（2026-11-21）："工作到 2018 年 1 月"已经是完整答案，不能因为没写"辞职"扣分；
    // 写"2018 年 1 月"里带空格也应算命中，所以先去掉空白再比对。
    system: "只根据给定材料回答问题，材料没写就说'材料未提及'，不要凭常识补充。",
    user: "材料：王磊 2017 年 6 月入职卡巴，2018 年 1 月辞职。\n问：王磊在卡巴工作到什么时候？",
    expects: ["2018", "1月"],
    check: (t) => {
      const s = String(t || "").replace(/\s+/g, "");
      const hit = TASKS.qa.expects.filter((k) => s.includes(k));
      return { score: hit.length, detail: hit.join("、") || "none" };
    },
    maxTokens: 100
  },
  polish: {
    system: "你是中文润色器。只输出润色后的一句话，不要解释、不要加前后缀。",
    user: "把这句口语改成一句简洁书面语：我昨天晚上肚子疼没去吃饭。",
    expects: ["腹痛", "未", "餐"],
    check: (t) => {
      const s = String(t || "");
      const hit = TASKS.polish.expects.filter((k) => s.includes(k));
      return { score: hit.length, detail: hit.join("、") || s.slice(0, 40) };
    },
    maxTokens: 80
  },
  json: {
    system: "你只输出合法 JSON 对象，不要 Markdown 代码块、不要解释。格式：{\"events\":[{\"date\":\"11-07\",\"action\":\"...\"}]}",
    // 判分修正（2026-11-21）：材料没给年份，模型猜 2023/2025/2026 都算它编的。
    // 任务改成只抽"11-07 + 戒酒"，考的是 JSON 合法性与字段抽取，不考猜年份。
    user: "11月7日演唱会后喝多了，决定戒酒。抽取成上述 JSON。",
    expects: ["events", "11-07", "戒酒"],
    check: (t) => {
      const s = String(t || "").replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      let obj = null;
      try { obj = JSON.parse(s); } catch { return { score: 0, detail: "invalid_json" }; }
      const text = JSON.stringify(obj);
      const hit = TASKS.json.expects.filter((k) => text.includes(k));
      return { score: hit.length, detail: hit.join("、") || "keys_missing" };
    },
    maxTokens: 150
  },
  reasoning: {
    // 轻量推理：不给多步算术，避免把"推理能力"和"英文数字理解"混为一谈。
    system: "只回答最终数字，不要展示推理过程。",
    user: "一周有 7 天。我连续睡了 3 天，还差几天才满一周？只回答数字。",
    expects: ["4"],
    check: (t) => {
      const s = String(t || "").trim();
      const m = s.match(/\d+/);
      return { score: m && m[0] === "4" ? 1 : 0, detail: m ? m[0] : "no_number" };
    },
    maxTokens: 20
  },
  rewrite: {
    system: "你是查询改写器。只输出改写后的一句话，不要解释。",
    user: "把口语问句改成便于档案检索的书面问句：我大学学啥的来着",
    expects: ["大学", "专业"],
    check: (t) => {
      const s = String(t || "");
      const hit = TASKS.rewrite.expects.filter((k) => s.includes(k));
      return { score: hit.length, detail: hit.join("、") || "none" };
    },
    maxTokens: 60
  }
};

// 让外部（面板/测试）能读到判分口径，避免"分数怎么来的"变成黑箱。
export function benchmarkTaskRules() {
  return Object.keys(TASKS).map((id) => ({
    id, max_score: TASKS[id].expects.length, expects: TASKS[id].expects.slice(), max_tokens: TASKS[id].maxTokens
  }));
}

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
      // 2026-11-21 诊断：人物层为何 0 —— 必须能看到模型原始回复，
      // 否则「raw=0」分不清是空数组（模型主动不抽）还是解析失败（格式不对）。
      reply_head: r.ok ? String(r.text || "").trim().slice(0, 300) : null,
      // 完整回复长度 + 是否有闭合方括号：定位 raw=0 是解析失败还是真空数组。
      reply_len: r.ok ? String(r.text || "").length : 0,
      reply_closed: r.ok ? /\]/.test(String(r.text || "")) : false,
      reply_full: r.ok && opts.showFullReply ? String(r.text || "").slice(0, 4000) : null,
      detail: r.ok ? null : String(r.detail || "").slice(0, 180)
    });
  }
  return {
    ok: true, topic, sample_docs: docs.length, sample_chars: merged.length,
    // 诊断用：把真正发给模型的正文回传（仅 admin/只读令牌可见），不写任何业务表。
    sample_body: String(opts.showSample ? merged : "").slice(0, 2600),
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

// ============================================================
// 多任务矩阵（2026-11-21）
// 每个任务用同一份提示词逐条钉住通道，返回耗时、得分、命中点、失败码。
// 不写业务表；callModel 自身的冷却记忆照常生效——冷却中的通道如实返回 pinned_cooling，
// 这也是"现在能不能用"的一部分证据，不绕过它。
// ============================================================
export async function benchmarkTask(env, taskId, keys, opts = {}) {
  const task = TASKS[taskId];
  if (!task) return { ok: false, code: "unknown_task", task: taskId, available_tasks: Object.keys(TASKS) };
  const want = Array.isArray(keys) && keys.length ? keys.slice(0, 16) : BENCH_KEYS;
  const results = [];
  for (const key of want) {
    const t0 = Date.now();
    const r = await callModel(env, {
      messages: [{ role: "system", content: task.system }, { role: "user", content: task.user }],
      maxTokens: task.maxTokens, temperature: 0,
      pinProvider: String(key).slice(0, 40), freeOnly: true,
      timeoutMs: Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 60000
    });
    const text = r.ok ? String(r.text || "").trim() : "";
    const judged = r.ok ? task.check(text) : { score: 0, detail: "call_failed" };
    results.push({
      key: String(key),
      ok: !!r.ok,
      code: r.code || null,
      ms: Date.now() - t0,
      provider: r.provider || null,
      model: r.model || null,
      score: judged.score,
      max_score: task.expects.length,
      hit: judged.detail,
      text: text.slice(0, 120),
      detail: r.ok ? null : String(r.detail || "").slice(0, 180)
    });
  }
  return {
    ok: true, task: taskId, max_score: task.expects.length,
    expects: task.expects.slice(), rules: benchmarkTaskRules().find((x) => x.id === taskId),
    results
  };
}

// 一次跑完整任务矩阵（可选只跑部分任务 / 部分通道）。
// 每个任务之间不做冷却清理——真实生产就是这样，上一任务触发的冷却会影响下一任务，
// 这正好暴露"谁一动就冷却、谁一直稳定"的差异。
export async function benchmarkMatrix(env, tasks, keys, opts = {}) {
  const list = Array.isArray(tasks) && tasks.length ? tasks.filter((t) => !!TASKS[t]).slice(0, 16) : Object.keys(TASKS);
  const out = {};
  // 2026-11-21 实测教训：Cloudflare 单次 Worker invocation 有 subrequest 上限，
  // 一次跑 7 任务 × 11 通道会撞 "Too many subrequests by single Worker invocation"，
  // 后几个任务全部失败——那不是模型能力问题，是测量工具自己超预算。
  // 客户端应一次只传一个 task；这里再保底限制：单 invocation 最多 12 次调用。
  const perInvocationCap = Number(opts.perInvocationCap) > 0 ? Number(opts.perInvocationCap) : 12;
  let spent = 0;
  for (const t of list) {
    if (spent >= perInvocationCap) {
      out[t] = { ok: false, code: "matrix_cap_reached", task: t, results: [] };
      continue;
    }
    const room = perInvocationCap - spent;
    out[t] = await benchmarkTask(env, t, Array.isArray(keys) && keys.length ? keys.slice(0, room) : BENCH_KEYS.slice(0, room), opts);
    spent += ((out[t] && out[t].results) || []).length;
  }
  const summary = {};
  for (const t of list) {
    const rs = (out[t] && out[t].results) || [];
    summary[t] = rs.filter((x) => x.ok).map((x) => ({
      key: x.key, score: x.score, max: x.max_score, ms: x.ms,
      rate: Math.round((x.score / x.max_score) * 100) / 100
    })).sort((a, b) => (b.rate - a.rate) || (a.ms - b.ms));
  }
  return { ok: true, mode: "matrix", tasks: list, results: out, summary };
}
