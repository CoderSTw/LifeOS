#!/usr/bin/env python3
# Generate LifeOS健康上传.shortcut (v9: both sources, 1-minute dedup on server).
import plistlib
import os
from pathlib import Path

TOKEN = os.environ.get("HEALTH_INGEST_TOKEN", "").strip()
if not TOKEN:
    raise SystemExit("missing HEALTH_INGEST_TOKEN")
UPLOAD_URL = "https://lifeos-mvp.wanglei-lifeos.workers.dev/health/ingest/" + TOKEN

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
SLEEPSOURCE = "L4444444-4444-4444-8444-444444444444"
SLEEPCAT = "L5555555-5555-4555-8555-555555555555"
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
                    "Values": {"Number": 7, "Unit": 16384},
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

actions = [
    find(FSTEP, "Steps"),
    details(VSTEP, FSTEP, "Value"),
    details(SSTEP, FSTEP, "Start Date"),
    details(ESTEP, FSTEP, "End Date"),
    details(SRCSTEP, FSTEP, "Source"),
    find(FCAL, "Active Calories"),
    details(VCAL, FCAL, "Value"),
    details(SCAL, FCAL, "Start Date"),
    details(ECAL, FCAL, "End Date"),
    details(SRCCAL, FCAL, "Source"),
    find(HRFIND, "Resting Heart Rate"),
    details(HRVAL, HRFIND, "Value"),
    details(HRSTART, HRFIND, "Start Date"),
    details(HRSOURCE, HRFIND, "Source"),
    find(SLEEPFIND, "Sleep"),
    details(SLEEPDUR, SLEEPFIND, "Duration"),
    details(SLEEPSTART, SLEEPFIND, "Start Date"),
    details(SLEEPSOURCE, SLEEPFIND, "Source"),
    details(SLEEPCAT, SLEEPFIND, "Value"),
    action("is.workflow.actions.downloadurl", {
        "UUID": HTTP,
        "WFURL": UPLOAD_URL,
        "WFHTTPMethod": "POST",
        "WFHTTPBodyType": "JSON",
        "WFHTTPHeaders": header_dict([header_item("Content-Type", "application/json")]),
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
                    json_item("sleep_sources", SLEEPSOURCE, "Details of Health Samples"),
                    json_item("sleep_categories", SLEEPCAT, "Details of Health Samples"),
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
