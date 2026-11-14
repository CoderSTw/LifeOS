// LifeOS · 个人事实查询层（V6.2）
//
// 为什么需要这一层：用户问"我今年多少岁"，档案里明明有 EVT-1995-0001（出生于北京海淀，
// 1995-08-11，已确认），但 L1 只按问题里的词（"今年""多少岁"）做关键词检索，
// 命中 0 条就回一句"建议你换关键词或改用 L2"。这不是档案缺失，是检索链路缺失。
//
// 这一层的规则：
//   1. 个人事实优先走结构化字段（事件日期/精度/状态、证据卡、人物关系），关键词只做补充。
//   2. 关键词没命中 ≠ 档案没有。必须再查事件、证据、文档三层，并如实报告查了哪些表。
//   3. 答案分四档：已确认事实 / 有证据支持的推算 / 存在冲突 / 未找到依据。
//   4. 年龄由出生日期 + 今天算出来，绝不写死；只有年份时只给范围，不假装精确。
//   5. 身份证号里能提取出生日期，但绝不回显号码本身。
//   6. 未找到时说"本次检索未命中 + 检索范围"，不写成"全库不存在"，也不向用户索要库里已有的东西。
//
// 本模块不写任何凭据，不直接改数据；所有查询都是 SELECT。

const CN_NUM = { "〇": 0, "一": 1, "二": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10 };

// 意图表：命中任一模式即视为"个人事实查询"，需要结构化优先检索。
export const FACT_INTENTS = [
  { key: "age", label: "年龄", re: /(多少岁|几岁|年龄|多大年纪|年满|虚岁|周岁)/ },
  { key: "birth", label: "出生日期", re: /(出生|生日|生辰|哪年生的|生于|诞生|户口.*出生)/ },
  { key: "school_start", label: "上学/大学入学", re: /(什么时候.*(大学|上学|入学|读大学)|上大学|入学|大一|校园开始|读.*(大学|学院))/ },
  { key: "exam_prep", label: "考公/考编准备", re: /(考公|考编|公务员|编制|省考|国考|备考|事业单位)/ },
  { key: "parents", label: "父母", re: /(父母|爸|妈|父亲|母亲|爹|娘)/ },
  { key: "work_history", label: "工作经历", re: /(工作过|在哪些.*(地方|单位)|入职|任职|单位|职业|上班.*(哪里|哪)|第一份工作)/ },
  { key: "house", label: "房产买卖", re: /(买.*房|卖.*房|买房|卖房|购房|售房|房产|过户|首付|房贷|房子)/ },
  { key: "decisions", label: "重要决定", re: /(重要决定|关键抉择|抉择|做过.*(决定|选择)|放弃.*选择|转折点)/ },
  { key: "graduation", label: "毕业", re: /(毕业|学位|毕业证)/ }
];

export function detectFactIntent(question) {
  const q = String(question || "");
  const hits = FACT_INTENTS.filter((i) => i.re.test(q));
  if (!hits.length) return null;
  // 年龄与出生同时命中时，按"年龄"处理（要算，不是照抄日期）
  const ageFirst = hits.find((h) => h.key === "age");
  return { key: (ageFirst || hits[0]).key, label: (ageFirst || hits[0]).label, all: hits.map((h) => h.key) };
}

function parseDate(s) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(s || ""));
  if (!m) return null;
  return { year: Number(m[1]), month: m[2] ? Number(m[2]) : null, day: m[3] ? Number(m[3]) : null };
}

