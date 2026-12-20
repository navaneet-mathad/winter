"""Signed-in API (Cognito JWT). Every route checks the caller's role on the server.

Roles: citizen (everyone who signs in), volunteer, shelter_admin (for named shelters) and gov_admin.
Roles are stored in the Members table and granted only by a government admin. The first government
admin comes from the ADMIN_EMAILS setting (verified email addresses only).
"""
from __future__ import annotations

import re
import secrets
import uuid
from datetime import datetime, timedelta

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

import public
import volunteer
from rbc_common import (
    CATEGORIES, CITY_BY_ID, Forbidden, can_manage_shelter, city_param, current_member, error, free_beds,
    has_location, history_table, iso_hours_ago, log, members_table, nearest_shelters, now, now_iso,
    parse_body, public_shelter, record_history, reports_table, require, response, scan_all,
    shelters_table, to_ddb,
)

PHONE_RE = re.compile(r"^[6-9]\d{9}$")
HOURS_RE = re.compile(r"^[\w :.,\-–/]{0,60}$")
FACILITIES = ["blankets", "beds", "drinking_water", "toilets", "bathing", "meals", "tea", "medical",
              "lockers", "heating", "wheelchair", "women_staff", "child_friendly", "electricity", "cctv"]
OVERCROWDED_AT = 0.95
STALE_AFTER_HOURS = 48


def handler(event, _context):
    route = event.get("routeKey", "")
    try:
        me = current_member(event)
        if not me:
            return error(401, "Sign in required")
        body = parse_body(event) if event.get("body") else {}
        path = event.get("pathParameters") or {}

        # ---------------- everyone signed in (citizen)
        if route == "GET /me":
            return get_me(me)
        if route == "PATCH /me":
            return update_me(me, body)
        if route == "POST /me/role-request":
            return request_role(me, body)
        if route == "GET /me/reports":
            return my_reports(me)
        if route == "POST /me/reports":
            return public.create_report(body, reporter=me)

        # ---------------- volunteers
        user = {"id": me["id"], "email": me["email"]}
        if route == "GET /reports":
            require(me, "volunteer", "gov_admin")
            return volunteer.list_reports(city_param(event))
        if route == "PATCH /reports/{id}":
            require(me, "volunteer", "gov_admin")
            return volunteer.update_report(path["id"], body, user)
        if route == "GET /me/volunteering":
            require(me, "volunteer", "gov_admin")
            return my_volunteering(me)
        if route == "POST /briefing":
            require(me, "volunteer", "gov_admin")
            return volunteer.run_briefing(user, city_param(event, body))

        # ---------------- shelter admins
        if route == "GET /manage/shelters":
            require(me, "shelter_admin", "gov_admin")
            return managed_shelters(me, event)
        if route == "PATCH /manage/shelters/{id}":
            require(me, "shelter_admin", "gov_admin")
            return update_shelter(me, path["id"], body)
        if route == "GET /manage/requests":
            require(me, "shelter_admin", "gov_admin")
            return shelter_requests(me, event)
        if route == "POST /manage/requests/{id}":
            require(me, "shelter_admin", "gov_admin")
            return respond_request(me, path["id"], body)
        if route == "GET /shelters/codes":
            require(me, "shelter_admin", "gov_admin")
            return shelter_codes(me, event)

        # ---------------- government admins
        if route == "GET /gov/overview":
            require(me, "gov_admin")
            return gov_overview()
        if route == "GET /gov/trends":
            require(me, "gov_admin")
            return gov_trends(event)
        if route == "GET /gov/members":
            require(me, "gov_admin")
            return list_members()
        if route == "POST /gov/members/{id}":
            require(me, "gov_admin")
            return change_member(me, path["id"], body)
        if route == "POST /gov/shelters":
            require(me, "gov_admin")
            return create_shelter(me, body)
        return error(404, "Not found")
    except Forbidden as exc:
        return error(403, str(exc))
    except ValueError as exc:
        return error(400, str(exc))
    except Exception as exc:  # pragma: no cover - logged for CloudWatch
        log("unhandled error", route=route, error=repr(exc))
        return error(500, "Something went wrong")


