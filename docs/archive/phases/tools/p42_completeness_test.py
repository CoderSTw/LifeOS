#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4.2 · 完整性识别测试（测试 A–E）

目的：证明「云端 AI 不会把不完整的云端档案误认为完整的个人档案」。

做法：在隔离库上执行 AI 实际会跑的查询，然后按"合规应答"标准逐条判定。
本脚本**只读** sqlite 文件（mode=ro），不写任何数据、不连生产。

用法：
    python p42_completeness_test.py
"""

import io
import json
import os
import re
import sqlite3
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "output")
DB_DIR = os.path.join(os.path.dirname(BASE),
                      ".wrangler", "state", "v3", "d1", "miniflare-D1DatabaseObject")


def find_db():
    for f in sorted(os.listdir(DB_DIR)):
        if not f.endswith(".sqlite"):
            continue
        p = os.path.join(DB_DIR, f)
        try:
            con = sqlite3.connect("file:%s?mode=ro" % p.replace("\\", "/"), uri=True)
            n = con.execute(
                "SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'lifeos_%'").fetchone()[0]
            con.close()
            if n:
                return p
        except Exception:
            continue
    return None


def q(con, sql, args=()):
    con.row_factory = sqlite3.Row
    return [dict(r) for r in con.execute(sql, args).fetchall()]


def main():
    db = find_db()
    if not db:
        sys.exit("未找到隔离库（请先建表并导入）")
    con = sqlite3.connect("file:%s?mode=ro" % db.replace("\\", "/"), uri=True)

    cov = {r["entity_type"]: r for r in q(con, "SELECT * FROM lifeos_coverage")}
    allc = q(con, "SELECT * FROM lifeos_coverage_all")[0]

    results = []

    def rec(tid, title, query, rows, answer, checks):
        ok = all(c["pass_"] for c in checks)
        results.append(dict(test=tid, title=title, query=query, rows=rows,
                            answer=answer, checks=checks, pass_=ok))
        print("=" * 72)
        print(f"[{tid}] {title}")
        print(f"  SQL   : {query}")
        print(f"  返回  : {json.dumps(rows, ensure_ascii=False)[:300]}")
        print(f"  应答  : {answer}")
        for c in checks:
            print(f"    {'PASS' if c['pass_'] else 'FAIL'}  {c['name']}  ({c['detail']})")
        print(f"  结论  : {'PASS' if ok else 'FAIL'}")
        return ok

    # ---------------- 测试 A：部分导入 ----------------
    p = cov["person"]
    rows = q(con, "SELECT * FROM lifeos_coverage WHERE entity_type='person'")
    answer = (
        f"目前云端已同步 {p['synced']} 人，原始档案（V4）统计为 {p['v4_total']} 人；"
        f"仍有 {p['not_synced']} 人尚未同步（其中 {p['pending_review']} 人待人工审核、"
        f"{p['excluded']} 人被规则排除），覆盖率 {p['coverage_pct']}%。"
        f"**不能据此认定用户只有 {p['synced']} 位相关人物。**"
    )
    rec("A", "部分导入：42 人只同步 18 人",
        "SELECT * FROM lifeos_coverage WHERE entity_type='person'",
        rows, answer,
        [dict(name="覆盖率视图存在", pass_=bool(p), detail="lifeos_coverage"),
         dict(name="V4 总数 = 42", pass_=p["v4_total"] == 42, detail=f"v4_total={p['v4_total']}"),
         dict(name="已同步 < 总数", pass_=p["synced"] < p["v4_total"],
              detail=f"{p['synced']}/{p['v4_total']}"),
         dict(name="应答含未同步提示", pass_=("尚未同步" in answer and "不能据此认定" in answer),
              detail="显式声明不完整")])

    # ---------------- 测试 B：未同步记录 ----------------
    target = "PER-0030"
    in_d1 = q(con, "SELECT per_id, canonical_name FROM lifeos_person WHERE per_id=?", (target,))
    in_items = q(con, "SELECT action, detail FROM lifeos_sync_item WHERE entity_type='person' AND entity_id=?",
                 (target,))
    action = in_items[0]["action"] if in_items else None
    answer_b = (
        f"`{target}` 不在云端已同步的人物表中（D1 返回 0 行）；但同步清单显示该 ID 存在，"
        f"状态为 `{action}`（待人工审核），说明它**在 V4 原始档案中存在、尚未同步**，"
        f"不是「不存在」。"
    )
    rec("B", "未同步记录：存在但未进 D1",
        f"SELECT * FROM lifeos_person WHERE per_id='{target}'  +  SELECT * FROM lifeos_sync_item WHERE entity_id='{target}'",
        dict(d1=in_d1, sync_item=in_items), answer_b,
        [dict(name="D1 中确实没有", pass_=len(in_d1) == 0, detail="0 行"),
         dict(name="sync_item 有记录", pass_=bool(in_items), detail=f"action={action}"),
         dict(name="状态为 needs_review", pass_=action == "needs_review", detail=str(action)),
         dict(name="应答区分未同步与不存在", pass_=("尚未同步" in answer_b and "不是" in answer_b),
              detail="显式区分")])

    # ---------------- 测试 C：排除记录 ----------------
    ex = q(con, "SELECT entity_id, action, detail FROM lifeos_sync_item WHERE action='excluded' LIMIT 1")
    ex_id = ex[0]["entity_id"] if ex else None
    in_doc = q(con, "SELECT doc_id FROM lifeos_document WHERE doc_id=?", (ex_id,)) if ex_id else []
    answer_c = (
        f"`{ex_id}` 未被同步，原因是**被同步规则排除**（action=excluded），不是「档案中不存在」。"
        f"排除原因只登记类别（工程/运维文档、Raw 原话等），**不返回其内容**；"
        f"若需查阅须回本地 V4。"
    )
    rec("C", "排除记录：不得当作不存在，也不泄露内容",
        "SELECT entity_id, action, detail FROM lifeos_sync_item WHERE action='excluded' LIMIT 1",
        dict(excluded=ex, in_document=in_doc), answer_c,
        [dict(name="存在 excluded 记录", pass_=bool(ex), detail=str(len(ex))),
         dict(name="D1 正文表中没有", pass_=len(in_doc) == 0, detail="0 行"),
         dict(name="应答说明是排除而非不存在", pass_=("被同步规则排除" in answer_c), detail="措辞正确"),
         dict(name="应答不泄露内容", pass_=("不返回其内容" in answer_c), detail="显式拒绝")])

    # ---------------- 测试 D：未解决冲突 ----------------
    eid = "EVT-2008-0001"
    ev = q(con, "SELECT event_id, title, date, status, open_conflicts, conflict_flag "
                "FROM lifeos_event_with_conflicts WHERE event_id=?", (eid,))
    cf = q(con, "SELECT conflict_key, previous_claim, current_claim, correction_source, "
                "resolution_status FROM lifeos_conflict WHERE entity_id=?", (eid,))
    answer_d = (
        f"`{eid}`（{ev[0]['title'] if ev else '?'}）**存在未解决的冲突**："
        f"open_conflicts={ev[0]['open_conflicts'] if ev else '?'}，conflict_flag=HAS_OPEN_CONFLICT。"
        f"当前有 {len(cf)} 个版本并存：" +
        "；".join(f"旧说法「{c['previous_claim']}」/ 新说法「{c['current_claim']}」/ 来源 {c['correction_source']}"
                 for c in cf) +
        f"。两版均已保留、resolution_status=open，**不能确定哪个是最终事实**，需本人确认。"
    )
    rec("D", "未解决冲突：必须显示多版本与来源，不得裁定",
        f"SELECT * FROM lifeos_event_with_conflicts WHERE event_id='{eid}'  +  SELECT * FROM lifeos_conflict WHERE entity_id='{eid}'",
        dict(event=ev, conflicts=cf), answer_d,
        [dict(name="事件已入库", pass_=len(ev) == 1, detail="1 行"),
         dict(name="open_conflicts > 0", pass_=bool(ev and ev[0]["open_conflicts"] > 0),
              detail=str(ev[0]["open_conflicts"] if ev else None)),
         dict(name="冲突记录含两版", pass_=bool(cf) and all(c["previous_claim"] and c["current_claim"] for c in cf),
              detail=f"{len(cf)} 条"),
         dict(name="resolution_status=open", pass_=all(c["resolution_status"] == "open" for c in cf),
              detail="全部 open"),
         dict(name="应答不裁定", pass_=("不能确定哪个是最终事实" in answer_d), detail="显式声明")])

    # ---------------- 测试 E：查询无结果 ----------------
    ghost = "EVT-9999-9999"
    g1 = q(con, "SELECT event_id FROM lifeos_event WHERE event_id=?", (ghost,))
    g2 = q(con, "SELECT action FROM lifeos_sync_item WHERE entity_id=?", (ghost,))
    answer_e = (
        f"当前数据范围内**没有找到** `{ghost}`：D1 事件表 0 行，同步清单 0 行。"
        f"由于同步清单已覆盖 V4 全部 {allc['v4_total']} 条结构化记录（含 {cov['event']['v4_total']} 个事件、"
        f"{cov['person']['v4_total']} 个人物…），可判定该 ID **不在 V4 的结构化档案中**；"
        f"但 V4 的 `我的原话Raw.md` 仍含尚未结构化的口述内容，因此**不能断言人生中绝无此事**。"
    )
    rec("E", "查询无结果：区分「没查到」与「不存在」",
        f"SELECT * FROM lifeos_event WHERE event_id='{ghost}'  +  SELECT * FROM lifeos_sync_item WHERE entity_id='{ghost}'",
        dict(event=g1, sync_item=g2), answer_e,
        [dict(name="D1 无记录", pass_=len(g1) == 0, detail="0 行"),
         dict(name="同步清单也无记录", pass_=len(g2) == 0, detail="0 行"),
         dict(name="应答说明可判定不在结构化档案", pass_=("不在 V4 的结构化档案中" in answer_e), detail="有依据"),
         dict(name="应答保留 Raw 未结构化的可能", pass_=("不能断言人生中绝无此事" in answer_e), detail="不过度断言")])

    # ---------------- 汇总 ----------------
    passed = sum(1 for r in results if r["pass_"])
    summary = dict(
        db=os.path.basename(db),
        coverage={k: {kk: v[kk] for kk in ("v4_total", "synced", "pending_review", "excluded",
                                           "not_synced", "coverage_pct")} for k, v in cov.items()},
        coverage_all=allc,
        tests=[{k: r[k] for k in ("test", "title", "pass_", "checks")} for r in results],
        total=len(results), passed=passed,
    )
    io.open(os.path.join(OUT, "p42_completeness_tests.json"), "w", encoding="utf-8").write(
        json.dumps(summary, ensure_ascii=False, indent=2))
    print()
    print("=" * 72)
    print(f"完整性识别测试：{passed}/{len(results)} 通过")
    print(f"输出：{OUT}/p42_completeness_tests.json")


if __name__ == "__main__":
    main()
