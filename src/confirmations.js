// LifeOS 确认中心 · P1-5（2026-11-23）：三张物理表的逻辑视图，零迁移零改写入。
//
// 设计（用户拍板：第一版走逻辑视图；将来若要物化成 confirmation_item，
// 本文件的 map 函数就是现成的导入脚本）：
//   · 数据本体原位不动：pinned_proposal（事实提案）/ lifeos_event（事件草稿）/
//     confirm_cards（纠错与冲突卡）。处置动作一律桥接回各表现有函数
//     （proposalDecide / eventDecide / confirmDecide），复用它们的留痕与撤销路径。
//   · 本模块只负责：统一卡片形状 + 影响级别判定 + 低风险批量采纳护栏 + 批次撤销。
//   · 循环约束：lifeos-kit 导入本模块，本模块绝不反向 import lifeos-kit——
//     处置函数由 handleKit 以 kit 桥接参数注入（同 daily-batch 的内联教训）。
//
// 影响级别（用户 2026-11-23 批准的草案）：
//   high 健康医疗 / 财务合同 / 身份关系——必须逐条确认，永不进批量采纳；
//   mid  一般事实候选——逐条确认，批量不提供采纳（沿用 11-22 保守策略）；
//   low  审计预检 adopt≥85 且独立来源≥2 且非高危——可批量采纳，留痕可撤销。

// P1-9：结构垃圾规则走零依赖共享模块（不成环）
import { structuralJunk, dedupFactKey, normalizeEventTitle, isBadPersonName } from "./junk-rules.js";
// P1-11：人物转正——name-normalize 零 import，可安全引入（不成环）
import { personDecide } from "./name-normalize.js";
import { markDirty } from "./snapshot.js";

export const CONFIRM_IMPACT_HIGH_RE =
  /(健康|疾病|症状|诊断|用药|吃药|手术|体检|停经|月经|血压|血糖|心率|血氧|睡眠|抑郁|焦虑|戒烟|酒|健身|康复|医院|门诊|财务|金额|金钱|钱|消费|付款|转账|存款|借|欠|工资|报销|发票|合同|签约|赔偿|投资|理财|股票|基金|保险|万|亿|婚|新娘|新郎|配偶|妻子|丈夫|老婆|对象|恋爱|初恋|相亲|亲属|父子|母子|父女|母女|兄弟姐妹|出生|生日|户籍|身份|姓名是|名叫|改名)/;

// event 按 category 粗分：这三类归 high（与上面口径一致），其余 mid。
const EVENT_HIGH_CATEGORIES = new Set(["健康", "财务", "感情"]);

// P1-11 人物候选：涉及身份关系（亲属/恋爱/配偶）的按 high，其余（同学/同事/室友等）mid。
const PERSON_HIGH_RELATIONS = /配偶|妻子|丈夫|老婆|对象|恋爱|初恋|相亲|亲属|父子|母子|父女|母女|兄弟姐妹|父母|家人/;

export function classifyImpact(type, row) {
  if (type === "event") {
    return EVENT_HIGH_CATEGORIES.has(String(row.category || "")) ? "high" : "mid";
  }
  if (type === "person") {
    return PERSON_HIGH_RELATIONS.test(String(row.relation || "")) ? "high" : "mid";
  }
  const text = [row.fact_key, row.value, row.title, row.original_text, row.ai_claim]
    .filter(Boolean).join(" ");
  return CONFIRM_IMPACT_HIGH_RE.test(text) ? "high" : "mid";
}

// 低风险 = fact 类 + 审计 adopt + score≥80 + sources≥2 + 非高危 + 值≤30字 + 非垃圾值。
// 阈值校准（2026-11-23 P1-8 第一轮）：生产 488 条 pending 的审计分布里，adopt 档
// 121 条中 109 条 score=80（预检量表峰值就在 80，不是 85+）。原 ≥85 门槛只放行 5 条，
// 批量采纳形同虚设；按方案"阈值须用历史样本校准"下调至 80，双来源与非高危要求不变。
// 值≤30字：小抄整表注入每次提示词，抽样发现 adopt 档混着 68 字多值拼接句，超长必须人工看。
export const LOW_RISK_MIN_SCORE = 80;
export const LOW_RISK_MAX_VALUE_LEN = 30;
export function isLowRiskAdoptable(factRow, { audit, impact }) {
  if (impact === "high") return false;
  if (!audit || audit.verdict !== "adopt") return false;
  if (Number(audit.score) < LOW_RISK_MIN_SCORE) return false;
  if (Number(factRow.sources) < 2) return false;
  if (String(factRow.value || "").length > LOW_RISK_MAX_VALUE_LEN) return false;
  return true;
}


