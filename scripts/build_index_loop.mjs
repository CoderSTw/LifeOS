// 分段索引回填循环：反复调用 /api/kit/index/build 直到 done 或超时。
// 为什么在桌面循环而不是 Worker 里一次跑完：
//   D1 单次调用的语句预算（免费 1000 条/次）先撞墙，916,201 字的最大文档一次切不完。
// 用法：node scripts/build_index_loop.mjs [maxMinutes]
import { readToken, authHeaders } from "./_token.mjs";

const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
const maxMinutes = Number(process.argv[2] || 25);
const deadline = Date.now() + maxMinutes * 60 * 1000;

let calls = 0, chunks = 0, last = null;
while (Date.now() < deadline) {
  const t0 = Date.now();
  const res = await fetch(BASE + "/api/kit/index/build", {
    method: "POST", headers: H,
    body: JSON.stringify({ max_chunks: Number(process.env.V3_CHUNKS || 120) })
  });
  const text = await res.text();
  let obj = null;
  try { obj = JSON.parse(text); } catch {}
  calls++;
  chunks += (obj && obj.chunks_written) || 0;
  last = obj || { http: res.status, body: text.slice(0, 200) };
  const st = obj && obj.status ? obj.status : null;
  console.log(`#${calls} ${res.status} ${Date.now() - t0}ms 写入 ${(obj && obj.chunks_written) || 0} 段` +
    (st ? ` · 覆盖 ${st.coverage}% (${st.indexed_docs}/${st.total_docs})` : "") +
    (obj && obj.error ? ` · ${obj.error} ${String(obj.detail || "").slice(0, 120)}` : "") +
    (res.status !== 200 ? ` · 非 200，停：${text.slice(0, 160)}` : ""));
  // 非 200（503 / 网关错）一定要停：继续空转只会把额度烧在失败的请求上。
  if (res.status !== 200) break;
  if (obj && obj.done) { console.log("索引已建完"); break; }
  if (obj && obj.ok === false) { console.log("中止：本批失败，保留进度，修完再跑"); break; }
  await new Promise((r) => setTimeout(r, 250));
}
console.log(`合计 ${calls} 次调用、${chunks} 段。最后一次状态：` + JSON.stringify(last && last.status || last));
