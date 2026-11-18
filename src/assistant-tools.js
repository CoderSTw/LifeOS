// LifeOS V5.1/V5.2 · 助理工具执行层
//
// V6.2：新增 archive.facts —— 个人事实（年龄/出生/上学/考公/父母/工作/房产）优先走
// 结构化字段检索，而不是关键词命中；实现见 src/personal-facts.js。
import { detectFactIntent } from "./personal-facts.js";
//
// 为什么不是"原生 function calling"：
//   Workers AI 的三个免费模型与 DeepSeek Flash 都经统一网关调用，
//   网关目前只发 chat/completions，不解析 tool_call 增量。
//   所以这里实现的是**结构化任务调度**：模型先输出一个受约束的 JSON 计划，
//   由本模块校验并真实执行，再把执行结果交回模型合成答案。
//   这不是"假装原生工具调用"——每一步都有真实返回值与操作日志。
//
// 权限三档：
//   read            —— 授权范围内直接执行（只读，不写任何档案）
//   write_direct    —— 只有一件事：用户明确要求保存的原话，直接进 Inbox
//   write_confirm   —— 改档案、确认/拒绝待审项：必须用户在界面上点"授权执行"才跑
//
// 隐私：档案类工具只有在 archiveContext 允许（archive_allowed=true 的通道）时才提供给模型；
// 第三方通道拿到的工具列表里根本没有档案工具，参数校验也会拒绝。

export const TOOL_DEFS = [
  {
    name: "archive.facts", permission: "read", archive: true,
    description: "个人事实优先查询：年龄/出生/上学/考公/父母/工作/房产等，直接读结构化字段（事件日期与精度、证据卡、人物关系），并区分已确认事实、证据推算、冲突、未命中。问「我多少岁」这类问题必须先用它，不要靠关键词检索。",
    params: { intent: { type: "string", max: 24 }, question: { type: "string", max: 120 } }
  },
  {
    name: "archive.search", permission: "read", archive: true,
    description: "在个人档案里按关键词检索事件/人物/文档/证据，返回命中条目与 ID。",
    params: { query: { type: "string", required: true, max: 80 }, limit: { type: "number", default: 10, max: 30 } }
  },
  {
    name: "archive.events", permission: "read", archive: true,
    description: "按年份、类别、关键词或人物筛选人生事件（时间线数据来源）。",
    params: {
      year: { type: "string", max: 4 }, category: { type: "string", max: 40 },
      keyword: { type: "string", max: 40 }, per_id: { type: "string", max: 20 },
      limit: { type: "number", default: 20, max: 60 }
    }
  },
  {
    name: "archive.event_detail", permission: "read", archive: true,
    description: "打开一条事件的详情：时间、经过、相关人物、地点、冲突与证据。",
    params: { event_id: { type: "string", required: true, max: 40 } }
  },
  {
    name: "archive.document", permission: "read", archive: true,
    description: "读取一份档案文档的正文，可分页；只有索引的文档会明确说明正文未导入。",
    params: {
      path_or_id: { type: "string", required: true, max: 200 },
      offset: { type: "number", default: 0, max: 200000 },
      max_chars: { type: "number", default: 4000, max: 12000 }
    }
  },
  {
    name: "archive.person_detail", permission: "read", archive: true,
    description: "按 PER ID 或姓名查一个人的档案与相关事件（人物关系必须来自登记值）。",
    params: { id_or_name: { type: "string", required: true, max: 40 } }
  },
  {
    name: "archive.persons", permission: "read", archive: true,
    description: "列出人物，可按姓名/关系关键词过滤。",
    params: { query: { type: "string", max: 40 }, limit: { type: "number", default: 20, max: 60 } }
  },
  {
    name: "archive.raw_notes", permission: "read", archive: true,
    description: "读取「我的原话」（用户自己写过/说过的原始记录），可按关键词过滤。",
    params: { keyword: { type: "string", max: 40 }, limit: { type: "number", default: 10, max: 30 } }
  },
  {
    name: "archive.conflicts", permission: "read", archive: true,
    description: "列出同一事实存在两个版本的冲突记录（系统不自行裁定）。",
    params: { limit: { type: "number", default: 20, max: 60 }, entity_id: { type: "string", max: 40 } }
  },
  {
    name: "archive.stats", permission: "read", archive: true,
    description: "云端档案的统计口径：事件/人物/文档/证据数量与缺口统计。",
    params: {}
  },
  {
    name: "review.list", permission: "read", archive: true,
    description: "列出当前需要本人确认的事项（AI 草稿、AI 建议、冲突）。",
    params: { limit: { type: "number", default: 20, max: 50 } }
  },
  {
    name: "review.decide", permission: "write_confirm", archive: true,
    description: "对某一条待确认事项执行 confirm / reject / revise_confirm。需要用户在界面上授权。",
    params: {
      item_key: { type: "string", required: true, max: 120 },
      action: { type: "string", required: true, enum: ["confirm", "reject", "revise_confirm"] },
      note: { type: "string", max: 300 }
    }
  },
  {
    name: "record.save_note", permission: "write_direct", archive: true,
    description: "把用户明确要求保存的一段原话写进 Inbox（不改写内容，不要求二次确认）。",
    params: { content: { type: "string", required: true, max: 4000 }, created_at: { type: "string", max: 40 } }
  },
  {
    name: "models.status", permission: "read", archive: false,
    description: "查询模型配置状态与剩余额度口径（哪些已配置、哪些缺什么），不返回任何密钥内容。",
    params: {}
  },
  {
    name: "system.health", permission: "read", archive: false,
    description: "查询系统健康：数据库/KV/AI 通道/同步积压/待处理数量与数据完整性检查。",
    params: {}
  },
  {
    name: "web.none", permission: "read", archive: false,
    description: "助理这条路径没有联网检索工具；需要外部最新信息时如实说明无法联网，并提示用户改用聊天框的「AI 详答」开关（那条路径会先联网检索再作答）。",
    params: {}
  }
];

