#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4 · V4 结构审计与 dry-run 统计工具

只读：打开 V4 全部 .md 文件做解析与统计，**不写入、不修改、不移动任何 V4 文件**。
输出：Phase4/output/ 下的 JSON 与 Markdown 统计。

用法：
    python v4_audit.py                # 全量审计 + dry-run 统计
    python v4_audit.py --verbose      # 额外打印明细

设计原则：
  1. 不推测结构 —— 只统计实际解析到的内容，解析失败的一律计入 parse_error 并注明原因。
  2. 不编造数字 —— 无法准确统计的项显式标 unknown 并说明原因。
  3. 与 V4 规范一致 —— 以 99_系统与AI/规范.md 的 ID 体系与分层为准。
"""

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

try:
    import yaml
except ImportError:
    sys.exit("需要 PyYAML：python -m pip install pyyaml")

V4_ROOT = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "output")

# ---------------------------------------------------------------- 扫描范围
SKIP_DIRS = {
    ".workbuddy-ai",
    os.path.join("99_系统与AI", "历史归档"),
    os.path.join("99_系统与AI", "云端接口", "state"),
    os.path.join("99_系统与AI", "云端接口", "bin"),
}
SKIP_EXT = {".pdf", ".zip", ".jpg", ".jpeg", ".png", ".heic", ".mp4", ".mov", ".bak"}

# ID 正则（与 规范.md §4 一致）
ID_PATTERNS = {
    "EVT": re.compile(r"EVT-(?:\d{4}|UNK)-\d{4}"),
    "PER": re.compile(r"PER-\d{4}"),
    "PLC": re.compile(r"PLC-\d{4}"),
    "EVD": re.compile(r"EVD-(?:\d{4}-\d{4}|[\u4e00-\u9fa5A-Za-z]+)"),
    "LEAD": re.compile(r"LEAD-\d{4}"),
    "CON": re.compile(r"CON-\d{4}-\d{3}"),
    "SELF": re.compile(r"SELF-\d{8}-\d{3}"),
    "ANA": re.compile(r"ANA-\d{8}-\d{3}"),
}

FRONTMATTER_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(\r?\n|$)", re.S)
YAML_BLOCK_RE = re.compile(r"```ya?ml\s*\r?\n(.*?)```", re.S)


def rel(p):
    return os.path.relpath(p, V4_ROOT).replace("\\", "/")


def should_skip_dir(path_rel):
    for s in SKIP_DIRS:
        s_norm = s.replace("\\", "/")
        if path_rel == s_norm or path_rel.startswith(s_norm + "/"):
            return True
    return False


def sha256_text(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def parse_frontmatter(text):
    """返回 (dict, ok, err)。解析失败不抛异常。"""
    m = FRONTMATTER_RE.match(text)
    if not m:
        return {}, False, "no_frontmatter"
    raw = m.group(1)
    try:
        data = yaml.safe_load(raw)
        if not isinstance(data, dict):
            return {}, False, "frontmatter_not_mapping"
        return data, True, None
    except Exception as e:  # noqa: BLE001
        # 降级：逐行抽取 key: value（V4 中确有 2 个文件的 frontmatter 不是严格 YAML，
        # 例如 first_seen_event: "我是江河 18763372681"（来源说明）——引号外还有中文括号）
        return parse_frontmatter_lenient(raw), False, f"yaml_error: {type(e).__name__}"


def parse_frontmatter_lenient(raw):
    """极简降级解析：只取顶层 key: value，够审计用。"""
    out = {}
    cur_key = None
    for line in raw.splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line.startswith((" ", "\t", "-")):
            continue
        if ":" in line:
            k, v = line.split(":", 1)
            k = k.strip()
            v = v.strip()
            cur_key = k
            if v == "":
                out[k] = []
            elif v.startswith("[") and v.endswith("]"):
                inner = v[1:-1].strip()
                out[k] = [x.strip().strip('"\'') for x in inner.split(",") if x.strip()] if inner else []
            elif v in ("true", "True"):
                out[k] = True
            elif v in ("false", "False"):
                out[k] = False
            elif v in ("null", "~"):
                out[k] = None
            else:
                out[k] = v.strip('"').strip("'")
    return out


def flatten_ids(value, acc):
    """递归收集 frontmatter 里出现的所有 ID 字符串。"""
    if isinstance(value, str):
        for kind, rx in ID_PATTERNS.items():
            for hit in rx.findall(value):
                acc[kind].add(hit)
    elif isinstance(value, list):
        for v in value:
            flatten_ids(v, acc)
    elif isinstance(value, dict):
        for v in value.values():
            flatten_ids(v, acc)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    files = []          # 所有被扫描的 md
    skipped_dirs = []   # 被跳过的目录
    parse_errors = []   # 解析失败
    lenient_files = []  # YAML 不严格、已降级解析
    no_fm_files = []    # 无 frontmatter
    docs = []           # 文档级记录

    for root, dirs, names in os.walk(V4_ROOT):
        root_rel = rel(root)
        if root_rel == ".":
            root_rel = ""
        keep = []
        for d in dirs:
            child = (root_rel + "/" + d) if root_rel else d
            if should_skip_dir(child):
                skipped_dirs.append(child)
            else:
                keep.append(d)
        dirs[:] = keep

        for n in names:
            if not n.lower().endswith(".md"):
                continue
            full = os.path.join(root, n)
            r = rel(full)
            try:
                with open(full, "r", encoding="utf-8", errors="replace") as f:
                    text = f.read()
            except Exception as e:  # noqa: BLE001
                parse_errors.append({"file": r, "error": f"read_error: {e}"})
                continue

            fm, ok, err = parse_frontmatter(text)
            if err == "frontmatter_not_mapping":
                parse_errors.append({"file": r, "error": err})
            elif err and err.startswith("yaml_error"):
                # 已降级解析成功，记为 lenient（不算失败，但要暴露出来）
                lenient_files.append({"file": r, "error": err})
            elif err == "no_frontmatter":
                no_fm_files.append(r)

            ids = defaultdict(set)
            flatten_ids(fm, ids)
            # 正文中的 ID 引用（只统计 EVT/PER/PLC/EVD/LEAD/CON）
            body = text[len(FRONTMATTER_RE.match(text).group(0)):] if FRONTMATTER_RE.match(text) else text
            body_ids = defaultdict(set)
            for kind, rx in ID_PATTERNS.items():
                for hit in rx.findall(body):
                    body_ids[kind].add(hit)

            docs.append({
                "path": r,
                "dir": root_rel or "(root)",
                "name": n,
                "bytes": len(text.encode("utf-8")),
                "sha256": sha256_text(text),
                "fm_ok": ok,
                "type": str(fm.get("type", "")) if fm.get("type") else "",
                "sensitive": fm.get("sensitive"),
                "frontmatter": {k: v for k, v in fm.items() if not isinstance(v, (dict,))},
                "primary_id": (fm.get("event_id") or fm.get("per_id") or fm.get("plc_id")
                               or fm.get("evd_id") or fm.get("lead_id") or fm.get("con_id")),
                "fm_ids": {k: sorted(v) for k, v in ids.items()},
                "body_ids": {k: sorted(v) for k, v in body_ids.items()},
                "has_yaml_blocks": len(YAML_BLOCK_RE.findall(text)),
            })
            files.append(r)

    # ---------------------------------------------------------------- EVT：yaml 块抽取
    evt_dir = os.path.join(V4_ROOT, "01_人生时间线", "重要事件")
    evt_records = []      # 来自 ```yaml 块
    evt_block_errors = []
    if os.path.isdir(evt_dir):
        for n in sorted(os.listdir(evt_dir)):
            if not n.lower().endswith(".md"):
                continue
            full = os.path.join(evt_dir, n)
            with open(full, "r", encoding="utf-8", errors="replace") as f:
                text = f.read()
            for i, m in enumerate(YAML_BLOCK_RE.finditer(text)):
                try:
                    d = yaml.safe_load(m.group(1))
                except Exception as e:  # noqa: BLE001
                    evt_block_errors.append({"file": n, "block": i, "error": str(e)[:200]})
                    continue
                if isinstance(d, dict) and d.get("event_id"):
                    d["_src_file"] = "01_人生时间线/重要事件/" + n
                    d["_src_block"] = i
                    evt_records.append(d)

    # EVT 独立档案（frontmatter 形态）
    evt_files = []
    for d in docs:
        if d["path"].startswith("01_人生时间线/重要事件/EVT-") and d["frontmatter"].get("event_id"):
            evt_files.append(d)

    # 事件 ID 的三种存在形态，必须分开统计，否则会把"预留但未使用"的号也算成事件
    yaml_evt_ids = {r["event_id"] for r in evt_records}
    file_evt_ids = {d["frontmatter"]["event_id"] for d in evt_files}
    evt_with_content = yaml_evt_ids | file_evt_ids          # 有结构化内容
    evt_overlap = yaml_evt_ids & file_evt_ids               # 同时有 yaml 块与独立档案

    # 索引层（事件总表 / 阶段文件正文）出现过的全部 EVT 号
    index_evt_ids = set()
    for d in docs:
        if d["path"].startswith("01_人生时间线/"):
            index_evt_ids |= set(d["body_ids"].get("EVT", []))
            index_evt_ids |= set(d["fm_ids"].get("EVT", []))
    all_evt_ids = evt_with_content | index_evt_ids
    evt_index_only = all_evt_ids - evt_with_content        # 只在索引/表格里出现

    # ---------------------------------------------------------------- 定义集合（canonical）
    defined = defaultdict(set)
    for d in docs:
        fm = d["frontmatter"]
        for k in ("event_id", "per_id", "plc_id", "evd_id", "lead_id", "con_id"):
            v = fm.get(k)
            if isinstance(v, str) and v.strip():
                kind = {"event_id": "EVT", "per_id": "PER", "plc_id": "PLC",
                        "evd_id": "EVD", "lead_id": "LEAD", "con_id": "CON"}[k]
                defined[kind].add(v.strip())
    for r in evt_records:
        defined["EVT"].add(r["event_id"])
    for eid in all_evt_ids:
        defined["EVT"].add(eid)

    # evidence.csv / leads.csv 也算定义源
    for csv_name, kind, key in (("evidence.csv", "EVD", "evd_id"), ("leads.csv", "LEAD", "lead_id")):
        p = os.path.join(V4_ROOT, "99_系统与AI", "结构化数据", csv_name)
        if os.path.isfile(p):
            with open(p, "r", encoding="utf-8-sig", errors="replace") as f:
                for i, line in enumerate(f):
                    if i == 0:
                        continue
                    first = line.split(",")[0].strip().strip('"')
                    if first:
                        defined[kind].add(first)

    # ---------------------------------------------------------------- 引用集合（dangling 检查）
    referenced = defaultdict(set)
    for d in docs:
        for kind, lst in d["fm_ids"].items():
            referenced[kind].update(lst)
        for kind, lst in d["body_ids"].items():
            referenced[kind].update(lst)

    dangling = {}
    for kind in ("EVT", "PER", "PLC", "EVD", "LEAD", "CON"):
        miss = sorted(referenced.get(kind, set()) - defined.get(kind, set()))
        dangling[kind] = miss

    # ---------------------------------------------------------------- 重复检查
    evt_block_counter = Counter(r["event_id"] for r in evt_records)
    evt_dups = {k: v for k, v in evt_block_counter.items() if v > 1}

    # ---------------------------------------------------------------- 分类统计
    def classify(d):
        p = d["path"]
        t = d["type"]
        if p.startswith("01_人生时间线/重要事件/EVT-"):
            return "EVT档案(独立)"
        if p.startswith("01_人生时间线/重要事件/"):
            if d["has_yaml_blocks"]:
                return "EVT容器(阶段/批次文件)"
            return "时间线索引/摘要"
        if p.startswith("01_人生时间线/"):
            return "时间线叙事"
        if p.startswith("02_人物与关系/档案/PER-"):
            return "PER档案"
        if p.startswith("02_人物与关系/"):
            return "人物派生(主页/专题/总览)"
        if p.startswith("03_健康与运动/"):
            return "健康档案"
        if p.startswith("04_财务与资产/"):
            return "财务档案"
        if p.startswith("05_工作与项目/"):
            return "工作档案"
        if p.startswith("06_成长与生活/"):
            return "成长档案"
        if p.startswith("07_数字生活/"):
            return "数字生活档案"
        if p.startswith("08_照片与回忆/"):
            return "照片档案"
        if p.startswith("09_自我认识/"):
            return "自我认识(人格/决策/情绪/兴趣/性)"
        if p.startswith("10_地点与轨迹/地点档案/PLC-"):
            return "PLC档案"
        if p.startswith("10_地点与轨迹/"):
            return "地点派生(轨迹/总览)"
        if p.startswith("90_待整理/"):
            return "待整理(候选/未确认)"
        if p.startswith("98_原始数据/"):
            return "EVD/源索引"
        if p.startswith("99_系统与AI/"):
            return "系统文档"
        if p.startswith("00_随手记录收件箱/"):
            return "收件箱(未整理)"
        return "其他/根目录(" + (t or "无type") + ")"

    cat_counter = Counter()
    cat_bytes = defaultdict(int)
    cat_sensitive = Counter()
    for d in docs:
        c = classify(d)
        d["category"] = c
        cat_counter[c] += 1
        cat_bytes[c] += d["bytes"]
        if d["sensitive"] is True:
            cat_sensitive[c] += 1

    # ---------------------------------------------------------------- 敏感度统计
    sens_true = [d["path"] for d in docs if d["sensitive"] is True]
    sens_false = [d["path"] for d in docs if d["sensitive"] is False]
    sens_missing = [d["path"] for d in docs if d["sensitive"] is None]

    # 高敏目录（对齐 规范.md §12 与 云端接口/config.json 的既有口径）
    HIGH_SENSITIVE_DIRS = [
        "09_自我认识/性与亲密偏好",
        "04_财务与资产",
        "03_健康与运动",
        "09_自我认识/参照资料/命理",
        "02_人物与关系/异性交往登记册.md",
    ]
    high_sensitive_files = [
        d["path"] for d in docs
        if any(d["path"] == h or d["path"].startswith(h + "/") for h in HIGH_SENSITIVE_DIRS)
    ]

    # ---------------------------------------------------------------- 规模估算
    total_md_bytes = sum(d["bytes"] for d in docs)
    evt_total = len(defined.get("EVT", set()))
    per_total = len(defined.get("PER", set()))
    plc_total = len(defined.get("PLC", set()))
    evd_total = len(defined.get("EVD", set()))
    lead_total = len(defined.get("LEAD", set()))
    con_total = len(defined.get("CON", set()))

    # D1 行数估算（见《Phase4_正式数据映射字典.md》的映射规则）
    est = {
        "lifeos_person": per_total,
        "lifeos_event": evt_total,
        "lifeos_place": plc_total,
        "lifeos_evidence": evd_total,
        "lifeos_lead": lead_total,
        "lifeos_conflict": con_total,
        "lifeos_document": len([d for d in docs if d["category"] not in (
            "EVT档案(独立)", "PER档案", "PLC档案", "EVD/源索引", "系统文档", "收件箱(未整理)")]),
    }
    est["lifeos_event_person"] = None   # 需实际解析 people 字段，下面算
    est["lifeos_event_place"] = None

    # 事件-人物 / 事件-地点 关联行
    ep, epl = 0, 0
    for r in evt_records:
        ppl = r.get("people") or []
        if isinstance(ppl, str):
            ppl = [ppl]
        ep += len([x for x in ppl if isinstance(x, str)])
        loc = r.get("location")
        if isinstance(loc, str) and loc.strip():
            epl += 1
        elif isinstance(loc, list):
            epl += len(loc)
    for d in evt_files:
        fm = d["frontmatter"]
        ppl = fm.get("people") or []
        if isinstance(ppl, str):
            ppl = [ppl]
        ep += len([x for x in ppl if isinstance(x, str)])
        loc = fm.get("location")
        if isinstance(loc, str) and loc.strip():
            epl += 1
        elif isinstance(loc, list):
            epl += len(loc)
    est["lifeos_event_person"] = ep
    est["lifeos_event_place"] = epl

    est["lifeos_place_person"] = sum(
        len([x for x in (d["frontmatter"].get("people") or []) if isinstance(x, str)])
        for d in docs if d["category"] == "PLC档案")
    est["lifeos_place_event"] = sum(
        len([x for x in (d["frontmatter"].get("events") or []) if isinstance(x, str)])
        for d in docs if d["category"] == "PLC档案")
    est["lifeos_person_event"] = sum(
        len([x for x in (d["frontmatter"].get("events") or []) if isinstance(x, str)])
        for d in docs if d["category"] == "PER档案")

    total_rows = sum(v for v in est.values() if isinstance(v, int))

    # KV key 估算
    kv_keys = {
        "profile:core": 1,
        "profile:current": 1,
        "timeline:recent": 1,
        "people:important": 1,
        "projects:active": 1,
        "ai:context": 1,
        "index:people": 1,
        "index:events": 1,
        "index:places": 1,
        "index:docs": 1,
    }
    kv_total = len(kv_keys)

    # 批次估算（D1 单批 <= 500 行写入，KV 每天 <= 1000 次写）
    batch_size = 300
    est_batches = max(1, -(-total_rows // batch_size))

    result = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "v4_root": V4_ROOT,
        "scan": {
            "md_files_scanned": len(docs),
            "skipped_dirs": sorted(skipped_dirs),
            "parse_errors": parse_errors[:50],
            "parse_error_count": len(parse_errors),
            "lenient_frontmatter": lenient_files,
            "no_frontmatter_count": len(no_fm_files),
            "total_md_bytes": total_md_bytes,
        },
        "entities_defined": {
            "EVT": evt_total, "PER": per_total, "PLC": plc_total,
            "EVD": evd_total, "LEAD": lead_total, "CON": con_total,
        },
        "evt_detail": {
            "yaml_blocks": len(evt_records),
            "standalone_files": len(evt_files),
            "with_structured_content": len(evt_with_content),
            "index_only": len(evt_index_only),
            "index_only_sample": sorted(evt_index_only)[:15],
            "both_yaml_and_file": sorted(evt_overlap),
            "unique_ids_incl_index": evt_total,
            "yaml_block_parse_errors": evt_block_errors,
            "duplicate_ids_across_blocks": evt_dups,
        },
        "dangling": {k: {"count": len(v), "sample": v[:10]} for k, v in dangling.items()},
        "categories": [
            {"category": k, "files": cat_counter[k], "bytes": cat_bytes[k], "sensitive_true": cat_sensitive[k]}
            for k in sorted(cat_counter, key=lambda x: -cat_counter[x])
        ],
        "sensitive": {
            "true": len(sens_true), "false": len(sens_false), "missing": len(sens_missing),
            "high_sensitive_dir_files": len(high_sensitive_files),
            "missing_sample": sens_missing[:15],
            "missing_by_category": dict(Counter(
                classify(d) for d in docs if d["sensitive"] is None).most_common()),
        },
        "estimate_d1_rows": est,
        "estimate_d1_total_rows": total_rows,
        "estimate_kv_keys": kv_keys,
        "estimate_kv_total": kv_total,
        "estimate_batches": {"batch_size": batch_size, "batches": est_batches},
    }

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, "v4_audit.json"), "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    # 明细（供映射用）
    with open(os.path.join(OUT_DIR, "v4_docs.json"), "w", encoding="utf-8") as f:
        json.dump([{**{k: d[k] for k in ("path", "category", "bytes", "sha256", "sensitive",
                                        "fm_ids", "body_ids", "fm_ok", "type", "primary_id")},
                    "has_frontmatter": d["path"] not in set(no_fm_files),
                    "lenient": any(l["file"] == d["path"] for l in lenient_files)}
                   for d in docs], f, ensure_ascii=False, indent=2)

    with open(os.path.join(OUT_DIR, "v4_events.json"), "w", encoding="utf-8") as f:
        json.dump({"yaml_blocks": evt_records,
                   "standalone": [{"event_id": d["frontmatter"].get("event_id"),
                                   "path": d["path"],
                                   "title": d["frontmatter"].get("title"),
                                   "date": str(d["frontmatter"].get("date")),
                                   "date_precision": d["frontmatter"].get("date_precision"),
                                   "date_text_original": d["frontmatter"].get("date_text_original"),
                                   "date_hypothesis": d["frontmatter"].get("date_hypothesis"),
                                   "life_stage": d["frontmatter"].get("life_stage"),
                                   "people": d["frontmatter"].get("people"),
                                   "location": d["frontmatter"].get("location"),
                                   "category": d["frontmatter"].get("category"),
                                   "source": d["frontmatter"].get("source"),
                                   "provenance": d["frontmatter"].get("provenance"),
                                   "evidence": d["frontmatter"].get("evidence"),
                                   "evidence_leads": d["frontmatter"].get("evidence_leads"),
                                   "legacy_id": d["frontmatter"].get("legacy_id"),
                                   "confidence": d["frontmatter"].get("confidence"),
                                   "status": d["frontmatter"].get("status"),
                                   "contradictions": d["frontmatter"].get("contradictions")}
                                  for d in evt_files]},
                  f, ensure_ascii=False, indent=2, default=str)

    # ---------------------------------------------------------------- 控制台摘要
    print("=" * 66)
    print(" Phase 4 · V4 结构审计（只读）")
    print("=" * 66)
    print(f"扫描 md 文件        : {len(docs)}")
    print(f"总字节              : {total_md_bytes:,}")
    print(f"跳过目录            : {', '.join(sorted(skipped_dirs))}")
    print(f"解析失败            : {len(parse_errors)}   YAML降级: {len(lenient_files)}   无frontmatter: {len(no_fm_files)}")
    print()
    print("已定义实体：")
    for k, v in result["entities_defined"].items():
        print(f"  {k:5s} {v}")
    print()
    print(f"EVT yaml 块 {len(evt_records)} / 独立档案 {len(evt_files)} / "
          f"有结构化内容 {len(evt_with_content)} / 仅索引 {len(evt_index_only)} / 全库出现 {evt_total}")
    if evt_overlap:
        print(f"  yaml 与独立档案重叠: {sorted(evt_overlap)}")
    if evt_dups:
        print(f"  跨文件重复 event_id: {len(evt_dups)} 个（示例 {list(evt_dups)[:5]}）")
    print()
    print("悬空引用：")
    for k, v in dangling.items():
        print(f"  {k:5s} {len(v)}")
    print()
    print("文件分类：")
    for c in result["categories"]:
        print(f"  {c['category'][:40]:42s} {c['files']:4d}  {c['bytes']/1024:8.1f} KB  敏感={c['sensitive_true']}")
    print()
    print(f"敏感标记 true={len(sens_true)} false={len(sens_false)} 缺失={len(sens_missing)}")
    print(f"高敏目录命中文件: {len(high_sensitive_files)}")
    print()
    print(f"D1 预计行数 {total_rows:,}")
    for k, v in est.items():
        print(f"  {k:26s} {v}")
    print(f"KV 预计 key 数 {kv_total}")
    print(f"预计批次 {est_batches}（每批 {batch_size} 行）")
    print()
    print(f"输出：{OUT_DIR}")
    print("  v4_audit.json / v4_docs.json / v4_events.json")

    if args.verbose:
        print("\n--- 解析错误明细 ---")
        for e in parse_errors[:30]:
            print(f"  {e['file']}: {e['error']}")


if __name__ == "__main__":
    main()
