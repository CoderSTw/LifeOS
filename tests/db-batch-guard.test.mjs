// 2026-11-23 · DB.batch 误传守卫（P1-A 热修的防复发件）
// 起因：daily-batch.js 曾把 prepare().bind().run() 的返回值（Promise）混进
// DB.batch([...]) 数组，D1 拿到非法元素整批报 D1_ERROR: Malformed input，
// record_extract 因此连续失败 84 次。batch 数组里只允许 D1PreparedStatement。
// 本测试静态扫描 src/*.js：任何 DB.batch([ ... ]) 的参数区间内不得出现 .run()/.all()/.first()。
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

let n = 0;
const t = async (name, fn) => {
  try { await fn(); n++; console.log("  ok - " + name); }
  catch (e) { console.log("  FAIL - " + name + "\n    " + e.message); process.exitCode = 1; }
};

// 找到每个 DB.batch([ 起点，做括号配平取出整个数组文本，查其中是否有执行型调用
function batchArrayBlobs(text) {
  const blobs = [];
  const re = /DB\.batch\(\s*\[/g;
  let m;
  while ((m = re.exec(text))) {
    let i = m.index + m[0].length - 1; // 指向 [
    let depth = 0, inStr = null, out = "";
    for (; i < text.length; i++) {
      const ch = text[i];
      out += ch;
      if (inStr) {
        if (ch === "\\") { out += text[++i]; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === "`") { inStr = ch; continue; }
      if (ch === "[" || ch === "(" || ch === "{") depth++;
      else if (ch === "]" || ch === ")" || ch === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    blobs.push(out);
  }
  return blobs;
}

const offenders = [];
for (const f of readdirSync(srcDir)) {
  if (!f.endsWith(".js") || f.startsWith(".")) continue;
  const text = readFileSync(join(srcDir, f), "utf8");
  if (!text.includes("DB.batch")) continue;
  for (const blob of batchArrayBlobs(text)) {
    // 执行型方法出现在 batch 数组内 = 误传 Promise/D1Result
    const bad = blob.match(/\)\s*\.(run|all|first|raw)\s*\(/);
    if (bad) offenders.push(f + " → " + bad[0]);
  }
}

try {
  await t("src 里没有任何 DB.batch([...]) 混入 .run()/.all()/.first()", () => {
    assert.deepEqual(offenders, [], "误传执行结果进 batch：\n" + offenders.join("\n"));
  });

  // 自检：守卫本身能抓到历史事故形状（防止扫描逻辑失效率高造成假绿）
  await t("守卫能抓到事故原文的形状（阳性对照）", () => {
    const evil = `
      await env.DB.batch([
        env.DB.prepare("DELETE FROM t WHERE id=?1").bind(1),
        env.DB.prepare("UPDATE t SET a=1 WHERE id=?1").bind(2).run()
      ]);`;
    const blobs = batchArrayBlobs(evil);
    assert.equal(blobs.length, 1);
    assert.match(blobs[0], /\)\s*\.(run|all|first|raw)\s*\(/);
  });

  console.log("db-batch-guard: " + n + " tests passed");
} finally {
  if (process.exitCode !== 1 && !offenders.length) process.exitCode = 0;
}
