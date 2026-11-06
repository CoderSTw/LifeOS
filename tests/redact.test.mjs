// 脱敏：发给外部路由模型的文本里不能出现人名、号码、金额。
// 分类只需要句式——"这是在问某个人的身份"，不需要知道是谁。
import assert from "node:assert/strict";
import { maskText } from "../src/redact.js";

let n = 0;
const ok = (label, fn) => { fn(); n++; console.log("ok -", label); };

const NAMES = ["张莉", "庄谨瑜", "团团"];

ok("人名替换成占位符（长名优先，避免被短名吃掉）", () => {
  assert.equal(maskText("张莉是我母亲", NAMES), "某人是我母亲");
  assert.equal(maskText("庄谨瑜最近怎么样", NAMES), "某人最近怎么样");
  assert.equal(maskText("团团和小王", NAMES), "某人和小王");
});

ok("手机号、证件号、邮箱先于普通数字被识别", () => {
  assert.equal(maskText("打 13812345678", NAMES), "打 【手机号】");
  assert.equal(maskText("身份证 110105199501011234", NAMES), "身份证 【证件号】");
  assert.equal(maskText("发到 abc@test.com", NAMES), "发到 【邮箱】");
});

ok("金额、日期、房号一律只留占位，不影响句式", () => {
  assert.equal(maskText("转了 2000 块，3 月 5 号还", NAMES), "转了 【数字】 块，【数字】 月 【数字】 号还");
});

ok("没有敏感信息时原样返回（避免过度替换）", () => {
  const s = "哈哈哈";
  assert.equal(maskText(s, NAMES), s);
  assert.equal(maskText("我今天很累", NAMES), "我今天很累");
});

ok("空输入/null 不炸", () => {
  assert.equal(maskText("", NAMES), "");
  assert.equal(maskText(null, NAMES), "");
});

console.log(`\n${n} 项通过`);
