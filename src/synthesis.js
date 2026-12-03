// ============================================================
// LifeOS · 综合（当天的记录 + 妙想 + 手表数据，放在一起看）
//
// 他要的不是「问健康只看健康、问记录只看那一条」的片面答案，
// 而是每天有一份把几样东西串起来的东西（2026-11-19）。
//
// 两条铁律：
//   1. 只写有证据的关联：每条结论下面必须带「依据」（原话或数字）；
//   2. 不做诊断、不预测。数据不够就只报数字，不硬凑关系。
//
// 产出写进 documents（category=综合, logical_key=综合|日期, canonical=1），
// 供第二天的对话自动带上（records.recentLifeBlock）。
// ============================================================

import { beijingDate, healthTodaySummary } from "./health.js";
import { callModel } from "./model-router.js";

const CATEGORY = "综合";

const SYNTH_SYSTEM = [
  "你在给一个人做「当天」的综合回顾。输入是他今天记的事、想法，以及手表上的睡眠/步数/心率。",
  "只输出一个 JSON 对象，不要 markdown 代码块，不要解释。",
  '格式：{"points":[{"text":"一句结论","basis":"依据：引用原话片段或具体数字"}]}',
  "",
  "规则：",
  "1. 最多 3 条；每条都必须能在输入里找到依据，basis 必须带数字或原话。宁可少写，也不要把用户的原话原样复述一遍当结论。",
  "2. 只做「关联与复述」，不做医学诊断（不说病症、不说该吃什么药）。",
  "3. 不预测未来，不做性格评判，不做道德评价。",
  "4. 没有可说的关联就返回 {\"points\":[]}，不要凑。",
  "5. 涉及具体数字时照抄输入（7.8 小时、6080 步），不要自己算新的。",
  "6. 不要写「手表提供了…」「数据包含…」这种元信息；要么说具体的关联或变化，要么不说。",
  "7. 只有输入里明确列出两天以上的数字时，才可以说「比昨天…」；否则绝不做前后比较。"
].join("\n");

function safeJson(text) {
  const raw = String(text || "").trim().replace(/^```(?:json)?/i, "").replace(/```$/s, "").trim();
  const a = raw.indexOf("{"), b = raw.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}

function noteOf(content) {
  const t = String(content || "");
  const i = t.indexOf("- Inbox：");
  return (i >= 0 ? t.slice(t.indexOf("\n\n", i) + 2) : t).replace(/\s+/g, " ").trim();
}

async function sha256Hex(text) {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text || "")));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch { return ""; }
}

const MOOD_RE = /(很累|累|疲惫|没劲|烦|焦虑|难受|心情|状态|压力|失眠|睡不好|不舒服|开心|爽|兴奋)/;

export async function gatherDay(env, day) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(String(day || "")) ? String(day) : beijingDate(Date.now());
  const out = { day: d, records: [], ideas: [], health: null, today: null };
  try {
    const r = await env.DB.prepare(
      "SELECT title, content FROM documents WHERE category='日常记录' AND COALESCE(deleted_at,'')='' " +
      "AND content LIKE ?1 ORDER BY created_at ASC LIMIT 30"
    ).bind("%记录时间：" + d + "%").all();
    out.records = ((r && r.results) || []).map((x) => noteOf(x.content).slice(0, 200)).filter(Boolean);
  } catch {}
  try {
    const r = await env.DB.prepare(
      "SELECT content FROM lifeos_idea WHERE record_date=?1 OR substr(created_at,1,10)=?1 " +
      "ORDER BY created_at ASC LIMIT 20"
    ).bind(d).all();
    out.ideas = ((r && r.results) || []).map((x) => String(x.content || "").replace(/\s+/g, " ").slice(0, 160)).filter(Boolean);
  } catch {}
  try { out.health = await healthTodaySummary(env); } catch {}
  try {
    const r = await env.DB.prepare(
      "SELECT steps, exercise_minutes, active_energy_kcal FROM health_daily WHERE date=?1"
    ).bind(d).first();
    out.today = r || null;
  } catch {}
  try {
    const r = await env.DB.prepare(
      "SELECT date, sleep_total_min, steps FROM health_daily ORDER BY date DESC LIMIT 4"
    ).all();
    out.recentHealth = ((r && r.results) || []);
  } catch { out.recentHealth = []; }
  return out;
}

