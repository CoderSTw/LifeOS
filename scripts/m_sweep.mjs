// 生产 /m/api/* 全量体检脚本（手机端双轨鉴权）
//
// 用法：
//   LIFEOS_MOBILE_KEY=lm_xxx node scripts/m_sweep.mjs
//   LIFEOS_MOBILE_KEY=lm_xxx node scripts/m_sweep.mjs --ai     # 追加会花 token 的 AI 端点
//
// 密钥只从环境变量读，绝不写进本文件（手机密钥不入仓库，见 docs/HANDOFF_2026-11-04.md §1）。
//
// 安全分级：
//   READ  只读 GET，无条件跑
//   AI    POST，会调模型花钱/写 usage 记录，不改档案数据；需 --ai 显式开启
//   MUT   POST，会写业务数据（inbox/任务/审核决定/资源认领），默认不跑，需 --mut 显式开启
//   DEST  POST，不可逆删除（tasks/delete），任何情况都不自动跑
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const KEY = String(process.env.LIFEOS_MOBILE_KEY || "").trim();
if (!KEY) {
  console.error("缺少 LIFEOS_MOBILE_KEY 环境变量");
  process.exit(2);
}
const WANT_AI = process.argv.includes("--ai");
const WANT_MUT = process.argv.includes("--mut");
const H = { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function call(method, path, body) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, {
      method,
      headers: H,
      body: body ? JSON.stringify(body) : undefined,
    });
    const ms = Date.now() - t0;
    let text = "";
    try { text = await r.text(); } catch { text = "<读不到 body>"; }
    let okField = null;
    try { const o = JSON.parse(text); okField = Object.prototype.hasOwnProperty.call(o, "ok") ? o.ok : null; } catch { okField = "<非JSON>"; }
    return { status: r.status, ms, okField, text };
  } catch (e) {
    return { status: "ERR", ms: Date.now() - t0, okField: null, text: String(e).slice(0, 200) };
  }
}

// [级别, 方法, 路径, body, 备注]
const CASES = [
  ["READ", "GET", "/m/api/ping"],
  ["READ", "GET", "/m/api/quota"],
  ["READ", "GET", "/m/api/manual"],
  ["READ", "GET", "/m/api/tasks/list"],
  ["READ", "GET", "/m/api/assistant/history?limit=3"],
  ["READ", "GET", "/m/api/assistant/config"],
  ["READ", "GET", "/m/api/ai/status"],
  ["READ", "GET", "/m/api/ai/usage"],
  ["READ", "GET", "/m/api/ai/resources"],
  ["READ", "GET", "/m/api/ai/reminders"],
  ["READ", "GET", "/m/api/models/overview"],
  ["READ", "GET", "/m/api/models/guide"],
  ["READ", "GET", "/m/api/system/checks"],
  ["READ", "GET", "/m/api/sync/status"],
  ["READ", "GET", "/m/api/archive/overview"],
  ["READ", "GET", "/m/api/archive/timeline"],
  ["READ", "GET", "/m/api/archive/search?q=母亲"],
  ["READ", "GET", "/m/api/archive/persons"],
  ["READ", "GET", "/m/api/archive/conflicts"],
  ["READ", "GET", "/m/api/archive/list"],
  ["READ", "GET", "/m/api/archive/layers"],
  ["READ", "GET", "/m/api/archive/raw"],
  ["READ", "GET", "/m/api/archive/documents"],
  ["READ", "GET", "/m/api/archive/search-all?q=母亲"],
  ["READ", "GET", "/m/api/archive/recent"],
  ["READ", "GET", "/m/api/archive/digest"],
  ["READ", "GET", "/m/api/archive/personalization"],
  ["READ", "GET", "/m/api/review/list"],
  ["READ", "GET", "/m/api/review/history?limit=3"],
  // kit 面板（手机端主力，之前缺表时这里 500 最多）
  ["READ", "GET", "/m/api/kit/stats"],
  ["READ", "GET", "/m/api/kit/tree"],
  ["READ", "GET", "/m/api/kit/guide"],
  ["READ", "GET", "/m/api/kit/search?q=母亲"],
  ["READ", "GET", "/m/api/kit/facts"],
  ["READ", "GET", "/m/api/kit/facts/index"],
  ["READ", "GET", "/m/api/kit/cards?status=pending"],
  ["READ", "GET", "/m/api/kit/cards?status=accepted"],
  ["READ", "GET", "/m/api/kit/insights"],
  ["READ", "GET", "/m/api/kit/masks"],
  ["READ", "GET", "/m/api/kit/weekly"],
  ["READ", "GET", "/m/api/kit/tasks"],
  ["READ", "GET", "/m/api/kit/timeline"],
  ["READ", "GET", "/m/api/kit/ui-config"],
  ["READ", "GET", "/m/api/kit/export"],
  // AI 端点：会调模型，花钱但只读档案
  ["AI", "POST", "/m/api/ai/probe", {}],
  ["AI", "POST", "/m/api/models/test", {}],
  ["AI", "POST", "/m/api/ask", { content: "我老婆叫什么" }],
  ["AI", "POST", "/m/api/ai-chat", { content: "我老婆叫什么" }],
  ["AI", "POST", "/m/api/ai-chat/stream", { content: "一句话介绍我自己" }],
  ["AI", "POST", "/m/api/assistant/chat", { content: "你好" }],
  // 会写业务数据，默认不跑
  ["MUT", "POST", "/m/api/inbox", { content: "体检脚本测试条目" }],
  ["MUT", "POST", "/m/api/review/decide", {}],
  ["MUT", "POST", "/m/api/sync/retry", {}],
  ["MUT", "POST", "/m/api/assistant/execute", {}],
  ["MUT", "POST", "/m/api/assistant/cancel", {}],
  ["MUT", "POST", "/m/api/ai/resources/quota", {}],
  ["MUT", "POST", "/m/api/ai/resources/claim", {}],
  ["MUT", "POST", "/m/api/kit/feedback", {}],
  ["DEST", "POST", "/m/api/tasks/delete", {}],
];

