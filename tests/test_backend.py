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
for sub in ["backend/shared", "backend/api"]:
    sys.path.insert(0, os.path.join(ROOT, sub))

REGION = "ap-south-1"


def load(path: str, name: str):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture()
def aws(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", REGION)
    for k in ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY"]:
        monkeypatch.setenv(k, "testing")
    env = {"REPORTS_TABLE": "reports", "SHELTERS_TABLE": "shelters", "STATE_TABLE": "state",
           "MEDIA_BUCKET": "media", "DEFAULT_CITY": "delhi",
           "COLD_WAVE_THRESHOLD_C": "6"}
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    monkeypatch.delenv("BEDROCK_MODEL_ID", raising=False)
    with mock_aws():
        ddb = boto3.client("dynamodb", region_name=REGION)
        ddb.create_table(
            TableName="reports", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"}
                                  for a in ["reportId", "status", "createdAt"]],
            KeySchema=[{"AttributeName": "reportId", "KeyType": "HASH"}],
            GlobalSecondaryIndexes=[{"IndexName": "byStatus", "Projection": {"ProjectionType": "ALL"},
                                     "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"},
                                                   {"AttributeName": "createdAt", "KeyType": "RANGE"}]}])
        for name, key in [("shelters", "shelterId"), ("state", "pk")]:
            ddb.create_table(TableName=name, BillingMode="PAY_PER_REQUEST",
                             AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                             KeySchema=[{"AttributeName": key, "KeyType": "HASH"}])
        boto3.client("s3", region_name=REGION).create_bucket(
            Bucket="media", CreateBucketConfiguration={"LocationConstraint": REGION})
        res = boto3.resource("dynamodb", region_name=REGION)
        res.Table("shelters").put_item(Item={"shelterId": "s1", "city": "delhi", "name": "Pushta (sample)", "area": "Yamuna",
                                             "lat": Decimal("28.656"), "lng": Decimal("77.244"),
                                             "capacity": 10, "occupied": 9, "checkinCode": "ABC123"})
        res.Table("shelters").put_item(Item={"shelterId": "s2", "city": "delhi", "name": "AIIMS (sample)", "area": "AIIMS",
                                             "lat": Decimal("28.567"), "lng": Decimal("77.210"),
                                             "capacity": 5, "occupied": 5, "checkinCode": "FULL01"})
        res.Table("shelters").put_item(Item={"shelterId": "m1", "city": "mumbai", "name": "Central Mumbai (sample)",
                                             "lat": Decimal("19.076"), "lng": Decimal("72.877"),
                                             "capacity": 40, "occupied": 10, "checkinCode": "MUM001"})
        res.Table("state").put_item(Item={"pk": "zones#delhi", "zones": [
            {"zoneId": "yp", "name": "Yamuna Pushta", "lat": Decimal("28.6545"), "lng": Decimal("77.245")},
            {"zoneId": "ai", "name": "AIIMS", "lat": Decimal("28.5675"), "lng": Decimal("77.208")}]})
        import rbc_common
        rbc_common.ddb.cache_clear()
        rbc_common.client.cache_clear()
        monkeypatch.setattr(rbc_common, "current_temperature", lambda lat, lng: 4.0)
        yield res


def call(mod, route, body=None, path=None, sub="vol-1", city=None):
    event = {"routeKey": route, "body": json.dumps(body) if body is not None else None,
             "pathParameters": path or {}, "queryStringParameters": {"city": city} if city else None,
             "requestContext": {"authorizer": {"jwt": {"claims": {"sub": sub, "email": "v@x.in"}}}}}
    resp = mod.handler(event, None)
    return resp["statusCode"], json.loads(resp["body"])


