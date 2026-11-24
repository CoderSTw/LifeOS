# -*- coding: utf-8 -*-
"""
Phase 9 收尾 · 文档版本管理与乐观锁真实云端实测

测试对象：生产 Worker  https://lifeos-mvp.wanglei-lifeos.workers.dev
测试步骤（严格对应用户指令 1-8）：
  1. 创建 v1
  2. expected_version=1 修改为 v2
  3. 查询当前版本，确认 v2
  4. 查询历史 v1，确认正文完整（逐字符比对）
  5. expected_version=1 再次提交，必须 409
  6. 验证冲突操作没有覆盖 v2
  7. 安全条件下验证历史版本恢复
  8. 清理测试文档与测试记录，恢复基线

设计原则：
  * 所有"写入"都走真实 REST，只有"造种子数据"和"清理"走 D1
  * 每一步都记录 HTTP 状态码与响应体，便于写进验收报告
  * 清理前打印将被删除的行，清理后复核计数回到基线
"""

import json
import hashlib
import sys
import time
import urllib.request
import urllib.error
import io
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q  # noqa: E402

BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TOKEN = io.open(os.path.join(ROOT, ".tmp_p9"), encoding="utf-8").read().strip()

DOC_ID = "DOC-P9TEST-0001"
DOC_PATH = "system/_p9_version_test.md"

# 正文刻意包含：中文、emoji、CRLF、制表符、markdown 表格
BODY1 = (
    "# P9 并发测试文档 v1\r\n"
    "\r\n"
    "本文件仅用于验证文档版本管理与乐观锁，测试结束后删除。\r\n"
    "\r\n"
    "| 项目 | 值 |\r\n"
    "| --- | --- |\r\n"
    "| 版本 | 1 |\r\n"
    "| 标记 | 🧪 ALPHA |\r\n"
    "\r\n"
    "结尾固定串：P9-V1-END\r\n"
)
BODY2 = (
    "# P9 并发测试文档 v2\r\n"
    "\r\n"
    "本文件仅用于验证文档版本管理与乐观锁，测试结束后删除。\r\n"
    "v2 新增一行，用于确认正文确实被替换。\r\n"
    "\r\n"
    "| 项目 | 值 |\r\n"
    "| --- | --- |\r\n"
    "| 版本 | 2 |\r\n"
    "| 标记 | 🧪 BETA |\r\n"
    "\r\n"
    "结尾固定串：P9-V2-END\r\n"
)

RESULTS = []


def rec(step, name, ok, detail):
    RESULTS.append({"step": step, "name": name, "ok": bool(ok), "detail": detail})
    print(("[PASS] " if ok else "[FAIL] ") + f"步骤{step} {name}")
    print("       " + json.dumps(detail, ensure_ascii=False)[:600])
    return ok


def Q(s):
    """SQL 字符串字面量"""
    return "'" + str(s).replace("'", "''") + "'"


