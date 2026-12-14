"""Find surveyed pavement edges along the tram network, offline at runtime.

Source: Service public de Wallonie, PICC (Voirie - Ligne), CC BY 4.0.
These lines are not a routable network. They must never add connections,
grant walking access or specify a crossing.
"""

import argparse
import gzip
import json
import math
from collections import defaultdict
from itertools import pairwise
from statistics import median

import numpy as np
from rasterio.warp import transform

from extract_roofs import CACHE, CRS, PLAN, ROOT, buildings, get, window

FOOT = ROOT / "data/foot.json.gz"


def fetch(bounds):
    paths = []
    offset = 0
    while True:
        response = json.loads(
            get(
                "TOPOGRAPHIE/PICC_VDIFF/MapServer/20/query",
                f="json",
                inSR=CRS,
                outSR=CRS,
                geometryType="esriGeometryEnvelope",
                geometry=",".join(map(str, bounds)),
                spatialRel="esriSpatialRelIntersects",
                geometryPrecision=2,
                where="NATUR_DESC='Trottoir' OR (NATUR_DESC='Voirie - Bord' AND TYPE_DESC='Voirie - Trottoir')",
                resultOffset=offset,
                resultRecordCount=2000,
                orderByFields="OBJECTID",
                outFields="OBJECTID",
                returnGeometry="true",
            )
        )
        if "error" in response:
            raise ValueError(response["error"])
        for feature in response["features"]:
            paths.extend(feature["geometry"]["paths"])
        if not response.get("exceededTransferLimit"):
            return paths
        if not response["features"]:
            raise ValueError("Incomplete PICC response")
        offset += len(response["features"])


def survey(download):
    city = json.loads(gzip.decompress(PLAN.read_bytes()))
    for items in sorted(buildings(city).values(), key=len, reverse=True):
        bounds = window(items)
        folder = CACHE / "-".join(map(str, bounds))
        path = folder / "pavement-edges.json.gz"
        if download and not path.exists():
            folder.mkdir(exist_ok=True, parents=True)
            data = json.dumps(fetch(bounds), separators=(",", ":"), allow_nan=False)
            path.write_bytes(gzip.compress(data.encode(), mtime=0))
        paths = json.loads(gzip.decompress(path.read_bytes()))
        print(folder.name, len(paths), "lines", flush=True)
        for line in paths:
            yield from pairwise(line)


CELL = 25


def index(segments):
    grid = defaultdict(set)
    for (x, y), (u, v) in segments:
        dx, dy = u - x, v - y
        length = math.hypot(dx, dy)
        if length < 1:
            continue
        segment = x, y, dx / length, dy / length, length
        for i in range(math.floor((min(x, u) - 10) / CELL), math.floor((max(x, u) + 10) / CELL) + 1):
            for j in range(math.floor((min(y, v) - 10) / CELL), math.floor((max(y, v) + 10) / CELL) + 1):
                grid[i, j].add(segment)
    return grid


def sample(grid, x, y, dx, dy):
    hits = [None, None]
    for u, v, tx, ty, length in grid.get((int(x // CELL), int(y // CELL)), ()):
        dot = dx * tx + dy * ty
        if abs(dot) < 0.978:
            continue
        # Intersect a perpendicular to the street with the measured segment.
        along = ((x - u) * dx + (y - v) * dy) / dot
        if not -0.5 <= along <= length + 0.5:
            continue
        signed = dx * (v + ty * along - y) - dy * (u + tx * along - x)
        side = 0 if signed > 0 else 1
        width = abs(signed)
        if 2.1 <= width < 8.5 and (not hits[side] or width < hits[side]):
            hits[side] = width
    return hits


def match(grid, a, b, allowed):
    x, y = a
    dx, dy = b[0] - x, b[1] - y
    distance = math.hypot(dx, dy)
    if distance < 3 or distance > 300:
        return [0, 0]
    n = max(3, math.ceil(distance / 4))
    samples = [[], []]
    for i in range(n):
        f = (i + 0.5) / n
        offsets = sample(grid, x + dx * f, y + dy * f, dx / distance, dy / distance)
        for side, value in enumerate(offsets):
            if value and allowed[side] >= 0:
                samples[side].append(value)
    # A single nearby kerb, or two parallel kerbs at very different distances,
    # cannot identify the pavement throughout a junction.
    result = [0, 0]
    for side, widths in enumerate(samples):
        if len(widths) < n * 0.65:
            continue
        middle = median(widths)
        if sum(abs(d - middle) < 0.85 for d in widths) >= n * 0.65:
            result[side] = round((middle + 0.85) * 10)
    return result


def enrich(streets, grid):
    coords = np.asarray(streets["nodes"]) / 1e6
    points = list(zip(*transform(4326, CRS, *coords.T)))
    measured = []
    for i, (_, kind, _, nodes, *extra) in enumerate(streets["ways"]):
        sides = extra[0] if extra else [0, 0]
        if kind not in {"road", "main"} or sides == [-1, -1]:
            continue
        for j, (a, b) in enumerate(pairwise(nodes)):
            offsets = match(grid, points[a], points[b], sides)
            if any(offsets):
                measured.append([i, j, *offsets])
    return measured


def kerbs(city, grid):
    # The scene is rounded to a one-metre grid. Match its own segments so
    # the asphalt ends at the survey even on a split boulevard.
    rows = [(i, f[2]) for i, f in enumerate(city["features"]) if f[0] in ("street", "avenue")]
    xy = np.concatenate([p for _, p in rows]).reshape(-1, 2)
    points = list(zip(*transform(4326, CRS, *(xy / city["scale"] + city["origin"]).T)))
    start = 0
    result = []
    for i, line in rows:
        end = start + len(line) // 2
        for j, (a, b) in enumerate(pairwise(points[start:end])):
            offsets = match(grid, a, b, [0, 0])
            if any(offsets):
                result.append([i, j, *(max(0, d - 9) for d in offsets)])
        start = end
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Download missing SPW windows")
    args = parser.parse_args()
    streets = json.loads(gzip.decompress(FOOT.read_bytes()))
    grid = index(survey(args.fetch))
    streets["pavements"] = enrich(streets, grid)
    city = json.loads(gzip.decompress(PLAN.read_bytes()))
    city["kerbs"] = kerbs(city, grid)
    print(len(city["kerbs"]), "street segments with measured borders")
    print(len(streets["pavements"]), "street segments with pavement data")
    if not streets["pavements"] or not city["kerbs"]:
        raise ValueError("Check coverage before replacing street data")
    for output, value in ((FOOT, streets), (PLAN, city)):
        data = json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode()
        output.write_bytes(gzip.compress(data, mtime=0))


if __name__ == "__main__":
    main()