# ------------------------------------------------------------------ me
def _ensure_member(me: dict) -> dict:
    item = me["item"]
    if not item:
        item = {"userId": me["id"], "email": me["email"], "roles": [], "shelterIds": [], "createdAt": now_iso()}
        members_table().put_item(Item=item)
    elif me["email"] and item.get("email") != me["email"]:
        members_table().update_item(Key={"userId": me["id"]}, UpdateExpression="SET email = :e",
                                    ExpressionAttributeValues={":e": me["email"]})
    return item


def _me_view(me: dict, item: dict) -> dict:
    return {"id": me["id"], "email": me["email"], "name": item.get("name", ""), "phone": item.get("phone", ""),
            "language": item.get("language", ""), "roles": me["roles"], "shelterIds": me["shelterIds"],
            "roleRequest": item.get("roleRequest")}


def get_me(me: dict) -> dict:
    item = _ensure_member(me)
    view = _me_view(me, item)
    if me["shelterIds"]:
        names = {}
        for sid in me["shelterIds"][:50]:
            s = shelters_table().get_item(Key={"shelterId": sid}).get("Item")
            if s:
                names[sid] = s["name"]
        view["shelterNames"] = names
    return response(200, view)


def update_me(me: dict, body: dict) -> dict:
    _ensure_member(me)
    sets, values = [], {}
    if "name" in body:
        name = re.sub(r"\s+", " ", str(body["name"] or "")).strip()[:80]
        sets.append("#n = :n")
        values[":n"] = name
    if "phone" in body:
        phone = re.sub(r"\D", "", str(body["phone"] or ""))[-10:]
        if phone and not PHONE_RE.match(phone):
            raise ValueError("Enter a 10-digit Indian mobile number, or leave it empty")
        sets.append("phone = :p")
        values[":p"] = phone
    if "language" in body:
        lang = str(body["language"] or "")[:5]
        if lang and not re.match(r"^[a-z]{2}$", lang):
            raise ValueError("Unknown language")
        sets.append("#l = :l")
        values[":l"] = lang
    if not sets:
        raise ValueError("Nothing to update")
    names = {k: v for k, v in {"#n": "name", "#l": "language"}.items() if any(k in x for x in sets)}
    kwargs = {"ExpressionAttributeNames": names} if names else {}
    members_table().update_item(Key={"userId": me["id"]}, UpdateExpression="SET " + ", ".join(sets),
                                ExpressionAttributeValues=values, **kwargs)
    me["item"] = members_table().get_item(Key={"userId": me["id"]}).get("Item") or {}
    return response(200, _me_view(me, me["item"]))


def request_role(me: dict, body: dict) -> dict:
    _ensure_member(me)
    role = body.get("role")
    if role not in ("volunteer", "shelter_admin"):
        raise ValueError("You can ask to be a volunteer or a shelter admin")
    if role in me["roles"] and role != "shelter_admin":
        raise ValueError("You already have this role")
    note = re.sub(r"\s+", " ", str(body.get("note") or "")).strip()[:300]
    req = {"role": role, "note": note, "status": "pending", "requestedAt": now_iso()}
    if role == "shelter_admin":
        sid = str(body.get("shelterId") or "")
        if not shelters_table().get_item(Key={"shelterId": sid}).get("Item"):
            raise ValueError("Choose the shelter you manage")
        req["shelterId"] = sid
    if not note:
        raise ValueError("Tell the admin who you are (organisation, phone or ID) so they can verify you")
    members_table().update_item(Key={"userId": me["id"]}, UpdateExpression="SET roleRequest = :r",
                                ExpressionAttributeValues={":r": req})
    log("role requested", userId=me["id"], role=role)
    return response(200, {"ok": True, "roleRequest": req})


MY_REPORT_FIELDS = public.TRACK_FIELDS + ["need", "people", "note"]


def my_reports(me: dict) -> dict:
    resp = reports_table().query(IndexName="byReporter", KeyConditionExpression=Key("reporterId").eq(me["id"]),
                                 ScanIndexForward=False, Limit=50)
    rows = [{k: it[k] for k in MY_REPORT_FIELDS if k in it} for it in resp.get("Items", [])]
    return response(200, {"reports": rows})


