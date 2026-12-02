// 云端视觉识别（2026-12-02 U-047 B方案：OCR 主引擎换硅基流动 OCR 特化模型）
//
// 铁律不变：图片只在请求内存里走一程。识别完立即丢弃，不写 D1 / R2 / KV，
// 不进档案库，不落任何对象存储。库里仍然只有 md。
// 流向变化（BACKLOG R-004，Owner 拍板「我的隐私没什么不能泄露的」）：
//   auto/text 模式的原图会过路硅基流动（国内云厂商）GPU 推理，
//   官方政策「不存储业务输入输出、不训练、推理后即销毁」；food 模式仍只走 Workers AI。
//
// 引擎链（报告 2026-12-02-B方案云端OCR可行性 §3.1）：
//   auto/text → ① 硅基流动 PaddleOCR-VL-1.5（OmniDocBench v1.5 94.5%，SOTA）
//             → ② 硅基流动 DeepSeek-OCR（对照位，输出带 <|ref|> 定位标记需剥离）
//             → ③ Workers AI llama-3.2-11b-vision（旧实现原样保留做末位兜底——
//                它的响应可能是已解析成对象的 JSON，model-router 的 workersAiResult
//                读不了这种形状，所以兜底绝不走 callModel，保留 answerOf 直连）
//   food      → Workers AI llama-3.2-11b-vision（OCR 特化模型不认菜，不能估热量）
// 摘要/关键词：OCR 模型只管转文字。auto 模式先本地关键词命中（零调用），
//   未命中才用 task:"digest" 免费文本链补一次 summary/keywords（≤260 token）。
//
// 台账口径：OCR 三候选 skipUsageLog:true——不进 ai_calls / 成本面板；
//   可见性靠 intake/ocr-probe 探针 + console.warn。富化那一次调用照常进台账（task=digest）。

import { callModel, providerConfig } from "./model-router.js";

// Workers AI 绑定上的通用视觉模型：food 引擎 + 末位兜底（2026-11-30 实测选定）。
export const VISION_MODEL = "@cf/meta/llama-3.2-11b-vision-instruct";
const MAX_IMAGE_CHARS = 4 * 1024 * 1024;
// OCR 一次整页文档 2–4k token 输出，4096 是硅基流动侧安全的单次上限。
const OCR_MAX_TOKENS = 4096;
const OCR_TIMEOUT_MS = 30000;

// OCR 特化候选：只给 vision 用，绝不进 FREE_CHAIN / GENERAL_CHAIN / SMALL_CHAIN——
// 不然普通文本问答的降级链里会混进一个把图当输入的通道。
// modelPin:true：SILICONFLOW_MODEL 是 Qwen3-8B 的 env 覆盖槽，OCR 通道被它带跑就全错。
const OCR_CANDIDATES = [
  {
    key: "siliconflow-ocr",
    provider: "siliconflow",
    model: "PaddlePaddle/PaddleOCR-VL-1.5",
    modelPin: true,
    label: "硅基流动 PaddleOCR-VL-1.5（L0 免费档）",
    tier: "free",
    timeoutMs: OCR_TIMEOUT_MS
  },
  {
    key: "siliconflow-ocr2",
    provider: "siliconflow",
    model: "deepseek-ai/DeepSeek-OCR",
    modelPin: true,
    label: "硅基流动 DeepSeek-OCR（对照位）",
    tier: "free",
    timeoutMs: OCR_TIMEOUT_MS
  }
];

// 官方短指令（2026-12-02 抓自两家官方文档）：
// PaddleOCR-VL 文档解析模式用纯提取指令；DeepSeek-OCR 要求 grounding 前缀才走纯 OCR。
const PADDLE_OCR_PROMPT = "Extract the text in the image.";
const DEEPSEEK_OCR_PROMPT = "<image>\n<|grounding|>OCR this image.";

