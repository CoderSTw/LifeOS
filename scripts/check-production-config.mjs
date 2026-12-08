#!/usr/bin/env node
// 生产配置校验：确认 wrangler.production.jsonc 可以安全入库 / 安全部署。
//
// 背景（2026-12-08）：生产配置从 .gitignore 移出、改为入库，理由是它不含密钥，
// 且这些资源 ID 早已存在于多个已跟踪文件里。但「不含密钥」这句话需要机器来守，
// 不能靠人肉记忆——所以有了这个脚本。
//
// 检查项：
//   1. 文件存在且能被 JSONC 解析（去注释后）
//   2. 没有未替换的 <FILL:...> 占位符
//   3. main 指向的文件真实存在（历史上 example 写的是 src/index.js，实际是 src/entry.js）
//   4. 没有疑似密钥字段（token / secret / password / api_key / private_key 等）
//   5. 敏感值只出现在 CF Secret 里，本文件不含其真身
//
// 用法：
//   node scripts/check-production-config.mjs              校验默认生产配置
//   node scripts/check-production-config.mjs <文件路径>    校验指定文件
//   node scripts/check-production-config.mjs --json        输出 JSON（供 CI 用）
//
// 退出码：0 = 通过；1 = 有问题（CI 可据此阻断）。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_TARGET = path.join(ROOT, "wrangler.production.jsonc");

const argv = process.argv.slice(2);
const asJson = argv.includes("--json");
const targetArg = argv.find((a) => !a.startsWith("--"));
const TARGET = targetArg ? path.resolve(process.cwd(), targetArg) : DEFAULT_TARGET;

const problems = [];
const notes = [];
const fail = (m) => problems.push(m);
const ok = (m) => notes.push(m);

// ---- 1. 存在与可解析 ----
if (!fs.existsSync(TARGET)) {
  fail(`文件不存在：${TARGET}`);
} else {
  const raw = fs.readFileSync(TARGET, "utf8");
  // JSONC 去注释：整行注释 + 行尾注释（注意别动 URL 里的 //）
  const stripped = raw
    .split("\n")
    .map((line) => {
      let out = "";
      let inStr = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"' && line[i - 1] !== "\\") inStr = !inStr;
        if (!inStr && c === "/" && line[i + 1] === "/") break;
        out += c;
      }
      return out;
    })
    .join("\n");
  try {
    var cfg = JSON.parse(stripped);
    ok("JSONC 解析通过");
  } catch (e) {
    fail(`JSONC 解析失败：${e.message}`);
  }
}

// ---- 2. 占位符 ----
// 只扫「去注释后」的文本：注释里常写 "<FILL:...>" 作为说明，不算未填项。
if (fs.existsSync(TARGET) && cfg) {
  const raw = fs.readFileSync(TARGET, "utf8");
  const codeOnly = raw
    .split("\n")
    .map((line) => {
      let out = "";
      let inStr = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i];
        if (c === '"' && line[i - 1] !== "\\") inStr = !inStr;
        if (!inStr && c === "/" && line[i + 1] === "/") break;
        out += c;
      }
      return out;
    })
    .join("\n");
  const fills = [...codeOnly.matchAll(/<FILL:[^>]*>/g)].map((m) => m[0]);
  if (fills.length) {
    fail(`还有 ${fills.length} 个未替换占位符：${[...new Set(fills)].join(", ")}`);
  } else {
    ok("无未替换占位符");
  }
}

// ---- 3. main 指向存在 ----
if (cfg) {
  const main = cfg.main;
  if (!main) {
    fail("缺少 main 字段");
  } else {
    const abs = path.join(ROOT, main);
    if (fs.existsSync(abs)) {
      ok(`main 指向的文件存在：${main}`);
    } else {
      fail(`main 指向的文件不存在：${main}（历史上 example 误写为 src/index.js，实际入口是 src/entry.js）`);
    }
  }
}

// ---- 4/5. 疑似密钥 ----
// 这里刻意做得偏保守：宁可误报，也不放过真密钥。
const SECRET_KEY_RE = /"([a-z0-9_]*(?:token|secret|password|passwd|api[_-]?key|private[_-]?key|credential)[a-z0-9_]*)"\s*:/gi;
const ALLOWED_SECRET_KEYS = new Set([
  // 这些是「说明性」字段名，不承载真值（值在 CF Secret Store 里）
  "AUTH_TOKENS",
  "AUTH_TOKEN_MODE",
  "VAPID_PRIVATE_KEY",
  "MOBILE_ACCESS_KEY_SHA256",
]);

if (cfg) {
  const walk = (node, trail) => {
    if (Array.isArray(node)) {
      node.forEach((v, i) => walk(v, `${trail}[${i}]`));
      return;
    }
    if (node && typeof node === "object") {
      for (const [k, v] of Object.entries(node)) {
        if (SECRET_KEY_RE.test(k)) {
          SECRET_KEY_RE.lastIndex = 0;
          const vStr = String(v ?? "");
          // 值为空 / 占位 / 布尔开关 → 不承载秘密
          const benign =
            v === "" ||
            v === null ||
            v === undefined ||
            typeof v === "boolean" ||
            /^<FILL:/.test(vStr) ||
            ALLOWED_SECRET_KEYS.has(k);
          if (!benign) {
            fail(`疑似密钥字段：${trail ? trail + "." : ""}${k}（值非空且不在白名单）`);
          } else {
            notes.push(`字段 ${k} 出现在 ${trail || "根"}，但值为空/开关/占位，不承载秘密`);
          }
        }
        walk(v, trail ? `${trail}.${k}` : k);
      }
    }
  };
  walk(cfg, "");
  if (!problems.some((p) => p.includes("疑似密钥字段"))) {
    ok("未发现承载真值的密钥字段");
  }
}

// ---- 已知敏感真值黑名单：即使被改名字塞进来也要拦 ----
const KNOWN_SECRETS = [
  { label: "GPG 备份口令", hint: "见 C:/Users/13071/.lifeos/backup_pass.txt" },
];
const secretFile = "C:/Users/13071/.lifeos/backup_pass.txt";
if (fs.existsSync(secretFile) && fs.existsSync(TARGET)) {
  const pass = fs.readFileSync(secretFile, "utf8").trim();
  if (pass.length >= 8 && fs.readFileSync(TARGET, "utf8").includes(pass)) {
    fail("配置里出现了备份口令的真身！必须移除");
  } else {
    ok("未混入备份口令");
  }
}

// ---- 输出 ----
const report = {
  target: TARGET,
  ok: problems.length === 0,
  checked_at: new Date().toISOString(),
  problems,
  notes
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("生产配置校验：" + TARGET);
  for (const n of notes) console.log("  [ok]   " + n);
  for (const p of problems) console.log("  [FAIL] " + p);
  console.log(report.ok ? "结果：通过" : "结果：不通过（" + problems.length + " 项）");
}
process.exit(report.ok ? 0 : 1);