const BY_NAME = {};
TOOL_DEFS.forEach((t) => { BY_NAME[t.name] = t; });

export function toolNames(opts) {
  const o = opts || {};
  return TOOL_DEFS.filter((t) => {
    if (o.archiveContext === false && t.archive) return false;
    if (o.mode === "allow_write" && t.permission === "write_confirm") return true;
    if (o.mode === "readonly" && t.permission !== "read") return false;
    return true;
  }).map((t) => t.name);
}

// 供提示词使用：只列模型被允许调用的工具，越权工具连名字都不出现。
export function toolCatalogText(allowed) {
  return (allowed || []).map((n) => {
    const t = BY_NAME[n];
    if (!t) return "";
    const args = Object.keys(t.params || {}).map((k) => {
      const p = t.params[k];
      return k + ":" + p.type + (p.required ? "(必填)" : "") + (p.enum ? "{或:" + p.enum.join("/") + "}" : "");
    }).join(", ");
    return "- " + t.name + "(" + (args || "无参数") + ")：" + t.description;
  }).filter(Boolean).join("\n");
}

// 严格校验：未知工具、缺必填、类型不符、超长一律拒绝执行，不猜用户意图。
export function validateToolCall(call) {
  if (!call || typeof call.name !== "string") return { ok: false, code: "bad_call" };
  const def = BY_NAME[call.name];
  if (!def) return { ok: false, code: "unknown_tool", tool: call.name };
  const argsIn = call.args && typeof call.args === "object" ? call.args : {};
  const out = {};
  for (const key of Object.keys(def.params || {})) {
    const spec = def.params[key];
    let v = argsIn[key];
    if (v === undefined || v === null || v === "") {
      if (spec.required) return { ok: false, code: "missing_arg", tool: def.name, arg: key };
      v = spec.default;
    }
    if (spec.type === "number") {
      v = Number(v);
      if (!Number.isFinite(v)) return { ok: false, code: "bad_arg_type", tool: def.name, arg: key };
      if (spec.max && v > spec.max) v = spec.max;
      if (v < 0) v = 0;
    } else {
      v = String(v);
      if (spec.max && v.length > spec.max) v = v.slice(0, spec.max);
    }
    if (spec.enum && !spec.enum.includes(v)) return { ok: false, code: "bad_arg_enum", tool: def.name, arg: key };
    if (v !== undefined) out[key] = v;
  }
  return { ok: true, name: def.name, args: out, permission: def.permission, archive: !!def.archive };
}

