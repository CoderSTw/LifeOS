#!/usr/bin/env python3
# Diagnostic v2: Get Details -> Value -> Sum, plus last-1-day and today filters.
import plistlib
from pathlib import Path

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

def health_filter(kind, date_mode):
    rows = [
        {
            "Bounded": True,
            "Operator": 4,
            "Property": "Type",
            "Removable": False,
            "Values": {"Enumeration": {"Value": kind, "WFSerializationType": "WFStringSubstitutableState"}},
        }
    ]
    if date_mode == "last1":
        # iOS 快捷指令日期单位：天=16384、周=8192；Unit=16 实际是 7 天（踩过的坑）。
        rows.append({"Bounded": True, "Operator": 1001, "Property": "Start Date", "Removable": False, "Values": {"Number": 1, "Unit": 16384}})
    elif date_mode == "today":
        rows.append({"Bounded": True, "Operator": 1002, "Property": "Start Date", "Removable": False})
    return {
        "Value": {
            "WFActionParameterFilterPrefix": 1,
            "WFContentPredicateBoundedDate": False,
            "WFActionParameterFilterTemplates": rows,
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    }

def find(uuid, mode):
    params = {"UUID": uuid, "WFContentItemFilter": health_filter("Steps", mode)}
    if mode == "none":
        params["WFContentItemLimitEnabled"] = True
        params["WFContentItemLimitNumber"] = 10
    return action("is.workflow.actions.filter.health.quantity", params)

def details(uuid, source):
    return action("is.workflow.actions.properties.health.quantity", {
        "UUID": uuid,
        "WFContentItemPropertyName": "Value",
        "WFInput": attachment(source, "Health Samples"),
    })

def stats(uuid, source):
    return action("is.workflow.actions.statistics", {
        "UUID": uuid,
        "WFInput": attachment(source, "Details of Health Samples"),
        "WFStatisticsOperation": "Sum",
    })

def show(uuid):
    return action("is.workflow.actions.showresult", {"Text": token_string(uuid, "Statistics" if uuid.startswith("T") else "Details of Health Samples")})

F1, D1, T1 = "F1111111-1111-4111-8111-111111111111", "D1111111-1111-4111-8111-111111111111", "T1111111-1111-4111-8111-111111111111"
F2, D2, T2 = "F2222222-2222-4222-8222-222222222222", "D2222222-2222-4222-8222-222222222222", "T2222222-2222-4222-8222-222222222222"
F3, D3, T3 = "F3333333-3333-4333-8333-333333333333", "D3333333-3333-4333-8333-333333333333", "T3333333-3333-4333-8333-333333333333"

actions = [
    find(F1, "none"),
    details(D1, F1),
    action("is.workflow.actions.showresult", {"Text": token_string(D1, "Details of Health Samples")}),
    stats(T1, D1),
    action("is.workflow.actions.showresult", {"Text": token_string(T1, "Statistics")}),
    find(F2, "last1"),
    details(D2, F2),
    action("is.workflow.actions.showresult", {"Text": token_string(D2, "Details of Health Samples")}),
    find(F3, "today"),
    details(D3, F3),
    action("is.workflow.actions.showresult", {"Text": token_string(D3, "Details of Health Samples")}),
]

root = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowClientRelease": "26A0000a",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 61440, "WFWorkflowIconStartColor": 4282601983},
    "WFWorkflowName": "LifeOS健康诊断2",
    "WFWorkflowImportQuestions": [],
    "WFWorkflowTypes": [],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasOutputFallback": False,
}

out = Path(__file__).resolve().parent.parent / "LifeOS健康诊断2.shortcut"
with out.open("wb") as f:
    plistlib.dump(root, f, fmt=plistlib.FMT_BINARY)
print(out)
print(out.stat().st_size)
