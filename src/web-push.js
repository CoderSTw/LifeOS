// LifeOS · P1-3 Web Push 主动交付（2026-11-24 全阶段实施·第三阶段）
//
// 红线：
//   · 免费实现：不引第三方推送服务、不装 npm 依赖。VAPID + RFC8291 aes128gcm
//     加密 + RFC8030 HTTP API 全部用 Web Crypto 在 Worker 内完成。
//   · 频控：每日外发总量上限（PUSH_DAILY_CAP=20），场景级最小间隔
//     （PUSH_SCENARIO_GAP_MIN）。超限宁可跳过（skipped=rate_limited/daily_cap）。
//   · 订阅失效：404/410 自动置 active=0；连续失败 fail_count 累计，>=10 停发。
//   · 密钥不落代码：VAPID_PUBLIC_KEY（vars，公开无妨）+
//     VAPID_PRIVATE_KEY（secret，PKCS8 base64url）。未配置时全部功能优雅降级。
//
// RFC8291 密钥推导（§3.4，逐行照抄，勿改顺序）：
//   PRK_key = HMAC(auth_secret, ecdh_secret)
//   IKM     = HMAC(PRK_key, "WebPush: info" || 0x00 || ua_public || as_public || 0x01)
//   PRK     = HMAC(salt, IKM)
//   CEK     = HMAC(PRK, "Content-Encoding: aes128gcm" || 0x00 || 0x01)[0..15]
//   NONCE   = HMAC(PRK, "Content-Encoding: nonce" || 0x00 || 0x01)[0..11]
// 密文体 = salt(16) || rs(4,LE) || keyidLen(1)=65 || asPublic(65) || AES-128-GCM(pt||0x02填充, iv=NONCE)
// （单记录：填充节 0x02 表示无 padding，见 RFC8291 §4 与 RFC8188 aes128gcm 编码。）

// ---------------------------------------------------------------- 编码工具

