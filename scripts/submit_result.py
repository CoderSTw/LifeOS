#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LifeOS 算力悬赏池 · 单次交任务

配合 fetch_task.py 使用：AI 领到任务、处理完，把结果写成文件，再调这个脚本交差。

调用：POST /api/tasks/submit  { task_id, result, status: "completed" }

流程：
  1) 读 current_task.txt 拿 task_id（fetch_task.py 写入）
  2) 读 --result 指定的结果文件
  3) 提交
  4) 成功 → 删除 current_task.txt，打印 [🔵 交差成功]

鉴权 Token 读取顺序（与 fetch_task.py 一致）：
  1) 命令行 --token
  2) 环境变量 LIFEOS_TOKEN
  3) 同目录文件 .lifeos_token

退出码：
  0  交差成功
  1  网络/接口失败（current_task.txt 保留，可重试）
  2  缺少 Token / 缺少 task_id / 结果文件不存在
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
API_BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
TOKEN_FILE = BASE_DIR / ".lifeos_token"
TASK_FILE = BASE_DIR / "current_task.txt"

TIMEOUT = 60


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


def read_text_file(path):
    """读结果文件：优先 utf-8-sig（吃掉 BOM），失败退回 utf-8 replace。"""
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("utf-8", errors="replace")


def submit(token, api_base, task_id, result, status="completed"):
    data = json.dumps(
        {"task_id": task_id, "result": result, "status": status},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        api_base.rstrip("/") + "/api/tasks/submit",
        data=data,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
            # 必须带自定义 UA：裸 urllib 默认 UA 会被 Cloudflare 以 1010 拦成 403
            "User-Agent": "LifeOS-agent-worker/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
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
    ap = argparse.ArgumentParser(description="LifeOS 悬赏池 · 单次交任务")
    ap.add_argument("--result", required=True, help="处理结果文本文件的路径")
    ap.add_argument("--status", default="completed", choices=["completed", "failed"],
                    help="默认 completed；处理失败时用 failed")
    ap.add_argument("--token", default=None, help="鉴权 token")
    ap.add_argument("--api", default=API_BASE, help="接口根地址")
    args = ap.parse_args()

    token = strip_bearer(load_token(args.token))
    if not token:
        print("缺少鉴权 Token：请设置环境变量 LIFEOS_TOKEN，"
              f"或把 token 写进 {TOKEN_FILE}，或用 --token 传入。")
        return 2

    # 1) task_id
    if not TASK_FILE.exists():
        print(f"[!] 找不到 {TASK_FILE.name}：请先运行 fetch_task.py 领任务。")
        return 2
    raw_id = TASK_FILE.read_text(encoding="utf-8").strip()
    try:
        task_id = int(raw_id)
    except ValueError:
        print(f"[!] {TASK_FILE.name} 内容不是合法 task_id：{raw_id!r}")
        return 2
    if task_id <= 0:
        print(f"[!] task_id 非法：{task_id}")
        return 2

    # 2) 结果文件
    result_path = Path(args.result).expanduser()
    if not result_path.exists():
        print(f"[!] 结果文件不存在：{result_path}")
        return 2
    if not result_path.is_file():
        print(f"[!] 结果路径不是文件：{result_path}")
        return 2

    result = read_text_file(result_path)
    if not result.strip():
        print(f"[!] 结果文件是空的：{result_path}")
        return 2

    # 3) 提交
    status, body, err = submit(token, args.api, task_id, result, args.status)

    if status == 200 and body.get("ok"):
        try:
            TASK_FILE.unlink()
        except Exception as e:
            print(f"[!] 交差成功，但删除 {TASK_FILE.name} 失败：{e}")
        print("[🔵 交差成功]")
        print(f"         任务ID: {task_id} | 状态: {args.status} | "
              f"结果长度: {len(result)} 字符")
        return 0

    # 失败：保留 current_task.txt，方便重试
    code = body.get("error") or body.get("code") or ""
    if status == 409:
        print(f"[!] 交差被拒：任务不是 processing 状态"
              f"（current_status={body.get('current_status')}）。"
              f"{TASK_FILE.name} 已保留，请确认是否需要重领。")
    elif status == 404:
        print(f"[!] 交差失败：云端没有任务 {task_id}。{TASK_FILE.name} 已保留。")
    else:
        print(f"[!] 交差失败：HTTP {status} {code} {err[:150]}".rstrip())
        print(f"    {TASK_FILE.name} 已保留，可直接重跑本脚本。")
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)