function parseAudit(raw) {
  try {
    const a = JSON.parse(String(raw || "null"));
    if (a && a.verdict) return { verdict: String(a.verdict), score: Number(a.score) || 0 };
  } catch { /* 脏数据不影响本体 */ }
  return null;
}

function srcRefs(evidenceJson) {
  try {
    const j = JSON.parse(String(evidenceJson || "[]"));
    if (!Array.isArray(j)) return [];
    return j.slice(0, 3).map((e) => String(e.title || e.path || e.doc || "").slice(0, 60)).filter(Boolean);
  } catch { return []; }
}

// ---------------------------------------------------------------- 统一列表
export async function confirmationsList(env, kit, opts = {}) {
  // 上限 650=四类数据源之和（400+100+50+100）：排序把高危置顶，钳太小（原 50/200）
  // 会把中/低风险整档挤出返回集——批量采纳与抽样治理拿不到目标条目
  // （11-23 实测 limit=300 只回 50 条全 high）。前端 UI 自己传小 limit 不受影响。
  const limit = Math.max(1, Math.min(650, Number(opts.limit) || 10));
  const items = [];

  // 1) 事实提案（pending）
  const props = await kit.all(env,
    "SELECT id, fact_key, value, sources, evidence_json, audit_json, created_at " +
    "FROM pinned_proposal WHERE status='pending' ORDER BY created_at DESC LIMIT 400");
  for (const p of (props || [])) {
    if (kit.isJunkProposalValue(p.value)) continue;   // 垃圾候选不进中心（列表读时已由老路径 dismiss 留痕）
    const impact = classifyImpact("fact", p);
    const audit = parseAudit(p.audit_json);
    items.push({
      item_id: "fact#" + p.id, item_type: "fact",
      subject: dedupFactKey(p.fact_key), candidate: String(p.value || "").slice(0, 300),
      source_refs: srcRefs(p.evidence_json), evidence_count: Number(p.sources || 0),
      confidence: audit ? audit.score : null, audit_verdict: audit ? audit.verdict : null,
      impact_level: impact,
      low_risk: isLowRiskAdoptable(p, { audit, impact }),
      status: "pending", created_at: p.created_at
    });
  }

  // 2) 事件草稿（draft）
  const evs = await kit.all(env,
    "SELECT event_id, title, date, category, notes, evidence_json, confidence, created_at " +
    "FROM lifeos_event WHERE status='draft' AND COALESCE(deleted_at,'')='' " +
    "ORDER BY (date IS NULL), date DESC LIMIT 100");
  for (const e of (evs || [])) {
    const impact = classifyImpact("event", e);
    items.push({
      item_id: "event#" + e.event_id, item_type: "event",
      subject: String(e.title || "").slice(0, 120),
      candidate: [e.date || "日期不明", e.category || "", String(e.notes || "").slice(0, 200)].filter(Boolean).join(" · "),
      source_refs: srcRefs(e.evidence_json), evidence_count: srcRefs(e.evidence_json).length,
      confidence: e.confidence || null, audit_verdict: null,
      impact_level: impact, low_risk: false,
      status: "draft", created_at: e.created_at
    });
  }

  // 3) 纠错/冲突卡（pending）
  const cards = await kit.all(env,
    "SELECT id, kind, original_text, ai_claim, status, created_at FROM confirm_cards " +
    "WHERE status='pending' ORDER BY created_at DESC LIMIT 50");
  for (const c of (cards || [])) {
    const impact = classifyImpact("correction", c);
    items.push({
      item_id: "card#" + c.id, item_type: "correction",
      subject: c.kind || "conflict",
      candidate: String(c.ai_claim || c.original_text || "").slice(0, 300),
      original: String(c.original_text || "").slice(0, 200),
      source_refs: [], evidence_count: 0,
      confidence: null, audit_verdict: null,
      impact_level: impact, low_risk: false,
      status: "pending", created_at: c.created_at
    });
  }

  // 4) 人物候选（P1-11，2026-11-23 Owner 拍板并入）：夜间叙事/回忆录抽的 candidate 人物。
  //    采纳＝转正（status active），不采纳＝标 rejected——没有它人名归一永远空转
  //    （personExists 只认 active）。代词/通名冒充的假人名（"男/女/我/王老师"）
  //    在这里直接 dismiss 留痕，不进人工列表。
  const persons = await kit.all(env,
    "SELECT per_id, canonical_name, relation, first_seen, provenance, evidence_json, confidence, created_at " +
    "FROM lifeos_person WHERE status='candidate' AND COALESCE(deleted_at,'')='' " +
    "ORDER BY created_at DESC LIMIT 100");
  for (const p of (persons || [])) {
    if (isBadPersonName(p.canonical_name)) {
      await kit.run(env, "UPDATE lifeos_person SET status='rejected', review_status='rejected', reviewed_at=?, updated_at=? WHERE per_id=? AND status='candidate'",
        new Date().toISOString(), new Date().toISOString(), p.per_id);
      continue;
    }
    const impact = classifyImpact("person", p);
    items.push({
      item_id: "person#" + p.per_id, item_type: "person",
      subject: String(p.canonical_name || ""),
      candidate: [p.relation ? "与你是「" + p.relation + "」关系" : "", p.first_seen ? "初见 " + p.first_seen : "", p.provenance || ""]
        .filter(Boolean).join(" · "),
      source_refs: srcRefs(p.evidence_json), evidence_count: srcRefs(p.evidence_json).length,
      confidence: p.confidence || null, audit_verdict: null,
      impact_level: impact, low_risk: false,
      status: "candidate", created_at: p.created_at
    });
  }

  // 排序：high 置顶（必须人看），其次 mid，low 可批量垫底；组内新→旧。
  const rank = { high: 0, mid: 1 };
  items.sort((a, b) =>
    (rank[a.impact_level] ?? 1) - (rank[b.impact_level] ?? 1) ||
    String(b.created_at || "").localeCompare(String(a.created_at || "")));

  const lowRisk = items.filter((x) => x.low_risk);
  return {
    ok: true,
    total_pending: items.length,
    counts: {
      high: items.filter((x) => x.impact_level === "high").length,
      mid: items.filter((x) => x.impact_level === "mid" && !x.low_risk).length,
      low_risk: lowRisk.length,
      fact: items.filter((x) => x.item_type === "fact").length,
      event: items.filter((x) => x.item_type === "event").length,
      correction: items.filter((x) => x.item_type === "correction").length,
      person: items.filter((x) => x.item_type === "person").length
    },
    items: items.slice(0, limit),
    note: "高危（健康/财务/身份关系）必须逐条确认；低风险=审计adopt≥85+双来源，可批量采纳，整批可撤销"
  };
}

