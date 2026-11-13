// 离线验收：口径不靠"我猜哪篇该第一"，而是看**top-3 里有没有真正装着证据的文档**——
// 即正文里整词出现 ≥3 次的那类（只有 1 次的属于顺带提及，不算证据）。
import fs from "node:fs";
import path from "node:path";
import { deckRank } from "../src/deck-search.js";

const D = "scripts/.deck_out";
const man = JSON.parse(fs.readFileSync(path.join(D, "manifest.json"), "utf8"));
const corpus = JSON.parse(fs.readFileSync("scripts/.deck_src.json", "utf8"));
const byId = new Map(corpus.map((r) => [r.doc_id, r]));
const cache = new Map();
const shardOf = async (i) => {
  if (cache.has(i)) return cache.get(i);
  const f = path.join(D, "b" + String(i).padStart(3, "0") + ".json");
  const v = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  cache.set(i, v); return v;
};

const Q = [
  ["我的母亲叫什么", "母亲"],
  ["我父亲是谁", "父亲"],
  ["团团是谁", "团团"],
  ["庄谨瑜是谁", "庄谨瑜"],
  ["金色港湾在哪", "金色港湾"],
  ["我哪一年考公的", "考公"],
  ["我唱歌当主唱的事", "主唱"],
  ["竹笛十级", "竹笛"]
];
const countOf = (docId, term) => {
  const r = byId.get(docId);
  if (!r) return 0;
  return (String(r.content).match(new RegExp(term, "g")) || []).length;
};

let ok = 0, ms = 0;
console.log(`deck ${man.v}｜${man.n} 篇｜平均 ${man.avgdl} 字/篇\n`);
for (const [q, term] of Q) {
  const t0 = process.hrtime.bigint();
  const r = await deckRank(man, q, shardOf, { topK: 5 });
  const dt = Number(process.hrtime.bigint() - t0) / 1e6;
  ms += dt;
  const top3 = r.hits.slice(0, 3);
  const good = top3.filter((h) => countOf(h.doc_id, term) >= 3);
  const pass = good.length > 0;
  if (pass) ok++;
  console.log(`${pass ? "✅" : "❌"} ${q.padEnd(14)} ${dt.toFixed(1).padStart(5)} ms 片${r.shards}  ` +
    top3.map((h) => `${h.title.replace(/\.md$/, "")}(${countOf(h.doc_id, term)})`).join(" / "));
}
console.log(`\n8 问 top-3 含证据文档 ${ok}/8，平均 ${(ms / Q.length).toFixed(1)} ms（本机，不含 KV 网络）`);