const AUTO_PROMPT = [
  "你在帮用户把手机照片整理进个人知识库。判断图片类型，只输出一个 JSON 对象，不要任何多余文字或解释。",
  "规则：",
  "1. 如果图片上有清晰可读的文字（文档、票据、体检报告、网页、手写），输出：",
  '{"kind":"text","text":"完整识别出的文字，保留原有换行和段落","summary":"一句话说这段在讲什么","keywords":["具体的事或主题1","具体的事或主题2","具体的事或主题3"]}',
  "2. 如果图片是饭菜、食物、外卖或饮料，输出：",
  '{"kind":"food","title":"简短菜名","items":[{"name":"食材","portion":"估计份量"}],"method":"做法简述","kcal":"480-650","note":"一句估算依据"}',
  "3. 既不是文字也不是食物，输出：",
  '{"kind":"none","reason":"一句话说明"}',
  "注意：kcal 必须是「下限-上限」的热量区间，例如 480-650，不要给单一数字。",
  "keywords 要写具体的事，例如「看牙」「尿酸」「老王」，不要写「待办」「感悟」这种抽象大类。",
  "份量只能估，不要编造精确克数。只输出 JSON。"
].join("\n");

const TEXT_PROMPT = [
  "把图片上的所有文字完整转录出来，保留原有换行和段落。",
  "只输出文字本身，不要解释、不要加引号、不要说「图片中的文字是」。",
  "如果看不清某个字，用 □ 代替，不要猜测。"
].join("\n");

const FOOD_PROMPT = [
  "识别这张饭菜照片，只输出一个 JSON 对象，不要任何多余文字。",
  '格式：{"title":"简短菜名","items":[{"name":"食材","portion":"估计份量"}],"method":"做法简述","kcal":"480-650","note":"一句估算依据"}',
  "kcal 必须是「下限-上限」的区间，例如 480-650。照片看不到重量，只能估区间，不要给单一数字。",
  "如果这不是食物照片，输出：{\"kind\":\"none\",\"reason\":\"一句话说明\"}。"
].join("\n");

// auto 模式的富化兜底：OCR 只出正文，这条提示词让免费文本链补摘要/关键词。
const ENRICH_PROMPT = [
  "根据下面的档案正文，只输出一个 JSON 对象，不要任何多余文字：",
  '{"summary":"一句话说这段在讲什么","keywords":["具体的事或主题1","具体的事或主题2","具体的事或主题3"]}',
  "keywords 要写具体的事，例如「看牙」「尿酸」「老王」，不要写「待办」「感悟」这种抽象大类。只输出 JSON。"
].join("\n");

function s(v, n = 4000) {
  return String(v === undefined || v === null ? "" : v).slice(0, n);
}

function extractJson(text) {
  const raw = String(text || "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced ? fenced[1] : "", raw];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === "object") return parsed;
    } catch {}
  }
  return null;
}

function kcalRange(value) {
  const raw = s(value, 40);
  const m = raw.match(/(\d{2,5})\s*[-~～至到]\s*(\d{2,5})/);
  if (!m) return "";
  const lo = Number(m[1]);
  const hi = Number(m[2]);
  if (!lo || !hi || hi < lo || lo < 20 || hi > 5000) return "";
  return lo + "～" + hi;
}