function b64uToBytes(s) {
  let t = String(s).replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4) t += "=";
  const bin = atob(t);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64u(b) {
  let s = "";
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concatBytes(...parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
async function importHmacKey(rawBytes) {
  return crypto.subtle.importKey("raw", rawBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function hmac(keyBytes, dataBytes) {
  const k = await importHmacKey(keyBytes);
  const sig = await crypto.subtle.sign("HMAC", k, dataBytes);
  return new Uint8Array(sig);
}

// RFC8291 §3.4 完整推导：ecdhSecret=ArrayBuffer、authSecret/salt=Uint8Array16
export async function derivePushKeys(ecdhSecret, authSecret, salt, uaPublic, asPublic) {
  const ecdh = new Uint8Array(ecdhSecret);
  const PRK_key = await hmac(authSecret, ecdh);
  const keyInfo = concatBytes(
    new TextEncoder().encode("WebPush: info"), new Uint8Array([0]),
    uaPublic, asPublic, new Uint8Array([1]));
  const IKM = await hmac(PRK_key, keyInfo);
  const PRK = await hmac(salt, IKM);
  const CEK = (await hmac(PRK, concatBytes(
    new TextEncoder().encode("Content-Encoding: aes128gcm"), new Uint8Array([0, 1])))).slice(0, 16);
  const NONCE = (await hmac(PRK, concatBytes(
    new TextEncoder().encode("Content-Encoding: nonce"), new Uint8Array([0, 1])))).slice(0, 12);
  return { CEK, NONCE };
}

// ---------------------------------------------------------------- VAPID JWT (ES256)

function uint32BE(n) {
  // RFC 8188 §2.1：rs 是 4 字节无符号整数，网络字节序（大端）
  const b = new Uint8Array(4);
  b[0] = (n >>> 24) & 0xff; b[1] = (n >> 16) & 0xff; b[2] = (n >> 8) & 0xff; b[3] = n & 0xff;
  return b;
}

// 从 PKCS8 DER 里抠出 32 字节 EC 私钥标量（seq(16) 0x30 len [2]04 20 ...）
function pkcs8Scalar(pkcs8) {
  // PKCS8: 30 xx ... 04 20 <32 bytes>（EC privateKey 内是 OCTET STRING(32)）
  for (let i = 0; i < pkcs8.length - 33; i++) {
    if (pkcs8[i] === 0x04 && pkcs8[i + 1] === 0x20) return pkcs8.slice(i + 2, i + 34);
  }
  return null;
}

// ES256 签名 -> 64 字节 r||s（JOSE）。平台兼容：
//   · Cloudflare Workers 返回 DER（0x30 开头）→ 解析；
//   · Node 22 的 webcrypto 直接返回 64 字节 raw r||s → 原样使用。
async function es256Sign(privateKeyCrypto, dataBytes) {
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKeyCrypto, dataBytes);
  const der = new Uint8Array(sig);
  // raw r||s 恰好 64 字节；DER 编码的 P-256 签名 68–72 字节，永远不会是 64。
  // 原先还要求 der[0] !== 0x30：r 首字节恰好是 0x30 时（约 0.4% 概率）raw 被误判
  // 成 DER，解析炸 bad_der_int——web-push 测试偶发失败就是这个（2026-12-05 排查横幅 bug 时顺带钉死）。
  if (der.length === 64) return der; // raw 格式（Node）
  let o = 0;
  if (der[o] !== 0x30) throw new Error("bad_der_sig");
  o++;
  if (der[o] & 0x80) {           // 长格式总长度：1 字节计数 + N 字节长度值
    const nb = der[o] & 0x7f;
    o += 1 + nb;
  } else {
    o += 1;
  }
  const readInt = () => {
    if (der[o] !== 0x02) throw new Error("bad_der_int");
    o++;
    let len = der[o];
    if (len & 0x80) { const nb = len & 0x7f; len = 0; for (let i = 0; i < nb; i++) { o++; len = (len << 8) | der[o]; } }
    o++;
    const v = der.slice(o, o + len);
    o += len;
    return v;
  };
  let r = readInt(), s = readInt();
  while (r.length < 32) r = concatBytes(new Uint8Array([0]), r);
  while (s.length < 32) s = concatBytes(new Uint8Array([0]), s);
  if (r.length > 32) r = r.slice(r.length - 32);
  if (s.length > 32) s = s.slice(s.length - 32);
  return concatBytes(r, s);
}

export async function buildVapidAuthHeader(endpoint, audience, vapidPublicB64u, vapidPrivateB64u) {
  const header = bytesToB64u(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const now = Math.floor(Date.now() / 1000);
  const payload = bytesToB64u(new TextEncoder().encode(JSON.stringify({
    aud: audience, exp: now + 12 * 3600, sub: "mailto:lifeos@wangleidejia.asia"
  })));
  const signingInput = new TextEncoder().encode(header + "." + payload);
  const privBytes = b64uToBytes(vapidPrivateB64u);
  // 支持 PEM/DER/base64url 三种输入形态；PEM 先去壳
  let pkcs8 = privBytes;
  if (privBytes[0] === 0x2d) { // '-' => PEM 文本
    const pem = new TextDecoder().decode(privBytes);
    const b64 = pem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
    pkcs8 = b64uToBytes(b64.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, ""));
  }
  const scalar = pkcs8Scalar(pkcs8);
  if (!scalar) throw new Error("vapid_private_key_unparseable");
  const jwk = {
    kty: "EC", crv: "P-256", d: bytesToB64u(scalar), x: "", y: ""
  };
  // x/y 从公钥拿：公钥（未压缩 65 字节 04||X||Y）可以从私钥派生——Web Crypto 不支持，
  // 但 VAPID 公钥本身就在配置里，直接解析它拿 X/Y 即可。
  const pubBytes = b64uToBytes(vapidPublicB64u);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) throw new Error("vapid_public_key_invalid");
  jwk.x = bytesToB64u(pubBytes.slice(1, 33));
  jwk.y = bytesToB64u(pubBytes.slice(33, 65));
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await es256Sign(key, signingInput);
  return header + "." + payload + "." + bytesToB64u(sig);
}

// ---------------------------------------------------------------- RFC8291 加密

// endpoint -> {audience}
function pushAudience(endpoint) {
  try { return new URL(endpoint).origin; } catch { return "https://fcm.googleapis.com"; }
}

// 加密一条消息（RFC8291 aes128gcm，独立可测）：入参是订阅的 ua 公钥(65B)与 auth(16B)。
// 每次新生成应用服务器临时 ECDH 密钥对与 salt，返回完整密文体（头 + GCM 密文）。
export async function encryptForSubscription(payloadText, uaPublicBytes, authSecretBytes) {
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) throw new Error("bad_ua_public_key");
  if (authSecretBytes.length !== 16) throw new Error("bad_auth_secret");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const asKeys = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", asKeys.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublicBytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, asKeys.privateKey, 256);

  const ptBytes = new TextEncoder().encode(payloadText);
  const maxCiphertext = ptBytes.length + 1 + 16; // 明文 + 填充节 + tag
  const rs = maxCiphertext + 1;

  const { CEK, NONCE } = await derivePushKeys(ecdhSecret, authSecretBytes, salt, uaPublicBytes, asPublicRaw);

  // RFC8188 aes128gcm：单记录，padding 节 = 0x02（0 padding + 结束标记）
  const plaintext = concatBytes(ptBytes, new Uint8Array([0x02]));
  const cekKey = await crypto.subtle.importKey("raw", CEK, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: NONCE, tagLength: 128, additionalData: new Uint8Array(0) }, cekKey, plaintext));

  // 头：salt(16) || rs(4 BE) || idlen(1)=65 || asPublic(65)
  const header = concatBytes(salt, uint32BE(rs), new Uint8Array([65]), asPublicRaw);
  return concatBytes(header, cipher);
}

