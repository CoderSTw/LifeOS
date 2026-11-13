// 生产端点巡检（桌面端 /api/*）。
//
// 三处修过（2026-11-05）：
//  1) token 不再硬编码在文件里。原来第 2 行写死了一枚 lc_ 令牌——
//     这个文件当前虽然没被 git 跟踪，但只要哪天 `git add scripts/` 就会把令牌带进仓库。
//     统一改成走 scripts/_token.mjs（读 LIFEOS_TOKEN 或 scripts/.lifeos_token，
//     后者已被 .gitignore 排除），拿不到就退出，绝不回退到内嵌字面量。
//  2) /api/ai/probe 从 POST 改回 GET。代码里 index.js:5637 是 `method !== "GET" → 405`，
//     所以旧脚本每次巡检都稳定报一条 405，看起来像服务坏了，其实是脚本自己的错。
//  3) 会写生产数据的用例（POST /api/ai-chat、/api/ai-chat/stream）默认不跑。
//     它们会往真实 chat_logs 里插行，且删除不可逆（回收站不管用）。要跑必须显式 --mut。
import { readToken, authHeaders } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const WANT_MUT = process.argv.includes("--mut");

const H = authHeaders(readToken());

async function j(m, p, b) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + p, { method: m, headers: H, body: b ? JSON.stringify(b) : undefined });
    const ms = Date.now() - t0;
    let x = "";
    try { x = await r.text(); } catch {}
    return { status: r.status, ms, x: x.slice(0, 200) };
  } catch (e) {
    return { status: "ERR", ms: Date.now() - t0, x: String(e).slice(0, 200) };
  }
}

// level: READ = 只读，随便跑；MUT = 会往生产写数据，需 --mut
const eps = [
  ["READ", "GET", "/api/status"], ["READ", "GET", "/api/quota"],
  ["READ", "GET", "/api/ai/router"], ["READ", "GET", "/api/ai/models"], ["READ", "GET", "/api/ai/probe"],
  ["READ", "GET", "/api/kit/stats"], ["READ", "GET", "/api/kit/tree"],
  ["READ", "GET", "/api/kit/guide"], ["READ", "GET", "/api/kit/cards?status=pending"],
  ["READ", "GET", "/api/kit/cards?status=accepted"], ["READ", "GET", "/api/kit/tasks"],
  ["READ", "GET", "/api/kit/facts"], ["READ", "GET", "/api/kit/insights"],
  ["READ", "GET", "/api/kit/ui-config"], ["READ", "GET", "/api/kit/facts/index"],
  ["READ", "GET", "/api/tasks/list"],
  ["READ", "GET", "/api/search?q=母亲"],
  // 下面两条名字像"读"，其实都写生产库，所以归到 MUT：
  //   /api/tasks/poll（index.js:4249）会先把超时的 processing 任务判 failed，
  //     再原子领取一条 pending 任务占成 processing。巡检时没有真 worker 去 submit，
  //     这条任务会在下一轮 poll 被回收成 failed —— 而代码明确「不退回 pending」，
  //     等于把你真实的后台任务永久弄丢。旧脚本按 GET 打收到 405 才没出事，纯属运气。
  //   /api/chat（index.js:4444）直接往 chat_logs 插一行用户原话。
  ["MUT", "POST", "/api/tasks/poll", { worker_id: "qa_sweep_probe" }],
  ["MUT", "POST", "/api/chat", { content: "qa_sweep 巡检写入（可删）" }],
  ["MUT", "POST", "/api/ai-chat", { content: "我老婆叫什么" }],
  ["MUT", "POST", "/api/ai-chat", { content: "推荐三本关于记忆的书" }],
  ["MUT", "POST", "/api/ai-chat/stream", { content: "一句话介绍我自己" }],
];

let bad = 0;
for (const [level, m, p, b] of eps) {
  if (level === "MUT" && !WANT_MUT) {
    console.log(`[SKIP] ${m} ${p}   （会写生产数据，需 --mut 才跑）`);
    continue;
  }
  const r = await j(m, p, b);
  const flag = (r.status >= 500 || r.status === "ERR" || r.status === 405) ? "  <<< 关注" : "";
  if (flag) bad++;
  console.log(`[${r.status}] ${String(r.ms).padStart(6)}ms ${m} ${p}${flag}\n   ${(r.x || "").replace(/\n/g, " ").slice(0, 160)}`);
}
console.log(bad ? `\n${bad} 条需要关注。` : "\n全部正常。");
process.exit(bad ? 1 : 0);