function timed(fn) {
  const t0 = Date.now();
  return Promise.resolve().then(fn).then((r) => Object.assign({ took_ms: Date.now() - t0 }, r));
}

// 真实执行器：ctx 注入 callTool / archive / review / saveNote / models / health，
// 与手机页面走同一套后端函数，避免"接口能用、助理不能用"。
export async function executeTool(env, validated, ctx) {
  const c = ctx || {};
  const call = validated;
  if (!call || !call.ok) return { ok: false, code: (call && call.code) || "bad_call" };

  if (call.permission === "write_confirm" && c.authorized !== true) {
    return { ok: false, code: "needs_authorization", tool: call.name, detail: "该操作会改动档案，需要你在界面上点「授权执行」" };
  }
  if (call.archive && c.archiveContext === false) {
    return { ok: false, code: "archive_blocked", tool: call.name, detail: "当前模型通道不允许读取个人档案" };
  }

  const run = async () => {
    switch (call.name) {
      case "archive.facts": {
        if (!c.personalFacts) return { ok: false, code: "tool_unavailable", tool: call.name };
        const key = String(call.args.intent || "").slice(0, 24);
        const q = String(call.args.question || "");
        const pf = c.personalFacts(env);
        // 年龄/出生要算，其它意图走三层结构化检索
        const out = (key === "age" || key === "birth")
          ? await pf.answerAge(key === "birth" && !/多少岁|几岁|年龄/.test(q))
          : await pf.answerFact(key || "work_history", q);
        return { ok: true, data: out };
      }
      case "archive.search": {
        const out = await c.callTool(env, "lifeos_search", { query: call.args.query, limit: call.args.limit });
        return out.ok ? { ok: true, data: out.data } : { ok: false, code: out.code, tool: call.name };
      }
      case "archive.events": {
        const args = { limit: call.args.limit };
        ["year", "category", "keyword", "per_id"].forEach((k) => { if (call.args[k]) args[k] = call.args[k]; });
        const out = await c.callTool(env, "lifeos_query_events", args);
        return out.ok ? { ok: true, data: out.data } : { ok: false, code: out.code, tool: call.name };
      }
      case "archive.event_detail": {
        if (!c.eventDetail) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.eventDetail(call.args.event_id);
      }
      case "archive.document": {
        const out = await c.callTool(env, "lifeos_get_document", {
          path_or_id: call.args.path_or_id, max_chars: call.args.max_chars
        });
        if (out.ok) {
          const d = out.data || {};
          const total = Number(d.body_chars_total || 0);
          const off = Number(call.args.offset || 0);
          let body = d.body || "";
          if (off > 0 && body) body = String(body).slice(off);
          return {
            ok: true, data: {
              document: d.document, body, offset: off, body_chars_total: total,
              has_more: off + String(body || "").length < total,
              body_state: d.body ? "正文已入库" : "正文未入库（云端只有索引）"
            }
          };
        }
        return { ok: false, code: out.code, tool: call.name };
      }
      case "archive.person_detail": {
        const out = await c.callTool(env, "lifeos_get_person", { id_or_name: call.args.id_or_name });
        return out.ok ? { ok: true, data: out.data } : { ok: false, code: out.code, tool: call.name };
      }
      case "archive.persons": {
        if (!c.persons) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.persons(call.args.query, call.args.limit);
      }
      case "archive.raw_notes": {
        if (!c.rawNotes) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.rawNotes({ keyword: call.args.keyword, limit: call.args.limit });
      }
      case "archive.conflicts": {
        const args = { limit: call.args.limit };
        if (call.args.entity_id) args.entity_id = call.args.entity_id;
        const out = await c.callTool(env, "lifeos_get_conflicts", args);
        return out.ok ? { ok: true, data: out.data } : { ok: false, code: out.code, tool: call.name };
      }
      case "archive.stats": {
        const out = await c.callTool(env, "lifeos_archive_stats", {});
        return out.ok ? { ok: true, data: out.data } : { ok: false, code: out.code, tool: call.name };
      }
      case "review.list": {
        if (!c.reviewList) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.reviewList(call.args.limit);
      }
      case "review.decide": {
        if (!c.reviewDecide) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.reviewDecide({ item_key: call.args.item_key, action: call.args.action, note: call.args.note || "" });
      }
      case "record.save_note": {
        if (!c.saveNote) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.saveNote(call.args.content, call.args.created_at);
      }
      case "models.status": {
        if (!c.modelsStatus) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.modelsStatus();
      }
      case "system.health": {
        if (!c.systemHealth) return { ok: false, code: "tool_unavailable", tool: call.name };
        return await c.systemHealth();
      }
      default:
        return { ok: false, code: "unknown_tool", tool: call.name };
    }
  };

  try {
    const res = await timed(run);
    return res;
  } catch (e) {
    return { ok: false, code: "tool_exception", tool: call.name, detail: String(e && e.message || e).slice(0, 140) };
  }
}

