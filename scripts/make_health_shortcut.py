#!/usr/bin/env python3
# Generate LifeOS健康上传.shortcut (v1: steps + active calories).
# The output is a binary plist. Import on iPhone, then replace the mobile key.

import plistlib
from pathlib import Path

DATE = "D1111111-1111-4111-8111-111111111111"
YDAY = "D2222222-2222-4222-8222-222222222222"
FDATE = "D3333333-3333-4333-8333-333333333333"
FSTEP = "S1111111-1111-4111-8111-111111111111"
DSTEP = "S2222222-2222-4222-8222-222222222222"
ASTEP = "S3333333-3333-4333-8333-333333333333"
FCAL = "C1111111-1111-4111-8111-111111111111"
DCAL = "C2222222-2222-4222-8222-222222222222"
ACAL = "C3333333-3333-4333-8333-333333333333"
HTTP = "U1111111-1111-4111-8111-111111111111"
NOTE = "N1111111-1111-4111-8111-111111111111"

def action(identifier, params):
    return {"WFWorkflowActionIdentifier": identifier, "WFWorkflowActionParameters": params}

def output(uuid, name):
    return {"OutputName": name, "OutputUUID": uuid, "Type": "ActionOutput"}

def attachment(uuid, name):
    return {"Value": output(uuid, name), "WFSerializationType": "WFTextTokenAttachment"}

def token_string(uuid, name):
    return {
        "Value": {
            "string": "\ufffc",
            "attachmentsByRange": {"{0, 1}": output(uuid, name)},
        },
        "WFSerializationType": "WFTextTokenString",
    }

def health_filter(kind):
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
                    "Values": {"Number": 1, "Unit": 16},
                },
            ],
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    }

def find_health(uuid, kind):
    return action("is.workflow.actions.filter.health.quantity", {
        "UUID": uuid,
        "WFContentItemFilter": health_filter(kind),
    })

def details(uuid, source_uuid):
    return action("is.workflow.actions.properties.health.quantity", {
        "UUID": uuid,
        "WFContentItemPropertyName": "Value",
        "WFInput": attachment(source_uuid, "Health Samples"),
    })

def stats(uuid, source_uuid, op):
    return action("is.workflow.actions.statistics", {
        "UUID": uuid,
        "WFInput": attachment(source_uuid, "Details of Health Samples"),
        "WFStatisticsOperation": op,
    })

def json_item(key, uuid, name):
    return {
        "WFItemType": 0,
        "WFKey": {
            "Value": {"string": key},
            "WFSerializationType": "WFTextTokenString",
        },
        "WFValue": token_string(uuid, name),
    }

def header_item(key, value):
    return {
        "WFItemType": 0,
        "WFKey": {
            "Value": {"string": key},
            "WFSerializationType": "WFTextTokenString",
        },
        "WFValue": {
            "Value": {"string": value},
            "WFSerializationType": "WFTextTokenString",
        },
    }

def header_dict(items):
    return {
        "Value": {"WFDictionaryFieldValueItems": items},
        "WFSerializationType": "WFDictionaryFieldValue",
    }

actions = [
    action("is.workflow.actions.date", {
        "UUID": DATE,
        "WFDateActionMode": "Current Date",
    }),
    action("is.workflow.actions.adjustdate", {
        "UUID": YDAY,
        "CustomOutputName": "Yesterday",
        "WFAdjustOffsetPicker": {
            "Value": {
                "Operation": "Subtract",
                "Unit": "Day",
                "Value": {"Value": {"string": "1"}, "WFSerializationType": "WFTextTokenString"},
            },
            "WFSerializationType": "WFTimeOffsetValue",
        },
    }),
    action("is.workflow.actions.format.date", {
        "UUID": FDATE,
        "WFDate": attachment(YDAY, "Yesterday"),
        "WFDateFormatStyle": "Custom",
        "WFDateFormat": "Custom",
        "WFDateFormatString": "yyyy-MM-dd",
    }),
    find_health(FSTEP, "Steps"),
    details(DSTEP, FSTEP),
    stats(ASTEP, DSTEP, "Sum"),
    find_health(FCAL, "Active Calories"),
    details(DCAL, FCAL),
    stats(ACAL, DCAL, "Sum"),
    action("is.workflow.actions.downloadurl", {
        "UUID": HTTP,
        "WFURL": "https://lifeos-mvp.wanglei-lifeos.workers.dev/m/api/health/ingest",
        "WFHTTPMethod": "POST",
        "WFHTTPBodyType": "JSON",
        "WFHTTPHeaders": header_dict([
            header_item("Content-Type", "application/json"),
            header_item("Authorization", "Bearer PASTE_MOBILE_KEY_HERE"),
        ]),
        "WFJSONValues": {
            "Value": {
                "WFDictionaryFieldValueItems": [
                    json_item("date", FDATE, "Formatted Date"),
                    json_item("steps", ASTEP, "Statistics"),
                    json_item("active_energy_kcal", ACAL, "Statistics"),
                ]
            },
            "WFSerializationType": "WFDictionaryFieldValue",
        },
    }),
    action("is.workflow.actions.notification", {
        "UUID": NOTE,
        "WFNotificationActionBody": "LifeOS 健康数据已上传",
    }),
]

root = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowClientRelease": "26A0000a",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {
        "WFWorkflowIconGlyphNumber": 61440,
        "WFWorkflowIconStartColor": 4282601983,
    },
    "WFWorkflowName": "LifeOS健康上传",
    "WFWorkflowImportQuestions": [],
    "WFWorkflowTypes": [],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasOutputFallback": False,
}

out = Path(__file__).resolve().parent.parent / "LifeOS健康上传.shortcut"
with out.open("wb") as f:
    plistlib.dump(root, f, fmt=plistlib.FMT_BINARY)
print(out)
print(out.stat().st_size)
