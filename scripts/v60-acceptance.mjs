// LifeOS V6 · 生产真实验收（不是本机模拟）
//
// 两段：
//   A 段：直接打已部署的生产 Worker（lifeos-mvp.wanglei-lifeos.workers.dev），
//       用本机保存的手机访问密钥（只读，绝不打印、绝不写进结果文件）。
//   B 段：本机起一个 --remote 预览进程（读写同一份生产 D1/KV），用一次性 static write token
//       跑统一写入口的完整语义：新建、幂等、错误版本并发、字段冲突、版本历史、回滚、
//       逻辑删除、永久删除拒绝、缓存失效、派生标记、MCP 通道、AI 通道。
//       为什么用 --remote 而不是生产密钥：给 Qoder/WorkBuddy 签发正式凭证会产生可用密钥，
//       需要本人确认（见报告 B7）。生产侧的鉴权本身用"A 段 authority 写入必须 401"来证明。
//
// 用法：node scripts/v60-acceptance.mjs          # 只跑 A 段（生产只读 + 一条测试记录）
//       node scripts/v60-acceptance.mjs --write  # 再加 B 段（会真的写生产库，测试记录随后逻辑删除）
import fs from "node:fs";
import { spawn } from "node:child_process";

const PROD = "https://lifeos-mvp.wanglei-lifeos.workers.dev";
const CWD = "C:/Users/13071/Documents/LifeOS-Cloud";
const DEV = CWD + "/node_modules/wrangler/bin/wrangler.js";
const LOCAL = "http://127.0.0.1:8801";
const DIAG = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag";
const OUT = DIAG + "/v60-acceptance.json";
const DO_WRITE = process.argv.includes("--write");
const results = [];
function rec(channel, name, pass, evidence) {
  results.push({ channel, name, pass: !!pass, evidence: String(evidence == null ? "" : evidence).slice(0, 500) });
  console.log((pass ? "  ✓ " : "  ✗ ") + "[" + channel + "] " + name + "　" + String(evidence || "").slice(0, 160));
}

