// ============================================================
// LifeOS · 个人认知可读档案（X-001，2026-12-05）
//
// 背景（ChatGPT 方案评审的结论，见 docs/reports/2026-12-04-*.md §3.2）：
// 认知机制（pinned_facts 当前值 + pinned_fact_versions 时序账本 + 采纳确认闸）
// 全都建好了，唯独缺一层「可直接翻阅的档案文档」——认知活在表里，
// 用户只能在一页小抄看行，看不到一份有来龙去脉的认知文档。
//
// 本模块把它渲染成一份连续 md（category=个人认知）：
//   · 四段式（Owner 采纳方案 §4.4）：每条认知 = 当前有效 / 历史变化 /
//     证据来源 / 可信程度；
//   · 一类一个连续 md（铁律：不拆文件、不按条目新建）；
//   · 纯派生视图：文档随时可整篇重建，真相永远在 pinned_facts/versions；
//     人工在小抄里的编辑（pinnedSet/pinnedRollback 的改动）绝不被本模块回写覆盖。
//
// 触发时机（零轮询、零额外模型调用）：
//   ① 小抄写动作成功后由调用方 await 一次 buildCognitionDoc（失败不阻断主链路）；
//   ② 每日批 cognition_doc（06:00 大预算批，纯 SQL 0 调用）：距上次整篇重建
//      超 7 天 或 有未反映的变更时兜底重建。
// 红线（继承 memory-intake / triage）：本模块绝不调用模型，绝不自动改
// pinned_facts——采纳与生效仍走人工确认，这里只负责「让人看得见」。
// ============================================================

const CATEGORY = "个人认知";
const PATH = "个人认知/个人认知.md";
const LOGICAL = "个人认知|主档案";
const DOC_ID = "doc_cognition_main";
const TITLE = "个人认知档案";
const MAX_ITEMS = 60;
const STALE_MS = 7 * 86400000;

function esc(v) {
  // 单行 Markdown 安全化：转义反斜杠与竖线、去掉行内换行，防注入破坏档案结构。
  return String(v === undefined || v === null ? "" : v)
    .replace(/[\r\n]+/g, " ")
    .replace(/\|/g, "¦")
    .trim();
}

function dayOf(iso) { return String(iso || "").slice(0, 10); }

function sortKeys(rows) {
  return rows.slice().sort((a, b) => {
    const ta = String(a.confirmed_at || ""), tb = String(b.confirmed_at || "");
    return tb < ta ? -1 : tb > ta ? 1 : String(a.fact_key) < String(b.fact_key) ? -1 : 1;
  });
}

// 来源 → 可信度标签。ai_inferred 永远不写成"已确认"（方案 §6.5：
// 不得把 AI 推测当成用户明确表达的事实）。
function confidenceOf(source, events) {
  const updated = (events || []).some((e) => e.event === "update" || e.event === "reactivate");
  switch (String(source || "")) {
    case "manual":
    case "mobile_manual":
      return "高 · 你亲手确认";
    case "confirm_card":
      return "高 · 确认卡采纳";
    case "ai_proposal":
      return updated ? "中 · 采纳后你又改过，按最新值" : "中 · 候选经你采纳";
    case "ai_inferred":
      return "中低 · 由档案多源对照推断，未逐条确认";
    case "rollback":
      return "中 · 版本回滚恢复";
    default:
      return "中 · 来源 " + (esc(source) || "未标注");
  }
}

