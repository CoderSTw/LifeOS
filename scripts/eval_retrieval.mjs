// 检索排序评测：12 问种子集，跑线上 /api/rank-probe（只读 D1/KV，不调模型）。
// 指标：Recall@3、MRR@5。改权重前后各跑一次，不降才保留。
//
// 用法：node scripts/eval_retrieval.mjs [--json]
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.LIFEOS_BASE || "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const TOKEN_FILE = path.join(process.cwd(), "scripts", ".lifeos_token");
const token = fs.readFileSync(TOKEN_FILE, "utf8").trim();

// 期望来源用「标题关键词」表示，命中任一即算对。
// 先宽后紧：这批词能测出"该来的有没有来"，测不出"排序精度"，后续再收紧。
// 期望词要具体：用「房」「工作」这种泛词，任何讲日常的文档都会命中，
// 测出来的是假阳性。这里只认真正的来源特征词。
const CASES = [
  { q: "我父亲是谁", want: ["父亲", "口述", "画像"] },
  { q: "我母亲叫什么", want: ["母亲", "口述", "画像"] },
  { q: "庄是谁", want: ["庄"] },
  { q: "团团是谁", want: ["团团"] },
  { q: "我哪一年考公的", want: ["考公", "OCR", "画像"] },
  { q: "我哪年买的房", want: ["购房", "房产", "首付", "房子"] },
  { q: "2019 年暑假", want: ["2019"] },
  { q: "我和赵鑫在一起几年了", want: ["赵鑫", "回忆录"] },
  { q: "我 2023 年换过工作吗", want: ["入职", "离职", "跳槽", "工作变动"] },
  { q: "我最近一次体检是什么时候", want: ["体检", "健康"] },
  { q: "我 2024 年花在吃饭上的钱", want: ["餐饮", "账单", "消费", "交易"] },
  { q: "我小时候学竹笛", want: ["竹笛"] }
];

function hit(title, want) {
  const t = String(title || "");
  return want.some((w) => t.includes(w));
}

const rows = [];
for (const c of CASES) {
  const r = await fetch(BASE + "/api/rank-probe?q=" + encodeURIComponent(c.q), {
    headers: { authorization: "Bearer " + token }
  });
  const j = await r.json();
  const hits = j.hits || [];
  const top3 = hits.slice(0, 3).map((h) => h.title);
  // 判命中用「标题 + 片段」：一篇回忆录标题里没有「房」，正文里可能整段在讲买房。
  // 只看标题会把正确答案判成失败。
  const textOf = (h) => String(h.title || "") + " " + String(h.snippet || "");
  const at3 = hits.slice(0, 3).some((h) => hit(textOf(h), c.want));
  let mrr = 0;
  for (let i = 0; i < hits.length; i++) {
    if (hit(textOf(hits[i]), c.want)) { mrr = 1 / (i + 1); break; }
  }
  rows.push({ q: c.q, at3, mrr, tier: j.tier, stage: j.stage, n: hits.length, top3 });
}

const recall = rows.filter((r) => r.at3).length / rows.length;
const mrr = rows.reduce((s, r) => s + r.mrr, 0) / rows.length;

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ recall, mrr, rows }, null, 2));
} else {
  for (const r of rows) {
    console.log(
      (r.at3 ? "✓" : "✗") + " " + r.q.padEnd(18, " ") +
      " R@3 " + (r.at3 ? "1" : "0") +
      " MRR " + r.mrr.toFixed(2) +
      " [" + r.tier + "/" + r.stage + "]" +
      " → " + r.top3.map((t) => String(t).slice(0, 22)).join(" / ")
    );
  }
  console.log("\nRecall@3 " + (recall * 100).toFixed(1) + "% (" + rows.filter((r) => r.at3).length + "/" + rows.length + ")" +
    " ｜ MRR@5 " + mrr.toFixed(3));
}
