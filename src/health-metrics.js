// 体检指标结构化事实层（2026-11-27）
//
// 设计口径（Owner 拍板）：
//   · Owner 自己把体检报告转成 md、文件名带「体检报告」、同一家医院 → 不做 OCR、不做跨机构归一。
//   · 全文原文仍留在 documents（L1 不动）；本模块把数值型指标抽成一行一指标（L2 观察事实）。
//   · **模型只做两件事**：把报告抽成结构化 JSON、把算好的数字写成一句注意事项。
//     查表、算差值、判高低全部由代码完成——算数不能交给模型飘。
//   · 模型调用时机：有任务就**立即用免费额度**（callModel 普通链，非 drain）。
//     夜间 drain 只是过去白天没活干时的集中消耗手段，不是调用前提。
//   · 抽错兜底：source_snippet 保留原文片段 + 一键改（metrics/correct），不进确认卡。
//
// 依赖：只 import model-router（它只依赖 free-quota，无环）。D1 全部走 env.DB。

import { callModel } from "./model-router.js";

// ---------------------------------------------------------------- 指标别名表
// key 为归一后的稳定标识；label 列表按「长的在前」排序，解析时取最长命中，
// 避免「血糖」抢在「空腹血糖」前面、「胆固醇」抢在「总胆固醇」前面。
const METRIC_ALIASES = [
  ["uric_acid", "尿酸", ["血尿酸", "尿酸", "UA", "URIC ACID"]],
  ["fasting_glucose", "空腹血糖", ["空腹血糖", "空腹葡萄糖", "GLU", "FPG", "血糖"]],
  ["total_cholesterol", "总胆固醇", ["总胆固醇", "血清总胆固醇", "CHOL", "TC", "胆固醇"]],
  ["triglycerides", "甘油三酯", ["甘油三酯", "三酰甘油", "TG"]],
  ["ldl_c", "低密度脂蛋白", ["低密度脂蛋白胆固醇", "低密度脂蛋白", "LDL-C", "LDL"]],
  ["hdl_c", "高密度脂蛋白", ["高密度脂蛋白胆固醇", "高密度脂蛋白", "HDL-C", "HDL"]],
  ["hemoglobin", "血红蛋白", ["血红蛋白", "HGB", "Hb"]],
  ["wbc", "白细胞", ["白细胞计数", "白细胞", "WBC"]],
  ["rbc", "红细胞", ["红细胞计数", "红细胞", "RBC"]],
  ["platelet", "血小板", ["血小板计数", "血小板", "PLT"]],
  ["alt", "谷丙转氨酶", ["丙氨酸氨基转移酶", "谷丙转氨酶", "ALT", "GPT"]],
  ["ast", "谷草转氨酶", ["天门冬氨酸氨基转移酶", "谷草转氨酶", "AST", "GOT"]],
  ["creatinine", "肌酐", ["血肌酐", "肌酐", "CREA", "CR"]],
  ["bun", "尿素氮", ["尿素氮", "尿素", "BUN"]],
  ["tbil", "总胆红素", ["总胆红素", "TBIL"]],
  ["systolic_bp", "收缩压", ["收缩压", "高压", "SBP"]],
  ["diastolic_bp", "舒张压", ["舒张压", "低压", "DBP"]],
  ["bmi", "体重指数", ["体重指数", "BMI"]],
  ["weight", "体重", ["体重"]],
  ["height", "身高", ["身高"]],
  ["tsh", "促甲状腺激素", ["促甲状腺激素", "TSH"]],
  ["hbA1c", "糖化血红蛋白", ["糖化血红蛋白", "HbA1c", "HBA1C"]]
];

export const METRIC_LABELS = Object.freeze(
  METRIC_ALIASES.map(([key, label]) => ({ key, label }))
);

function norm(s) { return String(s == null ? "" : s).trim().toUpperCase().replace(/\s+/g, ""); }