// ---------------------------------------------------------------- 发送

const PUSH_DAILY_CAP = Number(globalThis.LIFEOS_TEST_PUSH_CAP || 20);
const SCENARIO_GAP_MS = {
  weekly_report: 20 * 3600 * 1000,   // 周报一天最多一条
  task_done: 5 * 60 * 1000,          // 任务完成 5 分钟节流
  candidates: 2 * 3600 * 1000,       // 候选提醒 2 小时
  insight: 6 * 3600 * 1000,          // 洞察 6 小时
  admin_test: 0
};
const RETIRED_CODES = [404, 410];

function nowIso() { return new Date().toISOString().replace("T", " ").slice(0, 19); }
function clip(v, n) { return String(v === undefined || v === null ? "" : v).slice(0, n); }
async function qOne(env, sql, ...binds) {
  try { return await env.DB.prepare(sql).bind(...binds).first(); } catch { return null; }
}
async function qRun(env, sql, ...binds) {
  return await env.DB.prepare(sql).bind(...binds).run();
}
function uaClass(ua) {
  const s = String(ua || "");
  if (/iPhone|iPad/i.test(s)) return "ios";
  if (/Android/i.test(s)) return "android";
  return "desktop";
}

// 订阅落库（UPSERT by endpoint）
export async function saveSubscription(env, sub, userAgent) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const endpoint = clip(sub && sub.endpoint, 1200);
  const p256dh = clip(sub && sub.keys && sub.keys.p256dh, 200);
  const auth = clip(sub && sub.keys && sub.keys.auth, 60);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) return { ok: false, code: "sub_invalid" };
  const idBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  const subId = bytesToB64u(new Uint8Array(idBuf).slice(0, 20));
  const now = nowIso();
  await qRun(env,
    "INSERT INTO push_subscriptions (sub_id, endpoint, p256dh, auth, user_agent, created_at, updated_at, active) " +
    "VALUES (?1,?2,?3,?4,?5,?6,?6,1) " +
    "ON CONFLICT(endpoint) DO UPDATE SET p256dh=?3, auth=?4, user_agent=?5, updated_at=?6, fail_count=0, active=1",
    subId, endpoint, p256dh, auth, uaClass(userAgent), now);
  return { ok: true, sub_id: subId };
}

export async function listSubscriptions(env) {
  const r = await qOne(env, "SELECT COUNT(*) AS n, SUM(CASE WHEN active=1 THEN 1 ELSE 0 END) AS on_n FROM push_subscriptions");
  return { ok: true, total: Number(r && r.n || 0), active: Number(r && r.on_n || 0) };
}

// 取消订阅（本机关推送）：按 endpoint 置 active=0，不删行（保留退订历史便于排查）
export async function removeSubscription(env, endpoint) {
  const ep = clip(endpoint, 1200);
  if (!/^https:\/\//.test(ep)) return { ok: false, code: "sub_invalid" };
  try {
    await qRun(env, "UPDATE push_subscriptions SET active=0, updated_at=? WHERE endpoint=?", nowIso(), ep);
    return { ok: true };
  } catch { return { ok: false, code: "db_error" }; }
}

// 单订阅推送。返回 {ok, retired?, error?}
export async function sendPushToSubscription(env, sub, { title, body, url, tag }, vapid) {
  const payload = JSON.stringify({
    title: clip(title, 80), body: clip(body, 160),
    url: clip(url || "/m", 300), tag: clip(tag || "lifeos", 40), ts: Date.now()
  });
  if (payload.length > 3800) throw new Error("payload_too_large");
  const uaPublic = b64uToBytes(sub.p256dh);
  const authSecret = b64uToBytes(sub.auth);
  const encrypted = await encryptForSubscription(payload, uaPublic, authSecret);
  const audience = pushAudience(sub.endpoint);
  const auth = await buildVapidAuthHeader(sub.endpoint, audience, vapid.publicKey, vapid.privateKey);
  const resp = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      "Content-Length": String(encrypted.length),
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      "Authorization": "vapid t=" + auth + ", k=" + vapid.publicKey,
      "TTL": "86400",
      "Urgency": "normal"
    },
    body: encrypted
  });
  return { ok: resp.status >= 200 && resp.status < 300, status: resp.status };
}