/** 周岁计算：生日是否已过决定结果；只给到年份时只能给范围。 */
export function computeAge(birthISO, todayISO) {
  const b = parseDate(birthISO), t = parseDate(todayISO);
  if (!b || !t) return null;
  if (b.month == null) {
    // 只有出生年份：最小 = 今年-生年-1（生日还没到），最大 = 今年-生年（生日已过或正好）
    return { kind: "range", min: t.year - b.year - 1, max: t.year - b.year, birth_year: b.year,
      basis: "档案只有出生年份 " + b.year + "，没有月日，所以只能确定 " + (t.year - b.year - 1) + "–" + (t.year - b.year) + " 岁区间。" };
  }
  let years = t.year - b.year;
  const hadBirthday = (t.month > b.month) || (t.month === b.month && t.day >= (b.day || 1));
  if (!hadBirthday) years--;
  const nextYear = hadBirthday ? t.year + 1 : t.year;
  const nMonth = hadBirthday ? b.month : b.month;
  return {
    kind: b.day == null ? "year_month" : "exact",
    years, hadBirthday, birth: b, today: t,
    next_birthday: nMonth + "-" + String(b.day || 1).padStart(2, "0") + "/" + nextYear,
    turning: years + 1,
    basis: "出生日期 " + birthISO + "，今天 " + todayISO + "，" +
      (hadBirthday ? "今年生日已过" : "今年生日还没到") + " → 周岁 " + years + "。"
  };
}

/** 从 18 位身份证号里取出生日期，只返回日期，绝不返回号码。 */
export function birthFromIdNumber(id) {
  const s = String(id || "").replace(/\s/g, "");
  const m = /^\d{6}(\d{4})(\d{2})(\d{2})\d{3}[\dXx]$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return y + "-" + String(mo).padStart(2, "0") + "-" + String(d).padStart(2, "0");
}

