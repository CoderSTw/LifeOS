// 统一的令牌读取：所有巡检/上传脚本都从这里拿 D1 Bearer token，不再各自硬编码。
//
// 为什么要有这个文件（2026-11-05 审计）：
//   生产令牌 lc_6cL3… 此前被明文写死在 5 个地方——
//     scripts/qa_live_test.mjs:3、qa_live_test2.mjs:2、qa_live_test3.mjs:3、
//     docs/HANDOFF_2026-11-04.md:24 与 :163。
//   这枚令牌能读写全部档案（/api/* 的管理令牌），而 .gitignore 里明明已经写了
//   「scripts/.lifeos_token 绝不入库」——意图是对的，只是脚本各自复制了一份字面量，
//   规则管不到复制品。收敛成一个函数之后，「令牌只存在一个地方」才真的成立。
//
// 读取顺序（与其它脚本一致）：
//   1) 显式传入的 override
//   2) 环境变量 LIFEOS_TOKEN
//   3) 同目录下的 .lifeos_token（已被 .gitignore 排除）
// 三处都没有就抛错退出——绝不回退到任何内嵌的字面量。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function readToken(override) {
  const from = override || process.env.LIFEOS_TOKEN;
  if (from && String(from).trim()) return String(from).trim();
  const file = path.join(HERE, ".lifeos_token");
  try {
    const t = fs.readFileSync(file, "utf8").trim();
    if (t) return t;
  } catch {}
  console.error(
    "缺少 D1 Bearer token。\n" +
    "  办法一：export LIFEOS_TOKEN=...\n" +
    "  办法二：把令牌写进 scripts/.lifeos_token（该文件已被 .gitignore 排除）\n" +
    "注意：不要把令牌写回脚本源码里——这正是本次审计要清除的东西。"
  );
  process.exit(2);
}

export function authHeaders(token, extra) {
  return Object.assign({ Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, extra || {});
}
