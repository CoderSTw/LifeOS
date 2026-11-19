// 2026-11-19 · 确定性垃圾识别测试
// 夹具全部取生产 pinned_proposal 的真实串：右边那些"必须不是垃圾"的，
// 是第一版规则（允许 ≤2 个汉字）真实误伤过的三条事实——宁可漏判交给模型，不可误伤。
import assert from "node:assert/strict";
import { junkVerdict } from "../src/daily-batch.js";

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

const JUNK = [
  "371700201110000698",
  "湖北省武汉市",
  "拾光35岁",
  "Lea真实94年",
  "照片 2017-05 ～ 2026-09",
  "邮件 2017-08-23 ～ 2026-09-07",
  "2018-10-23 ～ 2019-02-15 共 4 封",
  "2019-05-02 ～ 2020-08-21 共 10 封",
  "2026-06-19 ~ 2026-11-03更新",
  "2014–2020活跃"
];

const REAL = [
  "2014-06-05 打钱 500",
  "2016-08首台iPhone",
  "2026-02-09注册Soundslice",
  "金色港湾",
  "你生于 1995-08-11",
  "文化宫于娜负责开班准备和学员手册发放",
  "2019 年在武汉购房",
  ""
];

try {
  await t("生产实测的 10 条垃圾全部判 drop", () => {
    for (const v of JUNK) {
      const r = junkVerdict(v);
      assert.ok(r, "漏判：" + v);
      assert.equal(r.verdict, "drop");
      assert.ok(r.score <= 10, "垃圾分数必须排到列表最后：" + v + " → " + r.score);
      assert.ok(r.why && r.why.length <= 20);
    }
  });

  await t("8 条真事实一条都不许误伤", () => {
    for (const v of REAL) assert.equal(junkVerdict(v), null, "误伤：" + v);
  });

  await t("证件号规则只认零汉字的整串（两个动词字就是事件）", () => {
    assert.ok(junkVerdict("371700201110000698"));
    assert.equal(junkVerdict("2014-06-05 打钱 500"), null);
    assert.equal(junkVerdict("13800138000 是修电脑的"), null);
  });

  await t("地名规则只吃纯行政区划，机构名要留下", () => {
    assert.ok(junkVerdict("湖北省武汉市"));
    assert.ok(junkVerdict("新乡县"));
    assert.equal(junkVerdict("新乡市总工会"), null, "机构名是他职业的一部分，不能当地名丢掉");
    assert.equal(junkVerdict("金色港湾"), null);
  });

  console.log("junk-verdict: " + n + " 项通过");
} finally {}
