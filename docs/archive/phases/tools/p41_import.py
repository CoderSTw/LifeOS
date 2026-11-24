#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4.1 · 首次导入 SQL 生成器（**只生成，不执行**）

定位：把 V4 映射成 D1 的 SQL 批次文件，供人工审阅后由 `wrangler d1 execute --file` 执行。
本脚本**永不连接 D1、永不写 KV、永不改 V4**。

安全设计（对应验收清单 10 项）：
  1. 批次 ID        run_id = RUN-YYYYMMDDTHHMMSSZ（写入每条 sync_item）
  2. 稳定 ID        沿用 V4 ID / DOC-<sha1(path)>
  3. content_hash   规范化 JSON 的 SHA-256，写入每行
  4. 幂等 upsert    INSERT ... ON CONFLICT(pk) DO UPDATE ... WHERE hash 变了
  5. 变更统计       stats 写入 lifeos_sync_run.stats_json
  6. 批次日志       每行一条 lifeos_sync_item
  7. 失败重试       --retry-batch N（只重生成某一批，upsert 保证重跑安全）
  8. 冲突保护       有 pending 的 review/conflict 时默认拒绝生成（--allow-partial 才继续）
  9. 回滚方案       必须提供 --snapshot 指向已导出的 D1 快照，否则拒绝
 10. 备份路径记录   快照路径写入 lifeos_sync_run.notes

用法：
    python p41_import.py --snapshot Phase4/backup/d1_before_p4_xxx.sql --emit
    python p41_import.py --snapshot ... --emit --allow-partial   # 允许部分导入（跳过未审核）
