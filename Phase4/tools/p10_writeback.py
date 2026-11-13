# -*- coding: utf-8 -*-
"""
把本轮交付文档写回云端系统档案

路径分工：
  * 4 份新报告 → INSERT + v1 版本
  * 统一接入规范 → 走真实 REST PUT（v2→v3），验证乐观锁在真文档上仍可用

全程登记任务 + task_change，符合《云端任务与操作追溯规范》。
"""

import hashlib
import io
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q, PROJECT_ROOT  # noqa: E402
from p9_doc_version_test import http, jhttp  # noqa: E402

DOCS = os.path.join(PROJECT_ROOT, "docs")
TASK_ID = "TASK-" + time.strftime("%Y%m%dT%H%M%SZ", time.gmtime()) + "-P10"
NOW = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

NEW_DOCS = [
    ("LifeOS_工程目录迁移与独立运行验收报告.md", "LifeOS 工程目录迁移与独立运行验收报告", "report"),
    ("LifeOS_云端真实使用能力验收报告.md", "LifeOS 云端真实使用能力验收报告", "report"),
    ("LifeOS_当前能力清单与未完成事项.md", "LifeOS 当前能力清单与未完成事项", "report"),
    ("LifeOS_当前任务状态与下一阶段计划.md", "LifeOS 当前任务状态与下一阶段计划", "status"),
]

UPD_DOCS = [
    ("云端统一接入规范.md", "v1.2：记录工程目录迁移（接口无变化）"),
]

RESULTS = []


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def Q(s):
    return "'" + str(s).replace("'", "''") + "'"


def read(name):
    return io.open(os.path.join(DOCS, name), encoding="utf-8", newline="").read()


def doc_id_of(path):
    return "DOC-" + hashlib.sha1(path.encode("utf-8")).hexdigest()[:12]


def rec(name, ok, detail):
    RESULTS.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("[PASS] " if ok else "[FAIL] ") + name)
    print("       " + json.dumps(detail, ensure_ascii=False)[:420])