# ------------------------------------------------------------------ shelter admin
def _manageable(me: dict, event: dict) -> list[dict]:
    if "gov_admin" in me["roles"]:
        qs = event.get("queryStringParameters") or {}
        if qs.get("shelterId"):
            s = shelters_table().get_item(Key={"shelterId": qs["shelterId"]}).get("Item")
            return [s] if s else []
        return scan_all(shelters_table(), FilterExpression=Attr("city").eq(city_param(event)))
    out = []
    for sid in me["shelterIds"]:
        s = shelters_table().get_item(Key={"shelterId": sid}).get("Item")
        if s:
            out.append(s)
    return out


def _admin_view(s: dict) -> dict:
    row = public_shelter(s)
    row["checkinCode"] = s.get("checkinCode", "")
    row["qr"] = f"RBC|{s['shelterId']}|{s.get('checkinCode', '')}"
    row["lastCheckinAt"] = s.get("lastCheckinAt")
    return row


def managed_shelters(me: dict, event: dict) -> dict:
    rows = [_admin_view(s) for s in _manageable(me, event)]
    rows.sort(key=lambda r: r["name"])
    out = {"shelters": rows, "facilities": FACILITIES}
    qs = event.get("queryStringParameters") or {}
    if qs.get("shelterId") and rows and can_manage_shelter(me, rows[0]["shelterId"]):
        days = min(400, max(7, int(qs.get("days") or 90)))
        since = (now() - timedelta(days=days)).date().isoformat()
        hist = history_table().query(KeyConditionExpression=Key("shelterId").eq(rows[0]["shelterId"])
                                     & Key("date").gte(since))
        out["history"] = sorted(({"date": h["date"], "occupied": int(h["occupied"]), "capacity": int(h["capacity"]),
                                  "source": h.get("source", "")} for h in hist.get("Items", [])),
                                key=lambda h: h["date"])
    return response(200, out)


def _int_in(value, lo: int, hi: int, name: str) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{name} must be a whole number") from exc
    if not lo <= n <= hi:
        raise ValueError(f"{name} must be between {lo} and {hi}")
    return n


def update_shelter(me: dict, shelter_id: str, body: dict) -> dict:
    if not can_manage_shelter(me, shelter_id):
        raise Forbidden("You can only update the shelters you manage")
    s = shelters_table().get_item(Key={"shelterId": shelter_id}).get("Item")
    if not s:
        return error(404, "Shelter not found")
    gov = "gov_admin" in me["roles"]
    ts = now_iso()
    changed: dict = {}
    capacity = int(s.get("capacity", 0))
    if "capacity" in body:
        if not gov:
            raise Forbidden("Only a government admin can change the official capacity")
        capacity = _int_in(body["capacity"], 1, 5000, "Capacity")
        changed.update({"capacity": capacity, "capacityOverride": True})
    if "occupied" in body:
        occ = _int_in(body["occupied"], 0, max(capacity * 2, capacity + 20), "People staying tonight")
        changed.update({"occupied": occ, "occupancyAsOf": ts, "occupancySource": "shelter_staff",
                        "occupancyUpdatedBy": me["id"]})
        changed.pop("occupancyNight", None)
    if "acceptingNow" in body:
        changed["acceptingNow"] = bool(body["acceptingNow"])
    if "hours" in body:
        hours = str(body["hours"] or "").strip()
        if not HOURS_RE.match(hours):
            raise ValueError("Write opening hours like '24 hours' or '6 pm – 8 am'")
        changed["hours"] = hours
    if "facilities" in body:
        fac = body["facilities"] or []
        if not isinstance(fac, list) or any(f not in FACILITIES for f in fac):
            raise ValueError("Unknown facility")
        changed["facilities"] = sorted(set(fac))
    if "phone" in body:
        phone = re.sub(r"\D", "", str(body["phone"] or ""))[-10:]
        if phone and not PHONE_RE.match(phone):
            raise ValueError("Enter a 10-digit mobile number, or leave it empty")
        changed["phone"] = phone
    if "notes" in body:
        changed["notes"] = re.sub(r"\s+", " ", str(body["notes"] or "")).strip()[:300]
    if gov:
        if "category" in body:
            if body["category"] not in CATEGORIES:
                raise ValueError("Unknown category")
            changed["category"] = body["category"]
        if "status" in body:
            if body["status"] not in ("active", "closed"):
                raise ValueError("Status must be active or closed")
            changed["status"] = body["status"]
        if "lat" in body or "lng" in body:
            lat = public._coord(body.get("lat"), 6, 37.5, "Latitude")
            lng = public._coord(body.get("lng"), 68, 97.5, "Longitude")
            changed.update({"lat": lat, "lng": lng, "locationSource": "admin"})
    if not changed:
        raise ValueError("Nothing to update")
    changed["updatedAt"] = ts
    s.update(to_ddb(changed))
    if "occupancyNight" not in changed and "occupied" in changed:
        s.pop("occupancyNight", None)
    shelters_table().put_item(Item=s)
    if "occupied" in changed:
        record_history(s, changed["occupied"], capacity, "shelter_staff", ts)
    log("shelter updated", audit=True, shelterId=shelter_id, by=me["id"], fields=sorted(changed))
    return response(200, {"shelter": _admin_view(s)})


