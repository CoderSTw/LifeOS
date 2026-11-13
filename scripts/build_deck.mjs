// KV 精确倒排：构建器（桌面跑，D1 只读 290 行，KV 写约 130 次）
// 三步分开，任何一步失败都不用重来：
//   --fetch    从 D1 取"可搜层"正文 → scripts/.deck_src.json（290 行读）
//   --build    本地切词、算 df、热词截断、分片 → scripts/.deck_out/（0 额度）
//   --publish  分片 bulk put + manifest 最后写（约 130 次 KV 写，原子切换）
// 用法：
//   node scripts/build_deck.mjs --fetch
//   node scripts/build_deck.mjs --build
//   node scripts/build_deck.mjs --publish
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = "C:/Users/13071/Documents/LifeOS-Cloud";
const SRC = path.join(ROOT, "scripts/.deck_src.json");
const OUT = path.join(ROOT, "scripts/.deck_out");
const WRANGLER = path.join(ROOT, "node_modules/wrangler/bin/wrangler.js");
const CFG = "wrangler.production.jsonc";
const DB = "lifeos-v2";
const NS = "e2e555d63e894f40b7c45788b31158ff";     // KV namespace（与 wrangler.production.jsonc 一致）
const SHARDS = Number(process.env.DECK_SHARDS || 128);   // 分片越多、单片越小，单次 parse 越省 CPU
const K1 = 1.2, B = 0.75;
const HOT_RATIO = 0.3, HOT_KEEP = 30;
const HEAD_CHARS = 120;

const MODE = process.argv[2];
if (!["--fetch", "--build", "--publish"].includes(MODE)) {
  console.error("用法：node scripts/build_deck.mjs --fetch | --build | --publish");
  process.exit(1);
}

// 与 src/lifeos-kit.js 的流水层判定保持同一套名单（这里只用于排除，不建索引）
const STREAM_SQL = "((path LIKE '%/微信/%' OR path LIKE '%逐笔%') AND path NOT LIKE '%报告%' " +
  "AND path NOT LIKE '%索引%' AND path NOT LIKE '%时间线%' AND path NOT LIKE '%画像%' " +
  "AND path NOT LIKE '%提炼%' AND path NOT LIKE '%汇总%' AND path NOT LIKE '%总表%' AND path NOT LIKE '%清单%') AND category NOT IN ('system_status','manual','校验报告')";

function weightOf(r){const t=String(r.title||"");const c=String(r.category||""); if(/报告/.test(t)) return 1.5; if(c==="correction") return 1.6; if(c==="时间线"||c==="画像") return 1.4; if(c==="回忆录") return 1.3; if(c==="账单") return 0.8; if(/OCR|照片|便签|校验/.test(c)) return 0.9; return 1.0;}
function hasher(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
// 与线上检索同一套切词：中文 bigram + 英文数字整词（≥2）
function tokensOf(text) {
  const out = [];
  const s = String(text || "").replace(/\s+/g, "");
  let ascii = "", prev = null;
  const flush = () => { if (ascii.length >= 2) out.push(ascii.toLowerCase()); ascii = ""; };
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (CJK.test(ch)) { flush(); if (prev) out.push(prev + ch); prev = ch; }
    else if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122)) { prev = null; ascii += ch; }
    else { flush(); prev = null; }
  }
  flush();
  return out;
}

if (MODE === "--fetch") {
  const sql = "SELECT doc_id, path, title, category, LENGTH(content) AS len, content " +
    "FROM documents WHERE COALESCE(deleted_at,'')='' " +
    "AND canonical = 1 AND quality_state IN ('verified','canonical') " +
    "AND NOT " + STREAM_SQL + " ORDER BY doc_id;";
  console.log("从 D1 取可搜层正文（只读）…");
  const out = execFileSync(process.execPath, [WRANGLER, "d1", "execute", DB, "--remote", "-c", CFG, "--command", sql, "--json"], {
    encoding: "utf8", maxBuffer: 256 * 1024 * 1024
  });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  const rows = (j[0] && j[0].results) || [];
  const meta = (j[0] && j[0].meta) || {};
  fs.writeFileSync(SRC, JSON.stringify(rows));
  const chars = rows.reduce((s, r) => s + String(r.content || "").length, 0);
  console.log(`取到 ${rows.length} 篇 / ${(chars / 10000).toFixed(0)} 万字符 → ${path.basename(SRC)}`);
  console.log(`[本次] rows_read=${meta.rows_read} rows_written=${meta.rows_written} 库体积=${meta.size_after}`);
  process.exit(0);
}

