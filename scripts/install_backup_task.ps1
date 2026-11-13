# Register LifeOS local backup tasks (Windows Task Scheduler).
# Default is a dry run. Pass -Install to actually register.
#
#   powershell -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1 -Install
param([switch]$Install)

$Root = "C:\Users\13071\Documents\LifeOS-Cloud"
$Node = (Get-Command node).Source
if (-not $Node) { throw "node.exe not found" }

$backupAction = New-ScheduledTaskAction -Execute $Node -Argument "scripts\backup_weekly.mjs" -WorkingDirectory $Root
$backupTrigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 8:00AM
$drillAction = New-ScheduledTaskAction -Execute $Node -Argument "scripts\restore_drill.mjs" -WorkingDirectory $Root
$drillTrigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -WeeksInterval 4 -At 9:00AM
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2)

Write-Host "Plan:"
Write-Host "  Sunday 08:00  node scripts\backup_weekly.mjs (D1 full backup + raw manifest)"
Write-Host "  Every 4 weeks Sunday 09:00  node scripts\restore_drill.mjs (restore drill)"
Write-Host "  Working dir: $Root"
Write-Host "  node: $Node"
Write-Host "  Backup dir: default C:\Users\13071\Documents\lifeos-backups"
Write-Host "  For an external disk, set LIFEOS_BACKUP_DIR in the task environment."
Write-Host ""

if (-not $Install) {
  Write-Host "Dry run only; nothing changed. To register:"
  Write-Host "  powershell -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1 -Install"
  exit 0
}

Register-ScheduledTask -TaskName "LifeOS Weekly Backup" -Action $backupAction -Trigger $backupTrigger -Settings $settings -Description "LifeOS weekly full backup (D1 -> local SQL)" -Force | Out-Null
Register-ScheduledTask -TaskName "LifeOS Monthly Restore Drill" -Action $drillAction -Trigger $drillTrigger -Settings $settings -Description "LifeOS monthly restore drill (local SQLite verification)" -Force | Out-Null
Write-Host "Registered: LifeOS Weekly Backup / LifeOS Monthly Restore Drill"