const rows = [];
let skipped = 0;
for (const [level, method, path, body] of CASES) {
  // MUT（会往真实档案写数据）必须单独 --mut 才跑，--ai 不会顺带打开它。
  // 理由：/m/api/inbox 这类 POST 会把测试条目写进 Owner 的真实档案库，
  // 而删除是不可恢复的（回收站不可用），所以任何写操作用例默认不执行。
  const allowed =
    level === "READ" ||
    (level === "AI" && WANT_AI) ||
    (level === "MUT" && WANT_MUT);
  if (!allowed) { skipped++; rows.push({ level, method, path, status: "SKIP", ms: 0, okField: null, text: "" }); continue; }
  const r = await call(method, path, body);
  rows.push({ level, method, path, ...r });
  const flag = r.status >= 500 || r.status === "ERR" || r.okField === false ? "  <<< 关注" : "";
  console.log(
    `[${String(r.status).padStart(4)}] ${String(r.ms).padStart(5)}ms ok=${String(r.okField).padEnd(6)} ${level.padEnd(4)} ${method} ${path}${flag}\n     ${(r.text || "").replace(/\s+/g, " ").slice(0, 170)}`
  );
}

const bad = rows.filter((r) => r.status === "SKIP" ? false : (r.status >= 500 || r.status === "ERR" || r.okField === false));
const slow = rows.filter((r) => r.status !== "SKIP" && r.ms >= 5000);
console.log("\n=== 汇总 ===");
console.log(`总用例 ${rows.length}，实跑 ${rows.length - skipped}，跳过 ${skipped}`);
console.log(`异常(5xx/ERR/ok:false) ${bad.length}${bad.length ? "：\n  " + bad.map((r) => `${r.status} ${r.method} ${r.path}`).join("\n  ") : ""}`);
console.log(`慢请求(>=5s) ${slow.length}${slow.length ? "：\n  " + slow.map((r) => `${r.ms}ms ${r.method} ${r.path}`).join("\n  ") : ""}`);
