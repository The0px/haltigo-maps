"""Pack the CC0 Infrabel line sections in WGS84 for the server. No network calls."""

import gzip
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def simplify(points):
    """Preserve curves to within 5 metres without storing redundant vertices."""
    if len(points) <= 2:
        return points
    ax, ay = points[0]
    bx, by = points[-1]
    dx, dy = (bx - ax) * 0.71, (by - ay) * 1.112
    norm = dx * dx + dy * dy
    maximum = 5
    split = 0
    for i, (x, y) in enumerate(points[1:-1], 1):
        vx, vy = (x - ax) * 0.71, (y - ay) * 1.112
        t = min(1, max(0, (vx * dx + vy * dy) / norm)) if norm else 0
        deviation = math.hypot(vx - t * dx, vy - t * dy)
        if deviation > maximum:
            maximum = deviation
            split = i
    if not split:
        return points[:: len(points) - 1]
    return simplify(points[: split + 1])[:-1] + simplify(points[split:])


def encode(features):
    # Join only at Infrabel operational points. Two lines crossing at a
    # bridge do not necessarily connect at that location.
    sections = []
    identifiers = {}
    endpoints = {}
    for feature in features:
        props = feature["properties"]
        start, end = props["ptcarfrom"], props["ptcarto"]
        if not start or not end:
            continue
        coords = feature["geometry"]["coordinates"]
        points = [(round(x * 1e5), round(y * 1e5)) for x, y in coords]
        if len(points) < 2:
            continue
        for key, i in [(start, 0), (end, -1)]:
            if math.dist(endpoints.setdefault(key, points[i]), points[i]) > 15:
                raise ValueError(f"Inconsistent junction {key}")
            points[i] = endpoints[key]
        a, b = [identifiers.setdefault(k, len(identifiers)) for k in (start, end)]
        x = y = 0
        deltas = []
        for u, v in simplify(points):
            deltas.extend((u - x, v - y))
            x, y = u, v
        sections.append([a, b, deltas])
    return sections


if __name__ == "__main__":
    graph = encode(json.loads(Path(sys.argv[1]).read_text())["features"])
    if len(graph) < 1000:
        raise ValueError("Incomplete Infrabel export")
    packed = json.dumps(graph, separators=(",", ":")).encode()
    (ROOT / "data/infrabel.json.gz").write_bytes(gzip.compress(packed, mtime=0))
    print(len(graph), "sections")
