"""End-to-end backend tests against mocked AWS (moto). Run: pytest -q"""
from __future__ import annotations

import importlib
import io
import json
import os
import sys
from decimal import Decimal

import boto3
import pytest
from moto import mock_aws

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for sub in ["backend/shared", "backend/api", "backend/sync"]:
    sys.path.insert(0, os.path.join(ROOT, sub))

REGION = "ap-south-1"
FIX = os.path.join(ROOT, "tests", "fixtures")


def load(path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, path))
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture()
def aws(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    for k in ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]:
        monkeypatch.setenv(k, "testing")
    env = {"REPORTS_TABLE": "reports", "SHELTERS_TABLE": "shelters", "STATE_TABLE": "state",
           "MEMBERS_TABLE": "members", "HISTORY_TABLE": "history", "MEDIA_BUCKET": "media",
           "DEFAULT_CITY": "delhi", "COLD_WAVE_THRESHOLD_C": "6", "ADMIN_EMAILS": "boss@gov.in"}
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("BEDROCK_MODEL_ID", raising=False)
    with mock_aws():
        ddb = boto3.client("dynamodb", region_name=REGION)
        ddb.create_table(
            TableName="reports", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"}
                                  for a in ["reportId", "status", "createdAt", "reporterId"]],
            KeySchema=[{"AttributeName": "reportId", "KeyType": "HASH"}],
            GlobalSecondaryIndexes=[
                {"IndexName": "byStatus", "Projection": {"ProjectionType": "ALL"},
                 "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"},
                               {"AttributeName": "createdAt", "KeyType": "RANGE"}]},
                {"IndexName": "byReporter", "Projection": {"ProjectionType": "ALL"},
                 "KeySchema": [{"AttributeName": "reporterId", "KeyType": "HASH"},
                               {"AttributeName": "createdAt", "KeyType": "RANGE"}]}])
        for name, key in [("shelters", "shelterId"), ("state", "pk"), ("members", "userId")]:
            ddb.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                             AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                             KeySchema=[{"AttributeName": key, "KeyType": "HASH"}])
        ddb.create_table(TableName="history", BillingMode="PAY_PER_REQUEST",
                         AttributeDefinitions=[{"AttributeName": "shelterId", "AttributeType": "S"},
                                               {"AttributeName": "date", "AttributeType": "S"}],
                         KeySchema=[{"AttributeName": "shelterId", "KeyType": "HASH"},
                                    {"AttributeName": "date", "KeyType": "RANGE"}])
        boto3.client("s3", region_name=REGION).create_bucket(
            Bucket="media", CreateBucketConfiguration={"LocationConstraint": REGION})
        res = boto3.resource("dynamodb", region_name=REGION)
        put = res.Table("shelters").put_item
        put(Item={"shelterId": "s1", "city": "delhi", "name": "Yamuna Pushta", "area": "Yamuna", "sourceName": "Test",
                  "lat": Decimal("28.656"), "lng": Decimal("77.244"), "capacity": 10, "occupied": 9,
                  "occupancyAsOf": "2026-12-19T06:00:00+05:30", "category": "general", "checkinCode": "ABC123"})
        put(Item={"shelterId": "s2", "city": "delhi", "name": "AIIMS", "area": "AIIMS", "sourceName": "Test",
                  "lat": Decimal("28.567"), "lng": Decimal("77.210"), "capacity": 5, "occupied": 5,
                  "category": "women", "checkinCode": "FULL01"})
        put(Item={"shelterId": "s3", "city": "delhi", "name": "No Pin Shelter", "sourceName": "Test",
                  "capacity": 40, "category": "families", "checkinCode": "NOPIN1"})
        put(Item={"shelterId": "s4", "city": "delhi", "name": "Kashmere Gate", "sourceName": "Test",
                  "lat": Decimal("28.667"), "lng": Decimal("77.228"), "capacity": 50, "occupied": 20,
                  "category": "general", "checkinCode": "KG0001"})
        put(Item={"shelterId": "m1", "city": "mumbai", "name": "Central Mumbai", "sourceName": "Test",
                  "lat": Decimal("19.076"), "lng": Decimal("72.877"), "capacity": 40, "occupied": 10,
                  "checkinCode": "MUM001"})
        res.Table("state").put_item(Item={"pk": "zones#delhi", "zones": [
            {"zoneId": "yp", "name": "Yamuna Pushta", "lat": Decimal("28.6545"), "lng": Decimal("77.245")},
            {"zoneId": "ai", "name": "AIIMS", "lat": Decimal("28.5675"), "lng": Decimal("77.208")}]})
        import rbc_common
        rbc_common.ddb.cache_clear()
        rbc_common.client.cache_clear()
        monkeypatch.setattr(rbc_common, "current_temperature", lambda lat, lng: 4.0)
        yield res


