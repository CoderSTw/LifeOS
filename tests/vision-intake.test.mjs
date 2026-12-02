// 云端视觉识别（U-047 B方案后）：OCR 主引擎 = 硅基流动 PaddleOCR-VL-1.5 / DeepSeek-OCR，
// 末位兜底 = Workers AI llama-3.2-vision（旧路径原样保留）。
// 零真 D1、零真网络：AI binding 用假对象注入，硅基流动用 globalThis.fetch 桩。
import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeVision, buildFoodMd, visionModelId, ocrModelId, probeOcrEngines } from "../src/vision-intake.js";

const PNG = "data:image/jpeg;base64," + "A".repeat(200);
// 长度 ≥16 才会被 providerConfig 当成真 Key（<16 是防呆垃圾值判定）。
const KEY = "sk-test-siliconflow-0123456789";

function envWith(answer, extra = {}) {
  const calls = [];
  return {
    calls,
    AI: {
      run: async (model, input) => {
        calls.push({ model, input });
        return { answer, finish_reason: "stop" };
      }
    },
    ...extra
  };
}

// fetch 桩：按请求体里的 model 字段分发响应；每个响应都是 OpenAI chat completion 形状。
// responders: { "PaddlePaddle/PaddleOCR-VL-1.5": fn | {status, body} }，未命中回 404。
function stubFetch(responders) {
  const reqs = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    let body = {};
    try { body = JSON.parse(opts.body || "{}"); } catch {}
    reqs.push({ url, body, headers: opts.headers || {} });
    const r = responders[body.model];
    if (!r) return resp(404, { error: { message: "no stub for " + body.model } });
    if (typeof r === "function") return r(body, reqs.length - 1);
    return resp(r.status || 200, r.body);
  };
  return {
    reqs,
    restore() { globalThis.fetch = original; }
  };
}

function resp(status, obj) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(obj)
  };
}

function ocrResp(model, content, completionTokens = 300) {
  return resp(200, {
    choices: [{ message: { content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1200, completion_tokens: completionTokens }
  });
}

const ocrEnv = (extra = {}) => envWith("不应被首选", { SILICONFLOW_API_KEY: KEY, ...extra });

// ---------------------------------------------------------------- 主链路

test("PaddleOCR-VL-1.5 首选命中：auto 正文到手，走 OCR 引擎而不是 binding", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "尿酸 420 umol/L\n参考区间 208-428")
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "text");
    assert.match(r.text, /尿酸 420/);
    assert.equal(r.engine, "ocr");
    assert.equal(r.model, "PaddlePaddle/PaddleOCR-VL-1.5");
    assert.equal(r.fallback, false);
    assert.equal(env.calls.length, 0, "OCR 成功时不许碰 env.AI");
    assert.equal(stub.reqs.length, 1);
    assert.match(stub.reqs[0].url, /api\.siliconflow\.cn\/v1\/chat\/completions/);
    assert.equal(stub.reqs[0].headers.Authorization, "Bearer " + KEY);
    // 官方短指令 + image_url 在前（报告 §3.3 的请求体形状）
    const content = stub.reqs[0].body.messages[0].content;
    assert.equal(content[1].text, "Extract the text in the image.");
    assert.equal(content[0].image_url.url, PNG);
    assert.equal(stub.reqs[0].body.max_tokens, 4096);
  } finally { stub.restore(); }
});

test("本地关键词命中就免掉富化调用：尿酸 → keywords，零额外请求", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "体检报告：尿酸偏高")
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.deepEqual(r.keywords.slice(0, 1), ["体检"]);
    assert.ok(r.keywords.length >= 2, "命中词至少两个");
    assert.match(r.summary, /体检/);
    assert.equal(stub.reqs.length, 1, "本地命中后不得再发第二次请求");
  } finally { stub.restore(); }
});

