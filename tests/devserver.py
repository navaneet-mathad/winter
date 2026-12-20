"""Local test server: runs the real Lambda handlers against mocked AWS (moto) for UI testing.

    python3 tests/devserver.py        # http://localhost:8787
Sign in from the browser console (dev builds only):
    localStorage.setItem('rbc-dev-token', 'dev:<sub>:<email>')
admin@test.in is a government admin. Shelter data here is synthetic test data, never deployed.
"""
from __future__ import annotations

import json
import os
import re
import sys
import threading
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for sub in ["backend/shared", "backend/api"]:
    sys.path.insert(0, os.path.join(ROOT, sub))
os.environ.update({"AWS_DEFAULT_REGION": "ap-south-1", "AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "x",
                   "REPORTS_TABLE": "reports", "SHELTERS_TABLE": "shelters", "STATE_TABLE": "state",
                   "MEMBERS_TABLE": "members", "HISTORY_TABLE": "history", "MEDIA_BUCKET": "media",
                   "DEFAULT_CITY": "delhi", "ADMIN_EMAILS": "admin@test.in", "BRIEFING_FUNCTION": "x"})
os.environ.pop("BEDROCK_MODEL_ID", None)

from moto import mock_aws  # noqa: E402

mock = mock_aws()
mock.start()
import boto3  # noqa: E402

ddb = boto3.client("dynamodb")
ddb.create_table(TableName="reports", BillingMode="PAY_PER_REQUEST",
                 AttributeDefinitions=[{"AttributeName": a, "AttributeType": "S"} for a in ["reportId", "status", "createdAt", "reporterId"]],
                 KeySchema=[{"AttributeName": "reportId", "KeyType": "HASH"}],
                 GlobalSecondaryIndexes=[
                     {"IndexName": "byStatus", "Projection": {"ProjectionType": "ALL"},
                      "KeySchema": [{"AttributeName": "status", "KeyType": "HASH"}, {"AttributeName": "createdAt", "KeyType": "RANGE"}]},
                     {"IndexName": "byReporter", "Projection": {"ProjectionType": "ALL"},
                      "KeySchema": [{"AttributeName": "reporterId", "KeyType": "HASH"}, {"AttributeName": "createdAt", "KeyType": "RANGE"}]}])
for name, key in [("shelters", "shelterId"), ("state", "pk"), ("members", "userId")]:
    ddb.create_table(TableName=name, BillingMode="PAY_PER_REQUEST", AttributeDefinitions=[{"AttributeName": key, "AttributeType": "S"}],
                     KeySchema=[{"AttributeName": key, "KeyType": "HASH"}])
ddb.create_table(TableName="history", BillingMode="PAY_PER_REQUEST",
                 AttributeDefinitions=[{"AttributeName": "shelterId", "AttributeType": "S"}, {"AttributeName": "date", "AttributeType": "S"}],
                 KeySchema=[{"AttributeName": "shelterId", "KeyType": "HASH"}, {"AttributeName": "date", "KeyType": "RANGE"}])
boto3.client("s3").create_bucket(Bucket="media", CreateBucketConfiguration={"LocationConstraint": "ap-south-1"})

import rbc_common  # noqa: E402

rbc_common.current_temperature = lambda lat, lng: 7.5
rbc_common.tonight_min_temperatures = lambda pts: [6.0] * len(pts)
import app as app_api  # noqa: E402
import public as public_api  # noqa: E402
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("triage_handler", os.path.join(ROOT, "backend/triage/handler.py"))
triage = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(triage)

triage.current_temperature = lambda lat, lng: 7.5