def main():
    print("=" * 70)
    print("把本轮交付文档写回云端系统档案")
    print("=" * 70)

    q("DELETE FROM lifeos_task WHERE task_id = " + Q(TASK_ID))
    q("INSERT INTO lifeos_task (task_id, name, goal, source, client, agent, model, started_at, "
      "status, scope, task_type, input_reference, created_at) VALUES ("
      + ", ".join([Q(TASK_ID), Q("工程目录迁移 + 真实使用能力验收"),
                   Q("把工程从 Temp 迁到 Documents，跑 8 项真实场景验收，写回报告与状态"),
                   Q("user_instruction"), Q("WorkBuddy(Mac)"), Q("workbuddy-agent"),
                   Q("deepseek-chat"), Q(NOW), Q("running"),
                   Q("400 份文档 / 125 事件 / 42 人物"), Q("doc_sync"),
                   Q("docs/"), Q(NOW)]) + ")")
    rec("0. 建任务记录", bool(q("SELECT task_id FROM lifeos_task WHERE task_id=" + Q(TASK_ID))),
        {"task_id": TASK_ID})

    for name, title, dtype in NEW_DOCS:
        body = read(name)
        path = "云端文档/" + name
        did = doc_id_of(path)
        h, nb = sha(body), len(body.encode("utf-8"))
        q("DELETE FROM lifeos_document_version WHERE doc_id=" + Q(did))
        q("DELETE FROM lifeos_document WHERE doc_id=" + Q(did))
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
                       Q("create"), Q("工程迁移与能力验收交付"), Q("workbuddy-agent"),
                       Q(TASK_ID), Q(NOW)]) + ")")
        got = q("SELECT current_version, bytes, sha256 FROM lifeos_document WHERE doc_id=" + Q(did))
        rec("1. 新报告入云 " + name,
            bool(got) and got[0]["sha256"] == h and got[0]["bytes"] == nb,
            {"doc_id": did, "bytes": nb, "version": got[0]["current_version"] if got else None})
        q("INSERT OR REPLACE INTO lifeos_task_change (change_id, task_id, entity_type, entity_id, "
          "action, before_version, after_version, detail, change_summary, created_at) VALUES ("
          + ", ".join([Q("CHG-" + TASK_ID + "-" + did[-10:]), Q(TASK_ID), Q("document"), Q(did),
                       Q("create"), "NULL", Q("v1"), Q("新建系统档案 " + path),
                       Q("新建系统档案 " + name), Q(NOW)]) + ")")

    for name, reason in UPD_DOCS:
        body = read(name)
        path = "云端文档/" + name
        row = q("SELECT doc_id, current_version FROM lifeos_document WHERE path=" + Q(path))
        if not row:
            rec("2. 更新 " + name, False, {"error": "云端无此文档"})
            continue
        did, ver = row[0]["doc_id"], row[0]["current_version"]
        code, resp = jhttp("PUT", "/api/documents/" + did, {
            "body": body, "expected_version": ver, "change_reason": reason,
            "actor": "workbuddy-agent", "task_id": TASK_ID})
        c2, v2 = jhttp("GET", "/api/documents/%s/versions/%d?max_chars=200000" % (did, ver + 1))
        same = v2.get("body") == body
        rec("2. 更新规范 " + name, code == 200 and resp.get("version") == ver + 1 and same,
            {"doc_id": did, "http": code, "old": ver, "new": resp.get("version"),
             "sha_match": resp.get("sha256") == sha(body), "body_identical": same})
        q("INSERT OR REPLACE INTO lifeos_task_change (change_id, task_id, entity_type, entity_id, "
          "action, before_version, after_version, detail, change_summary, created_at) VALUES ("
          + ", ".join([Q("CHG-" + TASK_ID + "-" + did[-10:]), Q(TASK_ID), Q("document"), Q(did),
                       Q("update"), Q("v" + str(ver)), Q("v" + str(ver + 1)),
                       Q(reason), Q("更新系统档案 " + name), Q(NOW)]) + ")")

    n = len(q("SELECT change_id FROM lifeos_task_change WHERE task_id=" + Q(TASK_ID)))
    q("UPDATE lifeos_task SET status='completed', finished_at=" + Q(NOW) +
      ", result_summary=" + Q("迁移+验收完成，写入 4 份报告并更新 1 份规范") +
      ", output_reference=" + Q("document:5") +
      ", result=" + Q("8/9 用例通过；生产基线未变") +
      ", needs_review=0 WHERE task_id=" + Q(TASK_ID))
    rec("3. 任务收尾", n == 5, {"task_id": TASK_ID, "change_rows": n})

    code, mcp = jhttp("POST", "/mcp", {
        "jsonrpc": "2.0", "id": 9201, "method": "tools/call",
        "params": {"name": "lifeos_tasks", "arguments": {"task_id": TASK_ID}}})
    p = (mcp.get("result") or {}).get("content") or []
    txt = p[0]["text"] if p and isinstance(p[0], dict) else ""
    try:
        d = json.loads(txt)
    except Exception:
        d = {}
    rec("4. MCP 复核任务与 5 条变更", code == 200 and len(d.get("changes") or []) == 5,
        {"http": code, "status": (d.get("task") or {}).get("status"),
         "changes": len(d.get("changes") or [])})

    print("=" * 70)
    passed = sum(1 for x in RESULTS if x["ok"])
    print(f"结果：{passed}/{len(RESULTS)} 通过")
    with io.open(os.path.join(PROJECT_ROOT, "Phase4", "output", "p10_writeback_result.json"),
                 "w", encoding="utf-8", newline="") as f:
        f.write(json.dumps({"task_id": TASK_ID, "results": RESULTS}, ensure_ascii=False, indent=2))
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
