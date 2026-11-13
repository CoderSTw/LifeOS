// 检索排序的纯函数层：证据分级、时间匹配、意图调节、RRF 融合、MMR 去重。
// 全部无副作用，不碰 D1/KV、不调模型，便于单测与离线评测。
//
// 设计依据见 docs/RETRIEVAL_RANKING_DESIGN.md：
//   BM25F 字段加权 / RRF(k=60) / MMR(λ=0.7) / 证据分级 L1-L4。
// 唯一不照搬的是 Generative Agents 的 recency：人生档案里「越新」不等于「越对」，
// 所以换成 temporal fit（问哪年偏哪年），只有问「现在/最近」才按 updated 衰减。

// ---------------- 文档类型与证据等级 ----------------

export function docKind(doc) {
  const d = doc || {};
  if (d.__event) return "event";
  const cat = String(d.category || "");
  const t = String(d.title || "");
  const p = String(d.path || "");
  if (cat === "回忆录") return "memoir";
  if (cat === "时间线") return "timeline";
  if (cat === "画像") return "profile";
  if (/分析报告|多维报告|归纳|总索引|提炼|总时间线/.test(t)) return "derived";
  if (/清洗版/.test(t) || /清洗版/.test(p)) return "wechat";
  if (cat === "账单" && /逐笔/.test(p)) return "ledger";
  if (["账单", "健康", "合同", "证件", "足迹", "体检"].includes(cat)) return "evidence";
  if (["system_status", "manual", "校验报告"].includes(cat)) return "system";
  return "other";
}

// L1 本人确认 / L2 一手 / L3 派生 / L4 参考
export function evidenceTier(doc) {
  const k = docKind(doc);
  if (k === "event") return "L1";
  if (k === "system") return "L4";
  if (k === "derived") return "L3";
  return "L2";
}

// ---------------- 时间匹配 ----------------

const YEARS = /(19|20)\d{2}/g;

function yearsIn(s) {
  const out = [];
  const m = String(s || "").match(YEARS);
  if (m) for (const x of m) out.push(Number(x));
  return out;
}

// 问题里的时间与文档时间范围是否对得上。没有时间词时恒为 1.0，不误伤。
export function temporalFit(question, doc, nowYear) {
  const q = String(question || "");
  const now = Number(nowYear) || new Date().getFullYear();
  const years = yearsIn(q);
  if (/去年/.test(q)) years.push(now - 1);
  if (/前年/.test(q)) years.push(now - 2);
  if (/今年/.test(q)) years.push(now);

  const d = doc || {};
  const docYears = yearsIn(d.time_range)
    .concat(yearsIn(d.title), yearsIn(d.path));

  if (years.length) {
    if (!docYears.length) return 1.0;
    if (years.some((y) => docYears.includes(y))) return 1.25;
    if (years.some((y) => docYears.some((x) => Math.abs(x - y) === 1))) return 1.05;
    return 0.85;
  }

  if (/现在|目前|最近|当前|如今/.test(q)) {
    const t = Date.parse(String(d.updated || d.updated_at || ""));
    if (!Number.isFinite(t)) return 1.0;
    const days = (Date.now() - t) / 86400000;
    if (days <= 30) return 1.2;
    if (days <= 365) return 1.05;
    return 0.9;
  }
  return 1.0;
}

// ---------------- 意图调节 ----------------

export function intentKind(question) {
  const s = String(question || "");
  // 「在一起几年」是关系题，不是统计题：先判关系，否则回忆录拿不到关系加成。
  if (/(在一起|什么关系|怎么认识)/.test(s)) return "relation";
  if (/(几次|几回|总共|一共|加起来|合计|多少年|几年|多久)/.test(s)) return "stat";
  if (/(哪年|哪一年|哪一天|什么时候|多少钱|几点|叫什么|原话|说过什么)/.test(s)) return "fact";
  if (/(谁|什么关系|怎么认识|在一起|关系|朋友|家人|同事)/.test(s)) return "relation";
  if (/(经历|感受|为什么|怎么想|那段|当时|回忆|印象|心情)/.test(s)) return "narrative";
  return "default";
}

const BOOSTS = {
  fact: { evidence: 1.2, wechat: 1.1, memoir: 0.95, derived: 0.9 },
  narrative: { memoir: 1.2, derived: 1.05, evidence: 0.9 },
  relation: { timeline: 1.15, profile: 1.15, memoir: 1.05 },
  stat: { ledger: 1.2, event: 1.2, derived: 1.1 },
  default: {}
};

export function intentBoost(kind, doc) {
  const table = BOOSTS[kind] || BOOSTS.default;
  return table[docKind(doc)] || 1.0;
}

// ---------------- RRF 融合 ----------------

// lists: [{ name, weight, items: [doc...] }]，每路已按自己的相关度排好。
// 返回 { map: Map<doc_id, {doc, rrf, ranks}>, totalWeight, k }。
export function fuseRrf(lists, k = 60) {
  const acc = new Map();
  let totalWeight = 0;
  for (const list of lists || []) {
    if (!list) continue;
    const w = list.weight == null ? 1 : Number(list.weight);
    totalWeight += w;
    const items = list.items || [];
    items.forEach((doc, idx) => {
      const id = String((doc && (doc.doc_id || doc.path)) || ("#" + idx));
      let e = acc.get(id);
      if (!e) { e = { doc, rrf: 0, ranks: {} }; acc.set(id, e); }
      e.rrf += w / (k + idx + 1);
      e.ranks[list.name || "?"] = idx + 1;
      if (doc && doc.content && !e.doc.content) e.doc = doc;
    });
  }
  return { map: acc, totalWeight: totalWeight || 1, k: Number(k) || 60 };
}

// 归一化：两路都排第一 = 1，只在单路出现最高约 0.5。
export function normRrf(entry, fused) {
  if (!entry || !fused) return 0;
  const max = fused.totalWeight / (fused.k + 1);
  return max > 0 ? entry.rrf / max : 0;
}

// ---------------- MMR 去重 ----------------

function bigrams(s) {
  const t = String(s || "").replace(/\s+/g, "");
  const set = new Set();
  for (let i = 0; i + 1 < t.length; i++) set.add(t.slice(i, i + 2));
  return set;
}

export function bigramSim(a, b) {
  const sa = bigrams(a), sb = bigrams(b);
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

// items: [{ norm, text, ... }]，返回按边际相关性选出的 k 项（保持选择顺序）。
export function mmrSelect(items, k, lambda = 0.7) {
  const pool = (items || []).slice();
  const picked = [];
  const lim = Math.max(0, Number(k) || 0);
  const lam = Number.isFinite(Number(lambda)) ? Number(lambda) : 0.7;
  while (picked.length < lim && pool.length) {
    let best = 0, bestVal = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const it = pool[i];
      const maxSim = picked.length
        ? Math.max(...picked.map((p) => bigramSim(it.text, p.text)))
        : 0;
      const val = lam * (Number(it.norm) || 0) - (1 - lam) * maxSim;
      if (val > bestVal) { bestVal = val; best = i; }
    }
    picked.push(pool.splice(best, 1)[0]);
  }
  return picked;
}