// 纯函数：active 小抄行 + 版本账本行 → 完整 md 正文。
// 可单测、零依赖、零副作用。
export function renderCognitionDoc(activeRows, versions, opts = {}) {
  const now = String(opts.now || "").slice(0, 19) || "（未知时间）";
  const list = sortKeys(Array.isArray(activeRows) ? activeRows : []);
  const byKey = new Map();
  for (const v of (Array.isArray(versions) ? versions : [])) {
    if (!v || !v.fact_key) continue;
    if (!byKey.has(v.fact_key)) byKey.set(v.fact_key, []);
    byKey.get(v.fact_key).push(v);
  }

  const out = [];
  out.push("# " + TITLE);
  out.push("");
  out.push("> 本页由系统从「一页小抄」与它的版本账本自动整理，每次小抄变化后重建；");
  out.push("> 真相在 `pinned_facts` / `pinned_fact_versions`，本页只是给你读的档案。");
  out.push("> 觉得哪条不对，直接在小抄里改或停用——改动会体现在这里，本页不会反过来动小抄。");
  out.push("");
  out.push("- 当前有效：**" + list.length + "** 条");
  out.push("- 最近更新：" + now);
  out.push("");
  out.push("（条目由系统按记录自动整理，未经你确认的推断会明确标出来源，不当作事实。）");

  if (!list.length) {
    out.push("");
    out.push("## 还没有沉淀出认知");
    out.push("");
    out.push("等你记下更多、或在确认中心采纳候选后，这里会长出你的偏好、习惯与观点。");
    return out.join("\n") + "\n";
  }

  list.forEach((r, i) => {
    const key = String(r.fact_key || "");
    const events = (byKey.get(key) || []).slice(); // SQL 已按 id DESC
    const addEv = events.filter((e) => e.event === "add").slice(-1)[0] || null;
    const changes = events
      .filter((e) => e.event !== "add" || (addEv && e.id !== addEv.id))
      .filter((e) => e.event !== "close");
    out.push("");
    out.push("---");
    out.push("");
    out.push("## " + (i + 1) + ". " + (esc(key.split("|").join(" / ")) || "（无名条目）"));
    out.push("");
    out.push("### 当前有效");
    out.push("");
    out.push("- " + (esc(r.value) || "（空）"));
    out.push("");
    out.push("### 历史变化");
    out.push("");
    // 确立行带初值：初值 ≠ 当前值时写明「确立为…」，否则只写日期。
    // 这是 B 方案的关键——最早那条 add 的 value 往往就是被改掉的旧认知，不能只留日期。
    if (addEv) out.push("- " + dayOf(addEv.valid_from) + " 确立" +
      (addEv.value && String(addEv.value) !== String(r.value) ? "为「" + esc(addEv.value) + "」" : ""));
    let shown = 0;
    for (const e of events) {
      if (addEv && e.id === addEv.id) continue;
      if (shown >= 10) { out.push("- …更早的变化见版本账本"); break; }
      const label = e.event === "update" ? "改为"
        : e.event === "rename" ? "改名并定为"
        : e.event === "remove" ? "停用"
        : e.event === "reactivate" ? "恢复"
        : e.event === "rollback" ? "回滚为" : e.event;
      out.push("- " + dayOf(e.valid_from) + " " + label + (e.value ? "「" + esc(e.value) + "」" : "（无值）"));
      shown++;
    }
    if (!addEv && !shown) out.push("- （本条没有历史：确立即为当前值）");
    out.push("");
    out.push("### 证据来源");
    out.push("");
    out.push("- 来源类型：" + (esc(r.source) || "未标注") + "；确认于 " + (dayOf(r.confirmed_at) || "—"));
    out.push("- 追溯：小抄「历史」按钮看版本；AI 候选看采纳记录（pinned_proposal）。");
    out.push("");
    out.push("### 可信程度");
    out.push("");
    out.push("- " + confidenceOf(r.source, events));
  });

  return out.join("\n") + "\n";
}

// 纯函数：个人建议类问题判定（X-002 混合问答的门禁，0 token）。
// 必须同时满足：像向本人给建议/推荐 且 有个人指向（"我/适合/根据我的情况"…）。
// 「推荐一部电影」不带个人指向 → 不混；「我今年多大了」不是建议 → 不混。
const ADVICE_P = [
  /(适不适合|适合(我|什么|哪|点|不)|我适合|对我(适合|合适))/,
  /(帮我|给我|替我).{0,6}(推荐|选(一|择|个|种)?|挑|建议)/,
  /(根据|结合|按|凭)(我|自身|本人)(的|现在|目前|实际|情况|条件|习惯|预算)/,
  /(我)(应该|该|要不要|需不需要|怎么选|怎么安排|怎么规划|怎么挑|如何选|如何安排|如何用|该怎么)/,
  /(我(这)?(种|类)(情况|人|水平|预算|条件)|对我(这种|这类)(人|情况)).{0,14}(怎么|如何|适合|建议|办|选|买)/,
  /(给(我|本人)(的)?建议|帮(我|本人)规划|(我|本人)怎么(选|安排|规划|学|复习|分配|坚持))/,
  /(我.{0,10}(学什么|选什么|买什么|换什么|读什么|做什么).{0,10}(好|呢|\?)|什么(平板|电脑|手机|专业|工作|城市|方案|相机)(适合|比较合适))/
];

export function isPersonalAdviceQuestion(text) {
  const s2 = String(text || "").replace(/\s+/g, "");
  if (!s2 || s2.length > 400) return false;
  const personal = /我|适合|本人|自身|根据|结合|预算|习惯/.test(s2);
  if (!personal) return false;
  return ADVICE_P.some((re) => re.test(s2));
}

