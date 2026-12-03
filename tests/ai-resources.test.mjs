// 单元测试：AI 资源目录的分层、额度来源、签到提醒与档案隔离。
// 全部使用合成数据，不涉及真实凭据与个人档案。
// 运行：node tests/ai-resources.test.mjs
import assert from "node:assert/strict";
import {
  AI_RESOURCE_CATALOG, RESOURCE_CLASS, sanitizeResource, computeReminders,
  quotaSourceLabel, canTouchArchive, withLocalUsage, ARCHIVE_POLICY
} from "../src/ai-resources.js";
import { modelsForTask, providerArchiveGate, AI_MODEL_POOL } from "../src/ai-providers.js";
import { FREE_MODEL_QUOTAS, computeQuotaPlan, periodStart, nextResetAt, groupQuotaPools, buildFreeQuotaPlan } from "../src/free-quota.js";
import { clampHealthMetrics, fallbackInsight, beijingDate, mapAutoExportMetrics, groupSamplesByDate, sampleDate, dedupeSamplesByDate, dedupeSamplesBySource, dedupeBySourceOverlap, averageBySourceDate, groupSleepByNight, healthIngestSamples, syncedToday } from "../src/health.js";

let n = 0;
const t = (name, fn) => { try { fn(); n++; console.log("  ok - " + name); } catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; } };

console.log("ai-resources");

t("目录非空且每个条目都有稳定键与核实日期", () => {
  assert.ok(AI_RESOURCE_CATALOG.length >= 5);
  const keys = new Set();
  for (const r of AI_RESOURCE_CATALOG) {
    assert.ok(r.resource_key && !keys.has(r.resource_key), "resource_key 缺失或重复：" + r.resource_key);
    keys.add(r.resource_key);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(r.last_verified_at), "缺少核实日期：" + r.resource_key);
    assert.ok(RESOURCE_CLASS[r.cls], "未知分类：" + r.cls);
  }
});

t("Workers AI 只关联第 1 步已有的提供商，不重复接入", () => {
  const w = AI_RESOURCE_CATALOG.filter((r) => r.provider === "workersai");
  assert.equal(w.length, 1);
  assert.equal(w[0].needs_key, 0, "经绑定调用，不需要额外密钥");
  assert.equal(w[0].quota_unit, "Neurons");
  assert.equal(w[0].quota_source, "provider_api", "额度来自官方定价页，属供应商实际数据");
});

t("未核实的资源不写入具体额度数字", () => {
  const unverified = AI_RESOURCE_CATALOG.filter((r) => r.status === "unverified");
  assert.ok(unverified.length >= 1, "应存在待核实资源");
  for (const r of unverified) {
    if (r.quota_source === "unknown") {
      assert.equal(r.quota_total ?? null, null, r.resource_key + " 待核实却填了额度");
      assert.equal(r.quota_remaining ?? null, null, r.resource_key + " 待核实却填了剩余");
    }
  }
});

t("C/D 类与未核实资源一律拿不到档案权限", () => {
  for (const r of AI_RESOURCE_CATALOG) {
    const clean = sanitizeResource(r);
    if (["C", "D"].includes(clean.cls)) {
      assert.equal(clean.archive_allowed, 0, clean.resource_key + " C/D 类不得有档案权限");
      assert.equal(clean.kv_context_allowed, 0);
    }
    if (clean.status === "unverified") {
      assert.equal(clean.archive_allowed, 0, clean.resource_key + " 未核实不得有档案权限");
    }
  }
});

t("sanitizeResource 会拒绝未登记的分类并降级为情报类", () => {
  const bad = sanitizeResource({ resource_key: "x", cls: "Z", archive_allowed: 1, kv_context_allowed: 1, quota_source: "magic" });
  assert.equal(bad.cls, "D");
  assert.equal(bad.archive_allowed, 0);
  assert.equal(bad.quota_source, "unknown");
});

t("自动化领取一律关闭（当前没有任何一家满足条件）", () => {
  for (const r of AI_RESOURCE_CATALOG) {
    assert.equal(sanitizeResource(r).auto_claim_allowed, 0, r.resource_key + " 不应允许自动领取");
  }
});

t("非供应商来源不得冒充精确剩余额度", () => {
  const manual = sanitizeResource({ resource_key: "m", cls: "A", status: "available", archive_allowed: 0, quota_source: "manual", quota_total: 100, quota_remaining: 80 });
  assert.equal(manual.quota_remaining, 80, "人工录入允许带剩余值");
  const est = sanitizeResource({ resource_key: "e", cls: "A", status: "available", archive_allowed: 0, quota_source: "estimated", quota_total: 100, quota_remaining: 80 });
  assert.equal(est.quota_remaining, null, "估算不得填剩余值");
  const unk = sanitizeResource({ resource_key: "u", cls: "A", status: "available", archive_allowed: 0, quota_source: "unknown", quota_remaining: 42 });
  assert.equal(unk.quota_remaining, null, "未知来源不得有剩余值");
});

