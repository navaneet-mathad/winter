"""Shared helpers for every Raat Basera Connect Lambda (deployed as a Lambda layer)."""
from __future__ import annotations

import json
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from functools import lru_cache
from typing import Any

import boto3

IST = timezone(timedelta(hours=5, minutes=30))

# Report lifecycle, in order.
STATUSES = ["open", "triaged", "accepted", "picked_up", "at_shelter"]
ACTIVE_STATUSES = ["open", "triaged", "accepted", "picked_up"]


# ------------------------------------------------------------------ AWS clients
@lru_cache(maxsize=None)
def ddb():
    return boto3.resource("dynamodb")


@lru_cache(maxsize=None)
def client(name: str):
    return boto3.client(name)


def table(env_name: str):
    return ddb().Table(os.environ[env_name])


def reports_table():
    return table("REPORTS_TABLE")


def shelters_table():
    return table("SHELTERS_TABLE")


def state_table():
    return table("STATE_TABLE")


def scan_all(tbl, **kwargs) -> list[dict]:
    items, resp = [], tbl.scan(**kwargs)
    items.extend(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = tbl.scan(ExclusiveStartKey=resp["LastEvaluatedKey"], **kwargs)
        items.extend(resp.get("Items", []))
    return items


# ------------------------------------------------------------------ JSON / HTTP
def to_plain(obj: Any) -> Any:
    """Convert DynamoDB Decimals (recursively) into int/float for JSON."""
    if isinstance(obj, list):
        return [to_plain(x) for x in obj]
    if isinstance(obj, dict):
        return {k: to_plain(v) for k, v in obj.items()}
    if isinstance(obj, Decimal):
        return int(obj) if obj == obj.to_integral_value() else float(obj)
    return obj


def to_ddb(obj: Any) -> Any:
    """Convert floats (recursively) into Decimals for DynamoDB."""
    if isinstance(obj, list):
        return [to_ddb(x) for x in obj]
    if isinstance(obj, dict):
        return {k: to_ddb(v) for k, v in obj.items() if v is not None}
    if isinstance(obj, float):
        return Decimal(str(round(obj, 6)))
    return obj


def response(status: int, body: Any) -> dict:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(to_plain(body)),
    }


def error(status: int, message: str) -> dict:
    return response(status, {"error": message})


def parse_body(event: dict) -> dict:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64

        raw = base64.b64decode(raw).decode()
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("Body must be JSON") from exc
    if not isinstance(data, dict):
        raise ValueError("Body must be a JSON object")
    return data


# ------------------------------------------------------------------ time
def now() -> datetime:
    return datetime.now(timezone.utc)


def now_iso() -> str:
    return now().isoformat(timespec="seconds")


def iso_hours_ago(hours: float) -> str:
    return (now() - timedelta(hours=hours)).isoformat(timespec="seconds")


# ------------------------------------------------------------------ geo
def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def free_beds(shelter: dict) -> int:
    return max(0, int(shelter.get("capacity", 0)) - int(shelter.get("occupied", 0)))


def nearest_shelters(lat: float, lng: float, shelters: list[dict], limit: int = 3,
                     need_beds: bool = True) -> list[dict]:
    ranked = []
    for s in shelters:
        beds = free_beds(s)
        if need_beds and beds <= 0:
            continue
        dist = haversine_km(lat, lng, float(s["lat"]), float(s["lng"]))
        ranked.append({
            "shelterId": s["shelterId"],
            "name": s["name"],
            "area": s.get("area", ""),
            "distanceKm": round(dist, 2),
            "freeBeds": beds,
            "lat": float(s["lat"]),
            "lng": float(s["lng"]),
        })
    ranked.sort(key=lambda x: x["distanceKm"])
    return ranked[:limit]


def public_shelter(s: dict) -> dict:
    """Shelter fields that are safe to show to anyone (no check-in code)."""
    return {
        "shelterId": s["shelterId"],
        "name": s["name"],
        "area": s.get("area", ""),
        "lat": float(s["lat"]),
        "lng": float(s["lng"]),
        "capacity": int(s.get("capacity", 0)),
        "occupied": int(s.get("occupied", 0)),
        "freeBeds": free_beds(s),
        "isSampleData": bool(s.get("isSampleData", True)),
    }


# ------------------------------------------------------------------ cities (all of India)
_CITIES_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cities.json")
with open(_CITIES_FILE, encoding="utf-8") as _f:
    CITIES: list[dict] = json.load(_f)
