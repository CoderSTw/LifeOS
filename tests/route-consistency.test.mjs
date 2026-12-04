// 前端调用的接口，后端必须真的存在。
//
// 为什么要有这个测试：2026-12-03 排查发现首页的「系统健康」「个人健康」两个板块
// 一直是静默失败的——前端写的是 kit('system-health')，拼出来是
// /m/api/kit/system-health，而 handleKit 里根本没有这个 action（真正的接口是
// /m/api/system-health）。前端 .catch 把 404 吞了，页面上就是永远空着，
// 谁也不知道坏了多久。这类错不会报错、不会崩，只会静默变空，必须靠测试兜住。
//
// 三条约束：
//   1. kit('x') 的 x 必须在 handleKit 里有对应 action
//   2. api('/m/api/x') 的 x 必须在 index.js 里有对应路由
//   3. 首页合并接口 /m/api/home 拼出来的每个块，前端必须真的会去领（不能白发请求）

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const KIT = read("src/lifeos-kit.js");
const INDEX = read("src/index.js");
const PAGE = read("src/mobile-page.js");

const uniqSorted = (arr) => [...new Set(arr)].sort();

// handleKit 支持的 action：形如 action === "home/four"
const KIT_ACTIONS = new Set([...KIT.matchAll(/action === "([^"]+)"/g)].map((m) => m[1]));

// 前端所有 kit('x?y=z') 调用，去掉 query 后就是 action
const KIT_CALLS = uniqSorted(
  [...PAGE.matchAll(/kit\('([^']+)'/g)].map((m) => m[1].split("?")[0])
);

// index.js 里精确匹配的路由，以及 startsWith 前缀路由
const ROUTES = new Set([...INDEX.matchAll(/path === "([^"]+)"/g)].map((m) => m[1]));
const ROUTE_PREFIXES = [...INDEX.matchAll(/path\.startsWith\("([^"]+)"\)/g)]
  .map((m) => m[1])
  .filter((p) => p !== "/m/api/"); // /m/api/ 是所有手机接口的总前缀，没有鉴别力

// 前端直连的 /m/api/* 路径（不含 /m/api/kit/ 那条动态拼接的）
const API_CALLS = uniqSorted(
  [...PAGE.matchAll(/api\('(\/m\/api\/[^']+)'/g)]
    .map((m) => m[1].split("?")[0])
    .filter((p) => !p.endsWith("/kit/"))
);

test("前端每个 kit() 调用都能在 handleKit 里找到对应 action", () => {
  assert.ok(KIT_CALLS.length > 20, "应该扫到足够多的 kit 调用，正则可能失效了");
  const missing = KIT_CALLS.filter((a) => !KIT_ACTIONS.has(a));
  assert.deepEqual(
    missing,
    [],
    "这些 kit() 会拼成 /m/api/kit/<x> 但 handleKit 没有该 action，前端只会静默失败：\n  " +
      missing.map((m) => "kit('" + m + "')").join("\n  ")
  );
});

test("前端每个直连 /m/api 路径都能在 index.js 里找到路由", () => {
  assert.ok(API_CALLS.length > 10, "应该扫到足够多的直连路径，正则可能失效了");
  const missing = API_CALLS.filter(
    (p) => !ROUTES.has(p) && !ROUTE_PREFIXES.some((pre) => p.startsWith(pre))
  );
  assert.deepEqual(
    missing,
    [],
    "这些路径 index.js 里没有对应路由，请求会 404：\n  " + missing.join("\n  ")
  );
});

test("首页合并接口的每个块，前端都真的会去领", () => {
  // homeBundle 里形如 put("/m/api/xxx", v)
  const start = INDEX.indexOf("async function homeBundle");
  assert.ok(start > 0, "找不到 homeBundle，函数可能被改名了");
  // 下一个函数是 mobileAuthorize，用它当边界，避免靠花括号计数（易被字符串里的 } 骗）
  const end = INDEX.indexOf("async function mobileAuthorize", start);
  assert.ok(end > start, "找不到 homeBundle 的结束边界");
  const body = INDEX.slice(start, end);
  const keys = [...body.matchAll(/put\("([^"]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 10, "首页合并块数量异常，实际 " + keys.length);

  // 前端会发出的全部路径：kit 展开 + 直连
  const frontPaths = new Set([
    ...KIT_CALLS.map((a) => "/m/api/kit/" + a),
    ...API_CALLS
  ]);
  const kitCallsRaw = [...PAGE.matchAll(/kit\('([^']+)'/g)].map((m) => m[1]);

  const orphan = keys.filter((k) => {
    const bare = k.split("?")[0];
    if (frontPaths.has(bare)) return false;
    // 带 query 的块要和前端原文对上（如 events?status=draft）
    return !kitCallsRaw.some((c) => "/m/api/kit/" + c === k) && !API_CALLS.includes(bare);
  });

  assert.deepEqual(
    orphan,
    [],
    "这些块后端拼了但前端从来不领，等于白算一遍（浪费 D1 读）：\n  " + orphan.join("\n  ")
  );
});
