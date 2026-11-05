#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把一个已完成任务的 result 落盘成档案文档。

用途：打工仔产出更正/分析结果后，由人授权把结果写进 documents 表，
      让后续检索能同时看到"被作废的错误表述"和"更正声明"，避免二次幻觉。

用法：
  python apply_correction.py --task-id 7
  python apply_correction.py --task-id 7 --path "系统说明/误读纠正_青岛买房.md" --category correction
  python apply_correction.py --task-id 7 --dry-run

鉴权 Token 读取顺序：--token → 环境变量 LIFEOS_TOKEN → 同目录 .lifeos_token
"""

import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
API_BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
TOKEN_FILE = BASE_DIR / ".lifeos_token"

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass


def load_token(cli):
    if cli:
        return cli.strip()
    env = os.environ.get("LIFEOS_TOKEN", "").strip()
    if env:
        return env
    if TOKEN_FILE.exists():
        return TOKEN_FILE.read_text(encoding="utf-8").strip()
    return ""


def call(method, path, token, payload=None):
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    headers = {"Authorization": "Bearer " + token, "User-Agent": "LifeOS-apply-correction/1.0"}
    if data:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(API_BASE + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except json.JSONDecodeError:
            return e.code, {"raw": raw[:200]}
    except Exception as e:
        return 0, {"error": str(e)[:200]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--task-id", type=int, required=True)
    ap.add_argument("--path", default="系统说明/误读纠正_青岛买房.md")
    ap.add_argument("--category", default="correction")
    ap.add_argument("--time-range", default="2026-11-04")
    ap.add_argument("--source", default="system_task")
    ap.add_argument("--token", default=None)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    token = load_token(args.token)
    if not token:
        print("缺少 Token：设置 LIFEOS_TOKEN 或写进 scripts/.lifeos_token")
        return 2

    status, data = call("GET", "/api/tasks/list", token)
    if status != 200:
        print(f"[!] 取任务列表失败 HTTP {status}: {str(data)[:160]}")
        return 1

    task = next((t for t in data.get("tasks", []) if t.get("id") == args.task_id), None)
    if not task:
        print(f"[!] 列表里没有任务 #{args.task_id}（可能超过最近 50 条）")
        return 1

    result = (task.get("result") or "").strip()
    if not result:
        print(f"[!] 任务 #{args.task_id} 还没有 result，状态={task.get('status')}")
        return 1

    header = (
        f"> 来源：任务 #{task['id']}《{task.get('title', '')}》\n"
        f"> 类别：误读纠正（{args.category}）｜生成：{task.get('created_at', '')}"
        f"｜执行：{task.get('claimed_by') or '未记录'}\n"
        f"> 状态：已由本人确认，正式生效。本文件用于覆盖此前的错误表述。\n\n"
    )
    content = header + result + "\n"
    sha = hashlib.sha256(content.encode("utf-8")).hexdigest()

    print(f"任务     : #{task['id']} {task.get('title')} ({task.get('status')})")
    print(f"结果字数 : {len(result)}")
    print(f"目标路径 : {args.path}")
    print(f"文档字数 : {len(content)}｜sha256: {sha[:16]}…")

    if args.dry_run:
        print("[dry-run] 未上传。")
        print("-" * 40)
        print(content[:400])
        return 0

    payload = {
        "path": args.path,
        "category": args.category,
        "source": args.source,
        "time_range": args.time_range,
        "content": content,
        "sha256": sha,
    }
    status, res = call("POST", "/api/upload", token, payload)

    if status == 201:
        print(f"[🟢 已写入] id={res.get('id')} bytes={res.get('bytes')}")
        return 0
    if status == 200 and res.get("skipped"):
        print(f"[🟡 已存在跳过] reason={res.get('reason')} id={res.get('id')}")
        return 0
    if status == 409:
        print("[🔴 路径冲突] 云端已有同 path 但内容不同的记录。")
        print("    换个 --path（例如加日期后缀）再跑。")
        return 1
    print(f"[🔴 失败] HTTP {status} {str(res)[:200]}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
