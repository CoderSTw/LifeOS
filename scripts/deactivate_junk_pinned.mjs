// 停用确认卡写进「一页小抄」的 2 条垃圾事实（可逆：active=0，行不删）。
//
// 为什么不用 curl：本机 Git Bash 的 curl 会把中文按 GBK 发出去，
// 服务端收到的是乱码，WHERE fact_key='确认9' 匹配 0 行。
// 本轮第一次尝试就是这么失败的——而 pinnedSet 无论改没改到都回 {"ok":true,"removed":true}，
// 所以失败被完全掩盖了（这个静默失败本身也是 bug，已另行修）。
// 用 Node fetch + 文件内 UTF-8 字面量，不经过 shell 编码。
import { readToken, authHeaders } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
const KEYS = ["确认9", "确认3"];

async function post(p, b) {
  const r = await fetch(BASE + p, { method: "POST", headers: H, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => null) };
}
async function get(p) {
  const r = await fetch(BASE + p, { headers: H });
  return { status: r.status, body: await r.json().catch(() => null) };
}

for (const k of KEYS) {
  const r = await post("/api/kit/facts", { fact_key: k, remove: true });
  console.log(`停用 ${k} -> [${r.status}] ${JSON.stringify(r.body)}`);
}

const after = await get("/api/kit/facts");
const rows = (after.body && after.body.facts) || [];
console.log(`\n复核：active=1 的小抄共 ${rows.length} 行`);
for (const f of rows) console.log(`  [${f.source}] ${f.fact_key}`);
const junk = rows.filter((f) => String(f.source || "").startsWith("confirm_card:"));
console.log(junk.length ? `\n仍有 ${junk.length} 条确认卡垃圾在生效，未清干净。` : "\n确认卡写入的垃圾已全部停用（行仍在库里，可随时恢复）。");
process.exit(junk.length ? 1 : 0);
