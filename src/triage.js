// LifeOS · P1-4 候选记忆六类分档（triage，2026-11-24 全阶段实施·第三阶段）
//
// 背景（Owner 指令 §6）：pending 候选 239 条不消化，所有主动能力都是负资产。
// 要求：按批次读取（每批 5 条）、分六类、生成简洁审核卡、绝不批量接受。
//
// 六类（bucket）：
//   accepted      明确可接受——预检 adopt 高分 + 多源对照 + 与现有小抄无冲突。
//                 注意：分档≠转正，仍必须逐条人工点「采纳」才写 pinned_facts。
//   needs_confirm 需要用户确认——预检 adopt 但分数一般，或存疑（doubt）里有具体价值的。
//   duplicate     重复——value 与 active pinned_facts 或其它候选高度重合（core token 相同）。
//   insufficient  信息不足——证据缺失/无法回溯来源。
//   conflict      存在矛盾——同 fact_key 下小抄已有不同现值（值互相打架，必须先人工裁决）。
//   ignorable     可以忽略——预检 drop / 结构垃圾 / 纯一时状态。
//
// 红线：纯函数、零模型调用、不写库——分档只产生"视图"，永远不自动改 status。

// 值归一化：去空白/标点差异，供重复与矛盾比较用。
function normValue(v) {
  return String(v || "").toLowerCase().replace(/[\s\-—_·:,，。;；()（）【】\[\]"'“”‘’/\\]+/g, "");
}

// fact_key 主段（第一段"问法"）作为冲突比较的键。
function primaryKey(k) {
  return String(k || "").split("|")[0].trim().toLowerCase();
}

/**
 * 对一批候选做六类分档。
 * @param proposals  [{id, fact_key, value, sources, evidence(数组), audit({verdict,score,why}|null)}]
 * @param facts      [{fact_key, value}] —— 当前 active 小抄（调用方负责取）
 * @returns [{...p, bucket, bucket_reason}] 保持输入顺序
 */
export function triageProposals(proposals, facts) {
  const activeByKey = new Map();   // 主键 -> 现值（小抄）
  const activeValues = new Set();  // 归一化现值（跨键重复检测）
  for (const f of (facts || [])) {
    const k = primaryKey(f.fact_key);
    if (k && !activeByKey.has(k)) activeByKey.set(k, String(f.value || ""));
    const nv = normValue(f.value);
    if (nv) activeValues.add(nv);
  }
  // pending 内部互斥：同一归一值只算第一条非重复（其余归 duplicate，合并审核）。
  const seenValues = new Set();

  return (proposals || []).map((p) => {
    const audit = p.audit || null;
    const nv = normValue(p.value);
    const key = primaryKey(p.fact_key);
    const srcN = Number(p.sources || 0);
    const hasEvidence = Array.isArray(p.evidence) ? p.evidence.length > 0 : Boolean(p.evidence);
    let bucket = "needs_confirm", reason = "默认进入人工确认";

    // 1) 重复优先于一切（含采纳建议）：与现值一字不差 = 直接省一次人工。
    if (nv && activeValues.has(nv)) { bucket = "duplicate"; reason = "与小抄现值相同"; }
    else if (nv && seenValues.has(nv)) { bucket = "duplicate"; reason = "与同批其它候选重复"; }
    // 2) 冲突：同键不同值——必须人工先裁决旧值去留。
    else if (key && activeByKey.has(key) && normValue(activeByKey.get(key)) !== nv && nv) {
      bucket = "conflict"; reason = "同问法已有不同现值";
    }
    // 3) 预检 drop / 结构垃圾
    else if (audit && audit.verdict === "drop") { bucket = "ignorable"; reason = "预检建议不要：" + (audit.why || "一时状态"); }
    // 4) 信息不足：没有可回溯来源
    else if (!hasEvidence || srcN <= 0) { bucket = "insufficient"; reason = "缺少可回溯来源"; }
    // 5) 明确可接受：adopt 高分 + 多源（生成时已保证跨源，这里再要 score≥80 且来源≥2）
    else if (audit && audit.verdict === "adopt" && Number(audit.score) >= 80 && srcN >= 2) {
      bucket = "accepted"; reason = "预检建议采纳（" + audit.score + "分·" + srcN + "源）";
    }
    // 6) 其余全部人工确认（含 adopt 中分、doubt、未预检）
    else {
      bucket = "needs_confirm";
      reason = audit ? ("预检：" + audit.verdict + " " + (audit.score || 0) + " 分" + (audit.why ? "·" + audit.why : "")) : "尚未预检";
    }
    if (nv) seenValues.add(nv);
    return Object.assign({}, p, { bucket, bucket_reason: reason });
  });
}

// 六类计数（审核卡的头部摘要用）。
export function bucketCounts(triaged) {
  const c = { accepted: 0, needs_confirm: 0, duplicate: 0, insufficient: 0, conflict: 0, ignorable: 0 };
  for (const t of (triaged || [])) if (c[t.bucket] !== undefined) c[t.bucket]++;
  return c;
}

export const BUCKET_ORDER = ["needs_confirm", "accepted", "conflict", "duplicate", "insufficient", "ignorable"];
export const BUCKET_CN = {
  accepted: "明确可接受", needs_confirm: "需你确认", duplicate: "重复",
  insufficient: "信息不足", conflict: "存在矛盾", ignorable: "可忽略"
};

// 取一批（默认 5 条）：按桶内原顺序（分数高的在前，由调用方 SQL 保证）。
export function pickBatch(triaged, bucket, offset, size) {
  const n = Math.max(1, Math.min(20, Number(size) || 5));
  const off = Math.max(0, Number(offset) || 0);
  const list = (triaged || []).filter((t) => t.bucket === bucket);
  return { items: list.slice(off, off + n), total: list.length, offset: off, size: n };
}
