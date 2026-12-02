// 2026-11-06 待确认板块重设计：分组逻辑 + 页面文案 + 内联脚本真跑一遍。
// 教训：语法检查通过不等于能跑。第一版用 toString() 注入函数，语法 OK、页面却
// 抛 ReferenceError，卡片整屏不渲染。所以这里直接用真实 DOM 桩执行线上脚本。
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { MOBILE_HTML } from "../src/mobile-page.js";

// 分组函数写在内联脚本里（浏览器真正跑的那份）。用标记把源码原样取出求值，
// 测的就是线上代码，不是副本。
function cardGroupFns() {
  const a = MOBILE_HTML.indexOf('/* CARD_GROUP_SRC_BEGIN */');
  const b = MOBILE_HTML.indexOf('/* CARD_GROUP_SRC_END */');
  assert.ok(a > 0 && b > a, "找不到分组函数标记");
  const src = MOBILE_HTML.slice(a, b);
  return new Function(src + '; return { groupConfirmCards: groupConfirmCards, cardGroupLabel: cardGroupLabel };')();
}
const { groupConfirmCards, cardGroupLabel } = cardGroupFns();

const make = (id, kind, path, at) => ({ id, kind, doc_path: path, created_at: at });

function sampleCards() {
  const cards = [
    {
      id: 94, kind: "user_report", original_text: "我的生日是哪天",
      ai_claim: "LifeOS你生于 1995-08-11复制", context_text: "用户在对话里标记",
      doc_path: null, doc_id: null, status: "pending", created_at: "2026-11-05 04:48:54"
    }
  ];
  for (let i = 0; i < 8; i++) {
    cards.push({
      id: 89 - i, kind: "fact_slice",
      original_text: "所以我初一初二成绩很差。\n但是初三回到河南，因为没人跟我玩",
      ai_claim: "但是初三回到河南，因为没人跟我玩",
      context_text: "点「对」只写进结构化索引，不写小抄",
      doc_path: "C:/Users/13071/Desktop/本地库/工作区/01_转换中/回忆录/王磊口述回忆录原话.md",
      doc_id: "doc_x", status: "pending", created_at: "2026-11-05 03:57:50"
    });
  }
  return cards;
}

// 最小 DOM 桩：够让内联脚本顶层跑完，并能真的调用 renderCards。
function runInlineScript() {
  const m = MOBILE_HTML.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, "找不到内联脚本");
  let code = m[1];
  const tail = /\}\)\(\);\s*$/;
  assert.ok(tail.test(code), "找不到 IIFE 结尾");
  code = code.replace(tail, `
  globalThis.__probe = {
    go: function (cards) {
      allCards = cards; taskTab = 'confirm';
      renderCards();
      return taskList.children.length;
    }
  };
})();`);

  function mk(tag) {
    return {
      tagName: String(tag || "div").toUpperCase(), children: [], style: {}, attrs: {},
      className: "", type: "", value: "", placeholder: "", textContent: "",
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      appendChild(c) { this.children.push(c); return c; },
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; },
      addEventListener() {}, removeEventListener() {},
      querySelector() { return mk("div"); }, querySelectorAll() { return []; },
      focus() {}, click() {}, remove() {}, insertBefore(c) { this.children.push(c); return c; },
      getContext() { return {}; }, contains() { return false; }
    };
  }
  const ids = {};
  const document = {
    getElementById(id) { return ids[id] || (ids[id] = mk("div")); },
    createElement: mk,
    createTextNode(t) { return { nodeType: 3, textContent: String(t) }; },
    querySelector() { return mk("div"); }, querySelectorAll() { return []; },
    body: mk("body"), documentElement: mk("html"), addEventListener() {}
  };
  const noopFetch = () => Promise.resolve({
    ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve("{}")
  });
  const sandbox = {
    document,
    window: {
      alert() {}, confirm() { return true; }, addEventListener() {},
      matchMedia() { return { matches: false, addEventListener() {}, addListener() {} }; }
    },
    sessionStorage: { getItem() { return "same"; }, setItem() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    location: { replace() {}, href: "", search: "" },
    navigator: { serviceWorker: { register() { return Promise.resolve(); } }, clipboard: { writeText() { return Promise.resolve(); } } },
    fetch: noopFetch,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    console, Promise, Date, Math, JSON, String, Number, Object, Array, RegExp, Error,
    encodeURIComponent, decodeURIComponent, URLSearchParams,
    Response: class {}, Headers: class {},
    crypto: { randomUUID: () => "x" },
    alert() {}, confirm() { return true; }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { timeout: 5000 });
  assert.ok(sandbox.__probe, "内联脚本没跑完");
  return sandbox.__probe;
}