function cleanKeywords(value) {
  const arr = Array.isArray(value) ? value : String(value || "").split(/[,，、\s]/);
  return arr.map((x) => s(String(x).replace(/^#/, "").trim(), 24))
    .filter(Boolean).slice(0, 6);
}

function normalizeAnswer(answer, mode) {
  const raw = String(answer || "").trim();
  if (mode === "text") {
    if (!raw) return { ok: false, error: "vision_empty" };
    return { ok: true, kind: "text", text: raw, engine: "vision" };
  }
  const j = extractJson(raw);
  if (!j) {
    if (mode === "food") return { ok: false, error: "vision_bad_format" };
    if (!raw) return { ok: false, error: "vision_empty" };
    return { ok: true, kind: "text", text: raw, engine: "vision" };
  }
  if (j.kind === "none") return { ok: false, error: "vision_not_recognizable", reason: s(j.reason, 200) };
  if (j.kind === "text" || (!j.kind && j.text)) {
    const text = s(j.text, 20000).trim();
    if (!text) return { ok: false, error: "vision_empty" };
    return {
      ok: true, kind: "text", text, engine: "vision",
      summary: s(j.summary, 160), keywords: cleanKeywords(j.keywords)
    };
  }
  if (j.kind === "food" || (!j.kind && (j.items || j.kcal))) {
    const items = Array.isArray(j.items)
      ? j.items.map((it) => ({
          name: s(it && it.name, 80),
          portion: s(it && it.portion, 80)
        })).filter((it) => it.name).slice(0, 20)
      : [];
    return {
      ok: true, kind: "food", engine: "vision",
      title: s(j.title, 80) || "饭菜",
      items,
      method: s(j.method, 200),
      kcal: kcalRange(j.kcal),
      note: s(j.note, 300)
    };
  }
  return { ok: false, error: "vision_bad_format" };
}

export function buildFoodMd(result = {}) {
  const lines = [];
  const title = s(result.title, 80) || "饭菜";
  lines.push("## " + title);
  lines.push("");
  const items = Array.isArray(result.items) ? result.items : [];
  if (items.length) {
    lines.push("食材与份量：" + items.map((it) => {
      const p = s(it && it.portion, 80);
      return s(it && it.name, 80) + (p ? "（约" + p + "）" : "");
    }).join("、"));
    lines.push("");
  }
  if (s(result.method, 200)) {
    lines.push("做法：" + s(result.method, 200));
    lines.push("");
  }
  const kcal = kcalRange(result.kcal);
  lines.push("热量：" + (kcal ? kcal + " kcal" : "暂无法估算") + "（由照片估算）");
  if (s(result.note, 300)) {
    lines.push("");
    lines.push("估算依据：" + s(result.note, 300));
  }
  return lines.join("\n").trim();
}

function answerOf(res) {
  const v = res && (res.answer !== undefined ? res.answer : res.response);
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  // llama-vision 会把遵循 JSON 的输出直接解析成对象，不能再 String() 成 [object Object]。
  return JSON.stringify(v);
}

// DeepSeek-OCR grounding 输出的真实结构（2026-12-02 生产探针实测）：
//   <|ref|>识别正文<|/ref|><|det|>[[坐标]]<|/det|>
// 正文在 ref 里、坐标在 det 里——只删 det 块和标记符本身，ref 的内容必须保留。
// （第一版把 <|ref|>…<|/ref|> 整段删掉，实测 248 字符剥成 0——这就是教训。）
function stripRefMarkers(text) {
  return String(text || "")
    .replace(/<\|det\|>[\s\S]*?<\|\/det\|>/gi, "")
    .replace(/<\|\/?ref\|>/gi, "")
    .replace(/<\|begin_of_image\|>|<\|end_of_image\|>/gi, "")
    .trim();
}

// callOnce 不透传 finish_reason，截断判定只能用 completion_tokens 顶格近似：
// 输出 token 数 ≥ 上限 → 几乎必然被 max_tokens 切过，如实标注让 Owner 知道「只识别到一半」。
// 注意 callModel 不回传本次生效的 max_tokens，所以只能拿我们发出去的那个上限比。
function isTruncated(r, cap) {
  const n = Number(cap) || 0;
  return !!(n && Number(r && r.completion_tokens) >= n);
}

// auto 模式的本地富化：正文里能命中生活关键词就不花模型调用。
// 命中词直接当 keywords，summary 由命中词拼一句——零延迟、零 token、够用。
const LOCAL_HINTS = [
  "体检", "报告", "尿酸", "血糖", "血压", "处方", "病历", "诊断", "疫苗", "化验",
  "发票", "收据", "小票", "账单", "合同", "通知", "快递", "保单", "证件", "证书",
  "身份证", "护照", "驾驶证", "行驶证", "房产", "菜单", "说明书", "保修", "标签"
];

function localEnrich(text) {
  const raw = String(text || "").slice(0, 12000);
  if (!raw) return null;
  const hits = LOCAL_HINTS.filter((w) => raw.indexOf(w) >= 0).slice(0, 3);
  if (!hits.length) return null;
  return { summary: "照片内容与「" + hits[0] + "」相关", keywords: hits };
}

// 摘要/关键词的第二步：走现成的免费文本链（digest 路由，TASK_ROUTES 已配好）。
// freeOnly:true + 默认拒绝付费——普通路径绝不碰付费档（Owner 硬规则）。
async function enrichAuto(env, text) {
  try {
    const r = await callModel(env, {
      task: "digest",
      freeOnly: true,
      allowPaid: false,
      temperature: 0,
      maxTokens: 260,
      messages: [{ role: "user", content: ENRICH_PROMPT + "\n\n" + s(text, 12000) }]
    });
    if (!r || !r.ok) return null;
    const j = extractJson(r.text);
    if (!j) return null;
    const summary = s(j.summary, 160).trim();
    const keywords = cleanKeywords(j.keywords);
    return (summary || keywords.length) ? { summary, keywords } : null;
  } catch {
    return null; // 富化只是锦上添花，失败不影响正文入库
  }
}

// 经由 model-router 委托形态调一个 OCR 引擎（单候选）。
// probe:true  → 探针形态：不过 providerConfig 预筛（缺 Key 活到 callOnce 拿到
//               key_not_configured 的可执行缺项说明），不写冷却、不落台账。
// probe:false → 主链路形态：冷却照写（上游 429/5xx 后当日自动挪链尾，不再撞墙），
//               台账仍 skipUsageLog 关闭（OCR 用量不进成本面板，口径见文件头）。
async function runOcrEngine(env, cand, prompt, image, { probe, maxTokens }) {
  return callModel(env, {
    orderedCandidates: [cand],
    probe: probe === true,
    skipUsageLog: true,
    timeoutMs: cand.timeoutMs || OCR_TIMEOUT_MS,
    maxTokens: maxTokens || OCR_MAX_TOKENS,
    temperature: 0,
    messages: [{
      role: "user",
      content: [
        { type: "image_url", image_url: { url: image } },
        { type: "text", text: prompt }
      ]
    }]
  });
}

// 主体：图片只在本函数的局部变量里走一程，return 前不写任何存储。
export async function analyzeVision(env, body = {}) {
  const image = String(body.image || "");
  const mode = ["auto", "text", "food"].indexOf(String(body.mode || "auto")) >= 0
    ? String(body.mode || "auto") : "auto";
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    return { ok: false, error: "image_required" };
  }
  if (image.length > MAX_IMAGE_CHARS) return { ok: false, error: "image_too_large" };
  if (!env) return { ok: false, error: "vision_unavailable" };
  // food 只依赖 AI binding；auto/text 优先走硅基流动，binding 只在兜底时需要。
  const hasBinding = !!(env.AI && typeof env.AI.run === "function");
  if (mode === "food" && !hasBinding) return { ok: false, error: "vision_unavailable" };

  const attempts = [];

  // ---- 食物模式：OCR 特化模型不认菜，必须留在通用视觉模型上（报告 §2 选型判断）----
  if (mode === "food") {
    let res;
    try {
      res = await env.AI.run(VISION_MODEL, {
        messages: [{
          role: "user",
          content: [
            { type: "text", text: FOOD_PROMPT },
            { type: "image_url", image_url: { url: image } }
          ]
        }],
        temperature: 0,
        max_tokens: 1400
      });
    } catch (e) {
      const reason = s(e && e.message ? e.message : e, 200);
      console.warn("vision_failed", VISION_MODEL, reason);
      return { ok: false, error: "vision_failed", reason };
    }
    const out = normalizeAnswer(answerOf(res), "food");
    if (!out.ok) {
      console.warn("vision_bad_response", VISION_MODEL, out.error, JSON.stringify(res).slice(0, 300));
      return out;
    }
    out.markdown = buildFoodMd(out);
    out.model = VISION_MODEL;
    return out;
  }

  // ---- auto / text：硅基流动 OCR 主链（①Paddle → ②DeepSeek），候选顺序即优先级 ----
  const basePrompt = mode === "text" ? TEXT_PROMPT : AUTO_PROMPT;
  const engines = OCR_CANDIDATES.map((cand) => ({
    cand,
    prompt: cand.key === "siliconflow-ocr2" ? DEEPSEEK_OCR_PROMPT : PADDLE_OCR_PROMPT
  }));

  for (const e of engines) {
    let r;
    try {
      r = await runOcrEngine(env, e.cand, e.prompt, image, { probe: false });
    } catch (err) {
      attempts.push({ key: e.cand.key, ok: false, code: "thrown", detail: s(err && err.message ? err.message : err, 160) });
      continue;
    }
    attempts.push({ key: e.cand.key, ok: !!r.ok, code: r.code || null, ms: r.ms || 0 });
    if (!r.ok) { console.warn("ocr_engine_failed", e.cand.key, r.code, s(r.detail, 160)); continue; }
    const raw = stripRefMarkers(r.text);
    if (!raw) { console.warn("ocr_engine_empty", e.cand.key); continue; }
    const truncated = isTruncated(r, OCR_MAX_TOKENS);
    if (truncated) console.warn("ocr_truncated", e.cand.key, r.completion_tokens, "≥", OCR_MAX_TOKENS);

    if (mode === "text") {
      // text 模式只要正文，不做富化（手机端直接贴进待确认 md）。
      return {
        ok: true, kind: "text", text: raw, engine: "ocr",
        model: r.model, provider: r.provider, label: r.label,
        truncated, fallback: false, attempts
      };
    }
    // auto 模式：OCR 正文 → 本地关键词 → （未命中）digest 链补 summary/keywords。
    const local = localEnrich(raw);
    const enriched = local || await enrichAuto(env, raw);
    return {
      ok: true, kind: "text", text: raw, engine: "ocr",
      model: r.model, provider: r.provider, label: r.label,
      truncated, fallback: false, attempts,
      summary: enriched ? enriched.summary : undefined,
      keywords: enriched ? enriched.keywords : undefined
    };
  }

  // ---- 末位兜底：Workers AI 旧引擎原样直连（不走 callModel，理由见文件头）----
  if (!hasBinding) {
    const last = attempts[attempts.length - 1] || {};
    return {
      ok: false, error: "vision_unavailable",
      reason: "OCR 引擎不可用且无 Workers AI 兜底：" + s(last.code || "no_route", 160),
      attempts
    };
  }
  try {
    const res = await env.AI.run(VISION_MODEL, {
      messages: [{
        role: "user",
        content: [
          { type: "text", text: basePrompt },
          { type: "image_url", image_url: { url: image } }
        ]
      }],
      temperature: 0,
      max_tokens: mode === "text" ? 2400 : 1400
    });
    attempts.push({ key: "workersai-vision", ok: true, code: null, ms: 0 });
    const out = normalizeAnswer(answerOf(res), mode);
    if (!out.ok) {
      console.warn("vision_bad_response", VISION_MODEL, out.error, JSON.stringify(res).slice(0, 300));
      out.attempts = attempts;
      return out;
    }
    if (out.kind === "food") out.markdown = buildFoodMd(out);
    out.engine = "vision";
    out.model = VISION_MODEL;
    out.fallback = true;
    out.attempts = attempts;
    return out;
  } catch (e) {
    const reason = s(e && e.message ? e.message : e, 200);
    console.warn("vision_failed", VISION_MODEL, reason);
    return { ok: false, error: "vision_failed", reason, attempts };
  }
}

// OCR 引擎点对点探针（kit 路由 intake/ocr-probe，Bearer / 访问钥同 analyze）。
// 用途：U-047 Batch 1 验收——「真 Key 直打 OCR 模型」这一步只有这里能定论：
// 免费档对非 paddle 客户端直调是否放行、响应形态、单次耗时、DeepSeek-OCR 现在是否还免费。
// probe:true：不写冷却、不落台账，跟 /api/ai/probe 的手动体检同一口径。
export async function probeOcrEngines(env, body = {}) {
  const image = String(body.image || "");
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    return { ok: false, error: "image_required" };
  }
  if (image.length > MAX_IMAGE_CHARS) return { ok: false, error: "image_too_large" };
  const cap = 512; // 探针只要样本，别为一张图烧 4096 token
  const engines = OCR_CANDIDATES.concat([{
    key: "workersai-vision",
    provider: "workersai",
    model: VISION_MODEL,
    modelPin: true,
    label: "Workers AI llama-3.2-vision（末位兜底）",
    tier: "free",
    timeoutMs: OCR_TIMEOUT_MS
  }]);
  const out = [];
  for (const cand of engines) {
    const prompt = cand.key === "siliconflow-ocr2" ? DEEPSEEK_OCR_PROMPT : PADDLE_OCR_PROMPT;
    const t0 = Date.now();
    // Workers AI 兜底位：必须直连 env.AI.run —— callWorkersAi 里的 workersAiResult
    // 读不了 llama-vision 特有的 {answer:…} / 对象形 response（2026-11-30 实测教训），
    // 走 callModel 会把明明可用的兜底误报成 empty_content。
    if (cand.provider === "workersai") {
      if (!hasBindingOf(env)) { out.push({ key: cand.key, model: cand.model, ok: false, code: "binding_missing" }); continue; }
      try {
        const res = await env.AI.run(VISION_MODEL, {
          messages: [{ role: "user", content: [
            { type: "text", text: AUTO_PROMPT },
            { type: "image_url", image_url: { url: image } }
          ] }],
          temperature: 0, max_tokens: 512
        });
        const text = answerOf(res);
        out.push({
          key: cand.key, model: cand.model, ok: !!text,
          code: text ? null : "empty_content", ms: Date.now() - t0,
          completion_tokens: null, chars: text.length,
          sample: s(text, 300)
        });
      } catch (err) {
        out.push({ key: cand.key, model: cand.model, ok: false, code: "thrown", ms: Date.now() - t0,
          sample: s(err && err.message ? err.message : err, 200) });
      }
      continue;
    }
    let r;
    try {
      r = await runOcrEngine(env, cand, prompt, image, { probe: true, maxTokens: cap });
    } catch (err) {
      r = { ok: false, code: "thrown", detail: s(err && err.message ? err.message : err, 200) };
    }
    // 失败时把 callOnce 抓到的上游原始响应体（400/401/404 的 message）也带出来——
    // callModel 聚合后的 detail 只有 label=code，看不到「为什么 400」，
    // 而模型 id 拼写 / 图像格式 / 免费档放行与否，全靠这句原文定论。
    const rawErr = r.ok ? "" : s(((r.attempts || []).slice(-1)[0] || {}).detail || r.detail, 400);
    out.push({
      key: cand.key,
      model: cand.model,
      ok: !!r.ok,
      code: r.code || null,
      ms: r.ms || (Date.now() - t0),
      completion_tokens: Number(r.completion_tokens) || null,
      chars: r.ok ? String(r.text || "").length : 0,
      sample: (r.ok ? stripRefMarkers(r.text) : rawErr).slice(0, 300)
    });
  }
  // workersai-vision 候选缺 binding 时 callOnce 自己回 binding_missing，不用另记一行。
  return { ok: out.some((x) => x.ok), engines: out };
}

function hasBindingOf(env) {
  return !!(env && env.AI && typeof env.AI.run === "function");
}

// 兼容旧路由：intake/vision-model 仍返回 binding 上的兜底模型 id。
// 当前主引擎 id 用 ocrModelId()（探针/日志用）。
export function visionModelId() { return VISION_MODEL; }
export function ocrModelId() {
  const cfg = OCR_CANDIDATES[0];
  return cfg ? cfg.model : VISION_MODEL;
}

// 部署前自检用：确认两条硅基流动 OCR 通道的 Key 配置状态（只回是否，不回值）。
export function ocrEngineConfig(env) {
  return OCR_CANDIDATES.map((c) => ({
    key: c.key,
    model: c.model,
    configured: !!providerConfig(env, c.provider)
  })).concat([{ key: "workersai-vision", model: VISION_MODEL, configured: hasBindingOf(env) }]);
}