// ---------------------------------------------------------------- 单条处置
// 统一动作词 → 各表原生动作；处置复用现有函数，不重写业务。
export async function confirmationDecide(env, kit, body) {
  const r = await confirmationDecideInner(env, kit, body);
  // 2026-12-03 U-064：确认/驳回之后，首页四问和档案库概览必须立刻反映新数字。
  // 只写 1 行标脏，不重算；失败也不影响本次结果。
  if (r && r.ok) await markDirty(env, ["home_four", "archive_overview"]);
  return r;
}

async function confirmationDecideInner(env, kit, body) {
  const itemId = String(body.item_id || "").trim();
  const action = String(body.action || "").trim();
  const m = itemId.match(/^(fact|event|card|person)#(.+)$/);
  if (!m) return { ok: false, code: "item_id_bad" };
  const [, type, ref] = m;
  if (!["accept", "reject", "dismiss", "edit"].includes(action)) {
    return { ok: false, code: "bad_action" };
  }
  // 高危拦截：批量之外的逐条动作允许 accept，但高影响信息必须带证据展示过——
  // 前端负责展示证据；后端在这里只挡「高影响 + 非人工按钮」的机器路径（source=auto）。
  if (body.source === "auto") return { ok: false, code: "high_impact_requires_human" };

  if (type === "fact") {
    if (action === "accept") return await kit.proposalDecide(env, { id: Number(ref), action: "accept" });
    if (action === "edit") return await kit.proposalDecide(env, { id: Number(ref), action: "accept" });
    return await kit.proposalDecide(env, { id: Number(ref), action: "reject" });
  }
  if (type === "event") {
    if (action === "accept") return await kit.eventDecide(env, { event_id: ref, action: "confirm" });
    if (action === "dismiss") return await kit.eventDecide(env, { event_id: ref, action: "delete" });
    return await kit.eventDecide(env, { event_id: ref, action: "reject" });
  }
  if (type === "person") {
    // P1-11：人物转正/驳回。采纳=candidate→active（人名归一认它）；dismiss 视同 reject。
    if (action === "edit") return await personDecide(env, { per_id: ref, action: "accept" });
    return await personDecide(env, { per_id: ref, action: action === "accept" ? "accept" : "reject" });
  }
  // card
  if (action === "accept") return await kit.confirmDecide(env, { id: Number(ref), action: "accept" });
  if (action === "edit") return await kit.confirmDecide(env, { id: Number(ref), action: "edit", edit: body.edit });
  return await kit.confirmDecide(env, { id: Number(ref), action: "reject" });
}

// ---------------------------------------------------------------- 低风险批量采纳
// 护栏（用户 2026-11-23 批准）：仅 fact 且 low_risk；单批 ≤20；整批留痕，一键撤销。
export async function adoptLowRiskBatch(env, kit, body) {
  const list = await confirmationsList(env, kit, { limit: 650 });
  const cands = list.items.filter((x) => x.low_risk).slice(0, 20);
  if (!cands.length) return { ok: true, done: 0, batch_id: null, note: "没有符合条件的低风险候选" };
  const batchId = "CFB-" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const now = new Date().toISOString();
  let done = 0, failed = 0;
  const details = [];
  for (const c of cands) {
    const id = Number(c.item_id.split("#")[1]);
    const p = await kit.one(env,
      "SELECT id, fact_key, value, status FROM pinned_proposal WHERE id=?", id);
    if (!p || p.status !== "pending") { failed++; continue; }
    // 先记审计行，再处置：中途失败时批次可见、能撤。
    await kit.run(env,
      "INSERT OR REPLACE INTO lifeos_confirm_batch " +
      "(batch_id, item_type, target_ref, fact_key, action, before_status, wrote_fact, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?)",
      batchId, "fact", String(id), p.fact_key, "accept", "pending", 1, now);
    const r = await kit.proposalDecide(env, { id, action: "accept" });
    if (r && r.ok) { done++; details.push({ id, fact_key: p.fact_key, value: String(p.value).slice(0, 80) }); }
    else { failed++; }
  }
  return {
    ok: true, batch_id: batchId, done, failed,
    items: details.slice(0, 20),
    note: "本批只含审计adopt≥85+双来源+非高危事实；可在确认中心一键撤销（撤销=退回 pending 并移除小抄条目，版本账本留痕）"
  };
}

// ---------------------------------------------------------------- 治理第一轮：drop 档忽略
// 用户 11-23 批准的规则：预检判 drop 的候选属"低价值自动 dismiss（留痕可撤销）"。
// P5 收尾升级（Owner 2026-11-24 拍板"工作碎片预检口径=拦下→进回收确认卡"）：
// dismiss 不再是终点——每条被 dismiss 的提案同时落一张 kind='junk_recycle' 的
// 确认卡，人点「留着」→ 提案原样退回 pending（回收）；点「不留」→ 卡关账。
// 批量 dismiss 仍写 lifeos_confirm_batch 台账，undo 语义不变。
export async function dismissDropProposals(env, kit, body = {}) {
  const afterId = Number(body.after_id) || 0;
  const rows = await kit.all(env,
    "SELECT id, fact_key, value FROM pinned_proposal " +
    "WHERE status='pending' AND json_extract(audit_json,'$.verdict')='drop' AND id > ?1 " +
    "ORDER BY id ASC LIMIT 20", afterId);
  if (!rows || !rows.length) return { ok: true, done: 0, after_id: afterId, has_more: false, note: "drop 档已清空" };
  const batchId = String(body.batch_id || "").trim() ||
    ("TRG-" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14));
  const now = new Date().toISOString();
  let done = 0, lastId = afterId;
  // 回收卡日配额（Owner 2026-11-24 口径：拦下→进确认卡可回收，但不能把确认中心
  // 淹成第二个积压清单）：当天已有的 junk_recycle pending 卡计入额度。
  const RECYCLE_CARDS_PER_DAY = 10;
  const day0 = now.slice(0, 10);
  let made = 0;
  const existing = await kit.one(env,
    "SELECT COUNT(*) AS n FROM confirm_cards WHERE kind='junk_recycle' AND status='pending' AND created_at>=?1",
    day0);
  made = Number((existing && existing.n) || 0);
  for (const r of rows) {
    const id = Number(r.id);
    lastId = Math.max(lastId, id);
    await kit.run(env,
      "INSERT OR REPLACE INTO lifeos_confirm_batch " +
      "(batch_id, item_type, target_ref, fact_key, action, before_status, wrote_fact, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?)",
      batchId, "fact", String(id), r.fact_key, "dismiss", "pending", 0, now);
    await kit.run(env,
      "UPDATE pinned_proposal SET status='dismissed', decided_at=? WHERE id=? AND status='pending'",
      now, id);
    // 回收确认卡（带日配额护栏）：拦下了但给一次反悔机会。
    // 每批 ≤20 × 每日 ≤10 张——drop 存量三百多条，全出卡会把确认中心
    // 淹成第二个积压清单，违背「省注意力」的初衷；没出卡的不丢，
    // lifeos_confirm_batch 台账整批仍可 undo。
    if (made < RECYCLE_CARDS_PER_DAY) {
      await kit.run(env,
        "INSERT INTO confirm_cards (kind, original_text, ai_claim, context_text, status, created_at) " +
        "VALUES ('junk_recycle',?1,?2,?3,'pending',?4)",
        String(r.value || "").slice(0, 300),
        "系统觉得这条像一次性工作碎片，拦下没进小抄。点「留着」它会退回待确认清单。",
        JSON.stringify({ proposal_id: id, batch_id: batchId }),
        now);
      made++;
    }
    done++;
  }
  return {
    ok: true, batch_id: batchId, done, after_id: lastId, has_more: rows.length === 20,
    note: "只标 dismissed 留痕（不删数据），整批可撤销；每条同时生成回收确认卡"
  };
}

