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
const need = ["精确到日", "armDeleteEvent", "danger-soft", "min-width:700px",
  "backdrop-filter:saturate(180%) blur(22px)", "--safe-t:env(safe-area-inset-top",
  "dialog.ev-dialog[open]", ".cat-chips{display:flex", "body.kbd-open .dock",
  "#input:focus{outline:none;box-shadow:none", "min-height:48px;outline:none",
  "--btn-face:rgba(255,255,255,0)", "blur(26px) brightness(1.05)", "inset 0 1px 1px var(--btn-hi),var(--btn-sh)",
  "--wide-left:clamp(300px,39%,340px)", "body.posture-wide .tpage{", 'id="wideSet"',
  "body.posture-wide.set-open #app,body.posture-wide.sess-open #app{transform:none!important;filter:none!important}",
  ".drawer.sess{", "signFor(d)", "setOpen || sessOpen", "drawerOpenedAt",
  'id="sessQ"', "sessDayLabel(", "deleteSession(", "set-entry", "--st-err-bg:",
  'id="aiToggle"', "aria-pressed", "mode: aiMode ? 'ai' : 'normal'",
  // 2026-11-23：AI 详答胶囊文案改恒定（状态靠底色+aria-pressed，不再拼「· 开」），
  // 这里钉的是新版状态样式与可达性标签，别退回旧文案。
  '.ai-toggle[aria-pressed="true"]', "aria-label=\"AI 详答开关\"", "联网 · ", "通用回答 · 未查档案"];
const gone = ["duoHint", 'id="today"', "todayItems", "loadToday", "dh-tx",
  "tabbar", "tab-btn", "tabToday", "tabExercise", "tabSettings", "--tab-h",
  "--btn-face:#F6F7F9", "--btn-rim:rgba(255,255,255,.62)", "0 6px 18px rgba(20,22,28",
  "--btn-face:rgba(120,132,152", "saturate(160%) blur(10px)",
  "--btn-face:rgba(255,255,255,.62)", "backdrop-filter:blur(8px)",
  "--btn-face:rgba(255,255,255,.28)", "backdrop-filter:blur(18px)",
  "exStrip", "ex-strip", "exHint", "exStripOpen", "body.posture-wide .scrim{display:none}"];
const missing = need.filter((k) => !MOBILE_HTML.includes(k));
const stillThere = gone.filter((k) => MOBILE_HTML.includes(k));
console.log("build " + MOBILE_BUILD + "，内联脚本 " + blocks.length + " 段（最大 " + sizes[maxI] + " 字节），语法 " + (bad ? bad + " 段失败" : "全部 OK"));
console.log("关键标记缺失: " + (missing.length ? missing.join(" / ") : "无") + "；应删未删: " + (stillThere.length ? stillThere.join(" / ") : "无"));
if (bad || missing.length || stillThere.length) process.exit(1);
