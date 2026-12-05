// 手机视口高度基准（--app-h）校准（2026-12-05 Owner 报的 bug）
//
// 现象（两轮）：①打开主界面只有半屏，输入框停在一半、下半截空白，弹键盘才恢复；
//             ②修完第一版变成「还在上面，3/4 的位置」。
//
// 根因一：keyboardChrome 把「键盘收缩后的 visualViewport.height」当基准高度，还写进
//        localStorage，冷启动无条件采信（旧代码 `if (saved > 300) baseH = saved`）。
//        聚焦聊天框时 openKb 用实时 vv.height 覆盖一次，所以「弹一下键盘就好」。
// 根因二：第一版加的「超过屏幕 1.15 倍就压回屏幕高」把正确高度压小了——某些机型
//        window.screen 报的不是当前窗口尺寸，正确的 vv.height 比它大，一压就成 3/4 屏。
//
// 这个测试不渲染 DOM，而是把 mobile-page.js 里真实的 keyboardChrome 段取出来，
// 用假的 window/document/localStorage/定时器跑一遍，断言 --app-h 的实际取值。

import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// LIFEOS_PAGE_FILE 只给排查用：可以拿旧版本源码跑同一组断言，确认它们真的能抓到旧 bug。
const page = fs.readFileSync(
  process.env.LIFEOS_PAGE_FILE
    ? process.env.LIFEOS_PAGE_FILE
    : fileURLToPath(new URL("../src/mobile-page.js", import.meta.url)),
  "utf8"
);

const START = "(function keyboardChrome()";
const END = "\n  })();";
const s = page.indexOf(START);
assert.ok(s > 0, "找得到 keyboardChrome 段");
const e = page.indexOf(END, s);
assert.ok(e > s, "keyboardChrome 段有结尾");
const src = page.slice(s, e + END.length);

let n = 0, bad = 0;
const t = (name, fn) => {
  try { fn(); n++; console.log("  ok - " + name); }
  catch (err) { bad++; n++; console.log("  FAIL - " + name + "\n    " + (err && err.stack || err)); process.exitCode = 1; }
};

// ---- 假环境 ----------------------------------------------------------------

function makeEnv(opts) {
  const o = opts || {};
  const style = {};
  const store = Object.assign({}, o.store || {});
  let timers = [];
  let tid = 0;

  const bodyH = () => parseFloat(style["--app-h"]) || 0;

  const body = {
    style: {
      setProperty: (k, v) => { style[k] = v; },
      getPropertyValue: (k) => style[k] || "",
    },
    classList: { add() {}, remove() {}, contains() { return false; } },
    offsetHeight: 0,
    getBoundingClientRect: () => ({ height: bodyH() }),
  };

  const vv = {
    width: o.width || 393,
    height: o.height || 844,
    offsetTop: 0,
    offsetLeft: 0,
    scale: o.scale || 1,
    addEventListener(type, fn) { (win.__vv[type] = win.__vv[type] || []).push(fn); },
    scrollTo() {},
  };

  const win = {
    __vv: {},
    __ev: {},
    innerWidth: o.width || 393,
    innerHeight: o.height || 844,
    // screen 故意可以跟视口不一致：真机上折叠屏/分屏就会这样
    screen: o.screen || { width: 393, height: 852 },
    visualViewport: vv,
    navigator: { standalone: !!o.standalone },
    matchMedia: () => ({ matches: !!o.standalone, addEventListener() {}, addListener() {} }),
    scrollTo() {},
    addEventListener(type, fn) { (win.__ev[type] = win.__ev[type] || []).push(fn); },
  };

  const doc = {
    body,
    hidden: false,
    // 布局视口高度（body 该铺满的地方）
    documentElement: { clientHeight: o.layoutH || o.height || 844, clientWidth: o.width || 393 },
    addEventListener(type, fn) { (doc.__ev[type] = doc.__ev[type] || []).push(fn); },
    __ev: {},
  };

  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };

  const fakeSetTimeout = (fn) => { const id = ++tid; timers.push({ id, fn }); return id; };
  const fakeClearTimeout = (id) => { timers = timers.filter((x) => x.id !== id); };

  // eslint-disable-next-line no-new-func
  new Function("window", "document", "localStorage", "setTimeout", "clearTimeout", src)(
    win, doc, localStorage, fakeSetTimeout, fakeClearTimeout
  );

  const flush = () => {
    let guard = 0;
    while (timers.length && guard++ < 200) timers.shift().fn();
  };

  return {
    win, doc, vv, style, store, flush,
    appH: () => style["--app-h"] || "",
    fireWin(type) { (win.__ev[type] || []).forEach((f) => f({})); },
    fireVV(type) { (win.__vv[type] || []).forEach((f) => f({})); },
    fireDoc(type, target) { (doc.__ev[type] || []).forEach((f) => f({ target, preventDefault() {} })); },
    // 模拟 iOS：改视口高度并派发 resize（window + visualViewport 各一次）
    resize(h, w) {
      vv.height = h;
      if (w) { win.innerWidth = w; }
      win.innerHeight = h;
      doc.documentElement.clientHeight = h;
      this.fireWin("resize");
      this.fireVV("resize");
    },
    // iOS 键盘弹起：只有可视区变矮，布局视口不动（这是 iOS 与 Android 的关键差别）
    kbShrink(h) {
      vv.height = h;
      this.fireWin("resize");
      this.fireVV("resize");
    },
    // 只有可视区报了个离谱值（布局视口不动）
    vvOnly(h) {
      vv.height = h;
      this.fireWin("resize");
      this.fireVV("resize");
    },
  };
}