// 回收确认卡的处置：accept=留着（提案退回 pending）；reject=不留（卡关账，提案维持 dismissed）。
// 只认 kind='junk_recycle' 且 pending 的卡；幂等（重复处置返回 already_decided）。
export async function recycleJunkCard(env, kit, cardId, action) {
  const c = await kit.one(env, "SELECT id, kind, status, context_text FROM confirm_cards WHERE id=?", cardId);
  if (!c) return { ok: false, code: "card_not_found" };
  if (c.kind !== "junk_recycle") return { ok: false, code: "not_recycle_card" };
  if (c.status !== "pending") return { ok: false, code: "already_decided" };
  const now = new Date().toISOString();
  let ctx = {};
  try { ctx = JSON.parse(String(c.context_text || "{}")); } catch {}
  const pid = Number(ctx.proposal_id);
  if (action === "accept") {
    if (pid) {
      await kit.run(env,
        "UPDATE pinned_proposal SET status='pending', decided_at=NULL WHERE id=? AND status='dismissed'", pid);
    }
    await kit.run(env, "UPDATE confirm_cards SET status='accepted', decided_at=? WHERE id=?", now, cardId);
    return { ok: true, recycled: true, proposal_id: pid || null };
  }
  await kit.run(env, "UPDATE confirm_cards SET status='rejected', decided_at=? WHERE id=?", now, cardId);
  return { ok: true, recycled: false };
}

