// 每日备份链：先本地全量备份（backup_full.mjs），成功后立即加密推送（backup_remote.mjs）。
// 供 Windows 计划任务直接以 node 调用，避免 cmd /c 包装在计划任务环境下被提前终止。
// 任一步失败：非零退出，并把失败写进 remote-push.log 与 D1 心跳（backup_remote 自带失败心跳）。
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
for (const script of ["scripts/backup_full.mjs", "scripts/backup_remote.mjs"]) {
  console.log("=== chain: " + script + " ===");
  try {
    execFileSync(process.execPath, [path.join(ROOT, script)], { cwd: ROOT, stdio: "inherit" });
  } catch (e) {
    console.error("chain failed at " + script + ": " + String(e && e.message).slice(0, 300));
    process.exit(1);
  }
}
console.log("=== chain ok ===");
