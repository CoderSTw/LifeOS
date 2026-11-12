#!/usr/bin/env python3
# Generate LifeOS健康上传.shortcut (v2: today's steps + active calories).
# The output is a binary plist. Import on iPhone, then replace the mobile key.

import plistlib
from pathlib import Path

DATE = "D1111111-1111-4111-8111-111111111111"
FDATE = "D3333333-3333-4333-8333-333333333333"
FSTEP = "S1111111-1111-4111-8111-111111111111"
ASTEP = "S3333333-3333-4333-8333-333333333333"
FCAL = "C1111111-1111-4111-8111-111111111111"
ACAL = "C3333333-3333-4333-8333-333333333333"
HTTP = "U1111111-1111-4111-8111-111111111111"
RESULT = "R1111111-1111-4111-8111-111111111111"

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
                    "Operator": 1002,
                    "Property": "Start Date",
                    "Removable": False,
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

def stats(uuid, source_uuid, op):
    return action("is.workflow.actions.statistics", {
        "UUID": uuid,
        "WFInput": attachment(source_uuid, "Health Samples"),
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
    action("is.workflow.actions.format.date", {
        "UUID": FDATE,
        "WFDate": attachment(DATE, "Date"),
        "WFDateFormatStyle": "Custom",
        "WFDateFormat": "Custom",
        "WFDateFormatString": "yyyy-MM-dd",
    }),
    find_health(FSTEP, "Steps"),
    stats(ASTEP, FSTEP, "Sum"),
    find_health(FCAL, "Active Calories"),
    stats(ACAL, FCAL, "Sum"),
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
    action("is.workflow.actions.showresult", {
        "Text": token_string(HTTP, "Contents of URL"),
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