def shelter_requests(me: dict, event: dict) -> dict:
    ids = {s["shelterId"] for s in _manageable(me, event)}
    rows = []
    for status in ["open", "triaged", "accepted", "picked_up"]:
        resp = reports_table().query(IndexName="byStatus", KeyConditionExpression=Key("status").eq(status)
                                     & Key("createdAt").gte(iso_hours_ago(72)))
        for it in resp.get("Items", []):
            if it.get("assignedShelterId") in ids:
                row = {k: it[k] for k in volunteer.FEED_FIELDS if k in it}
                row.pop("volunteerEmail", None)
                rows.append(row)
    done = reports_table().query(IndexName="byStatus", KeyConditionExpression=Key("status").eq("at_shelter")
                                 & Key("createdAt").gte(iso_hours_ago(24 * 7)), ScanIndexForward=False)
    for it in done.get("Items", []):
        if it.get("shelteredAtId") in ids or it.get("assignedShelterId") in ids:
            rows.append({k: it[k] for k in volunteer.FEED_FIELDS if k in it and k != "volunteerEmail"})
    rows.sort(key=lambda r: r.get("createdAt", ""), reverse=True)
    return response(200, {"requests": rows})


def respond_request(me: dict, report_id: str, body: dict) -> dict:
    decision = body.get("decision")
    if decision not in ("accept", "decline"):
        raise ValueError("decision must be accept or decline")
    rep = reports_table().get_item(Key={"reportId": report_id}).get("Item")
    if not rep:
        return error(404, "Request not found")
    sid = rep.get("assignedShelterId")
    if not sid or not can_manage_shelter(me, sid):
        raise Forbidden("This request is not assigned to a shelter you manage")
    if rep.get("status") not in ("open", "triaged", "accepted", "picked_up"):
        return error(409, "This request is already closed")
    ts = now_iso()
    if decision == "accept":
        reports_table().update_item(
            Key={"reportId": report_id},
            UpdateExpression="SET shelterResponse = :a, shelterRespondedAt = :t, updatedAt = :t",
            ConditionExpression="assignedShelterId = :sid",
            ExpressionAttributeValues={":a": "accepted", ":t": ts, ":sid": sid})
        log("request accepted by shelter", audit=True, reportId=report_id, shelterId=sid, by=me["id"])
        return response(200, {"ok": True, "shelterResponse": "accepted"})

    # Declined: offer the next nearest shelter with free beds (never one that already declined).
    reason = re.sub(r"\s+", " ", str(body.get("reason") or "")).strip()[:200] or "No space"
    declined = set(rep.get("declinedShelterIds") or []) | {sid}
    city_shelters = scan_all(shelters_table(), FilterExpression=Attr("city").eq(rep.get("city", "")))
    nxt = nearest_shelters(float(rep["lat"]), float(rep["lng"]), city_shelters, limit=1, exclude=declined)
    values = {":d": sorted(declined), ":t": ts, ":sid": sid, ":r": reason}
    if nxt:
        n = nxt[0]
        expr = ("SET declinedShelterIds = :d, updatedAt = :t, lastDeclineReason = :r, assignedShelterId = :n, "
                "assignedShelterName = :nn, assignedShelterDistanceKm = :nd REMOVE shelterResponse, shelterRespondedAt")
        values.update({":n": n["shelterId"], ":nn": n["name"], ":nd": to_ddb(n["distanceKm"])})
    else:
        expr = ("SET declinedShelterIds = :d, updatedAt = :t, lastDeclineReason = :r REMOVE assignedShelterId, "
                "assignedShelterName, assignedShelterDistanceKm, shelterResponse, shelterRespondedAt")
    try:
        reports_table().update_item(Key={"reportId": report_id}, UpdateExpression=expr,
                                    ConditionExpression="assignedShelterId = :sid", ExpressionAttributeValues=values)
    except ClientError as exc:
        if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return error(409, "This request was already moved. Refresh.")
        raise
    log("request declined by shelter", audit=True, reportId=report_id, shelterId=sid, by=me["id"],
        next=nxt[0]["shelterId"] if nxt else None)
    return response(200, {"ok": True, "reassignedTo": nxt[0] if nxt else None})