def http(method, path, payload=None, timeout=45):
    url = BASE + path
    data = None
    headers = {
        "authorization": "Bearer " + TOKEN,
        "accept": "application/json",
        # Cloudflare 会对 python-urllib 默认 UA 直接 403，必须显式声明
        "user-agent": "lifeos-p9-acceptance/1.0",
    }
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["content-type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=timeout) as r:
            raw = r.read().decode("utf-8", "replace")
            return r.status, raw
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")


def jhttp(method, path, payload=None):
    code, raw = http(method, path, payload)
    try:
        return code, json.loads(raw)
    except Exception:
        return code, {"_raw": raw[:500]}


def dump(label, code, body):
    """非预期响应时打印原始响应，便于定位"""
    print(f"  [{label}] HTTP {code} -> {json.dumps(body, ensure_ascii=False)[:800]}")


def sha(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()


def counts():
    r = q(
        "SELECT (SELECT COUNT(*) FROM lifeos_document) AS doc,"
        " (SELECT COUNT(*) FROM lifeos_document_version) AS ver,"
        " (SELECT COUNT(*) FROM lifeos_task) AS task,"
        " (SELECT COUNT(*) FROM lifeos_task_change) AS chg,"
        " (SELECT COUNT(*) FROM lifeos_inbox) AS inbox"
    )
    return r[0] if r else {}


def cleanup_doc():
    q(f"DELETE FROM lifeos_document_version WHERE doc_id = {Q(DOC_ID)}")
    q(f"DELETE FROM lifeos_document WHERE doc_id = {Q(DOC_ID)}")


def main():
    print("=" * 70)
    print("Phase 9 收尾 · 文档版本管理与乐观锁实测")
    print("=" * 70)

    # 先清理可能残留的旧测试数据，再取基线（否则基线会被上一轮残留污染）
    cleanup_doc()
    base = counts()
    print("测试前基线：", json.dumps(base, ensure_ascii=False))

    # ---------------- 步骤 1：创建 v1 ----------------
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    h1 = sha(BODY1)
    b1 = len(BODY1.encode("utf-8"))
    sql_doc = (
        "INSERT INTO lifeos_document (doc_id, path, category, doc_type, title, adoption_status, "
        "sensitive, sync_level, bytes, sha256, body_md, body_included, review_status, "
        "content_hash, created_at, updated_at, doc_kind, storage_location, is_external, "
        "parsed, current_version, source_kind) VALUES ("
        + ", ".join([
            Q(DOC_ID), Q(DOC_PATH), Q("system"), Q("test"), Q("P9 并发测试文档"),
            Q("fact"), "0", "1", str(b1), Q(h1), Q(BODY1), "1", Q("approved"),
            Q(h1), Q(now), Q(now), Q("system"), Q("cloud_d1"), "0", "1", "1", Q("p9_test"),
        ])
        + ")"
    )
    q(sql_doc)
    sql_ver = (
        "INSERT INTO lifeos_document_version (version_id, doc_id, version, path, title, body_md, "
        "sha256, bytes, change_type, change_reason, changed_by, task_id, created_at) VALUES ("
        + ", ".join([
            Q(DOC_ID + ":v1"), Q(DOC_ID), "1", Q(DOC_PATH), Q("P9 并发测试文档"),
            Q(BODY1), Q(h1), str(b1), Q("create"), Q("初始版本"), Q("p9-test-setup"),
            "NULL", Q(now),
        ])
        + ")"
    )
    q(sql_ver)
    row = q(f"SELECT doc_id, current_version, bytes, sha256, body_included FROM lifeos_document WHERE doc_id = {Q(DOC_ID)}")
    rec(1, "创建 v1（current_version=1，正文入库）",
        bool(row) and row[0]["current_version"] == 1 and row[0]["body_included"] == 1,
        row[0] if row else {})

    # ---------------- 步骤 2：expected_version=1 改为 v2 ----------------
    code, body = jhttp("PUT", "/api/documents/" + DOC_ID, {
        "body": BODY2,
        "expected_version": 1,
        "change_reason": "P9 测试：v1 → v2",
        "actor": "p9-test",
    })
    ok2 = code == 200 and body.get("version") == 2 and body.get("previous_version") == 1
    rec(2, "带 expected_version=1 提交 v2", ok2,
        {"http": code, "version": body.get("version"), "previous_version": body.get("previous_version"),
         "sha256_match": body.get("sha256") == sha(BODY2), "bytes": body.get("bytes")})

    # ---------------- 步骤 3：查询当前版本 ----------------
    code, body = jhttp("GET", "/api/documents/" + DOC_ID)
    cur = body.get("document") or {}
    ok3 = code == 200 and cur.get("current_version") == 2 and body.get("body") == BODY2
    rec(3, "查询当前版本 = v2 且正文为 v2", ok3,
        {"http": code, "current_version": cur.get("current_version"),
         "body_identical": body.get("body") == BODY2,
         "body_chars": body.get("body_chars_total")})

    # ---------------- 步骤 4：查询历史 v1 ----------------
    code, body = jhttp("GET", "/api/documents/%s/versions" % DOC_ID)
    vers = body.get("versions") or []
    code1, body1 = jhttp("GET", "/api/documents/%s/versions/1?max_chars=200000" % DOC_ID)
    v1_body = body1.get("body")
    same = (v1_body == BODY1)
    ok4 = (code == 200 and code1 == 200 and len(vers) == 2 and same
           and body1.get("version", {}).get("sha256") == sha(BODY1))
    rec(4, "历史 v1 存在且正文逐字符一致", ok4,
        {"list_http": code, "version_http": code1, "version_count": len(vers),
         "v1_sha_match": body1.get("version", {}).get("sha256") == sha(BODY1),
         "v1_chars": body1.get("body_chars_total"), "v1_chars_expected": len(BODY1),
         "char_by_char_identical": same,
         "v1_change_type": body1.get("version", {}).get("change_type")})

    # ---------------- 步骤 5：过期 expected_version=1 → 409 ----------------
    code, body = jhttp("PUT", "/api/documents/" + DOC_ID, {
        "body": BODY2 + "\r\n这条不该被写入：过期版本提交。\r\n",
        "expected_version": 1,
        "change_reason": "P9 测试：故意用过期版本号",
        "actor": "p9-test-stale",
    })
    ok5 = code == 409 and body.get("error") == "version_conflict" and body.get("current_version") == 2
    rec(5, "过期 expected_version=1 必须 409", ok5,
        {"http": code, "error": body.get("error"), "current_version": body.get("current_version"),
         "expected_version": body.get("expected_version")})

    # ---------------- 步骤 6：冲突未覆盖 v2 ----------------
    code, body = jhttp("GET", "/api/documents/" + DOC_ID)
    cur = body.get("document") or {}
    ok6 = (code == 200 and cur.get("current_version") == 2
           and cur.get("sha256") == sha(BODY2) and body.get("body") == BODY2)
    # 再确认没有产生 v3 快照
    codev, bodyv = jhttp("GET", "/api/documents/%s/versions" % DOC_ID)
    vlist = [v.get("version") for v in (bodyv.get("versions") or [])]
    ok6 = ok6 and sorted(vlist) == [1, 2]
    rec(6, "冲突提交未覆盖 v2，也未产生多余快照", ok6,
        {"current_version": cur.get("current_version"),
         "sha_unchanged": cur.get("sha256") == sha(BODY2),
         "body_identical": body.get("body") == BODY2,
         "version_list": vlist})

    # ---------------- 步骤 7：历史版本恢复 ----------------
    c_r, b_r = jhttp("PUT", "/api/documents/" + DOC_ID, {
        "restore_from_version": 1,
        "expected_version": 2,
        "change_reason": "P9 测试：从 v1 恢复",
        "actor": "p9-test",
    })
    if c_r != 200:
        dump("restore", c_r, b_r)
    ok7a = c_r == 200 and b_r.get("version") == 3 and b_r.get("change_type") == "restore"

    c_g, b_g = jhttp("GET", "/api/documents/" + DOC_ID)
    cur = b_g.get("document") or {}
    ok7b = c_g == 200 and cur.get("current_version") == 3 and b_g.get("body") == BODY1

    c_v, b_v = jhttp("GET", "/api/documents/%s/versions/3?max_chars=200000" % DOC_ID)
    if c_v != 200:
        dump("versions/3", c_v, b_v)
    v3 = b_v.get("version") if isinstance(b_v.get("version"), dict) else {}
    ok7c = (b_v.get("body") == BODY1 and v3.get("change_type") == "restore"
            and v3.get("change_reason") == "P9 测试：从 v1 恢复")
    rec(7, "从 v1 恢复为 v3（change_type=restore，正文回到 v1）", ok7a and ok7b and ok7c,
        {"restore_http": c_r, "restore_version": b_r.get("version"),
         "restore_change_type": b_r.get("change_type"),
         "restored_from": b_r.get("restored_from"),
         "get_http": c_g, "current_version": cur.get("current_version"),
         "body_identical_to_v1": b_g.get("body") == BODY1,
         "v3_http": c_v, "v3_change_type": v3.get("change_type"),
         "v3_change_reason": v3.get("change_reason"),
         "v3_body_identical_to_v1": b_v.get("body") == BODY1})

    # 额外：恢复也要遵守乐观锁
    code, body = jhttp("PUT", "/api/documents/" + DOC_ID, {
        "restore_from_version": 2, "expected_version": 2, "actor": "p9-test-stale"})
    rec("7b", "恢复同样受乐观锁保护（过期版本号 → 409）",
        code == 409, {"http": code, "error": body.get("error"),
                      "current_version": body.get("current_version")})

    # 额外：缺少 expected_version → 400
    code, body = jhttp("PUT", "/api/documents/" + DOC_ID, {"body": "x"})
    rec("7c", "缺少 expected_version 直接 400（禁止盲写）",
        code == 400 and body.get("error") == "missing_expected_version",
        {"http": code, "error": body.get("error")})

    # ---------------- 步骤 8：清理 ----------------
    before_clean = counts()
    print("清理前计数：", json.dumps(before_clean, ensure_ascii=False))
    cleanup_doc()
    after_clean = counts()
    ok8 = (after_clean.get("doc") == base.get("doc")
           and after_clean.get("ver") == base.get("ver"))
    rec(8, "清理测试文档与版本快照，计数回到基线", ok8,
        {"before": before_clean, "after": after_clean, "baseline": base})

    print("=" * 70)
    passed = sum(1 for r in RESULTS if r["ok"])
    print(f"结果：{passed}/{len(RESULTS)} 通过")
    print("=" * 70)

    out = os.path.join(ROOT, "Phase4", "output", "p9_doc_version_result.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with io.open(out, "w", encoding="utf-8", newline="") as f:
        f.write(json.dumps({"base": base, "results": RESULTS}, ensure_ascii=False, indent=2))
    print("结果已写入：", out)
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
