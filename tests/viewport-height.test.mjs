// 手机视口高度基准（--app-h）校准（2026-12-05 Owner 报的 bug）
//
// 现象：打开主界面经常只有半屏，输入框停在一半的位置、下半截完全空白；点「今天」也一样；
//      只有弹出键盘之后才正常。
//
// 根因：keyboardChrome 把「键盘收缩后的 visualViewport.height」当成了基准高度，
//      还写进 localStorage，冷启动又无条件采信（旧代码 `if (saved > 300) baseH = saved`），
//      于是 body 高度被锁成半个屏。聚焦聊天框时 openKb 会用实时 vv.height 覆盖一次，
//      所以「弹一下键盘就好了」——这也正是这个 bug 看起来像"随机"的原因。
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

  const body = {
    style: {
      setProperty: (k, v) => { style[k] = v; },
      getPropertyValue: (k) => style[k] || "",
    },
    classList: { add() {}, remove() {}, contains() { return false; } },
    offsetHeight: 0,
  };

  const vv = {
    width: o.width || 393,
    height: o.height || 844,
    offsetTop: 0,
    offsetLeft: 0,
    scale: 1,
    addEventListener(type, fn) { (win.__vv[type] = win.__vv[type] || []).push(fn); },
    scrollTo() {},
  };

  const win = {
    __vv: {},
    innerWidth: o.width || 393,
    innerHeight: o.height || 844,
    screen: { width: 393, height: 852 },
    visualViewport: vv,
    scrollTo() {},
    addEventListener(type, fn) { (win.__ev[type] = win.__ev[type] || []).push(fn); },
    __ev: {},
  };

  const doc = {
    body,
    hidden: false,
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

t("2：任意输入框弹键盘（高度缩到 500）不能污染基准，body 不许跟着变矮", () => {
  const env = makeEnv({ height: 844 });
  env.resize(500);          // 键盘弹出，但聚焦的不是聊天框（focused 仍为 false）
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

t("7：离谱的高度（<320 或远大于屏幕）不写进 --app-h", () => {
  const env = makeEnv({ height: 844 });
  env.resize(0); env.flush();
  assert.equal(env.appH(), "844px", "0 高度忽略");
  env.resize(120); env.flush();
  assert.equal(env.appH(), "844px", "120 高度忽略");
  env.resize(5000); env.flush();
  assert.equal(env.appH(), "844px", "超过屏幕 1.15 倍的值压回屏幕高（852）或保持原值");
});

t("8：body 高度仍以 --app-h 为主、100dvh 兜底", () => {
  assert.ok(page.includes("height:100dvh;height:var(--app-h,100dvh)"), "CSS 回退链没被改坏");
});

console.log(`\nviewport-height: ${n - bad}/${n} passed`);
