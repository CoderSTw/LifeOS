// 回归：CRLF 的 Markdown 必须照常排版（U-034）
//
// 背景：2026-12-01 使用说明整篇没有排版——标题、列表全变成普通段落，`##`、`1.` 原样露出来。
// 根因不是样式，是 renderMd 只按 \n 切行，Windows 写的 md 每行尾部还留着 \r；
// JS 的 . 不匹配 \r、$ 又要求末尾，于是 `^(#{1,6})\s+(.*)$`、`^\s*([-*+]|\d+\.)\s+(.*)$` 全部失配。
// 这里用最小 DOM 桩把真实的 renderMd 跑一遍，断言 CRLF 正文能产出 h1/h2/ul/ol/hr。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const SRC = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");

function slice(from, to) {
  const a = SRC.indexOf(from);
  const b = SRC.indexOf(to, a);
  assert.ok(a > 0 && b > a, "在 mobile-page.js 里找不到片段：" + from);
  return SRC.slice(a, b);
}

class Node {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this._text = "";
    this.className = "";
    this.id = "";
    this.style = {};
    this.classList = { add: (c) => { this.className += " " + c; } };
  }
  appendChild(c) { this.children.push(c); return c; }
  set textContent(v) { this._text = v; this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
}

function build() {
  const document = {
    createElement: (t) => new Node(t),
    createTextNode: (t) => { const n = new Node("#text"); n._text = t; return n; }
  };
  const el = (tag, cls, txt) => {
    const n = new Node(tag);
    if (cls) n.className = cls;
    if (txt) n._text = txt;
    return n;
  };
  const BT = String.fromCharCode(96);
  const AI_HEAD = /分析|索引|摘要|解读|说明|注释|备注|校验|评估|归纳|提炼|总结|事实条目|附\s*录|AI\s*生成/;
  const AI_LINE = /^(注|说明|备注|AI|ai)[：:]/;
  const code = slice("  function mdInline(parent, text) {", "  var AI_HEAD") +
    slice("  function renderMd(text, box, opts) {", "  // ---------- 设置区结构");
  const fn = new Function("el", "BT", "AI_HEAD", "AI_LINE", "document", code + "\nreturn renderMd;");
  return fn(el, BT, AI_HEAD, AI_LINE, document);
}

const MD_CRLF = [
  "# 标题",
  "",
  "正文一段。",
  "",
  "## 第一章　小节",
  "",
  "1. 第一条",
  "2. 第二条",
  "",
  "- 要点甲",
  "- 要点乙",
  "",
  "---",
  "",
  "结尾。"
].join("\r\n");

test("CRLF 的 Markdown 能正常排版（标题/列表/分隔线）", () => {
  const renderMd = build();
  const box = new Node("div");
  renderMd(MD_CRLF, box, {});
  const tags = box.children.map((c) => c.tagName);
  assert.equal(tags.filter((t) => t === "h1").length, 1, "一级标题应渲染成 h1");
  assert.equal(tags.filter((t) => t === "h2").length, 1, "二级标题应渲染成 h2");
  assert.equal(tags.filter((t) => t === "ol").length, 1, "有序列表应渲染成 ol");
  assert.equal(tags.filter((t) => t === "ul").length, 1, "无序列表应渲染成 ul");
  assert.equal(tags.filter((t) => t === "hr").length, 1, "分隔线应渲染成 hr");
  const h2 = box.children.find((c) => c.tagName === "h2");
  assert.equal(h2.textContent, "第一章　小节", "标题文字不应残留 \\r 或 #");
  assert.doesNotMatch(box.textContent, /\r/, "渲染结果里不应残留回车符");
});

test("LF 与 CRLF 渲染结果一致", () => {
  const renderMd = build();
  const a = new Node("div"); renderMd(MD_CRLF, a, {});
  const b = new Node("div"); renderMd(MD_CRLF.replace(/\r\n/g, "\n"), b, {});
  assert.equal(a.children.map((c) => c.tagName).join(","), b.children.map((c) => c.tagName).join(","),
    "两种换行应产出同样的结构");
});

test("renderMd 入口已归一化换行（防止回退）", () => {
  assert.match(SRC, /replace\(\/\\r\\n\?\/g, '\\n'\)\.split\('\\n'\)/, "renderMd 应先把 CRLF/CR 归一化再切行");
  assert.doesNotMatch(SRC, /var lines = String\(text \|\| ''\)\.split\(\/\\n\/\)/, "旧的只切 \\n 的写法应已删除");
});
