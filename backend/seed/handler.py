"""CloudFormation custom resource: load sample shelters + risk zones for all cities when the stack
is created, then run the first cold-wave check and briefing. Lets the whole app deploy from the AWS
console without CloudShell or a local CLI."""
from __future__ import annotations

import json
import os
import random
import secrets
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
    ddb = boto3.resource("dynamodb")
    shelters = ddb.Table(os.environ["SHELTERS_TABLE"])
    state = ddb.Table(os.environ["STATE_TABLE"])
    rng = random.Random(42)
    d = lambda x: Decimal(str(x))
    n_shelters = n_zones = 0
    with shelters.batch_writer(overwrite_by_pkeys=["shelterId"]) as bw:
        for city in data.CITIES:
            if city["id"] == "delhi":
                rows = [(f"dl-{i:02d}", n, a, la, lo, c) for i, (n, a, la, lo, c) in enumerate(data.SHELTERS, 1)]
                zones = data.ZONES
            else:
                rows, zones = data.city_layout(city, rng)
            for sid, name, area, lat, lng, cap in rows:
                bw.put_item(Item={
                    "shelterId": sid, "city": city["id"], "name": f"{name} (sample)", "area": area,
                    "lat": d(lat), "lng": d(lng), "capacity": cap,
                    "occupied": int(cap * rng.uniform(0.55, 0.97)),
                    "checkinCode": secrets.token_hex(3).upper(), "isSampleData": True,
                })
                n_shelters += 1
            state.put_item(Item={"pk": f"zones#{city['id']}", "city": city["id"], "zones": [
                {"zoneId": z, "name": n, "lat": d(la), "lng": d(lo)} for z, n, la, lo in zones]})
            n_zones += len(zones)
    lam = boto3.client("lambda")
    for fn in ("COLDWAVE_FUNCTION", "BRIEFING_FUNCTION"):
        lam.invoke(FunctionName=os.environ[fn], InvocationType="Event", Payload=b"{}")
    return {"shelters": n_shelters, "zones": n_zones}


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