function fallbackPoints(g) {
  const pts = [];
  const sleepMin = g.health && g.health.ok ? g.health.sleep_min : null;
  const ySteps = g.health && g.health.ok ? g.health.steps : null;
  const tSteps = g.today && g.today.steps != null ? Number(g.today.steps) : null;
  if (sleepMin != null) {
    pts.push({
      text: "昨晚睡了 " + (sleepMin / 60).toFixed(1) + " 小时" +
        (ySteps != null ? "，昨天 " + ySteps + " 步" : "") +
        (tSteps != null && tSteps > 500 ? "，今天到现在 " + tSteps + " 步" : "") + "。",
      basis: "依据：手表日聚合 " + g.day
    });
  }
  if (g.records.length) {
    pts.push({
      text: "今天记了 " + g.records.length + " 条，第一条：" + g.records[0].slice(0, 36),
      basis: "依据：今天的日常记录"
    });
  }
  if (g.ideas.length) {
    pts.push({
      text: "今天有 " + g.ideas.length + " 条想法：" + g.ideas[0].slice(0, 36),
      basis: "依据：今天的妙想"
    });
  }
  const moods = g.records.filter((x) => MOOD_RE.test(x)).slice(0, 1);
  if (moods.length) pts.push({ text: "状态记录：" + moods[0].slice(0, 40), basis: "依据：原话" });
  return pts.slice(0, 3);
}

// 生成/刷新某天的综合。幂等：同一天只保留一篇（logical_key=综合|日期），重跑就覆盖正文。
export async function buildDailySynthesis(env, { day, call, force } = {}) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const g = await gatherDay(env, day);
  // U-048：原来只要 1 条记录就生成，而「综合」的活是找**关联**——1 条凑不出关联，
  // 模型只能把原话复述成「今天仍在持续戒烟」这种零信息量的句子（2026-11-20 那篇就是这样）。
  // 门槛提到 2 条（记录 + 想法合计）：不够就跳过，宁可今天没有综合，也不摆一句废话。
  if (g.records.length + g.ideas.length < 2) {
    return { ok: true, skipped: "too_thin", day: g.day, records: g.records.length, ideas: g.ideas.length };
  }
  const modelCall = typeof call === "function" ? call : (e, a) => callModel(e, a);

  const input = [
    "日期：" + g.day,
    "今天记的事（共 " + g.records.length + " 条）：",
    g.records.map((x, i) => (i + 1) + ". " + x).join("\n") || "（无）",
    "今天的想法（共 " + g.ideas.length + " 条）：",
    g.ideas.map((x, i) => (i + 1) + ". " + x).join("\n") || "（无）",
    g.health && g.health.ok
      ? "手表（昨晚睡眠在 " + g.health.yesterday + " 这行）：睡眠 " +
        (g.health.sleep_min == null ? "未同步" : g.health.sleep_min + " 分钟") +
        "；静息心率 " + (g.health.resting_hr == null ? "未同步" : g.health.resting_hr + " bpm") +
        "；HRV " + (g.health.hrv_ms == null ? "未同步" : g.health.hrv_ms + " ms") +
        "；昨天步数 " + (g.health.steps == null ? "未同步" : g.health.steps)
      : "手表：未同步",
    // 今天还没过完，步数小于 500 基本是凌晨的半截数据，别拿去当结论。
    g.today && g.today.steps != null && Number(g.today.steps) > 500 ? "今天步数：" + g.today.steps : "",
    g.recentHealth && g.recentHealth.length
      ? "最近几晚（日期｜睡眠分钟｜步数，睡眠按入睡日开始那天入库）：\n" +
        g.recentHealth.map((r) => r.date + "｜" + (r.sleep_total_min == null ? "未同步" : r.sleep_total_min) + "｜" + (r.steps == null ? "未同步" : r.steps)).join("\n")
      : ""
  ].filter(Boolean).join("\n");

  let points = [];
  let source = "rule";
  try {
    const r = await modelCall(env, {
      messages: [{ role: "system", content: SYNTH_SYSTEM }, { role: "user", content: input.slice(0, 4000) }],
      maxTokens: 400, temperature: 0, timeoutMs: 12000, freeOnly: true, task: "synthesis", role: "small"
    });
    if (r && r.ok) {
      const j = safeJson(r.text);
      if (j && Array.isArray(j.points)) {
        points = j.points
          .map((p) => ({ text: String((p && p.text) || "").trim().slice(0, 160), basis: String((p && p.basis) || "").trim().slice(0, 160) }))
          .filter((p) => p.text && p.basis)
          .slice(0, 3);
        if (points.length) source = "model";
      }
    }
  } catch { /* 模型挂了就走规则版 */ }
  if (!points.length) points = fallbackPoints(g);

  const body = [
    "# 综合", "",
    "- 日期：" + g.day,
    "- 来源：daily_synthesis（" + source + "）",
    "- 依据：" + g.records.length + " 条记录 / " + g.ideas.length + " 条想法",
    "",
    "## 今天的结论",
    points.length ? points.map((p, i) => (i + 1) + ". " + p.text + "（" + p.basis + "）").join("\n") : "（今天没有可关联的内容。）",
    ""
  ].join("\n");

  const now = new Date().toISOString();
  const sha = await sha256Hex(body);
  const bytes = new TextEncoder().encode(body).length;
  const logical = CATEGORY + "|" + g.day;
  const title = g.day.slice(5).replace("-", "月") + "日 综合";
  let docId = "";
  try {
    const old = await env.DB.prepare("SELECT doc_id FROM documents WHERE logical_key=?1 LIMIT 1").bind(logical).first();
    if (old && old.doc_id) {
      docId = old.doc_id;
      // P1-B（2026-11-23）：正文入口统一为 content。body_md 列保留但不再双写
      // （11-19 主链路已停，这里补上综合文档这一漏网路径；生产旧值与 content 全等）。
      await env.DB.prepare(
        "UPDATE documents SET title=?, content=?, body_bytes=?, sha256=?, updated=?, updated_at=?, " +
        "canonical=1, deleted_at=NULL WHERE doc_id=?"
      ).bind(title, body, bytes, sha, now, now, docId).run();
    } else {
      docId = "doc_syn_" + g.day.replace(/-/g, "") + "_" + Math.random().toString(36).slice(2, 6);
      await env.DB.prepare(
        "INSERT INTO documents (doc_id,path,title,category,sha256,body_md,body_bytes,created,updated,source," +
        "content,status,created_at,updated_at,logical_key,layer,authority,canonical,quality_state)" +
        " VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8,?9,?10,'active',?8,?8,?11,'derived','daily_synthesis',1,'ok')"
      ).bind(
        docId, "综合/" + g.day + ".md", title, CATEGORY, sha, "", bytes, now,
        "daily_synthesis", body, logical
      ).run();
    }
  } catch (e) {
    return { ok: false, code: "write_failed", detail: String(e).slice(0, 160), day: g.day, points };
  }
  return {
    ok: true, day: g.day, doc_id: docId, source,
    points: points.map((p) => p.text),
    records: g.records.length, ideas: g.ideas.length
  };
}

