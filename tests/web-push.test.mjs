// P1-3 Web Push 加密链路单测：以 RFC 8291 §5/附录A 官方测试向量为准绳（真跑 WebCrypto）。
// 覆盖：ECDH 共享秘密、CEK/NONCE 推导、完整密文体逐字节复现、随机密钥加解密往返、
//       VAPID JWT 签名可验、订阅 UPSERT、未配置降级。
// 运行：node tests/web-push.test.mjs
import assert from "node:assert/strict";
import {
  derivePushKeys, encryptForSubscription, buildVapidAuthHeader
} from "../src/web-push.js";

const { webcrypto } = await import("node:crypto");
if (!webcrypto) throw new Error("需要 WebCrypto（Node>=19）");

let n = 0, bad = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (e && e.stack || e)); process.exitCode = 1; }
};

function b64uToBytes(s) {
  let t2 = String(s).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  while (t2.length % 4) t2 += "=";
  const bin = atob(t2);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function b64u(b) {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  let s = "";
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// ---- RFC 8291 附录 A 向量 ----
const AUTH_SECRET = "BTBZMqHH6r4Tts7J_aSIgg";
const UA_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
const AS_PUBLIC = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const SALT = "DGv6ra1nlYgDCS1FRnbzlw";
const PLAINTEXT = "When I grow up, I want to be a watermelon";
const EXPECT_ECDH = "kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs";
const EXPECT_IKM = "S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg";
const EXPECT_CEK = "oIhVW04MRdy2XN9CiKLxTg";
const EXPECT_NONCE = "4h_95klXJ5E_qnoN";
const EXPECT_BODY = "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

console.log("web-push");

await t("ECDH：ua_private × as_public = 官方 ecdh_secret", async () => {
  const uaPriv = b64uToBytes(UA_PRIVATE);
  const uaPubRaw = b64uToBytes(UA_PUBLIC);
  const jwk = {
    kty: "EC", crv: "P-256", d: b64u(uaPriv),
    x: b64u(uaPubRaw.slice(1, 33)), y: b64u(uaPubRaw.slice(33, 65))
  };
  const privKey = await webcrypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const asPubKey = await webcrypto.subtle.importKey("raw", b64uToBytes(AS_PUBLIC), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, privKey, 256);
  assert.equal(b64u(new Uint8Array(secret)), EXPECT_ECDH);
});

await t("derivePushKeys：官方向量推出官方 CEK/NONCE", async () => {
  const uaPriv = b64uToBytes(UA_PRIVATE);
  const uaPubRaw = b64uToBytes(UA_PUBLIC);
  const jwk = {
    kty: "EC", crv: "P-256", d: b64u(uaPriv),
    x: b64u(uaPubRaw.slice(1, 33)), y: b64u(uaPubRaw.slice(33, 65))
  };
  const privKey = await webcrypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const asPubKey = await webcrypto.subtle.importKey("raw", b64uToBytes(AS_PUBLIC), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, privKey, 256);
  const { CEK, NONCE } = await derivePushKeys(
    ecdhSecret, b64uToBytes(AUTH_SECRET), b64uToBytes(SALT),
    b64uToBytes(UA_PUBLIC), b64uToBytes(AS_PUBLIC));
  assert.equal(b64u(CEK), EXPECT_CEK);
  assert.equal(b64u(NONCE), EXPECT_NONCE);
});

await t("完整密文体：固定 salt+as 密钥，逐字节复现 RFC §5 示例（rs 大端 4096）", async () => {
  // 用官方密钥手工组装（encryptForSubscription 每次随机密钥，这里验证编码格式）
  const uaPriv = b64uToBytes(UA_PRIVATE);
  const uaPubRaw = b64uToBytes(UA_PUBLIC);
  const jwk = { kty: "EC", crv: "P-256", d: b64u(uaPriv), x: b64u(uaPubRaw.slice(1, 33)), y: b64u(uaPubRaw.slice(33, 65)) };
  const privKey = await webcrypto.subtle.importKey("jwk", jwk, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const asPubKey = await webcrypto.subtle.importKey("raw", b64uToBytes(AS_PUBLIC), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, privKey, 256);
  const { CEK, NONCE } = await derivePushKeys(
    ecdhSecret, b64uToBytes(AUTH_SECRET), b64uToBytes(SALT),
    uaPubRaw, b64uToBytes(AS_PUBLIC));
  const pt = new Uint8Array([...new TextEncoder().encode(PLAINTEXT), 0x02]);
  const cekKey = await webcrypto.subtle.importKey("raw", CEK, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await webcrypto.subtle.encrypt({ name: "AES-GCM", iv: NONCE }, cekKey, pt));
  const salt = b64uToBytes(SALT);
  const asPub = b64uToBytes(AS_PUBLIC);
  const rs = new Uint8Array([0, 0, 0x10, 0]);   // 4096 大端
  const head = new Uint8Array(16 + 4 + 1 + 65);
  head.set(salt, 0); head.set(rs, 16); head[20] = 65; head.set(asPub, 21);
  const body = new Uint8Array(head.length + cipher.length);
  body.set(head, 0); body.set(cipher, head.length);
  assert.equal(b64u(body), EXPECT_BODY);
});

await t("encryptForSubscription：随机密钥 → ua 侧完整解密往返（模拟浏览器解推送）", async () => {
  // 生成 UA 密钥对（浏览器侧）
  const uaPair = await webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const uaPubRaw = new Uint8Array(await webcrypto.subtle.exportKey("raw", uaPair.publicKey));
  const auth = webcrypto.getRandomValues(new Uint8Array(16));
  const payload = JSON.stringify({ title: "LifeOS 周报", body: "本周整理完成", url: "/m", tag: "weekly" });
  const body = await encryptForSubscription(payload, uaPubRaw, auth);
  // UA 侧解密：解析头
  assert.equal(body[20], 65, "keyid 长度须为 65");
  const salt = body.slice(0, 16);
  const rs = (body[16] << 24) | (body[17] << 16) | (body[18] << 8) | body[19];
  const asPub = body.slice(21, 86);
  const cipher = body.slice(86);
  const rsNum = rs >>> 0;
  assert.ok(rsNum > cipher.length - 16, "单记录要求 rs >= 密文");
  const asKey = await webcrypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = await webcrypto.subtle.deriveBits({ name: "ECDH", public: asKey }, uaPair.privateKey, 256);
  const { CEK, NONCE } = await derivePushKeys(ecdhSecret, auth, salt, uaPubRaw, asPub);
  const cekKey = await webcrypto.subtle.importKey("raw", CEK, "AES-GCM", false, ["decrypt"]);
  const pt = new Uint8Array(await webcrypto.subtle.decrypt({ name: "AES-GCM", iv: NONCE }, cekKey, cipher));
  assert.equal(pt[pt.length - 1], 0x02, "结尾填充节必须是 0x02");
  assert.equal(new TextDecoder().decode(pt.slice(0, pt.length - 1)), payload);
});

await t("VAPID JWT：ES256 签名可被公钥验证，结构含 aud/exp/sub", async () => {
  // 用官方 as_private 当 VAPID 私钥（32 字节标量 -> 包一层 PKCS8：测试直接走标量路径需模块支持；
  // 模块接受 PKCS8 base64url，所以构造最小 PKCS8 前缀）
  const d = b64uToBytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw");
  const pfxHex = "3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420";
  const pfxBytes = Uint8Array.from(pfxHex.match(/.{2}/g).map((h) => parseInt(h, 16)));
  const pkcs8 = new Uint8Array(pfxBytes.length + 32);
  pkcs8.set(pfxBytes, 0); pkcs8.set(d, pfxBytes.length);
  const pkcs8B64 = b64u(pkcs8);
  const jwt = await buildVapidAuthHeader(
    "https://push.example.com/push/abc", "https://push.example.com", AS_PUBLIC, pkcs8B64);
  const [h, p, sig] = jwt.split(".");
  const head = JSON.parse(new TextDecoder().decode(b64uToBytes(h)));
  const pl = JSON.parse(new TextDecoder().decode(b64uToBytes(p)));
  assert.equal(head.typ, "JWT");
  assert.equal(head.alg, "ES256");
  assert.equal(pl.aud, "https://push.example.com");
  assert.ok(pl.exp > Math.floor(Date.now() / 1000));
  assert.match(pl.sub, /^mailto:/);
  // 用 VAPID 公钥（=AS_PUBLIC，与私钥配对）验证签名
  const pubKey = await webcrypto.subtle.importKey("raw", b64uToBytes(AS_PUBLIC), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  // Node 与 Workers 的 verify 都接受 64 字节 raw r||s
  const ok = await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pubKey, b64uToBytes(sig),
    new TextEncoder().encode(h + "." + p));
  assert.equal(ok, true, "VAPID JWT 签名验证失败");
});

await t("订阅 UPSERT：同 endpoint 更新不新增；坏输入拒", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE push_subscriptions (
    sub_id TEXT PRIMARY KEY, endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
    user_agent TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_sent_at TEXT,
    fail_count INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)`);
  const env = { DB: { prepare(sql) { let b = []; const st = { bind(...v) { b = v; return st; },
    async first() { return sqlite.prepare(sql).get(...b) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...b) }; },
    async run() { const r = sqlite.prepare(sql).run(...b); return { meta: { changes: Number(r.changes || 0) } }; } }; return st; } } };
  const { saveSubscription, listSubscriptions } = await import("../src/web-push.js");
  const sub = { endpoint: "https://push.example.com/p/1", keys: { p256dh: UA_PUBLIC, auth: AUTH_SECRET } };
  const a = await saveSubscription(env, sub, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)");
  assert.equal(a.ok, true);
  const b2 = await saveSubscription(env, sub, "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)");
  assert.equal(b2.ok, true);
  const st = await listSubscriptions(env);
  assert.equal(st.total, 1, "同 endpoint 必须 UPSERT");
  assert.equal(st.active, 1);
  const bad = await saveSubscription(env, { endpoint: "http://insecure.example/1", keys: { p256dh: "x", auth: "y" } }, "");
  assert.equal(bad.ok, false);
});

await t("pushNotify 未配置 VAPID：优雅降级 push_not_configured，不抛", async () => {
  const { saveSubscription, pushNotify } = await import("../src/web-push.js");
  const { DatabaseSync } = await import("node:sqlite");
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`CREATE TABLE push_subscriptions (sub_id TEXT PRIMARY KEY, endpoint TEXT UNIQUE, p256dh TEXT, auth TEXT, user_agent TEXT, created_at TEXT, updated_at TEXT, last_sent_at TEXT, fail_count INTEGER DEFAULT 0, active INTEGER DEFAULT 1);
    CREATE TABLE push_send_log (id INTEGER PRIMARY KEY AUTOINCREMENT, scenario TEXT, title TEXT, body TEXT, url TEXT, tag TEXT, subs_total INTEGER, subs_ok INTEGER, subs_fail INTEGER, skipped TEXT, created_at TEXT);`);
  const env = { DB: { prepare(sql) { let b = []; const st = { bind(...v) { b = v; return st; },
    async first() { return sqlite.prepare(sql).get(...b) || null; },
    async all() { return { results: sqlite.prepare(sql).all(...b) }; },
    async run() { const r = sqlite.prepare(sql).run(...b); return { meta: { changes: Number(r.changes || 0) } }; } }; return st; } }, KV: null };
  const out = await pushNotify(env, { scenario: "admin_test", title: "t", body: "b" });
  assert.equal(out.ok, false);
  assert.equal(out.skipped, "push_not_configured");
});

console.log("web-push: " + n + " tests passed" + (bad ? (", " + bad + " FAILED") : ""));
if (bad) process.exit(1);
