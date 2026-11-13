// 线上验收：/api/deck-probe 返回"KV 倒排 → 取正文 → 密度排序"的完整结果与读行数。
// 每个问题打印 top-3 与 rows_read / 耗时；最后给汇总。
import { readToken, authHeaders } from "./_token.mjs";
const BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const H = authHeaders(readToken());
const Q = ["我的母亲叫什么", "我父亲是谁", "团团是谁", "庄谨瑜是谁", "金色港湾在哪", "我哪一年考公的", "我唱歌当主唱的事", "竹笛十级"];
let maxRows = 0, sumMs = 0;
for (const q of Q) {
  const r = await fetch(BASE + "/api/deck-probe?q=" + encodeURIComponent(q), { headers: H });
  const j = await r.json();
  if (!j.ok) { console.log("❌", q, JSON.stringify(j).slice(0, 160)); continue; }
  maxRows = Math.max(maxRows, j.rows_read || 0);
  sumMs += j.elapsed_ms || 0;
  const t3 = (j.ranked || []).slice(0, 3).map((x) => x.title.replace(/\.md$/, ""));
  console.log(`• ${q.padEnd(12)} 片${j.shards} 读${j.rows_read}行 ${j.elapsed_ms}ms  → ${t3.join(" / ")}`);
}
console.log(`\n最大单次读行数 ${maxRows}（目标 ≤60）｜平均 ${(sumMs / Q.length).toFixed(0)} ms｜deck 版本见上`);
