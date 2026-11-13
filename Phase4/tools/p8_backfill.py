#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
第三步补齐：系统档案接入 + 分类修正 + 版本基线

只读本地 V4，写入生产 D1（只 INSERT 缺失行 / UPDATE 分类列，不动正文）。
"""
import hashlib
import io
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from d1q import q  # noqa: E402

V4 = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "Phase4", "sql8")
os.makedirs(OUT, exist_ok=True)

FM = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(\r?\n|$)", re.S)

CATEGORY = [
    ("01_人生时间线", "人生时间线"),
    ("02_人物与关系", "人物与关系"),
    ("03_健康与运动", "健康"),
    ("04_财务与资产", "财务"),
    ("05_工作与项目", "工作"),
    ("06_成长与生活", "成长与生活"),
    ("07_数字生活", "数字生活"),
    ("08_照片与回忆", "照片与回忆"),
    ("09_自我认识", "自我认识"),
    ("10_地点与轨迹", "地点与轨迹"),
    ("90_待整理", "待整理"),
    ("98_原始数据", "证据与索引"),
    ("99_系统与AI", "系统档案"),
    ("00_随手记录收件箱", "随手记录"),
    ("我的原话Raw.md", "原话与回忆录"),
    ("我的回忆录Clean.md", "原话与回忆录"),
    ("00_首页.md", "根文档"),
]


def cat_of(path):
    for pfx, c in CATEGORY:
        if path == pfx or path.startswith(pfx + "/"):
            return c
    return "其他"


def q_(v):
    if v is None:
        return "NULL"
    return "'" + str(v).replace("'", "''") + "'"


def read_md(rel):
    full = os.path.join(V4, rel.replace("/", os.sep))
    t = io.open(full, encoding="utf-8", errors="replace", newline="").read()
    m = FM.match(t)
    body = t[m.end():] if m else t
    return t, body


def doc_id(path):
    return "DOC-" + hashlib.sha1(path.encode("utf-8")).hexdigest()[:12]


def chunk_sql(prefix, doc, body, now):
    """正文过大时分块 UPDATE，避免单条 SQL 超限"""
    out = []
    CH = 40000
    if not body:
        return out
    b = body.encode("utf-8")
    if len(b) <= CH:
        out.append("UPDATE lifeos_document SET body_md = %s WHERE doc_id = %s;\n" % (q_(body), q_(doc)))
        return out
    parts, buf, size = [], [], 0
    for ch in body:
        n = len(ch.encode("utf-8"))
        if size + n > CH and buf:
            parts.append("".join(buf)); buf, size = [], 0
        buf.append(ch); size += n
    if buf:
        parts.append("".join(buf))
    for i, p in enumerate(parts):
        if i == 0:
            out.append("UPDATE lifeos_document SET body_md = %s WHERE doc_id = %s;\n" % (q_(p), q_(doc)))
        else:
            out.append("UPDATE lifeos_document SET body_md = body_md || %s WHERE doc_id = %s;\n" % (q_(p), q_(doc)))
    return out


def main():
    now = "2026-10-31T13:50:00.000Z"
    task_id = "TASK-20261031T135000Z-P8A"

    existing = {r["path"]: r for r in q("SELECT doc_id, path, body_included, doc_kind FROM lifeos_document WHERE entity_type IS NULL OR entity_type<>'asset'")}

    # ---------- 1) 找出本地有、云端无的 md ----------
    local = []
    for root, dirs, files in os.walk(V4):
        rp = os.path.relpath(root, V4).replace("\\", "/")
        if rp.startswith(".workbuddy-ai") or "历史归档" in rp:
            dirs[:] = []
            continue
        for fn in files:
            if fn.lower().endswith(".md"):
                local.append((rp + "/" + fn) if rp != "." else fn)
    local.sort()

    ENTITY_PREFIX = ("02_人物与关系/档案/PER-", "10_地点与轨迹/地点档案/PLC-",
                     "01_人生时间线/重要事件/EVT-", "98_原始数据/EVD-")
    missing = [p for p in local if p not in existing and not p.startswith(ENTITY_PREFIX)]

    print(f"本地 md {len(local)} | 云端文档 {len(existing)} | 待补 {len(missing)}")

    sql_new = []
    for path in missing:
        text, body = read_md(path)
        did = doc_id(path)
        title = None
        for line in text.splitlines():
            if line.startswith("# "):
                title = line[2:].strip()
                break
        h = hashlib.sha256(body.encode("utf-8")).hexdigest()
        kind = "system" if path.startswith("99_系统与AI") else "human"
        cat = cat_of(path)
        small = body if len(body.encode("utf-8")) <= 40000 else None
        sql_new.append(
            "INSERT INTO lifeos_document (doc_id, path, category, doc_type, title, adoption_status, "
            "sensitive, sync_level, bytes, sha256, body_md, body_included, review_status, "
            "entity_type, created_at, updated_at, content_hash, doc_kind, storage_location, "
            "is_external, parsed, current_version, source_kind) VALUES "
            "(%s,%s,%s,%s,%s,'fact',0,1,%d,%s,%s,%d,'approved',NULL,%s,%s,%s,%s,'cloud_d1',0,1,1,'local_v4');\n"
            % (q_(did), q_(path), q_(cat), q_(kind), q_(title or path.split("/")[-1]),
               len(body.encode("utf-8")), q_(h), q_(small), 1 if body else 0,
               q_(now), q_(now), q_(h), q_(kind))
        )
        for s in chunk_sql("", did, body, now):
            sql_new.append(s)
        # 版本 1
        sql_new.append(
            "INSERT OR IGNORE INTO lifeos_document_version (version_id, doc_id, version, path, title, "
            "body_md, sha256, bytes, change_type, change_reason, changed_by, task_id, created_at) VALUES "
            "(%s,%s,1,%s,%s,%s,%s,%d,'create','初始接入',%s,%s,%s);\n"
            % (q_(did + ":v1"), q_(did), q_(path), q_(title), q_(body), q_(h),
               len(body.encode("utf-8")), q_("backfill-script"), q_(task_id), q_(now))
        )

    # ---------- 2) 修正已有文档的 category / doc_kind ----------
    sql_fix = []
    for path, r in existing.items():
        cat = cat_of(path)
        kind = "system" if path.startswith("99_系统与AI") else "human"
        sql_fix.append("UPDATE lifeos_document SET category=%s, doc_kind=%s WHERE doc_id=%s;\n"
                       % (q_(cat), q_(kind), q_(r["doc_id"])))

    # ---------- 3) 资产行标记为外部存储 ----------
    sql_fix.append("UPDATE lifeos_document SET storage_location='local_only', is_external=1, "
                   "doc_kind='asset', parsed=0 WHERE entity_type='asset';\n")

    # ---------- 4) 已有正文的文档补版本 1（没有版本行时） ----------
    rows = q("SELECT d.doc_id, d.path, d.title, d.sha256, d.bytes, d.body_included, "
             "v.version FROM lifeos_document d LEFT JOIN lifeos_document_version v "
             "ON v.doc_id=d.doc_id AND v.version=1 WHERE d.entity_type IS NULL AND v.version_id IS NULL")
    sql_ver = []
    for r in rows:
        # 正文从本地同名文件读取（已逐字符校验与 D1 一致），避免逐条回查大字段
        try:
            _, b = read_md(r["path"])
        except Exception:
            b = None
        vid = r["doc_id"] + ":v1"
        small = b if (b and len(b.encode("utf-8")) <= 40000) else None
        sql_ver.append(
            "INSERT OR IGNORE INTO lifeos_document_version (version_id, doc_id, version, path, title, "
            "body_md, sha256, bytes, change_type, change_reason, changed_by, task_id, created_at) VALUES "
            "(%s,%s,1,%s,%s,%s,%s,%d,'create','初始接入',%s,%s,%s);\n"
            % (q_(vid), q_(r["doc_id"]), q_(r["path"]), q_(r["title"]),
               q_(small), q_(r["sha256"]), r["bytes"] or 0, q_("backfill-script"), q_(task_id), q_(now))
        )
        if small is None and b:
            CH = 40000
            parts, buf, size = [], [], 0
            for ch in b:
                n = len(ch.encode("utf-8"))
                if size + n > CH and buf:
                    parts.append("".join(buf)); buf, size = [], 0
                buf.append(ch); size += n
            if buf:
                parts.append("".join(buf))
            for i, part in enumerate(parts):
                if i == 0:
                    sql_ver.append("UPDATE lifeos_document_version SET body_md = %s WHERE version_id = %s;\n"
                                   % (q_(part), q_(vid)))
                else:
                    sql_ver.append("UPDATE lifeos_document_version SET body_md = body_md || %s WHERE version_id = %s;\n"
                                   % (q_(part), q_(vid)))

    # ---------- 写出 SQL ----------
    def write(name, stmts, limit=700_000):
        if not stmts:
            return 0
        buf, idx, cur = [], 1, 0
        for st in stmts:
            n = len(st.encode("utf-8"))
            if cur + n > limit and buf:
                io.open(os.path.join(OUT, "%s_%02d.sql" % (name, idx)), "w",
                        encoding="utf-8", newline="").write("".join(buf))
                buf, cur, idx = [], 0, idx + 1
            buf.append(st); cur += n
        if buf:
            io.open(os.path.join(OUT, "%s_%02d.sql" % (name, idx)), "w",
                    encoding="utf-8", newline="").write("".join(buf))
        return len(stmts)

    n1 = write("S01_system_docs", sql_new)
    n2 = write("S02_fix_category", sql_fix)
    n3 = write("S03_versions", sql_ver)

    print(f"系统档案新增: {len(missing)} 份 → {n1} 条语句")
    print(f"分类修正: {len(sql_fix)-1} 条 + 资产标记 1 条")
    print(f"版本基线: {len(sql_ver)} 条")
    print(f"输出: {OUT}")


if __name__ == "__main__":
    main()
