#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate LifeOS 健康上传快捷指令 v10（只改采集侧，不动云端）。

相对 v9 的差异（每一条都有真机/本地实测依据）：
  1. 删除 sleep_sources 取值步骤与 JSON 键。真机诊断 sources=0；云端
     groupSleepByNight 只要收到非空的 sources 数组就会按 /watch/ 过滤，
     空字符串数组会让全部睡眠样本被丢弃（本地实测 no_dated_samples）。
  2. 新增 HRV（心率变异性 / SDNN）原始样本：hrv_values + hrv_starts +
     hrv_sources，保留每条测量的时间与原始值，手机端不做任何合并。
  3. 五个查找步骤的窗口统一从 7 天改成 4 天。真机实测窗口语义是“从 N 天
     前的 0 点开始”，7 天窗口会让最老一晚只剩后半夜却被写进库；4 天窗口 =
     3 个完整夜晚，正好等于文档要求的“补传最近 3 天”，payload 和隐私暴露面
     同时缩小。服务端配合只写批次里最新 3 晚。
  4. 令牌从本地 .health_token 文件读取并烧进 Authorization 头，密钥不进
     聊天记录、不进 git（.gitignore 已忽略 .health_token 与 *.shortcut）。
     文件缺失时退回占位符 PASTE_TOKEN_HERE，仍可用环境变量 HEALTH_INGEST_TOKEN 覆盖。
  5. 开头先查 /m/api/health/status：今天 07:00 后已同步过就直接停止，
     不再读健康样本；末尾不再弹“显示结果”，正常跑完也完全无提示。

用法：
    python scripts/make_health_shortcut_v10.py --out <目录或文件路径>
