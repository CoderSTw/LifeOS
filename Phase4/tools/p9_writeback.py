# -*- coding: utf-8 -*-
"""
Phase 9 收尾 · 把代码规范与验收报告写回云端系统档案

两条路径，故意不同：
  * 新报告  → INSERT 文档 + v1 版本（change_type=create）
  * 三份规范 → 走真实 REST PUT + expected_version（change_type=update，验证乐观锁在真文档上可用）

全程登记一条任务记录，并写 task_change，符合《云端任务与操作追溯规范》。
"""

import hashlib
import io
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q  # noqa: E402
from p9_doc_version_test import http, jhttp, Q  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DOCS = os.path.join(ROOT, "docs")

TASK_ID = "TASK-" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime()) + "-P9D"
NOW = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

NEW_DOCS = [
    ("第三步收尾_并发安全与追溯验收报告.md", "第三步收尾 · 并发安全与追溯验收报告", "report"),
]

UPD_DOCS = [
    ("云端文档版本管理规范.md", "云端文档版本管理规范 v2.0（乐观锁 + REST 入口）"),
    ("云端任务与操作追溯规范.md", "云端任务与操作追溯规范 v2.0（Agent 自动留痕 + 双向反查）"),
    ("云端统一接入规范.md", "云端统一接入规范 v1.1（文档读写 / 版本 / 立即整理）"),
]

RESULTS = []


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def read_local(name):
    return io.open(os.path.join(DOCS, name), encoding="utf-8", newline="").read()


def doc_id_of(path):
    return "DOC-" + hashlib.sha1(path.encode("utf-8")).hexdigest()[:12]


def rec(name, ok, detail):
    RESULTS.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("[PASS] " if ok else "[FAIL] ") + name)
    print("       " + json.dumps(detail, ensure_ascii=False)[:500])