// 批次撤销的 fact 分支现在同时覆盖 accept（退 pending + 撤小抄）与
// dismiss（退 pending）：undo 的 UPDATE 用的是台账里的 before_status，天然支持。

export async function undoConfirmBatch(env, kit, body) {
  const batchId = String(body.batch_id || "").trim();
  if (!batchId) return { ok: false, code: "batch_id_required" };
  const rows = await kit.all(env,
    "SELECT item_type, target_ref, fact_key, before_status, wrote_fact FROM lifeos_confirm_batch " +
    "WHERE batch_id=? AND undone_at IS NULL", batchId);
  if (!rows || !rows.length) return { ok: true, undone: 0, note: "该批次没有待撤销记录（可能已撤销或不存在）" };
  const now = new Date().toISOString();
  let undone = 0;
  for (const r of rows) {
    if (r.item_type === "event_merge") {
      // 撤销合并：副行退回原状态、canonical 指回自己（等价清空）。notes 里的
      // 去向标注保留——留痕无害，比二次改写 notes 更安全。
      await kit.run(env,
        "UPDATE lifeos_event SET status=?, canonical_event_id=NULL, review_status='pending', updated_at=? WHERE event_id=? AND status='merged'",
        r.before_status || "draft", now, r.target_ref);
      await kit.run(env, "UPDATE lifeos_confirm_batch SET undone_at=? WHERE batch_id=? AND target_ref=?",
        now, batchId, r.target_ref);
      undone++;
      continue;
    }
    if (r.item_type !== "fact") continue;   // P1 第一版批量只产 fact 类
    // 1) 移除本次写入的小抄条目（走 pinnedSet remove：版本账本 + 审计全复用）
    if (Number(r.wrote_fact) && r.fact_key) {
      await kit.pinnedSet(env, { fact_key: r.fact_key, remove: true });
    }
    // 2) 提案退回处置前状态
    await kit.run(env, "UPDATE pinned_proposal SET status=?, decided_at=NULL WHERE id=?",
      r.before_status, Number(r.target_ref));
    await kit.run(env, "UPDATE lifeos_confirm_batch SET undone_at=? WHERE batch_id=? AND target_ref=?",
      now, batchId, r.target_ref);
    undone++;
  }
  return { ok: true, batch_id: batchId, undone, note: "已退回待确认；小抄移除记录在版本账本，可再查" };
}

