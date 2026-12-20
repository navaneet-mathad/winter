"""Public (no login) API: anyone can report, track a report, and see shelters, stats and tonight's risk."""
from __future__ import annotations

import os
import re
import uuid
from datetime import timedelta
from decimal import Decimal

import json
import urllib.parse
import urllib.request

from boto3.dynamodb.conditions import Attr, Key

from rbc_common import (
    CATEGORIES, CITIES, CITY_BY_ID, city_param, client, error, free_beds, history_table, iso_hours_ago,
    log, nearest_city, now, now_iso, parse_body, public_shelter, reports_table, response, scan_all,
    shelters_table, state_key, state_table, to_ddb,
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
TRACK_FIELDS = ["reportId", "status", "kind", "city", "createdAt", "updatedAt", "urgency", "assignedShelterId",
                "assignedShelterName", "assignedShelterDistanceKm", "shelterResponse", "acceptedAt", "pickedUpAt",
                "shelteredAt", "closedReason"]
PHONE_RE = re.compile(r"^[6-9]\d{9}$")
PIN_RE = re.compile(r"^[1-9]\d{5}$")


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
            return list_shelters(event)
        if route == "GET /shelters/{id}":
            return shelter_detail(event["pathParameters"]["id"])
        if route == "GET /overview":
            return overview()
        if route == "GET /geocode":
            return geocode(event.get("queryStringParameters") or {})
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


def create_report(body: dict, reporter: dict | None = None) -> dict:
    """A request for help: for someone else seen sleeping out in the cold (kind=other, anonymous is fine)
    or for yourself (kind=self, a phone number lets the shelter or a volunteer call back)."""
    lat = _coord(body.get("lat"), -90, 90, "lat")
    lng = _coord(body.get("lng"), -180, 180, "lng")
    note = (body.get("note") or "").strip()[:500]
    kind = body.get("kind") or "other"
    if kind not in ("other", "self"):
        raise ValueError("kind must be 'other' or 'self'")
    need = body.get("need") or "general"
    if need not in CATEGORIES:
        raise ValueError("Unknown shelter type")
    people = body.get("people", 1)
    try:
        people = int(people)
    except (TypeError, ValueError) as exc:
        raise ValueError("Number of people must be a number") from exc
    if not 1 <= people <= 20:
        raise ValueError("Number of people must be between 1 and 20")
    phone = re.sub(r"\D", "", str(body.get("phone") or ""))[-10:]
    if phone and not PHONE_RE.match(phone):
        raise ValueError("Enter a 10-digit Indian mobile number, or leave it empty")
    city = nearest_city(float(lat), float(lng))
    item = {
        "city": city["id"],
        "reportId": str(uuid.uuid4()),
        "status": "open",
        "kind": kind,
        "need": need,
        "people": people,
        "lat": lat,
        "lng": lng,
        "note": note,
        "uiLanguage": (body.get("uiLanguage") or "en")[:5],
        "createdAt": now_iso(),
        "updatedAt": now_iso(),
        "expiresAt": int(now().timestamp()) + 30 * 24 * 3600,
    }
    if phone:
        item["phone"] = phone
    if reporter:
        item["reporterId"] = reporter["id"]
    for field, pattern in KEY_RE.items():
        value = body.get(field)
        if value:
            if not pattern.match(value):
                raise ValueError(f"Invalid {field}")
            item[field] = value
    if kind == "other" and not (note or item.get("photoKey") or item.get("audioKey")):
        raise ValueError("Add a photo, a voice note or a short description")
    reports_table().put_item(Item=item)
    log("report created", reportId=item["reportId"], kind=kind, hasPhoto="photoKey" in item,
        hasAudio="audioKey" in item, signedIn=bool(reporter))
    return response(201, {"reportId": item["reportId"], "status": "open"})


def track_report(report_id: str) -> dict:
    """Reporter's tracking page. Only non-sensitive progress fields are returned."""
    item = reports_table().get_item(Key={"reportId": report_id}).get("Item")
    if not item:
        return error(404, "Report not found")
    return response(200, {k: item[k] for k in TRACK_FIELDS if k in item})


# ------------------------------------------------------------------ shelters, state, stats
def list_shelters(event: dict) -> dict:
    """Shelters of one city (or every city with city=all), optionally of one category."""
    qs = event.get("queryStringParameters") or {}
    if (qs.get("city") or "").lower() == "all":
        rows = scan_all(shelters_table())
    else:
        city = city_param(event)
        rows = scan_all(shelters_table(), FilterExpression=Attr("city").eq(city))
    category = (qs.get("category") or "").lower()
    if category:
        if category not in CATEGORIES:
            raise ValueError("Unknown category")
        rows = [r for r in rows if r.get("category", "general") == category]
    shelters = [public_shelter(s) for s in rows if s.get("status", "active") == "active"]
    shelters.sort(key=lambda s: s["name"])
    sync = state_table().get_item(Key={"pk": "sync#dusib"}).get("Item") or {}
    return response(200, {"shelters": shelters, "sync": _sync_info(sync)})


def _sync_info(sync: dict) -> dict:
    return {k: sync[k] for k in ["ok", "lastRunAt", "finishedAt", "sourceUpdatedAt", "source", "lastErrorAt"]
            if k in sync}


def shelter_detail(shelter_id: str) -> dict:
    if not re.match(r"^[a-z0-9-]{2,64}$", shelter_id or ""):
        return error(404, "Shelter not found")
    item = shelters_table().get_item(Key={"shelterId": shelter_id}).get("Item")
    if not item:
        return error(404, "Shelter not found")
    since = (now() - timedelta(days=30)).date().isoformat()
    hist = history_table().query(KeyConditionExpression=Key("shelterId").eq(shelter_id) & Key("date").gte(since))
    history = [{"date": h["date"], "occupied": int(h["occupied"]), "capacity": int(h["capacity"]),
                "source": h.get("source", "")} for h in hist.get("Items", [])]
    history.sort(key=lambda h: h["date"])
    sync = state_table().get_item(Key={"pk": "sync#dusib"}).get("Item") or {}
    return response(200, {"shelter": public_shelter(item), "history": history, "sync": _sync_info(sync)})


def overview() -> dict:
    """Country-wide numbers for the landing page. Only real, reported data is counted."""
    rows = [s for s in scan_all(shelters_table()) if s.get("status", "active") == "active"]
    cities: dict[str, dict] = {}
    for s in rows:
        c = cities.setdefault(s["city"], {"city": s["city"], "name": CITY_BY_ID.get(s["city"], {}).get("name", s["city"]),
                                          "shelters": 0, "capacity": 0, "reportedShelters": 0,
                                          "reportedOccupied": 0, "reportedCapacity": 0, "latestNight": None})
        c["shelters"] += 1
        c["capacity"] += int(s.get("capacity", 0))
        if s.get("occupied") is not None:
            c["reportedShelters"] += 1
            c["reportedOccupied"] += int(s["occupied"])
            c["reportedCapacity"] += int(s.get("capacity", 0))
            night = s.get("occupancyNight") or (s.get("occupancyAsOf") or "")[:10]
            if night and (c["latestNight"] is None or night > c["latestNight"]):
                c["latestNight"] = night
    since = iso_hours_ago(24)
    reported = sheltered = 0
    for status in ["open", "triaged", "accepted", "picked_up", "at_shelter"]:
        resp = reports_table().query(IndexName="byStatus", Select="COUNT",
                                     KeyConditionExpression=Key("status").eq(status) & Key("createdAt").gte(since))
        reported += resp.get("Count", 0)
        if status == "at_shelter":
            sheltered = resp.get("Count", 0)
    sync = state_table().get_item(Key={"pk": "sync#dusib"}).get("Item") or {}
    return response(200, {
        "cities": sorted(cities.values(), key=lambda c: -c["shelters"]),
        "totals": {"shelters": len(rows), "capacity": sum(int(s.get("capacity", 0)) for s in rows),
                   "citiesWithShelters": len(cities), "citiesCovered": len(CITIES),
                   "reportsLast24h": reported, "shelteredLast24h": sheltered},
        "sync": _sync_info(sync), "generatedAt": now_iso(),
    })


NOMINATIM = "https://nominatim.openstreetmap.org/search"


def geocode(qs: dict) -> dict:
    """Place name or PIN code -> map point, via OpenStreetMap Nominatim (cached, India only)."""
    pin = (qs.get("pin") or "").strip()
    q = (qs.get("q") or "").strip()[:80]
    if pin:
        if not PIN_RE.match(pin):
            raise ValueError("A PIN code has 6 digits")
        params = {"postalcode": pin, "country": "India"}
    elif len(q) >= 3:
        params = {"q": q, "countrycodes": "in"}
    else:
        raise ValueError("Type a place name or a 6-digit PIN code")
    key = "geo#" + json.dumps(params, sort_keys=True).lower()
    cached = state_table().get_item(Key={"pk": key}).get("Item")
    if cached and cached.get("cachedAt", "") >= iso_hours_ago(24 * 30):
        return response(200, {"results": cached.get("results", [])})
    params.update({"format": "jsonv2", "limit": 5, "addressdetails": 1})
    req = urllib.request.Request(f"{NOMINATIM}?{urllib.parse.urlencode(params)}", headers={
        "User-Agent": "RaatBaseraConnect/2.0 (github.com/navaneet-mathad/winter)", "Accept-Language": "en"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:  # noqa: S310 (fixed https host)
            data = json.loads(resp.read().decode())
    except Exception as exc:
        log("geocode failed", error=repr(exc))
        return error(502, "Location search is not available right now. Use 'Near me' or pick a city.")
    results = []
    for d in data[:5]:
        lat, lng = float(d["lat"]), float(d["lon"])
        results.append({"name": d.get("display_name", "")[:160], "lat": round(lat, 6), "lng": round(lng, 6),
                        "city": nearest_city(lat, lng)["id"]})
    state_table().put_item(Item=to_ddb({"pk": key, "results": results, "cachedAt": now_iso()}))
    return response(200, {"results": results})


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
        "freeBeds": sum(free_beds(s) for s in shelters if s.get("occupied") is not None),
        "shelters": len(shelters),
        "reportedShelters": sum(1 for s in shelters if s.get("occupied") is not None),
        "generatedAt": now_iso(),
    })


__all__ = ["handler", "to_ddb", "create_report"]