// 从任意文本里找"出生于/生于 1995年8月11日"这类表述（只用于补充证据，不覆盖结构化字段）
export function birthFromText(text) {
  const s = String(text || "");
  let m = /(?:出生于|生于|出生日期[:：是为]?)\s*["'“”]?(19\d{2})\s*[年./-]\s*(\d{1,2})?\s*[月./-]?\s*(\d{1,2})?/.exec(s);
  if (m) {
    const y = Number(m[1]), mo = m[2] ? Number(m[2]) : null, d = m[3] ? Number(m[3]) : null;
    return { date: y + "-" + (mo ? String(mo).padStart(2, "0") : "") + (d ? "-" + String(d).padStart(2, "0") : "").replace(/-$/, ""),
      year: y, month: mo, day: d, precision: d ? "day" : (mo ? "month" : "year") };
  }
  m = /(?:出生于|生于|出生日期[:：是为]?)\s*["'“”]?(19\d{2})\s*年?/.exec(s);
  if (m) return { date: String(m[1]), year: Number(m[1]), month: null, day: null, precision: "year" };
  return null;
}

/** 意图 → 标题过滤：避免"我什么时候上大学"把初中录取事件也端上来。 */
export function intentTitleFilter(intentKey) {
  const map = {
    school_start: /(大学|学院|入学|高考|大一|报到|新生)/,
    exam_prep: /(考公|考编|公务员|省考|国考|备考|编制|事业单位|招教|教师招聘)/,
    work_history: /(工作|入职|任职|单位|编制|文化宫|职工学校|开发者|教师|岗位)/,
    house: /(买房|购房|卖房|出售|过户|房产|首付|房贷|房子)/,
    graduation: /(毕业|学位|毕业证|报到证)/,
    decisions: /(决定|放弃|选择|转折|抉择|私奔|回河南|选择青岛)/
  };
  return map[intentKey] || null;
}

/** 意图 → 排除词：问"上大学"时，"初中录取（可直接入学）"这种含"入学"的条目必须排除。 */
export function intentTitleExclude(intentKey) {
  const map = {
    school_start: /(初中|小学|高中|中学|初一|初三|高考)/,
    graduation: /(初中|小学|高中|中学)/
  };
  return map[intentKey] || null;
}

/** 从证据/事件日期里做一步明确推算（只在校起始这类问题上用，且必须标推算）。 */
function inferFromEvidence(items) {
  const gaokao = items.filter((i) => /高考|成绩/.test(String(i.name || "")));
  const enroll = items.filter((i) => /入学|大学|口述/.test(String(i.name || "")));
  // 只用带年份的条目做推算与引用；没有日期的报告不能拿来当入学时间依据。
  const cited = gaokao.concat(enroll).filter((i) => /^\d{4}/.test(String(i.date || "")));
  const years = [...new Set(cited.map((i) => String(i.date || "").slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))];
  if (!years.length) return null;
  const y = years.sort()[0];
  // 只引用最关键的一条证据；完整证据列表由 answerFact 的 items / sources 呈现，
  // 避免把一整段 ID 塞进自然语言句子里。
  const main = cited.filter((i) => /高考|成绩/.test(String(i.name || "")))[0] || cited[0];
  return "档案里没有单独的「大学入学」事件，但证据层有原始材料 " + main.id + "《" + main.name + "》" + (main.date || "") +
    " → 推算入学时间在 " + y + " 年秋（这是推算，不是档案确认事实）。";
}

export function createPersonalFacts(deps) {
  const { all, first, today } = deps;   // all(sql, binds) / first(sql, binds) / today(): YYYY-MM-DD

  async function birthCandidates() {
    const out = [];
    // 0) 一页小抄（本人确认，权威最高）：V6 的 lifeos_document/lifeos_event 目前是空表，
    //    真实出生日期就在 pinned_facts；不读它就会退回关键词检索，答出 2021 年的旧「26岁」。
    const pf = await all(
      "SELECT fact_key, value FROM pinned_facts WHERE active=1 " +
      "AND (fact_key LIKE '%出生%' OR fact_key LIKE '%生日%' OR fact_key LIKE '%生于%' " +
      "OR value LIKE '%生于%' OR value LIKE '%出生%') LIMIT 10");
    for (const p of pf || []) {
      const idm = /\d{6}(19\d{2}\d{4})\d{3}[\dXx]/.exec(String(p.value || ""));
      const iso = idm ? birthFromIdNumber(idm[0]) : null;
      const t = birthFromText(String(p.value || ""));
      const date = (t && t.date) || iso || null;
      if (!date) continue;
      out.push({
        source_table: "pinned_facts", source_id: p.fact_key, title: "一页小抄 · " + p.fact_key, date,
        precision: (t && t.precision) || "unknown", status: "confirmed", provenance: "本人确认（一页小抄）",
        confidence: "A", tier: "confirmed"
      });
    }
    // 1) 事件层（结构化优先：日期 + 精度 + 状态 + 来源）
    const evs = await all(
      "SELECT event_id, title, date, date_precision, category, status, provenance, confidence, source_ref, notes " +
      "FROM lifeos_event WHERE deleted_at IS NULL AND (title LIKE '%出生%' OR title LIKE '%生辰%' OR category LIKE '%起点%' OR notes LIKE '%出生于%' OR notes LIKE '%生于%') " +
      "ORDER BY date LIMIT 20");
    for (const e of evs || []) {
      const fromField = parseDate(e.date) ? e.date : null;
      const fromText = fromField ? null : birthFromText((e.title || "") + " " + (e.notes || ""));
      const date = fromField || (fromText && fromText.date) || null;
      if (!date) continue;
      out.push({
        source_table: "lifeos_event", source_id: e.event_id, title: e.title, date,
        precision: e.date_precision || (fromField ? "day" : "unknown"), status: e.status,
        provenance: e.provenance, confidence: e.confidence, source_ref: e.source_ref,
        tier: String(e.status) === "confirmed" ? "confirmed" : "pending"
      });
    }
    // 2) 证据层：身份证等官方文件（只提取出生日期，不回显号码）
    const evds = await all(
      "SELECT evd_id, title, evidence_type, date, original_location, notes FROM lifeos_evidence " +
      "WHERE (deleted_at IS NULL) AND (title LIKE '%身份证%' OR title LIKE '%出生%' OR evidence_type LIKE '%身份%' OR notes LIKE '%出生%') LIMIT 10");
    for (const e of evds || []) {
      const idm = /\d{6}(19\d{2})(\d{2})(\d{2})\d{3}[\dXx]/.exec(String(e.title || "") + " " + String(e.notes || ""));
      const iso = idm ? birthFromIdNumber(idm[0]) : null;
      const txt = iso ? null : birthFromText(String(e.title || "") + " " + String(e.notes || ""));
      const date = iso || (txt && txt.date) || null;
      if (!date) continue;
      out.push({
        source_table: "lifeos_evidence", source_id: e.evd_id, title: maskIdIn(e.title), date,
        precision: iso ? "day" : "unknown", status: "evidence", provenance: "官方文件（证据卡）",
        via: iso ? "身份证号派生" : "文本表述", tier: "evidence", location: e.original_location
      });
    }
    // 3) 文档层：真实档案在 documents.content（lifeos_document 是空壳），作为佐证不单独定论。
    const docs = await all(
      "SELECT doc_id, title, path, substr(content,1,4000) body FROM documents " +
      "WHERE COALESCE(deleted_at,'')='' AND (content LIKE '%出生于%' OR content LIKE '%生于 19%' OR content LIKE '%生于19%' OR content LIKE '%出生日期%') LIMIT 6");
    for (const d of docs || []) {
      const t = birthFromText(d.body || "");
      if (!t) continue;
      out.push({ source_table: "documents", source_id: d.doc_id, title: d.title, date: t.date,
        precision: t.precision, status: "text", provenance: "档案正文表述", tier: "text", path: d.path });
    }
    return out;
  }

  function maskIdIn(s) {
    return String(s || "").replace(/\d{6}(19\d{2}\d{4})\d{3}[\dXx]/g, "身份证（出生日期 $1，号码已隐藏）");
  }

  /** 年龄/出生类问题的结构化回答。 */
  async function answerAge(wantBirthOnly) {
    const cands = await birthCandidates();
    const searched = [
      { table: "pinned_facts", matched: cands.filter((c) => c.source_table === "pinned_facts").length },
      { table: "lifeos_event", matched: cands.filter((c) => c.source_table === "lifeos_event").length },
      { table: "lifeos_evidence", matched: cands.filter((c) => c.source_table === "lifeos_evidence").length },
      { table: "documents", matched: cands.filter((c) => c.source_table === "documents" || c.source_table === "lifeos_document").length }
    ];
    if (!cands.length) {
      return { tier: "not_found", searched, evidence: [],
        statement: "本次在一页小抄、事件、证据、文档四层都没有检索到出生日期，无法给出年龄。",
        uncertainty: "这是「本次检索未命中」，不等于「档案里一定没有」：事件表只收录已整理条目，未整理的原始文件（扫描件、户口本、身份证）只在本地时云端查不到。",
        next: ["把出生证明/户口本扫描件导入云端（走统一写入口）", "或告诉我大致年份，我把它记进待整理"] };
    }
    const todayISO = today();
    const byDate = new Map();
    for (const c of cands) {
      const key = String(c.date).slice(0, 10);
      if (!byDate.has(key)) byDate.set(key, []);
      byDate.get(key).push(c);
    }
    const dates = [...byDate.keys()].sort();
    const computed = dates.map((d) => ({ date: d, age: computeAge(d, todayISO), sources: byDate.get(d) }));
    const exact = computed.filter((c) => c.age && c.age.kind !== "range");
    const dayLevel = exact.filter((c) => c.age.kind === "exact");
    const conflicts = dates.length > 1 ? computed : [];

    // 首选：精确到日的已确认记录
    const best = (dayLevel.find((c) => c.sources.some((s) => s.tier === "confirmed")) || dayLevel[0] || exact[0] || computed[0]);
    const evidence = best.sources.map((s) => ({
      table: s.source_table, id: s.source_id, title: s.title, date: s.date, precision: s.precision,
      status: s.status, provenance: s.provenance, tier: s.tier, path: s.path || s.location || null, via: s.via || null
    }));
    const age = best.age;
    let statement, uncertainty = "";
    if (wantBirthOnly) {
      statement = "档案记载出生日期 " + best.date + (age && age.kind === "exact" ? "" : "（精度：" + best.sources[0].precision + "）") + "。";
    } else if (!age) {
      statement = "检索到出生记录 " + best.date + "，但格式无法计算周岁。";
    } else if (age.kind === "range") {
      statement = "档案只有出生年份 " + age.birth_year + "，因此只能确定你现在 " + age.min + "–" + age.max + " 岁，无法给出精确周岁。";
      uncertainty = "只有年份时不给单一数字，避免把范围说成事实。";
    } else {
      statement = "你今年 " + age.years + " 周岁（" + (age.hadBirthday ? "今年生日已过" : "今年生日还没到") +
        "，下一次生日 " + age.next_birthday + " 满 " + age.turning + " 岁）。";
      uncertainty = age.kind === "year_month" ? "档案只到月份，周岁按「该月未过完」的保守口径计算，可能差 1 岁。" : "";
    }
    const tiers = {
      confirmed: best.sources.some((s) => s.tier === "confirmed"),
      from_evidence: best.sources.some((s) => s.tier === "evidence"),
      from_text_only: best.sources.every((s) => s.tier === "text")
    };
    if (tiers.from_text_only) {
      statement = "档案正文里写着出生日期 " + best.date + "，推算你现在约 " + (age && age.years != null ? age.years : "?") +
        " 岁；这条只见于文档表述，事件/证据层没有对应记录，属于待你确认的信息。";
      uncertainty = "文档表述≠已确认事实：需要事件记录或官方证据支持后才能算确认。";
    }
    let conflictNote = "";
    if (conflicts.length > 1) {
      conflictNote = "存在多个出生日期间（两版都保留，不替你选）：" +
        conflicts.map((c) => c.date + "（" + c.sources.map((s) => s.source_id + "·" + (s.tier === "evidence" ? "证据" : s.tier === "confirmed" ? "已确认事件" : "文档表述")) + "）").join("；") +
        "。若以官方证件为准，请指认哪一条正确，我会把另一条标为被取代（不删除）。";
    }
    return {
      tier: tiers.confirmed ? "confirmed" : (tiers.from_evidence ? "evidence" : "text_only"),
      statement, uncertainty, conflict_note: conflictNote,
      computed: { today: todayISO, birth: best.date, years: age && age.years != null ? age.years : null,
        kind: age && age.kind, had_birthday: age ? !!age.hadBirthday : null, basis: age ? age.basis : null },
      searched, evidence, all_dates: dates,
      next: conflicts.length > 1 ? ["指认哪一条出生日期正确"] : []
    };
  }

  /** 其它个人事实：事件 + 证据 + 文档三层一起查，按档位输出。 */
  async function answerFact(intentKey, question) {
    const terms = factTerms(intentKey, question);
    const rows = [];
    // 表名由代码标注（不依赖 SQL 里的别名），这样单测的假 DB 也能走同一条路径
    const tag = (tbl) => (r) => Object.assign({ tbl }, r);
    for (const t of terms) {
      const like = "%" + t + "%";
      const evs = await all(
        "SELECT event_id AS id, title AS name, date, date_precision AS precision, category AS kind, status, " +
        "provenance, confidence, substr(notes,1,160) AS excerpt FROM lifeos_event " +
        "WHERE deleted_at IS NULL AND (title LIKE ?1 OR notes LIKE ?1 OR category LIKE ?1) ORDER BY date LIMIT 12", [like]);
      for (const r of (evs || []).map(tag("lifeos_event"))) rows.push(Object.assign({}, r, { term: t }));
      const evds = await all(
        "SELECT evd_id AS id, title AS name, date, evidence_type AS kind, 'evidence' AS status, original_location AS provenance, " +
        "substr(notes,1,160) AS excerpt FROM lifeos_evidence WHERE deleted_at IS NULL AND (title LIKE ?1 OR notes LIKE ?1) ORDER BY date LIMIT 8", [like]);
      for (const r of (evds || []).map(tag("lifeos_evidence"))) rows.push(Object.assign({}, r, { term: t }));
      const dcs = await all(
        "SELECT doc_id AS id, title AS name, NULL AS date, category AS kind, review_status AS status, path AS provenance, " +
        "substr(body_md,1,160) AS excerpt FROM lifeos_document " +
        "WHERE deleted_at IS NULL AND body_included=1 AND (title LIKE ?1 OR body_md LIKE ?1) LIMIT 8", [like]);
      for (const r of (dcs || []).map(tag("lifeos_document"))) rows.push(Object.assign({}, r, { term: t }));
      if (intentKey === "parents") {
        const ps = await all(
          "SELECT per_id AS id, canonical_name AS name, NULL AS date, relation AS kind, status, provenance, " +
          "substr(disambiguation,1,160) AS excerpt FROM lifeos_person " +
          "WHERE deleted_at IS NULL AND (relation LIKE ?1 OR canonical_name LIKE ?1) LIMIT 6", [like]);
        for (const r of (ps || []).map(tag("lifeos_person"))) rows.push(Object.assign({}, r, { term: t }));
      }
    }
    // 去重 + 分层：已确认事件 > 证据卡 > 文档正文
    const seen = new Set(), items = [];
    const rank = { lifeos_event: 0, lifeos_evidence: 1, lifeos_person: 0, lifeos_document: 2 };
    for (const r of rows.sort((a, b) => (rank[a.tbl] - rank[b.tbl]) || String(a.date || "9999").localeCompare(String(b.date || "9999")))) {
      const k = r.tbl + ":" + r.id;
      if (seen.has(k)) continue;
      seen.add(k); items.push(r);
    }
    // 标题过滤：只保留与问题真正同类的条目（问"上大学"不该端出初中录取）
    const filt = intentTitleFilter(intentKey);
    const excl = intentTitleExclude(intentKey);
    const eventsAll = items.filter((i) => i.tbl === "lifeos_event");
    const keptEvents = eventsAll.filter((e) => {
      const hay = String(e.name || "") + " " + String(e.kind || "");
      if (excl && excl.test(hay)) return false;
      return !filt || filt.test(hay);
    });
    const offTopic = eventsAll.length - keptEvents.length;
    const others = items.filter((i) => i.tbl !== "lifeos_event");
    const scoped = keptEvents.concat(others);
    if (!scoped.length) {
      return { tier: "not_found", searched: terms, items,
        statement: items.length
          ? "按" + terms.join("、") + "只检索到与本题不同类的条目（例如" + items.slice(0, 2).map((i) => i.name).join("、") + "），没有能回答这个问题的记录。"
          : "按" + terms.join("、") + "在事件、证据、文档三层都没有检索到记录。",
        uncertainty: "这是「本次检索未命中」，不等于「全库不存在」；云端只有索引的原始文件（扫描件、截图）正文未入库，这类内容查不到属正常。",
        next: ["让我改用综合分析读取相关正文", "或补充一个已知的年份/名称"] };
    }
    const events = keptEvents;
    const confirmedEvents = events.filter((i) => String(i.status) === "confirmed");
    const evidences = others.filter((i) => i.tbl === "lifeos_evidence");
    const personsAll = others.filter((i) => i.tbl === "lifeos_person");
    // 问父母时只取直接父母，不把「母亲生意合伙人」「姑妈」等亲属一起端上来
    const directParents = personsAll.filter((p) => /^(母亲|父亲|妈妈|爸爸|妈|爸)$/.test(String(p.kind || "").trim()));
    const persons = directParents.length ? directParents : personsAll;
    const docs = others.filter((i) => i.tbl === "lifeos_document");
    let tier = "evidence_only", statement;
    // 「什么时候上大学」：如果只找到毕业记录，不能把毕业时间当入学时间。
    // 先给出按证据推算的入学时间，并明确这是推算；毕业记录只作为相邻时间佐证。
    let schoolLead = null;
    if (intentKey === "school_start" && !persons.length) {
      const hasEnroll = confirmedEvents.some((e) => /入学|录取|考入|上大学|大学.*就读/.test(String(e.name || "")));
      const inferred = hasEnroll ? null : inferFromEvidence(others.concat(events));
      if (inferred) schoolLead = inferred;
    }
    if (schoolLead) {
      tier = "evidence_only";
      const grads = confirmedEvents.filter((e) => /毕业/.test(String(e.name || "")) && e.date);
      statement = (/大学入学/.test(schoolLead) ? schoolLead : ("档案里没有单独的「大学入学」事件。" + schoolLead)) +
        (grads.length
          ? "\n另有已确认的毕业记录（这是毕业时间，不是入学时间）：" +
            grads.map((e) => e.date + (e.precision && e.precision !== "day" ? "（" + e.precision + "）" : "") + " " + e.name).join("；")
          : "");
    } else if (persons.length) {
      tier = "confirmed";
      statement = persons.map((p) => "档案登记：" + p.kind + " = " + p.name + "（" + p.id + "，来源 " + (p.provenance || "未标") + "）").join("；");
    } else if (confirmedEvents.length) {
      tier = "confirmed";
      const withDate = confirmedEvents.filter((e) => e.date);
      statement = withDate.length
        ? "档案里这条有明确时间：" + withDate.map((e) => (e.date + (e.precision && e.precision !== "day" ? "（" + e.precision + "）" : "")) + " " + e.name).join("；")
        : "档案里有已确认事件但没有日期：" + confirmedEvents.map((e) => e.name + "（" + e.id + "）").join("；");
    } else if (events.length) {
      tier = "pending";
      statement = "检索到相关事件但尚未确认：" + events.map((e) => (e.date || "无日期") + " " + e.name).join("；");
    } else if (evidences.length) {
      tier = "evidence_only";
      const inferred = intentKey === "school_start" ? inferFromEvidence(others) : null;
      statement = "事件层没有整理出这条，但证据层有原始材料：" + evidences.map((e) => (e.date || "无日期") + " " + maskIdIn(e.name)).join("；") +
        (inferred ? "\n" + inferred : "");
    } else {
      tier = "text_only";
      statement = "只在档案正文里找到相关表述：" + docs.slice(0, 3).map((d) => d.name).join("；");
    }
    if (offTopic > 0) statement += "\n（另有 " + offTopic + " 条关键词命中但主题不符的事件，已排除，不拿来凑答案）";
    // 兜底：没有走上面的专门分支时，仍补一句可推算的入学时间
    if (intentKey === "school_start" && !schoolLead && evidences.length) {
      const inferred = inferFromEvidence(others.concat(events));
      if (inferred && !/入学时间在/.test(statement)) statement += "\n" + inferred;
    }
    const indirect = tier === "evidence_only" || tier === "text_only" || !!schoolLead;
    return {
      tier, statement, items: scoped,
      uncertainty: schoolLead
        ? "入学时间是按证据（高考/学制）推算，不当作已确认事实；毕业记录只能说明毕业时间。"
        : indirect
        ? "这条属于「有证据/正文支持但未整理成已确认事件」，我按推算或线索给你，不当作已确认事实。"
        : (tier === "pending" ? "事件状态不是 confirmed，需你在待确认里定夺后才算事实。" : ""),
      searched: terms,
      counts: { event: events.length, evidence: evidences.length, document: docs.length, person: persons.length }
    };
  }

  return { birthCandidates, answerAge, answerFact, detectFactIntent };
}

/** 意图 → 检索词：不依赖用户原话里的词，用档案里真实存在的说法。 */
export function factTerms(intentKey, question) {
  const base = {
    age: ["出生", "生日", "生辰"],
    birth: ["出生", "生辰", "身份证"],
    school_start: ["大学", "入学", "录取", "高考", "学院", "大一"],
    exam_prep: ["考公", "备考", "公务员", "省考", "国考", "编制", "考编"],
    parents: ["母亲", "父亲", "妈", "爸"],
    work_history: ["工作", "入职", "单位", "任职", "编制", "文化宫", "职工学校"],
    house: ["买房", "购房", "卖房", "出售", "过户", "房产", "首付"],
    decisions: ["决定", "放弃", "选择", "转折", "抉择"],
    graduation: ["毕业", "学位", "毕业证"]
  }[intentKey] || [];
  // 问题里出现的年份/人名也一起带上
  const extra = (String(question || "").match(/19\d{2}|20\d{2}/g) || []).slice(0, 3);
  return [...new Set(base.concat(extra))];
}
