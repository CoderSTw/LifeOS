// ============================================================
// 外部信息简报（InstaBox 抓取端推送）
// 2026-11-19 新增。设计对齐《云端统一接入规范》与《AI Agent 权限与操作规范》：
//  · 存储：KV（digest:<day>:<source>），带 TTL 自动过期。
//    刻意不进 D1 —— 简报是外部暂态信息，不是档案事实，不需要 migration 授权；
//    将来若要把某条简报"转正"为档案资料，再走 D1 + migration + 授权流程。
//  · 鉴权：/api/digest/* 复用 /api/* 统一 Bearer + D1 凭证鉴权（guard 在上游已执行），
//    POST 需 write 角色、GET 需 read 角色，无独立后门；每次访问自动落 test_auth_log。
//    凭证建议：client_id=instabox-digest, role=write（由 Owner 用 admin 凭证创建）。
//  · 幂等：按 item.id 合并去重，重复推送不产生重复条目，可放心重跑。
//  · Cron 唤醒：北京 08:00 / 13:00 / 19:00 GET 一次 DIGEST_URL（InstaBox 公网端口
//    /run 地址，URL 自带 token，与 /health/ingest 的"URL 自带私有令牌"同一模式），
//    平台自动唤醒暂停中的机器执行抓取，抓完推送回 /api/digest/push。
//  · 手机视图：GET /m/digest?key=<访问密钥>，密钥与 /m/api 同一把
//    （SHA-256 比对 MOBILE_ACCESS_KEY_SHA256），书签即可访问，无需请求头。
// ============================================================

const DIGEST_DAY_TTL = 120 * 86400;       // 简报 KV 保留 120 天，到点自动清理
const DIGEST_PUSH_MAX = 100;              // 单次推送最多条数
const DIGEST_ITEMS_PER_DAY_MAX = 300;     // 单源单日最多保留条数（防异常刷爆）
const DIGEST_WAKE_HOURS_BJ = [8, 13, 19]; // 北京时间唤醒点（10 分钟 cron 粒度下用 KV 锁防重复）

