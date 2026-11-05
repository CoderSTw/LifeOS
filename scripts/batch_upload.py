#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LifeOS 批量上传器 —— 本地 Markdown → 云端 /api/upload

清单：C:\\Users\\13071\\Desktop\\本地库\\系统\\上云清单_2026-11-04.csv
接口：POST https://lifeos-mvp.wanglei-lifeos.workers.dev/api/upload

契约（与 Worker documentsUpload 对齐）：
  请求体 { path, category, source, time_range, content, sha256 }
  201                      → 上传成功
  200 { skipped: true }    → 已存在跳过（sha256 重复）
  409 path_conflict        → 路径冲突，计入失败
  413 payload_too_large    → 超过 Worker 上限，计入失败
  429 rate_limited         → 自动退避重试

鉴权 Token 读取顺序（任一即可，不写死在代码里）：
  1) 命令行 --token
  2) 环境变量 LIFEOS_TOKEN
  3) 同目录文件 .lifeos_token（整行即 token，可带 "Bearer " 前缀）

用法：
  python batch_upload.py --dry-run           # 只读本地、算哈希，不发请求
  python batch_upload.py --test 1            # 只发 1 个请求做连通性验证
  python batch_upload.py --limit 20          # 只传前 20 个
  python batch_upload.py                     # 全量 405 个
  python batch_upload.py --resume            # 跳过 success log 里已成功的

日志（与本脚本同目录）：
  upload_success.log / upload_failed.log  —— 追加写，带时间戳
"""

import argparse
import csv
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

# ---------------------------------------------------------------- 常量

BASE_DIR = Path(__file__).resolve().parent
MANIFEST = Path(r"C:\Users\13071\Desktop\本地库\系统\上云清单_2026-11-04.csv")
API_URL = "https://lifeos-mvp.wanglei-lifeos.workers.dev/api/upload"

SUCCESS_LOG = BASE_DIR / "upload_success.log"
FAILED_LOG = BASE_DIR / "upload_failed.log"
TOKEN_FILE = BASE_DIR / ".lifeos_token"

INTERVAL = 0.5          # 每个请求之间的间隔（秒），避免触发 120 次/60 秒限流
PROGRESS_EVERY = 20     # 每 N 个打印一次进度
TIMEOUT = 90            # 单个请求超时（大文件上传需要更久）
MAX_RETRY = 3           # 429 / 5xx / 网络错误的重试次数

# 终端只留摘要，明细进日志
VERBOSE_ERRORS = 5      # 终端最多打印前 N 条失败原因


# ---------------------------------------------------------------- 工具

def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_token(cli_token: str | None) -> str:
    if cli_token:
        return cli_token.strip()
    env = os.environ.get("LIFEOS_TOKEN", "").strip()
    if env:
        return env
    if TOKEN_FILE.exists():
        return TOKEN_FILE.read_text(encoding="utf-8").strip()
    return ""


def strip_bearer(tok: str) -> str:
    t = tok.strip()
    if t.lower().startswith("bearer "):
        t = t[7:].strip()
    return t


def load_manifest() -> list[dict]:
    if not MANIFEST.exists():
        raise SystemExit(f"清单不存在：{MANIFEST}")
    rows: list[dict] = []
    with MANIFEST.open(encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            p = (r.get("path") or "").strip()
            if not p:
                continue
            rows.append({
                "path": p,
                "category": (r.get("category") or "uncategorized").strip() or "uncategorized",
                "source": (r.get("source") or "").strip(),
                "time_range": (r.get("time_range") or "").strip(),
                "sha256": (r.get("sha256") or "").strip().lower(),
                "bytes": int((r.get("bytes") or "0").strip() or 0),
            })
    return rows


def read_local(item: dict) -> tuple[str, str, str]:
    """返回 (content, actual_sha256, note)。note 非空表示有异常但可继续。"""
    p = Path(item["path"])
    if not p.exists():
        raise FileNotFoundError(f"文件不存在：{p}")
    raw = p.read_bytes()
    actual = sha256_bytes(raw)
    # 文本解码：优先 utf-8-sig（吃掉 BOM），失败退回 utf-8 replace
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw.decode("utf-8", errors="replace")
    note = ""
    if item["sha256"] and actual != item["sha256"]:
        note = f"sha256_drift(csv={item['sha256'][:12]},disk={actual[:12]})"
    return content, actual, note


def load_done_paths() -> set[str]:
    """从 success log 里恢复已成功的 path，用于 --resume。"""
    done: set[str] = set()
    if not SUCCESS_LOG.exists():
        return done
    for line in SUCCESS_LOG.read_text(encoding="utf-8", errors="replace").splitlines():
        # 格式：时间\t状态\tpath\tsha256
        parts = line.split("\t")
        if len(parts) >= 3:
            done.add(parts[2])
    return done


def log_line(fh, status: str, path: str, sha: str, detail: str = "") -> None:
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    tail = f"\t{detail}" if detail else ""
    fh.write(f"{ts}\t{status}\t{path}\t{sha}{tail}\n")
    fh.flush()


def post_upload(token: str, payload: dict, api_url: str) -> tuple[int, dict, str]:
    """返回 (http_status, body_dict, error_text)。网络层异常时 status=0。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        api_url,
        data=data,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "LifeOS-batch-uploader/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            body = r.read().decode("utf-8", errors="replace")
            try:
                return r.status, json.loads(body), ""
            except json.JSONDecodeError:
                return r.status, {}, f"non_json_response:{body[:120]}"
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(body)
        except json.JSONDecodeError:
            parsed = {}
        return e.code, parsed, f"http_{e.code}:{body[:200]}"
    except Exception as e:  # 网络、超时、DNS
        return 0, {}, f"{type(e).__name__}:{e}"


