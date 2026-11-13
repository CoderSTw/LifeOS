#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LifeOS 算力悬赏池 · 单次领任务

供 Qoder / 千问办公等"对话型 AI 客户端"单次调用：
  跑一次 → 要么领到任务（打印 payload、存 task_id），要么告诉你没活儿。

与 agent_worker.py 的区别：这里**不做循环**。AI 客户端自己决定什么时候再调一次。

调用：POST /api/tasks/poll  { worker_id: "Agent-Worker" }

产出：
  终端      —— 领到则完整打印 payload；没领到打印 [🟡 没活儿了]
  current_task.txt —— 领到时写入 task_id，供 submit_result.py 交差后删除

鉴权 Token 读取顺序（与 batch_upload.py / agent_worker.py 一致）：
  1) 命令行 --token
  2) 环境变量 LIFEOS_TOKEN
  3) 同目录文件 .lifeos_token

退出码：
  0  正常（领到任务，或池子为空）
  1  网络/接口失败
  2  缺少 Token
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

WORKER_ID = "Agent-Worker"   # 固定机器名，按需求写死
TIMEOUT = 30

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


def poll(token, api_base):
    """返回 (status, body, error_text)。"""
    data = json.dumps({"worker_id": WORKER_ID}).encode("utf-8")
    req = urllib.request.Request(
        api_base.rstrip("/") + "/api/tasks/poll",
        data=data,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
            # 必须带自定义 UA：裸 urllib 的默认 UA 会被 Cloudflare 以 1010 拦成 403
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
    ap = argparse.ArgumentParser(description="LifeOS 悬赏池 · 单次领任务")
    ap.add_argument("--token", default=None, help="鉴权 token")
    ap.add_argument("--api", default=API_BASE, help="接口根地址")
    args = ap.parse_args()

    token = strip_bearer(load_token(args.token))
    if not token:
        print("缺少鉴权 Token：请设置环境变量 LIFEOS_TOKEN，"
              f"或把 token 写进 {TOKEN_FILE}，或用 --token 传入。")
        return 2

    status, body, err = poll(token, args.api)

    if status != 200:
        code = body.get("error") or body.get("code") or ""
        print(f"[!] 领任务失败：HTTP {status} {code} {err[:150]}".rstrip())
        return 1

    if body.get("reaped"):
        print(f"[♻️ 回收] 本轮把 {body['reaped']} 个超时任务置为 failed")

    if not body.get("has_task"):
        print("[🟡 没活儿了]")
        return 0

    task = body.get("task") or {}
    task_id = task.get("id")

    # 上一个任务还没交差就再领：提示但不阻塞（是否覆盖由调用方决定）
    if TASK_FILE.exists():
        try:
            old = TASK_FILE.read_text(encoding="utf-8").strip()
        except Exception:
            old = ""
        if old and old != str(task_id):
            print(f"[!] 注意：current_task.txt 里还留着未交差的任务 {old}，"
                  f"将被覆盖为 {task_id}。若 {old} 还需交差，请先跑 submit_result.py。")

    TASK_FILE.write_text(str(task_id), encoding="utf-8")

    print(f"[🟢 接单] 任务ID: {task_id} | 类型: {task.get('type')}")
    print(f"         标题: {task.get('title')}")
    print(f"         等级: {task.get('level')} | 截止: {task.get('expires_at')}")
    if task.get("description"):
        print(f"         说明: {task.get('description')}")
    print("─" * 58)
    print("payload（完整内容，供你处理）：")
    payload = task.get("payload")
    print(payload if payload is not None else "(无 payload)")
    print("─" * 58)
    print(f"task_id={task_id} 已写入 {TASK_FILE.name}，处理完调用 submit_result.py 交差。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)