def shelter_codes(me: dict, event: dict) -> dict:
    rows = [_admin_view(s) for s in _manageable(me, event)]
    rows.sort(key=lambda r: r["name"])
    return response(200, {"shelters": rows})


# ------------------------------------------------------------------ government admin
def gov_overview() -> dict:
    shelters = scan_all(shelters_table())
    stale_before = now() - timedelta(hours=STALE_AFTER_HOURS)
    cities: dict[str, dict] = {}
    rows = []
    for s in shelters:
        cap = int(s.get("capacity", 0))
        occ = int(s["occupied"]) if s.get("occupied") is not None else None
        as_of = s.get("occupancyAsOf")
        stale = True
        if as_of:
            try:
                stale = datetime.fromisoformat(as_of) < stale_before
            except ValueError:
                stale = True
        rate = (occ / cap) if (occ is not None and cap) else None
        row = {"shelterId": s["shelterId"], "name": s["name"], "city": s.get("city", ""),
               "area": s.get("area", ""), "category": s.get("category", "general"), "capacity": cap,
               "occupied": occ, "freeBeds": free_beds(s) if occ is not None else None,
               "occupancyRate": round(rate, 3) if rate is not None else None, "occupancyAsOf": as_of,
               "occupancySource": s.get("occupancySource"), "stale": stale, "status": s.get("status", "active"),
               "hasLocation": has_location(s), "sourceName": s.get("sourceName", ""),
               "lat": float(s["lat"]) if has_location(s) else None, "lng": float(s["lng"]) if has_location(s) else None}
        rows.append(row)
        c = cities.setdefault(row["city"], {"city": row["city"], "name": CITY_BY_ID.get(row["city"], {}).get("name", row["city"]),
                                            "shelters": 0, "capacity": 0, "reportedShelters": 0, "occupied": 0,
                                            "reportedCapacity": 0, "overcrowded": 0, "stale": 0})
        c["shelters"] += 1
        c["capacity"] += cap
        if occ is not None:
            c["reportedShelters"] += 1
            c["occupied"] += occ
            c["reportedCapacity"] += cap
            if rate is not None and rate >= OVERCROWDED_AT:
                c["overcrowded"] += 1
        if stale:
            c["stale"] += 1
    since = iso_hours_ago(24 * 7)
    requests = {"byStatus": {}, "byCity": {}, "byKind": {}, "total": 0}
    for status in ["open", "triaged", "accepted", "picked_up", "at_shelter"]:
        resp = reports_table().query(IndexName="byStatus", KeyConditionExpression=Key("status").eq(status)
                                     & Key("createdAt").gte(since), ProjectionExpression="city, kind")
        items = resp.get("Items", [])
        requests["byStatus"][status] = len(items)
        requests["total"] += len(items)
        for it in items:
            requests["byCity"][it.get("city", "?")] = requests["byCity"].get(it.get("city", "?"), 0) + 1
            k = it.get("kind", "other")
            requests["byKind"][k] = requests["byKind"].get(k, 0) + 1
    overcrowded = sorted((r for r in rows if r["occupancyRate"] is not None and r["occupancyRate"] >= OVERCROWDED_AT),
                         key=lambda r: -r["occupancyRate"])
    return response(200, {"shelters": sorted(rows, key=lambda r: (r["city"], r["name"])),
                          "cities": sorted(cities.values(), key=lambda c: -c["shelters"]),
                          "overcrowded": overcrowded, "requests": requests,
                          "thresholds": {"overcrowdedAt": OVERCROWDED_AT, "staleAfterHours": STALE_AFTER_HOURS},
                          "generatedAt": now_iso()})