def describe_error(status: int, body: dict, err: str) -> str:
    code = body.get("error") or body.get("code") or ""
    if status == 409:
        return f"409 path_conflict {body.get('path', '')}".strip()
    if status == 413:
        lim = body.get("limit")
        return f"413 payload_too_large (bytes={body.get('bytes')}, limit={lim})"
    if status == 401:
        return f"401 {code or 'unauthorized'} —— 鉴权失败，检查 token"
    if status == 429:
        return "429 rate_limited"
    if status:
        return f"{status} {code or 'error'} {err[:160]}".strip()
    return f"network_error {err[:160]}"


# ---------------------------------------------------------------- 主流程

def main() -> int:
    ap = argparse.ArgumentParser(description="LifeOS 本地 MD 批量上传")
    ap.add_argument("--dry-run", action="store_true", help="只读本地与算哈希，不发请求")
    ap.add_argument("--test", type=int, default=0, metavar="N", help="只上传前 N 个，做连通性验证")
    ap.add_argument("--limit", type=int, default=0, metavar="N", help="最多处理 N 个")
    ap.add_argument("--resume", action="store_true", help="跳过 success log 中已成功的 path")
    ap.add_argument("--token", default=None, help="鉴权 token（优先于环境变量与 token 文件）")
    ap.add_argument("--only", default=None, metavar="SUBSTR",
                    help="只处理文件名包含该子串的条目，用于定向验证大文件")
    ap.add_argument("--api", default=API_URL, help="接口地址")
    args = ap.parse_args()

    api_url = args.api

    rows = load_manifest()
    total = len(rows)

    if args.resume:
        done = load_done_paths()
        rows = [r for r in rows if r["path"] not in done]
        print(f"[resume] 已成功 {len(done)} 个，本次待处理 {len(rows)} 个")

    if args.test:
        rows = rows[: args.test]
    elif args.limit:
        rows = rows[: args.limit]

    if args.only:
        rows = [r for r in rows if args.only in Path(r["path"]).name]
        print(f"[only] 命中 {len(rows)} 条")

    # ---------- DRY-RUN ----------
    if args.dry_run:
        missing = drift = 0
        total_bytes = 0
        for i, item in enumerate(rows, 1):
            try:
                content, actual, note = read_local(item)
            except FileNotFoundError as e:
                missing += 1
                if missing <= VERBOSE_ERRORS:
                    print(f"  [缺失] {e}")
                continue
            total_bytes += len(content.encode("utf-8"))
            if note:
                drift += 1
                if drift <= VERBOSE_ERRORS:
                    print(f"  [漂移] {Path(item['path']).name} {note}")
            if i % PROGRESS_EVERY == 0:
                print(f"  已检查 {i}/{len(rows)}")
        print(f"\n[DRY-RUN] 清单 {total} 条，本次 {len(rows)} 条；"
              f"缺失 {missing}，哈希漂移 {drift}；正文合计 {total_bytes/1024/1024:.1f} MB")
        print("未发出任何网络请求。")
        return 0

    # ---------- 真实上传 ----------
    token = strip_bearer(load_token(args.token))
    if not token:
        print("缺少鉴权 Token：请设置环境变量 LIFEOS_TOKEN，"
              f"或把 token 写进 {TOKEN_FILE}，或用 --token 传入。")
        return 2

    SUCCESS_LOG.parent.mkdir(parents=True, exist_ok=True)
    ok = skipped = failed = 0
    fail_preview: list[str] = []

    with SUCCESS_LOG.open("a", encoding="utf-8") as fok, \
         FAILED_LOG.open("a", encoding="utf-8") as ffail:

        fok.write(f"\n# ===== run {time.strftime('%Y-%m-%d %H:%M:%S')} "
                  f"target={len(rows)} =====\n")
        ffail.write(f"\n# ===== run {time.strftime('%Y-%m-%d %H:%M:%S')} "
                    f"target={len(rows)} =====\n")

        for i, item in enumerate(rows, 1):
            name = Path(item["path"]).name

            # 1) 读本地
            try:
                content, actual, note = read_local(item)
            except FileNotFoundError as e:
                failed += 1
                log_line(ffail, "missing_file", item["path"], item["sha256"], str(e))
                if len(fail_preview) < VERBOSE_ERRORS:
                    fail_preview.append(f"缺失 {name}")
                if i % PROGRESS_EVERY == 0:
                    print(f"已完成 {i}/{len(rows)}")
                continue
            except Exception as e:
                failed += 1
                log_line(ffail, "read_error", item["path"], item["sha256"],
                         f"{type(e).__name__}:{e}")
                if len(fail_preview) < VERBOSE_ERRORS:
                    fail_preview.append(f"读取失败 {name}")
                if i % PROGRESS_EVERY == 0:
                    print(f"已完成 {i}/{len(rows)}")
                continue

            payload = {
                "path": item["path"],
                "category": item["category"],
                "source": item["source"] or None,
                "time_range": item["time_range"] or None,
                "content": content,
                # 以磁盘真实内容为准：清单哈希若漂移，用实际哈希，避免云端身份错位
                "sha256": actual,
            }

            # 2) 发送（带有限重试）
            status, body, err = 0, {}, ""
            for attempt in range(1, MAX_RETRY + 1):
                status, body, err = post_upload(token, payload, api_url)
                retryable = status == 0 or status == 429 or status >= 500
                if retryable and attempt < MAX_RETRY:
                    time.sleep(2 * attempt)
                    continue
                break

            # 3) 归类结果
            if status == 201:
                ok += 1
                log_line(fok, "uploaded" + ("|" + note if note else ""),
                         item["path"], actual)
            elif status == 200 and body.get("skipped") is True:
                skipped += 1
                log_line(fok, "skipped_exists", item["path"], actual,
                         str(body.get("reason", "")))
            else:
                failed += 1
                reason = describe_error(status, body, err)
                log_line(ffail, "failed", item["path"], actual, reason)
                if len(fail_preview) < VERBOSE_ERRORS:
                    fail_preview.append(f"{name} → {reason}")

            if i % PROGRESS_EVERY == 0:
                print(f"已完成 {i}/{len(rows)}")
            time.sleep(INTERVAL)

    print(f"\n全部结束：成功 {ok}，已存在跳过 {skipped}，失败 {failed}（共 {len(rows)}）")
    print(f"成功日志：{SUCCESS_LOG}")
    print(f"失败日志：{FAILED_LOG}")
    if fail_preview:
        print("失败样例（前几条，完整见日志）：")
        for line in fail_preview:
            print("  - " + line)
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