test("未命中本地关键词时走 digest 免费链补 summary/keywords（第二次调用无图）", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "今天和老王吃了涮羊肉，聊了下季度安排。"),
    // digest 链首选 modelscope-free（Qwen3.8-Flash-Next），env 里只配了 siliconflow Key，
    // 其余通道被预筛剔掉，富化最终落到 siliconflow-free（Qwen/Qwen3-8B）。
    "Qwen/Qwen3-8B": () => ocrResp("Qwen", '{"summary":"和老王吃涮羊肉的日常","keywords":["老王","涮羊肉"]}')
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.summary, "和老王吃涮羊肉的日常");
    assert.deepEqual(r.keywords, ["老王", "涮羊肉"]);
    assert.equal(stub.reqs.length, 2);
    const enrich = stub.reqs[1].body.messages[0].content;
    assert.equal(typeof enrich, "string", "富化调用是纯文本消息，不再带图");
    assert.match(enrich, /涮羊肉/);
  } finally { stub.restore(); }
});

test("text 模式只要正文，绝不做富化第二次调用", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "第一行\n第二行")
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "text" });
    assert.equal(r.ok, true);
    assert.equal(r.text, "第一行\n第二行");
    assert.equal(r.summary, undefined);
    assert.equal(stub.reqs.length, 1);
  } finally { stub.restore(); }
});

test("Paddle 失败 → DeepSeek-OCR 重试，真实 grounding 格式（正文在 ref、坐标在 det）剥对", async () => {
  const env = ocrEnv();
  // 2026-12-02 生产探针实测的真实结构：<|ref|>正文<|/ref|><|det|>[[坐标]]<|/det|>
  // 第一版实现误把 ref 整段删掉 → 正文全丢。这里锁死正确行为：保正文、删坐标。
  const dsOut = "<|ref|>血压 138/88 mmHg<|/ref|><|det|>[[12,30,88,44,\"box\"]]<|/det|>"
    + "<|ref|>心率 76<|/ref|><|det|>[[12,50,90,60,\"box\"]]<|/det|>";
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => resp(500, { error: { message: "upstream boom" } }),
    "deepseek-ai/DeepSeek-OCR": () => ocrResp("DeepSeek", dsOut)
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "text" });
    assert.equal(r.ok, true);
    assert.equal(r.model, "deepseek-ai/DeepSeek-OCR");
    assert.doesNotMatch(r.text, /<\|ref\|>|<\|det\|>|box|\[\[/, "标记符与坐标都要清掉");
    assert.match(r.text, /血压 138\/88/, "正文必须保住");
    assert.match(r.text, /心率 76/);
    assert.equal(r.attempts[0].ok, false, "第一引擎的失败要被记进 attempts");
    const dsReq = stub.reqs.find((q) => q.body.model === "deepseek-ai/DeepSeek-OCR");
    assert.equal(dsReq.body.messages[0].content[1].text, "<image>\n<|grounding|>OCR this image.");
  } finally { stub.restore(); }
});

test("截断如实标注：completion_tokens 顶到上限 → truncated=true", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "被切了一半的正文", 4096)
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "text" });
    assert.equal(r.ok, true);
    assert.equal(r.truncated, true);
  } finally { stub.restore(); }
});

test("两引擎全挂 → Workers AI 兜底走旧 AUTO_PROMPT 路径（旧行为不回归）", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => resp(503, { error: { message: "no capacity" } }),
    "deepseek-ai/DeepSeek-OCR": () => resp(429, { error: { message: "rate limited" } })
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.engine, "vision");
    assert.equal(r.model, visionModelId());
    assert.equal(r.fallback, true);
    assert.equal(env.calls.length, 1);
    assert.equal(env.calls[0].model, "@cf/meta/llama-3.2-11b-vision-instruct");
    assert.match(env.calls[0].input.messages[0].content[0].text, /个人知识库/);
  } finally { stub.restore(); }
});