t("额度来源标签五种都可区分", () => {
  assert.equal(quotaSourceLabel("provider_api"), "供应商实际数据");
  assert.equal(quotaSourceLabel("local_usage"), "LifeOS 本地统计");
  assert.equal(quotaSourceLabel("manual"), "人工录入");
  assert.equal(quotaSourceLabel("estimated"), "系统估算");
  assert.equal(quotaSourceLabel("nonsense"), "未知/待核实");
});

t("本地用量只标注为本地统计并说明范围", () => {
  const w = withLocalUsage({}, { calls: 3, prompt_tokens: 100, completion_tokens: 40, cost_cny: 0.01 });
  assert.equal(w.local_calls, 3);
  assert.equal(w.local_tokens, 140);
  assert.match(w.local_scope_note, /仅统计经过 LifeOS Gateway/);
});

t("提醒能识别待签到、即将过期、待核实与额度不足", () => {
  const now = Date.parse("2026-11-01T12:00:00Z");
  const rows = [
    { resource_key: "a", name: "签到项", checkin_supported: "yes", next_claim_at: "2026-11-01T00:00:00Z", status: "available", quota_source: "unknown" },
    { resource_key: "b", name: "将过期", status: "available", expires_at: "2026-11-05T00:00:00Z", quota_source: "unknown" },
    { resource_key: "c", name: "待核实", status: "unverified", quota_source: "unknown" },
    { resource_key: "d", name: "额度低", status: "available", quota_source: "provider_api", quota_total: 100, quota_remaining: 10 }
  ];
  const kinds = computeReminders(rows, now).map((x) => x.type);
  assert.ok(kinds.includes("checkin_due"));
  assert.ok(kinds.includes("expiring"));
  assert.ok(kinds.includes("unverified"));
  assert.ok(kinds.includes("quota_low"));
});

t("周期待核实时不编造下次领取时间", () => {
  const now = Date.parse("2026-11-01T12:00:00Z");
  const rows = [{ resource_key: "x", name: "无周期", checkin_supported: "待核实", checkin_cycle: "待核实", next_claim_at: null, status: "available", quota_source: "unknown" }];
  const out = computeReminders(rows, now);
  assert.ok(!out.some((r) => r.type === "checkin_due"), "没有官方周期依据就不该产生可领取提醒");
});

t("档案政策：所有免费模型可读档案，Qwen 仍不进自动档案链", () => {
  assert.equal(ARCHIVE_POLICY.allow_all_free, true);
  assert.equal(providerArchiveGate("workersai"), true);
  assert.equal(providerArchiveGate("deepseek"), true);
  assert.equal(providerArchiveGate("groq"), true);
  assert.equal(providerArchiveGate("openrouter"), true);
  assert.equal(providerArchiveGate("radeon"), true);
  assert.equal(providerArchiveGate("radeon_qwen"), true);
  assert.equal(providerArchiveGate("not_in_catalog"), false, "目录缺项必须拒绝（fail closed）");

  const pool = modelsForTask("light", { archiveContext: true, needJson: true });
  assert.ok(pool.some((m) => m.provider === "zhipu"), "政策允许免费模型读档案");
  assert.ok(pool.some((m) => m.provider === "groq"));
  assert.ok(pool.some((m) => m.provider === "radeon"));
  assert.ok(!pool.some((m) => m.provider === "radeon_qwen"), "Qwen 手动专用，不进自动档案链");
  for (const m of pool) assert.ok(providerArchiveGate(m.provider), "模型池泄漏：" + m.provider);

  const qwen = AI_MODEL_POOL.find((m) => m.provider === "radeon_qwen");
  assert.equal(qwen.archiveAllowed, false);
  assert.equal(qwen.archiveManualOnly, true);
  const thirdParty = AI_MODEL_POOL.filter((m) => !["workersai", "deepseek", "radeon"].includes(m.provider));
  assert.ok(thirdParty.length >= 6, "配置向导需要这些提供商在池子里可见");
  assert.ok(thirdParty.every((m) => m.archiveAllowed === false), "模型条目的静态标记仍保留，运行时由政策放行");

  const noCtx = modelsForTask("light", { archiveContext: false, needJson: false });
  assert.ok(noCtx.some((m) => m.provider === "groq"));
  assert.ok(noCtx.some((m) => m.provider === "radeon"));
});

t("免费额度目录覆盖 13 个模型（含三个本机网关），且每个都有核实日期", () => {
  assert.equal(FREE_MODEL_QUOTAS.length, 13);
  const keys = new Set();
  for (const q of FREE_MODEL_QUOTAS) {
    assert.ok(q.key && !keys.has(q.key), "key 缺失或重复：" + q.key);
    keys.add(q.key);
    assert.ok(q.display && q.provider && q.model);
    // 本机网关（workbuddy/qwen_gw）没有官方公开来源页，source_url 允许为空；其余必须有 https 来源。
    if (q.source_url) assert.ok(/^https:\/\//.test(q.source_url), "来源必须是 https：" + q.key);
    else assert.ok(["workbuddy-flash", "workbuddy-free", "qwen-gw-auto"].includes(q.key), "无来源只应发生在本机网关：" + q.key);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(q.verified_at), "缺少核实日期：" + q.key);
    assert.ok(["calls", "neurons", "usage", "rate_only"].includes(q.quota_kind));
    assert.ok(Array.isArray(q.roles) && q.roles.length >= 1);
  }
});

