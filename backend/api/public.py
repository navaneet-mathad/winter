"""Public (no login) API: anyone can report, track a report, and see shelters, stats and tonight's risk."""
from __future__ import annotations

import os
import re
import uuid
from decimal import Decimal

from boto3.dynamodb.conditions import Key

from boto3.dynamodb.conditions import Attr

from rbc_common import (
    CITIES, city_param, client, error, free_beds, iso_hours_ago, log, nearest_city, now, now_iso,
    parse_body, public_shelter, reports_table, response, scan_all, shelters_table, state_key,
    state_table, to_ddb,
)

UPLOAD_KINDS = {
    # kind: (allowed content types -> file extension, max bytes, key prefix)
    "photo": ({"image/jpeg": "jpg"}, 5 * 1024 * 1024, "raw"),
    "audio": ({"audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg", "audio/mpeg": "mp3"},
              4 * 1024 * 1024, "audio"),
}
KEY_RE = {
    "photoKey": re.compile(r"^raw/[0-9a-f-]{36}\.jpg$"),
    "audioKey": re.compile(r"^audio/[0-9a-f-]{36}\.(webm|mp4|ogg|mp3)$"),
}
TRACK_FIELDS = ["reportId", "status", "city", "createdAt", "updatedAt", "urgency", "assignedShelterName",
                "acceptedAt", "pickedUpAt", "shelteredAt"]


def handler(event, _context):
    route = event.get("routeKey", "")
    try:
        if route == "POST /uploads":
            return create_upload(parse_body(event))
        if route == "POST /reports":
            return create_report(parse_body(event))
        if route == "GET /track/{id}":
            return track_report(event["pathParameters"]["id"])
        if route == "GET /cities":
            return response(200, {"cities": CITIES})
        if route == "GET /shelters":
            return list_shelters(city_param(event))
        if route == "GET /coldwave":
            return get_state("coldwave", city_param(event))
        if route == "GET /briefing":
            return get_state("briefing", city_param(event))
        if route == "GET /stats":
            return stats(city_param(event))
        return error(404, "Not found")
    except ValueError as exc:
        return error(400, str(exc))
    except Exception as exc:  # pragma: no cover - logged for CloudWatch
        log("unhandled error", route=route, error=repr(exc))
        return error(500, "Something went wrong")


# ------------------------------------------------------------------ uploads
def create_upload(body: dict) -> dict:
    """Return a presigned S3 POST so the browser uploads straight to private S3 (size-limited)."""
    kind = body.get("kind")
    content_type = (body.get("contentType") or "").split(";")[0].strip().lower()
    if kind not in UPLOAD_KINDS:
        raise ValueError("kind must be 'photo' or 'audio'")
    types, max_bytes, prefix = UPLOAD_KINDS[kind]
    if content_type not in types:
        raise ValueError(f"Unsupported content type for {kind}: {content_type}")
    key = f"{prefix}/{uuid.uuid4()}.{types[content_type]}"
    post = client("s3").generate_presigned_post(
        Bucket=os.environ["MEDIA_BUCKET"],
        Key=key,
        Fields={"Content-Type": content_type},
        Conditions=[{"Content-Type": content_type}, ["content-length-range", 1, max_bytes]],
        ExpiresIn=300,
    )
    return response(200, {"key": key, "url": post["url"], "fields": post["fields"]})


# ------------------------------------------------------------------ reports
def _coord(value, lo, hi, name) -> Decimal:
    try:
        f = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} is required") from exc
    if not lo <= f <= hi:
        raise ValueError(f"{name} out of range")
    return Decimal(str(round(f, 6)))


def create_report(body: dict) -> dict:
    lat = _coord(body.get("lat"), -90, 90, "lat")
    lng = _coord(body.get("lng"), -180, 180, "lng")
    note = (body.get("note") or "").strip()[:500]
    city = nearest_city(float(lat), float(lng))
    item = {
        "city": city["id"],
        "reportId": str(uuid.uuid4()),
        "status": "open",
        "lat": lat,
        "lng": lng,
        "note": note,
        "uiLanguage": (body.get("uiLanguage") or "en")[:5],
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
        "expiresAt": int(now().timestamp()) + 30 * 24 * 3600,
    }
    for field, pattern in KEY_RE.items():
        value = body.get(field)
        if value:
            if not pattern.match(value):
                raise ValueError(f"Invalid {field}")
            item[field] = value
    if not (note or item.get("photoKey") or item.get("audioKey")):
        raise ValueError("Add a photo, a voice note or a short description")
    reports_table().put_item(Item=item)
    log("report created", reportId=item["reportId"], hasPhoto="photoKey" in item,
        hasAudio="audioKey" in item)
    return response(201, {"reportId": item["reportId"], "status": "open"})


def track_report(report_id: str) -> dict:
    """Reporter's tracking page. Only non-sensitive progress fields are returned."""
    item = reports_table().get_item(Key={"reportId": report_id}).get("Item")
    if not item:
        return error(404, "Report not found")
    return response(200, {k: item[k] for k in TRACK_FIELDS if k in item})


# ------------------------------------------------------------------ shelters, state, stats
def list_shelters(city: str) -> dict:
    shelters = [public_shelter(s) for s in scan_all(shelters_table(), FilterExpression=Attr("city").eq(city))]
    shelters.sort(key=lambda s: s["name"])
    return response(200, {"shelters": shelters})


def get_state(kind: str, city: str) -> dict:
    pk = state_key(kind, city)
    item = state_table().get_item(Key={"pk": pk}).get("Item") or {"pk": pk, "city": city}
    return response(200, item)


def stats(city: str) -> dict:
    """Live impact counter for one city: last 24 hours of reports + free beds right now."""
    since = iso_hours_ago(24)
    counts = {}
    for status in ["open", "triaged", "accepted", "picked_up", "at_shelter"]:
        resp = reports_table().query(
            IndexName="byStatus",
            KeyConditionExpression=Key("status").eq(status) & Key("createdAt").gte(since),
            FilterExpression=Attr("city").eq(city),
            Select="COUNT",
        )
        counts[status] = resp.get("Count", 0)
    shelters = scan_all(shelters_table(), FilterExpression=Attr("city").eq(city))
    return response(200, {
        "city": city,
        "reportedLast24h": sum(counts.values()),
        "shelteredLast24h": counts["at_shelter"],
        "onTheWay": counts["accepted"] + counts["picked_up"],
        "waiting": counts["open"] + counts["triaged"],
        "freeBeds": sum(free_beds(s) for s in shelters),
        "shelters": len(shelters),
        "generatedAt": now_iso(),
    })


__all__ = ["handler", "to_ddb"]
