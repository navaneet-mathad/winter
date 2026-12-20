"""Parser for the Delhi Urban Shelter Improvement Board (DUSIB) public occupancy report.

Source: https://delhishelterboard.in/occupancy-report/ (updated by DUSIB every day). The page lists
every night shelter with its capacity and the day and night occupancy reported for the last 7 days.
Each shelter has a detail page (ns-detail.php?nsid=<code>) with its purpose (general, women,
families...), building type, operating agency, contact numbers and map location.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

from bs4 import BeautifulSoup

BASE = "https://delhishelterboard.in/occupancy-report/"
DETAIL = BASE + "ns-detail.php?nsid={nsid}"

PURPOSE_TO_CATEGORY = {
    "general": "general", "women": "women", "families": "families", "family": "families",
    "children": "children", "recovery shelter": "recovery", "disabled person": "disabled",
    "drug addicts": "deaddiction",
}
DATE_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")
CODE_RE = re.compile(r"^\d{3}$")
OPEN_RE = re.compile(r"Open on (\d{2})-(\d{2})-(\d{4})")
UPDATED_RE = re.compile(r"Report Last Updated on\s*\w+,\s*(\d{1,2}) (\w{3}), (\d{4}) at (\d{1,2}):(\d{2}):(\d{2}) (am|pm)",
                        re.I)


def _clean(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").replace("\xa0", " ")).strip()


def _int(text: str) -> int | None:
    t = _clean(text)
    return int(t) if t.isdigit() else None


def parse_updated_at(html: str) -> str | None:
    """'Report Last Updated on Sun, 20 Dec, 2026 at 09:30:16 am' -> ISO time in IST."""
    m = UPDATED_RE.search(re.sub(r"\s+", " ", html))
    if not m:
        return None
    d, mon, y, hh, mm, ss, ap = m.groups()
    h = int(hh) % 12 + (12 if ap.lower() == "pm" else 0)
    dt = datetime.strptime(f"{d} {mon} {y}", "%d %b %Y").replace(hour=h, minute=int(mm), second=int(ss))
    return dt.strftime("%Y-%m-%dT%H:%M:%S+05:30")


def parse_report(html: str) -> dict:
    """Returns {"updatedAt", "dates": [YYYY-MM-DD...], "shelters": [{code, name, type, capacity,
    openedOn, nights: {date: occupancy}}]}. Nights with no report ('NA') are left out."""
    soup = BeautifulSoup(html, "html.parser")
    dates: list[str] = []
    shelters: list[dict] = []
    section = ""
    for tr in soup.find_all("tr"):
        cells = tr.find_all("td", recursive=False)
        if not cells:
            continue
        # header row with the 7 report dates
        if not dates:
            found = [DATE_RE.match(_clean(td.get_text())) for td in cells]
            found = [m for m in found if m]
            if len(found) >= 3:
                dates = [f"{m.group(3)}-{m.group(2)}-{m.group(1)}" for m in found]
                continue
        # section header: one wide cell such as "RCC BUILDING" / "TENT"
        if len(cells) == 1 and cells[0].get("colspan"):
            section = _clean(cells[0].get_text()).title()
            continue
        if len(cells) < 4 or not dates or not CODE_RE.match(_clean(cells[1].get_text())):
            continue
        code = _clean(cells[1].get_text())
        name_cell = cells[2]
        link = name_cell.find("a")
        name = _clean(link.get_text() if link else name_cell.get_text()).rstrip(". ")
        opened = OPEN_RE.search(name_cell.get_text())
        nights: dict[str, int] = {}
        values = cells[4:4 + 2 * len(dates)]
        for i, d in enumerate(dates):
            if 2 * i + 1 < len(values):
                v = _int(values[2 * i + 1].get_text())
                if v is not None:
                    nights[d] = v
        shelters.append({
            "code": code,
            "name": name,
            "shelterType": section,
            "capacity": _int(cells[3].get_text()) or 0,
            "openedOn": f"{opened.group(3)}-{opened.group(2)}-{opened.group(1)}" if opened else None,
            "nights": nights,
        })
    return {"updatedAt": parse_updated_at(html), "dates": dates, "shelters": shelters}


def parse_detail(html: str) -> dict:
    """Label/value rows of a shelter detail page plus its map location."""
    soup = BeautifulSoup(html, "html.parser")
    fields: dict[str, str] = {}
    for tr in soup.find_all("tr"):
        cells = tr.find_all("td", recursive=False)
        if len(cells) == 2:
            label = _clean(cells[0].get_text())
            if label and len(label) < 40 and label not in fields:
                fields[label] = _clean(cells[1].get_text())
    # DUSIB's page names the variables the wrong way round: "lng" holds the latitude.
    a = re.search(r"var\s+lng\s*=\s*(-?\d+\.\d+)", html)
    b = re.search(r"var\s+lat\s*=\s*(-?\d+\.\d+)", html)
    lat = lng = None
    if a and b:
        x, y = float(a.group(1)), float(b.group(1))
        lat, lng = (x, y) if x < y else (y, x)  # Delhi: latitude ~28.6, longitude ~77.2
        if not (27.5 < lat < 29.5 and 76.0 < lng < 78.5):
            lat = lng = None  # outside the Delhi region: treat as not published
    purpose = fields.get("Purpose", "").strip()

    def phone(label: str) -> str | None:
        digits = re.sub(r"\D", "", fields.get(label, ""))
        return digits if len(digits) == 10 and digits[0] in "6789" else None

    return {
        "status": (fields.get("Status") or "Active").lower(),
        "purpose": purpose,
        "category": PURPOSE_TO_CATEGORY.get(purpose.lower(), "general"),
        "area": fields.get("Revenue Dist Name") or None,
        "agencyName": fields.get("Agency Name") or fields.get("HRC Name") or None,
        "agencyPhone": phone("Agency Contact No.") or phone("HRC Contact No."),
        "caretakerPhone": phone("Caretaker Mobile No."),
        "divisionPhone": phone("Divisional Contact No."),
        "waterSource": fields.get("Drinking Water Source") or None,
        "lat": lat,
        "lng": lng,
    }


def night_as_of(night: str) -> str:
    """Occupancy for the night of D is counted by the next morning: D+1 06:00 IST."""
    d = date.fromisoformat(night) + timedelta(days=1)
    return f"{d.isoformat()}T06:00:00+05:30"
