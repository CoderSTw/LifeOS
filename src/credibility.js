// LifeOS V5.2 §11 · 统一可信度标签
//
// 六个状态在全部页面复用，不再每页各发明一套：
//   原始记录 raw · 已确认 confirmed · 已整理 organized
//   AI 推断 ai_inferred · 待核实 to_verify · 存在冲突 conflict
//
// 判定只用档案里真实存在的字段：status / provenance / confidence /
// doc_kind / adoption_status / category / _conflicts。
// 特别修正：lifeos_* 的 review_status 目前全是 'pending'（历史遗留，
// 不代表未审核），旧代码把它当成"待确认"，导致 126 条事件全部显示草稿待审。
// 因此这里不再用 review_status 判状态，改用 status + provenance。

export const CRED_LABEL = {
  raw: "原始记录",
  confirmed: "已确认",
  organized: "已整理",
  ai_inferred: "AI 推断",
  to_verify: "待核实",
  conflict: "存在冲突"
};

function text(v) { return String(v == null ? "" : v); }

function hasOpenConflict(row) {
  return Number(row._conflicts) > 0 || /conflict|disputed/i.test(text(row.status));
}

// 来源是本人说的、还是官方材料，还是 AI 归纳出来的？
function sourceKind(row) {
  const p = text(row.provenance) + " " + text(row.source_ref);
  if (/AI|云端整理|模型|归纳|推断/i.test(p)) return "ai";
  if (/官方文件|扫描件|原始记录|证据|截图|合同|文件/i.test(p)) return "primary";
  if (/本人/i.test(p)) return "self";
  return "unknown";
}

export function credibility(row, kind) {
  if (!row) return { state: "to_verify", label: CRED_LABEL.to_verify };
  const k = kind || row._kind || "";
  if (hasOpenConflict(row)) return { state: "conflict", label: CRED_LABEL.conflict };

  // Inbox：用户原话，本身就是原始记录，不存在"要不要确认原话"的问题。
  if (k === "inbox" || row.inbox_id) {
    return { state: "raw", label: CRED_LABEL.raw };
  }

  const status = text(row.status).toLowerCase();
  const src = sourceKind(row);
  const conf = text(row.confidence);

  if (status === "draft") return { state: "ai_inferred", label: CRED_LABEL.ai_inferred };
  if (status === "corrected" || status === "duplicate") {
    return { state: "organized", label: CRED_LABEL.organized };
  }
  if (/待核实|待核查|待确认|未核实|假设|hypothes/i.test(text(row.status_note) + " " + conf)) {
    return { state: "to_verify", label: CRED_LABEL.to_verify };
  }
  if (/^D$/.test(conf.trim())) return { state: "to_verify", label: CRED_LABEL.to_verify };

  if (src === "ai") return { state: "ai_inferred", label: CRED_LABEL.ai_inferred };
  if (status === "confirmed" && (src === "self" || src === "primary")) {
    return { state: "confirmed", label: CRED_LABEL.confirmed };
  }
  if (status === "confirmed") return { state: "organized", label: CRED_LABEL.organized };
  if (src === "self" || src === "primary") return { state: "organized", label: CRED_LABEL.organized };
  return { state: "to_verify", label: CRED_LABEL.to_verify };
}

// 文档层：doc_kind 已经把 human / asset / system 分开，这里只补可信度语义。
export function documentCredibility(doc) {
  if (!doc) return { state: "to_verify", label: CRED_LABEL.to_verify };
  const kind = text(doc.doc_kind);
  if (kind === "system") return { state: "organized", label: "系统文档" };
  if (kind === "asset") return { state: "raw", label: "原始记录（正文未导入）" };
  const cat = text(doc.category);
  const title = text(doc.title);
  if (/自我认识|分析|报告|画像|模式|洞察/.test(cat + " " + title)) {
    return { state: "ai_inferred", label: CRED_LABEL.ai_inferred };
  }
  if (/原话|随手记录|回忆/.test(cat)) return { state: "raw", label: CRED_LABEL.raw };
  if (Number(doc.body_included) === 1) return { state: "organized", label: CRED_LABEL.organized };
  return { state: "to_verify", label: CRED_LABEL.to_verify };
}

export function credibilityLabel(row, kind) {
  return credibility(row, kind).label;
}