// 从任意写法（中文名/英文缩写/带单位）归一到 metric_key；不认识的保留原文小写 key。
export function normalizeMetricKey(label) {
  const n = norm(label);
  if (!n) return "";
  for (const [key, , aliases] of METRIC_ALIASES) {
    for (const a of aliases) if (n === norm(a)) return key;
  }
  // 包含式命中（如「血清尿酸测定」），仍需足够长避免误伤
  for (const [key, , aliases] of METRIC_ALIASES) {
    for (const a of aliases) {
      const an = norm(a);
      if (an.length >= 2 && n.includes(an)) return key;
    }
  }
  return String(label).trim().toLowerCase().replace(/\s+/g, "_").slice(0, 60);
}

export function metricDisplayName(key) {
  for (const [k, label] of METRIC_ALIASES) if (k === key) return label;
  return String(key || "");
}

// ---------------------------------------------------------------- 年份与问题解析
function currentYear() {
  return Number(new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 4));
}

// 报告年份优先取文档已解析的 occurred_at / 标题里的年份，再从正文前 2000 字找。
export function extractExamYear(title, content, occurredAt) {
  const fromOcc = /^(20\d{2})/.exec(String(occurredAt || ""));
  if (fromOcc) return Number(fromOcc[1]);
  const fromTitle = /(20\d{2})/.exec(String(title || ""));
  if (fromTitle) return Number(fromTitle[1]);
  const fromBody = /(20\d{2})[年\-/.]/.exec(String(content || "").slice(0, 2000));
  return fromBody ? Number(fromBody[1]) : currentYear();
}

const COMPARE_RE = /对比|比较|相比|变化|涨|降|差多少|差值|同比|增幅|减少|增加|多了|少了|升高|下降/;

// 解析问句 → { key, years[], compare, label }；不是指标问句返回 null。
// 必须带「我的/我/报告」或明确年份或对比意图，避免把通用常识题（「尿酸高怎么办」）劫走。
export function parseMetricQuestion(question) {
  const q = String(question || "").trim();
  if (!q) return null;
  let key = "", label = "";
  // 按别名长度降序扫，最长命中优先
  const candidates = [];
  for (const [k, display, aliases] of METRIC_ALIASES) {
    for (const a of aliases) {
      if (q.toLowerCase().includes(String(a).toLowerCase())) {
        candidates.push({ k, display, len: String(a).length });
      }
    }
  }
  candidates.sort((a, b) => b.len - a.len);
  if (!candidates.length) return null;
  key = candidates[0].k; label = candidates[0].display;

  const y = currentYear();
  const years = [];
  const explicit = Array.from(q.matchAll(/(20\d{2})年?/g)).map((m) => Number(m[1]));
  for (const v of explicit) if (v >= 2000 && v <= y + 1 && !years.includes(v)) years.push(v);
  if (/今年|本年|这一年/.test(q) && !years.includes(y)) years.push(y);
  if (/去年|上年/.test(q) && !years.includes(y - 1)) years.push(y - 1);
  if (/前年/.test(q) && !years.includes(y - 2)) years.push(y - 2);

  const personal = /(我的|我|本人|报告|体检)/.test(q);
  const compare = COMPARE_RE.test(q) || years.length >= 2;
  if (!personal && !years.length && !compare) return null;
  return { key, label, years: years.sort((a, b) => a - b), compare, personal };
}

// 给问答路由的门禁用：真·指标数值问句（带年份或对比，且明确是指标）。
// 只认这类才让位——「尿酸高怎么办」这种常识题仍走原链路。
export function isMetricValueQuestion(question) {
  const p = parseMetricQuestion(question);
  return !!(p && (p.years.length || p.compare));
}

