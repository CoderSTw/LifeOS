#!/usr/bin/env python3
# Generate LifeOS健康上传.shortcut (v3: send value lists, server sums).
import plistlib
import os
from pathlib import Path

TOKEN = os.environ.get("HEALTH_INGEST_TOKEN", "").strip()
if not TOKEN:
    raise SystemExit("missing HEALTH_INGEST_TOKEN")
UPLOAD_URL = "https://lifeos-mvp.wanglei-lifeos.workers.dev/health/ingest/" + TOKEN

FSTEP = "S1111111-1111-4111-8111-111111111111"
DSTEP = "S2222222-2222-4222-8222-222222222222"
FCAL = "C1111111-1111-4111-8111-111111111111"
DCAL = "C2222222-2222-4222-8222-222222222222"
HTTP = "U1111111-1111-4111-8111-111111111111"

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
                    "Values": {"Enumeration": {"Value": kind, "WFSerializationType": "WFStringSubstitutableState"}},
                },
                {
                    "Bounded": True,
                    "Operator": 1001,
                    "Property": "Start Date",
                    "Removable": False,
                    "Values": {"Number": 1, "Unit": 16384},
                },
            ],
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    }

def find(uuid, kind):
    return action("is.workflow.actions.filter.health.quantity", {
        "UUID": uuid,
        "WFContentItemFilter": health_filter(kind),
    })

def details(uuid, source):
    return action("is.workflow.actions.properties.health.quantity", {
        "UUID": uuid,
        "WFContentItemPropertyName": "Value",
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

actions = [
    find(FSTEP, "Steps"),
    details(DSTEP, FSTEP),
    find(FCAL, "Active Calories"),
    details(DCAL, FCAL),
    action("is.workflow.actions.downloadurl", {
        "UUID": HTTP,
        "WFURL": UPLOAD_URL,
        "WFHTTPMethod": "POST",
        "WFHTTPBodyType": "JSON",
        "WFHTTPHeaders": header_dict([
            header_item("Content-Type", "application/json"),
        ]),
        "WFJSONValues": {
            "Value": {
                "WFDictionaryFieldValueItems": [
                    json_item("steps", DSTEP, "Details of Health Samples"),
                    json_item("active_energy_kcal", DCAL, "Details of Health Samples"),
                ]
            },
            "WFSerializationType": "WFDictionaryFieldValue",
        },
    }),
    action("is.workflow.actions.showresult", {"Text": token_string(HTTP, "Contents of URL")}),
]

root = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowClientRelease": "26A0000a",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 61440, "WFWorkflowIconStartColor": 4282601983},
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