// ---- 用例 ------------------------------------------------------------------

t("1：冷启动用实时视口定高，localStorage 里的脏值不许把 body 压成半屏", () => {
  // 旧版本会在这里把 500（上次键盘收缩值）当基准，body 直接半个屏
  const env = makeEnv({ height: 844, store: { lifeos_viewport_base_h: "500" } });
  assert.equal(env.appH(), "844px", "--app-h 必须等于实时视口高");
  assert.ok(!("lifeos_viewport_base_h" in env.store), "旧脏值要顺手清掉，不能再被读回来");
});

t("2：任意输入框弹键盘（可视区缩到 500、布局视口不动）不能污染基准", () => {
  const env = makeEnv({ height: 844 });
  env.kbShrink(500);        // iOS 键盘弹出，但聚焦的不是聊天框（focused 仍为 false）
  env.flush();
  assert.equal(env.appH(), "844px", "键盘收缩值不是基准");
});

t("3：键盘收起长回 844 之后仍然是 844（只抬不降，不会来回抖）", () => {
  const env = makeEnv({ height: 844 });
  env.resize(500); env.flush();
  env.resize(844); env.flush();
  assert.equal(env.appH(), "844px");
});

t("4：聊天输入框聚焦时 body 贴键盘上沿，并跟着键盘动画继续调整", () => {
  const env = makeEnv({ height: 844 });
  env.vv.height = 500;
  env.fireDoc("focusin", { id: "input", tagName: "TEXTAREA" });
  assert.equal(env.appH(), "500px", "聚焦即贴住键盘上沿");
  env.resize(480);          // 键盘动画再走一帧
  assert.equal(env.appH(), "480px", "resize 期间继续跟随");
});

t("5：失焦后回到基准高度（不是键盘态那个 480）", () => {
  const env = makeEnv({ height: 844 });
  env.vv.height = 500;
  env.fireDoc("focusin", { id: "input", tagName: "TEXTAREA" });
  env.resize(480);
  env.fireDoc("focusout", { id: "input", tagName: "TEXTAREA" });
  env.resize(844);          // 键盘收起
  env.flush();
  assert.equal(env.appH(), "844px", "失焦恢复基准");
});

t("6：旋转到横屏（宽变了）允许基准变小，回竖屏再变回来", () => {
  const env = makeEnv({ height: 844 });
  env.resize(393, 844);     // 横屏：393 高
  env.flush();
  assert.equal(env.appH(), "393px", "横屏基准");
  env.resize(844, 393);     // 回竖屏
  env.flush();
  assert.equal(env.appH(), "844px", "竖屏基准");
});