// ---------------------------------------------------------------- 查表（D1 只读几行）
export async function queryMetricRows(env, key, years) {
  if (!env || !env.DB || !key) return [];
  const ys = Array.isArray(years) ? years.filter((n) => Number.isInteger(n) && n >= 2000) : [];
  let sql, binds;
  if (ys.length) {
    const ph = ys.map(() => "?").join(",");
    sql = "SELECT year, value, unit, ref_low, ref_high, flag, metric_label, observed_at, source_snippet, source_kind " +
      "FROM health_metrics WHERE metric_key=? AND year IN (" + ph + ") " +
      "ORDER BY year ASC, observed_at DESC, id DESC";
    binds = [key].concat(ys);
  } else {
    sql = "SELECT year, value, unit, ref_low, ref_high, flag, metric_label, observed_at, source_snippet, source_kind " +
      "FROM health_metrics WHERE metric_key=? ORDER BY year ASC, observed_at DESC, id DESC";
    binds = [key];
  }
  try {
    const rs = await env.DB.prepare(sql).bind(...binds).all();
    return (rs && rs.results) || [];
  } catch { return []; }
}

function fmtNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

// 百分比只留 1 位——「+7.9%」比「+7.94%」更像人说话， precision 够用
function fmtPct(v) {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : String(v);
}

function judge(row) {
  const v = Number(row.value);
  if (row.ref_high != null && v > Number(row.ref_high)) return "偏高";
  if (row.ref_low != null && v < Number(row.ref_low)) return "偏低";
  return "在参考区间内";
}

// 每个年份只取最新一条（同指标多次复查都留，问答取最新）
function latestPerYear(rows) {
  const m = new Map();
  for (const r of rows) if (!m.has(Number(r.year))) m.set(Number(r.year), r);
  return m;
}

function deterministicAdvice(rowsByYear, compare, targetRow) {
  const list = Array.from(rowsByYear.values());
  if (!list.length) return "";
  if (compare && list.length >= 2) {
    const first = list[0], last = list[list.length - 1];
    const d = Number(last.value) - Number(first.value);
    const pct = Number(first.value) ? (d / Number(first.value) * 100) : 0;
    if (Math.abs(pct) < 3) return "两年差别很小，按原来的节奏复查就好。";
    if (d > 0) return "数值在往上走，留意日常习惯，按医生建议的间隔复查。";
    return "数值往下走了，继续保持，按医生建议的间隔复查。";
  }
  // 单年：只描述正在回答的那一行，绝不能取「所有年份里的最后一行」——
  // 问 2025 却拿 2026 的数值判高低，就会出现「420 在区间内，注意却说偏高」这种自相矛盾。
  const st = judge(targetRow || list[list.length - 1]);
  if (st === "在参考区间内") return "这一项在参考区间内，按原来的节奏复查就好。";
  return "这一项" + st + "，建议留意日常习惯并按医生建议复查；这里只是数据对照，不是诊断。";
}

// 模型只写一句注意事项：只喂算好的数字，明确禁止复述/改算/诊断。
async function modelAdvice(env, facts, fallback) {
  // 模型池可用性由 callModel 内部判断（它会遍历已配置的免费通道）；这里直接尝试，失败回落代码建议。
  try {
    const r = await callModel(env, {
      messages: [
        { role: "system", content: "你在给一个人写体检指标的注意事项。下面所有数字都是已经算好的事实，你不许改写、复述或重新计算任何数字，也不许给诊断、用药建议或引用你训练数据里的参考值。只输出一句不超过 60 字的中文生活注意事项，不要标点以外的前缀，不要解释。" },
        { role: "user", content: facts }
      ],
      maxTokens: 120, temperature: 0, timeoutMs: 15000
    });
    if (r && r.ok && String(r.text || "").trim()) {
      return String(r.text).trim().replace(/^["「]|["」]$/g, "").slice(0, 120);
    }
  } catch {}
  return fallback;
}

