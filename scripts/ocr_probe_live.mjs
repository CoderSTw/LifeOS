// U-047 B方案 Batch 1 生产验收脚本（只读探针 + 一次 analyze 形状验证）。
// 用法：node scripts/ocr_probe_live.mjs [图片路径]
// 图片缺省用一张内嵌小图（白底不足以验质量，验收建议传真实体检报告脱敏图）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readToken } from "./_token.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = "https://lifeos.wangleidejia.asia";
const token = readToken();

async function call(action, method, body) {
  const t0 = Date.now();
  const res = await fetch(BASE + "/api/kit/" + action, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  return { status: res.status, ms: Date.now() - t0, text };
}

// 1) 配置回读（只回是否，不回 Key 值）
const cfg = await call("intake/ocr-config", "GET");
console.log("[ocr-config]", cfg.status, cfg.ms + "ms");
try { console.log(JSON.stringify(JSON.parse(cfg.text), null, 1).slice(0, 600)); }
catch { console.log(cfg.text.slice(0, 300)); }

// 2) 真 Key 直打两引擎（探针，不写冷却/台账）
const imgArg = process.argv[2];
let image;
if (imgArg) {
  const buf = fs.readFileSync(imgArg);
  const mime = /\.png$/i.test(imgArg) ? "image/png" : "image/jpeg";
  image = "data:" + mime + ";base64," + buf.toString("base64");
  console.log("[image]", imgArg, (buf.length / 1024).toFixed(0) + "KB");
} else {
  // 1x1 PNG——只能验「通道放行与响应形态」，不能验质量
  image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  console.log("[image] 内嵌 1x1 PNG（质量验收请传真实图）");
}
const probe = await call("intake/ocr-probe", "POST", { image });
console.log("[ocr-probe]", probe.status, probe.ms + "ms");
try { console.log(JSON.stringify(JSON.parse(probe.text), null, 1)); }
catch { console.log(probe.text.slice(0, 800)); }

// 3) analyze 形状（同一张图走主链路，看回退与 engine 字段）
const an = await call("intake/analyze", "POST", { image, mode: "auto" });
console.log("[analyze]", an.status, an.ms + "ms");
try {
  const j = JSON.parse(an.text);
  console.log(JSON.stringify({ ok: j.ok, kind: j.kind, engine: j.engine, model: j.model,
    fallback: j.fallback, truncated: j.truncated, error: j.error,
    attempts: j.attempts, text_head: String(j.text || "").slice(0, 120),
    summary: j.summary, keywords: j.keywords }, null, 1));
} catch { console.log(an.text.slice(0, 500)); }