test("同批同来源收成一组，纠错卡单独一组", () => {
  const cards = [
    make(89, 'fact_slice', 'C:/x/回忆录/王磊口述回忆录原话.md', '2026-11-05 03:57:51'),
    make(88, 'fact_slice', 'C:/x/回忆录/王磊口述回忆录原话.md', '2026-11-05 03:57:50'),
    make(94, 'user_report', null, '2026-11-05 04:48:54')
  ];
  const g = groupConfirmCards(cards);
  assert.equal(g.length, 2);
  assert.equal(g[0].label, '我的原话');
  assert.equal(g[0].cards.length, 2);
  assert.equal(g[0].src, '王磊口述回忆录原话');
  assert.equal(g[1].label, '我标记了不对');
  assert.equal(g[1].cards.length, 1);
});

test("不同来源或不同天不混在一组", () => {
  const g = groupConfirmCards([
    make(1, 'fact_slice', 'C:/x/a.md', '2026-11-05 03:00:00'),
    make(2, 'fact_slice', 'C:/x/b.md', '2026-11-05 03:00:00'),
    make(3, 'fact_slice', 'C:/x/a.md', '2026-11-06 03:00:00')
  ]);
  assert.equal(g.length, 3);
});

test("分组标签是人话，不是技术分类", () => {
  assert.equal(cardGroupLabel('fact_slice'), '我的原话');
  assert.equal(cardGroupLabel('user_report'), '我标记了不对');
  assert.equal(cardGroupLabel('other'), '待确认');
});

test("页面上不再出现工程黑话，换成你的动作", () => {
  assert.ok(!MOBILE_HTML.includes('确认后只写入结构化索引'));
  assert.ok(!MOBILE_HTML.includes('不写一页小抄'));
  assert.match(MOBILE_HTML, /记下正确答案/);
  assert.match(MOBILE_HTML, /记下这句/);
  // 2026-12-01 Owner 通令：注释性文字全删——「你的原话一个字都不改」这类
  // 保证式说明也在清除之列，断言反过来守它不再出现。
  assert.ok(!MOBILE_HTML.includes('你的原话一个字都不改'), "注释句已按 Owner 要求删除");
  assert.match(MOBILE_HTML, /展开其余/);
});

test("分组函数是内联脚本里的函数声明，不是 toString 注入", () => {
  assert.match(MOBILE_HTML, /function groupConfirmCards\(cards\)/);
  assert.match(MOBILE_HTML, /function cardGroupLabel\(kind\)/);
  assert.ok(!MOBILE_HTML.includes('var groupConfirmCards ='), "不该再用变量注入");
  assert.equal((MOBILE_HTML.match(/\$\{/g) || []).length, 0, "还有没被替换的模板插值");
});

test("内联脚本语法完整", () => {
  const blocks = MOBILE_HTML.match(/<script>[\s\S]*?<\/script>/g) || [];
  assert.ok(blocks.length >= 1, "找不到主内联脚本");
  for (const b of blocks) {
    const code = b.replace(/^<script>/, '').replace(/<\/script>$/, '');
    assert.doesNotThrow(() => new Function(code), "内联脚本有语法错误");
  }
});

test("内联脚本真能跑：9 张卡渲染不抛错（守上次整屏空白的事故）", () => {
  const probe = runInlineScript();
  const n = probe.go(sampleCards());
  assert.ok(n >= 3, "至少应渲染出组头与卡片，实际 " + n + " 个节点");
});