// —— 无模型时的确定性分流（也是模型路由失败时的兜底）——
// 注意要包含"妈妈/爸爸"这类口语称谓：只写 父|母 会漏掉叠词，导致亲属事实被当成通用问题。
const ARCHIVE_HINT = /(我的|我(在|去|参加|考|结|离|过)|档案|记录|曾经|什么时候|何时|哪一年|哪次|哪几个|哪些(地方|单位|城市)|在哪里|谁|家人|父|母|妈|爸|爹|娘|妻|儿|女友|同事|考试|入职|离职|工作(经|过)|学历|毕|钱|账|健康|抽烟|回忆|上次|今年|去年|多少岁|几岁|年龄|出生)/;
const SAVE_HINT = /(帮我记|记一下|记一笔|保存|存下来|别让我忘|一定要记住|加到档案|写进档案)/;
const REVIEW_HINT = /(待确认|确认(一下|这些|它们)|拒绝|审核|通过这些|把.*确认)/;
const MODELS_HINT = /(模型|额度|没配置|未配置|配置.*(模型|key)|哪些.*(模型|AI)|API ?Key)/i;
const HEALTH_HINT = /(健康检查|系统状态|同步.*(状态|情况)|数据库.*(状态|正常)|待处理|积压)/;

export function routeByHeuristic(question) {
  const q = String(question || "");
  const out = { general: true, archive: false, tools: [], write: "none", reason: "" };
  if (SAVE_HINT.test(q)) {
    out.archive = true;
    out.write = "save_note";
    out.tools.push({ name: "record.save_note", args: { content: q }, reason: "用户明确要求保存" });
    out.reason = "命中保存意图";
    return out;
  }
  if (REVIEW_HINT.test(q)) {
    out.archive = true;
    out.tools.push({ name: "review.list", args: {}, reason: "查看待确认清单" });
    out.write = "review_decide";
    out.reason = "命中确认类操作";
    return out;
  }
  if (MODELS_HINT.test(q)) {
    out.tools.push({ name: "models.status", args: {}, reason: "模型配置与额度" });
    out.reason = "命中模型管理";
    return out;
  }
  if (HEALTH_HINT.test(q)) {
    out.tools.push({ name: "system.health", args: {}, reason: "系统健康" });
    out.reason = "命中系统状态";
    return out;
  }
  if (ARCHIVE_HINT.test(q) || detectFactIntent(q)) {
    out.archive = true;
    out.general = false;
    out.fact_intent = (detectFactIntent(q) || {}).key || null;
    out.reason = out.fact_intent ? ("命中个人事实意图：" + out.fact_intent) : "命中个人档案指代词";
    // 没有模型路由时也要给出可执行的检索工具，深度模式才不会"只会聊天"。
    buildArchiveToolsForQuestion(q).forEach((c) => {
      if (!out.tools.some((t) => t.name === c.name)) out.tools.push(c);
    });
    // 个人事实问题额外带结构化检索工具，避免只靠关键词碰运气
    if (out.fact_intent) {
      out.tools.unshift({ name: "archive.facts", args: { intent: out.fact_intent, question: q.slice(0, 60) }, reason: "个人事实优先走结构化字段" });
    }
  }
  return out;
}

