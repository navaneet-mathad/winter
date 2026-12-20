"""CloudFormation custom resource: prepares data when the stack is created or its DataVersion changes.
Removes the old generated sample shelters, adds risk-zone areas, then starts the real-data sync,
the cold-wave check and the first briefing. Lets the app deploy from the AWS console alone."""
from __future__ import annotations

import json
import os
import random
import urllib.request
from decimal import Decimal

import boto3

import seed as data  # copy of scripts/seed.py (constants + city_layout)


def respond(event, context, status, reason=""):
    body = json.dumps({
        "Status": status, "Reason": reason or f"See CloudWatch log stream {context.log_stream_name}",
        "PhysicalResourceId": "raat-basera-seed", "StackId": event["StackId"],
        "RequestId": event["RequestId"], "LogicalResourceId": event["LogicalResourceId"], "Data": {},
    }).encode()
    req = urllib.request.Request(event["ResponseURL"], data=body, method="PUT",
                                 headers={"Content-Type": "", "Content-Length": str(len(body))})
    urllib.request.urlopen(req, timeout=15)  # noqa: S310 (CloudFormation presigned URL)


def seed_all() -> dict:
    """Version 2: remove the generated sample shelters (never real), keep risk-zone areas for the
    risk map, then load real shelters from the DUSIB public report via the sync function."""
    ddb = boto3.resource("dynamodb")
    shelters = ddb.Table(os.environ["SHELTERS_TABLE"])
    state = ddb.Table(os.environ["STATE_TABLE"])
    removed = 0
    scan = {"ProjectionExpression": "shelterId, isSampleData, sourceName"}
    resp = shelters.scan(**scan)
    items = resp.get("Items", [])
    while "LastEvaluatedKey" in resp:
        resp = shelters.scan(ExclusiveStartKey=resp["LastEvaluatedKey"], **scan)
        items.extend(resp.get("Items", []))
    with shelters.batch_writer() as bw:
        for it in items:
            if it.get("isSampleData") or (not it.get("sourceName")):
                bw.delete_item(Key={"shelterId": it["shelterId"]})
                removed += 1
    d = lambda x: Decimal(str(x))
    rng = random.Random(42)
    n_zones = 0
    for city in data.CITIES:
        pk = f"zones#{city['id']}"
        if state.get_item(Key={"pk": pk}).get("Item"):
            continue
        zones = data.ZONES if city["id"] == "delhi" else data.city_layout(city, rng)[1]
        state.put_item(Item={"pk": pk, "city": city["id"], "zones": [
            {"zoneId": z, "name": n, "lat": d(la), "lng": d(lo)} for z, n, la, lo in zones]})
        n_zones += len(zones)
    lam = boto3.client("lambda")
    for fn in ("SYNC_FUNCTION", "COLDWAVE_FUNCTION", "BRIEFING_FUNCTION"):
        if os.environ.get(fn):
            lam.invoke(FunctionName=os.environ[fn], InvocationType="Event", Payload=b"{}")
    return {"removedSampleShelters": removed, "zonesAdded": n_zones}


def handler(event, context):
    print(json.dumps({"requestType": event.get("RequestType")}))
    try:
        if event.get("RequestType") in ("Create", "Update"):
            print(json.dumps({"seeded": seed_all()}))
        respond(event, context, "SUCCESS")
    except Exception as exc:  # always answer CloudFormation, or the stack hangs for an hour
        print(json.dumps({"error": repr(exc)}))
        try:
            respond(event, context, "FAILED", str(exc)[:200])
        except Exception as exc2:
            print(json.dumps({"respond_error": repr(exc2)}))