test("兜底路径兼容旧行为：OCR 引擎若吐出 food JSON 照常解析成 md", async () => {
  const foodJson = JSON.stringify({
    kind: "food", title: "番茄炒蛋", items: [{ name: "鸡蛋", portion: "2 个" }], kcal: "480-650"
  });
  const env = envWith(foodJson, { SILICONFLOW_API_KEY: KEY });
  // OCR 引擎是纯文字模型，几乎不可能输出 food JSON——这个用例守护的是解析器兼容性，
  // 所以让两个 OCR 引擎都挂掉，强制走 binding 兜底路径（旧 AUTO_PROMPT 行为）。
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => resp(500, { error: { message: "down" } }),
    "deepseek-ai/DeepSeek-OCR": () => resp(500, { error: { message: "down" } })
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "food");
    assert.equal(r.engine, "vision");
    assert.match(r.markdown, /热量：480～650 kcal（由照片估算）/);
  } finally { stub.restore(); }
});

// ---------------------------------------------------------------- 食物模式

test("饭菜模式直连 Workers AI（OCR 模型不认菜），不进硅基流动", async () => {
  const answer = JSON.stringify({
    title: "番茄炒蛋配米饭",
    items: [
      { name: "鸡蛋", portion: "2 个" },
      { name: "番茄", portion: "1 个" },
      { name: "米饭", portion: "一碗" }
    ],
    method: "家常炒制，少油",
    kcal: "480-650",
    note: "按常见家用餐具估计份量"
  });
  const env = envWith(answer);
  const stub = stubFetch({});
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "food" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "food");
    assert.equal(r.items.length, 3);
    assert.match(r.markdown, /热量：480～650 kcal（由照片估算）/);
    assert.doesNotMatch(r.markdown, /\d+ kcal(?!（)/);
    assert.match(r.markdown, /食材与份量：鸡蛋（约2 个）/);
    assert.equal(env.calls.length, 1, "food 必须且只能打 binding");
    assert.equal(stub.reqs.length, 0, "food 不许打硅基流动");
  } finally { stub.restore(); }
});

test("热量区间过滤异常值，避免模型胡说", () => {
  const md = buildFoodMd({ title: "面", kcal: "99999-3" });
  assert.match(md, /暂无法估算/);
  const md2 = buildFoodMd({ title: "面", kcal: "550" });
  assert.match(md2, /暂无法估算/);
});

// ---------------------------------------------------------------- 错误与边界

test("图片格式不对、超体积都明确失败", async () => {
  const badImage = await analyzeVision(ocrEnv(), { image: "hello", mode: "auto" });
  assert.equal(badImage.error, "image_required");
  const tooLarge = await analyzeVision(ocrEnv(), { image: "data:image/png;base64," + "A".repeat(5 * 1024 * 1024), mode: "auto" });
  assert.equal(tooLarge.error, "image_too_large");
});

test("没有 OCR Key 也没有 AI binding → vision_unavailable，说清缺什么", async () => {
  const r = await analyzeVision({}, { image: PNG, mode: "auto" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "vision_unavailable");
});

test("无 Key 时 auto 直落 binding（旧配置零回归）", async () => {
  const env = envWith("尿酸 420 umol/L\n参考区间 208-428");
  const stub = stubFetch({});
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.engine, "vision");
    assert.equal(r.text.includes("尿酸 420"), true);
    assert.equal(env.calls.length, 1);
    assert.equal(stub.reqs.length, 0);
  } finally { stub.restore(); }
});

test("llama-vision 把 JSON 直接解析成对象时也能读，不再变 [object Object]", async () => {
  const env = {
    AI: {
      run: async () => ({
        response: {
          kind: "text",
          text: "尿酸 420 umol/L",
          summary: "体检报告里的尿酸值",
          keywords: ["尿酸", "体检"]
        }
      })
    }
  };
  const r = await analyzeVision(env, { image: PNG, mode: "auto" });
  assert.equal(r.ok, true);
  assert.equal(r.kind, "text");
  assert.equal(r.text, "尿酸 420 umol/L");
  assert.equal(r.summary, "体检报告里的尿酸值");
  assert.deepEqual(r.keywords, ["尿酸", "体检"]);
});

test("风景照（OCR 正文不像任何档案内容时）不硬拦——由 auto 的正文照旧进待确认 md", async () => {
  // 注意：这是 B 方案后的已知行为变化——OCR 引擎没有「这不是文档」判断，
  // auto 一律按文字返回；kind=none 判定只剩兜底路径还会产生。Batch 2 再决定是否补分类步。
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "公园 春天 2026")
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "text");
  } finally { stub.restore(); }
});

