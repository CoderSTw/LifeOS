// 时间线分析（2026-11-22）：把已入库的账单逐笔 / 微信条目按年月聚合成"历程曲线"。
// 用户原话："账单按年月聚合出『钱与工作』曲线、微信按年月聚出『关系亲疏变化』，去做。"
//
// 数据源与口径：
//   账单：documents(category='账单', source IN ('支付宝_逐笔','微信支付_逐笔','招商银行_逐笔',
//         '建设银行_逐笔','农业银行_逐笔'))，正文是 Markdown 表格：
//         | 2025-06-01 | 09:58 | 支出 | 15.00 | 商户消费 | K 凯辉 | ... | X 元 | ... | 否 |
//         列位：0=日期 1=时间 2=收/支 3=金额 4=交易类型 5=对方 6=摘要 11=自动分类 14=重复
//         "重复=是"的行不参与汇总（与账单分析报告同口径）。
//   微信：documents(category='微信') 的条目表：| 2024-01-03 | 编号 | 说话人 | 原话 | 维度 | 事件标签 | 要点 |
//         列位：0=日期 2=说话人 4=维度 5=事件标签。
//
// 红线：只读 documents 正文、确定性正则/SQL 计算，不调模型、不改原文、不臆造——
// "亲疏"是**互动量的代理指标**（消息条数/月），不是情感判断，UI 必须明示这一口径。

const BILL_SOURCES = ["支付宝_逐笔", "微信支付_逐笔", "招商银行_逐笔", "建设银行_逐笔", "农业银行_逐笔"];

