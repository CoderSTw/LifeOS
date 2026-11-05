// D1 官方硬限制：LIKE/GLOB 模式最长 50 字节（含两侧 %）。
// 这条测试守的是"超长整词不会把整条检索打死"——线上症状是用户问一句长话，
// 档案库回"没查到"，实际是 SQL 被 D1 拒绝。
import assert from "node:assert/strict";
import { likeSafe, utf8Bytes, cleanTerm, LIKE_PATTERN_MAX_BYTES } from "../src/lifeos-kit.js";

let n = 0;
const ok = (label, fn) => { fn(); n++; console.log("ok -", label); };

ok("utf8Bytes：中文 3 字节、ASCII 1 字节", () => {
  assert.equal(utf8Bytes("母亲"), 6);
  assert.equal(utf8Bytes("mother"), 6);
  assert.equal(utf8Bytes(""), 0);
});

ok("likeSafe：剥掉 % 与 _ 与空白（防把查询变成全表匹配）", () => {
  assert.equal(likeSafe("百%度_  搜"), "百度搜");
  assert.equal(likeSafe(""), "");
  assert.equal(likeSafe(null), "");
});

ok("likeSafe：短词原样通过", () => {
  assert.equal(likeSafe("庄谨瑜"), "庄谨瑜");
  assert.equal(likeSafe("DeepSeek"), "DeepSeek");
});

ok("likeSafe：整条 LIKE 模式不超 50 字节（D1 硬线）", () => {
  const long = "我2013年到2019年在江汉大学学竹笛那几年的全部经历和细节";
  const s = likeSafe(long);
  assert.ok(utf8Bytes("%" + s + "%") <= 50, "模式必须 ≤ 50 字节，实测 " + utf8Bytes("%" + s + "%"));
  assert.ok(utf8Bytes(s) <= LIKE_PATTERN_MAX_BYTES);
});

ok("likeSafe：按字截断，绝不切出半个中文", () => {
  const s = likeSafe("母亲庄谨瑜金色港湾竹笛江汉大学青岛职工学校培训");
  assert.ok(!/[\uFFFD]/.test(s));
  for (const ch of s) assert.ok(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(ch), "全是完整汉字");
  assert.equal(s.length, 16);   // 48 字节 ÷ 3 = 16 个汉字
});

ok("likeSafe：纯 ASCII 预算 48 字节", () => {
  assert.equal(likeSafe("a".repeat(60)).length, 48);
});

ok("cleanTerm 走同一把尺子（两条检索链路不再各自漂）", () => {
  const long = "我2013年到2019年在江汉大学学竹笛那几年的全部经历和细节";
  assert.equal(cleanTerm(long), likeSafe(long));
});

console.log(`\n${n} 项通过`);