// 查询 + 渲染 + 整篇重建 documents 行。失败静默返回状态，绝不抛断主链路。
export async function rebuildCognitionDoc(env) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  try {
    const active = await env.DB.prepare(
      "SELECT fact_key, value, source, confirmed_at FROM pinned_facts WHERE active=1 " +
      "ORDER BY confirmed_at DESC LIMIT ?1"
    ).bind(MAX_ITEMS).all();
    const rows = (active && active.results) || [];
    const versions = await env.DB.prepare(
      "SELECT id, fact_key, value, source, event, valid_from FROM pinned_fact_versions " +
      "ORDER BY id DESC LIMIT 400"
    ).all().catch(() => ({ results: [] }));
    const body = renderCognitionDoc(rows, (versions && versions.results) || [], {
      now: new Date().toISOString().replace("T", " ").slice(0, 19)
    });
    const now = new Date().toISOString();
    const old = await env.DB.prepare(
      "SELECT doc_id, content FROM documents WHERE logical_key=?1 LIMIT 1"
    ).bind(LOGICAL).first();
    if (old && old.doc_id) {
      if (String(old.content || "") === body) return { ok: true, unchanged: true, doc_id: old.doc_id };
      await env.DB.prepare(
        "UPDATE documents SET title=?, content=?, body_bytes=?, sha256='', updated=?, updated_at=?, " +
        "canonical=1, deleted_at=NULL WHERE doc_id=?"
      ).bind(TITLE, body, byteLen(body), now, now, old.doc_id).run();
      return { ok: true, created: false, doc_id: old.doc_id, items: rows.length };
    }
    await env.DB.prepare(
      "INSERT INTO documents (doc_id,path,title,category,sha256,body_md,body_bytes,created,updated," +
      "source,content,status,created_at,updated_at,logical_key,layer,authority,canonical,quality_state)" +
      " VALUES (?1,?2,?3,?4,'','',?5,?6,?6,'cognition_doc',?7,'active',?6,?6,?8,'derived','L2',1,'ok')"
    ).bind(
      DOC_ID, PATH, TITLE, CATEGORY, byteLen(body), now, body, LOGICAL
    ).run();
    return { ok: true, created: true, doc_id: DOC_ID, items: rows.length };
  } catch (e) {
    return { ok: false, code: "rebuild_failed", detail: String(e).slice(0, 160) };
  }
}

function byteLen(text) { return new TextEncoder().encode(String(text || "")).length; }

// 主键：fact_key 首段（一页小抄的规范名）。别名段只作检索补充。
export function factKeyBase(k) {
  return String(k || "").split("|")[0].trim();
}

// 认知档案摘要：给 AI 详答（X-002 混合问答）注入用。
// 预算硬约束：≤1400 字、≤30 条。无认知时返回空串（调用方据此省略整个区块）。
export async function cognitionBrief(env, question) {
  if (!env || !env.DB) return "";
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT fact_key, value, source FROM pinned_facts WHERE active=1 " +
      "ORDER BY confirmed_at DESC LIMIT 40"
    ).all();
    rows = (r && r.results) || [];
  } catch { return ""; }
  if (!rows.length) return "";

  const q = String(question || "").replace(/\s+/g, "");
  const baseNameHits = new Map(); // person base → 命中字数
  if (q.length >= 2) {
    try {
      const names = await env.DB.prepare(
        "SELECT canonical_name, aliases_json, relation FROM lifeos_person " +
        "WHERE COALESCE(canonical_name,'')<>'' AND COALESCE(status,'active')='active' LIMIT 200"
      ).all();
      for (const p of (names && names.results) || []) {
        let aliasList = [];
        try { aliasList = JSON.parse(String(p.aliases_json || "[]")).map((x) => String(x)); } catch {}
        const cands = [p.canonical_name].concat(aliasList);
        for (const c of cands) {
          const cc = String(c || "");
          if (cc.length >= 2 && q.indexOf(cc) >= 0) {
            baseNameHits.set(factKeyBase(cc), cc.length);
            break;
          }
        }
      }
    } catch { /* 人物表缺列/缺表时只按别名对撞 */ }
  }

  const picked = [];
  const rest = [];
  const seenBase = new Set();
  for (const row of rows) {
    const key = String(row.fact_key || "");
    const val = String(row.value || "");
    const segs = key.split("|").map((x) => x.trim()).filter(Boolean);
    const base = factKeyBase(key);
    // 命中判定：问题里含某个别名段（≥2 字），或问题含该人物名且本条以该名为主键。
    let hit = false;
    for (const sg of segs) {
      if (sg.length >= 2 && q.indexOf(sg) >= 0) { hit = true; break; }
      if (base && sg === base && baseNameHits.has(base)) { hit = true; break; }
    }
    if (!hit && baseNameHits.has(base) && /亲缘|伴侣|家人|关系/.test(key)) hit = true;
    (hit ? picked : rest).push({ key, val, source: row.source, base });
  }

  // 同主键只留一条（picked 优先），防「彭婷|妻子」和「彭婷」把预算吃两遍。
  const lines = [];
  let chars = 0;
  const push = (x) => {
    if (seenBase.has(x.base)) return;
    seenBase.add(x.base);
    const line = "- " + esc(x.key.split("|").join(" / ")) + "：" + esc(x.val) +
      (String(x.source || "") === "ai_inferred" ? "（档案推断，未逐条确认）" : "");
    if (chars + line.length > 1350 || lines.length >= 30) return;
    lines.push(line); chars += line.length;
  };
  picked.forEach(push);
  const general = [];
  for (const x of rest) {
    if (/(偏好|喜欢|不喜欢|讨厌|习惯|倾向|口味|方式)/.test(x.key)) general.push(x);
  }
  general.forEach(push);
  if (!lines.length) return "";

  return "【个人认知档案摘要】（来自一页小抄，均经确立或有对照来源；标注「档案推断」的未逐条确认，引用时必须说明）\n" +
    lines.join("\n");
}