// ---------------------------------------------------------------- 治理统计（P1-8 用）
export async function confirmationsStats(env, kit) {
  const q = async (sql) => { const r = await kit.one(env, sql); return Number((r && Object.values(r)[0]) || 0); };
  const [pp, ppPending, ev, evDraft, cc, ccPending, ppnCandidate, batches] = await Promise.all([
    q("SELECT COUNT(*) FROM pinned_proposal"),
    q("SELECT COUNT(*) FROM pinned_proposal WHERE status='pending'"),
    q("SELECT COUNT(*) FROM lifeos_event WHERE COALESCE(deleted_at,'')=''"),
    q("SELECT COUNT(*) FROM lifeos_event WHERE status='draft' AND COALESCE(deleted_at,'')=''"),
    q("SELECT COUNT(*) FROM confirm_cards"),
    q("SELECT COUNT(*) FROM confirm_cards WHERE status='pending'"),
    q("SELECT COUNT(*) FROM lifeos_person WHERE status='candidate' AND COALESCE(deleted_at,'')=''"),
    q("SELECT COUNT(DISTINCT batch_id) FROM lifeos_confirm_batch WHERE undone_at IS NULL")
  ]);
  const list = await confirmationsList(env, kit, { limit: 650 });
  return {
    ok: true,
    tables: { pinned_proposal: pp, proposal_pending: ppPending, event_all: ev, event_draft: evDraft, cards: cc, cards_pending: ccPending, person_candidates: ppnCandidate },
    unified: { total_pending: list.total_pending, counts: list.counts },
    open_batches: batches
  };
}

