// 每周备份编排：先备份 D1，再生成原始层清单。
// 不删除任何旧备份；任一步失败就整体失败（Task Scheduler 会留下非 0 状态）。
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
for (const script of ["scripts/backup_full.mjs", "scripts/raw_manifest.mjs"]) {
  console.log("=== " + script + " ===");
  execFileSync(process.execPath, [path.join(ROOT, script)], {
    cwd: ROOT, stdio: "inherit", env: process.env
  });
}