CITY_BY_ID = {c["id"]: c for c in CITIES}
DEFAULT_CITY = os.environ.get("DEFAULT_CITY", "delhi")


def nearest_city(lat: float, lng: float) -> dict:
    return min(CITIES, key=lambda c: haversine_km(lat, lng, c["lat"], c["lng"]))


def city_param(event: dict, body: dict | None = None) -> str:
    """City id from ?city=… (or body), validated against the list; defaults to DEFAULT_CITY."""
    qs = event.get("queryStringParameters") or {}
    cid = (qs.get("city") or (body or {}).get("city") or DEFAULT_CITY).strip().lower()
    if cid not in CITY_BY_ID:
        raise ValueError(f"Unknown city: {cid}")
    return cid


def state_key(kind: str, city_id: str) -> str:
    return f"{kind}#{city_id}"


# ------------------------------------------------------------------ weather (Open-Meteo, free, no key)
OPEN_METEO = "https://api.open-meteo.com/v1/forecast"


def _get_json(url: str, timeout: float = 6.0) -> Any:
    req = urllib.request.Request(url, headers={"User-Agent": "raat-basera-connect/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (fixed https host)
        return json.loads(resp.read().decode())


def current_temperature(lat: float, lng: float) -> float | None:
    """Current air temperature in deg C at a point, or None if the API is unreachable."""
    q = urllib.parse.urlencode({"latitude": lat, "longitude": lng, "current": "temperature_2m"})
    try:
        data = _get_json(f"{OPEN_METEO}?{q}")
        return float(data["current"]["temperature_2m"])
    except Exception as exc:  # network trouble must never break a rescue
        print(json.dumps({"msg": "open-meteo current failed", "error": str(exc)}))
        return None


def current_temperatures(points: list[tuple[float, float]]) -> list[float | None]:
    """Current temperature for many points, in chunks of 50 per Open-Meteo call."""
    out: list[float | None] = []
    for i in range(0, len(points), 50):
        chunk = points[i:i + 50]
        q = urllib.parse.urlencode({
            "latitude": ",".join(f"{p[0]:.4f}" for p in chunk),
            "longitude": ",".join(f"{p[1]:.4f}" for p in chunk),
            "current": "temperature_2m",
        })
        try:
            data = _get_json(f"{OPEN_METEO}?{q}", timeout=12)
            data = data if isinstance(data, list) else [data]
            out.extend(float(d["current"]["temperature_2m"]) for d in data)
        except Exception as exc:
            print(json.dumps({"msg": "open-meteo multi current failed", "error": str(exc)}))
            out.extend([None] * len(chunk))
    return out


def tonight_min_temperatures(points: list[tuple[float, float]]) -> list[float | None]:
    """Forecast minimum temperature tonight (20:00 today -> 07:00 tomorrow IST) per point."""
    if not points:
        return []
    q = urllib.parse.urlencode({
        "latitude": ",".join(f"{p[0]:.4f}" for p in points),
        "longitude": ",".join(f"{p[1]:.4f}" for p in points),
        "hourly": "temperature_2m",
        "forecast_days": 2,
        "timezone": "Asia/Kolkata",
    })
    try:
        data = _get_json(f"{OPEN_METEO}?{q}", timeout=10)
    except Exception as exc:
        print(json.dumps({"msg": "open-meteo forecast failed", "error": str(exc)}))
        return [None] * len(points)
    if isinstance(data, dict):  # single location -> dict, many -> list
        data = [data]
    today = datetime.now(IST).date()
    start = datetime.combine(today, datetime.min.time()).replace(hour=20)
    end = start + timedelta(hours=11)
    out: list[float | None] = []
    for loc in data:
        times = loc["hourly"]["time"]
        temps = loc["hourly"]["temperature_2m"]
        window = [t for ts, t in zip(times, temps)
                  if t is not None and start <= datetime.fromisoformat(ts) <= end]
        out.append(min(window) if window else None)
    return out


# ------------------------------------------------------------------ alerts
def publish_alert(subject: str, message: str) -> None:
    arn = os.environ.get("ALERTS_TOPIC_ARN")
    if not arn:
        return
    try:
        client("sns").publish(TopicArn=arn, Subject=subject[:99], Message=message)
    except Exception as exc:
        print(json.dumps({"msg": "sns publish failed", "error": str(exc)}))


def log(msg: str, **fields: Any) -> None:
    print(json.dumps({"msg": msg, **to_plain(fields)}, default=str))
