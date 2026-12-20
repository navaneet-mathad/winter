"""Sync real shelter data from the DUSIB public occupancy report (Delhi), every few hours.

Nothing here is invented: capacity and night occupancy come from DUSIB's own daily report, and every
shelter keeps the date of the night its count is for. A newer count from shelter staff (entered in the
shelter admin dashboard) is never overwritten by an older DUSIB report.
"""
from __future__ import annotations

import secrets
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from boto3.dynamodb.conditions import Attr

import dusib
from rbc_common import (
    history_table, log, now, now_iso, scan_all, shelters_table, state_table, to_ddb,
)

UA = "RaatBaseraConnect/2.0 (night-shelter finder; contact via github.com/navaneet-mathad/winter)"
DETAIL_MAX_AGE = timedelta(days=7)


def fetch(url: str, timeout: float = 25.0) -> str:
    last = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (fixed https host)
                return resp.read().decode("utf-8", errors="replace")
        except Exception as exc:  # retry slow government server
            last = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"fetch failed: {url}: {last!r}")


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def handler(event, _context):
    started = now_iso()
    try:
        result = sync()
        state_table().put_item(Item=to_ddb({"pk": "sync#dusib", "ok": True, "lastRunAt": started,
                                            "finishedAt": now_iso(), **result}))
        log("dusib sync done", **result)
        return result
    except Exception as exc:
        log("dusib sync failed", error=repr(exc))
        prev = state_table().get_item(Key={"pk": "sync#dusib"}).get("Item") or {"pk": "sync#dusib"}
        prev.update({"ok": False, "lastErrorAt": started, "lastError": str(exc)[:300]})
        state_table().put_item(Item=prev)
        raise


def sync(report_html: str | None = None, detail_fetcher=None) -> dict:
    html = report_html if report_html is not None else fetch(dusib.BASE)
    report = dusib.parse_report(html)
    rows = report["shelters"]
    if len(rows) < 20:
        raise RuntimeError(f"DUSIB report looked wrong: only {len(rows)} shelters parsed")

    tbl = shelters_table()
    existing = {s["shelterId"]: s for s in scan_all(tbl, FilterExpression=Attr("sourceName").eq("DUSIB"))}
    get_detail = detail_fetcher or (lambda code: dusib.parse_detail(fetch(dusib.DETAIL.format(nsid=int(code)))))

    # Detail pages (purpose, agency, location) change rarely: refresh weekly.
    need = []
    for r in rows:
        old = existing.get(f"dusib-{r['code']}", {})
        fetched = parse_time(old.get("detailsFetchedAt"))
        if not fetched or now() - fetched > DETAIL_MAX_AGE:
            need.append(r["code"])
    details: dict[str, dict] = {}

    def one(code):
        try:
            return code, get_detail(code)
        except Exception as exc:
            log("detail fetch failed", code=code, error=repr(exc))
            return code, None

    with ThreadPoolExecutor(max_workers=4) as pool:
        for code, det in pool.map(one, need):
            if det:
                details[code] = det

    updated = with_location = with_count = 0
    hist = history_table()
    for r in rows:
        sid = f"dusib-{r['code']}"
        item = dict(existing.get(sid) or {})
        item.update({
            "shelterId": sid, "city": "delhi", "name": r["name"], "shelterType": r["shelterType"],
            "sourceName": "DUSIB", "sourceCode": r["code"],
            "sourceUrl": dusib.DETAIL.format(nsid=int(r["code"])),
            "sourceUpdatedAt": report["updatedAt"], "updatedAt": now_iso(),
        })
        if not item.get("capacityOverride"):
            item["capacity"] = int(r["capacity"])
        if r.get("openedOn"):
            item["openedOn"] = r["openedOn"]
        item.setdefault("checkinCode", secrets.token_hex(3).upper())
        item.setdefault("status", "active")

        det = details.get(r["code"])
        if det:
            item["detailsFetchedAt"] = now_iso()
            item["status"] = "active" if det["status"] == "active" else det["status"]
            for k in ["category", "area", "agencyName", "agencyPhone", "caretakerPhone", "waterSource"]:
                if det.get(k):
                    item[k] = det[k]
            if det.get("purpose"):
                item["purpose"] = det["purpose"]
            if item.get("locationSource") != "admin":
                if det.get("lat") is not None:
                    item.update({"lat": det["lat"], "lng": det["lng"], "locationSource": "dusib"})
                else:
                    item.pop("lat", None)
                    item.pop("lng", None)
        item.setdefault("category", "general")

        nights = r["nights"]
        if nights:
            night = max(nights)
            as_of = dusib.night_as_of(night)
            prev = parse_time(item.get("occupancyAsOf"))
            if prev is None or parse_time(as_of) > prev:
                item.update({"occupied": int(nights[night]), "occupancyAsOf": as_of,
                             "occupancySource": "dusib", "occupancyNight": night})
            for d, occ in nights.items():
                try:
                    hist.put_item(
                        Item={"shelterId": sid, "date": d, "occupied": int(occ), "capacity": int(r["capacity"]),
                              "source": "dusib", "asOf": dusib.night_as_of(d), "city": "delhi",
                              "expiresAt": int(now().timestamp()) + 400 * 24 * 3600},
                        ConditionExpression="attribute_not_exists(shelterId) OR #src = :dusib",
                        ExpressionAttributeNames={"#src": "source"},
                        ExpressionAttributeValues={":dusib": "dusib"})
                except Exception:
                    pass  # staff already recorded this date
        if item.get("occupied") is not None:
            with_count += 1
        if item.get("lat") is not None:
            with_location += 1
        tbl.put_item(Item=to_ddb(item))
        updated += 1

    return {"source": "DUSIB", "sourceUpdatedAt": report["updatedAt"], "reportDates": report["dates"],
            "shelters": updated, "withLocation": with_location, "withRecentCount": with_count,
            "detailsRefreshed": len(details), "totalCapacity": sum(int(r["capacity"]) for r in rows)}


__all__ = ["handler", "sync", "Decimal"]
