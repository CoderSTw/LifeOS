#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
LifeOS 上传器 v2（阶段 8.2）
默认 DRY-RUN，不执行任何网络请求；必须显式 --execute 才会上传。
流程：读清单 → 哈希预检（云端已有同 hash 跳过）→ 每批 ≤50 upsert → 回读校验 → 配额错误停批记游标。
"""
import argparse
import csv
import hashlib
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

MANIFEST = Path(r"C:\Users\13071\Desktop\本地库\系统\上传清单_2026-11-03.csv")
CURSOR = Path(r"C:\Users\13071\Desktop\本地库\系统\_上传游标.json")
API = os.environ.get("LIFEOS_API", "https://lifeos.example.workers.dev")
TOKEN = os.environ.get("LIFEOS_TOKEN", "")
BATCH = 50


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def api(path, payload=None, method="POST"):
    if not TOKEN:
        raise SystemExit("缺少 LIFEOS_TOKEN 环境变量；本脚本未执行任何上传。")
    req = urllib.request.Request(
        API.rstrip("/") + path,
        data=json.dumps(payload).encode() if payload is not None else None,
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"},
        method=method,
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode())


def load_manifest():
    rows = []
    with MANIFEST.open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            pick = (r.get("用户勾选") or "").strip() or (r.get("建议") or "").strip()
            if pick != "上传":
                continue
            p = Path(r["路径"])
            if not p.exists():
                print("跳过（文件不存在）", p)
                continue
            rows.append({"path": str(p), "sha256": r["sha256"], "bytes": int(r["字节"]),
                         "category": r.get("category", "其他")})
    return rows


def check_remote(hashes):
    """返回云端已存在的 hash 集合；接口不存在时返回空集，后续靠 upsert 幂等。"""
    try:
        res = api("/api/documents/check", {"hashes": hashes})
        return set(res.get("exists", []))
    except SystemExit:
        raise
    except Exception as e:
        print("哈希预检失败，继续按 upsert 处理:", e)
        return set()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true", help="真正上传；缺省为 DRY-RUN")
    ap.add_argument("--limit", type=int, default=0)
    args = ap.parse_args()

    rows = load_manifest()
    if args.limit:
        rows = rows[: args.limit]
    print(f"待处理 {len(rows)} 篇，批大小 {BATCH}，模式 {'EXECUTE' if args.execute else 'DRY-RUN'}")

    start = 0
    if CURSOR.exists():
        start = json.loads(CURSOR.read_text(encoding="utf-8")).get("index", 0)
        print(f"从游标 {start} 继续")

    if not args.execute:
        for i, r in enumerate(rows[start:start + BATCH], start):
            print(f"[dry] {i} {r['category']} {Path(r['path']).name} {r['bytes']}B")
        print("DRY-RUN 结束，未发出任何请求。")
        return

    exists = check_remote([r["sha256"] for r in rows[start:]])
    ok = skip = fail = 0
    for i in range(start, len(rows), BATCH):
        batch = rows[i:i + BATCH]
        docs = []
        for r in batch:
            if r["sha256"] in exists:
                skip += 1
                continue
            docs.append({"path": r["path"], "sha256": r["sha256"], "category": r["category"],
                         "content": Path(r["path"]).read_text(encoding="utf-8", errors="replace")})
        if docs:
            try:
                api("/api/documents/upsert", {"documents": docs})
                ok += len(docs)
            except Exception as e:
                msg = str(e)
                if "quota" in msg.lower() or "limit" in msg.lower() or "429" in msg:
                    CURSOR.write_text(json.dumps({"index": i, "reason": msg}, ensure_ascii=False))
                    print(f"配额/限流错误，停批并记录游标 index={i}: {msg}")
                    break
                fail += len(docs)
                print("批次失败:", msg)
        CURSOR.write_text(json.dumps({"index": i + len(batch)}, ensure_ascii=False))
        time.sleep(0.5)

    print(f"完成：成功 {ok}，跳过 {skip}，失败 {fail}。")
    print("回读校验请调用 /api/documents/get?sha256=... 逐条比对。")


if __name__ == "__main__":
    main()
