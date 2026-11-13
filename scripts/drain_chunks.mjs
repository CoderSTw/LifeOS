// 分批回收 doc_chunks / doc_chunks_fts 占用的空间（可选，不着急）
//
// 为什么分批：D1 免费档每天只有 10 万行写入额度，而 doc_chunks 里有 4 万行；
// 一条 DROP TABLE 删 4 万行 + FTS 内部表，当天很可能再把额度打满，
// 结果就是"为了省空间，把今天的记一笔全弄挂了"。所以这里默认一次只删 4,000 段，
// 并且先申请 quota 预算，申请不到就退出，明天再来。
//
// 用法：
//   node scripts/drain_chunks.mjs            # 删一批（默认 4000 段）
//   node scripts/drain_chunks.mjs --drop     # 行数已清空后，删表与触发器
import { readToken, authHeaders } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
const BATCH = Number(process.env.DRAIN_BATCH || 4000);
const DO_DROP = process.argv.includes("--drop");

async function post(path, body) {
  const r = await fetch(BASE + path, {
    method: "POST", headers: H, body: JSON.stringify(body || {})
  });
  const t = await r.text();
  try { return { status: r.status, json: JSON.parse(t) }; }
  catch { return { status: r.status, text: t.slice(0, 200) }; }
}

const st = await post("/api/kit/index/purge", { limit: DO_DROP ? 0 : BATCH, drop: DO_DROP });
if (st.json && st.json.ok) {
  console.log(DO_DROP ? "已删表：" + JSON.stringify(st.json)
    : "本批删除 " + st.json.deleted + " 段，剩余 " + st.json.remaining + " 段 · 预算用量 " +
      (st.json.budget ? st.json.budget.used + "/" + st.json.budget.cap : "n/a"));
  if (!DO_DROP && st.json.remaining > 0) {
    console.log("继续跑同一条命令即可；今天预算用完会明确拒绝，不会伤到你的日常使用。");
  }
} else {
  console.log("未执行：", JSON.stringify(st.json || st.text).slice(0, 300));
}
