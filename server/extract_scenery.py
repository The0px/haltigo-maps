"""Shared plan for the city and the cab, in local metres. No addresses."""

import gzip
import json
import math
import random
import sys
from collections import Counter, defaultdict
from itertools import pairwise

import osmium as osm
from extract_osm import ROOT, inside
from scene_projection import ORIGIN, SCALE, xy


def corridor():
    # Include the city inside the ring as well as both sides of the lines.
    cells = {(x, z) for x in range(-23, 24) for z in range(-23, 24)}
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


def scatter(path, cells, rng):
    """Scan horizontal spans inside woodland, including concave outlines."""
    for z in range(min(p[1] for p in path) + 4, max(p[1] for p in path), 13):
        hits = sorted(
            x + (a - x) * (z - y) / (b - y)
            for (x, y), (a, b) in zip(path, path[1:] + path[:1])
            if (y > z) != (b > z)
        )
        for left, right in zip(hits[::2], hits[1::2]):
            for x in range(round(left) + 5, round(right) - 3, 14):
                if (x // 40, z // 40) in cells:
                    yield x + rng.randint(-3, 3), z + rng.randint(-4, 4)


def crossing(node, prev, following, major):
    dx, dz = following[0] - prev[0], following[1] - prev[1]
    return [*node, round(math.degrees(math.atan2(dx, -dz))) % 180, 8 if major else 5]


def category(tags):
    building = tags.get("building")
    if building and building not in {"no", "ruins", "construction", "shed", "garage", "garages", "roof"}:
        return "factory" if building in {"industrial", "warehouse", "hangar"} else "building"
    if tags.get("barrier") in {"hedge", "fence", "wall", "retaining_wall"}:
        return {"hedge": "hedge", "fence": "fence"}.get(tags["barrier"], "wall")
    if tags.get("natural") == "water" or tags.get("waterway") in {"riverbank", "river", "canal"}:
        return "water"
    if (
        tags.get("landuse") in {"forest", "meadow", "grass", "orchard"}
        or tags.get("leisure") == "park"
        or tags.get("natural") in {"wood", "scrub"}
    ):
        return "green"
    road = tags.get("highway")
    if tags.get("amenity") == "parking" and tags.get("parking", "surface") == "surface":
        return "parking"
    if road == "pedestrian" and tags.get("area") == "yes":
        return "plaza"
    if tags.get("landuse") in {"industrial", "railway", "commercial", "brownfield", "construction"}:
        return "yard"
    if road and tags.get("bridge") in {"yes", "viaduct"} and road in {"motorway", "motorway_link"}:
        return "overpass"
    if tags.get("railway") == "rail":
        return "rail"
    if road in {"primary", "secondary", "trunk", "motorway", "tertiary", "motorway_link"}:
        return "avenue"
    if road in {"residential", "living_street", "unclassified", "service"}:
        return "street"
    if road in {"pedestrian", "cycleway", "footway"}:
        return "path"


def commercial(tags):
    return bool(
        tags.get("shop")
        or tags.get("amenity") in {"bar", "cafe", "restaurant", "fast_food", "bank", "pharmacy", "pub"}
    )


def frontage(outline, roads):
    """Choose a street-facing edge for doors. Party walls stay blind."""
    area = sum(x * v - u * y for (x, y), (u, v) in zip(outline, outline[1:] + outline[:1]))
    best, side = 32, -1
    for i, ((x, y), (a, b)) in enumerate(zip(outline, outline[1:] + outline[:1])):
        d = math.hypot(a - x, b - y)
        if d < 2.8:
            continue
        dx, dy = (a - x) / d, (b - y) / d
        cx, cy = (a + x) * 0.5, (b + y) * 0.5
        for u, v, penalty in roads.get((int(cx // 24), int(cy // 24)), ()):
            dist = ((u - cx) * dy - (v - cy) * dx) * (1 if area > 0 else -1)
            if not 1.8 < dist < best:
                continue
            k = abs((u - cx) * dx + (v - cy) * dy)
            score = dist + max(0, k - d * 0.28) * 2 + penalty
            if score < best:
                best, side = score, i
    return side


def point_inside(x, z, outline):
    return (
        sum(
            (b > z) != (d > z) and x < a + (c - a) * (z - b) / (d - b)
            for (a, b), (c, d) in zip(outline, outline[1:] + outline[:1])
        )
        % 2
        == 1
    )


def parked(outline):
    # Sparse illustration on the inside of surface lots. There is no live
    # traffic or occupancy information. Keep the four corners in the lot.
    area = sum(x * v - u * y for (x, y), (u, v) in zip(outline, outline[1:] + outline[:1]))
    accepted = []
    for (x, y), (a, b) in zip(outline, outline[1:] + outline[:1]):
        d = math.hypot(a - x, b - y)
        if d < 9:
            continue
        dx, dy = (a - x) / d, (b - y) / d
        nx, ny = (-dy, dx) if area > 0 else (dy, -dx)
        for i in range(3, round(d) - 2, 3):
            if (i // 3 + x + y) % 5 > 2:
                continue
            u, v = round(x + i * dx + 3.45 * nx), round(y + i * dy + 3.45 * ny)
            if any((u - p) ** 2 + (v - q) ** 2 < 6 for p, q in accepted):
                continue
            if all(
                point_inside(u + t * nx + w * dx, v + t * ny + w * dy, outline)
                for t in (-2.5, 2.5)
                for w in (-1, 1)
            ):
                yield [u, v, round(math.degrees(math.atan2(nx, -ny))) % 360]
                accepted.append((u, v))
                if len(accepted) >= 12:
                    return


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
    trees, woods, crossings, stripes = {}, [], set(), {}
    roads, shops, buildings = defaultdict(list), defaultdict(list), []
    signals, lights, cars = set(), {}, []
    rng = random.Random(64)

    def tree(x, z):
        trees.setdefault((round(x / 5), round(z / 5)), (x, z))

    objects = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    for obj in objects.with_filter(
        osm.filter.KeyFilter(
            "building",
            "highway",
            "landuse",
            "natural",
            "waterway",
            "leisure",
            "amenity",
            "shop",
            "barrier",
            "railway",
        )
    ):
        if obj.is_node():
            if inside(obj.location):
                x, z = xy(obj.lon, obj.lat)
                if (x // 40, z // 40) in cells:
                    if obj.tags.get("natural") == "tree":
                        tree(x, z)
                    if obj.tags.get("highway") == "crossing" and obj.tags.get("crossing") != "unmarked":
                        crossings.add(obj.id)
                    if obj.tags.get("highway") == "traffic_signals":
                        signals.add(obj.id)
                    if commercial(obj.tags):
                        shops[x // 24, z // 24].append((x, z))
            continue
        if len(obj.nodes) < 2 or not inside(obj.nodes[0].location):
            continue
        kind = category(obj.tags)
        row = obj.tags.get("natural") == "tree_row"
        if (not kind and not row) or obj.tags.get("tunnel") == "yes":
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
        if row:
            for (x, z), (u, v) in pairwise(points):
                steps = max(1, round(math.hypot(u - x, v - z) / 9))
                for i in range(steps):
                    tree(round(x + (u - x) * i / steps), round(z + (v - z) * i / steps))
            continue
        if kind in {"street", "avenue"} and obj.tags.get("highway") not in {"motorway", "service"}:
            nodes = [(n.ref, xy(n.lon, n.lat)) for n in obj.nodes if n.location.valid()]
            for i, (nid, p) in enumerate(nodes):
                if nid in crossings or nid in signals:
                    item = crossing(
                        p, nodes[max(i - 1, 0)][1], nodes[min(i + 1, len(nodes) - 1)][1], kind == "avenue"
                    )
                    (stripes if nid in crossings else lights)[nid] = item
        if kind in {"street", "avenue"}:
            for (x, y), (a, b) in pairwise(points):
                steps = max(1, math.ceil(math.hypot(a - x, b - y) / 4))
                for j in range(steps):
                    u, v = round(x + (a - x) * j / steps), round(y + (b - y) * j / steps)
                    for m in (-1, 0, 1):
                        for n in (-1, 0, 1):
                            roads[u // 24 + m, v // 24 + n].append(
                                (u, v, 13 if obj.tags.get("highway") == "service" else 0)
                            )
        if kind in {"building", "factory", "green", "water", "plaza", "yard", "parking"}:
            if points[0] != points[-1]:
                if kind != "water":
                    continue
                kind = "river"
            else:
                points.pop()
                if len(points) < 3:
                    continue
                area = abs(
                    sum(x * points[i - 1][1] - z * points[i - 1][0] for i, (x, z) in enumerate(points))
                )
                if area < 38:
                    continue
                if kind == "green" and (
                    obj.tags.get("natural") in {"wood", "scrub"}
                    or obj.tags.get("landuse") in {"forest", "orchard"}
                ):
                    woods.extend(scatter(points, cells, rng))
                if kind == "parking":
                    cars.extend(parked(points))
                if kind in {"factory", "building"}:
                    # Several large halls along the Sambre are tagged only
                    # building=yes. Keep the smaller houses in between.
                    x, z = points[0]
                    if -3190 < x < -1320 and -309 < z < 283 and area > 780:
                        kind = "factory"
                    building = obj.tags.get("building")
                    style = (
                        "hall"
                        if kind == "factory"
                        else (
                            "shop"
                            if commercial(obj.tags) or building in {"retail", "commercial", "supermarket"}
                            else "office"
                            if building in {"office", "school", "hospital", "public", "civic"}
                            else "house"
                            if building == "house"
                            else "apartments"
                            if building == "apartments"
                            else "plain"
                        )
                    )
                    buildings.append((len(features), points, style))
        features.append([kind, height(obj.tags, kind), [v for p in points for v in p]])
    for index, outline, style in buildings:
        edge = frontage(outline, roads)
        if style not in {"hall", "shop"} and edge >= 0:
            a, b = zip(*outline)
            if any(
                point_inside(u, v, outline)
                for i in range(min(a) // 24, max(a) // 24 + 1)
                for j in range(min(b) // 24, max(b) // 24 + 1)
                for u, v in shops.get((i, j), ())
            ):
                style = "shop"
        features[index].extend([None, [edge, style]])
    for p in woods:
        tree(*p)
    return {
        "origin": ORIGIN,
        "scale": SCALE,
        "features": features,
        "trees": list(trees.values()),
        "crossings": list(stripes.values()),
        "lights": list(lights.values()),
        "parking": cars,
    }


if __name__ == "__main__":
    result = collect(sys.argv[1])
    print(Counter(f[0] for f in result["features"]))
    print(len(result["trees"]), "trees,", len(result["crossings"]), "crossings")
    data = json.dumps(result, separators=(",", ":")).encode()
    (ROOT / "data/scenery.json.gz").write_bytes(gzip.compress(data, mtime=0))
