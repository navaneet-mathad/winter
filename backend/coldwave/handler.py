"""Cold-wave watcher. Every 30 minutes (EventBridge Scheduler) checks the city temperature.
When it drops to the threshold, cold-wave mode switches on: a banner in the app and one
alert to every volunteer.

Demo tip: invoke with {"forceTempC": 3} to switch cold-wave mode on, {"forceTempC": 15} to end it.
"""
from __future__ import annotations

import os

from rbc_common import current_temperature, log, now_iso, publish_alert, state_table, to_ddb


def handler(event, _context):
    event = event or {}
    city = os.environ.get("CITY_NAME", "the city")
    threshold = float(os.environ.get("COLD_WAVE_THRESHOLD_C", "6"))

    if "forceTempC" in event:
        temp, source = float(event["forceTempC"]), "manual"
    else:
        temp = current_temperature(float(os.environ["CITY_LAT"]), float(os.environ["CITY_LNG"]))
        source = "open-meteo"
    if temp is None:
        log("temperature unavailable, keeping previous state")
        return {"ok": False}

    tbl = state_table()
    previous = tbl.get_item(Key={"pk": "coldwave"}).get("Item") or {}
    active = temp <= threshold
    item = {"pk": "coldwave", "city": city, "tempC": temp, "thresholdC": threshold,
            "isActive": active, "source": source, "updatedAt": now_iso(),
            "activeSince": previous.get("activeSince") if previous.get("isActive") and active
            else (now_iso() if active else None)}
    tbl.put_item(Item=to_ddb(item))

    if active and not previous.get("isActive"):
        publish_alert(
            f"COLD WAVE: {city} is at {temp:.1f} C",
            f"Cold-wave mode is ON for {city} ({temp:.1f} C, threshold {threshold:.0f} C).\n"
            "People sleeping outside are at serious risk tonight. Please go on duty if you can "
            "and keep the volunteer dashboard open.",
        )
    log("coldwave checked", tempC=temp, active=active, source=source)
    return {"ok": True, "isActive": active, "tempC": temp}
