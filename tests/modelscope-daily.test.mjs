// 单元测试：魔搭每日魔粒签到与花完（Owner 2026-11-18 批准，已知悉条款灰区）。
// 全部用桩 fetch / 桩 callModel / 内存 KV，不发真实请求、不触发真实发放、不烧额度。
import assert from "node:assert/strict";
import { checkin, readTodayLedger, spendRemainder } from "../src/modelscope-daily.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

function memKv() {
  const store = new Map();
  return { store, KV: {
    get: async (k, type) => { if (!store.has(k)) return null; const v = store.get(k); return type === "json" ? JSON.parse(v) : v; },
    put: async (k, v) => { store.set(k, typeof v === "string" ? v : JSON.stringify(v)); },
    delete: async (k) => { store.delete(k); }
  } };
}
const cookieEnv = (extra = {}) => ({ MODELSCOPE_SESSION_COOKIE: "ms-" + "a".repeat(32), MODELSCOPE_API_KEY: "ms-" + "b".repeat(32), ...extra });
const NOW = Date.parse("2026-11-18T10:00:00Z"); // 北京 18:00
const ledger = (records) => ({ success: true, data: { records, total: records.length } });

try {
  await t("没配 Cookie 直接拒绝，不发请求", async () => {
    const r = await checkin({}, NOW);
    assert.equal(r.ok, false); assert.equal(r.code, "no_session");
  });

  await t("账单解析：只认北京当天、区分 daily_active(+200)/bindlogin(+50)/api_inference", async () => {
    const l = await readTodayLedger(cookieEnv(), NOW, ledger([
      { gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 },
      { gmt_created: "2026-11-18", type: "EARN", rule_key: "aliyun_bindlogin", total_amount: 50 },
      { gmt_created: "2026-11-18", type: "SPEND_CONFIRM", rule_key: "api_inference", total_amount: 24 },
      { gmt_created: "2026-11-17", type: "EARN", rule_key: "daily_active", total_amount: 200 }
    ]));
    assert.equal(l.ok, true); assert.equal(l.active, true); assert.equal(l.bind, true);
    assert.equal(l.earned, 250); assert.equal(l.spent, 24);
  });

  await t("签到：早上未领 → 调 login/info → 账单确认到账，写 KV 幂等", async () => {
    const { KV, store } = memKv();
    const env = cookieEnv({ KV });
    let loginCalls = 0;
    const out = await checkin(env, NOW, {
      ledgerBefore: ledger([]),
      login: { status: 200, ok: true, body: { success: true } },
      ledgerAfter: ledger([
        { gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 },
        { gmt_created: "2026-11-18", type: "EARN", rule_key: "aliyun_bindlogin", total_amount: 50 }
      ])
    });
    assert.equal(out.ok, true); assert.equal(out.earned, 250); assert.equal(out.bind, true);
    assert.ok(store.has("dq:ms:checkin:2026-11-18"), "签到结果必须写 KV");
    // 第二次同一天：直接回读，不再重复登录（防风控）
    const again = await checkin(env, NOW, { login: () => { loginCalls++; return { status: 200 }; } });
    assert.equal(again.already, true);
    assert.equal(loginCalls, 0, "已签到不该再调 login/info");
  });

  await t("签到：已领当天不重复登录，只读账单记账", async () => {
    const { KV } = memKv();
    const env = cookieEnv({ KV });
    let loginCalls = 0;
    const out = await checkin(env, NOW, {
      ledgerBefore: ledger([{ gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 }]),
      login: () => { loginCalls++; return { status: 200 }; },
      ledgerAfter: ledger([{ gmt_created: "2026-11-18", type: "EARN", rule_key: "daily_active", total_amount: 200 }])
    });
    assert.equal(out.ok, true); assert.equal(loginCalls, 0, "当天已领就不该再登录");
    assert.equal(out.login, "skipped_already_earned");
  });

  await t("签到：401/403 如实报错，不误报成功", async () => {
    for (const st of [401, 403]) {
      const { KV } = memKv();
      const out = await checkin(cookieEnv({ KV }), NOW, {
        ledgerBefore: ledger([]),
        login: { status: st, ok: false, body: null }
      });
      assert.equal(out.ok, false);
      assert.equal(out.code, st === 401 ? "session_expired" : "risk_control");
    }
  });

  await t("花完：北京 22:00 之前跳过", async () => {
    const out = await spendRemainder(cookieEnv(), Date.parse("2026-11-18T13:00:00Z")); // 北京 21:00
    assert.equal(out.skipped, "before_22"); assert.equal(out.calls, 0);
  });

  await t("花完：22 点后、签到未成功就不花；只走魔搭，非魔搭立刻停", async () => {
    const night = Date.parse("2026-11-18T15:00:00Z"); // 北京 23:00
    // 签到失败（无 Cookie）→ 不花
    const skip = await spendRemainder({}, night, {
      balance: 100,
      callModel: async () => ({ ok: true, provider: "modelscope", text: "x" })
    });
    assert.equal(skip.skipped, "checkin_failed");
    assert.equal(skip.calls, 0);

    const { KV } = memKv();
    const env = cookieEnv({ KV });
    const out = await spendRemainder(env, night, {
      force: true, balance: 10, spendPerRun: 3,
      callModel: async () => ({ ok: true, provider: "zhipu", text: "错模型" }) // 故意返回非魔搭
    });
    assert.equal(out.calls, 0, "非魔搭结果必须立刻停，不能拿别的模型凑数");
  });

  await t("花完：魔搭成功则按 1 魔粒/次扣减，次数受 perRun 限制", async () => {
    const night = Date.parse("2026-11-18T15:00:00Z");
    const { KV } = memKv();
    let called = 0;
    const out = await spendRemainder(cookieEnv({ KV }), night, {
      force: true, balance: 5, reserve: 0, spendPerRun: 3,
      callModel: async () => { called++; return { ok: true, provider: "modelscope", text: "摘要" }; }
    });
    assert.equal(out.calls, 3, "perRun=3 就只跑 3 次");
    assert.equal(out.spent, 3, "每次 1 魔粒，共花 3");
    assert.equal(called, 3);
  });

  console.log("modelscope-daily: " + n + " 项通过");
} finally {}
