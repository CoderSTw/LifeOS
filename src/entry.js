// ============================================================
// P2-2（2026-11-24）部署入口薄壳（wrangler 的 "main" 指向这里）
//
// 为什么需要这个文件：Workflows 类必须出现在 bundle 入口模块的
// 导出里，wrangler 才能按 class_name 发现它；但 MemoryIntakeFlow
// 的实现 import 了 "cloudflare:workers"——Node 测试环境里有 8 个
// 套件直接 import ../src/index.js，re-export 会连带加载该模块，
// 测试全链报 ERR_UNSUPPORTED_ESM_URL_SCHEME 被拦腰打断。
//
// 解法：index.js 保持原样（只导 Worker 侧的东西，测试可安全 import），
// 本文件把默认导出与 Workflow 类一起转出，只有 wrangler 走这条路。
// "cloudflare:workers" 的加载被隔离在本文件，不再传染测试链。
// ============================================================

export { default } from "./index.js";
export { MemoryIntakeFlow } from "./workflows/memory-intake.js";
export { AgentTaskFlow } from "./workflows/agent-task.js";   // P2-3
