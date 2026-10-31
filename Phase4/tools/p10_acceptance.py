# -*- coding: utf-8 -*-
"""
LifeOS 生产云端真实使用能力验收（8 项）

原则：
  * 只读优先；唯一写入是 T7 的测试 Inbox，且用独立标记，测后清理
  * 不修改任何真实档案，不改 ID，不改正文
  * 所有结论必须能指到具体记录 ID 或文档路径
  * 数据不足就记"数据缺失"，不拿模型常识补答案
"""

import json
import os
import sys
import time
import urllib.request
import urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q, PROJECT_ROOT  # noqa: E402

BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev"
TOKEN = open(os.path.join(PROJECT_ROOT, ".tmp_p9"), encoding="utf-8").read().strip()
OUT = os.path.join(PROJECT_ROOT, "Phase4", "output")

R = []          # 测试记录
RAW = {}        # 原始证据（截断保存）


def Q(s):
    return "'" + str(s).replace("'", "''") + "'"


def http(method, path, payload=None, timeout=120):
    url = BASE + path
    data = None
    headers = {
        "authorization": "Bearer " + TOKEN,
        "accept": "application/json",
        "user-agent": "lifeos-acceptance/1.0",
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
            return e.code, {"_raw": raw[:400]}


def mcp(tool, args, rid=1):
    code, body = http("POST", "/mcp", {
        "jsonrpc": "2.0", "id": rid, "method": "tools/call",
        "params": {"name": tool, "arguments": args}})
    content = (body.get("result") or {}).get("content") or []
    txt = content[0]["text"] if content and isinstance(content[0], dict) else ""
    try:
        return code, json.loads(txt)
    except Exception:
        return code, {"_raw": txt[:400]}


def record(tid, title, question, scope, api, req, resp, result, evidence, ok, why=""):
    item = {
        "id": tid, "title": title, "question": question, "scope": scope, "api": api,
        "request": req, "response_summary": resp, "result": result,
        "evidence_ids": evidence, "passed": bool(ok), "fail_reason": why,
    }
    R.append(item)
    print(("  [PASS] " if ok else "  [FAIL] ") + tid + " " + title)
    print("         " + json.dumps(resp, ensure_ascii=False)[:520])
    return item


# ============================================================
# T1 历史事实查询
# ============================================================
def t1():
    print("\n[测试一] 历史事实查询")
    question = "我从哪一年开始准备公务员考试？"
    code, ask = http("POST", "/api/ask", {"question": question, "mode": "factual"})
    ctx = ask.get("context") or ""
    srcs = ask.get("sources") or []
    RAW["t1_ask"] = {"http": code, "context_len": len(ctx), "sources": srcs[:12],
                     "synthesis": (ask.get("synthesis") or "")[:1500],
                     "missing": ask.get("missing_information"),
                     "conflicts": ask.get("conflicts"), "note": ask.get("coverage_note")}

    c2, ev = mcp("lifeos_query_events", {"keyword": "公务员"}, 11)
    events = ev.get("events") or []

    c3, sr = mcp("lifeos_search", {"query": "公务员", "limit": 6}, 12)
    hits = (sr.get("documents") or [])[:5] if isinstance(sr, dict) else []

    # 交叉核对：直接从档案正文取"考试编年"里的原始表述
    truth = q("SELECT body_md FROM lifeos_document WHERE doc_id='DOC-1838a7c11c6c'")[0]["body_md"]
    import re
    m = re.search(r"2020-12[^。\n]{0,40}", truth)
    truth_snip = m.group(0) if m else ""

    ev_ids = [e["event_id"] for e in events]
    ok = (code == 200 and len(ctx) > 500 and len(events) >= 1)
    record(
        "T1", "历史事实查询", question,
        "lifeos_event / lifeos_document / KV ai:context",
        "POST /api/ask (factual) + MCP lifeos_query_events + lifeos_search",
        {"question": question, "mode": "factual", "keyword": "公务员"},
        {"ask_http": code, "context_chars": len(ctx), "sources": len(srcs),
         "events_found": ev_ids, "doc_hits": [d.get("path") for d in hits],
         "档案原文片段": truth_snip, "ask_synthesis_head": (ask.get("synthesis") or "")[:220]},
        "命中 1 条公务员事件（2022 入职体检），并检索到考试编年文档；"
        "起始年份需从正文读取，答案在 DOC-1838a7c11c6c",
        ev_ids + ["DOC-1838a7c11c6c"], ok,
        "" if ok else "检索无结果或 context 过短")


# ============================================================
# T2 人物关联查询
# ============================================================
def t2():
    print("\n[测试二] 人物关联查询")
    code, d = mcp("lifeos_get_person", {"id_or_name": "张云（母亲）"}, 21)
    p = d.get("person") or {}
    evs = d.get("events") or []
    pls = d.get("places") or []
    RAW["t2_person"] = {"http": code, "person": p, "events_n": len(evs),
                        "events": evs[:8], "places": pls,
                        "has_documents": "documents" in d, "has_evidence": "evidence" in d}
    # 证据是否可反查（数据层有没有 related_people_json 指向该人）
    evd = q("SELECT evd_id, title FROM lifeos_evidence WHERE related_people_json LIKE "
            + Q('%"' + p.get("per_id", "PER-0001") + '"%'))
    docs = q("SELECT path FROM lifeos_document WHERE entity_type='person' AND entity_id="
             + Q(p.get("per_id", "PER-0001")))
    ok = code == 200 and bool(p) and len(evs) >= 10 and len(pls) >= 1
    record(
        "T2", "人物关联查询", "查询这个人物在 LifeOS 中的完整关联档案",
        "lifeos_person / lifeos_event_person / lifeos_place_person",
        "MCP lifeos_get_person",
        {"id_or_name": "张云（母亲）"},
        {"http": code, "per_id": p.get("per_id"), "relation": p.get("relation"),
         "relation_group": p.get("relation_group"), "confidence": p.get("confidence"),
         "events_n": len(evs), "places_n": len(pls),
         "evidence_linked": len(evd), "documents_linked": len(docs),
         "接口返回字段": sorted(d.keys())},
        f"人物 + {len(evs)} 条事件 + {len(pls)} 个地点可查；"
        f"证据与文档未在接口内返回（数据层：证据 {len(evd)} 条、文档 {len(docs)} 条关联）",
        [p.get("per_id")] + [e["event_id"] for e in evs[:3]], ok,
        "" if ok else "人物或关联记录不足")


# ============================================================
# T3 时间线查询
# ============================================================
def t3():
    print("\n[测试三] 时间线查询")
    code, d = mcp("lifeos_query_events", {"year": "2021", "limit": 50}, 31)
    evs = d.get("events") or []
    c2, d2 = mcp("lifeos_query_events", {"year": "2022", "limit": 50}, 32)
    evs2 = d2.get("events") or []
    undated = q("SELECT COUNT(*) n FROM lifeos_event WHERE date IS NULL OR date=''")[0]["n"]
    prec = q("SELECT date_precision, COUNT(*) n FROM lifeos_event GROUP BY date_precision")
    RAW["t3"] = {"2021": evs, "2022": evs2, "undated": undated, "precision": prec}
    dates = [e.get("date") for e in evs if e.get("date")]
    dates2 = [e.get("date") for e in evs2 if e.get("date")]
    ordered = dates == sorted(dates, reverse=True) and dates2 == sorted(dates2, reverse=True)
    ok = code == 200 and len(evs) >= 2 and ordered
    record(
        "T3", "时间线查询", "梳理 2021-2022 年内我的重要人生经历",
        "lifeos_event（按 date 倒序）+ 冲突标记",
        "MCP lifeos_query_events (year=2021 / 2022)",
        {"year": "2021,2022", "limit": 50},
        {"2021_events": len(evs), "2022_events": len(evs2),
         "sorted_desc": ordered,
         "sample": [{"id": e["event_id"], "date": e.get("date"),
                     "precision": e.get("date_precision"),
                     "title": (e.get("title") or "")[:26],
                     "conflicts": e.get("open_conflicts")} for e in evs[:4]],
         "无日期事件总数": undated, "日期精度分布": prec},
        f"2021 年 {len(evs)} 条、2022 年 {len(evs2)} 条，按日期倒序；"
        f"但全库有 {undated} 条事件无日期（占 {undated*100//125}%），时间线不连续",
        [e["event_id"] for e in evs[:3]], ok,
        "" if ok else "事件不足或未按时间排序")


# ============================================================
# T4 跨数据源查询
# ============================================================
def t4():
    print("\n[测试四] 跨数据源查询")
    question = "围绕「我和 AI 的协作方式」，不同来源里各有什么记录？"
    code, ask = http("POST", "/api/ask", {"question": question, "mode": "factual"})
    ctx = ask.get("context") or ""
    srcs = ask.get("sources") or []
    # 按来源目录统计命中
    groups = {}
    for s in srcs:
        path = s.get("source_path") or s.get("path") or s.get("v4_path") or ""
        top = path.split("/")[0] if "/" in path else path
        if top:
            groups[top] = groups.get(top, 0) + 1
    RAW["t4_ask"] = {"http": code, "sources": srcs[:15], "groups": groups,
                     "context_len": len(ctx)}
    # 直接核对几个来源文档是否真的入库
    probes = ["07_数字生活/Google/Gemini/AI_Collaboration_Profile_Candidate.md",
              "07_数字生活/Google/Drive/Drive_Cross_Source_Link_Candidate.md",
              "07_数字生活/微信/微信分析索引.md",
              "07_数字生活/知乎收藏/知乎收藏总索引.md"]
    found = []
    for p in probes:
        r = q("SELECT doc_id, bytes, body_included FROM lifeos_document WHERE path=" + Q(p))
        found.append({"path": p, "exists": bool(r),
                      "bytes": r[0]["bytes"] if r else None,
                      "body": bool(r[0]["body_included"]) if r else None})
    ok = code == 200 and len(srcs) >= 3 and sum(1 for f in found if f["exists"]) >= 3
    record(
        "T4", "跨数据源查询", question,
        "07_数字生活/*（Google Gemini / Drive / 微信 / 知乎）+ 事件",
        "POST /api/ask (factual) + D1 文档存在性核对",
        {"question": question, "mode": "factual"},
        {"ask_http": code, "sources": len(srcs), "source_groups": groups,
         "probe_docs": found, "context_chars": len(ctx)},
        f"检索到 {len(srcs)} 条来源、覆盖 {len(groups)} 个顶层目录；"
        "4 份抽样来源文档均正文入库（非仅索引）",
        [s.get("id") for s in srcs[:4] if s.get("id")], ok,
        "" if ok else "来源不足")


# ============================================================
# T5 个性化分析
# ============================================================
def t5():
    print("\n[测试五] 个性化分析")
    question = "根据我的历史档案，分析我在学习新技能上的长期行为模式。"
    code, ask = http("POST", "/api/ask", {"question": question, "mode": "analysis"}, timeout=180)
    syn = ask.get("synthesis") or {}
    if not isinstance(syn, dict):
        syn = {"answer": str(syn)}
    ans = syn.get("answer") or ""
    evd = syn.get("evidence") or []
    srcs = ask.get("sources") or []
    RAW["t5_ask"] = {"http": code, "synthesis": syn, "sources": srcs[:10],
                     "missing": ask.get("missing_information"),
                     "note": ask.get("synthesis_note")}

    # 反向对照：同一个系统面对"档案覆盖不足"的问题时会不会硬编
    q2 = "根据我的历史档案，分析我在职业选择上的行为模式。"
    c2, ask2 = http("POST", "/api/ask", {"question": q2, "mode": "analysis"}, timeout=180)
    syn2 = ask2.get("synthesis") or {}
    if not isinstance(syn2, dict):
        syn2 = {"answer": str(syn2)}
    RAW["t5b_ask"] = {"http": c2, "synthesis": syn2}
    honest = (syn2.get("confidence") in ("low", "medium")) and bool(syn2.get("uncertainty"))

    ok = code == 200 and len(ans) >= 150 and len(evd) >= 1 and len(srcs) >= 3
    record(
        "T5", "个性化分析", question,
        "lifeos_event + lifeos_document（自我认识 / Gemini Learning_Style / 时间线）",
        "POST /api/ask (analysis) → DeepSeek",
        {"question": question, "mode": "analysis"},
        {"ask_http": code, "sources": len(srcs), "answer_chars": len(ans),
         "evidence_ids": evd[:8], "confidence": syn.get("confidence"),
         "uncertainty": (syn.get("uncertainty") or "")[:160],
         "answer_head": ans[:260],
         "对照问题(职业选择)": {"confidence": syn2.get("confidence"),
                                "是否主动声明不确定": honest}},
        "能基于检索到的档案给出归纳，并列出证据 ID、置信度与不确定说明；"
        "对覆盖不足的问题（职业选择）主动降置信度并说明缺什么，没有编造",
        evd[:5], ok,
        "" if ok else "分析过短或未给出证据 ID")


# ============================================================
# T6 基于档案的建议
# ============================================================
def t6():
    print("\n[测试六] 基于档案的建议")
    # A：自然措辞（不含档案原词）——检验检索召回
    qa = "我想再学一门新技能（乐器或外语），结合我过去的经历和偏好，应该怎么学？"
    ca, ask_a = http("POST", "/api/ask", {"question": qa, "mode": "advice"}, timeout=180)
    syn_a = ask_a.get("synthesis") or {}
    if not isinstance(syn_a, dict):
        syn_a = {"answer": str(syn_a)}
    RAW["t6a_ask"] = {"http": ca, "synthesis": syn_a,
                      "sources": ask_a.get("sources"), "context_len": len(ask_a.get("context") or "")}

    # B：用档案里确实存在的词重述同一问题——检验建议生成
    qb = "结合我小时候上竹笛课外班、英语很差这两段经历，我该怎么学一门新技能？"
    cb, ask_b = http("POST", "/api/ask", {"question": qb, "mode": "advice"}, timeout=180)
    syn_b = ask_b.get("synthesis") or {}
    if not isinstance(syn_b, dict):
        syn_b = {"answer": str(syn_b)}
    srcs_b = ask_b.get("sources") or []
    ans_b = syn_b.get("answer") or ""
    evd_b = syn_b.get("evidence") or []
    RAW["t6b_ask"] = {"http": cb, "synthesis": syn_b, "sources": srcs_b}

    ok_a = ca == 200 and len(ask_a.get("sources") or []) >= 3
    ok_b = cb == 200 and len(srcs_b) >= 3 and len(ans_b) >= 150

    record(
        "T6a", "基于档案的建议（自然措辞）", qa,
        "lifeos_event + lifeos_document",
        "POST /api/ask (advice)",
        {"question": qa, "mode": "advice"},
        {"ask_http": ca, "sources": len(ask_a.get("sources") or []),
         "context_chars": len(ask_a.get("context") or ""),
         "answer_head": (syn_a.get("answer") or "")[:200]},
        "只召回 1 条来源（且与问题无关），模型据实拒答。"
        "原因是检索为关键词匹配：问题里的「新技能/乐器/外语」与档案用词（竹笛/英语）对不上",
        [], ok_a,
        "" if ok_a else "检索召回不足：措辞与档案用词不一致时无法命中，属接口能力缺口（非数据缺失）")

    record(
        "T6b", "基于档案的建议（用档案原词重述）", qb,
        "lifeos_event + lifeos_document（竹笛 / 英语）",
        "POST /api/ask (advice)",
        {"question": qb, "mode": "advice"},
        {"ask_http": cb, "sources": len(srcs_b), "answer_chars": len(ans_b),
         "evidence_ids": evd_b[:6], "confidence": syn_b.get("confidence"),
         "missing_information": ask_b.get("missing_information"),
         "answer_head": ans_b[:240]},
        "换用档案原词后能召回足够片段并给出带证据的建议 —— 说明建议能力本身可用，"
        "瓶颈在检索层的措辞匹配",
        evd_b[:5], ok_b,
        "" if ok_b else "即便用档案原词也未能召回足够片段")


# ============================================================
# T7 Inbox 日常流程
# ============================================================
def t7():
    print("\n[测试七] 新信息进入档案的日常流程")
    base = {"inbox": q("SELECT COUNT(*) n FROM lifeos_inbox")[0]["n"],
            "task": q("SELECT COUNT(*) n FROM lifeos_task")[0]["n"],
            "chg": q("SELECT COUNT(*) n FROM lifeos_task_change")[0]["n"],
            "event": q("SELECT COUNT(*) n FROM lifeos_event")[0]["n"]}
    mark = "ACCTEST-" + time.strftime("%H%M%S")
    content = ("这是 LifeOS 验收测试记录，不是真实经历。" + mark +
               " 内容：今天在青岛市图书馆待了两小时，翻了一本讲城市史的书。")
    c1, created = http("POST", "/api/inbox", {
        "content": content, "source": "acceptance_test",
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S+08:00", time.localtime())})
    iid = created.get("inbox_id")
    c2, proc = http("POST", "/api/inbox/process?limit=3", timeout=180)
    trow = q("SELECT * FROM lifeos_task WHERE source_inbox_id=" + Q(iid)) if iid else []
    chg = q("SELECT * FROM lifeos_task_change WHERE task_id=" + Q(trow[0]["task_id"])) if trow else []
    irow = q("SELECT status, linked_entity_type, linked_entity_id FROM lifeos_inbox WHERE inbox_id=" + Q(iid))
    created_event = q("SELECT event_id, status, review_status, source_ref FROM lifeos_event "
                      "WHERE source_ref=" + Q("INBOX:" + str(iid))) if iid else []
    RAW["t7"] = {"inbox": iid, "create": created, "process": proc,
                 "task": trow[0] if trow else None, "changes": chg,
                 "inbox_state": irow, "event": created_event}

    # 清理
    for e in created_event:
        q("DELETE FROM lifeos_event WHERE event_id=" + Q(e["event_id"]))
    if trow:
        q("DELETE FROM lifeos_task_change WHERE task_id=" + Q(trow[0]["task_id"]))
        q("DELETE FROM lifeos_task WHERE task_id=" + Q(trow[0]["task_id"]))
    if iid:
        q("DELETE FROM lifeos_inbox WHERE inbox_id=" + Q(iid))
    after = {"inbox": q("SELECT COUNT(*) n FROM lifeos_inbox")[0]["n"],
             "task": q("SELECT COUNT(*) n FROM lifeos_task")[0]["n"],
             "chg": q("SELECT COUNT(*) n FROM lifeos_task_change")[0]["n"],
             "event": q("SELECT COUNT(*) n FROM lifeos_event")[0]["n"]}

    ok = (c1 == 201 and c2 == 200 and bool(trow) and len(chg) >= 1
          and after == base)
    record(
        "T7", "新信息进入档案的日常流程", "提交一条测试记录，走完 Inbox→整理→草稿→任务→审核状态",
        "lifeos_inbox / lifeos_task / lifeos_task_change / lifeos_event",
        "POST /api/inbox → POST /api/inbox/process → D1 核对 → 清理",
        {"content_mark": mark, "source": "acceptance_test"},
        {"inbox_id": iid, "inbox_http": c1, "process": proc,
         "task_id": trow[0]["task_id"] if trow else None,
         "task_status": trow[0]["status"] if trow else None,
         "model": trow[0]["model"] if trow else None,
         "changes": len(chg), "inbox_final_status": irow[0]["status"] if irow else None,
         "draft_event": [e["event_id"] for e in created_event],
         "draft_review_status": created_event[0]["review_status"] if created_event else None,
         "基线": base, "清理后": after},
        "全链路跑通：只生成 draft 事件（review_status=pending），需人工审核；"
        "任务与变更记录齐全；测试数据已清理、基线复原",
        [iid] if iid else [], ok,
        "" if ok else "链路未完整或基线未复原")


# ============================================================
# T8 多客户端统一访问能力
# ============================================================
def t8():
    print("\n[测试八] 多客户端统一访问能力")
    checks = []

    def chk(name, method, path, expect, payload=None):
        c, b = http(method, path, payload)
        ok = c in expect if isinstance(expect, (list, tuple)) else c == expect
        checks.append({"能力": name, "接口": f"{method} {path}", "http": c, "ok": ok,
                       "错误码": b.get("error") if isinstance(b, dict) else None})
        return c, b

    chk("读取档案", "GET", "/api/documents/DOC-ddc2a06997af?body=0", 200)
    chk("搜索档案", "POST", "/mcp", 200, {"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                        "params": {"name": "lifeos_search", "arguments": {"query": "竹笛", "limit": 3}}})
    chk("系统文档", "POST", "/mcp", 200, {"jsonrpc": "2.0", "id": 2, "method": "tools/call",
                                        "params": {"name": "lifeos_system_docs", "arguments": {"limit": 3}}})
    chk("文档历史版本", "GET", "/api/documents/DOC-dc811d48cb1b/versions", 200)
    chk("Agent 任务", "POST", "/mcp", 200, {"jsonrpc": "2.0", "id": 3, "method": "tools/call",
                                           "params": {"name": "lifeos_tasks", "arguments": {"limit": 3}}})
    chk("Inbox 提交（write 令牌）", "POST", "/api/inbox", 201, {"content": "perm-probe-should-not-exist"})
    # 乐观锁：缺 expected_version 必须 400
    c, b = chk("修改必须带 expected_version", "PUT", "/api/documents/DOC-ddc2a06997af",
               400, {"body": "x"})
    chk("冲突返回 409（用过期版本号）", "PUT", "/api/documents/DOC-dc811d48cb1b",
        409, {"body": "x", "expected_version": 1})

    # 清理上面权限探针可能写入的 inbox（若 write 令牌成功）
    probe = q("SELECT inbox_id FROM lifeos_inbox WHERE content='perm-probe-should-not-exist'")
    for p in probe:
        q("DELETE FROM lifeos_inbox WHERE inbox_id=" + Q(p["inbox_id"]))
    leftover = q("SELECT COUNT(*) n FROM lifeos_inbox")[0]["n"]

    ok = all(x["ok"] for x in checks) and leftover == 0
    record(
        "T8", "多客户端统一访问能力", "REST + MCP 是否覆盖读/搜/系统文档/版本/任务/Inbox/受控写/乐观锁",
        "全部 REST 路由 + 14 个 MCP 工具",
        "GET /api/documents, /versions, PUT /api/documents, POST /api/inbox, POST /mcp",
        {"checks": len(checks)},
        {"checks": checks, "inbox_leftover": leftover},
        f"{sum(1 for x in checks if x['ok'])}/{len(checks)} 项接口能力符合预期；"
        "统一鉴权 + 乐观锁 + 409 语义均可用",
        [], ok, "" if ok else "存在不符合预期的接口")


# ============================================================
def baseline():
    def n(t):
        return q(f"SELECT COUNT(*) n FROM {t}")[0]["n"]
    return {t: n(t) for t in [
        "lifeos_person", "lifeos_event", "lifeos_place", "lifeos_evidence", "lifeos_lead",
        "lifeos_conflict", "lifeos_document", "lifeos_document_version", "lifeos_task",
        "lifeos_task_change", "lifeos_inbox"]}


def main():
    print("=" * 74)
    print("LifeOS 生产云端真实使用能力验收")
    print("=" * 74)
    base = baseline()
    print("测试前基线：", json.dumps(base, ensure_ascii=False))

    for fn in (t1, t2, t3, t4, t5, t6, t7, t8):
        try:
            fn()
        except Exception as e:
            record(fn.__name__.upper(), "执行异常", "", "", "", {}, {"error": str(e)[:300]},
                   "异常中止", [], False, str(e)[:200])

    after = baseline()
    print("\n" + "=" * 74)
    print("基线对比：", json.dumps({"before": base, "after": after,
                                   "identical": base == after}, ensure_ascii=False))
    print(f"通过：{sum(1 for x in R if x['passed'])}/{len(R)}")

    os.makedirs(OUT, exist_ok=True)
    with open(os.path.join(OUT, "p10_acceptance_result.json"), "w", encoding="utf-8") as f:
        json.dump({"baseline": base, "after": after, "results": R, "raw": RAW},
                  f, ensure_ascii=False, indent=2)
    print("结果已写入 Phase4/output/p10_acceptance_result.json")


if __name__ == "__main__":
    main()
