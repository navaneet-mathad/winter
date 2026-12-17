#!/usr/bin/env python3
"""Load SAMPLE shelters and risk zones for Delhi into the deployed stack.

All shelter names, capacities and codes are made up for the demo and are marked
isSampleData=true. Locations are approximate areas where night shelters commonly operate.

Usage:
  python scripts/seed.py --stack raat-basera --region ap-south-1
  python scripts/seed.py --stack raat-basera --region ap-south-1 --demo-history 40
      (also adds 40 closed past reports from the last 7 days so the risk map has history)
"""
from __future__ import annotations

import argparse
import random
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import boto3

# name, area, lat, lng, capacity
SHELTERS = [
    ("Kashmere Gate ISBT", "Kashmere Gate", 28.6675, 77.2280, 120),
    ("Yamuna Pushta A", "Yamuna Pushta", 28.6560, 77.2440, 150),
    ("Yamuna Pushta B", "Yamuna Pushta", 28.6520, 77.2470, 100),
    ("Jama Masjid", "Old Delhi", 28.6507, 77.2334, 60),
    ("Old Delhi Railway Station", "Old Delhi", 28.6610, 77.2273, 80),
    ("Paharganj", "New Delhi Rly Stn", 28.6430, 77.2140, 70),
    ("Hanuman Mandir", "Connaught Place", 28.6290, 77.2140, 50),
    ("Nizamuddin", "Nizamuddin", 28.5910, 77.2425, 90),
    ("Sarai Kale Khan", "Nizamuddin", 28.5890, 77.2560, 110),
    ("AIIMS Gate", "AIIMS / Safdarjung", 28.5672, 77.2100, 100),
    ("Safdarjung", "AIIMS / Safdarjung", 28.5680, 77.2060, 60),
    ("Lodhi Road", "Lodhi Road", 28.5880, 77.2270, 40),
    ("Rajghat", "Rajghat", 28.6406, 77.2495, 70),
    ("Geeta Colony", "Geeta Colony", 28.6550, 77.2700, 50),
    ("Shahdara", "Shahdara", 28.6730, 77.2890, 60),
    ("Anand Vihar ISBT", "Anand Vihar", 28.6469, 77.3159, 90),
    ("Azadpur Mandi", "Azadpur", 28.7080, 77.1760, 80),
    ("Karol Bagh", "Karol Bagh", 28.6519, 77.1909, 40),
    ("Okhla", "Okhla", 28.5355, 77.2710, 50),
    ("Kalkaji", "Kalkaji", 28.5490, 77.2590, 40),
]

ZONES = [
    ("kashmere-gate", "Kashmere Gate", 28.6670, 77.2290),
    ("yamuna-pushta", "Yamuna Pushta", 28.6545, 77.2450),
    ("old-delhi", "Old Delhi / Jama Masjid", 28.6560, 77.2300),
    ("ndls-paharganj", "New Delhi Rly Stn / Paharganj", 28.6430, 77.2170),
    ("connaught-place", "Connaught Place", 28.6315, 77.2167),
    ("nizamuddin", "Nizamuddin / Sarai Kale Khan", 28.5900, 77.2490),
    ("aiims", "AIIMS / Safdarjung", 28.5675, 77.2080),
    ("anand-vihar", "Anand Vihar", 28.6469, 77.3159),
    ("azadpur", "Azadpur", 28.7080, 77.1760),
    ("okhla", "Okhla", 28.5355, 77.2710),
]


def outputs(stack: str, region: str) -> dict:
    cfn = boto3.client("cloudformation", region_name=region)
    out = cfn.describe_stacks(StackName=stack)["Stacks"][0]["Outputs"]
    return {o["OutputKey"]: o["OutputValue"] for o in out}


def d(x: float) -> Decimal:
    return Decimal(str(x))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--stack", default="raat-basera")
    ap.add_argument("--region", default="ap-south-1")
    ap.add_argument("--demo-history", type=int, default=0)
    args = ap.parse_args()

    out = outputs(args.stack, args.region)
    ddb = boto3.resource("dynamodb", region_name=args.region)
    shelters = ddb.Table(out["SheltersTableName"])
    state = ddb.Table(out["StateTableName"])
    reports = ddb.Table(out["ReportsTableName"])
    rng = random.Random(42)

    with shelters.batch_writer() as bw:
        for i, (name, area, lat, lng, cap) in enumerate(SHELTERS, 1):
            bw.put_item(Item={
                "shelterId": f"dl-{i:02d}",
                "name": f"{name} (sample)",
                "area": area,
                "lat": d(lat), "lng": d(lng),
                "capacity": cap,
                "occupied": int(cap * rng.uniform(0.55, 0.97)),
                "checkinCode": secrets.token_hex(3).upper(),
                "isSampleData": True,
            })
    print(f"Loaded {len(SHELTERS)} sample shelters")

    state.put_item(Item={"pk": "zones", "zones": [
        {"zoneId": z, "name": n, "lat": d(la), "lng": d(lo)} for z, n, la, lo in ZONES]})
    print(f"Loaded {len(ZONES)} risk zones")

    if args.demo_history:
        # Weighted so the river-bank and station zones show up as hotspots.
        weights = [6, 9, 5, 5, 2, 6, 3, 2, 2, 1]
        now = datetime.now(timezone.utc)
        with reports.batch_writer() as bw:
            for _ in range(args.demo_history):
                _, name, lat, lng = rng.choices(ZONES, weights=weights)[0]
                created = now - timedelta(days=rng.uniform(1, 7), hours=rng.uniform(0, 6))
                bw.put_item(Item={
                    "reportId": str(uuid.uuid4()),
                    "status": "at_shelter",  # closed, so the triage agent ignores it
                    "lat": d(round(lat + rng.uniform(-0.01, 0.01), 5)),
                    "lng": d(round(lng + rng.uniform(-0.01, 0.01), 5)),
                    "note": "demo history",
                    "urgency": rng.randint(2, 5),
                    "createdAt": created.isoformat(timespec="seconds"),
                    "updatedAt": created.isoformat(timespec="seconds"),
                    "isDemo": True,
                    "expiresAt": int((now + timedelta(days=30)).timestamp()),
                })
        print(f"Added {args.demo_history} demo history reports")

    print("\nShelter check-in QR codes are shown in the volunteer app under 'Shelter QR codes'.")


if __name__ == "__main__":
    main()
