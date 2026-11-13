#!/usr/bin/env python3
# Diagnostic shortcut: find 10 step samples and show the list + sum.
import plistlib
from pathlib import Path

FIND = "F1111111-1111-4111-8111-111111111111"
STATS = "F2222222-2222-4222-8222-222222222222"
SHOW1 = "F3333333-3333-4333-8333-333333333333"
SHOW2 = "F4444444-4444-4444-8444-444444444444"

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

find = action("is.workflow.actions.filter.health.quantity", {
    "UUID": FIND,
    "WFContentItemLimitEnabled": True,
    "WFContentItemLimitNumber": 10,
    "WFContentItemFilter": {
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
                            "Value": "Steps",
                            "WFSerializationType": "WFStringSubstitutableState",
                        }
                    },
                }
            ],
        },
        "WFSerializationType": "WFContentPredicateTableTemplate",
    },
})

actions = [
    find,
    action("is.workflow.actions.showresult", {"Text": token_string(FIND, "Health Samples")}),
    action("is.workflow.actions.statistics", {
        "UUID": STATS,
        "WFInput": attachment(FIND, "Health Samples"),
        "WFStatisticsOperation": "Sum",
    }),
    action("is.workflow.actions.showresult", {"Text": token_string(STATS, "Statistics")}),
]

root = {
    "WFWorkflowActions": actions,
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowClientRelease": "26A0000a",
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 61440, "WFWorkflowIconStartColor": 4282601983},
    "WFWorkflowName": "LifeOS健康诊断",
    "WFWorkflowImportQuestions": [],
    "WFWorkflowTypes": [],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowHasOutputFallback": False,
}

out = Path(__file__).resolve().parent.parent / "LifeOS健康诊断.shortcut"
with out.open("wb") as f:
    plistlib.dump(root, f, fmt=plistlib.FMT_BINARY)
print(out)
print(out.stat().st_size)