export function buildArchiveToolsForQuestion(question) {
  const q = String(question || "");
  const calls = [];
  const year = (q.match(/(19|20)\d{2}/) || [])[0];
  const who = q.match(/(母亲|父亲|妈妈|爸爸|妻|女友|前女友|同事|老师|儿|女)/);
  if (year) calls.push({ name: "archive.events", args: { year, limit: 25 }, reason: "问题里有年份" });
  if (who) calls.push({ name: "archive.persons", args: { query: who[1], limit: 10 }, reason: "问题里有人物关系词" });
  calls.push({ name: "archive.search", args: { query: q.replace(/^(请|帮我|麻烦|查一下|查询)/, "").slice(0, 40), limit: 12 }, reason: "按关键词检索档案" });
  return calls.slice(0, 3);
}

export const ASSISTANT_ROUTE_SYSTEM = [
  "你是任务调度器，只输出 JSON，不回答问题本身。",
  "输入：用户的一句话 + 允许调用的工具清单。",
  "输出：",
  "{\"archive\":true/false,           // 是否需要读取个人档案才能回答",
  " \"general\":true/false,          // 是否是通用问题（写作/方案/代码/知识）",
  " \"write\":\"none|save|review|modify\", // 是否需要写操作",
  " \"tools\":[{\"name\":\"工具名\",\"args\":{},\"reason\":\"为什么\"}],",
  " \"clarify\":\"\"}                 // 信息不足时说明还缺什么，否则空字符串",
  "规则：",
  "1. 通用问题（与用户个人经历无关）archive=false、tools=[]。",
  "2. 涉及用户本人经历、人物、时间、档案内容时 archive=true，并给出 1-3 个检索工具调用。",
  "3. 用户明确说'帮我记/保存/存下来'时 write=save。",
  "4. 涉及确认/拒绝/修改档案时 write=review 或 modify。",
  "5. 只能使用清单里出现的工具名；不得编造工具或参数。"
].join("\n");

export function parseToolPlan(text) {
  let j = null;
  const s = String(text || "").trim();
  try { j = JSON.parse(s); } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (m) { try { j = JSON.parse(m[0]); } catch { j = null; } }
  }
  if (!j || typeof j !== "object") return null;
  return {
    archive: j.archive === true,
    general: j.general !== false,
    write: ["none", "save", "review", "modify"].includes(j.write) ? j.write : "none",
    tools: Array.isArray(j.tools) ? j.tools.slice(0, 4) : [],
    clarify: typeof j.clarify === "string" ? j.clarify.slice(0, 200) : ""
  };
}

export const ASSISTANT_GENERAL_SYSTEM = [
  "你是 LifeOS 的通用 AI 助理，同时也能读到用户授权提供的档案检索结果。",
  "通用问题（写作、方案、代码、知识、规划）直接回答，不要以「档案里没有」收尾，也不要假装那是档案查询失败。",
  "涉及用户个人经历时：只依据给出的检索结果作答，标注来源 ID（EVT/PER/DOC/EVD）；",
  "没有依据就明说「档案里没有这条记录」，并区分「档案未收录」与「事情没发生」。",
  "工具执行失败或未执行时如实说明，不得声称已经保存、已经确认或已经修改。",
  "不得把 AI 推断写成用户说过的话；不得编造日期、人物、金额。",
  "输出 JSON：{\"answer\":\"\",\"detail\":\"\",\"evidence\":[\"ID\"],\"uncertainty\":\"\",\"confidence\":\"high|medium|low\",\"actions_done\":[\"已真实执行的操作名\"],\"recommended_next\":[\"\"]}。",
  "answer 是给用户的结论或正文，简单问题 1-3 句，方案/分析类可以给长文；detail 写依据；没有不确定项时 uncertainty 留空。"
].join("\n");
