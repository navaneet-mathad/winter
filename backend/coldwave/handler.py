"""Cold-wave watcher for every Indian city in cities.json.

Every 30 minutes (EventBridge Scheduler) it fetches the current temperature of all cities in a
couple of Open-Meteo calls. A city whose temperature is at or below the threshold switches to
cold-wave mode: a banner in the app and one alert to volunteers when it starts.

Demo tip: invoke with {"city": "delhi", "forceTempC": 3} to switch one city on,
{"city": "delhi", "forceTempC": 15} to end it.
"""
from __future__ import annotations

import os

from rbc_common import (
    CITIES, CITY_BY_ID, current_temperatures, log, now_iso, publish_alert, state_key, state_table,
    to_ddb,
)


def handler(event, _context):
    event = event or {}
    threshold = float(os.environ.get("COLD_WAVE_THRESHOLD_C", "6"))

    if "forceTempC" in event:
        cities = [CITY_BY_ID[event.get("city", "delhi")]]
        temps, source = [float(event["forceTempC"])], "manual"
    else:
        cities = CITIES
        temps, source = current_temperatures([(c["lat"], c["lng"]) for c in cities]), "open-meteo"

    tbl = state_table()
    active_now = []
    for city, temp in zip(cities, temps):
        if temp is None:
            continue
        pk = state_key("coldwave", city["id"])
        previous = tbl.get_item(Key={"pk": pk}).get("Item") or {}
        active = temp <= threshold
        tbl.put_item(Item=to_ddb({
            "pk": pk, "city": city["id"], "cityName": city["name"], "tempC": temp,
            "thresholdC": threshold, "isActive": active, "source": source, "updatedAt": now_iso(),
            "activeSince": (previous.get("activeSince") if previous.get("isActive") else now_iso())
            if active else None,
        }))
        if active:
            active_now.append(f"{city['name']} ({temp:.1f} C)")
        if active and not previous.get("isActive"):
            publish_alert(
                f"COLD WAVE: {city['name']} is at {temp:.1f} C",
                f"Cold-wave mode is ON for {city['name']}, {city['state']} ({temp:.1f} C, threshold "
                f"{threshold:.0f} C).\nPeople sleeping outside are at serious risk tonight. Please go "
                "on duty if you can and keep the volunteer dashboard open.",
            )
    log("coldwave checked", cities=len(cities), active=active_now, source=source)
    return {"ok": True, "active": active_now}