function num(v) {
  const n = Number(String(v || "").replace(/[,，\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

// 拆 Markdown 表格行（容忍 \r 与首尾空格）。
function cells(line) {
  return String(line || "").replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map((x) => x.trim());
}

// 账单逐笔：返回 { ym, income, expense, byCat, rows }。ym=YYYY-MM。
export function parseBillRows(content) {
  const text = String(content || "");
  const lines = text.split(/\r?\n/);
  const months = new Map();
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const c = cells(line);
    if (c.length < 5) continue;
    const d = c[0];
    if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(d)) continue;
    const dir = c[2], amt = num(c[3]);
    if (dir !== "收入" && dir !== "支出") continue;
    if (/^是$/.test(c[14] || "")) continue; // 重复行不参与汇总
    const ym = d.slice(0, 7);
    const cat = c[11] || (dir === "收入" ? "收入-其他" : "其他");
    let m = months.get(ym);
    if (!m) months.set(ym, (m = { ym, income: 0, expense: 0, byCat: {}, rows: 0 }));
    m.rows++;
    if (dir === "收入") m.income += amt; else m.expense += amt;
    m.byCat[cat] = (m.byCat[cat] || 0) + amt;
  }
  return [...months.values()].sort((a, b) => a.ym.localeCompare(b.ym));
}

// 微信条目：返回 { ym, msgs, self, other, dims:{}, tags:{} }。
// seen 是全局去重集合：同一条原话在多维报告/清洗版里会重复出现（生产实测 417 篇聚合出 1.2 万条/月峰值），
// 用 日期|编号|原话 做指纹，只算一次——不然"亲疏曲线"会被重复派生文档抬成假高峰。
export function parseWechatRows(content, seen = new Set()) {
  const text = String(content || "");
  const lines = text.split(/\r?\n/);
  const months = new Map();
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const c = cells(line);
    if (c.length < 5) continue;
    const d = c[0];
    if (!/^(19|20)\d{2}-\d{2}-\d{2}$/.test(d)) continue;
    const who = c[2] || "";
    const dim = c[4] || "";
    const tag = c[5] || "";
    const fingerprint = d + "|" + c[1] + "|" + c[3];
    if (seen.has(fingerprint)) continue;
    seen.add(fingerprint);
    const ym = d.slice(0, 7);
    let m = months.get(ym);
    if (!m) months.set(ym, (m = { ym, msgs: 0, self: 0, other: 0, dims: {}, tags: {} }));
    m.msgs++;
    if (/^(本人|我)$/.test(who)) m.self++;
    else if (who) m.other++;
    if (dim) m.dims[dim] = (m.dims[dim] || 0) + 1;
    if (tag) m.tags[tag] = (m.tags[tag] || 0) + 1;
  }
  return [...months.values()].sort((a, b) => a.ym.localeCompare(b.ym));
}

function mergeMonths(all, keyPrefix) {
  const map = new Map();
  for (const arr of all) {
    for (const m of arr) {
      let t = map.get(m.ym);
      if (!t) map.set(m.ym, (t = { ym: m.ym, ...m }));
      else {
        for (const k of Object.keys(m)) {
          if (k === "ym") continue;
          if (typeof m[k] === "number") t[k] = (t[k] || 0) + m[k];
          else if (m[k] && typeof m[k] === "object") {
            t[k] = t[k] || {};
            for (const j of Object.keys(m[k])) t[k][j] = (t[k][j] || 0) + m[k][j];
          }
        }
      }
    }
  }
  return [...map.values()].sort((a, b) => a.ym.localeCompare(b.ym));
}

// 日缓存：曲线数据一天变一次都算频繁（逐笔账单是静态存量），按北京日缓存 24h。
// 缓存只存计算结果，不碰 documents；加新文档后可传 force=1 绕过。
async function cached(env, key, force, build) {
  const ck = "dq:curve:" + key + ":" + new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  if (!force && env.KV) {
    try {
      const hit = await env.KV.get(ck, "json");
      if (hit && hit.ok) return Object.assign({}, hit, { cached: true });
    } catch {}
  }
  const out = await build();
  if (env.KV) { try { await env.KV.put(ck, JSON.stringify(out), { expirationTtl: 60 * 60 * 26 }); } catch {} }
  return out;
}

// 云端聚合入口：只读 documents 正文，按来源分类聚合。
export async function moneyCurve(env, force) {
  return cached(env, "money", force, () => buildMoneyCurve(env));
}

async function buildMoneyCurve(env) {
  const docs = [];
  for (const src of BILL_SOURCES) {
    const r = await env.DB.prepare(
      "SELECT title, source, content FROM documents WHERE COALESCE(deleted_at,'')='' AND category='账单' AND source=?1"
    ).bind(src).all();
    for (const d of (r && r.results) || []) docs.push(d);
  }
  const months = mergeMonths(docs.map((d) => parseBillRows(d.content)), "bill");
  // 趋势摘要：近 12 个月收入/支出、峰值月、累计净额
  const last = months.slice(-12);
  const income = last.reduce((s, m) => s + m.income, 0);
  const expense = last.reduce((s, m) => s + m.expense, 0);
  const peakExpense = last.reduce((a, b) => (b.expense > (a?.expense || 0) ? b : a), null);
  return {
    ok: true,
    note: "来源：支付宝/微信支付/招商/建设/农业银行逐笔账单；重复行已剔除；金额单位元，按月求和",
    docs: docs.length,
    months: months.map((m) => ({ ym: m.ym, income: +m.income.toFixed(2), expense: +m.expense.toFixed(2), rows: m.rows, topCat: topN(m.byCat, 3) })),
    recent12: { from: last[0]?.ym || null, to: last[last.length - 1]?.ym || null, income: +income.toFixed(2), expense: +expense.toFixed(2), net: +(income - expense).toFixed(2), peakExpense: peakExpense ? { ym: peakExpense.ym, amount: +peakExpense.expense.toFixed(2) } : null }
  };
}

// 关系亲疏：互动量代理指标，不解读感情。
export async function relationCurve(env, person, force) {
  return cached(env, "rel" + (person ? ":" + person : ""), force, () => buildRelationCurve(env, person));
}

async function buildRelationCurve(env, person) {
  // 微信 417 篇正文合计 >50MB，单次 SELECT content 会撞 D1 响应上限（2026-11-22 生产实测）。
  // 改成按 doc_id 游标分批取（每批 25 篇），内存里逐批解析，不一次拉全表。
  const docs = [];
  const seen = new Set(); // 跨批共享：同一条原话被多份报告重复收录时只算一次
  let after = "", guard = 0;
  while (guard++ < 100) {
    let r;
    if (person) {
      const like = "%" + person + "%";
      r = await env.DB.prepare(
        "SELECT doc_id, content FROM documents WHERE COALESCE(deleted_at,'')='' AND category='微信' " +
        "AND (title LIKE ?1 OR source LIKE ?1) AND doc_id > ?2 ORDER BY doc_id LIMIT 25"
      ).bind(like, like, after).all();
    } else {
      r = await env.DB.prepare(
        "SELECT doc_id, content FROM documents WHERE COALESCE(deleted_at,'')='' AND category='微信' " +
        "AND doc_id > ?1 ORDER BY doc_id LIMIT 25"
      ).bind(after).all();
    }
    const batch = (r && r.results) || [];
    if (!batch.length) break;
    for (const d of batch) docs.push(d);
    after = batch[batch.length - 1].doc_id;
    if (batch.length < 25) break;
  }
  // doc_id 排序保证稳定：重复条目按固定顺序保留第一份，结果可复现。
  docs.sort((a, b) => String(a.doc_id).localeCompare(String(b.doc_id)));
  const months = mergeMonths(docs.map((d) => parseWechatRows(d.content, seen)), "wx");
  const recent = months.slice(-12);
  const total = recent.reduce((s, m) => s + m.msgs, 0);
  return {
    ok: true,
    person: person || null,
    note: "口径：每月微信条目数（互动量代理指标），不等于感情亲疏；同一原话被多份报告重复收录已按日期+编号+原话去重；维度/标签来自原条目表，未做模型推断",
    docs: docs.length,
    months: months.map((m) => ({ ym: m.ym, msgs: m.msgs, self: m.self, other: m.other, topDim: topN(m.dims, 2), topTag: topN(m.tags, 2) })),
    recent12: { from: recent[0]?.ym || null, to: recent[recent.length - 1]?.ym || null, msgs: total, avg: recent.length ? Math.round(total / recent.length) : 0 }
  };
}

function topN(obj, n) {
  return Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => ({ key: k, n: v }));
}