// 2026-11-18 官网复核改口径：魔搭「API-Inference 使用限制」页（文档数据 2026-11-17）
// 已经不再写"每日 2000 次"，改为魔粒兑换调用——注册登录 200 魔粒/日 + 绑定阿里云 50 魔粒/日，
// Qwen/Qwen3.8-Flash-Next 模型页写着「调用消耗 1 魔粒/次」。
// 这条测试跟着外部事实更新，不是放宽预期：断言反而更细（单位、来源、核实日期都钉住）。
t("魔搭按魔粒计：约 250 魔粒/日、1 魔粒≈1 次，当日有效", () => {
  const q = FREE_MODEL_QUOTAS.find((x) => x.key === "modelscope-free");
  assert.equal(q.quota_kind, "calls");
  assert.equal(q.daily_limit, 250, "官方日发 200+50 魔粒，本模型 1 魔粒/次");
  assert.equal(q.daily_unit, "次", "1 魔粒兑 1 次调用：额度池按「次」归类，魔粒口径写在 note 里");
  assert.equal(q.reset, "rolling24", "当日有效不是整点清零，别写成北京时间 0 点重置");
  assert.equal(q.verified_at, "2026-11-18");
  assert.match(q.source_url, /modelscope\.cn\/docs/);
  assert.match(q.note, /1 魔粒\/次/);
  assert.match(q.note, /单并发/, "官方只承诺保障单并发，批量必须串行");
});

t("Workers AI 三个模型共享 10000 neurons，没有单模型日限", () => {
  const w = FREE_MODEL_QUOTAS.filter((q) => q.provider === "workersai");
  assert.equal(w.length, 3);
  for (const q of w) {
    assert.equal(q.quota_kind, "neurons");
    assert.equal(q.daily_limit, 10000);
    assert.equal(q.shared_group, "workersai");
    assert.ok(q.rates.input > 0 && q.rates.output > 0);
  }
});

t("额度刷新按各自时区计算", () => {
  const now = Date.parse("2026-11-10T12:00:00Z"); // 北京 20:00
  const ms = FREE_MODEL_QUOTAS.find((q) => q.key === "modelscope-free");
  const or = FREE_MODEL_QUOTAS.find((q) => q.key === "openrouter-free");
  assert.equal(new Date(periodStart(now, ms)).toISOString(), "2026-11-09T16:00:00.000Z");
  assert.equal(new Date(periodStart(now, or)).toISOString(), "2026-11-10T00:00:00.000Z");
  // 魔搭的魔粒"当日有效、从发放时刻起 24 小时"，官方没有整点清零口径 → 不给假的清零时间。
  assert.equal(nextResetAt(now, ms), null);
  assert.equal(new Date(nextResetAt(now, or)).toISOString(), "2026-11-11T00:00:00.000Z");
});

t("额度计划能识别用尽与低余量，并排除用尽模型", () => {
  const now = Date.parse("2026-11-10T12:00:00Z");
  const rows = [];
  for (let i = 0; i < 260; i++) {   // 260 次 > 魔搭日发 250 魔粒，足够触发"今日用完"
    rows.push({ provider: "modelscope", model: "Qwen/Qwen3.8-Flash-Next", ts: new Date(now).toISOString(), prompt_tokens: 10, completion_tokens: 5 });
  }
  for (let i = 0; i < 50; i++) {
    rows.push({ provider: "openrouter", model: "openrouter/free", ts: new Date(now).toISOString(), prompt_tokens: 10, completion_tokens: 5 });
  }
  const plan = computeQuotaPlan(now, rows);
  const ms = plan.models.find((m) => m.key === "modelscope-free");
  const or = plan.models.find((m) => m.key === "openrouter-free");
  assert.equal(ms.state, "exhausted");
  assert.equal(or.state, "exhausted");
  assert.ok(!plan.recommendations.some((r) => r.model === "魔搭 Qwen3.8-Flash-Next" && r.task === "非档案批量改写"),
    "用尽的模型不应再被推荐批量");
});

t("Workers AI neurons 按官方费率估算（逐行取当时模型名的费率）", () => {
  const now = Date.parse("2026-11-10T12:00:00Z");
  const rows = [{
    provider: "workersai",
    model: "@cf/meta/llama-3.1-8b-instruct-fp8",
    ts: new Date(now).toISOString(),
    prompt_tokens: 1000000,
    completion_tokens: 0
  }];
  const plan = computeQuotaPlan(now, rows);
  const llama = plan.models.find((m) => m.key === "workersai-llama");
  // 换名前的历史行必须按 -fp8 的老费率（13,778）算，不能拿 -fast 的新单价重算历史
  assert.equal(llama.used, 13778, "历史行按当时的模型名取费率，实际 " + llama.used);
  assert.equal(llama.state, "exhausted");
});

