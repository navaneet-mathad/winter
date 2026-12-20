"""Volunteer API (Cognito JWT required): live feed, accept -> picked up -> QR check-in at shelter."""
from __future__ import annotations

import json
import os

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from boto3.dynamodb.conditions import Attr

from rbc_common import (
    ACTIVE_STATUSES, city_param, client, error, iso_hours_ago, log, now_iso, parse_body,
    public_shelter, reports_table, response, scan_all, shelters_table,
)

FEED_FIELDS = ["reportId", "status", "city", "lat", "lng", "note", "createdAt", "updatedAt", "urgency",
               "urgencyReason", "summary", "photoObservations", "transcript", "transcriptLanguage",
               "temperatureC", "facesBlurred", "assignedShelterId", "assignedShelterName",
               "assignedShelterDistanceKm", "triageSource", "volunteerId", "volunteerEmail",
               "acceptedAt", "pickedUpAt", "shelteredAt", "kind", "need", "people", "phone", "shelterResponse",
               "shelterRespondedAt"]


def handler(event, _context):
    route = event.get("routeKey", "")
    claims = (event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {}))
    user = {"id": claims.get("sub", ""), "email": claims.get("email", "")}
    if not user["id"]:
        return error(401, "Sign in required")
    try:
        if route == "GET /reports":
            return list_reports(city_param(event))
        if route == "PATCH /reports/{id}":
            return update_report(event["pathParameters"]["id"], parse_body(event), user)
        if route == "GET /shelters/codes":
            return shelter_codes(city_param(event))
        if route == "POST /briefing":
            return run_briefing(user, city_param(event, parse_body(event)))
        return error(404, "Not found")
    except ValueError as exc:
        return error(400, str(exc))
    except Exception as exc:  # pragma: no cover
        log("unhandled error", route=route, error=repr(exc))
        return error(500, "Something went wrong")


# ------------------------------------------------------------------ feed
def _photo_url(key: str) -> str:
    return client("s3").generate_presigned_url(
        "get_object", Params={"Bucket": os.environ["MEDIA_BUCKET"], "Key": key}, ExpiresIn=600)


def list_reports(city: str) -> dict:
    tbl = reports_table()
    in_city = Attr("city").eq(city)
    items: list[dict] = []
    for status in ACTIVE_STATUSES:
        resp = tbl.query(IndexName="byStatus", KeyConditionExpression=Key("status").eq(status)
                         & Key("createdAt").gte(iso_hours_ago(72)), FilterExpression=in_city)
        items.extend(resp.get("Items", []))
    done = tbl.query(IndexName="byStatus", KeyConditionExpression=Key("status").eq("at_shelter")
                     & Key("createdAt").gte(iso_hours_ago(24)), FilterExpression=in_city,
                     ScanIndexForward=False)
    items.extend(done.get("Items", [])[:25])

    feed = []
    for it in items:
        row = {k: it[k] for k in FEED_FIELDS if k in it}
        row.pop("volunteerEmail", None)
        # Volunteers only ever see the face-blurred copy, never the raw upload.
        if it.get("blurredPhotoKey"):
            row["photoUrl"] = _photo_url(it["blurredPhotoKey"])
        feed.append(row)
    order = {s: i for i, s in enumerate(["triaged", "open", "accepted", "picked_up", "at_shelter"])}
    feed.sort(key=lambda r: (order.get(r["status"], 9), -int(r.get("urgency", 0)), r["createdAt"]))
    return response(200, {"reports": feed})


# ------------------------------------------------------------------ status changes
def update_report(report_id: str, body: dict, user: dict) -> dict:
    action = body.get("action")
    tbl = reports_table()
    ts = now_iso()
    try:
        if action == "accept":
            tbl.update_item(
                Key={"reportId": report_id},
                UpdateExpression="SET #s = :accepted, volunteerId = :v, volunteerEmail = :e, "
                                 "acceptedAt = :t, updatedAt = :t",
                ConditionExpression="attribute_exists(reportId) AND #s IN (:open, :triaged)",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":accepted": "accepted", ":v": user["id"],
                                           ":e": user["email"], ":t": ts, ":open": "open",
                                           ":triaged": "triaged"},
            )
        elif action == "release":
            tbl.update_item(
                Key={"reportId": report_id},
                UpdateExpression="SET #s = :triaged, updatedAt = :t REMOVE volunteerId, volunteerEmail, acceptedAt",
                ConditionExpression="#s = :accepted AND volunteerId = :v",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":triaged": "triaged", ":accepted": "accepted",
                                           ":v": user["id"], ":t": ts},
            )
        elif action == "picked_up":
            tbl.update_item(
                Key={"reportId": report_id},
                UpdateExpression="SET #s = :picked, pickedUpAt = :t, updatedAt = :t",
                ConditionExpression="#s = :accepted AND volunteerId = :v",
                ExpressionAttributeNames={"#s": "status"},
                ExpressionAttributeValues={":picked": "picked_up", ":accepted": "accepted",
                                           ":v": user["id"], ":t": ts},
            )
        elif action == "checkin":
            return check_in(report_id, body, user, ts)
        else:
            raise ValueError("action must be accept, release, picked_up or checkin")
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return error(409, "This report was already updated by someone else. Refresh.")
        raise
    log("report updated", reportId=report_id, action=action, volunteer=user["id"])
    return response(200, {"ok": True, "reportId": report_id, "action": action})