// 主入口：不是指标问句 / 没有数据 → 返回 null 交给原问答链路。
export async function answerMetricQuestion(env, question) {
  const parsed = parseMetricQuestion(question);
  if (!parsed) return null;
  const rows = await queryMetricRows(env, parsed.key, parsed.years);
  if (!rows.length) {
    return {
      ok: true, hit: true, empty: true,
      answer: "档案的体检指标里还没找到「" + parsed.label + "」。如果报告已经上传但还没抽完，等后台抽取完成再问；也可以直接翻档案库看报告原文。"
    };
  }
  const byYear = latestPerYear(rows);
  const label = parsed.label;
  const parts = [];
  const yearList = Array.from(byYear.keys()).sort((a, b) => a - b);
  const unitOf = (r) => (r && r.unit ? " " + r.unit : "");

  if (parsed.compare && yearList.length >= 2) {
    const a = byYear.get(yearList[0]), b = byYear.get(yearList[yearList.length - 1]);
    const d = Number(b.value) - Number(a.value);
    const pct = Number(a.value) ? (d / Number(a.value) * 100) : 0;
    const sign = d > 0 ? "涨了" : d < 0 ? "降了" : "持平";
    const detail = d === 0 ? "" : "，" + sign + " " + fmtNum(Math.abs(d)) + unitOf(b) +
      "（" + (d > 0 ? "+" : "") + fmtPct(pct) + "%）";
    for (const y of yearList) {
      const r = byYear.get(y);
      parts.push(y + " 年 " + fmtNum(r.value) + unitOf(r));
    }
    const head = label + "：" + parts.join("，") + detail + "。";
    const fallback = deterministicAdvice(byYear, true);
    const advice = await modelAdvice(env,
      label + "，" + yearList[0] + " 年 " + fmtNum(a.value) + unitOf(a) + "，" +
      yearList[yearList.length - 1] + " 年 " + fmtNum(b.value) + unitOf(b) + "，" +
      sign + fmtNum(Math.abs(d)) + unitOf(b) + "（" + fmtPct(pct) + "%）。只写一句注意事项。",
      fallback);
    return { ok: true, hit: true, answer: head + (advice ? "\n注意：" + advice : ""), years: yearList };
  }

  // 单年（或未指定年份取最新）：直接给数值
  const y = parsed.years.length ? parsed.years[parsed.years.length - 1] : yearList[yearList.length - 1];
  const row = byYear.get(y) || byYear.get(yearList[yearList.length - 1]);
  const ref = row.ref_low != null || row.ref_high != null
    ? "（参考 " + (row.ref_low != null ? fmtNum(row.ref_low) : "—") + "–" +
      (row.ref_high != null ? fmtNum(row.ref_high) : "—") + unitOf(row) + "，" + judge(row) + "）"
    : "";
  const head = "你 " + Number(row.year) + " 年的" + label + "是 " + fmtNum(row.value) + unitOf(row) + ref + "。";
  const fallback = deterministicAdvice(byYear, false, row);
  const advice = await modelAdvice(env,
    label + "，" + Number(row.year) + " 年 " + fmtNum(row.value) + unitOf(row) + ref + "。只写一句注意事项。",
    fallback);
  return { ok: true, hit: true, answer: head + (advice ? "\n注意：" + advice : ""), years: [Number(row.year)] };
}

// ---------------------------------------------------------------- 报告抽取（模型第一步）
const EXTRACT_SYSTEM = [
  "你是体检报告结构化抽取器。只从给定原文里抄出数值型检验指标，绝不推算、绝不补充医学常识。",
  "严格输出 JSON，不要 markdown 代码块，不要解释：",
  '{"year":2026,"date":"2026-03-01","metrics":[{"label":"尿酸","value":428,"unit":"μmol/L","ref_low":208,"ref_high":428,"flag":"↑","snippet":"尿酸 428 μmol/L 208-428"}]}',
  "字段说明：value 必须是阿拉伯数字；没有参考区间就填空 null；flag 是报告自带的箭头或 H/L，没有填空字符串；snippet 必须是原文里包含该指标的原句（不超过 80 字）。",
  "只抽有明确数字的指标；文字结论、影像描述、建议段落一律不抽。原文没有的字段不要编。"
].join("\n");

