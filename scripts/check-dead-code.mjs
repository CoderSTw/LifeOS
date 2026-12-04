// 死代码守卫（2026-12-04 加进 test 链）
//
// 背景：这个仓库每天都在改，改着改着就攒下一堆没人调用的导出、没人 import 的符号。
// 2026-12-04 一次清理就删掉 32 个死 import、11 个零引用函数、两处逐字复制的逻辑。
// 靠人肉记得清是不现实的，所以把当时的扫描器留下来，以后一有新垃圾就让 test 挂掉。
//
// 查两类：
//   ① import 进来的符号在正文里一次都没出现
//   ② 函数定义完，整个仓库（含测试、脚本、页面）一次都没引用
//
// 注意口径：只数标识符出现次数，不解析 AST。名字出现在注释里会算"有人用"，
// 这是有意的保守策略——宁可漏报一个，也不能误删一个真在用的函数。

import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "src");
const problems = [];

const read = (p) => fs.readFileSync(p, "utf8");

// 递归收集全仓库的源码文本（排除依赖、git、临时目录）
const corpus = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".git") || e.name === ".tmp") continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(js|mjs|html|json)$/.test(e.name)) corpus.push(read(p));
  }
})(ROOT);
const allText = corpus.join("\n");
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

const srcFiles = fs.readdirSync(SRC)
  .filter((f) => f.endsWith(".js") && !f.startsWith("."))
  .sort();

// ① 未使用的 import
for (const f of srcFiles) {
  const p = path.join(SRC, f);
  const code = read(p);
  const names = [];
  for (const m of code.matchAll(/^import\s+\{([^}]+)\}\s+from\s+["'][^"']+["'];?/gm)) {
    for (const part of m[1].split(",")) {
      const seg = part.trim();
      if (seg) names.push(seg.includes(" as ") ? seg.split(/\s+as\s+/)[1].trim() : seg);
    }
  }
  for (const m of code.matchAll(/^import\s+([A-Za-z_$][\w$]*)\s+from\s+["'][^"']+["'];?/gm)) {
    names.push(m[1]);
  }
  // 剥掉 import 区，只看正文
  const body = code.replace(/^import[\s\S]*?from\s+["'][^"']+["'];?/gm, "");
  for (const n of names) {
    const re = new RegExp("(^|[^\\w$])" + n.replace(/\$/g, "\\$") + "([^\\w$]|$)");
    if (!re.test(body)) problems.push(`未使用的 import：${rel(p)} -> ${n}`);
  }
}

// ② 零引用的函数
const decls = [];
for (const f of srcFiles) {
  const code = read(path.join(SRC, f));
  const seen = new Set();
  const add = (name) => { if (!seen.has(name)) { seen.add(name); decls.push({ f, name }); } };
  for (const m of code.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) add(m[1]);
  for (const m of code.matchAll(/^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/gm)) add(m[1]);
}
for (const d of decls) {
  const re = new RegExp("\\b" + d.name.replace(/\$/g, "\\$") + "\\b", "g");
  if ((allText.match(re) || []).length <= 1) {
    problems.push(`零引用的函数：src/${d.f} -> ${d.name}`);
  }
}

if (problems.length) {
  console.error(`死代码守卫发现 ${problems.length} 处：`);
  for (const p of problems) console.error("  ✗ " + p);
  process.exitCode = 1;
} else {
  console.log(`死代码守卫通过：${srcFiles.length} 个模块，无未使用 import、无零引用函数。`);
}
