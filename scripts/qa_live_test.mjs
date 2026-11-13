// 线上接口快速体检脚本
// 令牌不再写死在源码里（2026-11-05 审计清除），统一走 scripts/_token.mjs。
import { readToken, authHeaders } from "./_token.mjs";
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());

async function j(method, path, body) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: H,
      body: body ? JSON.stringify(body) : undefined,
    });
    const ms = Date.now() - t0;
    let text = "";
    try { text = await res.text(); } catch {}
    let obj = null;
    try { obj = JSON.parse(text); } catch {}
    return { status: res.status, ms, text: text.slice(0, 600), obj };
  } catch (e) {
    return { status: "ERR", ms: Date.now() - t0, text: String(e), obj: null };
  }
}

function line(label, r) {
  const preview = r.obj ? JSON.stringify(r.obj).slice(0, 280) : r.text.slice(0, 280);
  console.log(`[${r.status}] ${r.ms}ms  ${label}\n   ${preview.replace(/\n/g, " ")}\n`);
}

const noAuth = {};
async function jn(method, path, body) {
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + path, {
      method,
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    const ms = Date.now() - t0;
    let text = "";
    try { text = await res.text(); } catch {}
    return { status: res.status, ms, text: text.slice(0, 400) };
  } catch (e) { return { status: "ERR", ms: Date.now() - t0, text: String(e) }; }
}

(async () => {
  console.log("=== 1. 健康检查（无鉴权） ===");
  line("GET /health", await jn("GET", "/health"));

  console.log("=== 2. 系统状态（无鉴权） ===");
  line("GET /api/status", await jn("GET", "/api/status"));

  console.log("=== 3. 模型路由（无鉴权） ===");
  line("GET /api/ai/router", await jn("GET", "/api/ai/router"));

  console.log("=== 4. 额度 ===");
  line("GET /api/quota", await j("GET", "/api/quota"));

  console.log("=== 5. 使用指南 ===");
  line("GET /api/kit/guide", await j("GET", "/api/kit/guide"));

  console.log("=== 6. 任务列表 ===");
  line("GET /api/kit/tasks/list", await j("GET", "/api/kit/tasks/list"));

  console.log("=== 7. 档案库统计 ===");
  line("GET /api/kit/stats", await j("GET", "/api/kit/stats"));

  console.log("=== 8. 事实直答：我叫什么 ===");
  line("POST /api/ai-chat 我叫什么", await j("POST", "/api/ai-chat", { message: "我叫什么名字" }));

  console.log("=== 9. 时间类问题（已知硬伤）：我什么时候在青岛买的房 ===");
  line("POST /api/ai-chat 什么时候买房", await j("POST", "/api/ai-chat", { message: "我什么时候在青岛买的房" }));

  console.log("=== 10. 母亲名字 ===");
  line("POST /api/ai-chat 母亲叫什么", await j("POST", "/api/ai-chat", { message: "我母亲叫什么名字" }));

  console.log("=== 11. 流式打字机 ===");
  const t0 = Date.now();
  try {
    const res = await fetch(BASE + "/api/ai-chat/stream", {
      method: "POST",
      headers: H,
      body: JSON.stringify({ message: "用一句话介绍我自己" }),
    });
    const ms = Date.now() - t0;
    let chunks = 0, firstChar = null;
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks++;
      if (firstChar === null) firstChar = Date.now() - t0;
    }
    console.log(`[${res.status}] ${ms}ms  流式块数=${chunks} 首字延迟=${firstChar}ms\n`);
  } catch (e) {
    console.log(`[ERR] 流式失败: ${String(e)}\n`);
  }
})();