export function parseExtractionJson(text) {
  let s = String(text || "").trim();
  s = s.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}

export async function extractMetricsFromReport(env, { docId, title, content, occurredAt }) {
  const text = String(content || "").slice(0, 60000);
  const year = extractExamYear(title, content, occurredAt);
  const r = await callModel(env, {
    messages: [
      { role: "system", content: EXTRACT_SYSTEM },
      { role: "user", content: "报告标题：" + String(title || "") + "\n报告年份线索：" + year + "\n\n原文：\n" + text }
    ],
    maxTokens: 2400, temperature: 0, timeoutMs: 60000
  });
  if (!r || !r.ok) return { ok: false, code: (r && r.code) || "model_failed", year, metrics: [] };
  const obj = parseExtractionJson(r.text);
  if (!obj || !Array.isArray(obj.metrics)) return { ok: false, code: "bad_json", year, metrics: [] };
  const out = [];
  const now = new Date().toISOString();
  for (let i = 0; i < obj.metrics.length; i++) {
    const m = obj.metrics[i];
    const v = Number(m && m.value);
    if (!Number.isFinite(v)) continue;
    const label = String(m.label || "").slice(0, 60) || "指标" + (i + 1);
    out.push({
      row_key: String(docId) + ":" + i,
      doc_id: String(docId),
      title: String(title || "").slice(0, 300),
      year: Number(m.year) || year,
      observed_at: String(m.date || obj.date || "").slice(0, 20) || null,
      metric_key: normalizeMetricKey(label),
      metric_label: label,
      value: v,
      unit: m.unit ? String(m.unit).slice(0, 30) : null,
      ref_low: m.ref_low == null || m.ref_low === "" ? null : Number(m.ref_low),
      ref_high: m.ref_high == null || m.ref_high === "" ? null : Number(m.ref_high),
      flag: m.flag ? String(m.flag).slice(0, 10) : "",
      source_snippet: m.snippet ? String(m.snippet).slice(0, 500) : "",
      confidence: 0.9,
      source_kind: "model",
      layer: "L2",
      created_at: now, updated_at: now
    });
  }
  return { ok: true, year, metrics: out, model: r.model, label: r.label };
}

export async function writeMetricRows(env, rows) {
  if (!env || !env.DB || !Array.isArray(rows) || !rows.length) return { ok: true, written: 0 };
  let written = 0;
  const cols = ["row_key", "doc_id", "title", "year", "observed_at", "metric_key", "metric_label",
    "value", "unit", "ref_low", "ref_high", "flag", "source_snippet", "confidence", "source_kind", "layer", "created_at", "updated_at"];
  const sql = "INSERT OR IGNORE INTO health_metrics (" + cols.join(",") + ") VALUES (" + cols.map(() => "?").join(",") + ")";
  for (const m of rows) {
    try {
      const rs = await env.DB.prepare(sql).bind(...cols.map((c) => (m[c] === undefined ? null : m[c]))).run();
      const ch = rs && (rs.meta ? rs.meta.changes : rs.changes);
      written += ch === undefined ? 1 : Number(ch);
    } catch {}
  }
  return { ok: true, written };
}

