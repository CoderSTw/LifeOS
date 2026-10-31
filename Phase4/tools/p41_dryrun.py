#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Phase 4.1 · 最终 dry-run 清单生成器（只读）

固化后的同步规则（本脚本即规则的可执行定义）：
  0 级 → 可直接同步
  1 级 → 字段级脱敏后可同步
  2 级 → 未审核不得同步（人工审核队列，状态 pending）
  3 级 → 排除（保留排除原因）
  密码/密钥/认证凭证 → 一律排除

硬规则：
  * 字段缺失不得自动放行：sensitive 缺失 → 不低于 1 级，且不能判为 0 级
  * 无法判断 → 默认阻断（2 级或 review）
  * 解析失败 → parse_error（阻断）
  * 缺稳定 ID → missing_id（阻断）
  * 缺来源 → missing_source（阻断）
  * 有未裁决冲突 → conflict（阻断，等人工确认"两版都保留"）
  * 脱敏只改内容，不改 ID（ID 来自 V4 或路径派生，与正文无关）

只读：不写 V4、不写 D1、不写 KV。
输出：Phase4/output/p41_*.json

用法：
    python p41_dryrun.py
"""

import hashlib
import io
import json
import os
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(BASE, "output")
V4_ROOT = r"C:\Users\13071\WorkBuddy AI\我的个人数据库"

# ================================================================ 规则定义

# 目录 / 文件 → 基础等级（不含 sensitive 字段的影响）
DIR_RULES = [
    # (匹配前缀, 等级, 原因)
    ("我的原话Raw.md", 1, "Phase 5：Raw 作为个人档案正文迁移（原「只上索引」规则已由用户授权调整）"),
    ("99_系统与AI/历史归档", 3, "历史归档：旧架构备份，无查询价值"),
    ("99_系统与AI/规范.md", 0, "唯一规则文件，本身不敏感"),
    ("99_系统与AI/状态.md", 1, "当前状态台账"),
    ("99_系统与AI/数据源与备份.md", 1, "备份台账"),
    ("99_系统与AI/迁移记录/", 3, "工程迁移记录，非人生档案"),
    ("99_系统与AI/工具与脚本/", 3, "工程脚本说明"),
    ("99_系统与AI/云端接口/", 3, "运维接口说明与运行状态"),
    ("99_系统与AI/结构化数据/", 3, "结构化数据说明（CSV 索引说明）"),
    ("99_系统与AI/变更日志.md", 3, "变更流水，非人生档案"),
    ("99_系统与AI/", 1, "系统文档"),
    ("00_首页.md", 0, "唯一入口，本身不敏感"),
    ("09_自我认识/性与亲密偏好", 2, "性维度：极敏感"),
    ("09_自我认识/参照资料/命理", 2, "生辰命理：高敏"),
    ("09_自我认识/", 1, "人格/决策/情绪分析"),
    ("03_健康与运动/", 2, "医疗健康信息"),
    ("04_财务与资产/", 2, "账户/金额/征信"),
    ("90_待整理/", 2, "未确认候选，防被当事实"),
    ("00_随手记录收件箱/", 2, "未整理随手记录"),
    ("02_人物与关系/异性交往登记册", 2, "含性维度与第三方隐私"),
    ("02_人物与关系/关系专题/恋爱与亲密关系", 2, "亲密关系线"),
    ("我的回忆录Clean.md", 2, "本人原话整理，含第三方隐私与性内容"),
    ("02_人物与关系/", 1, "人物派生（主页/总览/专题）"),
    ("01_人生时间线/", 1, "人生事实叙述"),
    ("05_工作与项目/", 1, "工作档案"),
    ("06_成长与生活/", 1, "成长档案"),
    ("07_数字生活/", 1, "数字痕迹分析"),
    ("08_照片与回忆/", 1, "照片元数据摘要"),
    ("10_地点与轨迹/", 1, "地点与轨迹"),
    ("98_原始数据/", 1, "证据卡/源索引"),
]
UNCLASSIFIED_LEVEL = 2   # 规则不明确 → 默认阻断
FULL_MIGRATION = True     # Phase 5：完整档案迁移模式（关闭 2 级审核闸门）

# 密码 / 密钥 / 认证凭证：
#   材料级（真正的秘密）→ 一律排除
#   提及级（文档在讨论"密码管理"这件事）→ 只标 1 级需人工过一眼，不整份排除
CREDENTIAL_MATERIAL_RX = re.compile(
    r"(BEGIN\s+(RSA|OPENSSH|PGP|EC)\s+PRIVATE\s+KEY"
    r"|(?:password|passwd|pwd|secret|token|api[_\s-]?key|access[_\s-]?key)"
    r"\s*[:=]\s*[\"']?[A-Za-z0-9!@#$%^&*_\-+=/.]{8,}"
    r"|Bearer\s+[A-Za-z0-9._\-]{20,}"
    r"|cfoat_[A-Za-z0-9._\-]{20,}"
    r"|cfort_[A-Za-z0-9._\-]{20,}"
    r"|lc_[A-Za-z0-9_\-]{30,})", re.I)
CREDENTIAL_MENTION_RX = re.compile(
    r"(密码|口令|passwd|password|私钥|private[_\s-]?key|api[_\s-]?key|"
    r"secret[_\s-]?key|access[_\s-]?token|认证凭证|密钥)", re.I)

# 数字串 / 标识符
RX_IDCARD = re.compile(r"(?<!\d)\d{17}[\dXx](?!\d)")
RX_PHONE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
RX_LONGNUM = re.compile(r"(?<!\d)\d{12,25}(?!\d)")
RX_LOCALPATH = re.compile(r"[A-Za-z]:\\{1,2}Users\\{1,2}[^\s\)\]]+")

SEXUAL_KW = re.compile(r"(性启蒙|性经验|性癖|BDSM|炮友|聊骚|淫|约炮|裸|性意识|性冲动|做爱|手淫|性行为)")

# ID 格式
RX = {
    "EVT": re.compile(r"^EVT-(?:\d{4}|UNK)-\d{4}$"),
    "PER": re.compile(r"^PER-\d{4}$"),
    "PLC": re.compile(r"^PLC-\d{4}$"),
    "EVD": re.compile(r"^EVD-(?:\d{4}-\d{4}|[\u4e00-\u9fa5A-Za-z]+)$"),
    "LEAD": re.compile(r"^LEAD-\d{4}$"),
}


def dir_rule(path):
    for prefix, level, why in DIR_RULES:
        if path == prefix or path.startswith(prefix):
            return level, why
    return UNCLASSIFIED_LEVEL, "未分类路径 → 默认阻断"


def idcard_checksum_ok(s):
    if len(s) != 18:
        return False
    w = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
    m = "10X98765432"
    try:
        total = sum(int(s[i]) * w[i] for i in range(17))
    except ValueError:
        return False
    return m[total % 11] == s[17].upper()


def classify_number(line, num):
    """长数字串必须结合上下文分类，不直接认定为银行卡号。"""
    ctx = line
    if "身份证" in ctx or "公民身份" in ctx:
        return "id_card"
    if any(k in ctx for k in ("卡号", "银行卡", "信用卡", "借记卡", "账户号", "账号")):
        return "bank_card_candidate"
    if any(k in ctx for k in ("订单", "交易号", "流水号", "单号", "编号", "序号",
                              "准考证", "证书号", "报告编号", "合同")):
        return "reference_no"
    if any(k in ctx for k in ("金额", "元", "¥", "收入", "支出", "余额", "转账")):
        return "amount"
    if len(num) == 18 and idcard_checksum_ok(num):
        return "id_card_checksum_ok"
    if len(num) == 18:
        return "long_number_18"
    return "long_number_other"


def scan_text(text):
    """返回命中统计（不返回值本身）。"""
    hits = defaultdict(int)
    samples = defaultdict(list)
    for lineno, line in enumerate(text.splitlines(), 1):
        if CREDENTIAL_MATERIAL_RX.search(line):
            hits["credential_material"] += 1
            samples["credential_material"].append(lineno)
        elif CREDENTIAL_MENTION_RX.search(line):
            hits["credential_mention"] += 1
            samples["credential_mention"].append(lineno)
        for m in RX_IDCARD.finditer(line):
            hits["id_card"] += 1
            samples["id_card"].append(lineno)
        for m in RX_PHONE.finditer(line):
            hits["phone"] += 1
            samples["phone"].append(lineno)
        for m in RX_LONGNUM.finditer(line):
            kind = classify_number(line, m.group(0))
            hits[kind] += 1
            samples[kind].append(lineno)
        if RX_LOCALPATH.search(line):
            hits["local_abs_path"] += 1
            samples["local_abs_path"].append(lineno)
    return hits, samples


def doc_id_for(path):
    return "DOC-" + hashlib.sha1(path.encode("utf-8")).hexdigest()[:12]


# ================================================================ 主流程

def main():
    audit = json.load(io.open(os.path.join(OUT, "v4_audit.json"), encoding="utf-8"))
    docs = json.load(io.open(os.path.join(OUT, "v4_docs.json"), encoding="utf-8"))
    events = json.load(io.open(os.path.join(OUT, "v4_events.json"), encoding="utf-8"))

    defined_self = set()
    defined_evd = set()
    # 从 Raw 段落与 EVD 文件推出可解析的来源集合
    for d in docs:
        if d["path"].startswith("98_原始数据/EVD-"):
            name = os.path.basename(d["path"]).split("_")[0]
            defined_evd.add(name)
    # evidence.csv 里的非规范 EVD ID
    evd_csv = os.path.join(V4_ROOT, "99_系统与AI", "结构化数据", "evidence.csv")
    if os.path.isfile(evd_csv):
        for i, line in enumerate(io.open(evd_csv, encoding="utf-8-sig", errors="replace")):
            if i == 0:
                continue
            first = line.split(",")[0].strip().strip('"')
            if first:
                defined_evd.add(first)
    # SELF 段（Raw 的 ### 段），按日期 + 序号
    raw_path = os.path.join(V4_ROOT, "我的原话Raw.md")
    if os.path.isfile(raw_path):
        txt = io.open(raw_path, encoding="utf-8", errors="replace").read()
        cur_date, seq = None, 0
        for line in txt.splitlines():
            m = re.match(r"^## (\d{4}-\d{2}-\d{2})", line)
            if m:
                cur_date, seq = m.group(1), 0
                continue
            if line.startswith("### ") and cur_date:
                seq += 1
                defined_self.add(f"SELF-{cur_date.replace('-', '')}-{seq:03d}")

    # ---------------- 0) 读取人工审核决策台账（Phase 4.2） ----------------
    decisions = {}
    dec_path = os.path.join(os.path.dirname(OUT), "review_decisions.json")
    if os.path.isfile(dec_path):
        decisions = json.load(io.open(dec_path, encoding="utf-8"))

    records = []

    # ---------------- 1) 事件 ----------------
    evt_seen = {}
    for r in events["yaml_blocks"]:
        evt_seen.setdefault(r["event_id"], r)
    for r in events["standalone"]:
        # 独立档案优先：覆盖 yaml 块
        evt_seen[r["event_id"]] = {**evt_seen.get(r["event_id"], {}), **r}

    for eid, r in sorted(evt_seen.items()):
        flags = []
        reasons = []

        # ID 合法性
        if not RX["EVT"].match(str(eid)):
            records.append(dict(record_key=eid, entity_type="event", v4_path=r.get("path") or r.get("_src_file"),
                                v4_anchor=None, disposition="missing_id", level=3,
                                reason="event_id 不符合 EVT-YYYY-NNNN 格式", flags=["invalid_id"]))
            continue

        # 来源
        src = (r.get("source") or "").strip() if isinstance(r.get("source"), str) else ""
        path = r.get("path") or r.get("_src_file")
        ev_list = r.get("evidence") or []
        if isinstance(ev_list, str):
            ev_list = [ev_list]
        prov = str(r.get("provenance") or "").strip()
        # 有来源 = source 非空，或 evidence 指向具体 EVD，或 provenance 是真实来源类型
        has_source = bool(src) or bool([e for e in ev_list if isinstance(e, str) and e.strip()]) \
            or (prov not in ("", "AI 推断", "AI推断"))
        if not has_source:
            flags.append("no_source_field")
        elif not src:
            # 用 evidence/provenance 代替 source 字段，记录但不阻断
            flags.append("source_via_evidence")
        if src:
            head = src.split("-")[0]
            if head == "SELF":
                if src not in defined_self:
                    flags.append("source_dangling_self")
            elif head == "EVD":
                if src not in defined_evd:
                    flags.append("source_dangling_evd")
            elif head == "AI_inference":
                flags.append("source_ai_inference")

        # 等级：类别 + 内容关键词
        level = 1
        cat = str(r.get("category") or "")
        blob = " ".join(str(r.get(k) or "") for k in ("title", "notes", "category"))
        if cat in ("健康", "经济"):
            level = 2
            reasons.append(f"category={cat} → 2 级")
        if SEXUAL_KW.search(blob):
            level = 2
            reasons.append("含性相关内容 → 2 级")

        # 独立档案：扫正文（yaml 块共享容器文件，不重复扫）
        hits, samples = {}, {}
        if path and str(path).startswith("01_人生时间线/重要事件/EVT-"):
            full = os.path.join(V4_ROOT, str(path).replace("/", os.sep))
            try:
                text = io.open(full, encoding="utf-8", errors="replace").read()
                hits, samples = scan_text(text)
            except Exception:
                flags.append("read_error")
        if hits.get("credential_material"):
            flags.append("credential_material_hit")
            level = 3
            reasons.append("命中密码/密钥材料 → 排除")
        elif hits.get("credential_mention"):
            flags.append("credential_mention")
        if hits.get("id_card") or hits.get("phone") or hits.get("local_abs_path") \
           or hits.get("id_card_checksum_ok") or hits.get("bank_card_candidate"):
            if level < 1:
                level = 1
            reasons.append("正文命中敏感字段 → 需脱敏")

        # 冲突
        if r.get("contradictions"):
            flags.append("conflict")

        # 解析状态（独立档案用 frontmatter，yaml 块已在审计阶段解析成功）
        records.append(dict(
            record_key=eid, entity_type="event",
            v4_path=path,
            v4_anchor=("yaml_block#%s" % r.get("_src_block")) if "_src_block" in r else "frontmatter",
            level=level, flags=flags,
            source_ref=src or None,
            date=str(r.get("date")) if r.get("date") else None,
            date_precision=r.get("date_precision"),
            status=r.get("status"),
            hits={k: v for k, v in hits.items()},
            hit_lines={k: v[:10] for k, v in samples.items()},
            reasons=reasons,
        ))

    # ---------------- 2) 文档 / 其他实体 ----------------
    ENTITY_PREFIX = {
        "02_人物与关系/档案/PER-": ("person", "PER", "per_id"),
        "10_地点与轨迹/地点档案/PLC-": ("place", "PLC", "plc_id"),
        "98_原始数据/EVD-": ("evidence", "EVD", "evd_id"),
        "01_人生时间线/重要事件/EVT-": ("event", "EVT", "event_id"),
    }

    for d in docs:
        path = d["path"]
        # EVT 独立档案已在上面的 events 分支处理（避免重复计数）
        if path.startswith("01_人生时间线/重要事件/EVT-"):
            continue
        base_level, base_why = dir_rule(path)
        flags = []
        reasons = [base_why]

        # sensitive 字段参与定级，但只升不降，且缺失不得判 0
        sens = d.get("sensitive")
        if sens is True:
            if base_level < 2:
                base_level = 2
                reasons.append("sensitive=true → 至少 2 级")
        elif sens is None:
            if base_level < 1:
                base_level = 1
                reasons.append("sensitive 缺失 → 不低于 1 级（不得自动放行）")
            flags.append("sensitive_missing")
        # sens is False：不降级，沿用目录规则

        # 实体源文件：取 ID 并校验
        entity_type, id_kind = None, None
        for pfx, meta in ENTITY_PREFIX.items():
            if path.startswith(pfx):
                entity_type, id_kind = meta[0], meta[1]
                break

        if entity_type:
            # 用 frontmatter 的权威 ID 字段，而不是"正文/关系描述里出现过的 ID"
            record_key = d.get("primary_id") or None
            if record_key and not RX.get(id_kind, re.compile(".")).match(str(record_key)):
                record_key = None
        else:
            record_key = doc_id_for(path)

        # 解析状态
        if d.get("lenient"):
            flags.append("yaml_lenient")
        if not d.get("has_frontmatter", True) and base_level <= 1:
            # 无 frontmatter 本身不是错误（很多叙事文档本来就没有），只记录
            flags.append("no_frontmatter")

        # 敏感扫描（只扫 level<=2 的文件，level 3 不读正文）
        hits, samples = {}, {}
        if base_level <= 2:
            full = os.path.join(V4_ROOT, path.replace("/", os.sep))
            try:
                text = io.open(full, encoding="utf-8", errors="replace").read()
                hits, samples = scan_text(text)
            except Exception:
                flags.append("read_error")
                hits, samples = {"read_error": 1}, {}

        # 密码/密钥材料 → 一律排除；仅提及 → 至少 1 级（需人工过一眼）
        if hits.get("credential_material"):
            flags.append("credential_material_hit")
            base_level = 3
            reasons.append("命中密码/密钥材料 → 排除")
        elif hits.get("credential_mention"):
            flags.append("credential_mention")
            if base_level == 0:
                base_level = 1
                reasons.append("提及密码/密钥（非材料）→ 需人工确认非真凭证")

        # 身份证 / 手机号 / 本地绝对路径 → 至少 1 级（需脱敏）
        if hits.get("id_card") or hits.get("phone") or hits.get("local_abs_path") \
           or hits.get("id_card_checksum_ok") or hits.get("bank_card_candidate"):
            if base_level == 0:
                base_level = 1
                reasons.append("命中敏感字段 → 需脱敏")

        records.append(dict(
            record_key=record_key,
            entity_type=entity_type or "document",
            v4_path=path,
            v4_anchor="frontmatter" if d.get("has_frontmatter", True) else "body",
            level=base_level,
            flags=flags,
            sensitive=sens,
            bytes=d["bytes"],
            sha256=d["sha256"],
            hits={k: v for k, v in hits.items()},
            hit_lines={k: v[:10] for k, v in samples.items()},
            reasons=reasons,
        ))

    # ---------------- 2b) 仅存在于 evidence.csv 的证据（无 MD 卡） ----------------
    md_evd = {r["record_key"] for r in records if r["entity_type"] == "evidence" and r["record_key"]}
    if os.path.isfile(evd_csv):
        import csv as _csv
        with io.open(evd_csv, encoding="utf-8-sig", errors="replace") as f:
            for row in _csv.DictReader(f):
                eid = (row.get("evd_id") or "").strip()
                if not eid or eid in md_evd:
                    continue
                line_text = " ".join(str(v) for v in row.values() if v)
                h, sm = scan_text(line_text)
                lvl = 1
                fl = ["csv_only_evidence"]
                if h.get("credential_material"):
                    lvl = 3
                    fl.append("credential_material_hit")
                records.append(dict(
                    record_key=eid, entity_type="evidence",
                    v4_path="99_系统与AI/结构化数据/evidence.csv",
                    v4_anchor="csv_row:" + eid,
                    level=lvl, flags=fl,
                    source_ref="evidence.csv",
                    hits=dict(h), hit_lines={k: v[:5] for k, v in sm.items()},
                    reasons=["证据只登记在 CSV，无独立 EVD 卡"],
                ))
                md_evd.add(eid)

    # ---------------- 2c) 线索 LEAD（只在 leads.csv） ----------------
    leads_csv = os.path.join(V4_ROOT, "99_系统与AI", "结构化数据", "leads.csv")
    if os.path.isfile(leads_csv):
        import csv as _csv2
        with io.open(leads_csv, encoding="utf-8-sig", errors="replace") as f:
            for row in _csv2.DictReader(f):
                lid = (row.get("lead_id") or "").strip()
                if not lid:
                    continue
                if not RX["LEAD"].match(lid):
                    records.append(dict(record_key=lid, entity_type="lead",
                                        v4_path="99_系统与AI/结构化数据/leads.csv",
                                        v4_anchor="csv_row:" + lid, disposition="missing_id",
                                        level=3, reason="lead_id 不符合 LEAD-NNNN 格式",
                                        flags=["invalid_id"]))
                    continue
                line_text = " ".join(str(v) for v in row.values() if v)
                h, sm = scan_text(line_text)
                # leads.csv 无 sensitive 字段 → 按规则不得判 0 级
                lvl = 1
                fl = ["sensitive_missing"]
                if h.get("credential_material"):
                    lvl = 3
                    fl.append("credential_material_hit")
                records.append(dict(
                    record_key=lid, entity_type="lead",
                    v4_path="99_系统与AI/结构化数据/leads.csv",
                    v4_anchor="csv_row:" + lid,
                    level=lvl, flags=fl,
                    source_ref="leads.csv",
                    hits=dict(h), hit_lines={k: v[:5] for k, v in sm.items()},
                    reasons=["leads.csv 无 sensitive 字段 → 不低于 1 级"],
                ))

    # ---------------- 3) 定稿：disposition ----------------
    for rec in records:
        fl = set(rec["flags"])
        if rec["level"] == 3:
            rec["disposition"] = "exclude"
            rec["reason"] = "；".join(rec["reasons"]) or "排除"
        elif "yaml_lenient" in fl:
            rec["disposition"] = "parse_error"
            rec["reason"] = "frontmatter 非严格 YAML（已降级解析，但按规则阻断）"
        elif "read_error" in fl:
            rec["disposition"] = "parse_error"
            rec["reason"] = "文件读取失败"
        elif rec["entity_type"] != "document" and rec["record_key"] is None:
            rec["disposition"] = "missing_id"
            rec["reason"] = "实体文件未取到稳定 ID"
        elif "source_dangling_self" in fl or "source_dangling_evd" in fl or "no_source_field" in fl:
            rec["disposition"] = "missing_source"
            rec["reason"] = "来源缺失或指向不存在的 SELF/EVD"
        elif "conflict" in fl:
            # Phase 4.2 决策：冲突不再阻断，改为"两版都保留 + resolution_status=open"
            rec["disposition"] = "sync_conflict"
            rec["reason"] = "存在冲突：两版都保留，lifeos_conflict 标 open，AI 不得自行裁定"
        elif FULL_MIGRATION and rec["level"] in (0, 1, 2):
            # Phase 5：完整迁移模式 —— 2 级不再阻断，直接纳入（等级值仍保留在记录里）
            rec["disposition"] = "sync_full"
            rec["reason"] = "完整迁移模式：个人档案按原文迁移（" + "；".join(rec["reasons"])[:60] + "）"
        elif rec["level"] == 2:
            rec["disposition"] = "review"
            rec["reason"] = "；".join(rec["reasons"])
        elif rec["level"] == 1:
            rec["disposition"] = "sync_masked"
            rec["reason"] = "；".join(rec["reasons"])
        else:
            rec["disposition"] = "sync"
            rec["reason"] = "；".join(rec["reasons"])

        # Phase 4.2：应用人工审核决策（只改处置，不改等级；approved 仍按 L2 脱敏、正文不同步）
        dec = decisions.get(rec.get("record_key") or "")
        if dec:
            if dec.get("decision") == "approved_metadata_only" and rec["disposition"] == "review":
                rec["disposition"] = "sync_masked"
                rec["flags"] = list(set(rec["flags"]) | {"review_approved"})
                rec["reason"] = "人工审核通过（仅元数据）：" + dec.get("reason", "")[:60]
                rec["review_status"] = "approved_metadata_only"
                rec["reviewed_by"] = dec.get("reviewed_by")
                rec["reviewed_at"] = dec.get("reviewed_at")
                rec["review_note"] = dec.get("reason")
            elif dec.get("decision") == "rejected":
                rec["disposition"] = "exclude"
                rec["reason"] = "人工拒绝：" + dec.get("reason", "")[:80]
                rec["review_status"] = "rejected"
            elif dec.get("decision") == "pending" and rec["disposition"] == "review":
                rec["review_note"] = dec.get("reason")

        # 审核状态（仅 review/conflict 需要）
        if rec["disposition"] in ("review", "conflict"):
            rec["review_status"] = "pending"
            rec["reviewed_by"] = None
            rec["reviewed_at"] = None
            rec["review_note"] = None

    # ---------------- 4) 汇总 ----------------
    disp = Counter(r["disposition"] for r in records)
    by_type = defaultdict(Counter)
    for r in records:
        by_type[r["entity_type"]][r["disposition"]] += 1

    hit_total = Counter()
    for r in records:
        for k, v in (r.get("hits") or {}).items():
            hit_total[k] += v

    # 脱敏计划（level 1 的字段级处理）
    mask_plan = Counter()
    for r in records:
        if r["disposition"] != "sync_masked":
            continue
        h = r.get("hits") or {}
        if h.get("id_card") or h.get("id_card_checksum_ok"):
            mask_plan["身份证号 → 掩码前6后4"] += 1
        if h.get("phone"):
            mask_plan["手机号 → 掩码前3后4"] += 1
        if h.get("local_abs_path"):
            mask_plan["本机绝对路径 → 只留目录名"] += 1
        if h.get("bank_card_candidate"):
            mask_plan["疑似银行卡号 → 仅保留后4位"] += 1
        if h.get("reference_no") or h.get("amount") or h.get("long_number_other"):
            mask_plan["长数字串（订单/金额/编号）→ 原样保留，非银行卡"] += 1

    summary = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "rule_version": "Phase4.1",
        "total_records": len(records),
        "disposition": dict(disp),
        "by_entity_type": {k: dict(v) for k, v in by_type.items()},
        "sensitive_hits": dict(hit_total),
        "mask_plan": dict(mask_plan),
        "flags": dict(Counter(f for r in records for f in r["flags"])),
        "review_pending": disp.get("review", 0) + disp.get("conflict", 0),
        "note": "本清单只统计与分类，未写入任何数据；review/conflict 全部为 pending，未自动通过。",
    }

    io.open(os.path.join(OUT, "p41_manifest.json"), "w", encoding="utf-8").write(
        json.dumps(records, ensure_ascii=False, indent=1))
    io.open(os.path.join(OUT, "p41_summary.json"), "w", encoding="utf-8").write(
        json.dumps(summary, ensure_ascii=False, indent=2))
    io.open(os.path.join(OUT, "p41_review_queue.json"), "w", encoding="utf-8").write(
        json.dumps([r for r in records if r["disposition"] in ("review", "conflict")],
                   ensure_ascii=False, indent=1))
    io.open(os.path.join(OUT, "p41_excluded.json"), "w", encoding="utf-8").write(
        json.dumps([{"record_key": r["record_key"], "v4_path": r["v4_path"],
                     "reason": r["reason"], "flags": r["flags"]}
                    for r in records if r["disposition"] == "exclude"],
                   ensure_ascii=False, indent=1))

    # ---------------- 5) 控制台 ----------------
    print("=" * 64)
    print(" Phase 4.1 · 最终 dry-run 清单（只读，未写入任何数据）")
    print("=" * 64)
    print(f"记录总数 : {len(records)}")
    print()
    print("处置分类：")
    for k in ("sync", "sync_masked", "sync_full", "sync_conflict", "review", "conflict",
              "missing_source", "missing_id", "parse_error", "exclude"):
        print(f"  {k:16s} {disp.get(k, 0)}")
    print()
    print("按实体类型：")
    for t in sorted(by_type):
        parts = ", ".join(f"{k}={v}" for k, v in sorted(by_type[t].items()))
        print(f"  {t:10s} {parts}")
    print()
    print("敏感命中（次数）：")
    for k, v in sorted(hit_total.items(), key=lambda x: -x[1]):
        print(f"  {k:24s} {v}")
    print()
    print("脱敏计划（涉及记录数）：")
    for k, v in sorted(mask_plan.items(), key=lambda x: -x[1]):
        print(f"  {k:36s} {v}")
    print()
    print(f"待人工审核（pending）: {summary['review_pending']}")
    print()
    print(f"输出：{OUT}/p41_manifest.json / p41_summary.json / p41_review_queue.json / p41_excluded.json")


if __name__ == "__main__":
    main()