// 手机访问密钥：只从本机安全文件读，不打印、不写进结果
function mobileKey() {
  const p = "C:/Users/13071/.lifeos/mobile_access_key.txt";
  if (!fs.existsSync(p)) throw new Error("本机没有手机访问密钥：" + p);
  return fs.readFileSync(p, "utf8").trim();
}
async function call(base, pathname, opts) {
  opts = opts || {};
  const headers = Object.assign({}, opts.headers || {});
  if (opts.token) headers.authorization = "Bearer " + opts.token;
  if (opts.body && !headers["content-type"]) headers["content-type"] = "application/json";
  const r = await fetch(base + pathname, { method: opts.method || (opts.body ? "POST" : "GET"), headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const t = await r.text();
  let data = null; try { data = JSON.parse(t); } catch { data = { raw: t.slice(0, 200) }; }
  return { status: r.status, data };
}

async function phaseA() {
  const key = mobileKey();
  console.log("\n== A 段：生产 Worker 直连（" + PROD + "）==");

  const health = await call(PROD, "/health");
  rec("REST", "生产 /health 可读", health.status === 200 && health.data.status === "ok",
    "version=" + health.data.version + " d1=" + (health.data.stores || {}).d1 + " kv=" + (health.data.stores || {}).kv);

  const noauth = await call(PROD, "/api/authority/manifest");
  rec("REST", "无凭证读权威清单被拒", noauth.status === 401, "HTTP " + noauth.status + " " + JSON.stringify(noauth.data).slice(0, 80));

  const mobileWriteAuthority = await call(PROD, "/api/authority/upsert", {
    token: key, method: "POST", body: { entity: "event", id: "EVT-SEC-PROBE", operation_id: "sec-probe-1", fields: { title: "越权探针" } }
  });
  rec("权限", "手机密钥不能走统一写入口", mobileWriteAuthority.status === 401 || mobileWriteAuthority.status === 403,
    "HTTP " + mobileWriteAuthority.status + " " + JSON.stringify(mobileWriteAuthority.data).slice(0, 100));

  const man = await call(PROD, "/m/api/manual", { token: key });
  rec("REST", "App 手册可读", man.status === 200 && (man.data.chapters || []).length >= 8,
    "版本 " + man.data.version + "，更新 " + man.data.updated + "，" + (man.data.chapters || []).length + " 章，指纹 " + String(man.data.source_sha256).slice(0, 12));
  const ch8 = await call(PROD, "/m/api/manual?chapter=ch7", { token: key });
  rec("REST", "手册按章读取", ch8.status === 200 && /故障|现象/.test(String(ch8.data.body || "")), "第 8 章字数 " + String(ch8.data.body || "").length);
  const badCh = await call(PROD, "/m/api/manual?chapter=nope", { token: key });
  rec("REST", "不存在的章节如实报错", badCh.status === 404, "HTTP " + badCh.status);

  const mom = await call(PROD, "/m/api/archive/person?id=PER-0001", { token: key });
  const dad = await call(PROD, "/m/api/archive/person?id=PER-0002", { token: key });
  const mv = JSON.stringify(mom.data), dv = JSON.stringify(dad.data);
  rec("数据", "母亲=张莉（字段与展示一致）", /张莉/.test(mv) && /母亲|mother/i.test(mv), "HTTP " + mom.status + " " + mv.slice(0, 140));
  rec("数据", "父亲=王天云（字段与展示一致）", /王天云/.test(dv), "HTTP " + dad.status + " " + dv.slice(0, 140));

  const layers = await call(PROD, "/m/api/archive/layers", { token: key });
  rec("档案库", "四层结构与计数", (layers.data.layers || []).length >= 4,
    (layers.data.layers || []).map((l) => l.key + ":" + (l.count != null ? l.count : l.total)).join(" "));

  const rawList = await call(PROD, "/m/api/archive/documents?layer=raw&limit=5", { token: key });
  rec("档案库", "原始资料列表可读", rawList.status === 200 && Array.isArray(rawList.data.items) && rawList.data.items.length > 0,
    "layer=" + rawList.data.layer + " items=" + (rawList.data.items || []).length + " 首条 " +
    String(((rawList.data.items || [])[0] || {}).title || "").slice(0, 40));
  const assetList = await call(PROD, "/m/api/archive/documents?layer=assets&limit=5", { token: key });
  const firstAsset = (assetList.data.items || [])[0] || {};
  rec("诚实标注", "只有索引的条目被如实标为无正文", assetList.status === 200 && assetList.data.items.length > 0 && Number(firstAsset.body_included) === 0,
    "首条 body_included=" + firstAsset.body_included + " 说明 " + String(firstAsset.review_note || firstAsset.note || "").slice(0, 60));

  const search = await call(PROD, "/m/api/archive/search-all?q=" + encodeURIComponent("微信支付"), { token: key });
  const groups = search.data.groups || {};
  rec("搜索", "全局搜索返回分组", search.status === 200 && Object.keys(groups).length >= 3,
    "键：" + Object.keys(groups).join("/") + " 总数 " + search.data.total);

  const note = "〔V6 生产验收·测试记录〕这是自动化验收写入的一条原话，用于证明" +
    "『记录后立刻保存、不需确认』与幂等；验收完成后可在待确认里删除。编号 " + Date.now();
  const inbox1 = await call(PROD, "/m/api/inbox", { token: key, method: "POST", body: { content: note, created_at: new Date().toISOString(), source_platform: "v6-acceptance" } });
  const inbox2 = await call(PROD, "/m/api/inbox", { token: key, method: "POST", body: { content: note, created_at: new Date().toISOString(), source_platform: "v6-acceptance" } });
  rec("记录", "原话立即保存且不需要确认", !!inbox1.data.inbox_id,
    "HTTP " + inbox1.status + " inbox_id=" + inbox1.data.inbox_id + " 状态：" + (inbox1.data.raw_state_label || ""));
  rec("记录", "同内容重复提交不重复建档", !!inbox2.data.duplicate, "duplicate=" + inbox2.data.duplicate + " 仍返回编号 " + inbox2.data.inbox_id);

  const t0 = Date.now();
  const ask = await call(PROD, "/m/api/assistant/chat", { token: key, method: "POST", body: { question: "我母亲叫什么名字？", mode: "light" } });
  const ansText = JSON.stringify(ask.data).slice(0, 400);
  rec("AI", "轻量模式真实回答且带依据", ask.status === 200 && /张莉/.test(ansText),
    (Date.now() - t0) + "ms " + ansText.slice(0, 180));

  const checks = await call(PROD, "/m/api/system/checks", { token: key });
  rec("健康", "系统自检只报告不修改", checks.status === 200 && (checks.data.checks || []).length >= 6,
    "检查项 " + (checks.data.checks || []).length + "，摘要 " + String(checks.data.summary || "").slice(0, 60));
}

async function phaseB() {
  console.log("\n== B 段：统一写入口语义（--remote 打生产库）==");
  const devTokRaw = fs.readFileSync(CWD + "/.dev.vars", "utf8").split("\n").find((l) => l.startsWith("AUTH_TOKENS=")) || "";
  const raw = devTokRaw.slice("AUTH_TOKENS=".length).trim();
  let arr = null; try { arr = JSON.parse(raw); } catch { arr = JSON.parse(JSON.parse(raw)); }
  const token = (arr.find((x) => x.role === "write" && x.token) || {}).token;
  if (!token) throw new Error("本机静态表没有 write 角色 token");

  const child = spawn(process.execPath, [DEV, "dev", "--config", "wrangler.production.jsonc", "--remote", "--port", "8801",
    "--var", "ENVIRONMENT:local-verify", "--var", "AUTH_MODE:static",
    "--var", "AI_API_BASE:none", "--var", "AI_DAILY_BUDGET_CNY:0", "--var", "AI_MONTHLY_BUDGET_CNY:0"],
    { cwd: CWD, stdio: ["ignore", "pipe", "pipe"] });
  fs.writeFileSync(DIAG + "/v60-verify-dev.log", "");
  child.stdout.on("data", (d) => fs.appendFileSync(DIAG + "/v60-verify-dev.log", d));
  child.stderr.on("data", (d) => fs.appendFileSync(DIAG + "/v60-verify-dev.log", d));
  const ready = await (async () => {
    for (let i = 0; i < 80; i++) {
      try { const r = await fetch(LOCAL + "/health"); if (r.ok) return true; } catch { /* 等 */ }
      await new Promise((r) => setTimeout(r, 1500));
    }
    return false;
  })();
  if (!ready) { try { child.kill("SIGTERM"); } catch { } throw new Error("预览进程没起来，见 diag/v60-verify-dev.log"); }

  try {
    const stamp = Date.now();
    const id = "EVT-V6-VERIFY-" + stamp;
    const op1 = "verify-" + stamp + "-1";
    const created = await call(LOCAL, "/api/authority/upsert", {
      token, method: "POST", body: { entity: "event", id, operation_id: op1, actor: "qoder", client: "Qoder",
        reason: "V6 生产验收：新建测试事件", fields: { title: "〔验收测试·可删〕统一写入口验证", date: "2026-11-02", date_precision: "day", status: "confirmed", source_ref: "EVD-1", is_current: 1 } }
    });
    rec("写入", "新建记录成功并留版本", created.data.ok === true && created.data.created === true,
      "HTTP " + created.status + " version=" + created.data.version + " content_hash=" + String(created.data.content_hash).slice(0, 12));

    const dup = await call(LOCAL, "/api/authority/upsert", {
      token, method: "POST", body: { entity: "event", id, operation_id: op1, fields: { title: "重复提交不该生效" } }
    });
    rec("写入", "同一 operation_id 重复提交只生效一次", dup.data.duplicate === true && dup.data.ok === true,
      "duplicate=" + dup.data.duplicate + " first_at=" + dup.data.first_at);

    const stale = await call(LOCAL, "/api/authority/upsert", {
      token, method: "POST", body: { entity: "event", id, operation_id: "verify-" + stamp + "-2", base_version: 99,
        fields: { title: "基于过期版本的修改" }, reason: "并发验证" }
    });
    rec("并发", "错误 base_version 被拒且不覆盖", stale.status === 409 && stale.data.code === "version_conflict",
      "HTTP " + stale.status + " server_version=" + stale.data.server_version);
    const afterConflict = await call(LOCAL, "/api/authority/versions?entity=event&id=" + encodeURIComponent(id), { token });
    rec("并发", "冲突两版都留档（没有静默覆盖）", (afterConflict.data.versions || []).length >= 2,
      "版本数 " + (afterConflict.data.versions || []).length + " kinds=" + (afterConflict.data.versions || []).map((v) => v.change_kind).join("/"));

    // 三方合并：先取服务端当前版本，再基于它改一个字段（日期没动，就不该被覆盖）
    const cur = await call(LOCAL, "/api/authority/versions?entity=event&id=" + encodeURIComponent(id), { token });
    const nowV = ((cur.data.versions || [])[0] || {}).version || created.data.version;
    const upd = await call(LOCAL, "/api/authority/upsert", {
      token, method: "POST", body: { entity: "event", id, operation_id: "verify-" + stamp + "-3", base_version: nowV,
        base: { title: "〔验收测试·可删〕统一写入口验证" }, fields: { title: "〔验收测试·可删〕改过的标题", notes: "三方合并只改我改过的字段" }, reason: "改标题" }
    });
    rec("并发", "三方合并只接受真正改过的字段", upd.data.ok === true && (upd.data.changed || []).includes("title") && !(upd.data.changed || []).includes("date"),
      "changed=" + (upd.data.changed || []).join(",") + "（base_version=" + nowV + "）");

    // 回滚：挑一个"内容真的存在"的历史快照（v1 是新建前的空行，回滚它没有意义，必须如实拒绝）
    const v1 = await call(LOCAL, "/api/authority/revert", {
      token, method: "POST", body: { entity: "event", id, to_version: 1, operation_id: "verify-" + stamp + "-4a", actor: "qoder", reason: "回滚到新建前的空行" }
    });
    rec("撤销", "回滚到空快照时如实失败，不假装成功", v1.status === 500 || v1.data.error === "snapshot_unusable" || v1.data.error === "version_not_found",
      "HTTP " + v1.status + " " + JSON.stringify(v1.data).slice(0, 120));
    const list2 = await call(LOCAL, "/api/authority/versions?entity=event&id=" + encodeURIComponent(id), { token });
    const usable = (list2.data.versions || []).map((v) => v.version).sort((a, b) => b - a)[0];
    const revert = await call(LOCAL, "/api/authority/revert", {
      token, method: "POST", body: { entity: "event", id, to_version: usable, operation_id: "verify-" + stamp + "-4b", actor: "qoder", reason: "回滚验证" }
    });
    rec("撤销", "回滚成为一次新写入", revert.data.ok === true && (revert.data.changed || []).length > 0,
      "reverted_to=" + revert.data.reverted_to + " changed=" + (revert.data.changed || []).join(",") + " " + String(revert.data.note || "").slice(0, 30));

    const perm = await call(LOCAL, "/api/authority/delete-mark", {
      token, method: "POST", body: { entity: "event", id, operation_id: "verify-" + stamp + "-5", permanent: true }
    });
    rec("删除", "永久删除不在接口提供", perm.status === 400 && perm.data.error === "permanent_delete_not_supported_here", JSON.stringify(perm.data).slice(0, 120));
    const soft = await call(LOCAL, "/api/authority/delete-mark", {
      token, method: "POST", body: { entity: "event", id, operation_id: "verify-" + stamp + "-6", actor: "qoder", reason: "验收结束，逻辑删除测试记录" }
    });
    rec("删除", "逻辑删除可回滚", soft.data.ok === true && soft.data.mode === "logical", String(soft.data.note || "").slice(0, 60));

    const man = await call(LOCAL, "/api/authority/manifest", { token });
    const ent = (man.data.entities || {}).event || {};
    rec("对账", "权威清单可读", man.data.ok === true && ent.live > 0,
      "事件 live=" + ent.live + " 版本写入 " + ent.versions_written + "；缓存待重建 " + man.data.cache_rebuild_pending);
    const doc = (man.data.entities || {}).document || {};
    rec("对账", "迁移后文档计数", doc.live > 1900, "文档 live=" + doc.live + "（迁移前 405）");

    const ch = await call(LOCAL, "/api/authority/changes?since=2026-11-01T00:00:00Z&limit=5", { token });
    rec("同步", "增量变更与游标可读", ch.data.ok === true && ch.data.count > 0 && !!ch.data.next_cursor,
      "count=" + ch.data.count + " 游标 " + ch.data.next_cursor);
    const ch2 = await call(LOCAL, "/api/authority/changes?since=2026-11-01T00:00:00Z&limit=5", { token });
    rec("同步", "重复拉同一游标返回同一批（只读幂等）", ch2.data.count === ch.data.count, "两次都 " + ch2.data.count + " 条");

    const tasks = await call(LOCAL, "/api/authority/cache-tasks?limit=5", { token });
    rec("缓存", "写入后缓存失效任务有记录", (tasks.data.tasks || []).length > 0,
      "任务 " + (tasks.data.tasks || []).length + " 条，首条状态 " + ((tasks.data.tasks || [])[0] || {}).status);

    // KV 直接读被 scope 限制（key_out_of_scope），因此改用权威清单里列出的 KV 键名验证：
    // 文档写入的派生键是 ai:context，写完必须从 KV 消失（由 cron/自检重建），不能留着旧值。
    const man2 = await call(LOCAL, "/api/authority/manifest", { token });
    const kvKeys = (man2.data.caches || {}).keys || [];
    rec("缓存", "派生缓存 ai:context 已随写入作废", kvKeys.indexOf("ai:context") < 0,
      "KV 现有 " + ((man2.data.caches || {}).kv_keys) + " 个键，含 ai:context=" + (kvKeys.indexOf("ai:context") >= 0) + "；待重建 " + man2.data.cache_rebuild_pending);

    const mcpList = await call(LOCAL, "/mcp", { token, method: "POST", body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
    const names = ((mcpList.data.result || {}).tools || []).map((t) => t.name);
    rec("MCP", "MCP 工具清单含统一写入工具", names.indexOf("lifeos_upsert") >= 0,
      "工具 " + names.length + " 个：" + names.slice(0, 8).join(","));
    const mcpWrite = await call(LOCAL, "/mcp", {
      token, method: "POST", body: { jsonrpc: "2.0", id: 2, method: "tools/call",
        params: { name: "lifeos_upsert", arguments: { entity: "event", id: "EVT-V6-MCP-" + stamp, operation_id: "mcp-" + stamp,
          actor: "mcp", client: "mcp", reason: "V6 验收：MCP 通道写入",
          fields: { title: "〔验收测试·可删〕MCP 通道写入", date: "2026-11-02", date_precision: "day", status: "confirmed" } } } }
    });
    const mcpText = (((mcpWrite.data.result || {}).content || [{}])[0].text || "");
    rec("MCP", "MCP 通道写入走同一套版本与幂等", /"ok":\s*true/.test(mcpText) && /"version":\s*1/.test(mcpText),
      "HTTP " + mcpWrite.status + " " + mcpText.replace(/\s+/g, " ").slice(0, 190));
    const mcpDup = await call(LOCAL, "/mcp", {
      token, method: "POST", body: { jsonrpc: "2.0", id: 3, method: "tools/call",
        params: { name: "lifeos_upsert", arguments: { entity: "event", id: "EVT-V6-MCP-" + stamp, operation_id: "mcp-" + stamp,
          actor: "mcp", client: "mcp", fields: { title: "重复提交不该生效" } } } }
    });
    const mcpDupText = (((mcpDup.data.result || {}).content || [{}])[0].text || "");
    rec("MCP", "MCP 通道同样幂等", /"duplicate":\s*true/.test(mcpDupText), mcpDupText.replace(/\s+/g, " ").slice(0, 160));
    const mcpSoft = await call(LOCAL, "/mcp", {
      token, method: "POST", body: { jsonrpc: "2.0", id: 4, method: "tools/call",
        params: { name: "lifeos_upsert", arguments: { entity: "event", id: "EVT-V6-MCP-" + stamp, operation_id: "mcp-del-" + stamp,
          actor: "mcp", client: "mcp", fields: { status: "superseded", is_current: 0 }, reason: "验收结束：标记不再当前有效" } } }
    });
    const mcpSoftText = (((mcpSoft.data.result || {}).content || [{}])[0].text || "");
    rec("MCP", "MCP 通道可收尾（改状态而不是删数据）", /"ok":\s*true/.test(mcpSoftText), mcpSoftText.replace(/\s+/g, " ").slice(0, 150));

    const dry = await call(LOCAL, "/api/authority/upsert", {
      token, method: "POST", body: { entity: "event", id: "EVT-V6-DRY-" + stamp, operation_id: "dry-" + stamp, dry_run: true, fields: { title: "只看不写" } }
    });
    rec("写入", "dry_run 只报告不改库", dry.data.dry_run === true, "would_change=" + JSON.stringify(dry.data.would_change));
  } finally {
    try { child.kill("SIGTERM"); } catch { }
  }
}

const t0 = Date.now();
try { await phaseA(); } catch (e) { rec("REST", "A 段异常", false, String(e.message || e)); }
if (DO_WRITE) { try { await phaseB(); } catch (e) { rec("写入", "B 段异常", false, String(e.message || e)); } }
const passed = results.filter((r) => r.pass).length;
const report = { ran_at: new Date().toISOString(), base: PROD, write_phase: DO_WRITE, ms: Date.now() - t0, passed, failed: results.length - passed, results };
fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
console.log("\n验收：" + passed + " 项通过 / " + (results.length - passed) + " 项失败，耗时 " + ((Date.now() - t0) / 1000).toFixed(1) + "s → " + OUT);
if (!DO_WRITE) console.log("（未跑 B 段：加 --write 才会真的写生产库验证写入语义）");
if (results.length - passed) process.exitCode = 1;