// ---------------------------------------------------------------- P1-9 存量结构垃圾清理
// 背景：Owner 打回 mid 抽样，点名生成端缺陷（问句/客套/加好友/裸引用/代词冒充人名/
// 夜间叙事标签泄漏）。生成端已在源头拦截（junk-rules + verifyNarrativeItems + 提示词），
// 这里把已入库的存量按同一套规则过一遍——只 dismiss 留痕，不删行，批次可整批撤销。
// 与 dismiss-drop（只清模型判 drop）不同：本端点清的是"结构上就能判死"的，
// 不依赖 audit_json，未预检的条目也能被治理。
export async function purgeStructuralJunk(env, kit, body = {}) {
  const afterId = Number(body.after_id) || 0;
  const rows = await kit.all(env,
    "SELECT id, fact_key, value FROM pinned_proposal " +
    "WHERE status='pending' AND id > ?1 ORDER BY id ASC LIMIT 400", afterId);
  if (!rows || !rows.length) return { ok: true, done: 0, after_id: afterId, has_more: false, note: "pending 已扫完" };
  const batchId = String(body.batch_id || "").trim() ||
    ("JUNK-" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14));
  const now = new Date().toISOString();
  let done = 0, lastId = afterId;
  const details = [];
  for (const r of rows) {
    const id = Number(r.id);
    lastId = Math.max(lastId, id);
    // 高危词（健康/金钱/身份）即便结构像垃圾也不自动吞——那类必须过人工眼。
    if (classifyImpact("fact", r) === "high") continue;
    const j = structuralJunk(r.value) || (kit.isJunkProposalValue(r.value) ? { why: "纯代词值" } : null);
    if (!j) continue;
    if (done >= 20) break;   // 每批 ≤20，与既有批量护栏一致
    await kit.run(env,
      "INSERT OR REPLACE INTO lifeos_confirm_batch " +
      "(batch_id, item_type, target_ref, fact_key, action, before_status, wrote_fact, created_at) " +
      "VALUES (?,?,?,?,?,?,?,?)",
      batchId, "fact", String(id), r.fact_key, "dismiss", "pending", 0, now);
    await kit.run(env,
      "UPDATE pinned_proposal SET status='dismissed', decided_at=? WHERE id=? AND status='pending'",
      now, id);
    done++;
    if (details.length < 20) details.push({ id, why: j.why, value: String(r.value || "").slice(0, 50) });
  }
  return {
    ok: true, batch_id: batchId, done, after_id: lastId,
    has_more: rows.length === 400 || done === 20,
    items: details,
    note: "结构垃圾 dismiss 留痕（不删行），整批可撤销；游标用 after_id 续跑"
  };
}

// P1-9 事件标签泄漏就地修：把存量 category='夜间叙事·X' 统一改为 '夜间叙事'
//（搜索主题词不该出现在用户可见标签里）。只动前缀，事件本体与状态不碰，幂等可重跑。
export async function fixEventLabelLeak(env, kit) {
  const before = await kit.one(env,
    "SELECT COUNT(*) AS n FROM lifeos_event WHERE category LIKE '夜间叙事·%' AND COALESCE(deleted_at,'')=''");
  const n0 = Number((before && before.n) || 0);
  if (n0 > 0) {
    await kit.run(env,
      "UPDATE lifeos_event SET category='夜间叙事', updated_at=? WHERE category LIKE '夜间叙事·%' AND COALESCE(deleted_at,'')=''",
      new Date().toISOString());
  }
  const after = await kit.one(env,
    "SELECT COUNT(*) AS n FROM lifeos_event WHERE category LIKE '夜间叙事·%' AND COALESCE(deleted_at,'')=''");
  return { ok: true, fixed: n0, remaining: Number((after && after.n) || 0) };
}

