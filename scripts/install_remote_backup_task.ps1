# Register LifeOS daily backup + encrypted remote push (Windows Task Scheduler).
# 与 install_backup_task.ps1（每周演练）并存、互不覆盖。
# Default is a dry run. Pass -Install to actually register.
#
#   powershell -ExecutionPolicy Bypass -File scripts\install_remote_backup_task.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\install_remote_backup_task.ps1 -Install
param([switch]$Install)

$Root = "C:\Users\13071\Documents\LifeOS-Cloud"
$Node = (Get-Command node).Source
if (-not $Node) { throw "node.exe not found" }

# 先本地全量备份（backup_full 内含 SHA256+行数门禁，失败即止），成功后立即加密推送。
# 用纯 node 链式脚本作为任务动作：cmd /c 包装在计划任务无控制台环境下会以 0xC000013A 终止。
$action = New-ScheduledTaskAction -Execute $Node -Argument "scripts\backup_daily_chain.mjs" -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -Daily -At 3:30AM
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew

Write-Host "Plan:"
Write-Host "  Daily 03:30  node scripts\backup_full.mjs  &&  node scripts\backup_remote.mjs"
Write-Host "  Working dir: $Root"
Write-Host "  Remote: https://github.com/CoderSTw/LifeOS.git (branch: backups, GPG AES-256)"
Write-Host "  Passphrase file: C:\Users\13071\.lifeos\backup_pass.txt (never pushed)"
Write-Host ""

if (-not $Install) {
  Write-Host "Dry run only; nothing changed. To register:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File scripts\install_remote_backup_task.ps1 -Install"
  exit 0
}

Register-ScheduledTask -TaskName "LifeOS Daily Encrypted Backup Push" -Action $action -Trigger $trigger -Settings $settings -Description "LifeOS daily D1 full backup then GPG-encrypted push to GitHub backups branch" -Force | Out-Null
Write-Host "Registered: LifeOS Daily Encrypted Backup Push (03:30 daily)"
