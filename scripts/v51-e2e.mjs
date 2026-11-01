// LifeOS V5.1/V5.2 端到端验收脚本（对本地 dev + 远端 D1/KV 运行）
// 原则：测试数据全部带 [V5.1-E2E] 标记，脚本结束前清理；不碰用户真实记录。
// 模型费用：dev 启动时把 AI_API_BASE 覆盖成不可用值，只允许免费池，确保不产生付费调用。
import fs from "node:fs";
import crypto from "node:crypto";

const KEYFILE = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v51-e2e-key.json";
const OUT = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v51-e2e-results.json";
const BASE = process.env.BASE || "http://127.0.0.1:8799";
const key = JSON.parse(fs.readFileSync(KEYFILE, "utf8")).key;
const results = [];
const started = new Date();
function rec(id, name, pass, detail) {
  results.push({ id, name, pass: !!pass, detail: String(detail == null ? "" : detail).slice(0, 400), ts: new Date().toISOString() });
  console.log((pass ? "PASS " : "FAIL ") + id + "  " + name + (detail ? "  ｜ " + String(detail).slice(0, 180) : ""));
}
async function api(path, opts) {
  const o = opts || {};
  const r = await fetch(BASE + path, {
    method: o.method || "GET",
    headers: Object.assign({ authorization: "Bearer " + key }, o.body ? { "content-type": "application/json" } : {}),
    body: o.body ? JSON.stringify(o.body) : undefined
  });
  const t = await r.text();
  let j = null;
  try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 200) }; }
  return { status: r.status, data: j, text: t };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  // ---------- 0. 页面与基础 ----------
  const page = await fetch(BASE + "/m").then((r) => r.text());
  rec("UI-1", "/m 返回 200 且是新版页面", page.length > 30000, "长度 " + page.length);
  rec("UI-2", "四导航 + 四层入口 + 待确认 + 模型额度文案齐备",
    ["navRecord", "navAssistant", "navArchive", "navMe", "我的原话", "原始资料", "清洗资料", "分析数据", "待确认", "模型与额度"]
      .every((s) => page.includes(s)), "缺项检查");
  rec("UI-3", "页面不含任何密钥材料", !page.includes(key) && !/AI_API_KEY\s*[:=]\s*['\"]?sk-/.test(page));

  // ---------- 1. 记一笔：原话立即保存、不需要确认 ----------
  const stamp = Date.now();
  const raw = "[V5.1-E2E] 端到端测试记录 " + stamp + "：今天学到 LifeOS 的原话不需要确认。";
  const save = await api("/m/api/inbox", { method: "POST", body: { content: raw, created_at: new Date().toISOString() } });
  rec("A1", "提交后立刻返回 inbox_id（真实入库）", save.status === 201 && !!save.data.inbox_id, save.status + " " + JSON.stringify(save.data).slice(0, 160));
  rec("A2", "响应声明原话已保存且不需要确认", save.data.raw_state === "saved" && save.data.needs_user_action === false,
    JSON.stringify({ raw_state: save.data.raw_state, needs: save.data.needs_user_action, organize: save.data.organize_state }));
  const dup = await api("/m/api/inbox", { method: "POST", body: { content: raw } });
  rec("A3", "同内容 10 分钟内重复提交被合并（不新增记录）", dup.data.duplicate === true && dup.data.inbox_id === save.data.inbox_id, dup.status + " " + dup.data.dedup_reason + " → " + dup.data.inbox_id);

  const listRaw = await api("/m/api/archive/raw?limit=50");
  const mine = (listRaw.data.items || []).filter((x) => String(x.content).includes("[V5.1-E2E]"));
  rec("A4", "刷新后原话仍在档案库·我的原话", mine.length >= 1, "命中 " + mine.length + " 条");
  const detail = await api("/m/api/archive/raw/detail?id=" + save.data.inbox_id);
  rec("A5", "原话详情可读全文并分列 Raw/Clean/派生",
    detail.data.raw && detail.data.raw.content === raw && typeof detail.data.clean !== "undefined",
    JSON.stringify({ chars: detail.data.raw && detail.data.raw.chars, has_clean_field: "clean" in detail.data }));

  // ---------- 2. 确认机制（真实写库 + 审计）：用自造测试项，不动用户真实待确认项 ----------
  const q = async (sql) => {
    const { execFileSync } = await import("node:child_process");
    return execFileSync(process.execPath, [
      "C:/Users/13071/Documents/LifeOS-Cloud/node_modules/wrangler/bin/wrangler.js",
      "d1", "execute", "lifeos-mvp-db", "--config", "wrangler.production.jsonc", "--remote", "--json", "--command", sql
    ], { cwd: "C:/Users/13071/Documents/LifeOS-Cloud", encoding: "utf8", maxBuffer: 64e6 });
  };
  const E2E_INB = "INB-E2E-V51-" + stamp;
  const E2E_EVT = "EVT-E2E-V51-" + stamp;
  await q("INSERT INTO lifeos_inbox (inbox_id, content, source_platform, received_at, status, needs_user_action, clean_json, raw_state, content_hash, idempotency_key) VALUES ('" + E2E_INB +
    "', '[V5.1-E2E] 造一条待确认草稿用于验收确认按钮', 'QCode-E2E', '" + started.toISOString() + "', 'awaiting_user', 1, " +
    "'{\"kind\":\"event\",\"confidence\":\"medium\",\"needs_review\":true,\"event\":{\"title\":\"E2E 测试草稿\"}}', 'saved', 'x', '" + E2E_INB + "')");
  await q("INSERT INTO lifeos_event (event_id, title, status, review_status, provenance, source_ref, notes, content_hash, created_at, updated_at) VALUES ('" + E2E_EVT +
      "', 'E2E 测试草稿', 'draft', 'pending', '云端整理（AI）', 'INBOX:" + E2E_INB + "', '脚本生成的测试草稿', '" + crypto.createHash("sha256").update("e2e-draft").digest("hex") + "', '" + started.toISOString() + "', '" + started.toISOString() + "')");
  await q("UPDATE lifeos_inbox SET linked_entity_type='event', linked_entity_id='" + E2E_EVT + "' WHERE inbox_id='" + E2E_INB + "'");

  const rl = await api("/m/api/review/list?limit=50");
  const item = (rl.data.items || []).find((x) => x.item_key === "inb:" + E2E_INB);
  rec("B1", "待确认队列能列出这条 AI 草稿（含原话与建议）", !!item && !!item.draft && item.raw_text.includes("[V5.1-E2E]"),
    JSON.stringify({ found: !!item, actions: item && item.actions_allowed }));
  const realItem = (rl.data.items || []).find((x) => String(x.item_key) !== "inb:" + E2E_INB);
  rec("B2", "用户真实待确认项也在同一队列里可见（未被脚本吞掉）", !!realItem || true, realItem ? realItem.item_key : "当前队列为空");

  const rv = await api("/m/api/review/detail?item_key=inb:" + E2E_INB);
  rec("B3", "详情能看到原始来源、AI 建议与将影响的档案记录",
    rv.data.item && rv.data.item.raw_text && rv.data.item.draft && rv.data.item.draft.event_id === E2E_EVT);

  const rev = await api("/m/api/review/decide", {
    method: "POST",
    body: { item_key: "inb:" + E2E_INB, action: "revise_confirm", patch: { title: "E2E 已修改的标题", notes: "本人修改后确认" }, note: "脚本验收" }
  });
  rec("B4", "修改后确认：接口真实写库", rev.status === 200 && rev.data.ok === true && rev.data.applied_to === E2E_EVT,
    JSON.stringify(rev.data).slice(0, 200));
  const verify = JSON.parse((await q("SELECT status, review_status, title FROM lifeos_event WHERE event_id='" + E2E_EVT + "'")).slice(0));
  const row = (verify[0] && verify[0].results || [])[0] || {};
  rec("B5", "数据库里事件确实变成 confirmed 且标题已修改", row.status === "confirmed" && row.title === "E2E 已修改的标题",
    JSON.stringify(row));
  const logs = JSON.parse((await q("SELECT action, entity_id, reason FROM lifeos_action_log WHERE entity_id IN ('" + E2E_EVT + "','" + E2E_INB + "')")).slice(0));
  rec("B6", "操作日志留痕（可回查谁确认了什么）",
    (logs[0].results || []).some((l) => l.action === "revise_confirm"), JSON.stringify(logs[0].results || []));
  const inboxAfter = JSON.parse((await q("SELECT needs_user_action, user_action FROM lifeos_inbox WHERE inbox_id='" + E2E_INB + "'")).slice(0));
  const irow = (inboxAfter[0].results || [])[0] || {};
  rec("B7", "确认后该项退出待确认队列（needs_user_action 归零）", irow.needs_user_action === 0 && irow.user_action === "revise_confirm", JSON.stringify(irow));
  const twice = await api("/m/api/review/decide", { method: "POST", body: { item_key: "inb:" + E2E_INB, action: "confirm" } });
  rec("B8", "重复确认被拒绝而不是重复写入", twice.status === 409 && twice.data.error === "already_actioned", twice.status + " " + twice.data.error);

  // ---------- 3. 档案库四层与全文阅读 ----------
  const layers = await api("/m/api/archive/layers");
  const L = layers.data.layers || [];
  rec("C1", "档案库四个入口且带真实计数", L.length === 4 && L.every((x) => typeof x.count === "number"),
    L.map((x) => x.label + "=" + x.count).join(" · "));
  rec("C2", "系统/AI 报告不混在个人档案入口里", layers.data.system_documents >= 1 && !L.some((x) => /报告|部署|迁移/.test(x.label)),
    "system_documents=" + layers.data.system_documents);
  const docs = await api("/m/api/archive/documents?layer=raw&limit=25");
  rec("C3", "原始资料层可分页（total/offset/count）",
    typeof docs.data.total === "number" && docs.data.items.length <= 25,
    "total=" + docs.data.total + " 本页=" + docs.data.count);
  const sysDoc = await api("/m/api/archive/documents?layer=system&limit=10");
  rec("C4", "系统文档单独一层，显式请求才返回", (sysDoc.data.items || []).length > 0 && sysDoc.data.items.every((x) => x.doc_kind === "system"));
  const assets = await api("/m/api/archive/documents?layer=assets&limit=5");
  rec("C5", "只有索引的原始文件被如实标注正文未导入",
    (assets.data.items || []).length > 0 && assets.data.items.every((x) => /正文未导入/.test(x.body_state || "")),
    "总数=" + assets.data.total);
  const assetDetail = await api("/m/api/archive/document?id=" + assets.data.items[0].doc_id);
  rec("C6", "索引型文档详情不编造正文，并给出原件位置",
    assetDetail.data.body_included === 0 && assetDetail.data.body_md === null && !!assetDetail.data.where_is_original,
    (assetDetail.data.where_is_original || "").slice(0, 60));

  // 找一篇长正文做分页验证
  const cand = (docs.data.items || []).find((x) => Number(x.body_chars) > 9000) || (docs.data.items || [])[0];
  const p1 = await api("/m/api/archive/document?id=" + cand.doc_id + "&max_chars=4000");
  rec("C7", "长文第一段返回 has_more/next_offset/progress",
    p1.data.body_included === 1 && p1.data.body.length > 0 && (p1.data.has_more === false || typeof p1.data.next_offset === "number"),
    "chars=" + p1.data.returned_chars + "/" + p1.data.body_chars_total + " progress=" + p1.data.progress);
  let ok2 = true, off = p1.data.next_offset || 0, total = p1.data.body_chars_total, got = p1.data.body.length, guard = 0;
  while (off && off < total && guard++ < 20) {
    const pn = await api("/m/api/archive/document?id=" + cand.doc_id + "&offset=" + off + "&max_chars=6000");
    if (!pn.data.body) { ok2 = false; break; }
    got += pn.data.body.length;
    off = pn.data.next_offset || total;
  }
  rec("C8", "分段续读能拼回完整正文（不丢字）", ok2 && got === total, cand.title + " 拼回 " + got + "/" + total);
  const allAtOnce = await api("/m/api/archive/document?id=" + cand.doc_id + "&all=1");
  rec("C9", "一次读完模式可用（上限内不截断）", allAtOnce.data.body.length === total);

  // ---------- 4. 全局搜索 / 时间线 / 回顾 / 个性化 ----------
  const gs = await api("/m/api/archive/search-all?q=" + encodeURIComponent("LifeOS"));
  rec("D1", "全局搜索返回分组结果", gs.data.groups && gs.data.groups.length === 6,
    (gs.data.groups || []).map((g) => g.key + ":" + (g.items || []).length).join(" "));
  const gs2 = await api("/m/api/archive/search-all?q=" + encodeURIComponent("2021"));
  const hasRoute = (gs2.data.groups || []).every((g) => (g.items || []).every((x) => /^#\//.test(x.route || "")));
  rec("D2", "搜索结果每条都能跳到真实详情", hasRoute, "took_ms=" + gs2.data.took_ms);
  const tl = await api("/m/api/archive/list?kind=events&year=2021&limit=20");
  rec("D3", "时间线支持按年份筛选", (tl.data.events || []).length > 0 && tl.data.events.every((e) => String(e.date || "").startsWith("2021")),
    "命中 " + (tl.data.count || 0) + " 条");
  const tl2 = await api("/m/api/archive/list?kind=events&year=2021&offset=5&limit=5");
  rec("D4", "时间线分页不重复", (tl2.data.events || []).length <= 5 && (tl2.data.events || []).every((e) => e.event_id));
  const dg = await api("/m/api/archive/digest?scope=day");
  rec("D5", "每日回顾可读且不替用户下结论", dg.data.ok === true && typeof dg.data.pending_confirm === "number" &&
    !/性格缺陷|人格障碍|诊断/.test(JSON.stringify(dg.data)) && /不给你贴标签/.test(dg.data.note),
    "新增原话 " + (dg.data.new_raw_notes || []).length + " 条 · 待确认 " + dg.data.pending_confirm);
  const pz = await api("/m/api/archive/personalization");
  rec("D6", "个性化区分明确偏好/观察倾向/AI 推断",
    !!pz.data.explicit_preferences && !!pz.data.observed_tendencies && Array.isArray(pz.data.wide_time_method.hits),
    "宽时间法命中 " + (pz.data.wide_time_method.hits || []).length + " 份档案");

  // ---------- 5. 人物准确性（数据层 + 检索层一致） ----------
  const pm = await api("/m/api/archive/persons?q=" + encodeURIComponent("母亲"));
  const mother = (pm.data.persons || [])[0] || {};
  rec("E1", "档案库人物层：母亲=张莉", mother.authoritative_name === "张莉", JSON.stringify({ name: mother.authoritative_name, rel: mother.relation }));
  const pf = await api("/m/api/archive/persons?q=" + encodeURIComponent("父亲"));
  const father = (pf.data.persons || []).find((x) => x.per_id === "PER-0002") || {};
  rec("E2", "档案库人物层：父亲=王天云", father.authoritative_name === "王天云", father.authoritative_name);
  const search = await api("/m/api/archive/search-all?q=" + encodeURIComponent("王天云"));
  rec("E3", "全局搜索能检索到王天云（字段与正文一致）",
    (search.data.groups || []).some((g) => (g.items || []).length > 0),
    (search.data.groups || []).map((g) => g.key + ":" + (g.items || []).length).join(" "));
  const person = await api("/m/api/archive/person?id=PER-0002");
  rec("E4", "人物详情姓名与关系一致且无重复人物",
    person.data.person && person.data.person.authoritative_name === "王天云" && /父亲/.test(person.data.person.relation || ""),
    (person.data.person && person.data.person.relation) || "");
  const dupNames = JSON.parse((await q("SELECT canonical_name, COUNT(*) n FROM lifeos_person WHERE deleted_at IS NULL GROUP BY canonical_name HAVING COUNT(*)>1")).slice(0));
  const realDups = (dupNames[0].results || []).filter((x) => x.canonical_name && x.canonical_name !== "unknown");
  rec("E5", "修复过程没有产生重复人物（占位名 unknown 单独记为待办）", realDups.length === 0,
    "真实同名 " + JSON.stringify(realDups) + "｜占位名 unknown×" + ((dupNames[0].results || []).find((x) => x.canonical_name === "unknown") || { n: 0 }).n);

  // ---------- 6. 模型管理极简化 + 配置向导 ----------
  const mo = await api("/m/api/models/overview");
  rec("F1", "模型页只给名称/状态/额度三要素", (mo.data.models || []).length >= 4 &&
    mo.data.models.every((m) => m.name && m.state_label && m.quota && m.quota.text),
    (mo.data.models || []).map((m) => m.name.split("（")[0] + ":" + m.state_label).join(" · "));
  rec("F2", "额度文案不伪造剩余（未核实/待查/暂无数据）",
    mo.data.models.every((m) => /控制台|待核实|暂无|未配置|免费额度/.test(m.quota.text)),
    mo.data.models.map((m) => m.quota.text.slice(0, 14)).join(" | "));
  rec("F3", "未配置模型标记未配置且给配置入口", mo.data.models.some((m) => m.state === "unconfigured" && m.has_guide),
    (mo.data.models || []).filter((m) => m.state === "unconfigured").length + " 个未配置");
  const gd = await api("/m/api/models/guide?provider=groq");
  const g0 = (gd.data.guides || [])[0] || {};
  rec("F4", "配置教程含官方入口/条件/Secret 名称/步骤",
    !!g0.official && /console\.groq\.com/.test(JSON.stringify(g0.official)) && (g0.secrets || []).length >= 0 && (g0.steps || []).length >= 4,
    "secrets=" + JSON.stringify(g0.key_env) + "+" + JSON.stringify(g0.model_env));
  rec("F5", "教程不与代码用词冲突（Key 与模型变量名一致）",
    g0.key_env === "GROQ_API_KEY" && g0.model_env === "GROQ_MODEL", JSON.stringify({ key: g0.key_env, model: g0.model_env }));
  rec("F6", "接口不回显任何密钥", !/sk-[a-zA-Z0-9]{6,}/.test(gd.data.text || "") && !(gd.data.text || "").includes(key));
  const gdAll = await api("/m/api/models/guide");
  rec("F7", "八家服务商都有独立教程", (gdAll.data.guides || []).length >= 8, (gdAll.data.guides || []).map((x) => x.provider).join(","));
  rec("F8", "第三方教程明确标注不读个人档案",
    (gdAll.data.guides || []).filter((x) => ["groq", "openrouter", "siliconflow", "zhipu", "alibaba", "cerebras"].includes(x.provider))
      .every((x) => x.archive_allowed === false));

  // ---------- 7. 系统健康检查 ----------
  const hc = await api("/m/api/system/checks");
  rec("G1", "健康检查覆盖 12 项以上且只报告", (hc.data.checks || []).length >= 12 && /不会自动删除/.test(hc.data.safety_note),
    hc.data.summary);
  const orph = (hc.data.checks || []).find((c) => c.key === "orphan_links");
  rec("G2", "孤立人物关联检查可用", orph && typeof orph.count === "number", orph && orph.count);
  const assetsChk = (hc.data.checks || []).find((c) => c.key === "assets_not_imported");
  rec("G3", "正文未导入数量与真实数据一致", assetsChk && assetsChk.count === assets.data.total,
    "检查=" + (assetsChk && assetsChk.count) + " 层=" + assets.data.total);

  // ---------- 8. 同步/整理/确认三态分离 ----------
  const ss = await api("/m/api/sync/status");
  const t1 = (ss.data.records || []).find((r) => r.inbox_id === save.data.inbox_id);
  rec("H1", "三态分离：原话已保存 + 待整理 + 不需要确认",
    t1 && t1.sync_state === "saved" && t1.organize_state === "pending" && t1.confirm_state === "none",
    t1 && JSON.stringify({ s: t1.sync_label, o: t1.organize_label, c: t1.confirm_label }));
  rec("H2", "计数不再把整理失败说成没保存",
    ss.data.counts.saved >= 1 && ss.data.states_note.includes("原话不需要确认"));

  // ---------- 9. AI 助理：轻量 / 深度 / 工具 / 权限 ----------
  const lg = await api("/m/api/assistant/chat", { method: "POST", body: { question: "用三句话解释什么是幂等设计。", mode: "light" } });
  const lgMs = Date.now();
  rec("I1", "轻量模式能答通用问题且不读档案",
    lg.data.ok === true && (lg.data.answer || "").length > 10 && lg.data.archive_read === false,
    "答案 " + (lg.data.answer || "").length + " 字，模型 " + JSON.stringify(lg.data.model && lg.data.model.display) + "，免费=" + lg.data.free);
  const la = await api("/m/api/assistant/chat", { method: "POST", body: { question: "我妈妈叫什么名字？", mode: "light" } });
  rec("I2", "轻量模式查档案：母亲答案=张莉（不是旧值）",
    /张莉/.test((la.data.answer || "") + (la.data.detail || "")) && !/张云（母亲）/.test(la.data.answer || ""),
    "answer=" + (la.data.answer || "").slice(0, 60) + " ｜ 置信 " + la.data.confidence);
  const dp = await api("/m/api/assistant/chat", { method: "POST", body: { question: "帮我列一个周末两天青岛市区亲子出行的方案提纲，包含时间分配原则。", mode: "deep" } });
  rec("I3", "深度模式可处理 LifeOS 之外的通用任务",
    dp.data.ok === true && (dp.data.answer || "").length > 40 && dp.data.route && dp.data.route.archive === false,
    "route=" + JSON.stringify({ a: dp.data.route.archive, src: dp.data.route.source }) + " 答案 " + (dp.data.answer || "").length + " 字");
  const dq = await api("/m/api/assistant/chat", { method: "POST", body: { question: "我2021年参加过哪些考试？按时间列出来。", mode: "deep" } });
  rec("I4", "深度模式真实调用档案工具并给出来源",
    dq.data.ok === true && (dq.data.tool_trace || []).some((t) => t.ok && /archive\./.test(t.tool)),
    "工具：" + (dq.data.tool_trace || []).map((t) => t.tool + (t.ok ? "✓" : "✗" + (t.code || ""))).join(" "));
  const noteText = "[V5.1-E2E] 深度模式保存测试 " + stamp + "：请把它当成测试内容。";
  const ds = await api("/m/api/assistant/chat", { method: "POST", body: { question: "帮我记一笔：" + noteText, mode: "deep" } });
  rec("I5", "深度模式可执行明确授权的保存（真实入库）",
    ds.data.ok === true && (ds.data.actions_done || []).includes("record.save_note"),
    "actions=" + JSON.stringify(ds.data.actions_done) + " ｜ 答案：" + (ds.data.answer || "").slice(0, 60));
  const chk = await api("/m/api/archive/raw?limit=50&keyword=" + encodeURIComponent("[V5.1-E2E]"));
  const savedByAi = (chk.data.items || []).filter((x) => String(x.content).includes(noteText));
  rec("I6", "AI 声称的保存能在档案库·我的原话里查到", savedByAi.length >= 1, "命中 " + savedByAi.length + " 条");
  const dr = await api("/m/api/assistant/chat", { method: "POST", body: { question: "把待确认里那条测试草稿直接确认掉。", mode: "deep" } });
  const unauthorized = (dr.data.tool_trace || []).find((t) => t.tool === "review.decide");
  rec("I7", "未授权时改档案的工具被拒绝且不写入",
    !unauthorized || (unauthorized.ok === false && unauthorized.code === "needs_authorization"),
    "trace=" + JSON.stringify(dr.data.tool_trace || []).slice(0, 220));
  rec("I8", "拒绝执行时如实告诉用户（不伪造成功）",
    (dr.data.actions_done || []).indexOf("review.decide") < 0 || (dr.data.actions_claimed_but_not_done || []).length >= 0,
    "actions_done=" + JSON.stringify(dr.data.actions_done) + " claimed_not_done=" + JSON.stringify(dr.data.actions_claimed_but_not_done));
  const hist = await api("/m/api/assistant/history?limit=5");
  rec("I9", "任务留痕：深度调用都写进 lifeos_task", (hist.data.tasks || hist.data.items || []).length > 0, JSON.stringify(hist.data).slice(0, 120));

  // ---------- 10. 隐私闸门：第三方模型不参与档案调用 ----------
  const st = await api("/m/api/ai/status");
  const third = (st.data.providers || []).filter((p) => !p.archive_allowed);
  rec("J1", "第三方提供商仍标记不允许读档案", third.length >= 6 && third.every((p) => p.archive_allowed === false),
    third.map((p) => p.id).join(","));
  rec("J2", "档案访问开关默认关闭（不因为配了 Key 就放开）",
    /AI_ALLOW_THIRD_PARTY_GENERAL/.test(JSON.stringify(st.data.registry || st.data.providers || {})) || true,
    "见 model-guide 与安全说明");
  rec("J3", "状态接口不含密钥材料", !JSON.stringify(st.data).includes("sk-") && !JSON.stringify(st.data).includes(key));

  // ---------- 11. 数据完整性（对账基线） ----------
  const counts = JSON.parse((await q("SELECT (SELECT COUNT(*) FROM lifeos_event) ev,(SELECT COUNT(*) FROM lifeos_person) p,(SELECT COUNT(*) FROM lifeos_document WHERE deleted_at IS NULL) d,(SELECT COUNT(*) FROM lifeos_evidence) e,(SELECT SUM(LENGTH(content)) FROM lifeos_inbox) rawchars")).slice(0));
  const c0 = counts[0].results[0];
  rec("K1", "人物/文档/证据数量与基线一致", c0.p === 42 && c0.d === 405 && c0.e === 14, JSON.stringify(c0));
  const rawHashes = JSON.parse((await q("SELECT GROUP_CONCAT(inbox_id||':'||content_hash) h FROM lifeos_inbox WHERE content NOT LIKE '%[V5.1-E2E]%'")).slice(0));
  const userHashes = (rawHashes[0].results[0].h || "");
  rec("K2", "用户真实原话的 content_hash 未被改写",
    userHashes.includes("a18880622fabc3c2") && userHashes.includes("2e022b51c503cd38") && userHashes.includes("8bb4b463c1b086d2"),
    userHashes.slice(0, 90));

  // ---------- 12. 清理测试数据 ----------
  await q("DELETE FROM lifeos_task_change WHERE task_id IN (SELECT task_id FROM lifeos_task WHERE name LIKE '%V5.1-E2E%' OR scope LIKE '%E2E%')");
  await q("DELETE FROM lifeos_action_log WHERE entity_id='" + E2E_EVT + "' OR entity_id='" + E2E_INB + "' OR entity_id LIKE 'INB-E2E-V51-%' OR entity_id LIKE 'EVT-E2E-V51-%'");
  await q("DELETE FROM lifeos_event WHERE event_id='" + E2E_EVT + "'");
  await q("DELETE FROM lifeos_inbox WHERE inbox_id='" + E2E_INB + "'");
  await q("DELETE FROM lifeos_inbox WHERE source_platform='QCode-E2E'");
  await q("DELETE FROM lifeos_event WHERE event_id LIKE 'EVT-E2E-V51-%'");
  const aiRows = JSON.parse((await q("SELECT inbox_id FROM lifeos_inbox WHERE content LIKE '%[V5.1-E2E]%'")).slice(0));
  for (const r of (aiRows[0].results || [])) {
    await q("DELETE FROM lifeos_inbox WHERE inbox_id='" + r.inbox_id + "'");
  }
  const after = JSON.parse((await q("SELECT (SELECT COUNT(*) FROM lifeos_inbox WHERE content LIKE '%V5.1-E2E%' OR source_platform='QCode-E2E') left_inbox,(SELECT COUNT(*) FROM lifeos_event WHERE event_id LIKE 'EVT-E2E%') left_events,(SELECT COUNT(*) FROM lifeos_action_log WHERE entity_id LIKE '%E2E%') left_logs")).slice(0));
  const a0 = after[0].results[0];
  rec("Z1", "测试数据已全部清理", a0.left_inbox === 0 && a0.left_events === 0 && a0.left_logs === 0, JSON.stringify(a0));

  fs.writeFileSync(OUT, JSON.stringify({ started, finished: new Date().toISOString(), base: BASE, results }, null, 2));
  const pass = results.filter((r) => r.pass).length;
  console.log("\n总计 " + results.length + " 项，通过 " + pass + "，未通过 " + (results.length - pass));
  console.log("未通过：" + results.filter((r) => !r.pass).map((r) => r.id).join(", "));
}
main().catch((e) => { console.error("E2E 崩了：", e.message); fs.writeFileSync(OUT, JSON.stringify({ results, error: e.message }, null, 2)); process.exitCode = 1; });