def seed():
    """Synthetic shelters shaped like the DUSIB sync output (TEST DATA, local only)."""
    import random
    rng = random.Random(7)
    res = boto3.resource("dynamodb")
    sh, hist = res.Table("shelters"), res.Table("history")
    cats = ["general"] * 8 + ["women", "families", "children", "recovery"]
    now = datetime.now(timezone(timedelta(hours=5, minutes=30)))
    night = (now - timedelta(days=1)).date().isoformat()
    for i in range(1, 41):
        cap = rng.choice([20, 50, 60, 100, 110, 150, 250])
        pinned = i % 6 != 0
        reported = i % 9 != 0
        item = {"shelterId": f"dusib-{i:03d}", "city": "delhi", "name": f"Test Shelter {i:02d}", "area": rng.choice(["Central", "Shahdara", "South", "North West", "East"]),
                "category": cats[i % len(cats)], "capacity": cap, "status": "active", "sourceName": "DUSIB", "sourceCode": f"{i:03d}",
                "sourceUrl": f"https://delhishelterboard.in/occupancy-report/ns-detail.php?nsid={i}", "shelterType": rng.choice(["Rcc Building", "Porta Cabin", "Tent"]),
                "checkinCode": f"T{i:05d}", "agencyName": "Example Society", "agencyPhone": "9599758692"}
        if pinned:
            item.update({"lat": Decimal(str(round(28.55 + rng.random() * 0.18, 5))), "lng": Decimal(str(round(77.10 + rng.random() * 0.22, 5)))})
        if reported:
            occ = int(cap * rng.uniform(0.3, 1.05))
            item.update({"occupied": occ, "occupancyNight": night, "occupancySource": "dusib",
                         "occupancyAsOf": f"{now.date().isoformat()}T06:00:00+05:30"})
            for d in range(14):
                day = (now - timedelta(days=d + 1)).date().isoformat()
                hist.put_item(Item={"shelterId": item["shelterId"], "date": day, "occupied": max(0, occ + rng.randint(-8, 8)),
                                    "capacity": cap, "source": "dusib", "asOf": day + "T06:00:00+05:30", "city": "delhi"})
        sh.put_item(Item=item)
    res.Table("state").put_item(Item={"pk": "sync#dusib", "ok": True, "lastRunAt": now.isoformat(), "finishedAt": now.isoformat(),
                                      "sourceUpdatedAt": now.isoformat(), "source": "DUSIB"})
    res.Table("state").put_item(Item={"pk": "zones#delhi", "zones": [{"zoneId": "c", "name": "Central", "lat": Decimal("28.64"), "lng": Decimal("77.22")}]})


seed()
LOCK = threading.Lock()
ROUTES = [  # (method, regex, routeKey, public?)
    ("GET", r"^/cities$", "GET /cities", True), ("GET", r"^/shelters$", "GET /shelters", True),
    ("GET", r"^/shelters/codes$", "GET /shelters/codes", False), ("GET", r"^/shelters/(?P<id>[^/]+)$", "GET /shelters/{id}", True),
    ("GET", r"^/overview$", "GET /overview", True), ("GET", r"^/geocode$", "GET /geocode", True),
    ("GET", r"^/stats$", "GET /stats", True), ("GET", r"^/coldwave$", "GET /coldwave", True), ("GET", r"^/briefing$", "GET /briefing", True),
    ("POST", r"^/reports$", "POST /reports", True), ("POST", r"^/uploads$", "POST /uploads", True),
    ("GET", r"^/track/(?P<id>[^/]+)$", "GET /track/{id}", True),
    ("GET", r"^/me$", "GET /me", False), ("PATCH", r"^/me$", "PATCH /me", False), ("POST", r"^/me/role-request$", "POST /me/role-request", False),
    ("GET", r"^/me/reports$", "GET /me/reports", False), ("POST", r"^/me/reports$", "POST /me/reports", False),
    ("GET", r"^/reports$", "GET /reports", False), ("PATCH", r"^/reports/(?P<id>[^/]+)$", "PATCH /reports/{id}", False),
    ("POST", r"^/briefing$", "POST /briefing", False),
    ("GET", r"^/manage/shelters$", "GET /manage/shelters", False), ("PATCH", r"^/manage/shelters/(?P<id>[^/]+)$", "PATCH /manage/shelters/{id}", False),
    ("GET", r"^/manage/requests$", "GET /manage/requests", False), ("POST", r"^/manage/requests/(?P<id>[^/]+)$", "POST /manage/requests/{id}", False),
    ("GET", r"^/gov/overview$", "GET /gov/overview", False), ("GET", r"^/gov/trends$", "GET /gov/trends", False),
    ("GET", r"^/me/volunteering$", "GET /me/volunteering", False), ("GET", r"^/gov/members$", "GET /gov/members", False),
    ("POST", r"^/gov/members/(?P<id>[^/]+)$", "POST /gov/members/{id}", False), ("POST", r"^/gov/shelters$", "POST /gov/shelters", False),
]


