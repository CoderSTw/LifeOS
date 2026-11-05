#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LifeOS 算力悬赏池 · 本地打工外挂

流程：每 10 秒 poll 一次 → 领到任务 → 干活（当前为模拟）→ submit 交差 → 继续。

设计文档：docs/Task_Engine_Design.md
接口：
  POST /api/tasks/poll    { worker_id }
  POST /api/tasks/submit  { task_id, result, status }

鉴权 Token 读取顺序（与 batch_upload.py 一致，不写死在代码里）：
  1) 命令行 --token
  2) 环境变量 LIFEOS_TOKEN
  3) 同目录文件 .lifeos_token（整行即 token，可带 "Bearer " 前缀）

用法：
  python agent_worker.py                          # 默认设备名=主机名
  python agent_worker.py --worker-id Windows-Office
  python agent_worker.py --once                   # 只轮询一次，适合验证
  python agent_worker.py --interval 5             # 改轮询间隔

Ctrl+C 优雅退出：不打断正在进行的交差，退出前打印本次统计。
"""

import argparse
import json
import os
import platform
import signal
import socket
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

# ---------------------------------------------------------------- 常量

BASE_DIR = Path(__file__).resolve().parent
API_BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
TOKEN_FILE = BASE_DIR / ".lifeos_token"

DEFAULT_INTERVAL = 10   # 轮询间隔（秒）
SIMULATE_SECONDS = 3    # 模拟干活耗时
TIMEOUT = 30            # 单请求超时
MAX_RETRY = 3           # 网络错误重试次数

# Windows 终端默认 GBK，emoji 会直接抛 UnicodeEncodeError
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass


# ---------------------------------------------------------------- 工具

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


def default_worker_id():
    """设备名：主机名-场景。主机名取不到时退回平台名。"""
    try:
        host = socket.gethostname().split(".")[0]
    except Exception:
        host = platform.system() or "device"
    return host or "unknown-device"


def post(path, payload, token):
    """返回 (http_status, body_dict, error_text)。网络异常时 status=0。"""
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        API_BASE.rstrip("/") + path,
        data=data,
        method="POST",
        headers={
            "Authorization": "Bearer " + token,
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "LifeOS-agent-worker/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            raw = r.read().decode("utf-8", errors="replace")
            try:
                return r.status, json.loads(raw), ""
            except json.JSONDecodeError:
                return r.status, {}, f"non_json:{raw[:120]}"
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = {}
        return e.code, parsed, f"http_{e.code}:{raw[:200]}"
    except Exception as e:
        return 0, {}, f"{type(e).__name__}:{e}"


def post_with_retry(path, payload, token):
    status, body, err = 0, {}, ""
    for attempt in range(1, MAX_RETRY + 1):
        status, body, err = post(path, payload, token)
        if (status == 0 or status == 429 or status >= 500) and attempt < MAX_RETRY:
            time.sleep(2 * attempt)
            continue
        break
    return status, body, err


def explain(status, body, err):
    code = body.get("error") or body.get("code") or ""
    if status == 401:
        return f"401 {code or 'unauthorized'} —— Token 无效或过期"
    if status == 403:
        return f"403 {code or 'forbidden'} —— 该凭证没有 write 权限"
    if status == 409:
        return f"409 {code} (current_status={body.get('current_status')})"
    if status:
        return f"{status} {code or 'error'} {err[:140]}".strip()
    return f"network_error {err[:140]}"


# ---------------------------------------------------------------- 干活

def do_the_work(task):
    """
    当前为模拟：睡 3 秒，把 payload 加上前缀当结果。

    ★ 将来接本地模型，只需要替换这个函数体（见设计文档 §6.1）。
      注意三点：
        1) 按 task["type"] 分流到不同档位的模型，不要一律用最大的；
        2) level == "red" 的任务不要自动执行，应落到人工确认队列；
        3) 开始前读 expires_at，剩余时间不足就主动 submit(failed)，
           别等 Worker 端回收——白算一场还会被判超时。
    """
    print(f"  ⏳ 处理中（模拟 {SIMULATE_SECONDS}s）…")
    time.sleep(SIMULATE_SECONDS)
    payload = task.get("payload") or ""
    return "【本地算力已处理】" + payload


# ---------------------------------------------------------------- 主循环

class Stats:
    def __init__(self):
        self.claimed = 0
        self.completed = 0
        self.failed = 0
        self.polls = 0
        self.started = time.time()

    def summary(self):
        mins = (time.time() - self.started) / 60
        return (f"本次运行 {mins:.1f} 分钟｜轮询 {self.polls} 次｜"
                f"接单 {self.claimed}｜完成 {self.completed}｜失败 {self.failed}")


def main():
    global API_BASE
    ap = argparse.ArgumentParser(description="LifeOS 算力悬赏池 · 本地打工外挂")
    ap.add_argument("--worker-id", default=None, help="接单设备名，默认取主机名")
    ap.add_argument("--interval", type=float, default=DEFAULT_INTERVAL, help="轮询间隔秒数，默认 10")
    ap.add_argument("--once", action="store_true", help="只轮询一次后退出（验证用）")
    ap.add_argument("--token", default=None, help="鉴权 token（优先于环境变量与 token 文件）")
    ap.add_argument("--api", default=API_BASE, help="接口根地址")
    args = ap.parse_args()

    API_BASE = args.api

    token = strip_bearer(load_token(args.token))
    if not token:
        print("缺少鉴权 Token：请设置环境变量 LIFEOS_TOKEN，"
              f"或把 token 写进 {TOKEN_FILE}，或用 --token 传入。")
        return 2

    worker_id = (args.worker_id or default_worker_id()).strip()
    stats = Stats()

    print("=" * 58)
    print("  LifeOS 算力悬赏池 · 本地打工外挂")
    print(f"  设备名   : {worker_id}")
    print(f"  接口     : {API_BASE}")
    print(f"  轮询间隔 : {args.interval}s{'（单次模式）' if args.once else ''}")
    print("  Ctrl+C 优雅退出")
    print("=" * 58)

    # Ctrl+C 只置标志位，不打断正在进行的交差
    stopping = {"flag": False}

    def on_sigint(signum, frame):
        if stopping["flag"]:
            print("\n强制退出。")
            sys.exit(130)
        stopping["flag"] = True
        print("\n收到退出信号，本轮结束后停止…（再按一次强制退出）")

    try:
        signal.signal(signal.SIGINT, on_sigint)
    except Exception:
        pass

    while not stopping["flag"]:
        stats.polls += 1

        # ---------- 1) 领任务 ----------
        status, body, err = post_with_retry("/api/tasks/poll", {"worker_id": worker_id}, token)

        if status != 200:
            print(f"[!] 轮询失败：{explain(status, body, err)}")
            if args.once:
                break
            # 鉴权/权限错误重试无意义，直接退出让人去修
            if status in (401, 403):
                print("鉴权不可用，停止轮询。")
                break
            time.sleep(args.interval)
            continue

        if body.get("reaped"):
            print(f"[♻️ 回收] 本轮把 {body['reaped']} 个超时任务置为 failed")

        if not body.get("has_task"):
            print(f"[🟡 空闲] 池子里没有待领取任务，{args.interval:g}s 后再来")
            if args.once:
                break
            time.sleep(args.interval)
            continue

        # ---------- 2) 接单 ----------
        task = body.get("task") or {}
        task_id = task.get("id")
        task_type = task.get("type")
        stats.claimed += 1
        print(f"[🟢 接单] 任务ID: {task_id} | 类型: {task_type}")
        print(f"         标题: {task.get('title')}")
        print(f"         截止: {task.get('expires_at')}")

        # ---------- 3) 干活 ----------
        try:
            result = do_the_work(task)
        except Exception as e:
            stats.failed += 1
            print(f"  [!] 处理异常：{type(e).__name__}: {e}")
            post_with_retry("/api/tasks/submit",
                            {"task_id": task_id,
                             "result": f"本地处理异常：{type(e).__name__}: {e}",
                             "status": "failed"},
                            token)
            if args.once:
                break
            time.sleep(args.interval)
            continue

        # ---------- 4) 交差 ----------
        status, body, err = post_with_retry(
            "/api/tasks/submit",
            {"task_id": task_id, "result": result, "status": "completed"},
            token,
        )

        if status == 200 and body.get("ok"):
            stats.completed += 1
            print("[🔵 交差] 任务完成！今日为您省下 DeepSeek 费用。")
        else:
            stats.failed += 1
            print(f"[🔴 交差失败] {explain(status, body, err)}")

        if args.once:
            break

        # ---------- 5) 下一轮 ----------
        if not stopping["flag"]:
            time.sleep(args.interval)

    print("-" * 58)
    print(stats.summary())
    print("已退出。")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("\n已中断。")
        sys.exit(130)
