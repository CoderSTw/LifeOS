# -*- coding: utf-8 -*-
"""
Phase 9 收尾 · Agent 任务追溯真实链路测试

链路：POST /api/inbox → POST /api/inbox/process（与 cron 同一个 inboxProcess）
      → DeepSeek 真实调用 → 写 lifeos_task / lifeos_task_change
      → 正向查（任务改了哪些档案）+ 反向查（这条 Inbox 被哪些任务处理过）
      → MCP tools/call 复核
      → 清理
"""

import json
import io
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q  # noqa: E402
from p9_doc_version_test import http, jhttp  # noqa: E402  (复用带 UA/禁代理的请求封装)

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MARK = "P9TRACE-" + time.strftime("%H%M%S")
CONTENT = (
    "今天下午陪我爸去了趟辉县老家的集市，他在响器班给人拉板胡，"
    "我在旁边听了一下午。回来的路上他说腰有点疼。"
    "（" + MARK + " 测试记录，仅用于验证任务追溯，稍后删除）"
)

RESULTS = []


def rec(name, ok, detail):
    RESULTS.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("[PASS] " if ok else "[FAIL] ") + name)
    print("       " + json.dumps(detail, ensure_ascii=False)[:900])
    return ok


def Q(s):
    return "'" + str(s).replace("'", "''") + "'"


