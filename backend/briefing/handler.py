"""Agent 2 - Tonight's Risk Map + briefing, for every Indian city in cities.json.

Runs every evening at 18:00 IST (EventBridge Scheduler) for all cities, or on demand for one
city from the volunteer app. On the nightly run the Bedrock agent writes the plan for the
coldest cities (forecast low <= AI_MAX_TEMP_C, at most AI_MAX_CITIES); other cities get a
rule-based plan, which keeps cost and run time low.
  1. Scores each city zone for tonight: forecast minimum temperature (Open-Meteo),
     reports in the last 7 days, free beds nearby.
  2. A Strands agent on Amazon Bedrock reads those numbers through tools and writes a
     short, actionable plan: where to send volunteers and by when.
  3. The result is stored for the public risk map and emailed to volunteers (SNS).
"""
from __future__ import annotations

import os

from boto3.dynamodb.conditions import Attr

from rbc_common import (
    CITY_BY_ID, free_beds, haversine_km, iso_hours_ago, log, now_iso, publish_alert,
    reports_table, scan_all, shelters_table, state_key, state_table, to_ddb,
    tonight_min_temperatures,
)

AI_MAX_TEMP_C = float(os.environ.get("AI_MAX_TEMP_C", "9"))
AI_MAX_CITIES = int(os.environ.get("AI_MAX_CITIES", "8"))

ZONE_RADIUS_KM = 2.5
SHELTER_RADIUS_KM = 3.0


def handler(event, _context):
    event = event or {}
    if event.get("city"):  # on demand, one city, always try the agent
        return {"ok": True, "cities": [run_city(event["city"], event.get("requestedBy", "volunteer"), True)]}

    # Nightly run: all cities that have zones. Risk scores first, then AI for the coldest.
    city_ids = sorted(item["pk"].split("#", 1)[1] for item in scan_all(
        state_table(), FilterExpression=Attr("pk").begins_with("zones#"), ProjectionExpression="pk"))
    shared = {"shelters": scan_all(shelters_table()),
              "recent": scan_all(reports_table(), FilterExpression=Attr("createdAt").gte(iso_hours_ago(24 * 7)),
                                 ProjectionExpression="lat, lng")}
    scored = {cid: compute_zone_risks(cid, shared) for cid in city_ids if cid in CITY_BY_ID}
    cold = sorted((min([z["tonightMinC"] for z in zs if z["tonightMinC"] is not None] or [99]), cid)
                  for cid, zs in scored.items())
    ai_cities = {cid for t, cid in cold[:AI_MAX_CITIES] if t <= AI_MAX_TEMP_C}
    done = [run_city(cid, "schedule", cid in ai_cities, zones) for cid, zones in scored.items()]
    log("nightly briefings saved", cities=len(done), ai=len(ai_cities))
    return {"ok": True, "cities": done}


def run_city(city_id: str, requested_by: str, use_ai: bool, zones: list[dict] | None = None) -> str:
    city = CITY_BY_ID[city_id]
    zones = zones if zones is not None else compute_zone_risks(city_id)
    if not zones:
        log("no zones for city - run scripts/seed.py", city=city_id)
        return city_id

    briefing = None
    if use_ai and os.environ.get("BEDROCK_MODEL_ID"):
        try:
            briefing = ai_briefing(zones, city_id)
            briefing["source"] = "agent"
        except Exception as exc:
            log("briefing agent failed, using rules", city=city_id, error=repr(exc))
    if briefing is None:
        briefing = rule_briefing(zones)
        briefing["source"] = "rules"

    temps = [z["tonightMinC"] for z in zones if z["tonightMinC"] is not None]
    item = {
        "pk": state_key("briefing", city_id),
        "city": city_id,
        "cityName": city["name"],
        "generatedAt": now_iso(),
        "requestedBy": requested_by,
        "cityMinTempC": min(temps) if temps else None,
        "zones": zones,
        **briefing,
    }
    state_table().put_item(Item=to_ddb(item))

    if briefing["source"] == "agent" or any(z["riskLevel"] == "high" for z in zones):
        lines = [briefing["headline"], "", briefing["summary"], ""]
        for a in briefing["actions"]:
            lines.append(f"- {a['zone']}: {a['volunteers']} volunteer(s) by {a['by']} - {a['why']}")
        publish_alert(f"{city['name']} tonight: {briefing['headline']}", "\n".join(lines))
    return city_id


# ------------------------------------------------------------------ risk scoring (deterministic)
def risk_score(min_temp: float | None, recent_reports: int, beds_nearby: int) -> int:
    """0-100. Cold drives most of the score, then where people were found recently,
    then whether shelters nearby can absorb them."""
    cold = 0.0 if min_temp is None else max(0.0, min(1.0, (14 - min_temp) / 12))
    score = cold * 55 + min(recent_reports, 10) * 3.5
    if beds_nearby == 0:
        score += 10
    elif beds_nearby < 10:
        score += 5
    return int(round(min(100, score)))


def level(score: int) -> str:
    return "high" if score >= 60 else "medium" if score >= 35 else "low"