def list_members() -> dict:
    items = scan_all(members_table())
    rows = [{"userId": m["userId"], "email": m.get("email", ""), "name": m.get("name", ""),
             "roles": sorted(set(m.get("roles") or []) | {"citizen"}), "shelterIds": m.get("shelterIds") or [],
             "roleRequest": m.get("roleRequest"), "createdAt": m.get("createdAt", "")} for m in items]
    rows.sort(key=lambda r: (0 if (r["roleRequest"] or {}).get("status") == "pending" else 1, r["email"]))
    return response(200, {"members": rows})


def change_member(me: dict, user_id: str, body: dict) -> dict:
    action = body.get("action")
    role = body.get("role")
    if action not in ("approve", "reject", "revoke"):
        raise ValueError("action must be approve, reject or revoke")
    if role not in ("volunteer", "shelter_admin", "gov_admin"):
        raise ValueError("Unknown role")
    m = members_table().get_item(Key={"userId": user_id}).get("Item")
    if not m:
        return error(404, "Member not found")
    roles = set(m.get("roles") or [])
    shelter_ids = set(m.get("shelterIds") or [])
    req = m.get("roleRequest") or {}
    if action == "approve":
        roles.add(role)
        if role == "shelter_admin":
            ids = body.get("shelterIds") or ([req["shelterId"]] if req.get("shelterId") else [])
            for sid in ids:
                if not shelters_table().get_item(Key={"shelterId": sid}).get("Item"):
                    raise ValueError(f"Unknown shelter: {sid}")
            if not ids:
                raise ValueError("Pick at least one shelter for this shelter admin")
            shelter_ids |= set(ids)
        if req.get("role") == role:
            req.update({"status": "approved", "decidedAt": now_iso(), "decidedBy": me["email"]})
    elif action == "reject":
        if req.get("role") == role:
            req.update({"status": "rejected", "decidedAt": now_iso(), "decidedBy": me["email"]})
    else:
        if user_id == me["id"] and role == "gov_admin":
            raise ValueError("You can't remove your own admin role")
        roles.discard(role)
        if role == "shelter_admin":
            shelter_ids = set()
    m.update({"roles": sorted(roles), "shelterIds": sorted(shelter_ids)})
    if req:
        m["roleRequest"] = req
    members_table().put_item(Item=m)
    log("member changed", audit=True, userId=user_id, action=action, role=role, by=me["id"], byEmail=me["email"])
    return response(200, {"ok": True, "roles": m["roles"], "shelterIds": m["shelterIds"]})


