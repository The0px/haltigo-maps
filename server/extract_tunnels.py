"""Pack Belgian public transport tunnel centre lines from a local OSM PBF.

Derived from OpenStreetMap contributors (ODbL 1.0). The output can be used
independently of the operator timetables. No addresses or user data.
"""

from collections import Counter
import json
from pathlib import Path
import sys

import osmium as osm

from extract_infrabel import simplify

ROOT = Path(__file__).resolve().parents[1]
RAIL = {"rail": "train", "light_rail": "metro", "subway": "metro", "tram": "tram"}
ROADS = {
    "primary", "secondary", "tertiary", "unclassified", "motorway", "trunk",
    "residential", "busway", "service", "living_street",
}


def segments(source):
    # Two sequential passes avoid indexing tens of millions of irrelevant nodes.
    ways = []
    wanted = set()
    tunnel = osm.filter.TagFilter(("tunnel", "yes"), ("tunnel", "building_passage"))
    for way in osm.FileProcessor(source, osm.osm.WAY).with_filter(tunnel):
        kind = RAIL.get(way.tags.get("railway"))
        if not kind and way.tags.get("highway", "").removesuffix("_link") in ROADS:
            kind = "bus"
        if not kind or way.tags.get("area") == "yes" or way.tags.get("service") == "yard":
            continue
        ids = [node.ref for node in way.nodes]
        ways.append((kind, ids))
        wanted.update(ids)
    locations = {}
    for node in osm.FileProcessor(source, osm.osm.NODE).with_filter(osm.filter.IdFilter(list(wanted))):
        locations[node.id] = (round(node.location.lon * 1e5), round(node.location.lat * 1e5))
    for mode, ids in ways:
        if len(ids) < 2 or any(i not in locations for i in ids):
            continue
        pts = simplify([locations[i] for i in ids])
        if len(set(pts)) < 2:
            continue
        yield [mode, *[n for coord in pts for n in coord]]


if __name__ == "__main__":
    features = list(segments(sys.argv[1]))
    counts = Counter(x[0] for x in features)
    if any(not counts[mode] for mode in ("train", "metro", "tram", "bus")):
        raise ValueError("Incomplete Belgian tunnel data")
    (ROOT / "data/tunnels.json").write_text(json.dumps(features, separators=(",", ":")) + "\n")
    print(counts)