def test_full_rescue_flow(aws, monkeypatch):
    public = load("backend/api/public.py", "public")
    volunteer = load("backend/api/volunteer.py", "volunteer")
    triage = load("backend/triage/handler.py", "triage")
    monkeypatch.setattr(triage, "current_temperature", lambda lat, lng: 4.0)

    code, up = call(public, "POST /uploads", {"kind": "photo", "contentType": "image/jpeg"})
    assert code == 200 and up["key"].startswith("raw/") and "url" in up

    code, _ = call(public, "POST /reports", {"lat": 28.65})
    assert code == 400

    code, rep = call(public, "POST /reports",
                     {"lat": 28.655, "lng": 77.246, "note": "budha aadmi, kambal nahi hai"})
    assert code == 201
    rid = rep["reportId"]

    # simulate the DynamoDB Stream INSERT event
    item = aws.Table("reports").get_item(Key={"reportId": rid})["Item"]
    assert item["city"] == "delhi"
    from boto3.dynamodb.types import TypeSerializer
    ser = TypeSerializer()
    triage.handler({"Records": [{"dynamodb": {"NewImage": {k: ser.serialize(v) for k, v in item.items()}}}]}, None)

    item = aws.Table("reports").get_item(Key={"reportId": rid})["Item"]
    assert item["status"] == "triaged"
    assert item["triageSource"] == "rules"
    assert int(item["urgency"]) == 5  # 4 C + elderly + no blanket
    assert item["assignedShelterId"] == "s1"  # s2 is full

    code, feed = call(volunteer, "GET /reports")
    assert code == 200 and feed["reports"][0]["reportId"] == rid

    assert call(volunteer, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid})[0] == 200
    assert call(volunteer, "PATCH /reports/{id}", {"action": "accept"}, {"id": rid}, sub="vol-2")[0] == 409
    assert call(volunteer, "PATCH /reports/{id}", {"action": "picked_up"}, {"id": rid})[0] == 200

    assert call(volunteer, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s1|WRONG"}, {"id": rid})[0] == 403
    assert call(volunteer, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s2|FULL01"}, {"id": rid})[0] == 409
    code, body = call(volunteer, "PATCH /reports/{id}", {"action": "checkin", "qr": "RBC|s1|abc123"}, {"id": rid})
    assert code == 200, body

    assert int(aws.Table("shelters").get_item(Key={"shelterId": "s1"})["Item"]["occupied"]) == 10
    code, track = call(public, "GET /track/{id}", path={"id": rid})
    assert track["status"] == "at_shelter" and "lat" not in track and "note" not in track

    code, stats = call(public, "GET /stats")
    assert stats["shelteredLast24h"] == 1 and stats["freeBeds"] == 0
    code, mstats = call(public, "GET /stats", city="mumbai")
    assert mstats["shelteredLast24h"] == 0 and mstats["freeBeds"] == 30

    code, shelters = call(public, "GET /shelters")
    assert all("checkinCode" not in s for s in shelters["shelters"])
    assert {s["shelterId"] for s in shelters["shelters"]} == {"s1", "s2"}
    code, msh = call(public, "GET /shelters", city="mumbai")
    assert [s["shelterId"] for s in msh["shelters"]] == ["m1"]
    assert call(public, "GET /shelters", city="atlantis")[0] == 400
    code, cities = call(public, "GET /cities")
    assert len(cities["cities"]) >= 75

    # a report in Mumbai lands in Mumbai and is invisible in Delhi's feed
    code, mrep = call(public, "POST /reports", {"lat": 19.08, "lng": 72.88, "note": "man on footpath"})
    assert call(public, "GET /track/{id}", path={"id": mrep["reportId"]})[1]["city"] == "mumbai"
    code, dfeed = call(volunteer, "GET /reports", city="delhi")
    assert mrep["reportId"] not in {r["reportId"] for r in dfeed["reports"]}
    code, mfeed = call(volunteer, "GET /reports", city="mumbai")
    assert [r["reportId"] for r in mfeed["reports"]] == [mrep["reportId"]]
    code, codes = call(volunteer, "GET /shelters/codes")
    assert codes["shelters"][0]["qr"].startswith("RBC|") and len(codes["shelters"]) == 2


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


def test_every_language_has_every_string():
    import re
    src = open(os.path.join(ROOT, "frontend/src/locales.js"), encoding="utf-8").read()
    blocks = re.split(r"\n  (\w\w): \{\n", src.split("export const STRINGS")[1])[1:]
    langs = dict(zip(blocks[0::2], blocks[1::2]))
    keys = lambda body: set(re.findall(r"(?:^|[\s,])(\w+): ['\"]", body))
    en = keys(langs["en"])
    assert len(langs) == 13 and len(en) > 60
    for code, body in langs.items():
        assert keys(body) == en, (code, en ^ keys(body))
        for ph in ["{city}", "{t}"]:
            assert ph in body, (code, ph)


def test_seed_custom_resource(aws, monkeypatch):
    sys.path.insert(0, os.path.join(ROOT, "backend/seed"))
    monkeypatch.setenv("COLDWAVE_FUNCTION", "cw"); monkeypatch.setenv("BRIEFING_FUNCTION", "br")
    seedh = load("backend/seed/handler.py", "seedh")
    sent, invoked = [], []
    monkeypatch.setattr(seedh.urllib.request, "urlopen", lambda req, timeout=0: sent.append(json.loads(req.data)))

    class FakeLambda:
        def invoke(self, **kw): invoked.append(kw["FunctionName"])
    real = seedh.boto3.client
    monkeypatch.setattr(seedh.boto3, "client", lambda n, **k: FakeLambda() if n == "lambda" else real(n, **k))
    ctx = type("C", (), {"log_stream_name": "x"})()
    ev = {"RequestType": "Create", "ResponseURL": "https://example", "StackId": "s", "RequestId": "r", "LogicalResourceId": "SeedData"}
    seedh.handler(ev, ctx)
    assert sent[-1]["Status"] == "SUCCESS" and invoked == ["cw", "br"]
    import rbc_common
    rows = rbc_common.scan_all(aws.Table("shelters"))
    assert len(rows) >= 20 + 78 * 5 and {r["city"] for r in rows} >= {"delhi", "leh", "chennai"}
    assert aws.Table("state").get_item(Key={"pk": "zones#leh"})["Item"]["zones"][0]["name"] == "Central Leh"
    seedh.handler({**ev, "RequestType": "Delete"}, ctx)
    assert sent[-1]["Status"] == "SUCCESS"