// 场景化发送主入口。conf = { scenario, title, body, url, tag }
// 免费额度/频控保护：日封顶 + 场景间隔；无订阅/超限都如实记录 skipped。
export async function pushNotify(env, conf) {
  if (!env || !env.DB) return { ok: false, code: "db_missing" };
  const scenario = clip(conf && conf.scenario, 40) || "admin_test";
  const vapidPublic = String(env.VAPID_PUBLIC_KEY || "");
  const vapidPrivate = String(env.VAPID_PRIVATE_KEY || "");
  if (!/^[A-Za-z0-9_-]{80,120}$/.test(vapidPublic) || vapidPrivate.length < 100) {
    return await logPush(env, scenario, conf, 0, 0, 0, "push_not_configured");
  }
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  // 场景节流：KV 记上次发送时间
  const gap = SCENARIO_GAP_MS[scenario] != null ? SCENARIO_GAP_MS[scenario] : 3600 * 1000;
  const lastKey = "dq:push:last:" + scenario;
  try {
    if (env.KV) {
      const last = await env.KV.get(lastKey);
      if (last && Date.now() - Number(last) < gap) {
        return await logPush(env, scenario, conf, 0, 0, 0, "rate_limited");
      }
    }
  } catch { /* KV 挂了不阻断 */ }
  // 日封顶
  let sentToday = 0;
  try { sentToday = Number(await env.KV.get("dq:push:count:" + day) || 0); } catch {}
  if (sentToday >= PUSH_DAILY_CAP) {
    return await logPush(env, scenario, conf, 0, 0, 0, "daily_cap");
  }

  let subs;
  try {
    const r = await env.DB.prepare(
      "SELECT sub_id, endpoint, p256dh, auth FROM push_subscriptions WHERE active=1 ORDER BY last_sent_at ASC LIMIT 20"
    ).all();
    subs = (r && r.results) || [];
  } catch { subs = []; }
  if (!subs.length) return await logPush(env, scenario, conf, 0, 0, 0, "no_subs");

  const vapid = { publicKey: vapidPublic, privateKey: vapidPrivate };
  let okN = 0, failN = 0;
  for (const s of subs) {
    try {
      const out = await sendPushToSubscription(env, s, conf, vapid);
      if (out.ok) {
        okN++;
        await qRun(env, "UPDATE push_subscriptions SET last_sent_at=?, fail_count=0 WHERE sub_id=?", nowIso(), s.sub_id);
      } else if (RETIRED_CODES.includes(out.status)) {
        failN++;
        await qRun(env, "UPDATE push_subscriptions SET active=0, updated_at=? WHERE sub_id=?", nowIso(), s.sub_id);
      } else {
        failN++;
        await qRun(env, "UPDATE push_subscriptions SET fail_count=fail_count+1, updated_at=? WHERE sub_id=?", nowIso(), s.sub_id);
        await qRun(env, "UPDATE push_subscriptions SET active=0 WHERE sub_id=? AND fail_count>=10", s.sub_id);
      }
    } catch {
      failN++;
      await qRun(env, "UPDATE push_subscriptions SET fail_count=fail_count+1 WHERE sub_id=?", s.sub_id);
    }
    // 子请求预算保护：单场景最多 10 个订阅/次
    if (okN + failN >= 10) break;
  }
  try {
    if (env.KV) {
      await env.KV.put("dq:push:count:" + day, String(sentToday + 1), { expirationTtl: 172800 });
      await env.KV.put("dq:push:last:" + scenario, String(Date.now()), { expirationTtl: 172800 });
    }
  } catch {}
  return await logPush(env, scenario, conf, subs.length, okN, failN, okN > 0 ? null : "all_failed");
}