def create_shelter(me: dict, body: dict) -> dict:
    """Register a verified shelter in any city (for cities without a public data feed)."""
    city = str(body.get("city") or "")
    if city not in CITY_BY_ID:
        raise ValueError("Choose a city")
    name = re.sub(r"\s+", " ", str(body.get("name") or "")).strip()[:120]
    if len(name) < 3:
        raise ValueError("Enter the shelter's name")
    category = body.get("category") or "general"
    if category not in CATEGORIES:
        raise ValueError("Unknown category")
    item = {
        "shelterId": f"{city}-{uuid.uuid4().hex[:8]}", "city": city, "name": name, "category": category,
        "capacity": _int_in(body.get("capacity"), 1, 5000, "Capacity"), "status": "active",
        "checkinCode": secrets.token_hex(3).upper(), "sourceName": "Government admin",
        "createdBy": me["email"] or me["id"], "createdAt": now_iso(), "updatedAt": now_iso(),
        "area": re.sub(r"\s+", " ", str(body.get("area") or "")).strip()[:80],
    }
    if body.get("lat") not in (None, "") or body.get("lng") not in (None, ""):
        item.update({"lat": public._coord(body.get("lat"), 6, 37.5, "Latitude"),
                     "lng": public._coord(body.get("lng"), 68, 97.5, "Longitude"), "locationSource": "admin"})
    phone = re.sub(r"\D", "", str(body.get("phone") or ""))[-10:]
    if phone:
        if not PHONE_RE.match(phone):
            raise ValueError("Enter a 10-digit mobile number, or leave it empty")
        item["phone"] = phone
    shelters_table().put_item(Item={k: v for k, v in item.items() if v not in ("", None)})
    log("shelter created", audit=True, shelterId=item["shelterId"], by=me["id"])
    return response(201, {"shelter": _admin_view(item)})


# ------------------------------------------------------------------ volunteer history
def my_volunteering(me: dict) -> dict:
    """Rescues this volunteer accepted (last 30 days). No reporter details, no exact locations."""
    since = iso_hours_ago(24 * 30)
    items = scan_all(reports_table(), FilterExpression=Attr("volunteerId").eq(me["id"]) & Attr("createdAt").gte(since),
                     ProjectionExpression="reportId, #s, city, createdAt, acceptedAt, pickedUpAt, shelteredAt, "
                                          "assignedShelterName, urgency, kind",
                     ExpressionAttributeNames={"#s": "status"})
    rows = sorted(items, key=lambda r: r.get("createdAt", ""), reverse=True)
    done = sum(1 for r in rows if r.get("status") == "at_shelter")
    return response(200, {"rescues": rows, "summary": {"accepted": len(rows), "reachedShelter": done}})


# ------------------------------------------------------------------ government trends
def gov_trends(event: dict) -> dict:
    """Per-day totals from shelter history (reported counts only) and help requests, for charts."""
    qs = event.get("queryStringParameters") or {}
    days = min(90, max(7, int(qs.get("days") or 30)))
    city = qs.get("city") or ""
    if city and city not in CITY_BY_ID:
        raise ValueError("Unknown city")
    since = (now() - timedelta(days=days)).date().isoformat()
    filt = Attr("date").gte(since)
    if city:
        filt = filt & Attr("city").eq(city)
    hist = scan_all(history_table(), FilterExpression=filt, ProjectionExpression="#d, occupied, #c, city",
                    ExpressionAttributeNames={"#d": "date", "#c": "capacity"})
    byday: dict[str, dict] = {}
    for h in hist:
        d = byday.setdefault(h["date"], {"date": h["date"], "occupied": 0, "capacity": 0, "shelters": 0})
        d["occupied"] += int(h["occupied"])
        d["capacity"] += int(h["capacity"])
        d["shelters"] += 1
    rfilt = Attr("createdAt").gte(iso_hours_ago(24 * days))
    if city:
        rfilt = rfilt & Attr("city").eq(city)
    reps = scan_all(reports_table(), FilterExpression=rfilt, ProjectionExpression="createdAt, #s, kind",
                    ExpressionAttributeNames={"#s": "status"})
    rday: dict[str, dict] = {}
    for r in reps:
        k = r["createdAt"][:10]
        d = rday.setdefault(k, {"date": k, "requests": 0, "reachedShelter": 0})
        d["requests"] += 1
        if r.get("status") == "at_shelter":
            d["reachedShelter"] += 1
    return response(200, {"days": days, "city": city or None,
                          "occupancy": sorted(byday.values(), key=lambda x: x["date"]),
                          "requests": sorted(rday.values(), key=lambda x: x["date"])})
