"""Compact independent Belgian railway platform axes (OSM contributors, ODbL 1.0).

Keep only approximate centre, bearing, length and width. No names, stop IDs,
operator data, track assignments or survey of the user's location.
"""

import json
import math
from pathlib import Path
import sys

import osmium as osm

ROOT = Path(__file__).resolve().parents[1]


def axis(points):
    lon, lat = points[0]
    east = math.cos(math.radians(lat)) * 111195
    xy = [((a - lon) * east, (b - lat) * 111195) for a, b in points]
    if len(xy) < 4 or xy[0] != xy[-1]:
        return
    # Fit the long axis using the moments of the area. Extra outline
    # vertices around an access stair should not bend the whole platform.
    area = mx = my = xx = yy = cross = 0
    for (x, y), (a, b) in zip(xy, xy[1:]):
        w = x * b - a * y
        area += w
        mx += (x + a) * w
        my += (y + b) * w
        xx += (x * x + x * a + a * a) * w
        yy += (y * y + y * b + b * b) * w
        cross += (2 * x * y + x * b + y * a + 2 * a * b) * w
    if abs(area) < 150:
        return
    x, y = mx / (3 * area), my / (3 * area)
    xx = xx / (6 * area) - x * x
    yy = yy / (6 * area) - y * y
    cross = cross / (12 * area) - x * y
    angle = 0.5 * math.atan2(2 * cross, yy - xx)
    u, v = math.sin(angle), math.cos(angle)
    along = [a * u + b * v for a, b in xy]
    length = max(along) - min(along)
    if not 50 <= length <= 700:
        return
    width = abs(area) / (2 * length)
    if not 1.4 <= width <= min(22, length / 5):
        return
    mid = (max(along) + min(along)) / 2 - x * u - y * v
    return [
        round((lon + (x + mid * u) / east) * 1e6),
        round((lat + (y + mid * v) / 111195) * 1e6),
        round((math.degrees(angle) % 180) * 10) % 1800,
        round(length),
        round(width * 10),
    ]


def platforms(source):
    ways, wanted = [], set()
    filt = osm.filter.TagFilter(("railway", "platform"), ("public_transport", "platform"))
    for way in osm.FileProcessor(source, osm.osm.WAY).with_filter(filt):
        if way.tags.get("train") != "yes" or not way.is_closed():
            continue
        nodes = [node.ref for node in way.nodes]
        ways.append(nodes)
        wanted.update(nodes)
    nodes = {}
    locations = osm.filter.IdFilter(list(wanted))
    for node in osm.FileProcessor(source, osm.osm.NODE).with_filter(locations):
        nodes[node.id] = (node.location.lon, node.location.lat)
    for way in ways:
        if all(i in nodes for i in way):
            result = axis([nodes[i] for i in way])
            if result:
                yield result


if __name__ == "__main__":
    data = sorted(platforms(sys.argv[1]))
    if len(data) < 800:
        raise ValueError("Incomplete Belgian platform extract")
    (ROOT / "data/platforms.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(len(data), "railway platforms")
