"""Generate DEMO shelters for every city except Delhi (which has real DUSIB data).
Deterministic: the same input always gives the same file. Output: frontend/src/demo/shelters.json"""
import hashlib, json, math, os, sys
sys.path.insert(0, os.path.dirname(__file__))
from demo_areas import AREAS

cities = json.load(open('frontend/src/cities.json'))
FAC = ['blankets', 'beds', 'drinking_water', 'toilets', 'electricity', 'meals', 'tea', 'bathing', 'medical', 'lockers', 'cctv', 'heating']

def rnd(*parts):
    h = hashlib.sha256('|'.join(map(str, parts)).encode()).digest()
    return int.from_bytes(h[:8], 'big') / 2**64

out, missing = {}, []
for c in cities:
    if c['id'] == 'delhi':
        continue
    areas = AREAS.get(c['id'])
    if not areas:
        missing.append(c['id']); continue
    big = len(areas) >= 6
    rows = []
    for i, area in enumerate(areas):
        n = 2 if (big and rnd(c['id'], area, 'n') < 0.5) else 1
        for j in range(n):
            r = rnd(c['id'], area, j, 'r')
            ang = 2 * math.pi * (i / len(areas)) + (j * 0.35) + rnd(c['id'], area, 'a') * 0.4
            km = (2.0 + 4.5 * rnd(c['id'], area, 'd')) if big else (0.8 + 2.4 * rnd(c['id'], area, 'd'))
            lat = c['lat'] + (km / 111.0) * math.cos(ang)
            lng = c['lng'] + (km / (111.0 * math.cos(math.radians(c['lat'])))) * math.sin(ang)
            cat = 'general'
            if r < 0.12: cat = 'women'
            elif r < 0.22: cat = 'families'
            elif r < 0.26: cat = 'children'
            cap = int(20 + 80 * rnd(c['id'], area, j, 'cap')) // 5 * 5
            rep = rnd(c['id'], area, j, 'rep')
            occ = None if rep < 0.15 else min(cap, int(cap * (0.35 + 0.7 * rnd(c['id'], area, j, 'occ'))))
            facs = [f for k, f in enumerate(FAC) if k < 4 or rnd(c['id'], area, j, f) < 0.45]
            if cat == 'women': facs.append('women_staff')
            if cat in ('families', 'children'): facs.append('child_friendly')
            sid = f"demo-{c['id']}-{i + 1:02d}{'abc'[j]}"
            rows.append({
                'shelterId': sid, 'city': c['id'],
                'name': f"Demo Shelter {i + 1}{'' if n == 1 else 'AB'[j]} · {area}",
                'area': area, 'category': cat, 'capacity': cap, 'occupied': occ,
                'lat': round(lat, 5), 'lng': round(lng, 5), 'facilities': facs,
                'hours': '6 PM – 8 AM', 'status': 'active', 'isDemo': True,
                'address': f"Approximate location near {area}, {c['name']} (demo data)",
                'sourceName': 'DEMO', 'occupancySource': 'demo',
            })
    out[c['id']] = rows

assert not missing, f'no areas for: {missing}'
os.makedirs('frontend/src/demo', exist_ok=True)
json.dump(out, open('frontend/src/demo/shelters.json', 'w'), separators=(',', ':'), ensure_ascii=False)
total = sum(len(v) for v in out.values())
print(f'{len(out)} cities, {total} demo shelters, {os.path.getsize("frontend/src/demo/shelters.json") // 1024} KB')
