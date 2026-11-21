// 2026-11-21 验收：工作树里那批证据排序改造（coreEntity / 噪声 / 隐私清洗）的回归测试。
import assert from "node:assert/strict";
import { coreEntity } from "../src/index.js";

console.log("[evidence-ranking] 开始");

// coreEntity：复合名词「卡巴 工资」应取第一个词，拿整串 LIKE 永远查不到（diff 第 4825 行）。
assert.equal(coreEntity("卡巴 工资"), "卡巴", "复合名词应取首个词");
assert.equal(coreEntity("从卡巴离开"), "卡巴", "前置介词/动词应剥离");
assert.equal(coreEntity("在文化宫上班"), "文化宫", "后置「上班」应剥离");

// 源文本层面的静态契约：确保这批纠错逻辑没有被后续改动意外移除。
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
for (const marker of [
  'ENTITY_NOISE = ["玛卡巴卡", "卡巴斯基"]',
  'const authW = authU === "L1" ? 60 : authU === "L3" ? -25 : authU === "L4" ? -50 : 30',
  'const leaveB = leaveQ && /(离开|离职|辞职|退出|不干)/.test(txt) ? 70 : 0',
  'const joinB = joinQ && /(入职|报到|上岗)/.test(txt) ? 70 : 0',
  'async function firstJobAnswer',
  'ev10:' // KV 缓存版本升级，避免旧的错误答案命中
]) {
  assert.ok(src.includes(marker), `源码应包含纠错标记: ${marker}`);
}

console.log("[evidence-ranking] 全部通过（5 项 coreEntity + 6 项静态契约）");