def grant(aws, sub, roles, shelters=()):
    aws.Table("members").put_item(Item={"userId": sub, "email": f"{sub}@x.in", "roles": list(roles),
                                        "shelterIds": list(shelters)})


def call(mod, route, body=None, path=None, sub="vol-1", city=None, qs=None, email=None, verified=True):
    q = dict(qs or {})
    if city:
        q["city"] = city
    claims = {"sub": sub, "email": email or f"{sub}@x.in", "email_verified": "true" if verified else "false"} if sub else {}
    event = {"routeKey": route, "body": json.dumps(body) if body is not None else None,
             "pathParameters": path or {}, "queryStringParameters": q or None,
             "requestContext": {"authorizer": {"jwt": {"claims": claims}}}}
    resp = mod.handler(event, None)
    return resp["statusCode"], json.loads(resp["body"])


def stream(triage, aws, rid):
    from boto3.dynamodb.types import TypeSerializer
    ser = TypeSerializer()
    item = aws.Table("reports").get_item(Key={"reportId": rid})["Item"]
    triage.handler({"Records": [{"dynamodb": {"NewImage": {k: ser.serialize(v) for k, v in item.items()}}}]}, None)
    return aws.Table("reports").get_item(Key={"reportId": rid})["Item"]


def test_full_rescue_flow(aws, monkeypatch):
    public = load("backend/api/public.py", "public")
    app = load("backend/api/app.py", "app")
    triage = load("backend/triage/handler.py", "triage")
    monkeypatch.setattr(triage, "current_temperature", lambda lat, lng: 4.0)
    grant(aws, "vol-1", ["volunteer"])
    grant(aws, "vol-2", ["volunteer"])

    code, up = call(public, "POST /uploads", {"kind": "photo", "contentType": "image/jpeg"})
    assert code == 200 and up["key"].startswith("raw/") and "url" in up
    assert call(public, "POST /reports", {"lat": 28.65})[0] == 400
    assert call(public, "POST /reports", {"lat": 28.65, "lng": 77.2, "note": "x", "phone": "12345"})[0] == 400

    code, rep = call(public, "POST /reports", {"lat": 28.655, "lng": 77.246, "note": "budha aadmi, kambal nahi hai"})
    assert code == 201
    rid = rep["reportId"]
    item = stream(triage, aws, rid)
    assert item["city"] == "delhi" and item["status"] == "triaged" and item["triageSource"] == "rules"
    assert int(item["urgency"]) == 5  # 4 C + elderly + no blanket
    assert item["assignedShelterId"] == "s1"  # s2 is full, s3 has no map pin

    code, feed = call(app, "GET /reports")
    assert code == 200 and feed["reports"][0]["reportId"] == rid
    assert "volunteerEmail" not in feed["reports"][0]

    assert call(app, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid})[0] == 200
    assert call(app, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid}, sub="vol-2")[0] == 409
    assert call(app, "PATCH /reports/{id}", {"action": "picked_up"}, {"id": rid})[0] == 200
    assert call(app, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s1|WRONG"}, {"id": rid})[0] == 403
    assert call(app, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s2|FULL01"}, {"id": rid})[0] == 409
    code, body = call(app, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s1|abc123"}, {"id": rid})
    assert code == 200, body
    assert int(aws.Table("shelters").get_item(Key={"shelterId": "s1"})["Item"]["occupied"]) == 10

    code, track = call(public, "GET /track/{id}", path={"id": rid})
    assert track["status"] == "at_shelter" and "lat" not in track and "note" not in track and "phone" not in track

    code, stats = call(public, "GET /stats")
    assert stats["shelteredLast24h"] == 1 and stats["freeBeds"] == 30  # s4 only; s3 never reported
    code, mstats = call(public, "GET /stats", city="mumbai")
    assert mstats["shelteredLast24h"] == 0 and mstats["freeBeds"] == 30

    # a report in Mumbai lands in Mumbai and is invisible in Delhi's feed
    code, mrep = call(public, "POST /reports", {"lat": 19.08, "lng": 72.88, "note": "man on footpath"})
    assert call(public, "GET /track/{id}", path={"id": mrep["reportId"]})[1]["city"] == "mumbai"
    code, dfeed = call(app, "GET /reports", city="delhi")
    assert mrep["reportId"] not in {r["reportId"] for r in dfeed["reports"]}
    code, mfeed = call(app, "GET /reports", city="mumbai")
    assert [r["reportId"] for r in mfeed["reports"]] == [mrep["reportId"]]


def test_checkin_never_invents_a_bed_count(aws):
    public = load("backend/api/public.py", "public_c")
    app = load("backend/api/app.py", "app_c")
    grant(aws, "vol-1", ["volunteer"])
    code, rep = call(public, "POST /reports", {"lat": 28.6, "lng": 77.2, "note": "cold"})
    rid = rep["reportId"]
    assert call(app, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid})[0] == 200
    code, body = call(app, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s3|NOPIN1"}, {"id": rid})
    assert code == 200, body
    s3 = aws.Table("shelters").get_item(Key={"shelterId": "s3"})["Item"]
    assert "occupied" not in s3 and "lastCheckinAt" in s3


def test_public_shelter_data(aws):
    public = load("backend/api/public.py", "public_s")
    code, data = call(public, "GET /shelters", sub=None)
    assert code == 200
    rows = {s["shelterId"]: s for s in data["shelters"]}
    assert set(rows) == {"s1", "s2", "s3", "s4"}
    assert all("checkinCode" not in s for s in rows.values())
    assert rows["s3"]["lat"] is None and rows["s3"]["occupied"] is None and rows["s3"]["freeBeds"] is None
    assert rows["s1"]["freeBeds"] == 1 and rows["s1"]["occupancyAsOf"].startswith("2026-12-19")
    code, women = call(public, "GET /shelters", qs={"category": "women"}, sub=None)
    assert [s["shelterId"] for s in women["shelters"]] == ["s2"]
    assert call(public, "GET /shelters", qs={"category": "spaceships"}, sub=None)[0] == 400
    assert call(public, "GET /shelters", city="atlantis", sub=None)[0] == 400
    code, every = call(public, "GET /shelters", qs={"city": "all"}, sub=None)
    assert len(every["shelters"]) == 5
    code, det = call(public, "GET /shelters/{id}", path={"id": "s1"}, sub=None)
    assert code == 200 and det["shelter"]["name"] == "Yamuna Pushta" and det["history"] == []
    assert call(public, "GET /shelters/{id}", path={"id": "../etc"}, sub=None)[0] == 404
    assert call(public, "GET /shelters/{id}", path={"id": "nope"}, sub=None)[0] == 404
    code, ov = call(public, "GET /overview", sub=None)
    delhi = next(c for c in ov["cities"] if c["city"] == "delhi")
    assert ov["totals"]["shelters"] == 5 and delhi["shelters"] == 4 and delhi["reportedShelters"] == 3
    assert delhi["reportedOccupied"] == 34 and ov["totals"]["citiesWithShelters"] == 2
    code, cities = call(public, "GET /cities", sub=None)
    assert len(cities["cities"]) >= 75


def test_geocode_is_cached_and_validated(aws, monkeypatch):
    public = load("backend/api/public.py", "public_g")
    calls = []

    class Resp:
        def __init__(self, data): self.data = data
        def read(self): return json.dumps(self.data).encode()
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def fake(req, timeout=0):
        calls.append(req.full_url)
        return Resp([{"lat": "28.6328", "lon": "77.2197", "display_name": "Connaught Place, New Delhi, 110001"}])
    monkeypatch.setattr(public.urllib.request, "urlopen", fake)
    code, r = call(public, "GET /geocode", qs={"pin": "110001"}, sub=None)
    assert code == 200 and r["results"][0]["city"] == "delhi"
    code, r2 = call(public, "GET /geocode", qs={"pin": "110001"}, sub=None)
    assert r2 == r and len(calls) == 1  # second answer from the cache
    assert call(public, "GET /geocode", qs={"pin": "12345"}, sub=None)[0] == 400
    assert call(public, "GET /geocode", qs={"q": "ab"}, sub=None)[0] == 400


def test_roles_are_enforced(aws):
    app = load("backend/api/app.py", "app_r")
    assert call(app, "GET /me", sub=None)[0] == 401
    code, me = call(app, "GET /me", sub="citizen-1")
    assert code == 200 and me["roles"] == ["citizen"]
    for route in ["GET /reports", "GET /manage/shelters", "GET /gov/overview", "GET /gov/members", "GET /shelters/codes"]:
        assert call(app, route, sub="citizen-1")[0] == 403, route
    # an unverified email on the admin list is NOT an admin
    assert call(app, "GET /gov/overview", sub="fake-boss", email="boss@gov.in", verified=False)[0] == 403
    code, ov = call(app, "GET /gov/overview", sub="boss", email="boss@gov.in")
    assert code == 200 and ov["overcrowded"][0]["shelterId"] == "s2"
    assert {r["shelterId"] for r in ov["shelters"] if r["stale"]} >= {"s2", "s3"}

    # citizen asks to manage s1; the government admin approves
    assert call(app, "POST /me/role-request", {"role": "shelter_admin", "shelterId": "s1"}, sub="citizen-1")[0] == 400
    assert call(app, "POST /me/role-request", {"role": "shelter_admin", "shelterId": "zz", "note": "NGO"}, sub="citizen-1")[0] == 400
    assert call(app, "POST /me/role-request", {"role": "shelter_admin", "shelterId": "s1",
                                               "note": "Caretaker, Example NGO, 9599758692"}, sub="citizen-1")[0] == 200
    code, members = call(app, "GET /gov/members", sub="boss", email="boss@gov.in")
    assert members["members"][0]["roleRequest"]["status"] == "pending"
    assert call(app, "POST /gov/members/{id}", {"action": "approve", "role": "shelter_admin"},
                {"id": "citizen-1"}, sub="citizen-1")[0] == 403
    assert call(app, "POST /gov/members/{id}", {"action": "approve", "role": "shelter_admin"},
                {"id": "citizen-1"}, sub="boss", email="boss@gov.in")[0] == 200
    code, me = call(app, "GET /me", sub="citizen-1")
    assert "shelter_admin" in me["roles"] and me["shelterIds"] == ["s1"] and me["shelterNames"] == {"s1": "Yamuna Pushta"}

    # shelter admin: own shelter yes, other shelter no, official capacity no
    code, mine = call(app, "GET /manage/shelters", sub="citizen-1")
    assert [s["shelterId"] for s in mine["shelters"]] == ["s1"] and mine["shelters"][0]["checkinCode"] == "ABC123"
    code, upd = call(app, "PATCH /manage/shelters/{id}", {"occupied": 4, "hours": "24 hours",
                                                           "facilities": ["blankets", "toilets"]}, {"id": "s1"}, sub="citizen-1")
    assert code == 200 and upd["shelter"]["occupied"] == 4 and upd["shelter"]["occupancySource"] == "shelter_staff"
    assert call(app, "PATCH /manage/shelters/{id}", {"occupied": 1}, {"id": "s4"}, sub="citizen-1")[0] == 403
    assert call(app, "PATCH /manage/shelters/{id}", {"capacity": 99}, {"id": "s1"}, sub="citizen-1")[0] == 403
    assert call(app, "PATCH /manage/shelters/{id}", {"occupied": -1}, {"id": "s1"}, sub="citizen-1")[0] == 400
    assert call(app, "PATCH /manage/shelters/{id}", {"facilities": ["jacuzzi"]}, {"id": "s1"}, sub="citizen-1")[0] == 400
    hist = aws.Table("history").scan()["Items"]
    assert len(hist) == 1 and hist[0]["source"] == "shelter_staff" and int(hist[0]["occupied"]) == 4
    code, h = call(app, "GET /manage/shelters", qs={"shelterId": "s1"}, sub="citizen-1")
    assert h["history"][0]["occupied"] == 4
    # revoke
    assert call(app, "POST /gov/members/{id}", {"action": "revoke", "role": "shelter_admin"},
                {"id": "citizen-1"}, sub="boss", email="boss@gov.in")[0] == 200
    assert call(app, "GET /manage/shelters", sub="citizen-1")[0] == 403
    assert call(app, "POST /gov/members/{id}", {"action": "revoke", "role": "gov_admin"},
                {"id": "boss"}, sub="boss", email="boss@gov.in")[0] in (400, 404)

    # government admin registers a shelter in a city with no public data feed
    code, new = call(app, "POST /gov/shelters", {"city": "patna", "name": "Gandhi Maidan Shelter", "capacity": 60,
                                                 "lat": 25.62, "lng": 85.14, "category": "general"}, sub="boss", email="boss@gov.in")
    assert code == 201 and new["shelter"]["city"] == "patna" and new["shelter"]["occupied"] is None
    assert call(app, "POST /gov/shelters", {"city": "patna", "name": "X", "capacity": 6}, sub="boss", email="boss@gov.in")[0] == 400


def test_shelter_accepts_or_declines_requests(aws, monkeypatch):
    public = load("backend/api/public.py", "public_q")
    app = load("backend/api/app.py", "app_q")
    triage = load("backend/triage/handler.py", "triage_q")
    monkeypatch.setattr(triage, "current_temperature", lambda lat, lng: 9.0)
    grant(aws, "sa-1", ["shelter_admin"], ["s1"])
    grant(aws, "sa-4", ["shelter_admin"], ["s4"])
    code, rep = call(app, "POST /me/reports", {"kind": "self", "lat": 28.655, "lng": 77.246, "need": "general",
                                               "people": 2, "phone": "+91 98765 43210"}, sub="citizen-9")
    assert code == 201
    rid = rep["reportId"]
    item = stream(triage, aws, rid)
    assert item["assignedShelterId"] == "s1" and item["phone"] == "9876543210" and item["reporterId"] == "citizen-9"
    code, mine = call(app, "GET /me/reports", sub="citizen-9")
    assert [r["reportId"] for r in mine["reports"]] == [rid] and "phone" not in mine["reports"][0]
    assert call(app, "GET /me/reports", sub="someone-else")[1]["reports"] == []

    code, reqs = call(app, "GET /manage/requests", sub="sa-1")
    assert [r["reportId"] for r in reqs["requests"]] == [rid] and reqs["requests"][0]["people"] == 2
    assert call(app, "GET /manage/requests", sub="sa-4")[1]["requests"] == []
    assert call(app, "POST /manage/requests/{id}", {"decision": "accept"}, {"id": rid}, sub="sa-4")[0] == 403
    code, dec = call(app, "POST /manage/requests/{id}", {"decision": "decline", "reason": "Full tonight"}, {"id": rid}, sub="sa-1")
    assert code == 200 and dec["reassignedTo"]["shelterId"] == "s4"
    code, reqs4 = call(app, "GET /manage/requests", sub="sa-4")
    assert [r["reportId"] for r in reqs4["requests"]] == [rid]
    assert call(app, "POST /manage/requests/{id}", {"decision": "accept"}, {"id": rid}, sub="sa-1")[0] == 403
    assert call(app, "POST /manage/requests/{id}", {"decision": "accept"}, {"id": rid}, sub="sa-4")[0] == 200
    code, track = call(public, "GET /track/{id}", path={"id": rid}, sub=None)
    assert track["shelterResponse"] == "accepted" and track["assignedShelterName"] == "Kashmere Gate"


def test_dusib_parser_and_sync(aws):
    import dusib
    html = open(os.path.join(FIX, "dusib_report.html"), encoding="utf-8").read()
    rep = dusib.parse_report(html)
    assert rep["updatedAt"] == "2026-12-20T09:30:16+05:30"
    assert rep["dates"] == ["2026-12-17", "2026-12-18", "2026-12-19"]
    by = {s["code"]: s for s in rep["shelters"]}
    assert set(by) == {"001", "197", "779"}
    assert by["001"]["name"] == "Delhi Gate (GF)" and by["001"]["capacity"] == 150
    assert by["001"]["nights"] == {"2026-12-17": 68, "2026-12-18": 67} and by["001"]["shelterType"] == "Rcc Building"
    assert by["197"]["name"] == "Geeta Colony, Third Floor (Family)" and by["197"]["openedOn"] == "2020-11-26"
    assert by["779"]["nights"] == {} and by["779"]["shelterType"] == "Tent"
    det = dusib.parse_detail(open(os.path.join(FIX, "dusib_detail.html"), encoding="utf-8").read())
    assert det["lat"] == pytest.approx(28.6423, abs=1e-3) and det["lng"] == pytest.approx(77.2389, abs=1e-3)
    assert det["category"] == "women" and det["agencyPhone"] == "9599758692" and det["caretakerPhone"] is None
    assert dusib.night_as_of("2026-12-18") == "2026-12-19T06:00:00+05:30"

    sync = load("backend/sync/handler.py", "synch")
    # a shelter admin already entered a newer count for 001: DUSIB must not overwrite it
    aws.Table("shelters").put_item(Item={"shelterId": "dusib-001", "city": "delhi", "name": "Delhi Gate",
                                         "sourceName": "DUSIB", "capacity": 150, "occupied": 30,
                                         "occupancyAsOf": "2026-12-20T08:00:00+00:00", "occupancySource": "shelter_staff",
                                         "checkinCode": "KEEP01"})
    nopin = dict(det, lat=None, lng=None, category="families")
    with pytest.raises(RuntimeError):
        sync.sync(report_html=html, detail_fetcher=lambda c: det)  # fewer than 20 shelters = broken page
    big = html.replace("</table></body>", "".join(
        f'<tr><td>{i}</td><td style="font-weight:bold">{i:03d}</td><td><a>Shelter {i}</a></td><td>20</td>'
        f'<td>1</td><td>5</td><td>1</td><td>6</td><td>1</td><td>7</td></tr>' for i in range(300, 320)) + "</table></body>")
    out = sync.sync(report_html=big, detail_fetcher=lambda c: det if c == "001" else nopin)
    assert out["shelters"] == 23 and out["withLocation"] == 1 and out["withRecentCount"] == 22
    s = {x["shelterId"]: x for x in aws.Table("shelters").scan()["Items"] if x["shelterId"].startswith("dusib-")}
    assert int(s["dusib-001"]["occupied"]) == 30 and s["dusib-001"]["checkinCode"] == "KEEP01"
    assert s["dusib-001"]["category"] == "women" and float(s["dusib-001"]["lat"]) == pytest.approx(28.6423, abs=1e-3)
    assert int(s["dusib-197"]["occupied"]) == 22 and s["dusib-197"]["occupancyNight"] == "2026-12-19"
    assert s["dusib-197"]["occupancySource"] == "dusib" and "lat" not in s["dusib-197"]
    assert "occupied" not in s["dusib-779"]
    hist = aws.Table("history").scan()["Items"]
    assert len([h for h in hist if h["shelterId"] == "dusib-197"]) == 3
    # running again is idempotent
    assert sync.sync(report_html=big, detail_fetcher=lambda c: det)["shelters"] == 23
    assert len(aws.Table("history").scan()["Items"]) == len(hist)


def test_photo_faces_are_blurred_and_raw_deleted(aws, monkeypatch):
    from PIL import Image
    triage = load("backend/triage/handler.py", "triage2")
    img = Image.new("RGB", (400, 300), (200, 180, 160))
    buf = io.BytesIO()
    img.save(buf, "JPEG")
    s3 = boto3.client("s3", region_name=REGION)
    s3.put_object(Bucket="media", Key="raw/x.jpg", Body=buf.getvalue())

    class FakeRek:
        def detect_faces(self, Image):
            return {"FaceDetails": [{"BoundingBox": {"Left": 0.4, "Top": 0.3, "Width": 0.2, "Height": 0.3}}]}

    real_client = triage.client
    monkeypatch.setattr(triage, "client", lambda n: FakeRek() if n == "rekognition" else real_client(n))
    jpeg, faces, key = triage.blur_faces("rid-1", "raw/x.jpg")
    assert faces == 1 and key == "photos/rid-1.jpg"
    keys = [o["Key"] for o in s3.list_objects_v2(Bucket="media").get("Contents", [])]
    assert "raw/x.jpg" not in keys and "photos/rid-1.jpg" in keys


def test_rules_cover_hindi():
    sys.path.insert(0, os.path.join(ROOT, "backend/shared"))
    triage = load("backend/triage/handler.py", "triage3")
    assert triage.rule_triage("बच्चा ठंड में, कंबल नहीं", 12)["urgency"] == 4
    assert triage.rule_triage("person sleeping", 15)["urgency"] == 2
    assert triage.rule_triage("", None)["urgency"] == 2
    assert triage.transcribe_languages("ta") == ["ta-IN", "hi-IN", "en-IN"]
    assert triage.transcribe_languages("hi") == ["hi-IN", "en-IN"]
    assert triage.transcribe_languages("ur") == ["hi-IN", "en-IN"]
    assert triage.transcribe_languages("as") == ["bn-IN", "hi-IN", "en-IN"]


def test_briefing_and_coldwave(aws, monkeypatch):
    briefing = load("backend/briefing/handler.py", "briefing")
    monkeypatch.setattr(briefing, "tonight_min_temperatures", lambda pts: [3.5, 7.0][: len(pts)])
    assert briefing.handler({}, None)["cities"] == ["delhi"]  # nightly run: every city with zones
    b = aws.Table("state").get_item(Key={"pk": "briefing#delhi"})["Item"]
    assert b["source"] == "rules" and b["zones"][0]["name"] == "Yamuna Pushta"
    assert b["actions"] and float(b["cityMinTempC"]) == 3.5 and b["cityName"] == "Delhi"
    assert briefing.handler({"city": "delhi"}, None)["cities"] == ["delhi"]  # on demand

    cold = load("backend/coldwave/handler.py", "coldwave")
    assert cold.handler({"city": "delhi", "forceTempC": 3}, None)["active"] == ["Delhi (3.0 C)"]
    monkeypatch.setattr(cold, "current_temperatures", lambda pts: [15.0] * len(pts))
    assert cold.handler({}, None)["active"] == []  # all 79 cities checked, none cold

    public = load("backend/api/public.py", "public2")
    code, state = call(public, "GET /coldwave", city="delhi")
    assert code == 200 and state["isActive"] is False
    code, state = call(public, "GET /coldwave", city="leh")
    assert code == 200 and state["isActive"] is False and state["cityName"] == "Leh"


def test_risk_score_monotonic():
    briefing = load("backend/briefing/handler.py", "briefing2")
    assert briefing.risk_score(2, 5, 0) > briefing.risk_score(10, 5, 0) > briefing.risk_score(16, 0, 50)
    assert briefing.level(briefing.risk_score(2, 8, 0)) == "high"


def test_city_lists_match():
    a = json.load(open(os.path.join(ROOT, "backend/shared/cities.json"), encoding="utf-8"))
    b = json.load(open(os.path.join(ROOT, "frontend/src/cities.json"), encoding="utf-8"))
    assert a == b and len({c["id"] for c in a}) == len(a)
    import rbc_common
    assert rbc_common.nearest_city(34.15, 77.58)["id"] == "leh"
    assert rbc_common.nearest_city(12.97, 77.59)["id"] == "bengaluru"


def test_seed_removes_sample_data_and_starts_sync(aws, monkeypatch):
    sys.path.insert(0, os.path.join(ROOT, "backend/seed"))
    for k, v in {"COLDWAVE_FUNCTION": "cw", "BRIEFING_FUNCTION": "br", "SYNC_FUNCTION": "sy"}.items():
        monkeypatch.setenv(k, v)
    aws.Table("shelters").put_item(Item={"shelterId": "dl-01", "city": "delhi", "name": "Fake (sample)",
                                         "isSampleData": True, "lat": Decimal("28.6"), "lng": Decimal("77.2"),
                                         "capacity": 10, "occupied": 7})
    seedh = load("backend/seed/handler.py", "seedh")
    sent, invoked = [], []
    monkeypatch.setattr(seedh.urllib.request, "urlopen", lambda req, timeout=0: sent.append(json.loads(req.data)))

    class FakeLambda:
        def invoke(self, **kw): invoked.append(kw["FunctionName"])
    real = seedh.boto3.client
    monkeypatch.setattr(seedh.boto3, "client", lambda n, **k: FakeLambda() if n == "lambda" else real(n, **k))
    ctx = type("C", (), {"log_stream_name": "x"})()
    ev = {"RequestType": "Update", "ResponseURL": "https://example", "StackId": "s", "RequestId": "r", "LogicalResourceId": "SeedData"}
    seedh.handler(ev, ctx)
    assert sent[-1]["Status"] == "SUCCESS" and invoked == ["sy", "cw", "br"]
    ids = {r["shelterId"] for r in aws.Table("shelters").scan()["Items"]}
    assert "dl-01" not in ids and {"s1", "s2", "s3", "s4", "m1"} <= ids
    assert aws.Table("state").get_item(Key={"pk": "zones#leh"})["Item"]["zones"][0]["name"] == "Central Leh"
    assert aws.Table("state").get_item(Key={"pk": "zones#delhi"})["Item"]["zones"][0]["name"] == "Yamuna Pushta"
    seedh.handler({**ev, "RequestType": "Delete"}, ctx)
    assert sent[-1]["Status"] == "SUCCESS"


def test_unpinned_shelters_never_break_triage_or_briefing(aws, monkeypatch):
    briefing = load("backend/briefing/handler.py", "briefing_u")
    monkeypatch.setattr(briefing, "tonight_min_temperatures", lambda pts: [5.0] * len(pts))
    assert briefing.handler({"city": "delhi"}, None)["cities"] == ["delhi"]
    import rbc_common
    near = rbc_common.nearest_shelters(28.65, 77.24, rbc_common.scan_all(aws.Table("shelters")), limit=5)
    assert "s3" not in {n["shelterId"] for n in near} and "s2" not in {n["shelterId"] for n in near}


def test_volunteer_history_and_gov_trends(aws):
    public = load("backend/api/public.py", "public_t")
    app = load("backend/api/app.py", "app_t")
    grant(aws, "vol-1", ["volunteer"])
    code, rep = call(public, "POST /reports", {"lat": 28.6, "lng": 77.2, "note": "cold"}, sub=None)
    rid = rep["reportId"]
    assert call(app, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid})[0] == 200
    code, h = call(app, "GET /me/volunteering")
    assert code == 200 and h["summary"] == {"accepted": 1, "reachedShelter": 0}
    assert "lat" not in h["rescues"][0] and "note" not in h["rescues"][0]
    assert call(app, "GET /me/volunteering", sub="nobody")[0] == 403
    aws.Table("history").put_item(Item={"shelterId": "s1", "date": "2026-12-19", "occupied": 9, "capacity": 10, "city": "delhi", "source": "dusib"})
    aws.Table("history").put_item(Item={"shelterId": "s4", "date": "2026-12-19", "occupied": 20, "capacity": 50, "city": "delhi", "source": "dusib"})
    assert call(app, "GET /gov/trends")[0] == 403
    code, tr = call(app, "GET /gov/trends", qs={"days": "90", "city": "delhi"}, sub="boss", email="boss@gov.in")
    assert code == 200
    day = next(d for d in tr["occupancy"] if d["date"] == "2026-12-19")
    assert day == {"date": "2026-12-19", "occupied": 29, "capacity": 60, "shelters": 2}
    assert sum(d["requests"] for d in tr["requests"]) == 1
    assert call(app, "GET /gov/trends", qs={"city": "atlantis"}, sub="boss", email="boss@gov.in")[0] == 400