def main():
    print("=" * 70)
    print("Phase 9 · 规范与报告写回云端系统档案")
    print("=" * 70)

    # ---------- 0. 任务记录 ----------
    q("DELETE FROM lifeos_task WHERE task_id = " + Q(TASK_ID))
    q("INSERT INTO lifeos_task (task_id, name, goal, source, client, agent, model, started_at, "
      "status, scope, task_type, input_reference, created_at) VALUES ("
      + ", ".join([Q(TASK_ID), Q("第三步收尾：并发安全 / Agent 追溯 / 版本管理"),
                   Q("修复并发写入、任务追溯、版本管理三项遗留问题，并把规范与验收报告写回云端"),
                   Q("user_instruction"), Q("WorkBuddy(Mac)"), Q("workbuddy-agent"),
                   Q("deepseek-chat"), Q(NOW), Q("running"),
                   Q("云端文档 400 份 / 版本 303 条 / 任务 6 条"), Q("doc_sync"),
                   Q("docs/第三步收尾_并发安全与追溯验收报告.md"), Q(NOW)]) + ")")
    rec("0. 建任务记录", bool(q("SELECT task_id FROM lifeos_task WHERE task_id = " + Q(TASK_ID))),
        {"task_id": TASK_ID})

    # ---------- 1. 新报告入库 ----------
    for name, title, dtype in NEW_DOCS:
        body = read_local(name)
        path = "云端文档/" + name
        did = doc_id_of(path)
        h = sha(body)
        nb = len(body.encode("utf-8"))
        q("DELETE FROM lifeos_document_version WHERE doc_id = " + Q(did))
        q("DELETE FROM lifeos_document WHERE doc_id = " + Q(did))
        q("INSERT INTO lifeos_document (doc_id, path, category, doc_type, title, adoption_status, "
          "sensitive, sync_level, bytes, sha256, body_md, body_included, review_status, "
          "content_hash, created_at, updated_at, doc_kind, storage_location, is_external, parsed, "
          "current_version, source_kind) VALUES ("
          + ", ".join([Q(did), Q(path), Q("系统档案"), Q(dtype), Q(title), Q("fact"), "0", "1",
                       str(nb), Q(h), Q(body), "1", Q("approved"), Q(h), Q(NOW), Q(NOW),
                       Q("system"), Q("cloud_d1"), "0", "1", "1", Q("workbuddy")]) + ")")
        q("INSERT INTO lifeos_document_version (version_id, doc_id, version, path, title, body_md, "
          "sha256, bytes, change_type, change_reason, changed_by, task_id, created_at) VALUES ("
          + ", ".join([Q(did + ":v1"), Q(did), "1", Q(path), Q(title), Q(body), Q(h), str(nb),
                       Q("create"), Q("第三步收尾交付文档入云"), Q("workbuddy-agent"),
                       Q(TASK_ID), Q(NOW)]) + ")")
        got = q("SELECT current_version, bytes, sha256 FROM lifeos_document WHERE doc_id = " + Q(did))
        rec("1. 新报告入库 " + name,
            bool(got) and got[0]["sha256"] == h and got[0]["bytes"] == nb,
            {"doc_id": did, "path": path, "bytes": nb, "current_version": got[0]["current_version"] if got else None})
        q("INSERT OR REPLACE INTO lifeos_task_change (change_id, task_id, entity_type, entity_id, "
          "action, before_version, after_version, detail, change_summary, created_at) VALUES ("
          + ", ".join([Q("CHG-" + TASK_ID + "-" + did[-10:]), Q(TASK_ID), Q("document"), Q(did),
                       Q("create"), "NULL", Q("v1"), Q("新建系统档案 " + path),
                       Q("新建系统档案 " + name), Q(NOW)]) + ")")

    # ---------- 2. 三份规范走 REST 更新 ----------
    for name, reason in UPD_DOCS:
        body = read_local(name)
        path = "云端文档/" + name
        row = q("SELECT doc_id, current_version, bytes FROM lifeos_document WHERE path = " + Q(path))
        if not row:
            rec("2. 更新规范 " + name, False, {"error": "云端不存在该文档", "path": path})
            continue
        did, ver = row[0]["doc_id"], row[0]["current_version"]
        code, resp = jhttp("PUT", "/api/documents/" + did, {
            "body": body,
            "expected_version": ver,
            "change_reason": reason,
            "actor": "workbuddy-agent",
            "task_id": TASK_ID,
        })
        ok = code == 200 and resp.get("version") == ver + 1
        # 复核：版本列表应 +1，且新版本正文与本地逐字符一致
        c2, v2 = jhttp("GET", "/api/documents/%s/versions/%d?max_chars=200000" % (did, ver + 1))
        same = v2.get("body") == body
        rec("2. 更新规范 " + name, ok and c2 == 200 and same,
            {"doc_id": did, "http": code, "old_version": ver,
             "new_version": resp.get("version"), "bytes": resp.get("bytes"),
             "sha_match": resp.get("sha256") == sha(body),
             "new_version_body_identical": same})
        q("INSERT OR REPLACE INTO lifeos_task_change (change_id, task_id, entity_type, entity_id, "
          "action, before_version, after_version, detail, change_summary, created_at) VALUES ("
          + ", ".join([Q("CHG-" + TASK_ID + "-" + did[-10:]), Q(TASK_ID), Q("document"), Q(did),
                       Q("update"), Q("v" + str(ver)), Q("v" + str(ver + 1)),
                       Q(reason), Q("更新系统档案 " + name), Q(NOW)]) + ")")

    # ---------- 3. 任务收尾 ----------
    n = len(q("SELECT change_id FROM lifeos_task_change WHERE task_id = " + Q(TASK_ID)))
    q("UPDATE lifeos_task SET status='completed', finished_at=" + Q(NOW) +
      ", result_summary=" + Q("新增 1 份报告、更新 3 份规范，全部带版本快照") +
      ", output_reference=" + Q("document:4") + ", result=" + Q("写入 4 份文档，版本与任务双向可查") +
      ", needs_review=0 WHERE task_id=" + Q(TASK_ID))
    rec("3. 任务收尾并关联变更", n == 4, {"task_id": TASK_ID, "change_rows": n})

    # ---------- 4. MCP 复核 ----------
    code, mcp = jhttp("POST", "/mcp", {
        "jsonrpc": "2.0", "id": 9101, "method": "tools/call",
        "params": {"name": "lifeos_tasks", "arguments": {"task_id": TASK_ID}}})
    p = (mcp.get("result") or {}).get("content") or []
    txt = p[0]["text"] if p and isinstance(p[0], dict) else ""
    try:
        d = json.loads(txt)
    except Exception:
        d = {}
    rec("4. MCP 可查回本次任务与 4 条变更",
        code == 200 and len(d.get("changes") or []) == 4,
        {"http": code, "task_status": (d.get("task") or {}).get("status"),
         "changes": len(d.get("changes") or [])})

    print("=" * 70)
    passed = sum(1 for r in RESULTS if r["ok"])
    print(f"结果：{passed}/{len(RESULTS)} 通过")

    out = os.path.join(ROOT, "Phase4", "output", "p9_writeback_result.json")
    with io.open(out, "w", encoding="utf-8", newline="") as f:
        f.write(json.dumps({"task_id": TASK_ID, "results": RESULTS}, ensure_ascii=False, indent=2))
    print("结果已写入：", out)
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
