// 单元测试：AI 资源目录的分层、额度来源、签到提醒与档案隔离。
// 全部使用合成数据，不涉及真实凭据与个人档案。
// 运行：node tests/ai-resources.test.mjs
import assert from "node:assert/strict";
import {
  AI_RESOURCE_CATALOG, RESOURCE_CLASS, sanitizeResource, computeReminders,
  quotaSourceLabel, canTouchArchive, withLocalUsage
} from "../src/ai-resources.js";
import { modelsForTask, providerArchiveGate, AI_MODEL_POOL } from "../src/ai-providers.js";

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

t("档案上下文只能落到目录放行的提供商", () => {
  assert.equal(providerArchiveGate("workersai"), true);
  assert.equal(providerArchiveGate("deepseek"), true);
  assert.equal(providerArchiveGate("groq"), false);
  assert.equal(providerArchiveGate("openrouter"), false);
  assert.equal(providerArchiveGate("not_in_catalog"), false, "目录缺项必须拒绝（fail closed）");
  for (const m of modelsForTask("light", { archiveContext: true })) {
    assert.ok(canTouchArchive({ archive_allowed: 1, status: "available" }));
    assert.ok(providerArchiveGate(m.provider), "模型池泄漏：" + m.provider);
  }
});

t("第三方提供商即使有 Key 也进不了档案调用链（radeon 为明确豁免）", () => {
  const archiveProviders = ["workersai", "deepseek", "radeon"];
  const pool = modelsForTask("light", { archiveContext: true, needJson: true });
  assert.ok(pool.every((m) => archiveProviders.includes(m.provider)),
    "带档案上下文时只能落到目录放行的提供商");
  // V5.2：第三方模型进入模型池（可被配置），默认都不允许接触档案；
  // 2026-11-10 只有 radeon 由所有者明确授权，作为逐批豁免。
  const thirdParty = AI_MODEL_POOL.filter((m) => !["workersai", "deepseek", "radeon"].includes(m.provider));
  assert.ok(thirdParty.length >= 6, "配置向导需要这些提供商在池子里可见");
  assert.ok(thirdParty.every((m) => m.archiveAllowed === false), "未获豁免的第三方条目一律 archiveAllowed=false");
  assert.ok(thirdParty.every((m) => providerArchiveGate(m.provider) === false), "资源目录闸门也必须是否");
  assert.equal(providerArchiveGate("radeon"), true, "radeon 已获明确授权的档案权限");
  const radeon = AI_MODEL_POOL.find((m) => m.provider === "radeon");
  assert.equal(radeon.archiveAllowed, true);
  assert.equal(radeon.model, "env:RADEON_MODEL");
  const qwen = AI_MODEL_POOL.find((m) => m.provider === "radeon_qwen");
  assert.equal(qwen.archiveAllowed, false, "Qwen 通用通道不读档案");
  assert.equal(qwen.model, "env:RADEON_QWEN_MODEL");
  assert.equal(providerArchiveGate("radeon_qwen"), false);
  assert.ok(!pool.some((m) => m.provider === "radeon_qwen"), "带档案上下文时不得落到 Qwen");
  const noCtx = modelsForTask("light", { archiveContext: false, needJson: false });
  assert.ok(noCtx.some((m) => m.provider === "groq"), "通用问题才可能用到第三方免费池（仍受网关开关约束）");
  assert.ok(noCtx.some((m) => m.provider === "radeon"), "radeon 也应出现在免费池");
});

console.log("ai-resources: " + n + " tests passed");
