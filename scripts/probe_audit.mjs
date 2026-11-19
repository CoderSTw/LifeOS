// 2026-11-19 · 生产表里的验收探针与乱码行清单（**只读**，一条都不删）
// 背景：Owner 反映「他到底问了什么」这个口径一直被污染。实测 chat_logs 里混着
// 评测脚本的固定问句和一批 GBK 乱码行，lifeos_inbox 今天 10 行全是探针且全部 deleted。
// 用法：node scripts/probe_audit.mjs            → 打清单 + 给可复核的删除 SQL（不执行）
//       node scripts/probe_audit.mjs --export   → 另存 JSON 到 docs/reports/
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { INTENT_SAMPLES } from "../src/daily-batch.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const W = path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
function q(sql) {
  const out = execFileSync(process.execPath, [
    W, "d1", "execute", "lifeos-v2", "-c", "wrangler.production.jsonc", "--remote", "--json", "--command", sql
  ], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const j = JSON.parse(out.slice(out.indexOf("[")));
  if (j[0] && j[0].error) throw new Error(j[0].error.text);
  return j[0].results;
}

// 乱码特征：有一批 Latin-1 扩展／西里尔／替换符，却一个正经汉字都没有。
// GBK 字节被当成别的编码存进来就是这个形状（「我什么时候」→「ҽʲô」）。
const MOJI = /[À-ɏ̀-ͯЀ-ӿ�]/;
const CJK = /[一-鿿]/;
const isMojibake = (t) => MOJI.test(String(t)) && !CJK.test(String(t));
// 探针特征：脚本里的固定问句，或自带「验收/测试/可删」标记
const PROBES = new Set(INTENT_SAMPLES.map((s) => String(s.t)));
for (const p of ["只回复两个字：收到", "能再短一点吗", "能再长一点吗"]) PROBES.add(p);
const PROBE_RE = /(验收测试|可删|\[TEST\]|Nintendo Switch 游戏通过 AI 移植|洋葱式穿衣法|量子力学)/;
const isProbe = (t) => {
  const s = String(t || "").trim();
  return PROBES.has(s) || PROBE_RE.test(s);
};

const rows = q("SELECT id, role, session_id, model_used, provider, substr(content,1,120) content, created_at FROM chat_logs ORDER BY id");
const moj = rows.filter((r) => isMojibake(r.content));
const probe = rows.filter((r) => !isMojibake(r.content) && isProbe(r.content) && r.role === "user");
const real = rows.filter((r) => r.role === "user" && !isMojibake(r.content) && !isProbe(r.content));
console.log("chat_logs 总计 " + rows.length + " 行（user " + rows.filter((r) => r.role === "user").length + "）");
console.log("  乱码行      " + moj.length);
console.log("  评测探针    " + probe.length);
console.log("  疑似本人输入 " + real.length);

const inbox = q("SELECT inbox_id, status, record_kind, substr(content,1,120) content, received_at FROM lifeos_inbox ORDER BY received_at DESC");
console.log("lifeos_inbox 总计 " + inbox.length + " 行，其中 deleted " + inbox.filter((r) => r.status === "deleted").length +
  "，乱码 " + inbox.filter((r) => isMojibake(r.content)).length + "，带验收标记 " + inbox.filter((r) => /验收测试|可删/.test(r.content)).length);

const show = (label, arr) => {
  console.log("\n== " + label + "（前 20）");
  for (const r of arr.slice(0, 20)) console.log(JSON.stringify({ id: r.id || r.inbox_id, at: (r.created_at || r.received_at || "").slice(0, 16), c: r.content }));
};
if (moj.length) show("乱码行", moj);
if (probe.length) show("评测探针", probe);
if (real.length) show("疑似本人输入（要删探针前请先核对这一列）", real);

const ids = (a) => a.map((r) => Number(r.id)).filter(Number.isFinite);
if (ids(moj).length) console.log("\n-- 待确认的删除语句（本脚本不执行）--\nDELETE FROM chat_logs WHERE id IN (" + ids(moj).join(",") + ");");

if (process.argv.includes("--export")) {
  const out = path.join(ROOT, "docs", "reports", "2026-11-19-探针与乱码清单.json");
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), mojibake: moj, probes: probe, real_user: real, inbox }, null, 2), "utf8");
  console.log("\n已另存 " + out);
}