t("7：离谱的高度不写进 --app-h", () => {
  const env = makeEnv({ height: 844 });
  env.vvOnly(0); env.flush();
  assert.equal(env.appH(), "844px", "0 高度忽略");
  env.vvOnly(120); env.flush();
  assert.equal(env.appH(), "844px", "120 高度忽略");
  env.vvOnly(5000); env.flush();
  const v = parseFloat(env.appH());
  assert.ok(v > 0 && v < 5000, "垃圾大值必须被压掉，实际 " + env.appH());
});

t("8：body 高度仍以 --app-h 为主、100dvh 兜底", () => {
  assert.ok(page.includes("height:100dvh;height:var(--app-h,100dvh)"), "CSS 回退链没被改坏");
});

// ---- 第二轮（3/4 屏）--------------------------------------------------------

t("9：可视区只报到 639（3/4 屏）时，主屏 App 按布局视口 852 铺满", () => {
  const env = makeEnv({ height: 639, layoutH: 852, screen: { width: 393, height: 852 }, standalone: true });
  assert.equal(env.appH(), "852px", "取布局视口/可视区较大值，不许只剩 3/4 屏");
});

t("10：screen 报的尺寸比真实视口小，也不许把正确高度压小", () => {
  // 折叠屏/分屏真机上 window.screen 可能报的是别的尺寸；正确的 844 被压成 639 就是 3/4 屏
  const env = makeEnv({ height: 844, layoutH: 844, screen: { width: 393, height: 639 }, standalone: true });
  assert.equal(env.appH(), "844px", "screen 只做兜底，不许当上限压正确值");
});

t("11：body 被算矮时自检会补满布局视口", () => {
  const env = makeEnv({ height: 844, layoutH: 844, standalone: true });
  // 模拟外部把 --app-h 写小了（旧版本残留/别的代码覆盖）
  env.style["--app-h"] = "600px";
  env.fireWin("pageshow");
  env.flush();
  assert.equal(env.appH(), "844px", "自检把 body 补满布局视口");
});

t("12：浏览器里（非主屏 App）仍以可视区为准，不取布局视口大值", () => {
  const env = makeEnv({ height: 700, layoutH: 844, standalone: false });
  assert.equal(env.appH(), "700px", "Safari 工具栏收起的大视口不能拿来当 body 高度");
});

t("13：诊断浮层要能在主屏 App 里打开（连点版本号 5 次）", () => {
  // 主屏 App 里没法敲 ?diag=1，必须有一条不用 URL 的入口，否则真机问题永远只能靠猜
  assert.ok(page.includes("localStorage.setItem('lifeos_diag', '1')"), "连点版本号写诊断标记");
  assert.ok(page.includes("localStorage.getItem('lifeos_diag') === '1'"), "门控认这个标记");
  assert.ok(page.includes("localStorage.removeItem('lifeos_diag')"), "浮层关闭时清标记");
  assert.ok(page.includes("['--app-h',"), "诊断面板里有 --app-h 一行");
  assert.ok(page.includes("layoutH=' + document.documentElement.clientHeight"), "诊断面板里有 layoutH");
});

t("14：iOS 把可视区整体上推（offsetTop>0）时 dock 要贴着键盘上沿，不能跑到屏幕上方", () => {
  const env = makeEnv({ height: 844 });
  env.vv.height = 500;
  env.vv.offsetTop = 300;   // iOS 为了露出光标把可视区上推
  env.fireDoc("focusin", { id: "input", tagName: "TEXTAREA" });
  assert.equal(env.appH(), "800px", "body = offsetTop + height，dock 才落在可视区下沿");
});

t("15：offsetTop 在 scroll 事件里变化时也要立刻跟（resize 不一定再发）", () => {
  const env = makeEnv({ height: 844 });
  env.vv.height = 500;
  env.fireDoc("focusin", { id: "input", tagName: "TEXTAREA" });
  assert.equal(env.appH(), "500px");
  env.vv.offsetTop = 120;
  env.fireVV("scroll");
  assert.equal(env.appH(), "620px", "scroll 里 offsetTop 变了要立刻跟");
});

console.log(`\nviewport-height: ${n - bad}/${n} passed`);