function dj(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function desc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function digestBeijingDay(offsetDays = 0) {
  return new Date(Date.now() + 8 * 3600 * 1000 + offsetDays * 86400000).toISOString().slice(0, 10);
}

async function digestSha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const DIGEST_SOURCE_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/;

function clampStr(v, n) {
  const s = String(v ?? "").trim();
  return s.slice(0, n);
}

// 读某一天的简报：返回 [{source, items:[...]}]，按 source 名排序
async function digestReadDay(env, day) {
  if (!env.KV) return [];
  const prefix = `digest:${day}:`;
  const list = await env.KV.list({ prefix });
  const sections = [];
  for (const k of list.keys) {
    const source = k.name.slice(prefix.length);
    let items = [];
    try { items = JSON.parse((await env.KV.get(k.name)) || "[]"); } catch { items = []; }
    sections.push({ source, items });
  }
  sections.sort((a, b) => a.source.localeCompare(b.source));
  return sections;
}

// 抓取端推送：POST /api/digest/push  body: {source, items:[{id,title,brief,tag,category,author,url,time}]}
async function digestPush(request, env) {
  if (!env.KV) return dj({ ok: false, error: "kv_unavailable" }, 503);
  let b;
  try { b = await request.json(); } catch { return dj({ ok: false, error: "invalid_json" }, 400); }
  const source = String(b.source ?? "").trim();
  if (!DIGEST_SOURCE_RE.test(source)) return dj({ ok: false, error: "bad_source" }, 400);
  if (!Array.isArray(b.items) || !b.items.length) return dj({ ok: false, error: "items_empty" }, 400);
  const items = b.items.slice(0, DIGEST_PUSH_MAX);

  const clean = [];
  for (const it of items) {
    const key = clampStr(it && it.id, 128);
    const title = clampStr(it && it.title, 400);
    if (!key || !title) continue;
    clean.push({
      id: key,
      title,
      brief: clampStr(it.brief, 800),
      tag: clampStr(it.tag, 48),
      category: clampStr(it.category, 48),
      author: clampStr(it.author, 48),
      url: clampStr(it.url, 2048),
      time: clampStr(it.time, 32)
    });
  }
  if (!clean.length) return dj({ ok: false, error: "items_invalid" }, 400);

  const day = digestBeijingDay();
  const kvKey = `digest:${day}:${source}`;
  let old = [];
  try { old = JSON.parse((await env.KV.get(kvKey)) || "[]"); } catch { old = []; }
  const byId = new Map(old.map((i) => [i.id, i]));
  const before = byId.size;
  for (const i of clean) byId.set(i.id, i);
  // 单日上限保护：超出就丢最旧的
  let merged = [...byId.values()];
  if (merged.length > DIGEST_ITEMS_PER_DAY_MAX) {
    merged = merged.slice(merged.length - DIGEST_ITEMS_PER_DAY_MAX);
  }
  await env.KV.put(kvKey, JSON.stringify(merged), { expirationTtl: DIGEST_DAY_TTL });
  console.log("digest_push", JSON.stringify({ source, day, received: clean.length, added: byId.size - before, total: merged.length }));
  return dj({ ok: true, source, day, received: clean.length, added: byId.size - before, total: merged.length });
}

// 查某天：GET /api/digest/day?date=YYYY-MM-DD[&format=json]（缺省今天，北京时间）
async function digestDay(env, url) {
  let day = (url.searchParams.get("date") || "").trim();
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return dj({ ok: false, error: "bad_date" }, 400);
  if (!day) day = digestBeijingDay();
  const sections = await digestReadDay(env, day);
  return dj({ ok: true, day, sections });
}

// 查有简报的日期列表：GET /api/digest/days
async function digestDays(env) {
  if (!env.KV) return dj({ ok: true, days: [] });
  const list = await env.KV.list({ prefix: "digest:" });
  const days = [...new Set(list.keys.map((k) => k.name.split(":")[1]))]
    .filter(Boolean).sort().reverse().slice(0, 60);
  return dj({ ok: true, days });
}

// /api/digest/* 统一入口（鉴权已在 handleRequest 的 guard() 完成）
async function digestRoutes(request, env, url, path, method) {
  if (path === "/api/digest/push") {
    if (method !== "POST") return dj({ ok: false, error: "method_not_allowed" }, 405);
    return digestPush(request, env);
  }
  if (path === "/api/digest/day") {
    if (method !== "GET") return dj({ ok: false, error: "method_not_allowed" }, 405);
    return digestDay(env, url);
  }
  if (path === "/api/digest/days") {
    if (method !== "GET") return dj({ ok: false, error: "method_not_allowed" }, 405);
    return digestDays(env);
  }
  return dj({ ok: false, error: "not_found" }, 404);
}

// 手机简报页：GET /m/digest?key=<访问密钥>[&date=YYYY-MM-DD]
// 密钥与 /m/api 同一把（SHA-256 比对），书签直接打开，无需请求头。
async function digestMobilePage(request, env, url) {
  const expected = String(env.MOBILE_ACCESS_KEY_SHA256 || "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    return new Response("<!doctype html><meta charset='utf-8'><body style='font-family:sans-serif;background:#111;color:#ddd'>未配置 MOBILE_ACCESS_KEY_SHA256，简报页不可用。</body>",
      { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  const header = request.headers.get("authorization") || "";
  const mh = /^Bearer\s+(.+)$/i.exec(header.trim());
  const key = (mh ? mh[1] : url.searchParams.get("key") || "").trim();
  const hash = key ? await digestSha256Hex(key) : "";
  if (hash !== expected) {
    return new Response("<!doctype html><meta charset='utf-8'><body style='font-family:sans-serif;background:#111;color:#ddd'>密钥不对。用 /m/digest?key=访问密钥 打开。</body>",
      { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
  }

  let day = (url.searchParams.get("date") || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) day = digestBeijingDay();
  const sections = await digestReadDay(env, day);
  const today = digestBeijingDay();

  const nav = [1, 2, 3, 4, 5, 6].map((i) => {
    const d = digestBeijingDay(-i);
    return `<a class="pill" href="/m/digest?key=${encodeURIComponent(key)}&date=${d}">${d.slice(5)}</a>`;
  }).join("");

  const body = sections.length
    ? sections.map((s) => `
      <h2>${desc(s.source)} <span class="count">${s.items.length}</span></h2>
      ${s.items.map((it) => `
        <div class="item">
          <div class="meta">${desc(it.time || "")} · ${desc(it.tag || it.category || "")} · ${desc(it.author || "")}</div>
          <a class="title" href="${desc(it.url)}" target="_blank" rel="noopener noreferrer">${desc(it.title)}</a>
          <p>${desc(it.brief || "")}</p>
        </div>`).join("")}`)
    : `<p class="empty">这一天还没有内容。抓取端可能还没跑，或 InstaBox 在冷却中。</p>`;

  const html = `<!doctype html><html lang="zh"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LifeOS 简报 ${desc(day)}</title><style>
body{font-family:-apple-system,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;background:#111;color:#ddd;margin:0 auto;max-width:640px;padding:16px}
h1{font-size:20px;color:#fff} h2{font-size:16px;color:#7ab8ff;border-bottom:1px solid #333;padding-bottom:6px;margin-top:28px}
.count{color:#666;font-weight:400;font-size:12px}
.item{background:#1b1b1b;border-radius:10px;padding:12px;margin:10px 0}
.meta{font-size:11px;color:#888;margin-bottom:4px}
.title{color:#e8e8e8;font-weight:600;text-decoration:none;font-size:15px;line-height:1.4}
p{font-size:13px;color:#aaa;margin:6px 0 0;line-height:1.5}
.pill{display:inline-block;background:#222;color:#9cc;padding:4px 10px;border-radius:14px;margin:2px;font-size:12px;text-decoration:none}
.empty{color:#888;text-align:center;margin-top:40px}
</style></head><body>
<h1>LifeOS 简报 <span style="font-size:13px;color:#888">${desc(day)}${day === today ? "（今天）" : ""}</span></h1>
<div>${nav}</div>
${body}
</body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff"
    }
  });
}

// Cron 第 ⑤ 号任务：北京 08:00 / 13:00 / 19:00 唤醒 InstaBox 抓取端。
// env.DIGEST_URL = InstaBox 公网端口完整地址（含 /run?token=...），未配置则静默跳过。
// KV 键 dq:cron:digest:<day>:<hour> 保证 10 分钟粒度下只唤醒一次（与 ①③④ 同一日锁模式）。
async function digestCronTick(env, bjHour, bjMin, bjDay, ctx) {
  const url = String(env.DIGEST_URL || "").trim();
  if (!url || !ctx) return;
  if (!DIGEST_WAKE_HOURS_BJ.includes(bjHour) || bjMin >= 10) return;
  const lockKey = `dq:cron:digest:${bjDay}:${bjHour}`;
  try {
    if (await env.KV.get(lockKey)) return;
    await env.KV.put(lockKey, "1", { expirationTtl: 60 * 60 * 26 });
  } catch { /* KV 异常时本轮放弃，下轮再试 */ return; }
  ctx.waitUntil(
    fetch(url, { signal: AbortSignal.timeout(120000) })
      .then(async (r) => {
        const text = (await r.text()).slice(0, 200);
        console.log("digest_wake", JSON.stringify({ status: r.status, body: text }));
      })
      .catch((e) => console.log("digest_wake_err", String(e).slice(0, 200)))
  );
}

// 手机今天页数据源：GET /m/api/digest/today（mobileAuthorize 鉴权在 handleRequest 完成）
async function digestMobileToday(env) {
  const day = digestBeijingDay();
  const sections = await digestReadDay(env, day);
  return { ok: true, day, sections };
}

export { digestRoutes, digestMobilePage, digestCronTick, digestMobileToday };