def main():
    print("=" * 70)
    print("Phase 9 · Agent 任务追溯真实链路测试")
    print("=" * 70)

    base_task = q("SELECT COUNT(*) AS n FROM lifeos_task")[0]["n"]
    base_chg = q("SELECT COUNT(*) AS n FROM lifeos_task_change")[0]["n"]
    base_inbox = q("SELECT COUNT(*) AS n FROM lifeos_inbox")[0]["n"]
    print(f"基线：task={base_task} task_change={base_chg} inbox={base_inbox}")

    # ---------- 1. 提交 Inbox ----------
    code, body = jhttp("POST", "/api/inbox", {
        "content": CONTENT,
        "source": "p9_test",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime()),
    })
    inbox_id = body.get("inbox_id")
    rec("1. 提交 Inbox 条目", code in (200, 201) and bool(inbox_id),
        {"http": code, "inbox_id": inbox_id, "duplicate": body.get("duplicate"),
         "ai_ready": body.get("ai_ready")})
    if not inbox_id:
        return 1

    # ---------- 2. 触发整理（与 cron 同一函数） ----------
    t0 = time.time()
    code, body = jhttp("POST", "/api/inbox/process?limit=5")
    cost = round(time.time() - t0, 1)
    rec("2. 触发云端整理（DeepSeek 真实调用）",
        code == 200 and body.get("ai") is True and body.get("picked", 0) >= 1,
        {"http": code, "picked": body.get("picked"), "organized": body.get("organized"),
         "needs_review": body.get("needs_review"), "failed": body.get("failed"),
         "ai": body.get("ai"), "cost_s": cost})

    # ---------- 3. 任务记录是否真的写入 ----------
    rows = q("SELECT * FROM lifeos_task WHERE source_inbox_id = " + Q(inbox_id))
    t = rows[0] if rows else {}
    rec("3. lifeos_task 写入（含 task_type / input_reference / result_summary）",
        bool(t) and t.get("status") in ("completed", "needs_review")
        and t.get("task_type") == "inbox_organize"
        and bool(t.get("input_reference")) and bool(t.get("started_at"))
        and bool(t.get("finished_at")) and t.get("model"),
        {k: t.get(k) for k in ("task_id", "name", "task_type", "status", "agent", "model",
                               "started_at", "finished_at", "input_reference",
                               "output_reference", "result_summary", "needs_review",
                               "source", "client")})

    task_id = t.get("task_id")

    # ---------- 4. 任务变更是否写入（正向） ----------
    chg = q("SELECT * FROM lifeos_task_change WHERE task_id = " + Q(task_id)) if task_id else []
    rec("4. lifeos_task_change 写入（任务 → 档案，正向可查）",
        len(chg) >= 1 and all(c.get("change_summary") for c in chg),
        [{"entity_type": c.get("entity_type"), "entity_id": c.get("entity_id"),
          "action": c.get("action"), "before": c.get("before_version"),
          "after": c.get("after_version"), "summary": c.get("change_summary")} for c in chg])

    # ---------- 5. 反向查：这条 Inbox 被哪些任务处理过 ----------
    rev = q("SELECT task_id, status, finished_at FROM lifeos_task WHERE source_inbox_id = " + Q(inbox_id))
    rev2 = q("SELECT task_id, action, change_summary FROM lifeos_task_change "
             "WHERE entity_type = 'inbox' AND entity_id = " + Q(inbox_id))
    rec("5. 反向可查（Inbox → 任务 / Inbox → 变更）",
        len(rev) >= 1 and len(rev2) >= 1, {"tasks": rev, "changes": rev2})

    # ---------- 6. MCP tools/call 复核 ----------
    code, mcp = jhttp("POST", "/mcp", {
        "jsonrpc": "2.0", "id": 9001, "method": "tools/call",
        "params": {"name": "lifeos_tasks", "arguments": {"task_id": task_id}},
    })
    payload = (mcp.get("result") or {}).get("content") or []
    txt = payload[0]["text"] if payload and isinstance(payload[0], dict) else ""
    parsed = {}
    try:
        parsed = json.loads(txt)
    except Exception:
        pass
    data = parsed if isinstance(parsed, dict) else {}
    task_obj = data.get("task") or data.get("data", {}).get("task") or {}
    changes = data.get("changes") or data.get("data", {}).get("changes") or []
    rec("6. MCP lifeos_tasks 能按 task_id 查回同一条任务",
        code == 200 and bool(task_obj) and len(changes) >= 1,
        {"http": code, "mcp_task_id": task_obj.get("task_id"),
         "mcp_task_type": task_obj.get("task_type"),
         "mcp_source_inbox_id": task_obj.get("source_inbox_id"),
         "changes": len(changes)})

    # ---------- 6b. MCP 反向查：按 source_inbox_id ----------
    code, mcp2 = jhttp("POST", "/mcp", {
        "jsonrpc": "2.0", "id": 9002, "method": "tools/call",
        "params": {"name": "lifeos_tasks", "arguments": {"source_inbox_id": inbox_id}},
    })
    p2 = (mcp2.get("result") or {}).get("content") or []
    t2 = p2[0]["text"] if p2 and isinstance(p2[0], dict) else ""
    try:
        d2 = json.loads(t2)
    except Exception:
        d2 = {}
    rec("6b. MCP 可按 source_inbox_id 反查任务",
        code == 200 and (d2.get("count") or 0) >= 1,
        {"http": code, "count": d2.get("count"),
         "task_ids": [x.get("task_id") for x in (d2.get("tasks") or [])]})

    # ---------- 7. Inbox 自身状态 ----------
    ib = q("SELECT inbox_id, status, linked_entity_type, linked_entity_id, processed_at, "
           "attempts, error FROM lifeos_inbox WHERE inbox_id = " + Q(inbox_id))
    rec("7. Inbox 状态已从 pending 推进", bool(ib) and ib[0]["status"] in
        ("organized", "needs_review", "failed"),
        ib[0] if ib else {})

    # ---------- 8. 清理 ----------
    # 若 AI 判定为 organized，会生成 draft 事件，一并清理
    ev = q("SELECT event_id FROM lifeos_event WHERE source_ref = " + Q("INBOX:" + inbox_id))
    for e in ev:
        q("DELETE FROM lifeos_event WHERE event_id = " + Q(e["event_id"]))
    q("DELETE FROM lifeos_task_change WHERE task_id = " + Q(task_id)) if task_id else None
    q("DELETE FROM lifeos_task WHERE task_id = " + Q(task_id)) if task_id else None
    q("DELETE FROM lifeos_inbox WHERE inbox_id = " + Q(inbox_id))

    after = {
        "task": q("SELECT COUNT(*) AS n FROM lifeos_task")[0]["n"],
        "chg": q("SELECT COUNT(*) AS n FROM lifeos_task_change")[0]["n"],
        "inbox": q("SELECT COUNT(*) AS n FROM lifeos_inbox")[0]["n"],
        "event": q("SELECT COUNT(*) AS n FROM lifeos_event")[0]["n"],
    }
    ev_base = base_task  # 仅占位
    rec("8. 清理测试记录，计数回到基线",
        after["task"] == base_task and after["chg"] == base_chg and after["inbox"] == base_inbox,
        {"baseline": {"task": base_task, "chg": base_chg, "inbox": base_inbox},
         "after": after, "draft_events_removed": len(ev)})

    print("=" * 70)
    passed = sum(1 for r in RESULTS if r["ok"])
    print(f"结果：{passed}/{len(RESULTS)} 通过")

    out = os.path.join(ROOT, "Phase4", "output", "p9_task_trace_result.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with io.open(out, "w", encoding="utf-8", newline="") as f:
        f.write(json.dumps({"mark": MARK, "inbox_id": inbox_id, "task_id": task_id,
                            "results": RESULTS}, ensure_ascii=False, indent=2))
    print("结果已写入：", out)
    return 0 if passed == len(RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
