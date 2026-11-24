# 历史阶段归档（2026-11-24）

> Owner 2026-11-24 批准「B 类历史脚本/报告归档」后由 `git mv` 迁入，**零删除**：所有文件保留完整 git 历史，可随时 `git mv` 回原位。
> 依据：`docs/reports/2026-11-24-P5C工程卫生清单.md` B 类。

## 目录
- `scripts/` — 39 个一次性 PowerShell 验证/阶段脚本（`_probe*.ps1`、`run-phase*.ps1`、`gen-phase*.ps1` 等）。
- `tools/` — 15 个 Phase4 一次性 Python 工具（`p10_acceptance.py`、`d1q.py` 等）。
- `reports/` — 44 个阶段报告（Cloud_MVP*、Phase2C/2D/2E、Phase3A/3B/3C、Phase4/*、早期 LifeOS_*）。

## 未归档（有意保留）
- `scripts/install_backup_task.ps1`：备份链文档 `docs/STORAGE_AND_BACKUP.md` 仍引用；Owner 口径「不备份迁移」= 保持原样。
- `HANDOFF.md`、`README.md`：活文档，留在根目录。
- `docs/reports/`：现行报告目录，不动。

## 回退
```bash
git mv docs/archive/phases/scripts/<file> .   # 或目标原目录
```
