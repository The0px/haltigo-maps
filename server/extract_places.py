"""Make a compact public street and destination index for the tram area."""
from collections import Counter, defaultdict
from math import hypot
import json
import re
import sys

import osmium as osm

from extract_osm import ROOT, inside

UNSUITABLE = re.compile(r"https?:|@|\+32|<[^>]*>|\b\d{7,}\b|[\x00-\x1f]", re.IGNORECASE)

ROADS = {
    "primary", "secondary", "tertiary", "unclassified", "residential", "living_street",
    "pedestrian", "footway", "cycleway", "path", "steps", "road",
}
AMENITY = {
    "university": "education", "college": "education", "school": "education",
    "library": "culture", "arts_centre": "culture", "theatre": "culture", "cinema": "culture",
    "townhall": "civic", "post_office": "civic", "police": "civic", "courthouse": "civic",
    "community_centre": "civic", "marketplace": "shop", "place_of_worship": "landmark",
    "hospital": "health", "clinic": "health", "pharmacy": "health",
    "restaurant": "food", "cafe": "food", "fast_food": "food", "food_court": "food",
}
PLACES = {
    "museum": "culture", "gallery": "culture", "attraction": "landmark",
    "hotel": "building", "hostel": "building", "information": "civic",
}
SPORT = {"sports_centre", "stadium", "fitness_centre", "swimming_pool", "sports_hall"}
# Aim at the doors along the pedestrian frontage on Place Verte (OSM way
# 1094967693), not at the corner of the square or the car park on Tirou.
# https://www.rivegauche.shopping/fr/horaires-et-acces
RIVE_GAUCHE = 1416807007
PLAZA = 1094967693


def category(t):
    shop = t.get("shop")
    if shop == "mall":
        return "mall"
    if shop and shop not in {"no", "vacant", "closed", "abandoned", "disused"}:
        return "shop"
    if t.get("amenity") in AMENITY:
        return AMENITY[t["amenity"]]
    if t.get("tourism") in PLACES:
        return PLACES[t["tourism"]]
    if t.get("leisure") in SPORT:
        return "sport"
    if t.get("leisure") in {"park", "garden"}:
        return "park"
    if t.get("aeroway") in {"aerodrome", "terminal"} or t.get("railway") in {"station", "halt"}:
        return "transport"
    if t.get("building") in {"public", "university", "hospital", "stadium", "train_station", "civic", "museum"}:
        return "building"
    if t.get("highway") in ROADS or t.get("place") == "square":
        return "street"


def distance(a, b):
    return hypot((a[0] - b[0]) * 70800, (a[1] - b[1]) * 111195)


def middle(points):
    centre = tuple(sum(axis) / len(points) for axis in zip(*points))
    return min(points, key=lambda p: distance(p, centre))


def cell(point):
    return int(point[0] * 200), int(point[1] * 320)


def locality(areas, point, street):
    # A name such as "Rue de la Station" recurs in many towns. Only infer
    # a locality from matching street names in this block and its neighbours.
    x, y = cell(point)
    votes = Counter()
    for i in range(x - 1, x + 2):
        for j in range(y - 1, y + 2):
            votes.update(areas.get((i, j, street), {}))
    if votes:
        city, count = votes.most_common(1)[0]
        if count >= 2 and count >= 0.75 * sum(votes.values()):
            return city
    return ""


def extract(source):
    venues, doors, settlements = [], {}, []
    streets, areas = defaultdict(list), defaultdict(Counter)
    plaza = None
    elements = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    for obj in elements.with_filter(osm.filter.KeyFilter("name", "entrance", "addr:city", "highway")):
        node = obj.is_node()
        loc = obj.location if node else obj.nodes[0].location if obj.nodes else None
        if loc is None or not inside(loc):
            continue
        t = obj.tags
        name = t.get("name:fr") or t.get("name")
        city = " ".join(filter(None, (t.get("addr:postcode"), t.get("addr:city"))))
        street = t.get("addr:street", "")
        # Keep aggregate street/locality associations only. Do not collect
        # house numbers, contact data or names on residential buildings.
        if street and t.get("addr:city"):
            areas[(*cell((loc.lon, loc.lat)), street)][city] += 1
        if t.get("access") in {"private", "no", "employees"} or t.get("foot") in {"no", "private"}:
            continue
        if node:
            if t.get("entrance") in {"yes", "main", "shop"} and t.get("level", "0") == "0":
                doors[obj.id] = t.get("entrance") == "main"
            if name and t.get("place") in {"town", "village", "city", "suburb"}:
                settlements.append(((loc.lon, loc.lat), name))
        if not node and obj.id == PLAZA:
            points = {n.ref: (n.lon, n.lat) for n in obj.nodes if n.location.valid()}
            a, b = points[10027868276], points[5372647276]
            plaza = tuple(x + 0.35 * (y - x) for x, y in zip(a, b))
        if not name or len(name) < 2 or len(name) > 85:
            continue
        kind = category(t)
        if not kind:
            continue
        if node:
            point = (loc.lon, loc.lat)
        else:
            nodes = [(n.ref, (n.lon, n.lat)) for n in obj.nodes if n.location.valid()]
            if not nodes:
                continue
            if obj.id == RIVE_GAUCHE:
                continue
            if name == "Rive Gauche" and kind == "mall" and t.get("building") == "residential":
                continue
            if kind == "street":
                streets[name].extend(p for _, p in nodes)
                continue
            entrances = [(doors[ref], p) for ref, p in nodes if ref in doors]
            if entrances:
                point = max(entrances, key=lambda e: e[0])[1]
            else:
                point = middle([p for _, p in nodes])
        if kind != "street":
            aliases = [t.get(k) for k in ("short_name", "alt_name", "brand", "name")]
            aliases = dict.fromkeys(a for a in aliases if a and a.casefold() != name.casefold() and len(a) < 65)
            venues.append((name, street, city, kind, point, " ".join(aliases)))

    if not plaza:
        raise ValueError("Check the pedestrian approach to Rive Gauche on Place Verte")
    venues.append(("Rive Gauche", "Place Verte 20", "6000 Charleroi", "mall", plaza, "Shopping Centre commercial"))
    for name, points in streets.items():
        # Keep distinct streets with the same name in different towns.
        groups = []
        for point in points:
            group = next((g for g in groups if distance(point, g[0]) < 1600), None)
            if group is None:
                groups.append([point])
            else:
                group.append(point)
        for group in groups:
            venues.append((name, "", "", "street", middle(group), ""))
    rows = []
    for name, street, city, kind, point, aliases in venues:
        near, district = min(settlements, key=lambda item: distance(item[0], point))
        if not city or city.isnumeric():
            city = locality(areas, point, street or name)
        if not city and distance(near, point) < 3000:
            city = "≈ " + district
        row = [name, street, city, kind, round(point[0], 6), round(point[1], 6)]
        if aliases:
            row.append(aliases)
        if not any(UNSUITABLE.search(value) for value in (name, street, city, aliases)):
            rows.append(row)
    return sorted(rows)


if __name__ == "__main__":
    index = extract(sys.argv[1])
    target = ROOT / "shared/destinations.json"
    target.write_text("[\n" + ",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in index) + "\n]\n")
    print(Counter(row[3] for row in index), len(index), "records", target.stat().st_size, "bytes")