t("换模型名之后：新旧两个模型名的用量都进同一个共享池，各按各的费率", () => {
  const now = Date.parse("2026-11-18T12:00:00Z");
  const rows = [
    // 换名后的新行：入 1M × 4,119 + 出 1M × 34,868
    { provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast", ts: new Date(now).toISOString(), ok: 1, prompt_tokens: 1000000, completion_tokens: 1000000, token_source: "api" },
    // 换名前的老行：入 1M × 13,778 + 出 0
    { provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8", ts: new Date(now).toISOString(), ok: 1, prompt_tokens: 1000000, completion_tokens: 0, token_source: "api" }
  ];
  const llama = computeQuotaPlan(now, rows).models.find((m) => m.key === "workersai-llama");
  assert.equal(llama.used, 4119 + 34868 + 13778, "两个名字的用量都要算进这一个通道，实际 " + llama.used);
});

t("额度已用只算成功行：429/timeout 不占魔搭的魔粒日额", () => {
  const now = Date.parse("2026-11-17T12:00:00Z");
  const rows = [];
  for (let i = 0; i < 100; i++) {
    rows.push({
      provider: "modelscope", model: "Qwen/Qwen3.8-Flash-Next", ts: new Date(now).toISOString(),
      ok: 0, error_code: "http_429", prompt_tokens: 0, completion_tokens: 0, token_source: "unavailable"
    });
  }
  for (let i = 0; i < 12; i++) {
    rows.push({
      provider: "modelscope", model: "Qwen/Qwen3.8-Flash-Next", ts: new Date(now).toISOString(),
      ok: 1, prompt_tokens: 200, completion_tokens: 40, token_source: "api"
    });
  }
  const ms = computeQuotaPlan(now, rows).models.find((m) => m.key === "modelscope-free");
  assert.equal(ms.used, 12, "失败行不能把次数池撑高，实际 " + ms.used);
  assert.equal(ms.failed_calls_not_counted, 100, "被排除的失败行要如实给个数，面板才说得清");
  assert.equal(ms.used_estimated_calls, 0, "供应商回了 usage 就不算估算");
});

t("估算 token 照常计入 neurons，但必须留「含估算」的计数", () => {
  const now = Date.parse("2026-11-17T12:00:00Z");
  const rows = [
    { provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8", ts: new Date(now).toISOString(), ok: 1, prompt_tokens: 1000, completion_tokens: 100, token_source: "api" },
    { provider: "workersai", model: "@cf/meta/llama-3.1-8b-instruct-fp8", ts: new Date(now).toISOString(), ok: 1, prompt_tokens: 1000, completion_tokens: 100, token_source: "estimated" }
  ];
  const llama = computeQuotaPlan(now, rows).models.find((m) => m.key === "workersai-llama");
  // 两行各 pin=1000/pout=100：rates 输入 13778 / 输出 26128 neurons 每 1M tokens
  // → (2000×13778 + 200×26128)/1e6 = 32.78 → usedValue 按整数 neuron 取整 = 33
  assert.equal(llama.used, 33, "两次调用的 neurons 都要算进去（neurons 取整）");
  assert.equal(llama.used_estimated_calls, 1, "其中 1 次是估算，面板要能写出来");
});

t("额度分组不跨单位加总，共享池上限只算一次", () => {
  const g = groupQuotaPools([
    { key: "a", display: "A", limit: 2000, used: 100, limit_unit: "次" },
    { key: "b", display: "B", limit: 50, used: 10, limit_unit: "次" },
    { key: "c", display: "C", limit: 10000, used: 400, limit_unit: "neurons", shared_group: "workersai" },
    { key: "d", display: "D", limit: 10000, used: 600, limit_unit: "neurons", shared_group: "workersai" },
    { key: "e", display: "E", limit: 10, used: 1.5, limit_unit: "USD 等值", shared_group: "radeon" },
    { key: "f", display: "F", limit: 10, used: 0.5, limit_unit: "USD 等值", shared_group: "radeon" },
    { key: "x", display: "X", limit: null, used: 3, limit_unit: "次" }
  ]);
  const byUnit = {};
  for (const x of g) (byUnit[x.unit] || (byUnit[x.unit] = [])).push(x);
  assert.equal(byUnit["次"].length, 2, "两个独立次数池不能并成一个");
  assert.ok(!g.some((x) => x.unit === "次" && x.limit === 2050), "不能把不同池子的上限加起来");
  const nei = byUnit["neurons"];
  assert.equal(nei.length, 1, "Workers AI 共享池必须合成一组");
  assert.equal(nei[0].limit, 10000, "共享池上限不能加成 20000");
  assert.equal(nei[0].used, 1000, "共享池用量应是成员之和");
  assert.equal(nei[0].pct, 10);
  assert.equal(byUnit["USD 等值"][0].used, 2, "USD 共享池用量应合计");
  assert.equal(byUnit["USD 等值"][0].limit, 10, "USD 共享池上限只算一次");
  assert.ok(!g.some((x) => x.pools.some((p) => p.key === "x")), "没有日限额的池子不进分组");
});

t("真实额度目录分组后单位依然干净", () => {
  const plan = computeQuotaPlan(Date.parse("2026-11-17T12:00:00Z"), []);
  const groups = groupQuotaPools(plan.models);
  assert.ok(groups.length >= 3, "至少应有次数池 / neurons 池 / USD 池：" + groups.length);
  for (const g of groups) {
    assert.ok(["次", "neurons", "USD 等值"].includes(g.unit), "出现未知单位：" + g.unit);
    assert.ok(g.pct >= 0 && g.pct <= 100, "百分比越界：" + g.unit + " " + g.pct);
    assert.equal(g.limit, Math.max(...g.pools.map((p) => p.limit)), "组内上限应是池子上限的最大值：" + g.unit);
  }
  const neurons = groups.filter((x) => x.unit === "neurons");
  assert.equal(neurons.length, 1);
  assert.equal(neurons[0].limit, 10000);
  assert.equal(neurons[0].pools.length, 3, "Workers AI 三个模型应挂在同一组下");
  // U-058：池子要带窗口内调用次数，前端靠它把 neurons 折算成「约 N 次」
  assert.ok("calls" in neurons[0], "共享池分组必须带 calls（窗口内调用次数）");
  assert.ok(plan.models.every((m) => "window_calls" in m), "每个通道要带 window_calls");
});

t("缺失的睡眠/心率不能冒充 0", () => {
  const f = fallbackInsight({ steps: 1000, active_energy_kcal: 100 }, {}, {});
  assert.ok(!f.bullets.some((x) => x.indexOf("睡眠") >= 0));
  assert.ok(!f.bullets.some((x) => x.indexOf("静息心率") >= 0));
  assert.ok(f.bullets.some((x) => x.indexOf("步数") >= 0));
  assert.ok(f.bullets.some((x) => x.indexOf("活动热量") >= 0));
});

t("中文睡眠阶段与空来源也能归并", () => {
  const s = groupSleepByNight(
    ["1:00:00", "2:00:00", "30:00", "5:00"],
    ["2026-11-11T23:00:00+08:00", "2026-11-12T01:00:00+08:00", "2026-11-12T03:00:00+08:00", "2026-11-12T07:00:00+08:00"],
    [],
    ["深度睡眠", "核心睡眠", "清醒", "卧床"]
  );
  assert.equal(s["2026-11-11"].total_min, 180);
  assert.equal(s["2026-11-11"].deep_min, 60);
  assert.equal(s["2026-11-11"].core_min, 120);
});

t("睡眠总时长等于三个已取整阶段之和", () => {
  const s = groupSleepByNight(
    ["0:01:30", "0:01:30", "0:01:30"],
    ["2026-11-12T23:00:00+08:00", "2026-11-12T23:05:00+08:00", "2026-11-12T23:10:00+08:00"],
    [],
    ["深度睡眠", "快速动眼睡眠", "核心睡眠"]
  );
  assert.equal(s["2026-11-12"].deep_min, 2);
  assert.equal(s["2026-11-12"].rem_min, 2);
  assert.equal(s["2026-11-12"].core_min, 2);
  assert.equal(s["2026-11-12"].total_min, 6, "总时长必须等于 2+2+2，而不是原始 4.5 分钟取整");
});

t("静息心率只取 Watch 并按天平均", () => {
  const h = averageBySourceDate(
    [58, 60, 70],
    ["2026-11-11T08:00:00+08:00", "2026-11-11T20:00:00+08:00", "2026-11-11T09:00:00+08:00"],
    ["王石头的 Apple Watch", "王石头的 Apple Watch", "王石头的 iPhone"]
  );
  assert.equal(h["2026-11-11"], 59);
});

t("睡眠按夜晚归并，只算阶段，排除 Awake/InBed", () => {
  const s = groupSleepByNight(
    [3600, 7200, 1800, 300, 9999],
    ["2026-11-11T23:00:00+08:00", "2026-11-12T01:00:00+08:00", "2026-11-12T03:00:00+08:00", "2026-11-12T07:00:00+08:00", "2026-11-12T02:00:00+08:00"],
    ["王石头的 Apple Watch", "王石头的 Apple Watch", "王石头的 Apple Watch", "王石头的 Apple Watch", "王石头的 iPhone"],
    ["Deep", "Core", "Awake", "InBed", "Deep"]
  );
  assert.equal(s["2026-11-11"].total_min, 180);
  assert.equal(s["2026-11-11"].deep_min, 60);
  assert.equal(s["2026-11-11"].core_min, 120);
});

t("Watch 区间重叠的 iPhone 样本被丢弃", () => {
  const d = dedupeBySourceOverlap(
    [10, 15, 5, 4],
    ["2026-11-11T00:00:10+08:00", "2026-11-11T00:00:20+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00"],
    ["2026-11-11T00:01:00+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00", "2026-11-11T00:03:00+08:00"],
    ["王石头的 Apple Watch", "王石头的 iPhone", "王石头的 iPhone", "王石头的 Apple Watch"]
  );
  assert.equal(d["2026-11-11"], 19);
});

t("Watch 优先、iPhone 只补空档", () => {
  const d = dedupeSamplesBySource(
    [10, 15, 5, 4],
    ["2026-11-11T00:00:10+08:00", "2026-11-11T00:00:20+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00"],
    ["2026-11-11T00:01:00+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00", "2026-11-11T00:03:00+08:00"],
    ["王石头的 Apple Watch", "王石头的 iPhone", "王石头的 iPhone", "王石头的 Apple Watch"]
  );
  assert.equal(d["2026-11-11"], 19);
});

t("双来源样本按分钟桶去重，不重复相加", () => {
  const d = dedupeSamplesByDate(
    [10, 12, 5, 4],
    ["2026-11-11T00:00:10+08:00", "2026-11-11T00:00:30+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00"],
    ["2026-11-11T00:01:00+08:00", "2026-11-11T00:01:00+08:00", "2026-11-11T00:02:00+08:00", "2026-11-11T00:03:00+08:00"]
  );
  assert.equal(d["2026-11-11"], 21);
});

t("原始健康样本按北京日期分组求和", () => {
  const g = groupSamplesByDate(
    [13, 15, 233, 12, 9],
    ["2026-11-11T00:01:00+08:00", "2026-11-11T03:00:00+08:00", "2026-11-10T23:59:00+08:00", "2026年11月11日 08:00", "2026-11-10"]
  );
  assert.equal(g["2026-11-11"], 40);
  assert.equal(g["2026-11-10"], 242);
  assert.equal(sampleDate("2026-11-11T00:01:00+08:00"), "2026-11-11");
  const comma = groupSamplesByDate("13,15,233", "2026-11-11,2026-11-11,2026-11-10");
  assert.equal(comma["2026-11-11"], 28);
  assert.equal(comma["2026-11-10"], 233);
});

t("健康入库会把数组值求和后再校验", () => {
  const { metrics } = clampHealthMetrics({ steps: [13, 15, 233], active_energy_kcal: [12, 9, 8] });
  assert.equal(metrics.steps, 261);
  assert.equal(metrics.active_energy_kcal, 29);
  const empty = clampHealthMetrics({ steps: [] });
  assert.equal(empty.metrics.steps, undefined);
  const comma = clampHealthMetrics({ steps: "13, 15, 233" });
  assert.equal(comma.metrics.steps, 261);
});

t("健康入库会丢掉越界值并保留合法值", () => {
  const { metrics, dropped } = clampHealthMetrics({
    steps: -5,
    sleep_total_min: 400,
    resting_hr: 500,
    weight_kg: 70,
    spo2: 97
  });
  assert.equal(metrics.steps, undefined);
  assert.ok(dropped.includes("steps"));
  assert.equal(metrics.sleep_total_min, 400);
  assert.equal(metrics.resting_hr, undefined);
  assert.ok(dropped.includes("resting_hr"));
  assert.equal(metrics.weight_kg, 70);
  assert.equal(metrics.spo2, 97);
});

t("北京时间日期在 UTC 16:00 切日", () => {
  assert.equal(beijingDate(Date.parse("2026-11-10T15:30:00Z")), "2026-11-10");
  assert.equal(beijingDate(Date.parse("2026-11-10T16:30:00Z")), "2026-11-11");
});

t("模型不可用时的健康日报仍有数字和提醒", () => {
  const f = fallbackInsight(
    { sleep_total_min: 300, resting_hr: 72, steps: 3000 },
    { sleep_total_min: 420, resting_hr: 58, steps: 8000, n: 28 },
    { precipitation_mm: 5 }
  );
  assert.ok(f.bullets.length >= 3);
  assert.ok(f.bullets.some((x) => x.indexOf("睡眠") >= 0));
  assert.ok(f.flag.indexOf("睡眠不足") >= 0);
  assert.ok(f.evidence.some((x) => x.metric === "sleep_total_min"));
});

t("分指标基线：有效天数不足 7 天就不写 28 天均值", () => {
  const f = fallbackInsight(
    { sleep_total_min: 255, resting_hr: 77, steps: 9297 },
    { n: 7, sleep_n: 6, hr_n: 5, steps_n: 5, sleep_total_min: 315, resting_hr: 76, steps: 8050 },
    null
  );
  assert.ok(!f.bullets.some((x) => /28\s*日均值/.test(x)), "有效天数不足却写了均值：" + f.bullets.join(" | "));
  assert.ok(f.bullets.some((x) => x.indexOf("历史基线不足") >= 0));
  assert.equal(f.flag, "", "基线不足时不应触发睡眠不足提醒");
});

t("单个指标够 7 天时只给这个指标算均值", () => {
  const f = fallbackInsight(
    { sleep_total_min: 255, resting_hr: 77, steps: 9297 },
    { n: 7, sleep_n: 7, hr_n: 5, steps_n: 5, sleep_total_min: 315, resting_hr: 76, steps: 8050 },
    null
  );
  assert.ok(f.bullets.some((x) => x.indexOf("睡眠") >= 0 && x.indexOf("28 日均值") >= 0), "睡眠够 7 天却没有均值对比");
  assert.ok(!f.bullets.some((x) => x.indexOf("步数") >= 0 && x.indexOf("28 日均值") >= 0), "步数不够 7 天却算了均值");
});

t("每日守卫只认当天 07:00 之后的同步", () => {
  const now = Date.parse("2026-11-14T07:30:00+08:00");
  assert.equal(syncedToday("2026-11-14T07:00:00+08:00", now), true);
  assert.equal(syncedToday("2026-11-14T06:59:59+08:00", now), false, "凌晨那次不能把今天标记掉");
  assert.equal(syncedToday("2026-11-13T23:00:00+08:00", now), false, "昨天的不算今天");
  assert.equal(syncedToday(null, now), false);
  assert.equal(syncedToday("", now), false);
});

t("Health Auto Export 载荷能映射到 LifeOS 日聚合", () => {
  const m = mapAutoExportMetrics({
    data: {
      metrics: [
        { name: "step_count", units: "count", data: [{ date: "2026-11-09", qty: 8234 }] },
        { name: "resting_heart_rate", units: "bpm", data: [{ date: "2026-11-09", avg: 58 }] },
        { name: "sleep_analysis", units: "min", data: [{ date: "2026-11-09", asleep: 372, deep: 65, rem: 88, core: 219 }] },
        { name: "oxygen_saturation", units: "%", data: [{ date: "2026-11-09", avg: 0.97 }] },
        { name: "unknown_metric", data: [{ date: "2026-11-09", qty: 1 }] }
      ],
      workouts: []
    }
  });
  assert.equal(m.date, "2026-11-09");
  assert.equal(m.metrics.steps, 8234);
  assert.equal(m.metrics.resting_hr, 58);
  assert.equal(m.metrics.sleep_total_min, 372);
  assert.equal(m.metrics.sleep_deep_min, 65);
  assert.equal(m.metrics.spo2, 97);
  assert.equal(m.metrics.unknown_metric, undefined);
});

(async () => {
  // 回归：Shortcuts 不返回 sleep_sources 键时，睡眠仍必须入库（之前整段被丢弃）
  const r = await healthIngestSamples({ DB: {} }, {
    dry_run: true,
    sleep_durations: ["2:00:00", "0:30:00", "1:00:00"],
    sleep_starts: ["2026-11-12T01:00:00+08:00", "2026-11-12T03:00:00+08:00", "2026-11-12T03:30:00+08:00"],
    sleep_categories: ["核心睡眠", "清醒", "卧床"]
  });
  assert.equal(r.ok, true, "缺少 sleep_sources 不应导致 no_dated_samples");
  assert.equal(r.sleep["2026-11-11"].total_min, 120, "清醒/卧床不能算进睡眠");
  assert.equal(r.diagnostics.sleep.awake_min, 30);
  assert.equal(r.diagnostics.sleep.inbed_min, 60);
  assert.equal(r.diagnostics.sleep.category_counts["核心睡眠"], 1);
  n++;
  // 异步用例必须串行 await，而且要专用注册器：文件顶上那个 t() 是同步的，
  // 把 async 用例交给它会立刻打印 ok、断言稍后才炸——等于假绿（本文件踩过一次）。
  // 这几条还要临时接管 globalThis.fetch，并行会互相覆盖 mock。
  const ta = async (name, fn) => {
    try { await fn(); n++; console.log("  ok - " + name); }
    catch (e) { console.log("  FAIL - " + name + "\n    " + (e && e.message)); process.exitCode = 1; }
  };

await ta("OpenRouter 已用量优先读官方接口，读不到才回落台账并如实标注来源", async () => {
  const realFetch = globalThis.fetch;
  const env = {
    OPENROUTER_API_KEY: "sk-or-test-0123456789012345678901234567890",
    DB: {
      prepare: () => ({
        bind() { return this; },
        async all() {
          // 台账里只有 3 次成功调用，和官方口径（比如 17 次）本来就不一样
          return { results: [
            { provider: "openrouter", model: "openrouter/free", ts: new Date().toISOString(), ok: 1, prompt_tokens: 10, completion_tokens: 5, token_source: "api" },
            { provider: "openrouter", model: "openrouter/free", ts: new Date().toISOString(), ok: 1, prompt_tokens: 10, completion_tokens: 5, token_source: "api" },
            { provider: "openrouter", model: "openrouter/free", ts: new Date().toISOString(), ok: 1, prompt_tokens: 10, completion_tokens: 5, token_source: "api" }
          ] };
        }
      })
    }
  };
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      data: { free_model_daily_requests: { used: 17, limit: 50, remaining: 33 } }
    }), { status: 200, headers: { "content-type": "application/json" } });
    const plan = await buildFreeQuotaPlan(env, Date.now());
    const or = plan.models.find((m) => m.key === "openrouter-free");
    assert.equal(or.used, 17, "有官方数字就用官方的，不能用台账的 3");
    assert.equal(or.limit, 50);
    assert.equal(or.remaining, 33);
    assert.equal(or.used_source, "official", "面板要能说出这个数来自官方");

    // 官方接口挂了：回落到台账，并且不许冒充官方
    globalThis.fetch = async () => new Response("bad gateway", { status: 502 });
    const plan2 = await buildFreeQuotaPlan(env, Date.now());
    const or2 = plan2.models.find((m) => m.key === "openrouter-free");
    assert.equal(or2.used, 3, "读不到官方数字时退回台账口径");
    assert.equal(or2.used_source, "ledger", "回落时必须如实标注来源");

    // 没配 Key：直接走台账，连请求都不发
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("{}", { status: 200 }); };
    const plan3 = await buildFreeQuotaPlan({ ...env, OPENROUTER_API_KEY: "" }, Date.now());
    assert.equal(called, false, "没配 Key 就不该打官方接口");
    assert.equal(plan3.models.find((m) => m.key === "openrouter-free").used_source, "ledger");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await ta("魔搭剩余读官方魔粒余额，已用仍按本地台账（两个数各说各的事）", async () => {
  const realFetch = globalThis.fetch;
  const env = {
    MODELSCOPE_API_KEY: "ms-test-token-012345678901234567890",
    DB: {
      prepare: () => ({
        bind() { return this; },
        async all() {
          return { results: [
            { provider: "modelscope", model: "Qwen/Qwen3.8-Flash-Next", ts: new Date().toISOString(), ok: 1, prompt_tokens: 200, completion_tokens: 40, token_source: "api" },
            { provider: "modelscope", model: "Qwen/Qwen3.8-Flash-Next", ts: new Date().toISOString(), ok: 1, prompt_tokens: 200, completion_tokens: 40, token_source: "api" }
          ] };
        }
      })
    }
  };
  try {
    globalThis.fetch = async (url) => String(url).indexOf("magicubes/balance") >= 0
      ? new Response(JSON.stringify({ success: true, data: { total_balance: 249, available_balance: 249, frozen_amount: 0 } }), { status: 200 })
      : new Response("{}", { status: 404 });
    const ms = (await buildFreeQuotaPlan(env, Date.now())).models.find((m) => m.key === "modelscope-free");
    assert.equal(ms.used, 2, "「已用」还是我们台账里的成功次数");
    assert.equal(ms.official_remaining, 249, "「剩余」要用官方余额，不能拿 250-2 推算");
    assert.equal(ms.used_source, "official_remaining");

    // 接口挂了：不许把推算值标成官方值
    globalThis.fetch = async () => new Response("nope", { status: 500 });
    const ms2 = (await buildFreeQuotaPlan(env, Date.now())).models.find((m) => m.key === "modelscope-free");
    assert.equal(ms2.official_remaining, undefined, "读不到就不编一个官方数出来");
  } finally {
    globalThis.fetch = realFetch;
  }
});

await ta("魔搭每日高水位：只升不写是错误，持平不写是节流，结论句要用事实说话", async () => {
  const { recordBalancePeak, balanceTrend } = await import("../src/free-quota.js");
  const day = (offset) => new Date(Date.now() + 8 * 3600 * 1000 - offset * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const mkKV = () => ({
    map: {},
    async get(k, type) { const v = this.map[k]; if (v == null) return null; return type === "json" ? JSON.parse(v) : v; },
    async put(k, v) { this.map[k] = v; }
  });
  const kv = mkKV();

  // 第一天：250 写入；同一天内 249（只会因调用下降）不覆盖高水位
  const h1 = await recordBalancePeak({ KV: kv }, 250, new Date(day(1)).getTime() - 8 * 3600 * 1000);
  const h2 = await recordBalancePeak({ KV: kv }, 249, new Date(day(1)).getTime() - 8 * 3600 * 1000 + 3 * 3600 * 1000);
  assert.equal(Object.keys(h2).length, 1, "同一天没有新高水位就不新增键");
  assert.equal(h2[Object.keys(h2)[0]].peak, 250, "高水位取当天见过的最大值");

  // 第二天回到满额线（271 ≥ 250*0.9）→ 两天都在线附近 → 判定"发放照旧到账"
  const h3 = await recordBalancePeak({ KV: kv }, 271, new Date(day(0)).getTime() - 8 * 3600 * 1000);
  assert.equal(Object.keys(h3).length, 2, "第二天有自己的键");
  const rose = balanceTrend(h3, 250);
  assert.ok(rose && rose.rose === true, "两天都回到满额线才判定 rose");
  assert.equal(rose.refilled_days, 2);
  assert.ok(rose.text.indexOf("没有可做的动作") > 0, "到账的结论句要说『签到没有可做的动作』");

  // 从没回到 250 附近（哪怕在涨）→ 不算 rose：涨可能只是混进来的长期魔粒
  const risingButNeverRefilled = balanceTrend({
    [day(2)]: { peak: 40 }, [day(1)]: { peak: 90 }, [day(0)]: { peak: 120 }
  }, 250);
  assert.ok(risingButNeverRefilled && risingButNeverRefilled.rose === false, "没回到满额线就不能说发放正常");
  assert.ok(risingButNeverRefilled.text.indexOf("没有回到过 250") > 0);
  assert.ok(risingButNeverRefilled.text.indexOf("modelscope.cn") > 0, "要给出手动核对的下一步");

  // 一个点不下结论
  assert.equal(balanceTrend({ [day(0)]: { peak: 250 } }, 250), null, "少于两天不给结论");
  assert.equal(balanceTrend(null, 250), null, "没序列就不说话");

  // 最多留 7 天
  const kv2 = mkKV();
  let hist = null;
  for (let i = 8; i >= 0; i--) {
    hist = await recordBalancePeak({ KV: kv2 }, 300 + i, new Date(day(i)).getTime() - 8 * 3600 * 1000);
  }
  assert.ok(Object.keys(hist).length <= 7, "序列封顶 7 天，别无限长大");
});
  console.log("ai-resources: " + n + " tests passed");
})().catch((e) => {
  console.log("  FAIL - 缺 sleep_sources 时睡眠仍归并\n    " + e.message);
  process.exitCode = 1;
});