"""

import argparse
import csv
import hashlib
import io
import json
import os
import re
import sys
from datetime import datetime, timezone

try:
    import yaml
except ImportError:
    sys.exit("需要 PyYAML：python -m pip install pyyaml")

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "output")
SQL_DIR = os.path.join(BASE, "sql")
V4_ROOT = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"

FRONTMATTER_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(\r?\n|$)", re.S)
YAML_BLOCK_RE = re.compile(r"```ya?ml\s*\r?\n(.*?)```", re.S)

RX_IDCARD = re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)")
RX_PHONE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
RX_LOCALPATH = re.compile(r"[A-Za-z]:\\{1,2}Users\\{1,2}[^\s\)\]]+")

ALLOWED = {"sync", "sync_masked", "sync_full", "sync_conflict"}
# Phase 5：完整迁移模式 —— 不再对普通个人字段做脱敏（用户明确授权按原文迁移）
MASKING_ENABLED = False


# ---------------------------------------------------------------- 工具
def q(v):
    """SQL 字面量转义。None → NULL。"""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return str(v)
    s = str(v).replace("'", "''")
    return "'" + s + "'"


def jdump(v):
    return json.dumps(v, ensure_ascii=False, sort_keys=True, default=str)


def sha256(s):
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def mask_text(s, apply_mask=True):
    """字段级脱敏。返回 (新文本, 命中类型集合)。

    Phase 5 起 MASKING_ENABLED=False：只统计命中类型，不改写内容。
    凭证类（密码/密钥）不在此处理 —— 它们在 dry-run 阶段已被判 3 级排除。
    """
    if not s or not isinstance(s, str):
        return s, set()
    if not MASKING_ENABLED:
        kinds = set()
        if RX_IDCARD.search(s): kinds.add("id_card")
        if RX_PHONE.search(s): kinds.add("phone")
        if RX_LOCALPATH.search(s): kinds.add("local_abs_path")
        return s, kinds
    kinds = set()
    if RX_IDCARD.search(s):
        kinds.add("id_card")
        if apply_mask:
            s = RX_IDCARD.sub(lambda m: m.group(0)[:6] + "*" * 8 + m.group(0)[-4:], s)
    if RX_PHONE.search(s):
        kinds.add("phone")
        if apply_mask:
            s = RX_PHONE.sub(lambda m: m.group(0)[:3] + "****" + m.group(0)[-4:], s)
    if RX_LOCALPATH.search(s):
        kinds.add("local_abs_path")
        if apply_mask:
            s = RX_LOCALPATH.sub(lambda m: "…/" + m.group(0).replace("\\", "/").rstrip("/").split("/")[-1] + "/", s)
    return s, kinds


MASK_SKIP = {"per_id", "event_id", "plc_id", "evd_id", "lead_id", "conflict_key",
             "doc_id", "self_id", "content_hash", "sha256", "path", "v4_path",
             "v4_anchor", "created_at", "updated_at", "deleted_at"}


def mask_row(row):
    """对整行所有文本字段做脱敏（含 JSON 串 / 嵌套 dict）。主键/哈希/路径不参与。

    注意：V4 里 confidence_note、notes 等字段有时是 dict/list 而非 str，
    直接 q() 会 str() 成 Python repr 并绕过脱敏 —— 必须先序列化再脱敏。
    """
    out = {}
    for k, v in row.items():
        if k in MASK_SKIP:
            out[k] = v
            continue
        if isinstance(v, (dict, list)):
            v = jdump(v)
            v, _ = mask_text(v)
        elif isinstance(v, str):
            v, _ = mask_text(v)
        out[k] = v
    return out


def seal(row, volatile=()):
    """先脱敏再算哈希，保证哈希与落库值一致。"""
    row = mask_row(row)
    row["content_hash"] = norm_hash(row, volatile=volatile)
    return row


def norm_hash(row, volatile=()):
    """规范化哈希：字段排序、排除易变字段。"""
    d = {k: v for k, v in row.items() if k not in volatile}
    return sha256(jdump(d))


def read_frontmatter(path):
    full = os.path.join(V4_ROOT, path.replace("/", os.sep))
    text = io.open(full, encoding="utf-8", errors="replace", newline="").read()
    m = FRONTMATTER_RE.match(text)
    fm = {}
    if m:
        try:
            fm = yaml.safe_load(m.group(1)) or {}
        except Exception:
            fm = {}
        if not isinstance(fm, dict):
            fm = {}
    return fm, text


def body_of(text):
    m = FRONTMATTER_RE.match(text)
    return text[m.end():] if m else text


# ---------------------------------------------------------------- 读取 V4
def load_events():
    d = os.path.join(V4_ROOT, "01_人生时间线", "重要事件")
    blocks = []
    for n in sorted(os.listdir(d)):
        if not n.lower().endswith(".md"):
            continue
        text = io.open(os.path.join(d, n), encoding="utf-8", errors="replace").read()
        for i, m in enumerate(YAML_BLOCK_RE.finditer(text)):
            try:
                rec = yaml.safe_load(m.group(1))
            except Exception:
                continue
            if isinstance(rec, dict) and rec.get("event_id"):
                rec["_src"] = "01_人生时间线/重要事件/" + n
                rec["_anchor"] = "yaml_block#%d" % i
                blocks.append(rec)
    files = []
    for n in sorted(os.listdir(d)):
        if not n.startswith("EVT-"):
            continue
        path = "01_人生时间线/重要事件/" + n
        fm, text = read_frontmatter(path)
        if fm.get("event_id"):
            fm["_src"] = path
            fm["_anchor"] = "frontmatter"
            fm["_body"] = body_of(text)
            files.append(fm)
    return blocks, files


def load_dir_entities(subdir, prefix):
    d = os.path.join(V4_ROOT, subdir.replace("/", os.sep))
    out = []
    if not os.path.isdir(d):
        return out
    for n in sorted(os.listdir(d)):
        if not (n.startswith(prefix) and n.endswith(".md")):
            continue
        path = subdir + "/" + n
        fm, text = read_frontmatter(path)
        fm["_src"] = path
        fm["_body"] = body_of(text)
        out.append(fm)
    return out


def load_csv(path):
    p = os.path.join(V4_ROOT, path.replace("/", os.sep))
    if not os.path.isfile(p):
        return []
    with io.open(p, encoding="utf-8-sig", errors="replace") as f:
        return list(csv.DictReader(f))


# ---------------------------------------------------------------- SQL 片段
def upsert_sql(table, pk_cols, row, hash_col="content_hash"):
    """生成幂等 upsert。hash_col=None 时不做哈希守卫（用于纯日志表）。"""
    cols = list(row.keys())
    vals = ", ".join(q(row[c]) for c in cols)
    col_sql = ", ".join(cols)
    pk = [pk_cols] if isinstance(pk_cols, str) else list(pk_cols)
    conflict = ", ".join(pk)
    sets = ", ".join("%s = excluded.%s" % (c, c) for c in cols if c not in pk)
    if hash_col and hash_col in cols:
        guard = "\nWHERE excluded.%s <> %s.%s" % (hash_col, table, hash_col)
    else:
        guard = ""
    return ("INSERT INTO %s (%s) VALUES (%s)\n"
            "ON CONFLICT(%s) DO UPDATE SET %s%s;\n") % (
        table, col_sql, vals, conflict, sets, guard)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--snapshot", required=False, help="已导出的 D1 快照路径（回滚依据，必需）")
    ap.add_argument("--emit", action="store_true", help="生成 SQL 文件（不执行）")
    ap.add_argument("--allow-partial", action="store_true", help="允许跳过未审核对象继续生成")
    ap.add_argument("--retry-batch", type=int, default=0, help="只重生成第 N 批")
    ap.add_argument("--out", default=SQL_DIR)
    args = ap.parse_args()

    manifest = json.load(io.open(os.path.join(OUT, "p41_manifest.json"), encoding="utf-8"))
    summary = json.load(io.open(os.path.join(OUT, "p41_summary.json"), encoding="utf-8"))

    # ---------- 门禁 1：回滚依据 ----------
    if not args.snapshot:
        print("[REFUSE] 未提供 --snapshot。首次导入必须先导出 D1 快照，否则无法回滚。")
        return 2
    if not os.path.isfile(args.snapshot):
        print("[REFUSE] 快照文件不存在：%s" % args.snapshot)
        return 2
    snap_size = os.path.getsize(args.snapshot)

    # ---------- 门禁 2：未审核对象 ----------
    blocked = summary["disposition"].get("review", 0) + summary["disposition"].get("conflict", 0) \
        + summary["disposition"].get("parse_error", 0)
    if blocked > 0 and not args.allow_partial:
        print("[REFUSE] 存在 %d 条未审核/未解决对象（review+conflict+parse_error）。" % blocked)
        print("         要么先审核，要么显式加 --allow-partial 做部分导入。")
        return 3

    allowed_keys = {}
    for r in manifest:
        if r["disposition"] in ALLOWED:
            allowed_keys.setdefault(r["entity_type"], set()).add(r["record_key"])

    run_id = "RUN-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    now = datetime.now(timezone.utc).isoformat()

    batches = []          # (name, [sql lines], stats)
    items = []            # sync_item rows

    def add(table, pk, row, entity_type, entity_id, action="insert"):
        h = row.get("content_hash")
        items.append(dict(item_id="%s:%s:%s" % (run_id, entity_type, entity_id),
                          run_id=run_id, entity_type=entity_type, entity_id=entity_id,
                          action=action, content_hash=h, prev_hash=None,
                          detail=None, created_at=now))
        return upsert_sql(table, pk, row)

    # ---------------- 人物 ----------------
    sql_person = []
    for fm in load_dir_entities("02_人物与关系/档案", "PER-"):
        pid = fm.get("per_id")
        if not pid or pid not in allowed_keys.get("person", set()):
            continue
        body = fm.get("_body") or ""
        body_m, kinds = mask_text(body)
        row = dict(
            per_id=pid,
            canonical_name=fm.get("canonical_name") or fm.get("name") or pid,
            display_name=fm.get("name"),
            aliases_json=jdump(fm.get("aliases") or []),
            relation=fm.get("relation"),
            relation_group=None,
            first_seen=str(fm.get("first_seen")) if fm.get("first_seen") else None,
            first_seen_event=fm.get("first_seen_event"),
            node_only=1 if fm.get("node_only") else 0,
            disambiguation=fm.get("disambiguation"),
            status=fm.get("status") or "active",
            canonical_per_id=fm.get("canonical_per_id"),
            provenance=fm.get("provenance"),
            confidence=str(fm.get("confidence")) if not isinstance(fm.get("confidence"), dict) else None,
            confidence_json=jdump(fm["confidence"]) if isinstance(fm.get("confidence"), dict) else None,
            evidence_json=jdump(fm.get("evidence") or []),
            evidence_leads_json=jdump(fm.get("evidence_leads") or []),
            sensitive=1 if fm.get("sensitive") else 0,
            sync_level=1,
            body_md=body_m,
            body_included=1 if body_m else 0,
            review_status="pending",
            reviewed_by=None, reviewed_at=None,
            v4_path=fm["_src"], v4_anchor="frontmatter",
            v4_version=str(fm.get("version")) if fm.get("version") else None,
            v4_updated=str(fm.get("updated")) if fm.get("updated") else None,
            created_at=now, updated_at=now, deleted_at=None,
        )
        row = seal(row, volatile=("created_at", "updated_at", "deleted_at", "body_md"))
        sql_person.append(add("lifeos_person", "per_id", row, "person", pid))
    if sql_person:
        batches.append(("B01_person", sql_person))

    # ---------------- 地点 ----------------
    sql_place = []
    for fm in load_dir_entities("10_地点与轨迹/地点档案", "PLC-"):
        pid = fm.get("plc_id")
        if not pid or pid not in allowed_keys.get("place", set()):
            continue
        body = fm.get("_body") or ""
        body_m, _ = mask_text(body)
        row = dict(
            plc_id=pid, name=fm.get("name") or pid,
            aliases_json=jdump(fm.get("aliases") or []),
            location=fm.get("location"),
            place_type=str(fm.get("type")) if fm.get("type") else None,
            period=str(fm.get("period")) if fm.get("period") else None,
            current_status=fm.get("current_status"),
            spatial_memory=fm.get("spatial_memory"),
            physical_observation=str(fm.get("physical_observation")) if fm.get("physical_observation") else None,
            provenance=fm.get("provenance"),
            confidence=str(fm.get("confidence")) if not isinstance(fm.get("confidence"), dict) else None,
            confidence_json=jdump(fm["confidence"]) if isinstance(fm.get("confidence"), dict) else None,
            evidence_json=jdump(fm.get("evidence") or []),
            evidence_leads_json=jdump(fm.get("evidence_leads") or []),
            sensitive=1 if fm.get("sensitive") else 0,
            sync_level=1, body_md=body_m, body_included=1 if body_m else 0,
            v4_path=fm["_src"], v4_updated=str(fm.get("updated")) if fm.get("updated") else None,
            created_at=now, updated_at=now, deleted_at=None,
        )
        row = seal(row, volatile=("created_at", "updated_at", "deleted_at", "body_md"))
        sql_place.append(add("lifeos_place", "plc_id", row, "place", pid))
    if sql_place:
        batches.append(("B02_place", sql_place))

    # ---------------- 证据 ----------------
    csv_rows = {r["evd_id"]: r for r in load_csv("99_系统与AI/结构化数据/evidence.csv") if r.get("evd_id")}
    sql_evd = []
    evd_md = {}
    for fm in load_dir_entities("98_原始数据", "EVD-"):
        eid = fm.get("evd_id")
        if eid:
            evd_md[eid] = fm
    for eid in sorted(set(csv_rows) | set(evd_md)):
        if eid not in allowed_keys.get("evidence", set()):
            continue
        c = csv_rows.get(eid, {})
        fm = evd_md.get(eid, {})
        title, _ = mask_text(c.get("title") or fm.get("title") or eid)
        loc, _ = mask_text(c.get("original_location") or "")
        row = dict(
            evd_id=eid, title=title,
            evidence_type=c.get("type"),
            date=c.get("date") or None,
            date_precision=c.get("date_precision") or None,
            original_location=loc,
            derived_files=c.get("derived_files"),
            sha256=c.get("sha256"),
            backup_level=None,
            related_events_json=jdump([x for x in re.split(r"[;,]\s*", c.get("related_events") or "") if x]),
            related_people_json=jdump([x for x in re.split(r"[;,]\s*", c.get("related_people") or "") if x]),
            notes=c.get("notes"),
            provenance=None, confidence=None,
            sensitive=1 if fm.get("sensitive") else 0,
            sync_level=1,
            v4_path=fm.get("_src") or "99_系统与AI/结构化数据/evidence.csv",
            v4_updated=str(fm.get("updated")) if fm.get("updated") else None,
            created_at=now, updated_at=now, deleted_at=None,
        )
        row = seal(row, volatile=("created_at", "updated_at", "deleted_at"))
        sql_evd.append(add("lifeos_evidence", "evd_id", row, "evidence", eid))
    if sql_evd:
        batches.append(("B03_evidence", sql_evd))

    # ---------------- 线索 ----------------
    sql_lead = []
    for r in load_csv("99_系统与AI/结构化数据/leads.csv"):
        lid = (r.get("lead_id") or "").strip()
        if not lid or lid not in allowed_keys.get("lead", set()):
            continue
        raw_rel = (r.get("related_event") or "").strip()
        first = re.match(r"(EVT-[A-Z0-9]+-\d{4}|PLC-\d{4}|PER-\d{4})", raw_rel)
        row = dict(
            lead_id=lid, related_entity=first.group(1) if first else None, related_raw=raw_rel or None,
            possible_source=r.get("possible_source"), description=r.get("description"),
            priority=r.get("priority"), status=r.get("status"), created=r.get("created"),
            sync_level=0,
            v4_path="99_系统与AI/结构化数据/leads.csv",
            created_at=now, updated_at=now, deleted_at=None,
        )
        row = seal(row, volatile=("created_at", "updated_at", "deleted_at"))
        sql_lead.append(add("lifeos_lead", "lead_id", row, "lead", lid))
    if sql_lead:
        batches.append(("B04_lead", sql_lead))

    # ---------------- 事件 ----------------
    blocks, files = load_events()
    evt = {}
    for r in blocks:
        evt.setdefault(r["event_id"], r)
    for r in files:
        evt[r["event_id"]] = {**evt.get(r["event_id"], {}), **r}

    sql_evt, sql_conf, ep, epl = [], [], [], []
    for eid in sorted(evt):
        if eid not in allowed_keys.get("event", set()):
            continue
        r = evt[eid]
        conf = r.get("confidence")
        body = r.get("_body") or ""
        body_m, _ = mask_text(body)
        notes, _ = mask_text(r.get("notes"))
        title, _ = mask_text(r.get("title"))
        row = dict(
            event_id=eid, title=title or eid,
            date=str(r.get("date")) if r.get("date") else None,
            date_precision=r.get("date_precision"),
            date_text_original=r.get("date_text_original"),
            date_hypothesis=r.get("date_hypothesis"),
            life_stage=r.get("life_stage"),
            age=r.get("age") if isinstance(r.get("age"), int) else None,
            category=r.get("category"),
            notes=notes,
            status=r.get("status"),
            status_note=r.get("status_note"),
            canonical_event_id=r.get("canonical_event_id"),
            provenance=r.get("provenance"),
            confidence=str(conf) if conf is not None and not isinstance(conf, dict) else None,
            confidence_json=jdump(conf) if isinstance(conf, dict) else None,
            confidence_note=r.get("confidence_note"),
            physical_observation=str(r.get("physical_observation")) if r.get("physical_observation") else None,
            observation_proves=r.get("observation_proves"),
            observation_cannot_prove=r.get("observation_cannot_prove"),
            source_ref=r.get("source"),
            evidence_json=jdump(r.get("evidence") or []),
            evidence_leads_json=jdump(r.get("evidence_leads") or []),
            legacy_id=str(r.get("legacy_id")) if r.get("legacy_id") is not None else None,
            legacy_refs_json=jdump(r.get("legacy_refs") or []),
            sensitive=0,
            sync_level=1, body_md=body_m, body_included=1 if body_m else 0,
            review_status="pending", reviewed_by=None, reviewed_at=None,
            v4_path=r.get("_src"), v4_anchor=r.get("_anchor"),
            v4_updated=str(r.get("updated")) if r.get("updated") else None,
            created_at=now, updated_at=now, deleted_at=None,
        )
        row = seal(row, volatile=("created_at", "updated_at", "deleted_at", "body_md"))
        sql_evt.append(add("lifeos_event", "event_id", row, "event", eid))

        for p in (r.get("people") or []):
            if isinstance(p, str) and p.strip():
                ep.append((eid, p.strip()))
        loc = r.get("location")
        if isinstance(loc, str) and re.match(r"PLC-\d{4}", loc.strip()):
            epl.append((eid, loc.strip()))

        # V4 的 contradictions 有 3 种形态，必须全部兼容，不能丢版本：
        #   A) previous_claim / current_claim / correction_source / note
        #   B) claim_a / claim_b / note
        #   C) 纯字符串
        for i, c in enumerate(r.get("contradictions") or [], 1):
            if isinstance(c, dict):
                prev = c.get("previous_claim", c.get("claim_a"))
                cur = c.get("current_claim", c.get("claim_b"))
                src = c.get("correction_source")
                note = c.get("note") or ""
                form = "A" if "previous_claim" in c else ("B" if "claim_a" in c else "?")
                # 未识别的键一律原样塞进 note，绝不静默丢弃
                unknown = {k: v for k, v in c.items()
                           if k not in ("previous_claim", "current_claim", "correction_source",
                                        "note", "claim_a", "claim_b")}
                if unknown:
                    note += " | 其他键: " + jdump(unknown)
            else:
                prev = cur = src = None
                note = str(c)
                form = "C"
            ck = "event:%s:%d" % (eid, i)
            crow = dict(
                conflict_key=ck, con_id=None, entity_type="event", entity_id=eid, seq=i,
                previous_claim=prev, current_claim=cur, correction_source=src,
                resolution_status="open",
                note=("V4 status=%s；form=%s；%s" % (r.get("status"), form, note)).strip(),
                v4_path=r.get("_src"),
                created_at=now, updated_at=now,
            )
            crow["content_hash"] = norm_hash(crow, volatile=("created_at", "updated_at"))
            sql_conf.append(add("lifeos_conflict", "conflict_key", crow, "conflict", ck))

    if sql_evt:
        for i in range(0, len(sql_evt), 45):
            batches.append(("B05_%02d_event" % (i // 45 + 5), sql_evt[i:i + 45]))
    if sql_conf:
        batches.append(("B08_conflict", sql_conf))

    # ---------------- 关系 ----------------
    plc_people = []
    for fm in load_dir_entities("10_地点与轨迹/地点档案", "PLC-"):
        if not fm.get("plc_id"):
            continue
        for p in (fm.get("people") or []):
            if isinstance(p, str) and p.strip():
                plc_people.append((fm["plc_id"], p.strip()))

    ep_set = {(e, p) for e, p in ep}
    sql_ep = []
    for e, p in sorted(ep_set):
        row = dict(event_id=e, per_id=p, origin="event_declared", role=None, confidence=None,
                   source_ref=None, created_at=now, updated_at=now)
        row = seal(row, volatile=("created_at", "updated_at"))
        sql_ep.append(add("lifeos_event_person", ["event_id", "per_id"], row,
                          "event_person", "%s|%s" % (e, p)))
    if sql_ep:
        batches.append(("B09_event_person", sql_ep))

    epl_set = {(e, p) for e, p in epl}
    sql_epl = []
    for e, p in sorted(epl_set):
        row = dict(event_id=e, plc_id=p, origin="event_declared", confidence=None, source_ref=None,
                   created_at=now, updated_at=now)
        row = seal(row, volatile=("created_at", "updated_at"))
        sql_epl.append(add("lifeos_event_place", ["event_id", "plc_id"], row,
                           "event_place", "%s|%s" % (e, p)))
    if sql_epl:
        batches.append(("B10_event_place", sql_epl))

    sql_pp = []
    for pl, p in sorted(set(plc_people)):
        row = dict(plc_id=pl, per_id=p, origin="place_declared", confidence=None,
                   created_at=now, updated_at=now)
        row = seal(row, volatile=("created_at", "updated_at"))
        sql_pp.append(add("lifeos_place_person", ["plc_id", "per_id"], row,
                          "place_person", "%s|%s" % (pl, p)))
    if sql_pp:
        batches.append(("B11_place_person", sql_pp))

    # ---------------- 文档 ----------------
    docs_allowed = allowed_keys.get("document", set())
    sql_doc = []
    for r in manifest:
        if r["entity_type"] != "document" or r["disposition"] not in ALLOWED:
            continue
        if r["record_key"] not in docs_allowed:
            continue
        path = r["v4_path"]
        full = os.path.join(V4_ROOT, path.replace("/", os.sep))
        text = io.open(full, encoding="utf-8", errors="replace", newline="").read()
        body = body_of(text)
        body_m, _ = mask_text(body)   # Phase 5：完整迁移，正文一律入库
        # D1 单条 SQL 有 ~100KB 上限；超大正文改为"先插入 NULL，再分块 UPDATE 拼接"
        CHUNK = 40000
        big_body = body_m if (body_m and len(body_m.encode("utf-8")) > CHUNK) else None
        if big_body:
            body_m = None
        title = None
        for line in text.splitlines():
            if line.startswith("# "):
                title = line[2:].strip()
                break
        row = dict(
            doc_id=r["record_key"], path=path, category="unknown", doc_type=None,
            title=title, adoption_status="fact",
            sensitive=1 if r.get("sensitive") else 0,
            sync_level=r["level"], bytes=r.get("bytes"), sha256=r.get("sha256"),
            body_md=body_m, body_included=1 if (body_m or big_body) else 0,
            review_status=("approved_full_migration" if r["disposition"] == "sync_full"
                           else ("approved_metadata_only" if "review_approved" in r.get("flags", [])
                                 else ("approved" if r["level"] <= 1 else "pending"))),
            reviewed_by=None, reviewed_at=None, review_note=None, exclusion_reason=None,
            entity_type=None, entity_id=None,
            v4_updated=None, created_at=now, updated_at=now, deleted_at=None,
        )
        row = mask_row(row)
        row["content_hash"] = r.get("sha256")
        sql_doc.append(add("lifeos_document", "doc_id", row, "document", r["record_key"]))
        if big_body:
            # 按"字符"切分，保证不切断多字节字符（按字节切再用 ignore 会丢字）
            parts, buf, size = [], [], 0
            for ch in big_body:
                n = len(ch.encode("utf-8"))
                if size + n > CHUNK and buf:
                    parts.append("".join(buf)); buf, size = [], 0
                buf.append(ch); size += n
            if buf:
                parts.append("".join(buf))
            for k, part in enumerate(parts):
                if k == 0:
                    # 第一条用赋值（而非拼接），保证重复执行幂等
                    sql_doc.append("UPDATE lifeos_document SET body_md = %s WHERE doc_id = %s;\n"
                                   % (q(part), q(row["doc_id"])))
                else:
                    sql_doc.append("UPDATE lifeos_document SET body_md = body_md || %s WHERE doc_id = %s;\n"
                                   % (q(part), q(row["doc_id"])))
    if sql_doc:
        for i in range(0, len(sql_doc), 60):
            batches.append(("B12_%02d_document" % (i // 60 + 12), sql_doc[i:i + 60]))

    # ---------------- 原话索引 ----------------
    raw = io.open(os.path.join(V4_ROOT, "我的原话Raw.md"), encoding="utf-8", errors="replace").read()
    sql_seg = []
    cur_date, line_no = None, 0
    date_seq = {}          # 全局按日期累计（Raw 里同一天可能出现多个 ## 段）
    for line in raw.splitlines():
        line_no += 1
        m = re.match(r"^## (\d{4}-\d{2}-\d{2})(.*)$", line)
        if m:
            cur_date = m.group(1)
            date_seq.setdefault(cur_date, 0)
            continue
        if line.startswith("### ") and cur_date:
            date_seq[cur_date] = date_seq.get(cur_date, 0) + 1
            seq = date_seq[cur_date]
            heading = line[4:].strip()
            sid = "SELF-%s-%03d" % (cur_date.replace("-", ""), seq)
            h, _ = mask_text(heading)
            row = dict(self_id=sid, raw_date=cur_date, segment_ordinal=seq,
                       heading=h, anchor_line=line_no, resolvable=0,
                       char_count=len(heading), content_hash=sha256(heading),
                       created_at=now, updated_at=now)
            sql_seg.append(add("lifeos_source_segment", "self_id", row, "source_segment", sid))
    if sql_seg:
        batches.append(("B14_source_segment", sql_seg))

    # ---------------- 未导入记录的同步条目（覆盖率与阻断原因留档） ----------------
    inserted_keys = {(it["entity_type"], it["entity_id"]) for it in items}
    ACTION_MAP = {
        "review": "needs_review",
        "conflict": "conflict_blocked",
        "parse_error": "blocked",
        "missing_id": "blocked",
        "missing_source": "blocked",
        "exclude": "excluded",
    }
    for r in manifest:
        key = r.get("record_key")
        if not key or (r["entity_type"], key) in inserted_keys:
            continue
        act = ACTION_MAP.get(r["disposition"])
        if not act:
            continue
        items.append(dict(
            item_id="%s:%s:%s" % (run_id, r["entity_type"], key),
            run_id=run_id, entity_type=r["entity_type"], entity_id=key,
            action=act, content_hash=None, prev_hash=None,
            detail=(r.get("reason") or "")[:200], created_at=now))

    # ---------------- 非 Markdown 原始文件：只建索引，不上传内容 ----------------
    sql_asset = []
    ASSET_EXT = {".pdf", ".jpg", ".jpeg", ".png", ".csv", ".json", ".jsonl",
                 ".xlsx", ".txt", ".py", ".zip"}
    for root, dirs, files in os.walk(V4_ROOT):
        rp = os.path.relpath(root, V4_ROOT).replace("\\", "/")
        if rp.startswith(".workbuddy-ai") or "历史归档" in rp:
            dirs[:] = []
            continue
        for fn in files:
            ext = os.path.splitext(fn)[1].lower()
            if ext == ".md" or ext not in ASSET_EXT:
                continue
            rel = (rp + "/" + fn) if rp != "." else fn
            full = os.path.join(root, fn)
            try:
                b = open(full, "rb").read()
            except Exception:
                continue
            did = "DOC-" + hashlib.sha1(rel.encode("utf-8")).hexdigest()[:12]
            row = dict(
                doc_id=did, path=rel, category="原始文件（未上传）",
                doc_type="asset:" + ext.lstrip("."), title=fn,
                adoption_status="local_only",
                sensitive=0, sync_level=3, bytes=len(b), sha256=hashlib.sha256(b).hexdigest(),
                body_md=None, body_included=0,
                review_status="local_only", reviewed_by=None, reviewed_at=None,
                review_note=None, exclusion_reason="原始二进制文件：仅建索引，内容留本地",
                entity_type="asset", entity_id=None, v4_updated=None,
                created_at=now, updated_at=now, deleted_at=None)
            row["content_hash"] = row["sha256"]
            sql_asset.append(add("lifeos_document", "doc_id", row, "asset", did))
    if sql_asset:
        for i in range(0, len(sql_asset), 60):
            batches.append(("B17_%02d_asset" % (i // 60 + 17), sql_asset[i:i + 60]))

    # ---------------- 运维日志 ----------------
    from collections import Counter as _C
    _acts = _C(it["action"] for it in items)
    stats = {
        "insert": _acts.get("insert", 0), "update": 0, "skip": 0,
        "needs_review": _acts.get("needs_review", 0),
        "conflict_blocked": _acts.get("conflict_blocked", 0),
        "blocked": _acts.get("blocked", 0),
        "excluded": _acts.get("excluded", 0),
        "v4_total": len(manifest),
    }
    run_row = dict(run_id=run_id, mode="full", started_at=now, finished_at=None,
                   status="running", stats_json=jdump(stats),
                   v4_snapshot_hash=sha256(jdump(sorted(
                       (r["record_key"], r.get("sha256") or "") for r in manifest))),
                   notes="snapshot=%s size=%d" % (os.path.basename(args.snapshot), snap_size))
    sql_ops = [upsert_sql("lifeos_sync_run", "run_id", run_row, hash_col=None)]
    for it in items:
        sql_ops.append(upsert_sql("lifeos_sync_item", "item_id", it))
    batches.append(("B15_sync_log", sql_ops))

    # ---------------- 输出 ----------------
    if not args.emit:
        print("[DRY] 未加 --emit，只统计不落盘。")
        for name, lines in batches:
            print("  %-22s %4d 条语句" % (name, len(lines)))
        return 0

    os.makedirs(args.out, exist_ok=True)
    written = []
    for name, lines in batches:
        idx = int(re.search(r"B(\d+)", name).group(1))
        if args.retry_batch and idx != args.retry_batch:
            continue
        fn = os.path.join(args.out, "%s.sql" % name)
        header = ("-- %s  run_id=%s  generated=%s\n"
                  "-- 只由 p41_import.py 生成；执行前必须确认快照：%s\n"
                  "-- 幂等：ON CONFLICT ... WHERE content_hash 变化才更新\n\n") % (
            name, run_id, now, os.path.basename(args.snapshot))
        io.open(fn, "w", encoding="utf-8", newline="").write(header + "\n".join(lines))
        written.append((name, len(lines), os.path.getsize(fn)))

    plan = dict(run_id=run_id, snapshot=args.snapshot, snapshot_bytes=snap_size,
                stats=stats, batches=[dict(name=n, statements=c, bytes=b) for n, c, b in written],
                generated_at=now)
    io.open(os.path.join(args.out, "import_plan.json"), "w", encoding="utf-8").write(
        json.dumps(plan, ensure_ascii=False, indent=2))

    print("=" * 60)
    print(" 生成完成（未执行任何 SQL）")
    print("=" * 60)
    print("run_id   :", run_id)
    print("快照     :", args.snapshot, "(%d bytes)" % snap_size)
    print("统计     :", json.dumps(stats, ensure_ascii=False))
    print()
    for n, c, b in written:
        print("  %-24s %4d 语句  %7.1f KB" % (n, c, b / 1024))
    print()
    print("输出目录 :", args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