def compute_zone_risks(city_id: str, shared: dict | None = None) -> list[dict]:
    item = state_table().get_item(Key={"pk": state_key("zones", city_id)}).get("Item") or {}
    zones = item.get("zones", [])
    if not zones:
        return []
    zones = [{**z, "lat": float(z["lat"]), "lng": float(z["lng"])} for z in zones]
    shared = shared or {}
    shelters = shared.get("shelters") or scan_all(shelters_table(), FilterExpression=Attr("city").eq(city_id))
    recent = shared.get("recent")
    if recent is None:
        recent = scan_all(reports_table(), FilterExpression=Attr("createdAt").gte(iso_hours_ago(24 * 7))
                          & Attr("city").eq(city_id), ProjectionExpression="lat, lng")
    temps = tonight_min_temperatures([(z["lat"], z["lng"]) for z in zones])

    out = []
    for z, t in zip(zones, temps):
        n_reports = sum(1 for r in recent
                        if haversine_km(z["lat"], z["lng"], float(r["lat"]), float(r["lng"])) <= ZONE_RADIUS_KM)
        beds = sum(free_beds(s) for s in shelters
                   if s.get("lat") is not None and s.get("lng") is not None and s.get("occupied") is not None
                   and haversine_km(z["lat"], z["lng"], float(s["lat"]), float(s["lng"])) <= SHELTER_RADIUS_KM)
        score = risk_score(t, n_reports, beds)
        out.append({"zoneId": z["zoneId"], "name": z["name"], "lat": z["lat"], "lng": z["lng"],
                    "tonightMinC": t, "reportsLast7Days": n_reports, "freeBedsNearby": beds,
                    "riskScore": score, "riskLevel": level(score)})
    out.sort(key=lambda z: -z["riskScore"])
    return out


# ------------------------------------------------------------------ AI briefing
SYSTEM_PROMPT = """You are the night-operations planner for Raat Basera Connect, a volunteer
cold-wave rescue service in an Indian city. Each evening you brief volunteer coordinators.
Call get_zone_risks first, then get_shelter_capacity. Then write a plan that a tired volunteer
can act on in 30 seconds: which zones to cover, how many volunteers, by what time (between
20:00 and 23:30), and one short reason each. Recommend 2 to 5 actions, highest risk first.
Mention shelters that are nearly full. Use plain English, no jargon, no invented numbers:
only use figures returned by the tools."""


def ai_briefing(zones: list[dict], city_id: str) -> dict:
    from pydantic import BaseModel, Field
    from strands import Agent, tool
    from strands.models import BedrockModel

    class Action(BaseModel):
        zone: str
        volunteers: int = Field(ge=1, le=10)
        by: str = Field(description="Time like 21:00")
        why: str = Field(description="Max 15 words")

    class Briefing(BaseModel):
        headline: str = Field(description="Max 12 words, e.g. 'Coldest night this week: 4 C, focus on Yamuna Pushta'")
        summary: str = Field(description="2-3 sentences")
        actions: list[Action]

    @tool
    def get_zone_risks() -> list:
        """Tonight's risk per zone: forecast minimum temperature, reports in the last 7 days,
        free shelter beds within 3 km, and a 0-100 risk score."""
        return zones

    @tool
    def get_shelter_capacity() -> list:
        """Every shelter with capacity, occupied and free beds."""
        return [{"name": s["name"], "area": s.get("area", ""), "capacity": int(s["capacity"]),
                 "occupiedLastReported": int(s["occupied"]), "freeBedsLastReported": free_beds(s),
                 "reportedFor": s.get("occupancyNight") or s.get("occupancyAsOf", "")}
                for s in scan_all(shelters_table(), FilterExpression=Attr("city").eq(city_id))
                if s.get("occupied") is not None and s.get("status", "active") == "active"]

    agent = Agent(
        model=BedrockModel(model_id=os.environ["BEDROCK_MODEL_ID"], temperature=0.3, max_tokens=1200),
        system_prompt=SYSTEM_PROMPT,
        tools=[get_zone_risks, get_shelter_capacity],
        callback_handler=None,
    )
    city = CITY_BY_ID[city_id]
    result = agent(f"Write tonight's volunteer plan for {city['name']}, {city['state']}.",
                   structured_output_model=Briefing)
    b = result.structured_output
    if b is None:
        raise RuntimeError("no structured output")
    return {"headline": b.headline, "summary": b.summary,
            "actions": [a.model_dump() for a in b.actions][:5]}


def rule_briefing(zones: list[dict]) -> dict:
    top = [z for z in zones if z["riskLevel"] != "low"][:4] or zones[:2]
    temps = [z["tonightMinC"] for z in zones if z["tonightMinC"] is not None]
    coldest = f"{min(temps):.0f} C" if temps else "unknown"
    actions = [{
        "zone": z["name"],
        "volunteers": 3 if z["riskLevel"] == "high" else 2,
        "by": "21:00" if z["riskLevel"] == "high" else "22:00",
        "why": f"{z['riskLevel']} risk, {z['reportsLast7Days']} recent reports, {z['freeBedsNearby']} beds nearby",
    } for z in top]
    return {
        "headline": f"Tonight's low {coldest}: cover {', '.join(a['zone'] for a in actions[:2])}",
        "summary": f"{len([z for z in zones if z['riskLevel'] == 'high'])} high-risk zones tonight. "
                   "Send volunteers to the zones below first.",
        "actions": actions,
    }
