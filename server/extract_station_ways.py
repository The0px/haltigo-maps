"""Belgian boarding positions and bus-only lanes. OSM contributors, ODbL 1.0.

Keep track references, a short surveyed centre line and dedicated bus roads.
Never derive geometry from the display map, a location fix or a timetable.
"""
import gzip
import json
import math
from pathlib import Path
import sys
import osmium as osm

ROOT = Path(__file__).resolve().parents[1]
GTFS = "gtfs:stop_id:BE-NMBS-SNCB"


def distance(a, b):
    return math.hypot((b[0] - a[0]) * 0.071, (b[1] - a[1]) * 0.1112)


def arm(origin, node, neighbours, coords):
    before = origin
    result = []
    left = 120
    while node in coords and left > 0 and len(result) < 70:
        a, b = coords[before], coords[node]
        length = distance(a, b)
        if length > left:
            result.append(tuple(round(i + (j - i) * left / length) for i, j in zip(a, b)))
            break
        if length > 0:
            result.append(b)
        left -= length
        # A turnout cannot be identified from a boarding point.
        choices = neighbours[node] - {before}
        if len(choices) != 1:
            break
        before, node = node, next(iter(choices))
    return result


def collect(source):
    platforms = {}
    locations = osm.filter.TagFilter(("railway", "stop"), ("public_transport", "stop_position"))
    for n in osm.FileProcessor(source, osm.osm.NODE).with_filter(locations):
        t = n.tags
        number = t.get("local_ref")
        if t.get("train") == "yes" and number and len(number) <= 6:
            platforms[n.id] = (number, t.get(GTFS, ""))

    roads, neighbours, wanted = [], {}, set()
    routes = osm.filter.TagFilter(
        ("railway", "rail"), ("highway", "busway"), ("highway", "bus_guideway"),
        ("motor_vehicle", "bus"), ("bus", "yes"), ("bus", "designated"),
        ("psv", "yes"), ("psv", "designated"), ("access", "bus"),
    )
    for w in osm.FileProcessor(source, osm.osm.WAY).with_filter(routes):
        t = w.tags
        nodes = [n.ref for n in w.nodes]
        if len(nodes) < 2:
            continue
        if t.get("railway") == "rail":
            for a, b in zip(nodes, nodes[1:]):
                neighbours.setdefault(a, set()).add(b)
                neighbours.setdefault(b, set()).add(a)
        elif t.get("highway") and (
            t.get("highway") in ("busway", "bus_guideway", "service")
            or t.get("motor_vehicle") in ("no", "bus", "psv")
            or t.get("access") in ("no", "bus", "psv")
        ) and t.get("highway") not in ("path", "footway", "pedestrian", "cycleway", "construction"):
            roads.append(nodes)
            wanted.update(nodes)

    # Read only nodes that can contribute to one of the selected tracks.
    pending = set(platforms)
    rail_nodes = set()
    for _ in range(25):
        if not pending:
            break
        rail_nodes.update(pending)
        pending = {n for i in pending for n in neighbours.get(i, ())} - rail_nodes
    wanted.update(rail_nodes)
    coords = {}
    for n in osm.FileProcessor(source, osm.osm.NODE).with_filter(osm.filter.IdFilter(list(wanted))):
        coords[n.id] = (round(n.location.lon * 1e6), round(n.location.lat * 1e6))
    stops = []
    for i, (number, code) in platforms.items():
        edges = sorted(neighbours.get(i, ()))
        if not edges or len(edges) > 2 or i not in coords:
            continue
        first = arm(i, edges[0], neighbours, coords)
        last = arm(i, edges[1], neighbours, coords) if len(edges) == 2 else []
        if not first or distance(first[-1], last[-1] if last else coords[i]) < 22:
            continue
        points = first[::-1] + [coords[i]] + last
        stops.append([code, number, len(first), points])
    lanes = [[coords[p] for p in path] for path in roads if all(p in coords for p in path)]
    if len(stops) < 1200 or len(lanes) < 100:
        raise ValueError("Incomplete Belgian network")
    return stops, lanes


if __name__ == "__main__":
    dataset = collect(sys.argv[1])
    target = ROOT / "data/station-ways.json.gz"
    packed = json.dumps(dataset, separators=(",", ":")).encode()
    target.write_bytes(gzip.compress(packed, mtime=0))
    print(len(dataset[0]), "rail positions,", len(dataset[1]), "bus roads")
