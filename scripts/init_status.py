#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把 docs/SYSTEM_STATUS.md 推进云端 D1（documents 表）

用途：让"系统说明书"不再只活在代码库里——网页端、其它设备都能通过
      GET /api/status 读到同一份内容。

调用：POST /api/upload
参数：
  path      系统说明/SYSTEM_STATUS.md
  category  system_status
  source    local_code
  time_range 2026-11-04
  sha256    文件字节的 SHA-256
  content   文件全文

幂等说明（重要）：
  /api/upload 先按 sha256 查重，同内容重复上传 → skipped，安全。
  但 documents.path 上有 UNIQUE 约束：**内容改了再传同一 path 会 409 path_conflict**。
  这种时候用 --versioned，把 path 变成
  `系统说明/SYSTEM_STATUS-20261104-100530.md`，保留历史版本，
  而 /api/status 按 updated DESC 取最新，仍然返回最新一份。

鉴权 Token 读取顺序（与其它脚本一致）：
  1) --token  2) 环境变量 LIFEOS_TOKEN  3) 同目录 .lifeos_token

退出码：
  0  成功（含"已存在跳过"）
  1  接口失败
  2  配置/文件问题
"""

import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PROJECT_DIR = BASE_DIR.parent
DOC_PATH = PROJECT_DIR / "docs" / "SYSTEM_STATUS.md"

API_BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
TOKEN_FILE = BASE_DIR / ".lifeos_token"

CLOUD_PATH = "系统说明/SYSTEM_STATUS.md"
CATEGORY = "system_status"
SOURCE = "local_code"
TIME_RANGE = "2026-11-05"

try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


def load_token(cli_token):
    if cli_token:
        return cli_token.strip()
    env = os.environ.get("LIFEOS_TOKEN", "").strip()
    if env:
        return env
    if TOKEN_FILE.exists():
        return TOKEN_FILE.read_text(encoding="utf-8").strip()
    return ""


def strip_bearer(tok):
    t = (tok or "").strip()
    if t.lower().startswith("bearer "):
        t = t[7:].strip()
    return t


def upload(token, api_base, payload):
    """返回 (http_status, body_dict, error_text)。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        api_base.rstrip("/") + "/api/upload",
        data=data,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
            # 必须带自定义 UA：裸 urllib 默认 UA 会被 Cloudflare 以 1010 拦成 403
            "User-Agent": "LifeOS-init-status/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read().decode("utf-8", errors="replace")
            try:
                return r.status, json.loads(raw), ""
            except json.JSONDecodeError:
                return r.status, {}, f"non_json:{raw[:150]}"
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except json.JSONDecodeError:
            body = {}
        return e.code, body, f"http_{e.code}:{raw[:200]}"
    except Exception as e:
        return 0, {}, f"{type(e).__name__}:{e}"


def main():
    ap = argparse.ArgumentParser(description="把 SYSTEM_STATUS.md 推到云端 D1")
    ap.add_argument("--versioned", action="store_true",
                    help="path 追加时间戳，内容变更时避免 409 path_conflict")
    ap.add_argument("--token", default=None, help="鉴权 token")
    ap.add_argument("--api", default=API_BASE, help="接口根地址")
    ap.add_argument("--dry-run", action="store_true", help="只读文件算哈希，不发请求")
    args = ap.parse_args()

    if not DOC_PATH.exists():
        print(f"[!] 文件不存在：{DOC_PATH}")
        return 2

    raw = DOC_PATH.read_bytes()
    sha = hashlib.sha256(raw).hexdigest()
    try:
        content = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        content = raw.decode("utf-8", errors="replace")

    cloud_path = CLOUD_PATH
    if args.versioned:
        stamp = time.strftime("%Y%m%d-%H%M%S")
        cloud_path = f"系统说明/SYSTEM_STATUS-{stamp}.md"

    print(f"本地文件 : {DOC_PATH}")
    print(f"大小     : {len(raw)} bytes / {len(content)} 字符")
    print(f"sha256   : {sha[:16]}…")
    print(f"云端 path: {cloud_path}")

    if args.dry_run:
        print("[dry-run] 未发出请求。")
        return 0

    token = strip_bearer(load_token(args.token))
    if not token:
        print("缺少鉴权 Token：请设置环境变量 LIFEOS_TOKEN，"
              f"或把 token 写进 {TOKEN_FILE}，或用 --token 传入。")
        return 2

    payload = {
        "path": cloud_path,
        "category": CATEGORY,
        "source": SOURCE,
        "time_range": TIME_RANGE,
        "content": content,
        "sha256": sha,
    }

    status, body, err = upload(token, args.api, payload)

    if status == 201:
        print(f"[🟢 已写入] id={body.get('id')} bytes={body.get('bytes')}")
        return 0
    if status == 200 and body.get("skipped"):
        print(f"[🟡 已存在跳过] reason={body.get('reason')} id={body.get('id')}")
        print("    内容与云端一致，无需重复上传。")
        return 0
    if status == 409:
        print("[🔴 路径冲突] 云端已有同 path 但内容不同的记录。")
        print("    原因：documents.path 有 UNIQUE 约束，内容改过就插不进同一条路径。")
        print("    解决：加 --versioned 重跑，会写成带时间戳的新路径，")
        print("          /api/status 按 updated DESC 取最新，仍会返回新版本。")
        return 1

    code = body.get("error") or body.get("code") or ""
    print(f"[🔴 失败] HTTP {status} {code} {err[:160]}".rstrip())
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)