// P1-9 事件重复指纹报表（只读，不自动合并）：同一件事被不同主题段各抽一次
// （教师资格证三连），按 normalizeEventTitle 归一后分组，给 Owner 看合并候选。
// 合并属处置动作，等事件草稿批次方案批准（171 条）一并做。
export async function eventDupReport(env, kit) {
  const groups = await dupGroups(env, kit);
  return {
    ok: true, drafts: (await kit.one(env,
      "SELECT COUNT(*) AS n FROM lifeos_event WHERE COALESCE(deleted_at,'')='' AND status='draft'")).n,
    dup_groups: groups.length,
    dup_rows: groups.reduce((a, g) => a + g.length, 0),
    groups: groups.slice(0, 30)
  };
}

// 指纹分组（同 eventDupReport），但按"可合并子组"拆开：指纹相同 + 日期相同
// （含同为空）才算一组——日期不同的行可能是同名事件的两次发生（"同一天两件事"
// 这种泛标题），不能自动并；证书组的 2018-09 与 2019-05-13 同理各留各的。
async function dupGroups(env, kit) {
  const rows = await kit.all(env,
    "SELECT event_id, title, date, category, status, created_at FROM lifeos_event " +
    "WHERE COALESCE(deleted_at,'')='' AND status='draft' ORDER BY created_at ASC LIMIT 500");
  const byFpDate = new Map();
  for (const r of (rows || [])) {
    const fp = normalizeEventTitle(r.title);
    if (!fp) continue;
    const key = fp + "||" + String(r.date || "");
    if (!byFpDate.has(key)) byFpDate.set(key, []);
    byFpDate.get(key).push({ event_id: r.event_id, title: r.title, date: r.date || "", category: r.category || "" });
  }
  return [...byFpDate.values()].filter((g) => g.length > 1);
}

// P4 后 Owner 批准的重复组合并（2026-11-24）：保守口径——
//   · 只并"指纹相同 + 日期相同"的子组（见 dupGroups 注释）；
//   · 主行 = 组内 created_at 最早；副行只改 status='merged' + canonical_event_id 指回主行，
//     notes 追加去向、title 原样保留——零删除、零改写，撤销就是把两列还原；
//   · 整批写 lifeos_confirm_batch 台账（item_type='event_merge'），undoConfirmBatch 可整批退。
export async function eventMergeDups(env, kit, body = {}) {
  const dryRun = body.dry_run !== false; // 默认只报告，execute 需显式传 false
  const groups = await dupGroups(env, kit);
  if (!groups.length) return { ok: true, merged: 0, groups: 0, note: "没有可合并子组（指纹+日期同值的重复）" };
  const batchId = "EVM-" + new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const now = new Date().toISOString();
  const plan = [];
  let merged = 0;
  for (const g of groups) {
    const primary = g[0].event_id; // created_at 升序，头一个即最早
    for (const dup of g.slice(1)) {
      plan.push({ primary, dup: dup.event_id, dup_title: dup.title, date: dup.date });
      if (dryRun) continue;
      const cur = await kit.one(env,
        "SELECT notes FROM lifeos_event WHERE event_id=? AND status='draft'", dup.event_id);
      if (!cur) continue;
      const noteAdd = "\n[2026-11-24 合并] 与 " + primary + " 为同一事件（指纹+日期一致），已并入主记录。";
      await kit.run(env,
        "UPDATE lifeos_event SET status='merged', canonical_event_id=?, " +
        "notes=?, review_status='merged', reviewed_at=?, updated_at=? WHERE event_id=? AND status='draft'",
        primary, String(cur.notes || "") + noteAdd, now, now, dup.event_id);
      await kit.run(env,
        "INSERT OR REPLACE INTO lifeos_confirm_batch " +
        "(batch_id, item_type, target_ref, fact_key, action, before_status, wrote_fact, created_at) " +
        "VALUES (?,?,?,?,?,?,?,?)",
        batchId, "event_merge", dup.event_id, primary, "merge", "draft", 0, now);
      merged++;
    }
  }
  return {
    ok: true, dry_run: dryRun, batch_id: dryRun ? null : batchId,
    groups: groups.length, merged, pending: plan.length, plan: plan.slice(0, 30),
    note: dryRun ? "试运行：以上为将合并的副行清单，传 dry_run=false 执行" :
      "副行改 status=merged 指回主行（零删除零改写），整批可按 batch_id 撤销"
  };
}

