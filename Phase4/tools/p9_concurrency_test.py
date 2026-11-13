# -*- coding: utf-8 -*-
"""
Phase 9 收尾 · 乐观锁真实并发竞争测试

同时发起 N 个 PUT，全部携带同一个 expected_version：
  * 必须恰好 1 个 200 成功
  * 其余全部 409 version_conflict
  * 最终 current_version 只能 +1（不能出现 v3/v4）
  * 最终正文必须等于唯一成功者的正文
  * 版本快照只能新增 1 条

这验证的是"条件 UPDATE + 单事务 batch"在真实并发下不会写出半成品或丢失版本。
"""

import json
import hashlib
import io
import os
import sys
import threading
import time
import urllib.request
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q  # noqa: E402

BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TOKEN = io.open(os.path.join(ROOT, ".tmp_p9"), encoding="utf-8").read().strip()

DOC_ID = "DOC-P9RACE-0001"
DOC_PATH = "system/_p9_race_test.md"
N = 8


def Q(s):
    return "'" + str(s).replace("'", "''") + "'"


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def http(method, path, payload=None, timeout=60):
    url = BASE + path
    data = None
    headers = {
        "authorization": "Bearer " + TOKEN,
        "accept": "application/json",
        "user-agent": "lifeos-p9-race/1.0",
    }
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["content-type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"_raw": raw[:300]}


def cleanup():
    q(f"DELETE FROM lifeos_document_version WHERE doc_id = {Q(DOC_ID)}")
    q(f"DELETE FROM lifeos_document WHERE doc_id = {Q(DOC_ID)}")


def seed_v1(text):
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    h = sha(text)
    cols = ("doc_id, path, category, doc_type, title, adoption_status, sensitive, sync_level, "
            "bytes, sha256, body_md, body_included, review_status, content_hash, created_at, "
            "updated_at, doc_kind, storage_location, is_external, parsed, current_version, source_kind")
    vals = ", ".join([
        Q(DOC_ID), Q(DOC_PATH), Q("system"), Q("test"), Q("P9 并发竞争测试"),
        Q("fact"), "0", "1", str(len(text.encode("utf-8"))), Q(h), Q(text), "1",
        Q("approved"), Q(h), Q(now), Q(now), Q("system"), Q("cloud_d1"), "0", "1", "1",
        Q("p9_race"),
    ])
    q(f"INSERT INTO lifeos_document ({cols}) VALUES ({vals})")
    q("INSERT INTO lifeos_document_version (version_id, doc_id, version, path, title, body_md, "
      "sha256, bytes, change_type, change_reason, changed_by, task_id, created_at) VALUES ("
      + ", ".join([Q(DOC_ID + ":v1"), Q(DOC_ID), "1", Q(DOC_PATH), Q("P9 并发竞争测试"),
                   Q(text), Q(h), str(len(text.encode("utf-8"))), Q("create"),
                   Q("初始版本"), Q("p9-race-setup"), "NULL", Q(now)]) + ")")


def main():
    print("=" * 70)
    print(f"Phase 9 · 乐观锁并发竞争测试（{N} 个客户端同时写）")
    print("=" * 70)

    cleanup()
    base_text = "# P9 并发竞争 v1\n\n基线版本，等待并发写入。\n"
    seed_v1(base_text)
    print("种子 v1 已建立，current_version=1")

    bodies = [f"# P9 并发竞争 · 客户端 {i}\n\n本次写入来自并发线程 {i}。\n" for i in range(N)]
    barrier = threading.Barrier(N)
    results = [None] * N

    def worker(i):
        barrier.wait()  # 让所有线程尽量同时发出请求
        code, body = http("PUT", "/api/documents/" + DOC_ID, {
            "body": bodies[i],
            "expected_version": 1,
            "change_reason": f"P9 并发写入 {i}",
            "actor": f"p9-race-{i}",
        })
        results[i] = {"i": i, "http": code, "version": body.get("version"),
                      "error": body.get("error"), "sha256": body.get("sha256")}

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(N)]
    t0 = time.time()
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    elapsed = round(time.time() - t0, 2)

    ok = [r for r in results if r["http"] == 200]
    conflict = [r for r in results if r["http"] == 409]
    other = [r for r in results if r["http"] not in (200, 409)]

    print(f"耗时 {elapsed}s")
    for r in results:
        print("  ", json.dumps(r, ensure_ascii=False))

    # 复核终态
    code, doc = http("GET", "/api/documents/" + DOC_ID)
    cur = doc.get("document") or {}
    code_v, vers = http("GET", "/api/documents/%s/versions" % DOC_ID)
    vlist = [v.get("version") for v in (vers.get("versions") or [])]

    winner = ok[0] if len(ok) == 1 else None
    winner_body = bodies[winner["i"]] if winner else None
    checks = {
        "恰好 1 个成功": len(ok) == 1,
        f"其余 {N-1} 个全部 409": len(conflict) == N - 1,
        "无其他异常状态": len(other) == 0,
        "current_version 只 +1（=2）": cur.get("current_version") == 2,
        "版本快照只新增 1 条（[2,1]）": sorted(vlist) == [1, 2],
        "终态正文 = 唯一成功者正文": doc.get("body") == winner_body,
        "终态 sha256 = 成功者 sha256": bool(winner) and cur.get("sha256") == winner.get("sha256"),
    }
    for k, v in checks.items():
        print(("[PASS] " if v else "[FAIL] ") + k)

    passed = sum(1 for v in checks.values() if v)
    print("=" * 70)
    print(f"结果：{passed}/{len(checks)} 通过")

    out = os.path.join(ROOT, "Phase4", "output", "p9_concurrency_result.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with io.open(out, "w", encoding="utf-8", newline="") as f:
        f.write(json.dumps({
            "n": N, "elapsed_s": elapsed, "results": results,
            "final_current_version": cur.get("current_version"),
            "final_version_list": vlist,
            "checks": checks, "passed": passed, "total": len(checks),
        }, ensure_ascii=False, indent=2))
    print("结果已写入：", out)

    # 清理
    cleanup()
    print("测试数据已清理")
    return 0 if passed == len(checks) else 1


if __name__ == "__main__":
    sys.exit(main())