// 一键改：直接生效，保留 source_snippet，不进确认卡。
export async function correctMetric(env, { id, value, unit, metric_label, ref_low, ref_high }) {
  if (!env || !env.DB || !id) return { ok: false, code: "bad_id" };
  const v = Number(value);
  if (!Number.isFinite(v)) return { ok: false, code: "bad_value" };
  const sets = ["value=?", "unit=?", "source_kind='manual'", "confidence=1", "updated_at=?"];
  const binds = [v, unit ? String(unit).slice(0, 30) : null, new Date().toISOString()];
  if (metric_label) { sets.push("metric_label=?"); binds.push(String(metric_label).slice(0, 60)); }
  if (ref_low !== undefined) { sets.push("ref_low=?"); binds.push(ref_low === "" ? null : Number(ref_low)); }
  if (ref_high !== undefined) { sets.push("ref_high=?"); binds.push(ref_high === "" ? null : Number(ref_high)); }
  binds.push(id);
  await env.DB.prepare("UPDATE health_metrics SET " + sets.join(",") + " WHERE id=?").bind(...binds).run();
  return { ok: true, id, value: v };
}

export async function listMetrics(env, { year, limit } = {}) {
  if (!env || !env.DB) return { ok: true, rows: [] };
  const lim = Math.max(1, Math.min(500, Number(limit) || 200));
  let sql = "SELECT id, year, metric_key, metric_label, value, unit, ref_low, ref_high, flag, source_snippet, source_kind, observed_at FROM health_metrics";
  const binds = [];
  if (year) { sql += " WHERE year=?"; binds.push(Number(year)); }
  sql += " ORDER BY year DESC, metric_key ASC, id DESC LIMIT ?"; binds.push(lim);
  try {
    const rs = await env.DB.prepare(sql).bind(...binds).all();
    return { ok: true, rows: (rs && rs.results) || [] };
  } catch { return { ok: true, rows: [] }; }
}

// ---------------------------------------------------------------- 自动归类（规则优先 + 模型即时兜底）
const CATEGORY_RULES = [
  ["体检", /体检报告|体检|健康检查|物理检查/],
  ["回忆录", /回忆录|口述|自传/],
  ["账单", /账单|流水|消费记录|对账单/],
  ["微信", /微信|聊天记录|wechat/i],
  ["小红书", /小红书|xiaohongshu/i],
  ["画像", /画像|profile/i],
  ["时间线", /时间线|timeline/i],
  ["OCR", /OCR|扫描件/i],
  ["健康", /手表|AppleHealth|健康数据|睡眠记录/i],
  ["财务", /财务|理财|保险|股票|基金/],
  ["地理", /地理|足迹|行程|旅行/]
];
export const AUTO_CATEGORIES = Object.freeze(CATEGORY_RULES.map(([c]) => c).concat(["日常记录", "uncategorized"]));

export function ruleCategory(path, content) {
  const p = String(path || "");
  // 文件名优先；正文只在前 1200 字找，避免把全文里偶发的词当分类
  const head = String(content || "").slice(0, 1200);
  for (const [cat, re] of CATEGORY_RULES) if (re.test(p)) return cat;
  for (const [cat, re] of CATEGORY_RULES) if (re.test(head)) return cat;
  return null;
}

// 规则判不出 → 立即调模型（普通免费链，非 drain）。失败回落 uncategorized，绝不阻塞上传。
export async function autoCategory(env, path, content) {
  const byRule = ruleCategory(path, content);
  if (byRule) return { category: byRule, source: "rule" };
  try {
    const r = await callModel(env, {
      messages: [
        { role: "system", content: "你是档案分类器。只输出一个分类词，不要解释、不要标点。可选：" + AUTO_CATEGORIES.join("、") + "。判断依据是文件名和正文开头属于哪一类个人资料。" },
        { role: "user", content: "文件名：" + String(path || "") + "\n正文开头：" + String(content || "").slice(0, 800) }
      ],
      maxTokens: 24, temperature: 0, timeoutMs: 15000
    });
    if (r && r.ok) {
      const t = String(r.text || "").trim().replace(/[。，「」"']/g, "");
      for (const c of AUTO_CATEGORIES) if (t === c || t.includes(c)) return { category: c, source: "model", model: r.model };
    }
  } catch {}
  return { category: "uncategorized", source: "fallback" };
}