if (MODE === "--build") {
  if (!fs.existsSync(SRC)) { console.error("先跑 --fetch"); process.exit(1); }
  let rows = JSON.parse(fs.readFileSync(SRC, "utf8"));
  // 2026-11-06：庄 / 团团的「多维报告」是逐条聊天派生出来的条目大表（24 篇 / 约 83 万字）。
  // 全文入倒排会把「母亲 / 团团 / 考公」这类词的 df 抬高一倍，idf 掉到 deckRank 的
  // keep 阈值（maxIdf*0.45）以下，8 问验收从 8/8 掉下来，「团团是谁」甚至只剩 1 篇命中。
  // 与逐条聊天流水层同等待遇：文档留在 D1（档案库能打开、能当出处、并存不覆盖），
  // 但不进问答倒排。两份「重大事件时间线」是结论层、第一批实测有益，保留在索引里。
  // 要放开这一层，改这一行即可（建议另建分层召回，而不是直接塞回主索引）。
  const before = rows.length;
  rows = rows.filter((r) => {
    const t = String(r.title || r.path || "");
    return !(t.includes("_多维报告_") && !t.includes("重大事件时间线"));
  });
  if (before !== rows.length) console.log(`分层过滤：${before} 篇 → ${rows.length} 篇（${before - rows.length} 篇条目大表不进问答索引，仍在 D1）`);
  fs.mkdirSync(OUT, { recursive: true });

  // 1) 卡片 + 词频
  const docs = [];
  const tf = [];
  const df = new Map();
  let totalChars = 0;
  rows.forEach((r, i) => {
    const text = String(r.content || "");
    totalChars += text.length;
    const t = new Map();
    for (const tok of tokensOf(text)) t.set(tok, (t.get(tok) || 0) + 1);
    for (const k of t.keys()) df.set(k, (df.get(k) || 0) + 1);
    tf.push(t);
    docs.push({
      i, id: r.doc_id, path: r.path, title: r.title || String(r.path || "").split("/").pop(),
      cat: r.category || "", len: text.length, head: text.slice(0, HEAD_CHARS).replace(/\s+/g, " ")
    });
  });
  const N = docs.length;
  const avgdl = docs.reduce((s, d) => s + d.len, 0) / Math.max(1, N);

  // 2) 倒排 + 热词截断（只在真的超长时截；把短表补成空洞那个坑不再犯）
  const postings = new Map();          // term -> [[docIdx, tf], ...]
  for (let i = 0; i < N; i++) {
    for (const [term, n] of tf[i]) {
      let p = postings.get(term);
      if (!p) postings.set(term, p = []);
      p.push([i, n]);
    }
  }
  let truncated = 0;
  for (const [term, p] of postings) {
    if (p.length > Math.max(3, Math.floor(N * HOT_RATIO))) {
      p.sort((a, b) => b[1] - a[1]);
      if (p.length > HOT_KEEP) { p.length = HOT_KEEP; truncated++; }
    }
    p.sort((a, b) => a[0] - b[0]);
  }

  // 3) 分片：term -> "df|Δd.tf;…"（doc 号 delta、36 进制）
  const shards = Array.from({ length: SHARDS }, () => ({}));
  for (const [term, p] of postings) {
    let prev = 0, body = "";
    for (const [d, n] of p) { body += (d - prev).toString(36) + "." + n.toString(36) + ";"; prev = d; }
    const dfv = p.length;                 // 截断后按实际可见数算 df，保守
    shards[hasher(term) % SHARDS][term] = dfv + "|" + body;
  }
  const sizes = shards.map((s) => Buffer.byteLength(JSON.stringify(s)));
  shards.forEach((s, i) => fs.writeFileSync(path.join(OUT, `b${String(i).padStart(3, "0")}.json`), JSON.stringify(s)));

  // 4) manifest（version 用构建时间戳，天然唯一）
  const ver = "v" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const manifest = { v: ver, k1: K1, b: B, shards: SHARDS, n: N, avgdl: Math.round(avgdl), built_at: new Date().toISOString(), docs };
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify(manifest));
  fs.writeFileSync(path.join(OUT, "_stats.json"), JSON.stringify({
    ver, docs: N, chars: totalChars, avgdl: Math.round(avgdl), terms: postings.size, truncated,
    totalBytes: sizes.reduce((a, b) => a + b, 0), maxShard: Math.max(...sizes), minShard: Math.min(...sizes)
  }, null, 1));
  console.log(`构建完成：${N} 篇 / ${(totalChars / 10000).toFixed(0)} 万字符 / 词项 ${postings.size}（热词截断 ${truncated}）`);
  console.log(`索引 ${(sizes.reduce((a, b) => a + b, 0) / 1024).toFixed(0)} KB，单片最大 ${(Math.max(...sizes) / 1024).toFixed(1)} KB，版本 ${ver}`);
  process.exit(0);
}

if (MODE === "--publish") {
  const manifestFile = path.join(OUT, "manifest.json");
  if (!fs.existsSync(manifestFile)) { console.error("先跑 --build"); process.exit(1); }
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const files = fs.readdirSync(OUT).filter((f) => /^b\d+\.json$/.test(f)).sort();
  const pairs = files.map((f) => ({
    key: `pidx:${manifest.v}:${f.replace(".json", "")}`,
    value: fs.readFileSync(path.join(OUT, f), "utf8")
  }));
  const bulkFile = path.join(OUT, "_bulk.json");
  fs.writeFileSync(bulkFile, JSON.stringify(pairs));
  console.log(`发布 ${pairs.length} 个分片（${(Buffer.byteLength(fs.readFileSync(bulkFile)) / 1024).toFixed(0)} KB）…`);
  execFileSync(process.execPath, [WRANGLER, "kv", "bulk", "put", bulkFile, "--namespace-id", NS, "--remote"], { stdio: "inherit" });
  // manifest 最后写：manifest 指向的版本若还没写全，读者不会看到它
  const tmp = path.join(OUT, "_manifest.txt");
  fs.writeFileSync(tmp, JSON.stringify(manifest));
  execFileSync(process.execPath, [WRANGLER, "kv", "key", "put", "pidx:manifest", "--path", tmp, "--namespace-id", NS, "--remote"], { stdio: "inherit" });
  console.log(`已发布版本 ${manifest.v}：${pairs.length} 片 + 1 个 manifest = ${pairs.length + 1} 次 KV 写`);
}