def check_in(report_id: str, body: dict, user: dict, ts: str) -> dict:
    """Scanning the shelter's QR proves arrival. Report closes and a bed is taken, atomically."""
    raw = (body.get("qr") or "").strip()
    # QR format: RBC|<shelterId>|<code>. Manual entry: shelterId + code fields.
    if raw.startswith("RBC|") and raw.count("|") == 2:
        _, shelter_id, code = raw.split("|")
    else:
        shelter_id, code = body.get("shelterId", ""), body.get("code", "")
    code = code.strip().upper()
    if not shelter_id or not code:
        raise ValueError("Scan the shelter QR code or enter the shelter code")

    shelter = shelters_table().get_item(Key={"shelterId": shelter_id}).get("Item")
    if not shelter or shelter.get("checkinCode", "").upper() != code:
        return error(403, "That QR code / shelter code is not valid")

    if shelter.get("occupied") is not None:
        # A bed is taken: the known count goes up by one (never past capacity).
        shelter_update = {"Update": {
            "TableName": os.environ["SHELTERS_TABLE"],
            "Key": {"shelterId": {"S": shelter_id}},
            "UpdateExpression": "SET #occ = #occ + :one, lastCheckinAt = :t",
            "ConditionExpression": "#occ < #cap",
            "ExpressionAttributeNames": {"#occ": "occupied", "#cap": "capacity"},
            "ExpressionAttributeValues": {":one": {"N": "1"}, ":t": {"S": ts}},
        }}
    else:
        # Occupancy was never reported: record the arrival, but don't make up a bed count.
        shelter_update = {"Update": {
            "TableName": os.environ["SHELTERS_TABLE"],
            "Key": {"shelterId": {"S": shelter_id}},
            "UpdateExpression": "SET lastCheckinAt = :t",
            "ExpressionAttributeValues": {":t": {"S": ts}},
        }}
    try:
        client("dynamodb").transact_write_items(TransactItems=[
            {"Update": {
                "TableName": os.environ["REPORTS_TABLE"],
                "Key": {"reportId": {"S": report_id}},
                "UpdateExpression": "SET #s = :done, shelteredAt = :t, updatedAt = :t, "
                                    "shelteredAtId = :sid, assignedShelterName = :sname",
                "ConditionExpression": "#s IN (:accepted, :picked) AND volunteerId = :v",
                "ExpressionAttributeNames": {"#s": "status"},
                "ExpressionAttributeValues": {
                    ":done": {"S": "at_shelter"}, ":t": {"S": ts}, ":sid": {"S": shelter_id},
                    ":sname": {"S": shelter["name"]}, ":accepted": {"S": "accepted"},
                    ":picked": {"S": "picked_up"}, ":v": {"S": user["id"]},
                },
            }},
            shelter_update,
        ])
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "TransactionCanceledException":
            reasons = [r.get("Code") for r in exc.response.get("CancellationReasons", [])]
            if len(reasons) > 1 and reasons[1] == "ConditionalCheckFailed":
                return error(409, f"{shelter['name']} is full. Pick another shelter.")
            return error(409, "This report can't be checked in (accept it first).")
        raise
    log("checked in", reportId=report_id, shelterId=shelter_id, volunteer=user["id"])
    return response(200, {"ok": True, "reportId": report_id, "shelter": shelter["name"]})


# ------------------------------------------------------------------ shelter QR codes, briefing
def shelter_codes(city: str) -> dict:
    rows = []
    for s in scan_all(shelters_table(), FilterExpression=Attr("city").eq(city)):
        row = public_shelter(s)
        row["checkinCode"] = s.get("checkinCode", "")
        row["qr"] = f"RBC|{s['shelterId']}|{s.get('checkinCode', '')}"
        rows.append(row)
    rows.sort(key=lambda r: r["name"])
    return response(200, {"shelters": rows})


def run_briefing(user: dict, city: str) -> dict:
    """Kick off the briefing agent for one city in the background; the UI polls GET /briefing."""
    client("lambda").invoke(
        FunctionName=os.environ["BRIEFING_FUNCTION"],
        InvocationType="Event",
        Payload=json.dumps({"requestedBy": user["email"] or user["id"], "city": city}).encode(),
    )
    return response(202, {"ok": True, "message": "Briefing agent started. Ready in ~30 seconds."})
