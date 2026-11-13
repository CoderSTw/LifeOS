#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 5 · 从 D1 重建 KV（AI 高频上下文）

原则（Phase 4 KV 设计）：
  * D1 是唯一事实源；KV 全部可由 D1 重新算出
  * 10 个 key，一次全量重建 = 10 次写
  * KV 里不出现凭证、不出现原文以外的加工结论

数据来源：生产 D1（通过 wrangler d1 execute --json 读取）+ 本地 V4 文本（用于画像类摘要，
已与 D1 逐字符校验一致）。

用法：
    python p5_kv_build.py --emit        # 只生成本地 JSON，不写 KV
    python p5_kv_build.py --push        # 生成并写入 KV
"""

import argparse
import io
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(BASE)
OUT = os.path.join(BASE, "output", "kv")
V4 = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"
BIN = os.path.join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js")
DB = "lifeos-mvp-db"
CFG = os.path.join(ROOT, "wrangler.production.jsonc")
KV_ID = "e2e555d63e894f40b7c45788b31158ff"


def d1(sql):
    env = dict(os.environ, WRANGLER_SEND_METRICS="false")
    p = subprocess.run(["node", BIN, "d1", "execute", DB, "--remote", "-c", CFG,
                        "--json", "--command=" + sql],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", env=env)
    out = p.stdout or ""
    i = out.find("[")
    if i < 0:
        raise RuntimeError("d1 输出无法解析: " + (out + p.stderr)[:300])
    data = json.loads(out[i:])
    return data[0].get("results", [])


def read_v4(path):
    full = os.path.join(V4, path.replace("/", os.sep))
    if not os.path.isfile(full):
        return ""
    return io.open(full, encoding="utf-8", errors="replace", newline="").read()


def strip_fm(t):
    m = re.match(r"\A---\s*\r?\n(.*?)\r?\n---\s*(\r?\n|$)", t, re.S)
    return t[m.end():] if m else t


def first_para(text, limit=400):
    body = strip_fm(text)
    lines = [l.strip() for l in body.splitlines()]
    buf = []
    for l in lines:
        if not l or l.startswith("#") or l.startswith(">") or l.startswith("|"):
            if buf:
                break
            continue
        buf.append(l)
        if sum(len(x) for x in buf) > limit:
            break
    return "".join(buf)[:limit]


def meta(key, gen, source_rows, src_max="", stale=False, conf="mixed"):
    return {
        "key": key, "generation": gen,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "as_of": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "source_tables": source_rows,
        "stale": stale, "confidence": conf,
        "notice": "本内容由 D1 派生，可随时重建；事实以 D1 为准。",
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--emit", action="store_true")
    ap.add_argument("--push", action="store_true")
    args = ap.parse_args()

    os.makedirs(OUT, exist_ok=True)
    gen = int(datetime.now(timezone.utc).timestamp())

    # ---------- 读 D1 ----------
    cov = {r["entity_type"]: r for r in d1("SELECT * FROM lifeos_coverage;")}
    cov_all = d1("SELECT * FROM lifeos_coverage_all;")[0]
    persons = d1("SELECT per_id, canonical_name, relation, relation_group, sensitive, status "
                 "FROM lifeos_person ORDER BY per_id;")
    events = d1("SELECT event_id, title, date, date_precision, life_stage, category, status, "
                "source_ref, v4_path FROM lifeos_event ORDER BY date DESC;")
    places = d1("SELECT plc_id, name, place_type, period, location FROM lifeos_place ORDER BY plc_id;")
    rel = d1("SELECT per_id, COUNT(*) AS n FROM lifeos_event_person GROUP BY per_id "
             "ORDER BY n DESC LIMIT 20;")
    reln = {r["per_id"]: r["n"] for r in rel}
    open_conf = d1("SELECT COUNT(*) AS n FROM lifeos_conflict WHERE resolution_status='open';")[0]["n"]

    # ---------- 1) index:people ----------
    idx_people = [{"per_id": p["per_id"], "name": p["canonical_name"],
                   "relation": p["relation"], "events": reln.get(p["per_id"], 0)}
                  for p in persons]

    # ---------- 2) index:events ----------
    by_year = {}
    for e in events:
        y = (e["date"] or "")[:4] or (e["life_stage"] or "UNK")
        by_year.setdefault(y, []).append(
            {"event_id": e["event_id"], "title": e["title"], "date": e["date"],
             "precision": e["date_precision"], "category": e["category"], "status": e["status"]})
    idx_events = dict(sorted(by_year.items(), reverse=True))

    # ---------- 3) index:places ----------
    idx_places = [{"plc_id": p["plc_id"], "name": p["name"],
                   "type": p["place_type"], "period": p["period"]} for p in places]

    # ---------- 4) people:important ----------
    top = sorted(persons, key=lambda p: -(reln.get(p["per_id"], 0)))[:15]
    people_important = [
        {"per_id": p["per_id"], "name": p["canonical_name"], "relation": p["relation"],
         "event_links": reln.get(p["per_id"], 0)}
        for p in top]

    # ---------- 5) timeline:recent ----------
    recent = [e for e in events if (e["date"] or "") >= "2024-01-01"][:80]
    timeline_recent = [
        {"date": e["date"], "precision": e["date_precision"], "title": e["title"],
         "category": e["category"], "event_id": e["event_id"], "status": e["status"]}
        for e in recent]

    # ---------- 6) profile:core ----------
    who = read_v4("09_自我认识/我是谁.md")
    dims = []
    for p, label in [("09_自我认识/性格与人格/性格与人格.md", "性格与人格"),
                     ("09_自我认识/决策与价值观/决策与价值观.md", "决策与价值观"),
                     ("09_自我认识/关系模式/关系模式.md", "关系模式"),
                     ("09_自我认识/情绪与心理模式/情绪与心理模式.md", "情绪与心理"),
                     ("09_自我认识/兴趣与偏好/兴趣与偏好.md", "兴趣与偏好")]:
        dims.append({"dimension": label, "summary": first_para(read_v4(p), 500)})
    profile_core = {
        "one_line": first_para(who, 600),
        "dimensions": dims,
        "person_total": cov["person"]["v4_total"],
        "event_total": cov["event"]["v4_total"],
    }

    # ---------- 7) profile:current ----------
    cur_work = first_para(read_v4("05_工作与项目/工作与项目总览.md"), 400)
    cur_health = first_para(read_v4("03_健康与运动/身体状况总览.md"), 300)
    profile_current = {
        "as_of": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "work": cur_work, "health_summary": cur_health,
        "recent_events": timeline_recent[:10],
    }

    # ---------- 8) projects:active ----------
    proj = read_v4("05_工作与项目/工作与项目总览.md")
    projects = {"note": "由 05_工作与项目 提取；V4 未把项目建模为实体，故为文本摘要",
                "summary": first_para(proj, 600), "confidence": "F"}

    # ---------- 9) ai:context ----------
    ai_context = {
        "identity": profile_core["one_line"],
        "now": {"work": cur_work[:300], "as_of": profile_current["as_of"]},
        "recent": timeline_recent[:12],
        "key_people": people_important[:8],
        "coverage": {k: {"v4_total": v["v4_total"], "synced": v["synced"],
                         "coverage_pct": v["coverage_pct"]} for k, v in cov.items()},
        "data_integrity_rules": [
            "D1 是唯一事实源；KV 只是缓存，可随时重建。",
            "查询任何实体前先看 lifeos_coverage，云端条数少于 V4 时不得当作全集。",
            "open_conflicts > 0 的事实存在多个版本，不得自行裁定。",
            f"当前未解决冲突 {open_conf} 条。",
            "排除对象（action='excluded'）是规则排除，不等于档案中不存在。",
        ],
    }

    # ---------- 10) meta:kv ----------
    keys = {
        "profile:core": profile_core,
        "profile:current": profile_current,
        "timeline:recent": timeline_recent,
        "people:important": people_important,
        "projects:active": projects,
        "ai:context": ai_context,
        "index:people": idx_people,
        "index:events": idx_events,
        "index:places": idx_places,
    }
    payload = {}
    for k, v in keys.items():
        payload[k] = {"_meta": meta(k, gen, ["lifeos_person", "lifeos_event", "lifeos_document"]), "data": v}
    payload["meta:kv"] = {
        "_meta": meta("meta:kv", gen, ["lifeos_sync_run"]),
        "data": {"generation": gen,
                 "keys": {k: {"bytes": len(json.dumps(v, ensure_ascii=False).encode()),
                              "items": (len(v["data"]) if isinstance(v["data"], (list, dict)) else 1)}
                          for k, v in payload.items()},
                 "coverage_all": cov_all},
    }

    total = 0
    for k, v in payload.items():
        s = json.dumps(v, ensure_ascii=False)
        total += len(s.encode())
        fn = os.path.join(OUT, k.replace(":", "_") + ".json")
        io.open(fn, "w", encoding="utf-8").write(s)
        print(f"  {k:20s} {len(s.encode())/1024:7.1f} KB")

    print(f"\n合计 {total/1024:.1f} KB / {len(payload)} 个 key")
    print(f"输出目录: {OUT}")

    if args.push:
        ok = 0
        for k in payload:
            fn = os.path.join(OUT, k.replace(":", "_") + ".json")
            env = dict(os.environ, WRANGLER_SEND_METRICS="false")
            p = subprocess.run(["node", BIN, "kv", "key", "put", k, "--path", fn,
                                "--namespace-id", KV_ID, "--remote"],
                               capture_output=True, text=True, encoding="utf-8",
                               errors="replace", env=env)
            if p.returncode == 0:
                ok += 1
            else:
                print(f"  FAIL {k}: {(p.stderr or p.stdout)[:200]}")
        print(f"\nKV 写入: {ok}/{len(payload)}")


if __name__ == "__main__":
    main()
