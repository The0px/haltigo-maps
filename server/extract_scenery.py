"""Compact OSM building outlines and nearby streets for the tram cab. No addresses."""
import gzip
import json
import math
import sys
from collections import Counter
import osmium as osm
from extract_osm import ROOT, inside

# One-metre local grid. Keep the same origin and scale as the Three.js scene.
ORIGIN = [4.445, 50.412]
SCALE = [round(111195 * math.cos(math.radians(ORIGIN[1]))), -111195]


def xy(lon, lat):
    return round((lon - ORIGIN[0]) * SCALE[0]), round((lat - ORIGIN[1]) * SCALE[1])


def corridor():
    cells = set()
    for rail in json.loads((ROOT / "data/rails.json").read_text()):
        previous = None
        for coords in rail["coords"]:
            x, z = xy(*coords)
            if previous:
                px, pz = previous
                count = max(1, math.ceil(math.hypot(x - px, z - pz) / 30))
                for i in range(count):
                    cx, cz = int((px + (x - px) * i / count) // 40), int((pz + (z - pz) * i / count) // 40)
                    cells.update((cx + u, cz + v) for u in range(-3, 4) for v in range(-3, 4))
            previous = (x, z)
    return cells


def category(tags):
    building = tags.get("building")
    if building and building not in {"no", "ruins", "construction", "shed", "garage", "garages", "roof"}:
        return "factory" if building in {"industrial", "warehouse", "retail", "commercial", "hangar"} else "building"
    if tags.get("natural") == "water" or tags.get("waterway") in {"riverbank", "river", "canal"}:
        return "water"
    if tags.get("landuse") in {"forest", "meadow", "grass", "orchard"} or tags.get("leisure") == "park" or tags.get("natural") in {"wood", "scrub"}:
        return "green"
    road = tags.get("highway")
    if road in {"primary", "secondary", "trunk", "motorway", "tertiary", "motorway_link"}:
        return "avenue"
    if road in {"residential", "living_street", "unclassified", "service"}:
        return "street"


def height(tags, kind):
    if kind not in {"factory", "building"}:
        return 0
    for key, factor in [("height", 1), ("building:levels", 3.2)]:
        try:
            return min(85, max(3, round(float(tags.get(key, "").rstrip(" m").replace(",", ".")) * factor)))
        except ValueError:
            pass
    return 0


def collect(source):
    cells = corridor()
    features = []
    objects = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    for obj in objects.with_filter(osm.filter.KeyFilter("building", "highway", "landuse", "natural", "waterway", "leisure")):
        if not obj.is_way() or len(obj.nodes) < 2 or not inside(obj.nodes[0].location):
            continue
        kind = category(obj.tags)
        if not kind or obj.tags.get("tunnel") == "yes":
            continue
        points = []
        close = False
        for node in obj.nodes:
            if not node.location.valid():
                continue
            x, z = xy(node.lon, node.lat)
            if points and points[-1] == (x, z):
                continue
            if (x // 40, z // 40) in cells:
                close = True
            if len(points) > 1:
                a, b = points[-2]
                c, d = points[-1]
                if (x - c) * (d - b) == (z - d) * (c - a):
                    points.pop()
            points.append((x, z))
        if not close or len(points) < 2:
            continue
        if kind in {"building", "factory", "green", "water"}:
            if points[0] != points[-1]:
                if kind != "water":
                    continue
                kind = "river"
            else:
                points.pop()
                if len(points) < 3:
                    continue
                area = abs(sum(x * points[i - 1][1] - z * points[i - 1][0] for i, (x, z) in enumerate(points)))
                if area < 38:
                    continue
        features.append([kind, height(obj.tags, kind), [v for p in points for v in p]])
    return {"origin": ORIGIN, "scale": SCALE, "features": features}


if __name__ == "__main__":
    result = collect(sys.argv[1])
    print(Counter(f[0] for f in result["features"]))
    data = json.dumps(result, separators=(",", ":")).encode()
    (ROOT / "data/scenery.json.gz").write_bytes(gzip.compress(data, mtime=0))