test("兜底路径的非文字非食物（kind=none）照旧拒绝入库", async () => {
  const env = envWith(JSON.stringify({ kind: "none", reason: "这是一张风景照" }));
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => resp(500, { error: { message: "down" } }),
    "deepseek-ai/DeepSeek-OCR": () => resp(500, { error: { message: "down" } })
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, false);
    assert.equal(r.error, "vision_not_recognizable");
    assert.match(r.reason, /风景/);
  } finally { stub.restore(); }
});

test("JSON 包在代码围栏里也能解析（兜底路径的 llama-vision 偶尔话痨加围栏）", async () => {
  const env = envWith('```json\n{"kind":"food","title":"粥","kcal":"200-300"}\n```');
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => resp(500, { error: { message: "down" } }),
    "deepseek-ai/DeepSeek-OCR": () => resp(500, { error: { message: "down" } })
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.equal(r.kind, "food");
    assert.match(r.markdown, /热量：200～300 kcal/);
  } finally { stub.restore(); }
});

// ---------------------------------------------------------------- 探针

test("ocr-probe：逐引擎报告形态，ref 标记在 sample 里剥掉，全挂也不算异常", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "识别样本一二三"),
    "deepseek-ai/DeepSeek-OCR": () => resp(400, { error: { message: "model not free now" } })
  });
  try {
    const r = await probeOcrEngines(env, { image: PNG });
    assert.equal(r.ok, true, "只要有一台通就 ok");
    assert.equal(r.engines.length, 3);
    const p = r.engines[0], d = r.engines[1], w = r.engines[2];
    assert.equal(p.key, "siliconflow-ocr");
    assert.equal(p.ok, true);
    assert.equal(p.sample, "识别样本一二三");
    assert.equal(p.chars, 7);
    assert.equal(d.ok, false);
    assert.match(String(d.code), /http_400/);
    assert.match(String(d.sample), /model not free now/, "上游 400 原文必须透出来，不然没法定论为什么挂");
    assert.equal(w.ok, true, "workersai binding 兜底在桩环境里应报告成功");
    // 探针必须用小 max_tokens，不为一张图烧 4096
    assert.equal(stub.reqs[0].body.max_tokens, 512);
  } finally { stub.restore(); }
});

test("ocr-probe 图片校验同 analyze", async () => {
  const r = await probeOcrEngines({}, { image: "nope" });
  assert.equal(r.error, "image_required");
});

test("探针请求体：Paddle 用提取指令，DeepSeek 用 grounding 指令", async () => {
  const env = ocrEnv();
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "ok"),
    "deepseek-ai/DeepSeek-OCR": () => ocrResp("DeepSeek", "ok")
  });
  try {
    await probeOcrEngines(env, { image: PNG });
    const texts = stub.reqs.map((q) => q.body.messages[0].content[1].text);
    assert.ok(texts.includes("Extract the text in the image."));
    assert.ok(texts.includes("<image>\n<|grounding|>OCR this image."));
  } finally { stub.restore(); }
});

test("模型 id：binding 兜底与 OCR 主引擎分开报告", () => {
  assert.equal(visionModelId(), "@cf/meta/llama-3.2-11b-vision-instruct");
  assert.equal(ocrModelId(), "PaddlePaddle/PaddleOCR-VL-1.5");
});

test("识别模块不碰任何存储：env 里只有 AI 与 Key 也能跑完整链路", async () => {
  const env = {
    SILICONFLOW_API_KEY: KEY,
    AI: { run: async () => ({ answer: "x" }) }
  };
  const stub = stubFetch({
    "PaddlePaddle/PaddleOCR-VL-1.5": () => ocrResp("Paddle", "发票一张")
  });
  try {
    const r = await analyzeVision(env, { image: PNG, mode: "auto" });
    assert.equal(r.ok, true);
    assert.deepEqual(Object.keys(env).sort(), ["AI", "SILICONFLOW_API_KEY"]);
  } finally { stub.restore(); }
});