// —————————————————— P3 曲线下钻（2026-11-22）
// 点某月柱子 → 返回该月的账单/微信 top3 + 事件。口径与两条曲线完全一致（同一套 parse 函数），
// 保证"曲线说 2026-04 支出 23 万，下钻也能看到是哪些分类"。
// 红线：只读 documents 正文与 lifeos_event，不调模型、不臆造；关系数据是互动量代理指标，
// 下钻里只列条目数与话题，不写"感情变好/变差"。
export function filterBillRowsByMonth(content, ym) {
  return parseBillRows(content).find((m) => m.ym === ym) || null;
}
export function filterWechatRowsByMonth(content, ym, seen) {
  return parseWechatRows(content, seen).find((m) => m.ym === ym) || null;
}

export async function timelineMonth(env, ym, force) {
  if (!/^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(String(ym || ""))) return { ok: false, error: "bad_ym" };
  return cached(env, "month:" + ym, force, () => buildTimelineMonth(env, ym));
}

async function buildTimelineMonth(env, ym) {
  const out = { ok: true, ym, bills: null, wechat: null, events: [], note: "关系数据是互动量代理指标（条目数），不等于感情亲疏" };
  if (!env || !env.DB || !env.DB.prepare) return out;
  // 账单：7 份逐笔，全量不大，按 source 取（与 moneyCurve 同源）
  try {
    let income = 0, expense = 0, rows = 0; const byCat = {};
    for (const src of BILL_SOURCES) {
      const r = await env.DB.prepare(
        "SELECT content FROM documents WHERE COALESCE(deleted_at,'')='' AND category='账单' AND source=?1"
      ).bind(src).all();
      for (const d of (r && r.results) || []) {
        const m = filterBillRowsByMonth(d.content, ym);
        if (!m) continue;
        income += m.income; expense += m.expense; rows += m.rows;
        for (const [k, v] of Object.entries(m.byCat || {})) byCat[k] = (byCat[k] || 0) + v;
      }
    }
    if (rows) out.bills = { income: +income.toFixed(2), expense: +expense.toFixed(2), rows, topCat: topN(byCat, 3) };
  } catch {}
  // 微信：按 doc_id 分页取（50MB 上限），跨文档共享去重集合（与 relationCurve 同源）
  try {
    const seen = new Set(); let self = 0, other = 0, msgs = 0; const dims = {}, tags = {};
    let after = "", guard = 0;
    while (guard++ < 100) {
      const r = await env.DB.prepare(
        "SELECT doc_id, content FROM documents WHERE COALESCE(deleted_at,'')='' AND category='微信' AND doc_id > ?1 ORDER BY doc_id LIMIT 25"
      ).bind(after).all();
      const batch = (r && r.results) || [];
      if (!batch.length) break;
      for (const d of batch) {
        const m = filterWechatRowsByMonth(d.content, ym, seen);
        if (!m) continue;
        msgs += m.msgs; self += m.self; other += m.other;
        for (const [k, v] of Object.entries(m.dims || {})) dims[k] = (dims[k] || 0) + v;
        for (const [k, v] of Object.entries(m.tags || {})) tags[k] = (tags[k] || 0) + v;
      }
      after = batch[batch.length - 1].doc_id;
      if (batch.length < 25) break;
    }
    if (msgs) out.wechat = { msgs, self, other, topDim: topN(dims, 3), topTag: topN(tags, 3) };
  } catch {}
  // 事件：lifeos_event 落在该月（date YYYY-MM 或 YYYY-MM-DD）
  try {
    const r = await env.DB.prepare(
      "SELECT event_id, title, date, date_precision, category, notes, review_status FROM lifeos_event " +
      "WHERE COALESCE(deleted_at,'')='' AND (date LIKE ?1 OR date LIKE ?2) ORDER BY date DESC LIMIT 20"
    ).bind(ym + "-%", ym).all();
    out.events = ((r && r.results) || []).map((e) => ({
      event_id: e.event_id, title: e.title, date: e.date, category: e.category,
      notes: String(e.notes || "").slice(0, 120), review_status: e.review_status
    }));
  } catch {}
  return out;
}
