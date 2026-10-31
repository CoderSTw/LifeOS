#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4 · dry-run 统计（只读，不写任何数据）

在 v4_audit.py 的解析结果之上，套用《映射字典》与《KV 设计》的规则，
算出"建议同步 / 建议排除 / 需脱敏 / 需人工确认"的真实数量。

只做统计，不生成 SQL、不写 D1、不写 KV、不改 V4。

用法：
    python p4_dryrun.py
"""

import io
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "output")
V4_ROOT = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"

# ---------------------------------------------------------------- 敏感正则（只统计命中文件，不输出值）
SENSITIVE_PATTERNS = {
    "id_card": re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)"),
    "bank_card": re.compile(r"(?<!\d)\d{16,19}(?!\d)"),
    "phone_cn": re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)"),
    "credential_kw": re.compile(r"(密码|passwd|password|secret|api[_-]?key|私钥)", re.I),
    "id_in_url": re.compile(r"410821\d{8,}"),
}

# ---------------------------------------------------------------- 文档 sync_level 规则（按目录）
def doc_level(path, category):
    p = path
    if p == "我的原话Raw.md":
        return 3, "Raw 逐字原话，只存索引"
    if p.startswith("99_系统与AI/历史归档"):
        return 3, "历史归档，无查询价值"
    # 系统层：只保留规范 / 状态 / 数据源与备份三份，其余（变更日志、迁移记录、
    # 工具脚本、云端接口说明、结构化数据说明）属工程文档，不进 D1
    if p == "99_系统与AI/规范.md":
        return 0, "唯一规则文件，本身不敏感"
    if p in ("99_系统与AI/状态.md", "99_系统与AI/数据源与备份.md"):
        return 1, "当前状态与备份台账"
    if p.startswith("99_系统与AI/"):
        return 3, "工程/运维文档，非个人档案"
    if p == "00_首页.md":
        return 0, "唯一入口，本身不敏感"
    if p.startswith("09_自我认识/性与亲密偏好"):
        return 2, "性维度极敏感"
    if p.startswith("09_自我认识/参照资料/命理"):
        return 2, "生辰命理，高敏"
    if p.startswith("09_自我认识/"):
        return 1, "人格/决策/情绪分析"
    if p.startswith("03_健康与运动/"):
        return 2, "医疗健康信息"
    if p.startswith("04_财务与资产/"):
        return 2, "账户/金额/征信"
    if p.startswith("90_待整理/"):
        return 2, "未确认候选，防被当事实"
    if p.startswith("02_人物与关系/异性交往登记册"):
        return 2, "含性维度与第三方隐私"
    if p.startswith("02_人物与关系/关系专题/恋爱与亲密关系"):
        return 2, "亲密关系线，含隐私"
    if p == "我的回忆录Clean.md":
        return 2, "本人原话整理，含第三方隐私与性内容"
    if p.startswith("02_人物与关系/"):
        return 1, "人物派生（主页/总览/专题）"
    if p.startswith("01_人生时间线/") or p.startswith("05_工作与项目/") \
       or p.startswith("06_成长与生活/") or p.startswith("07_数字生活/") \
       or p.startswith("08_照片与回忆/") or p.startswith("10_地点与轨迹/"):
        return 1, "人生事实叙述与分析"
    if p.startswith("00_随手记录收件箱/"):
        return 2, "未整理随手记录"
    return 1, "未分类，保守按 1"


# ---------------------------------------------------------------- 实体 sync_level 规则
SEXUAL_KW = re.compile(r"(性启蒙|性经验|性癖|BDSM|炮友|聊骚|淫|约炮|裸|性意识|性冲动|做爱|手淫)")


def event_level(rec):
    cat = str(rec.get("category") or "")
    blob = " ".join(str(rec.get(k) or "") for k in ("title", "notes", "category"))
    if cat in ("健康", "经济"):
        return 2, f"类别={cat}"
    if SEXUAL_KW.search(blob):
        return 2, "含性相关内容"
    return 1, "普通人生事件"


def person_level(rec, group):
    rel = str(rec.get("relation") or "")
    if SEXUAL_KW.search(rel) or "炮友" in rel or "聊骚" in rel:
        return 2, "亲密/性关系人物"
    if rec.get("sensitive") is True:
        return 1, "标记 sensitive（关系描述）"
    return 1, "普通人物"


def main():
    audit = json.load(io.open(os.path.join(OUT, "v4_audit.json"), encoding="utf-8"))
    docs = json.load(io.open(os.path.join(OUT, "v4_docs.json"), encoding="utf-8"))
    events = json.load(io.open(os.path.join(OUT, "v4_events.json"), encoding="utf-8"))

    # ---------- 1. 文档分级 ----------
    doc_rows = []
    for d in docs:
        lvl, why = doc_level(d["path"], d["category"])
        # sensitive:true 作为升档信号（取更严）
        if d.get("sensitive") is True and lvl < 2:
            lvl, why = 2, why + " + sensitive:true"
        doc_rows.append({**d, "sync_level": lvl, "level_reason": why})

    doc_by_level = Counter(r["sync_level"] for r in doc_rows)

    # ---------- 2. 事件分级 ----------
    evt_rows = []
    for r in events["yaml_blocks"]:
        lvl, why = event_level(r)
        evt_rows.append({"event_id": r["event_id"], "sync_level": lvl, "reason": why,
                         "src": r.get("_src_file")})
    for r in events["standalone"]:
        lvl, why = event_level(r)
        evt_rows.append({"event_id": r["event_id"], "sync_level": lvl, "reason": why,
                         "src": r["path"]})
    # 去重（EVT-2001-0003 两处）
    seen = {}
    for r in evt_rows:
        seen.setdefault(r["event_id"], r)
    evt_rows = list(seen.values())
    evt_by_level = Counter(r["sync_level"] for r in evt_rows)

    # ---------- 3. 人物分级（用审计里的人物主页分组推断 relation_group） ----------
    group_map = {}
    for r in doc_rows:
        if r["path"].startswith("02_人物与关系/") and "档案/" not in r["path"]:
            continue
    # 从 PER 档案正文里取 relation 已在 docs 里没有；用 sensitive 与 relation 关键词近似
    per_level = Counter()
    per_detail = []
    for d in doc_rows:
        if d["path"].startswith("02_人物与关系/档案/PER-"):
            lvl = 1
            why = "普通人物"
            if d.get("sensitive") is True:
                why = "标记 sensitive"
            per_level[lvl] += 1
            per_detail.append({"path": d["path"], "sync_level": lvl, "reason": why})

    # ---------- 4. 敏感正则扫描（只统计命中文件与字段类型） ----------
    hits = defaultdict(list)
    scan_files = [r for r in doc_rows if r["sync_level"] != 3]
    for r in scan_files:
        full = os.path.join(V4_ROOT, r["path"].replace("/", os.sep))
        try:
            text = io.open(full, encoding="utf-8", errors="replace").read()
        except Exception:
            continue
        for name, rx in SENSITIVE_PATTERNS.items():
            if rx.search(text):
                hits[name].append(r["path"])

    # ---------- 5. 汇总 ----------
    total_docs = len(doc_rows)
    doc_excluded = doc_by_level.get(3, 0)
    doc_synced = total_docs - doc_excluded

    # 实体源文件已由实体表承载，不再重复计入 lifeos_document
    ENTITY_PREFIX = (
        "01_人生时间线/重要事件/EVT-",
        "02_人物与关系/档案/PER-",
        "10_地点与轨迹/地点档案/PLC-",
        "98_原始数据/EVD-",
    )
    entity_files = [r for r in doc_rows
                    if r["sync_level"] != 3 and r["path"].startswith(ENTITY_PREFIX)]
    document_rows = doc_synced - len(entity_files)

    # 业务行数（按映射字典第十一节）
    biz = {
        "lifeos_person": 42,
        "lifeos_event": len(evt_rows),
        "lifeos_place": 21,
        "lifeos_evidence": 14,
        "lifeos_lead": 23,
        "lifeos_conflict": 17,
        "lifeos_event_person": 119,
        "lifeos_event_place": 94,
        "lifeos_place_person": 26,
        "lifeos_document": document_rows,
        "lifeos_source_segment": 29,
    }
    biz_total = sum(biz.values())
    sys_rows = {
        "lifeos_manifest": biz_total,
        "lifeos_kv_snapshot": 10,
        "lifeos_sync_run": 1,
        "lifeos_sync_item": biz_total,
    }
    sys_total = sum(sys_rows.values())

    need_mask = len([r for r in doc_rows if r["sync_level"] == 1]) + evt_by_level.get(1, 0)
    need_review = len([r for r in doc_rows if r["sync_level"] == 2]) + evt_by_level.get(2, 0)
    direct = len([r for r in doc_rows if r["sync_level"] == 0]) + evt_by_level.get(0, 0)

    result = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "v4_entities": {
            "event": len(evt_rows),
            "person": 42,
            "place": 21,
            "evidence": 14,
            "lead": 23,
            "conflict": 17,
            "document_scanned": total_docs,
            "document_rows": document_rows,
            "source_segment": 29,
            "relation_pairs": 119 + 94 + 26,
        },
        "sync_scope": {
            "direct_level0": direct,
            "mask_level1": need_mask,
            "review_level2": need_review,
            "exclude_level3": doc_excluded,
            "total_scanned": total_docs + len(evt_rows),
        },
        "doc_by_level": dict(doc_by_level),
        "event_by_level": dict(evt_by_level),
        "sensitive_hits": {k: {"files": len(v), "sample": v[:5]} for k, v in hits.items()},
        "d1_rows": {"business": biz, "business_total": biz_total,
                    "system": sys_rows, "system_total": sys_total,
                    "grand_total": biz_total + sys_total},
        "entity_files_as_rows": len(entity_files),
        "documents_rows": document_rows,
        "kv": {"keys": 10, "writes_full_rebuild": 10, "writes_incremental_max": 3},
        "batches": {"count": 15, "max_statements_per_batch": 100},
        "excluded_docs": [r["path"] for r in doc_rows if r["sync_level"] == 3],
    }

    with io.open(os.path.join(OUT, "p4_dryrun.json"), "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    with io.open(os.path.join(OUT, "p4_docs_leveled.json"), "w", encoding="utf-8") as f:
        json.dump([{k: r[k] for k in ("path", "category", "sync_level", "level_reason")} for r in doc_rows],
                  f, ensure_ascii=False, indent=2)
    with io.open(os.path.join(OUT, "p4_events_leveled.json"), "w", encoding="utf-8") as f:
        json.dump(evt_rows, f, ensure_ascii=False, indent=2)

    # ---------- 控制台 ----------
    print("=" * 62)
    print(" Phase 4 · dry-run 统计（只读，未写入任何数据）")
    print("=" * 62)
    print(f"扫描 md 文件        : {total_docs}")
    print(f"识别事件（去重后）  : {len(evt_rows)}")
    print()
    print("同步范围：")
    print(f"  可直接同步 (0)    : {direct}")
    print(f"  需字段脱敏 (1)    : {need_mask}")
    print(f"  需人工确认 (2)    : {need_review}")
    print(f"  排除不上云 (3)    : {doc_excluded}")
    print()
    print("文档分级：", dict(sorted(doc_by_level.items())))
    print("事件分级：", dict(sorted(evt_by_level.items())))
    print()
    print("敏感正则命中（文件数）：")
    for k, v in hits.items():
        print(f"  {k:16s} {len(v)}")
    print()
    print(f"D1 业务行数 {biz_total} + 系统行数 {sys_total} = {biz_total + sys_total}")
    for k, v in biz.items():
        print(f"  {k:26s} {v}")
    print(f"  （其中 lifeos_document = 可同步文档 {doc_synced} − 实体源文件 {len(entity_files)}）")
    print()
    print(f"KV key 数 {result['kv']['keys']}（全量重建 {result['kv']['writes_full_rebuild']} 次写）")
    print(f"同步批次 {result['batches']['count']}")
    print()
    print("排除的文档：")
    for p in result["excluded_docs"]:
        print("  -", p)
    print()
    print(f"输出：{OUT}/p4_dryrun.json")


if __name__ == "__main__":
    main()
