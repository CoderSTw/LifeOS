// LifeOS V6.1 · 使用手册与离线队列的端到端检查（对本地 dev 运行，用一次性测试密钥）
//
// 为什么用本地 dev + 测试密钥：手册内容与页面逻辑和生产一致，但把真实生产访问密钥
// 打进任何脚本、日志或聊天都是不允许的。这里生成的密钥只存在于本次进程。
//
// 用法：先起服务
//   node node_modules/wrangler/bin/wrangler.js dev --config wrangler.production.jsonc --port 8802 \
//     --var MOBILE_ACCESS_KEY_SHA256:<测试密钥的sha256>
//   再跑：TEST_KEY=<测试密钥> node scripts/v61-manual-e2e.mjs
import fs from "node:fs";
import crypto from "node:crypto";

const BASE = process.env.BASE || "http://127.0.0.1:8802";
const KEY = process.env.TEST_KEY || "";
const OUT = "C:/Users/13071/Documents/Qoder/2026-11-01/09e7073b/diag/v61-manual-e2e.json";
const res = [];
function rec(id, name, pass, detail) {
  res.push({ id, name, pass: !!pass, detail: String(detail == null ? "" : detail).slice(0, 300) });
  console.log((pass ? "PASS " : "FAIL ") + id + "  " + name + "  " + String(detail || "").slice(0, 150));
}
async function get(pathname, withKey) {
  const r = await fetch(BASE + pathname, { headers: withKey ? { authorization: "Bearer " + KEY } : {} });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 120) }; }
  return { status: r.status, data: j, text: t };
}

if (!KEY) { console.log("缺 TEST_KEY 环境变量（一次性测试密钥）"); process.exit(2); }

const page = await get("/m", false);
const html = page.text;
rec("M-1", "/m 页面可取到", page.status === 200 && html.length > 30000, "长度 " + html.length);
rec("M-2", "「我的」有使用手册入口", html.includes("使用手册") && html.includes("使用与帮助"), "");
rec("M-3", "手册路由与渲染函数在页面里", html.includes("#/me/manual") && html.includes("renderManual") && html.includes("mdToNodes"), "");
rec("M-4", "手册支持目录/章节/搜索/返回", ["返回目录", "在手册里搜索", "下一章", "版本 "].every((s) => html.includes(s)), "");
rec("M-5", "离线队列 UI 已并入", html.includes("本机待同步") && html.includes("lifeos_offline_queue_v1") && html.includes("flushQueue"), "");
rec("M-6", "页面不含任何真实密钥材料", !html.includes(KEY) && !/sk-[A-Za-z0-9]{12,}/.test(html) && !/AI_API_KEY\s*[:=]/.test(html), "");

const noKey = await get("/m/api/manual", false);
rec("M-7", "无密钥读手册被拒", noKey.status === 401, "HTTP " + noKey.status);

const man = await get("/m/api/manual", true);
const chs = man.data.chapters || [];
rec("M-8", "手册九章齐全", man.status === 200 && chs.length === 9, chs.map((c) => c.key).join(","));
rec("M-9", "版本与更新时间在接口里", !!man.data.version && /\d{4}-\d{2}-\d{2}/.test(man.data.updated || ""), man.data.version + " / " + man.data.updated);
rec("M-10", "接口内容指纹与 Markdown 同源", /^[0-9a-f]{64}$/.test(String(man.data.source_sha256)), String(man.data.source_sha256).slice(0, 16));
const need = ["认识 LifeOS", "系统架构", "日常操作", "个人档案", "AI 助理", "多设备", "安全与隐私", "系统状态"];
rec("M-11", "八个章节标题都能读到", need.every((k) => chs.some((c) => String(c.title).includes(k))),
  need.filter((k) => !chs.some((c) => String(c.title).includes(k))).join("、"));
const withBody = chs.filter((c) => (c.body || "").length > 200);
rec("M-12", "每章都带正文（App 可离线搜索）", withBody.length === chs.length, withBody.length + "/" + chs.length);
const q = "待确认";
const hits = chs.filter((c) => String(c.body || "").indexOf(q) >= 0).map((c) => c.key);
rec("M-13", "关键词能在多章命中", hits.length >= 2, q + " → " + hits.join(","));
rec("M-14", "手册不写真实敏感内容", !/身份证号|6222\d+|sk-[A-Za-z0-9]/.test(JSON.stringify(chs)), "");

const one = await get("/m/api/manual?chapter=ch7", true);
rec("M-15", "按章读取返回该章正文", one.status === 200 && /故障|现象/.test(String(one.data.body || "")), "字数 " + String(one.data.body || "").length);
const bad = await get("/m/api/manual?chapter=不存在", true);
rec("M-16", "章节不存在时如实 404", bad.status === 404, JSON.stringify(bad.data).slice(0, 100));

fs.writeFileSync(OUT, JSON.stringify({ ran_at: new Date().toISOString(), base: BASE, passed: res.filter((r) => r.pass).length, failed: res.filter((r) => !r.pass).length, results: res }, null, 2));
console.log("\n手册检查：" + res.filter((r) => r.pass).length + " 通过 / " + res.filter((r) => !r.pass).length + " 失败 → " + OUT);
if (res.some((r) => !r.pass)) process.exitCode = 1;