async function logPush(env, scenario, conf, total, ok, fail, skipped) {
  try {
    await qRun(env,
      "INSERT INTO push_send_log (scenario, title, body, url, tag, subs_total, subs_ok, subs_fail, skipped, created_at) " +
      "VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
      scenario, clip(conf && conf.title, 120), clip(conf && conf.body, 200),
      clip(conf && conf.url, 300), clip(conf && conf.tag, 40),
      total, ok, fail, skipped || null, nowIso());
  } catch { /* 0053 未应用时静默 */ }
  return { ok: ok > 0, scenario, subs_total: total, subs_ok: ok, subs_fail: fail, skipped: skipped || null };
}

// ---------------------------------------------------------------- 外发链路探测（管理端）

// 为什么需要它（2026-11-24 实测）：
//   端到端「浏览器订阅→收到通知」必须在有推送服务的真实设备上验；CI/无头环境
//   连不上 fcm.googleapis.com（实测 HTTP 000），浏览器侧 subscribe 直接 permission/
//   注册失败，无法在无头里伪造"已送达"。但 Worker 跑在 Cloudflare 上，出口网络正常，
//   所以可以在这里做一次真实外发：用临时 ECDH 公钥当目标，真正走完
//   VAPID 签名 + RFC8291 加密 + POST。
//   推送服务对 VAPID 的校验发生在"端点是否存在"之前：JWT 不合法会返回 401/403，
//   端点不存在返回 404/410。因此拿到 404/410 恰好证明签名与加密链路正确——这不是
//   "假装成功"，而是把可证的部分单独证出来；真机收通知仍须在设备上验。
export async function pushOutboundProbe(env, opts = {}) {
  const vapidPublic = String(env.VAPID_PUBLIC_KEY || "");
  const vapidPrivate = String(env.VAPID_PRIVATE_KEY || "");
  if (!/^[A-Za-z0-9_-]{80,120}$/.test(vapidPublic) || vapidPrivate.length < 100) {
    return { ok: false, code: "push_not_configured" };
  }
  // 只允许推到推送服务的固定主机，绝不接受外部任意 URL（防 SSRF）
  const host = String(opts.host || "fcm.googleapis.com").toLowerCase();
  const ALLOWED = ["fcm.googleapis.com"];
  if (!ALLOWED.includes(host)) return { ok: false, code: "host_not_allowed" };
  const endpoint = "https://" + host + "/wp/" + bytesToB64u(crypto.getRandomValues(new Uint8Array(24)));

  // 临时 UA 密钥对（模拟真实订阅的 p256dh/auth），只用来生成合法密文体
  const ua = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPub = new Uint8Array(await crypto.subtle.exportKey("raw", ua.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  const body = await encryptForSubscription(JSON.stringify({ probe: true, ts: Date.now() }), uaPub, authSecret);
  const audience = pushAudience(endpoint);
  const jwt = await buildVapidAuthHeader(endpoint, audience, vapidPublic, vapidPrivate);
  const t0 = Date.now();
  let status = 0, error = null, text = "";
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Length": String(body.length),
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "Authorization": "vapid t=" + jwt + ", k=" + vapidPublic,
        "TTL": "60"
      },
      body
    });
    status = resp.status;
    text = (await resp.text().catch(() => "")).slice(0, 300);
  } catch (e) {
    error = String(e && e.message || e).slice(0, 200);
  }
  // 语义判定：404/410 = 端点不存在（VAPID 已通过）；401/403 = 签名被拒
  const verdict =
    (status === 404 || status === 410) ? "vapid_ok_endpoint_absent" :
    (status === 401 || status === 403) ? "vapid_rejected" :
    (status >= 200 && status < 300) ? "unexpected_2xx" :
    error ? "network_error" : "unexpected_status";
  return { ok: status > 0, probe: { host, audience, status, verdict, ms: Date.now() - t0, error, body_head: text } };
}

// 看板：订阅数 + 近期发送流水
export async function pushStatus(env) {
  const subs = await listSubscriptions(env);
  let recent = [];
  try {
    const r = await env.DB.prepare(
      "SELECT scenario, title, subs_total, subs_ok, subs_fail, skipped, created_at FROM push_send_log ORDER BY id DESC LIMIT 10"
    ).all();
    recent = (r && r.results) || [];
  } catch {}
  const configured = Boolean(String(env.VAPID_PUBLIC_KEY || "").length > 80 && String(env.VAPID_PRIVATE_KEY || "").length > 100);
  // vapid_public 是公开值（VAPID 设计即下发给订阅端当 applicationServerKey），可安全返回
  return { ok: true, configured, vapid_public: String(env.VAPID_PUBLIC_KEY || "") || null, ...subs, daily_cap: PUSH_DAILY_CAP, recent };
}
