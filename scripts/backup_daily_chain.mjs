// 每日备份链：
//   1) backup_full.mjs           本地全量备份（明文 D1 导出 + manifest + latest.json）
//   2) backup_remote.mjs         加密推送到 git 孤儿分支（兼容通道，保留历史数据）
//   3) backup_github_release.mjs 加密上传到 GitHub Releases 资产（主通道，不占 git 历史）
//   4) prune_local_backups.mjs    清理本地过期明文备份（默认保留最近 3 份 + 每月首份 3 份）
//
// 供 Windows 计划任务直接以 node 调用，避免 cmd /c 包装在计划任务环境下被提前终止。
//
// 失败语义（2026-12-08 定）：
//   - 步骤 1 失败 → 整链失败，不做任何清理（没有新备份就绝不动旧备份）
//   - 步骤 2/3 失败 → 远端推送失败，心跳已由脚本自己写 ok=0；**仍然继续步骤 4 的清理**，
//     因为本地明文留存本身就是最大的隐私暴露面，远端失败不该成为无限堆积的理由。
//     但为安全起见，清理只在「本次新备份已成功生成」时执行（脚本会检查）。
//   - 步骤 4 失败 → 记警告，不让整链红（清理失败不影响数据安全，只是没释放空间）
//
// 退出码：0 = 全链路正常；非 0 = 有步骤硬失败。
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");

function run(script, { fatal = true } = {}) {
  console.log("=== chain: " + script + " ===");
  try {
    execFileSync(process.execPath, [path.join(ROOT, script)], { cwd: ROOT, stdio: "inherit" });
    return true;
  } catch (e) {
    console.error("chain failed at " + script + ": " + String(e && e.message).slice(0, 300));
    if (fatal) process.exit(1);
    return false;
  }
}

// 1) 本地全量备份：硬失败，没它后面都不做
run("scripts/backup_full.mjs");

// 2) git 分支通道：兼容，失败只告警（历史数据还在这条路，不该因为它红掉整链）
run("scripts/backup_remote.mjs", { fatal: false });

// 3) Release 通道：主通道
run("scripts/backup_github_release.mjs", { fatal: false });

// 4) 本地明文清理：失败只告警
run("scripts/prune_local_backups.mjs", { fatal: false });

// 5) 恢复演练：每次链跑完都真恢复一遍，证明备份可用（不通过只告警，不影响备份本身）
run("scripts/restore_drill.mjs", { fatal: false });

console.log("=== chain ok ===");
