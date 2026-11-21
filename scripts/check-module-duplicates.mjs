// 模块重复检查（2026-11-21）：接住"同一主题两个入口"这类只会让用户困惑、测试却全绿的问题。
// 检查三件事：
//   1. 一个 topic 只能有一个 primary 主入口；
//   2. 已合并掉的重复模块不许复活（DOM 里不能出现 retired id）；
//   3. 地图里声明的模块必须在 UI 里真实存在，source 字符串要真的出现在代码里。
import fs from "node:fs";
import { MODULE_MAP, RETIRED_MODULES } from "../src/module-map.js";

const html = fs.readFileSync(new URL("../src/mobile-page.js", import.meta.url), "utf8");
const problems = [];

const byTopic = new Map();
for (const m of MODULE_MAP) {
  if (!m.id || !m.topic) { problems.push("模块缺少 id 或 topic：" + JSON.stringify(m)); continue; }
  if (m.primary !== true) continue;
  if (!byTopic.has(m.topic)) byTopic.set(m.topic, []);
  byTopic.get(m.topic).push(m.label + "(" + m.id + ")");
  if (!html.includes('id="' + m.id + '"')) problems.push("地图声明的模块在 UI 里不存在：" + m.id);
  for (const s of m.sources || []) {
    if (!html.includes(s)) problems.push("模块 " + m.id + " 声明的数据源未出现在代码中：" + s);
  }
}
for (const [topic, owners] of byTopic) {
  if (owners.length > 1) problems.push("主题「" + topic + "」有多个主入口：" + owners.join(" / "));
}
for (const r of RETIRED_MODULES) {
  if (html.includes('id="' + r.id + '"')) {
    problems.push("已合并的重复模块复活了：" + r.id + "（应只在 " + r.mergedInto + "，原因：" + r.why + "）");
  }
}

if (problems.length) {
  console.error("模块重复检查不通过：");
  problems.forEach((p) => console.error("  - " + p));
  process.exit(1);
}
console.log("模块重复检查通过：" + MODULE_MAP.length + " 个模块 / " + byTopic.size + " 个主题，每个主题只有一个主入口；已合并模块未复活。");
