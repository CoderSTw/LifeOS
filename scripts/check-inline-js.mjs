// 页面类改动的硬验证：整页内联 <script> 必须能编译（HTTP 200 不算验证）。
// 用法：node scripts/check-inline-js.mjs（在 LifeOS-Cloud 目录下跑）
import { MOBILE_HTML, MOBILE_BUILD } from "../src/mobile-page.js";

const blocks = [...MOBILE_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const sizes = blocks.map((b) => b.length);
const maxI = sizes.indexOf(Math.max(...sizes));
let bad = 0;
blocks.forEach((b, i) => {
  try {
    new Function(b);
  } catch (e) {
    bad++;
    console.log("FAIL 第 " + (i + 1) + " 段内联脚本（" + b.length + " 字节）: " + e.message);
    const ln = /line (\d+)/.exec(e.stack || "");
    if (ln) console.log("  出错行附近: " + b.split(/\r?\n/)[Number(ln[1]) - 1]);
  }
});
const need = ["#eventModal .modal-body", "white-space:normal", "精确到日", "armDeleteEvent", "danger-soft", "max-width:660px", "min-width:700px"];
const missing = need.filter((k) => !MOBILE_HTML.includes(k));
const stale = (MOBILE_HTML.match(/到日|到月|到年/g) || []).length;
console.log("build " + MOBILE_BUILD + "，内联脚本 " + blocks.length + " 段（最大 " + sizes[maxI] + " 字节），语法 " + (bad ? bad + " 段失败" : "全部 OK"));
console.log("关键标记缺失: " + (missing.length ? missing.join(" / ") : "无") + "；残留旧文案(到日/到月/到年): " + stale);
if (bad || missing.length) process.exit(1);