// U-048：两个日期（YYYY-MM-DD）之间差几天；算不出来就当无穷远。
function daysBetween(fromDay, toDay) {
  const a = Date.parse(String(fromDay) + "T00:00:00Z");
  const b = Date.parse(String(toDay) + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return Math.round((b - a) / 86400000);
}

// 综合的保质期：只对「最近两天」有意义（今天 / 昨天）。
// U-048 之前这里只取最新一篇、不看日期，结果 2026-11-20 那条
// 「今天仍在持续戒烟」一直挂在今天页，被当成今天的结论显示了 12 天。
export const SYNTHESIS_FRESH_DAYS = 2;

// 最近一篇综合：给对话当背景，也给接口看。
export async function latestSynthesis(env) {
  if (!env || !env.DB) return { ok: false, points: [] };
  try {
    const row = await env.DB.prepare(
      "SELECT doc_id, title, content, created_at FROM documents WHERE category='综合' " +
      "AND COALESCE(deleted_at,'')='' ORDER BY created_at DESC LIMIT 1"
    ).first();
    if (!row) return { ok: true, empty: true, points: [] };
    const content = String(row.content || "");
    const day = (content.match(/- 日期：(\d{4}-\d{2}-\d{2})/) || [])[1] || "";
    const age = daysBetween(day, beijingDate(Date.now()));
    if (!day || age > SYNTHESIS_FRESH_DAYS) {
      return { ok: true, empty: true, stale: true, day, age, points: [] };
    }
    const points = content.split("\n")
      .filter((l) => /^\d+\.\s/.test(l.trim()))
      .map((l) => l.trim().replace(/^\d+\.\s*/, "").slice(0, 200));
    return { ok: true, doc_id: row.doc_id, day, title: row.title, points, content };
  } catch (e) {
    return { ok: false, points: [], detail: String(e).slice(0, 120) };
  }
}