"""
import argparse
import hashlib
import os
import plistlib
import sys
from pathlib import Path

UPLOAD_BASE = "https://lifeos-mvp.wanglei-lifeos.workers.dev/health/ingest/"
MOBILE_INGEST_URL = "https://lifeos-mvp.wanglei-lifeos.workers.dev/m/api/health/ingest"
STATUS_URL = "https://lifeos-mvp.wanglei-lifeos.workers.dev/m/api/health/status"
TOKEN_PLACEHOLDER = "PASTE_TOKEN_HERE"
WINDOW_DAYS = 4  # 3 个完整夜晚 + 1 个必然被切边的最老夜晚

# ---- 步骤 UUID（沿用 v9 的编号，新增 HRV 用 V 段）----
FSTEP = "S1111111-1111-4111-8111-111111111111"
VSTEP = "S2222222-2222-4222-8222-222222222222"
SSTEP = "S3333333-3333-4333-8333-333333333333"
ESTEP = "S4444444-4444-4444-8444-444444444444"
SRCSTEP = "S5555555-5555-4555-8555-555555555555"
FCAL = "C1111111-1111-4111-8111-111111111111"
VCAL = "C2222222-2222-4222-8222-222222222222"
SCAL = "C3333333-3333-4333-8333-333333333333"
ECAL = "C4444444-4444-4444-8444-444444444444"
SRCCAL = "C5555555-5555-4555-8555-555555555555"
HRFIND = "H1111111-1111-4111-8111-111111111111"
HRVAL = "H2222222-2222-4222-8222-222222222222"
HRSTART = "H3333333-3333-4333-8333-333333333333"
HRSOURCE = "H4444444-4444-4444-8444-444444444444"
SLEEPFIND = "L1111111-1111-4111-8111-111111111111"
SLEEPDUR = "L2222222-2222-4222-8222-222222222222"
SLEEPSTART = "L3333333-3333-4333-8333-333333333333"
SLEEPCAT = "L5555555-5555-4555-8555-555555555555"
HRVFIND = "V1111111-1111-4111-8111-111111111111"
HRVVAL = "V2222222-2222-4222-8222-222222222222"
HRVSTART = "V3333333-3333-4333-8333-333333333333"
HRVSOURCE = "V4444444-4444-4444-8444-444444444444"
HTTP = "U1111111-1111-4111-8111-111111111111"
STAT = "G1111111-1111-4111-8111-111111111111"
DICT = "G2222222-2222-4222-8222-222222222222"
GUARD = "G3333333-3333-4333-8333-333333333333"

DAYS_UNIT = 16384  # 真机验证：Shortcuts 健康过滤里“天”的单位是 16384


def action(identifier, params):
    return {"WFWorkflowActionIdentifier": identifier, "WFWorkflowActionParameters": params}


def output(uuid, name):
    return {"OutputName": name, "OutputUUID": uuid, "Type": "ActionOutput"}


def attachment(uuid, name):
    return {"Value": output(uuid, name), "WFSerializationType": "WFTextTokenAttachment"}


def token_string(uuid, name):
    return {
        "Value": {"string": "\ufffc", "attachmentsByRange": {"{0, 1}": output(uuid, name)}},
        "WFSerializationType": "WFTextTokenString",
    }


def health_filter(kind, days):
    """查找健康样本：类型 + “最近 N 天”。不设置条数上限（真机实测 202 条全量返回）。"""
    return {
        "Value": {
            "WFActionParameterFilterPrefix": 1,
            "WFContentPredicateBoundedDate": False,
            "WFActionParameterFilterTemplates": [
                {
                    "Bounded": True,
                    "Operator": 4,
                    "Property": "Type",
                    "Removable": False,
                    "Values": {
                        "Enumeration": {
                            "Value": kind,
                            "WFSerializationType": "WFStringSubstitutableState",
                        }
                    },
                },
                {
                    "Bounded": True,
                    "Operator": 1001,
                    "Property": "Start Date",
                    "Removable": False,
                    "Values": {"Number": days, "Unit": DAYS_UNIT},
                },
            ],
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    }


def find(uuid, kind, days):
    return action("is.workflow.actions.filter.health.quantity", {
        "UUID": uuid,
        "WFContentItemFilter": health_filter(kind, days),
    })


def details(uuid, source, prop):
    return action("is.workflow.actions.properties.health.quantity", {
        "UUID": uuid,
        "WFContentItemPropertyName": prop,
        "WFInput": attachment(source, "Health Samples"),
    })


def json_item(key, uuid, name):
    return {
        "WFItemType": 0,
        "WFKey": {"Value": {"string": key}, "WFSerializationType": "WFTextTokenString"},
        "WFValue": token_string(uuid, name),
    }


def header_item(key, value):
    return {
        "WFItemType": 0,
        "WFKey": {"Value": {"string": key}, "WFSerializationType": "WFTextTokenString"},
        "WFValue": {"Value": {"string": value}, "WFSerializationType": "WFTextTokenString"},
    }


def header_dict(items):
    return {"Value": {"WFDictionaryFieldValueItems": items}, "WFSerializationType": "WFDictionaryFieldValue"}


def guard_actions(secret):
    """当天 07:00 后已同步过就直接停止；状态请求用同一个手机密钥。
    没有 If/Exit，快捷指令会继续读几百条健康样本，做不到“无感”。"""
    return [
        action("is.workflow.actions.downloadurl", {
            "UUID": STAT,
            "WFURL": STATUS_URL,
            "WFHTTPMethod": "GET",
            "WFHTTPHeaders": header_dict([header_item("Authorization", "Bearer " + secret)]),
        }),
        action("is.workflow.actions.getvalueforkey", {
            "UUID": DICT,
            "WFDictionaryKey": "today_synced_text",
            "WFInput": attachment(STAT, "Contents of URL"),
        }),
        action("is.workflow.actions.conditional", {
            "GroupingIdentifier": GUARD,
            "WFControlFlowMode": 0,
            "WFCondition": 4,
            "WFConditionalActionString": "yes",
            "WFInput": {"Type": "Variable", "Variable": attachment(DICT, "Dictionary Value")},
        }),
        action("is.workflow.actions.exit", {}),
        action("is.workflow.actions.conditional", {
            "GroupingIdentifier": GUARD,
            "WFControlFlowMode": 2,
        }),
    ]


def build(upload_url, headers=None, guard_secret="", name="LifeOS健康上传"):
    actions = (guard_actions(guard_secret) if guard_secret else []) + [
        # ---- 步数 / 活动热量 / 静息心率：取值步骤与 v9 一致，只把窗口从 7 天收到 4 天 ----
        find(FSTEP, "Steps", WINDOW_DAYS),
        details(VSTEP, FSTEP, "Value"),
        details(SSTEP, FSTEP, "Start Date"),
        details(ESTEP, FSTEP, "End Date"),
        details(SRCSTEP, FSTEP, "Source"),
        find(FCAL, "Active Calories", WINDOW_DAYS),
        details(VCAL, FCAL, "Value"),
        details(SCAL, FCAL, "Start Date"),
        details(ECAL, FCAL, "End Date"),
        details(SRCCAL, FCAL, "Source"),
        find(HRFIND, "Resting Heart Rate", WINDOW_DAYS),
        details(HRVAL, HRFIND, "Value"),
        details(HRSTART, HRFIND, "Start Date"),
        details(HRSOURCE, HRFIND, "Source"),
        # ---- 睡眠：时长 + 开始时间 + 阶段名；不再取 Source ----
        find(SLEEPFIND, "Sleep", WINDOW_DAYS),
        details(SLEEPDUR, SLEEPFIND, "Duration"),
        details(SLEEPSTART, SLEEPFIND, "Start Date"),
        details(SLEEPCAT, SLEEPFIND, "Value"),
        # ---- 新增 HRV（SDNN）原始样本：数值 + 时间 + 来源，手机端不做任何合并 ----
        find(HRVFIND, "Heart Rate Variability", WINDOW_DAYS),
        details(HRVVAL, HRVFIND, "Value"),
        details(HRVSTART, HRVFIND, "Start Date"),
        details(HRVSOURCE, HRVFIND, "Source"),
        action("is.workflow.actions.downloadurl", {
            "UUID": HTTP,
            "WFURL": upload_url,
            "WFHTTPMethod": "POST",
            "WFHTTPBodyType": "JSON",
            "WFHTTPHeaders": header_dict([header_item("Content-Type", "application/json")] + list(headers or [])),
            "WFJSONValues": {
                "Value": {
                    "WFDictionaryFieldValueItems": [
                        json_item("steps_values", VSTEP, "Details of Health Samples"),
                        json_item("steps_starts", SSTEP, "Details of Health Samples"),
                        json_item("steps_ends", ESTEP, "Details of Health Samples"),
                        json_item("steps_sources", SRCSTEP, "Details of Health Samples"),
                        json_item("active_values", VCAL, "Details of Health Samples"),
                        json_item("active_starts", SCAL, "Details of Health Samples"),
                        json_item("active_ends", ECAL, "Details of Health Samples"),
                        json_item("active_sources", SRCCAL, "Details of Health Samples"),
                        json_item("hr_values", HRVAL, "Details of Health Samples"),
                        json_item("hr_starts", HRSTART, "Details of Health Samples"),
                        json_item("hr_sources", HRSOURCE, "Details of Health Samples"),
                        json_item("sleep_durations", SLEEPDUR, "Details of Health Samples"),
                        json_item("sleep_starts", SLEEPSTART, "Details of Health Samples"),
                        json_item("sleep_categories", SLEEPCAT, "Details of Health Samples"),
                        json_item("hrv_values", HRVVAL, "Details of Health Samples"),
                        json_item("hrv_starts", HRVSTART, "Details of Health Samples"),
                        json_item("hrv_sources", HRVSOURCE, "Details of Health Samples"),
                    ]
                },
                "WFSerializationType": "WFDictionaryFieldValue",
            },
        }),
    ]

    return {
        "WFWorkflowActions": actions,
        "WFWorkflowClientVersion": "2700.0.4",
        "WFWorkflowClientRelease": "26A0000a",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 61440, "WFWorkflowIconStartColor": 4282601983},
        "WFWorkflowName": name,
        "WFWorkflowImportQuestions": [],
        "WFWorkflowTypes": [],
        "WFWorkflowInputContentItemClasses": [],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasOutputFallback": False,
    }


def read_token(token_file):
    """按 文件 -> 环境变量 -> 占位符 的顺序取令牌。任何情况下都不打印令牌本身。"""
    src = None
    token = ""
    if token_file and Path(token_file).is_file():
        token = Path(token_file).read_text(encoding="utf-8").strip().splitlines()[0].strip()
        src = "file"
    if not token:
        token = os.environ.get("HEALTH_INGEST_TOKEN", "").strip()
        if token:
            src = "env"
    if not token:
        return "", "placeholder"
    if len(token) < 8 or any(c.isspace() for c in token):
        raise SystemExit("令牌看起来不完整（长度 %d 或含空格），请检查 %s" % (len(token), token_file))
    return token, src


def main():
    repo = Path(__file__).resolve().parent.parent
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=None, help="输出目录或 .shortcut 文件路径")
    ap.add_argument("--token-file", default=str(repo / ".health_token"),
                    help="存放密钥的本地文件（默认仓库根 .health_token，已被 .gitignore 忽略）")
    ap.add_argument("--mode", choices=["header", "url-token"], default="header",
                    help="header=手机访问密钥放 Authorization 头（默认，不进 URL 也不进访问日志）；"
                         "url-token=旧版把上传令牌拼在 URL 尾部")
    ap.add_argument("--name", default="LifeOS健康上传", help="快捷指令显示名（默认 LifeOS健康上传）")
    ap.add_argument("--no-guard", action="store_true",
                    help="生成手动强制版：不查 today_synced，适合首页“一键上传”强制刷新")
    args = ap.parse_args()

    secret, token_src = read_token(args.token_file)
    if args.mode == "header":
        upload_url = MOBILE_INGEST_URL
        headers = [header_item("Authorization", "Bearer " + (secret if secret else TOKEN_PLACEHOLDER))]
    else:
        upload_url = UPLOAD_BASE + (secret if secret else TOKEN_PLACEHOLDER)
        headers = []

    guard_secret = secret if (args.mode == "header" and secret and not args.no_guard) else ""
    root = build(upload_url, headers, guard_secret, args.name)
    out = Path(args.out) if args.out else repo / (args.name + ".shortcut")
    if out.is_dir():
        out = out / (args.name + ".shortcut")
    with out.open("wb") as f:
        plistlib.dump(root, f, fmt=plistlib.FMT_BINARY)

    # 自检：读回来确认关键结构，避免把坏文件交到手机上
    back = plistlib.loads(out.read_bytes())
    acts = back["WFWorkflowActions"]
    upload_actions = [a for a in acts
                      if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.downloadurl"
                      and a["WFWorkflowActionParameters"].get("WFHTTPMethod") == "POST"]
    body = next(a["WFWorkflowActionParameters"]["WFJSONValues"]["Value"]["WFDictionaryFieldValueItems"]
                for a in upload_actions)
    keys = [i["WFKey"]["Value"]["string"] for i in body]
    http = upload_actions[0]["WFWorkflowActionParameters"]
    url = http["WFURL"]
    windows = sorted({tpl["Values"]["Number"]
                      for a in acts if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.filter.health.quantity"
                      for tpl in a["WFWorkflowActionParameters"]["WFContentItemFilter"]["Value"]["WFActionParameterFilterTemplates"]
                      if tpl.get("Property") == "Start Date"})
    units = sorted({tpl["Values"]["Unit"]
                    for a in acts if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.filter.health.quantity"
                    for tpl in a["WFWorkflowActionParameters"]["WFContentItemFilter"]["Value"]["WFActionParameterFilterTemplates"]
                    if tpl.get("Property") == "Start Date"})
    types = [tpl["Values"]["Enumeration"]["Value"]
             for a in acts if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.filter.health.quantity"
             for tpl in a["WFWorkflowActionParameters"]["WFContentItemFilter"]["Value"]["WFActionParameterFilterTemplates"]
             if tpl.get("Property") == "Type"]
    hdr_items = http["WFHTTPHeaders"]["Value"]["WFDictionaryFieldValueItems"]
    hdr_keys = [i["WFKey"]["Value"]["string"] for i in hdr_items]
    auth_val = next((i["WFValue"]["Value"]["string"] for i in hdr_items
                     if i["WFKey"]["Value"]["string"] == "Authorization"), "")
    secret_ok = bool(secret) and (args.mode != "header" or auth_val == "Bearer " + secret)
    show_result = any(a["WFWorkflowActionIdentifier"] == "is.workflow.actions.showresult" for a in acts)
    guard_idx = next((i for i, a in enumerate(acts)
                      if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.exit"), -1)
    first_health_idx = next((i for i, a in enumerate(acts)
                             if a["WFWorkflowActionIdentifier"] == "is.workflow.actions.filter.health.quantity"), 999)
    guard_ok = bool(guard_secret) and guard_idx >= 0 and guard_idx < first_health_idx
    report = {
        "file": str(out),
        "bytes": out.stat().st_size,
        "actions": len(acts),
        "name": back.get("WFWorkflowName", ""),
        "guard": guard_ok,
        "silent_no_result_screen": not show_result,
        "mode": args.mode,
        "upload_url": upload_url,
        "header_keys": hdr_keys,
        "find_types": types,
        "windows_days": windows,
        "date_units": units,
        "json_keys": keys,
        "sleep_sources_present": "sleep_sources" in keys,
        "hrv_present": {"hrv_values", "hrv_starts", "hrv_sources"} <= set(keys),
        "secret_source": token_src,
        "secret_length": len(secret) if secret else 0,
        # 只打指纹，绝不打密钥本身（2026-11-13 曾把 url 尾部打印出来造成泄漏）
        "secret_fingerprint": hashlib.sha256(secret.encode("utf-8")).hexdigest()[:12] if secret else "-",
        "secret_baked": secret_ok,
        "url_is_placeholder": url.endswith(TOKEN_PLACEHOLDER),
    }
    print(report)
    bad = []
    if report["sleep_sources_present"]:
        bad.append("sleep_sources 仍在 payload 里")
    if not report["hrv_present"]:
        bad.append("HRV 三个键不齐")
    expected_actions = 28 if guard_ok else 23
    if len(acts) != expected_actions:
        bad.append("动作数量不是 %d（实际 %d）" % (expected_actions, len(acts)))
    if guard_secret and not guard_ok:
        bad.append("每日守卫不在读取健康样本之前")
    if back.get("WFWorkflowName") != args.name:
        bad.append("快捷指令名与 --name 不一致")
    if show_result:
        bad.append("仍在展示结果页，做不到无感")
    if windows != [WINDOW_DAYS] or units != [DAYS_UNIT]:
        bad.append("日期窗口不是统一 %d 天/单位 %d" % (WINDOW_DAYS, DAYS_UNIT))
    if types != ["Steps", "Active Calories", "Resting Heart Rate", "Sleep", "Heart Rate Variability"]:
        bad.append("查找类型不符")
    if args.mode == "header" and "Authorization" not in hdr_keys:
        bad.append("缺 Authorization 头")
    if args.mode == "header" and not report["secret_baked"]:
        bad.append("Authorization 头里的密钥与文件不一致")
    if token_src == "placeholder":
        print("WARN: 没找到密钥文件，占位符 %s 未替换" % TOKEN_PLACEHOLDER)
    if bad:
        print("SELF-CHECK FAILED: " + "; ".join(bad))
        return 1
    print("SELF-CHECK OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