def fake_geocode(qs):
    q = (qs.get("pin") or qs.get("q") or "").lower()
    if q in ("110001", "connaught place"):
        return public_api.response(200, {"results": [{"name": "Connaught Place, New Delhi, 110001", "lat": 28.6315, "lng": 77.2167, "city": "delhi"}]})
    if q == "majestic, bengaluru":
        return public_api.response(200, {"results": [
            {"name": "Majestic, Gandhi Nagar, Bengaluru, Bangalore North, Karnataka, 560009", "lat": 12.9767, "lng": 77.5713, "city": "bengaluru"},
            {"name": "Majestic Bus Station, Kempegowda, Bengaluru, Karnataka, 560009", "lat": 12.9776, "lng": 77.5726, "city": "bengaluru"}]})
    return public_api.response(200, {"results": []})


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")

    def do_OPTIONS(self):
        self.send_response(204); self.cors(); self.end_headers()

    def handle_any(self, method):
        path, _, query = self.path.partition("?")
        qs = dict(p.split("=", 1) for p in query.split("&") if "=" in p)
        from urllib.parse import unquote_plus
        qs = {k: unquote_plus(v) for k, v in qs.items()}
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode() or None
        for m, rx, key, is_public in ROUTES:
            mt = re.match(rx, path)
            if m == method and mt:
                claims = {}
                tok = (self.headers.get("Authorization") or "").replace("Bearer ", "")
                if tok.startswith("dev:"):
                    _, sub, email = tok.split(":", 2)
                    claims = {"sub": sub, "email": email, "email_verified": "true"}
                if not is_public and not claims:
                    resp = {"statusCode": 401, "body": json.dumps({"message": "Unauthorized"})}
                else:
                    event = {"routeKey": key, "body": body, "pathParameters": mt.groupdict(), "queryStringParameters": qs or None,
                             "requestContext": {"authorizer": {"jwt": {"claims": claims}}}}
                    with LOCK:
                        if key == "GET /geocode":
                            resp = fake_geocode(qs)
                        else:
                            resp = (public_api if is_public else app_api).handler(event, None)
                        if key in ("POST /reports", "POST /me/reports") and resp["statusCode"] == 201:
                            rid = json.loads(resp["body"])["reportId"]
                            item = boto3.resource("dynamodb").Table("reports").get_item(Key={"reportId": rid})["Item"]
                            from boto3.dynamodb.types import TypeSerializer
                            ser = TypeSerializer()
                            triage.handler({"Records": [{"dynamodb": {"NewImage": {k: ser.serialize(v) for k, v in item.items()}}}]}, None)
                break
        else:
            resp = {"statusCode": 404, "body": json.dumps({"message": "Not Found"})}
        self.send_response(resp["statusCode"]); self.cors()
        self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write((resp.get("body") or "{}").encode())

    def do_GET(self):
        self.handle_any("GET")

    def do_POST(self):
        self.handle_any("POST")

    def do_PATCH(self):
        self.handle_any("PATCH")


if __name__ == "__main__":
    print("devserver on http://localhost:8787", flush=True)
    ThreadingHTTPServer(("127.0.0.1", 8787), H).serve_forever()
