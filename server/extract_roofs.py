"""Fit simple building profiles to public SPW relief and cornice data.

Requires rasterio and numpy. Run after extract_scenery.py. With --fetch,
cache only the map windows around the public tram network, never addresses.
Source: Service public de Wallonie, PICC and MNS/MNT 2021-22, CC BY 4.0.
"""

import argparse
import gzip
import json
import math
import subprocess
import warnings
from collections import defaultdict
from itertools import pairwise
from pathlib import Path
from urllib.parse import urlencode

import numpy as np
from rasterio import Affine
from rasterio import open as raster
from rasterio.errors import NotGeoreferencedWarning
from rasterio.features import shapes
from rasterio.warp import transform

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/spw"
SERVICE = "https://geoservices.wallonie.be/arcgis/rest/services/"
PLAN = ROOT / "data/scenery.json.gz"
CRS = 3812  # Belgian Lambert 2008
SPAN = 2000


def buildings(city):
    # Transform the complete set in one call. Keep projected coordinates for
    # sampling only. Rendering uses the exact same footprint in both views.
    features = [(i, f[2]) for i, f in enumerate(city["features"]) if f[0] in ("building", "factory")]
    local = np.concatenate([p for _, p in features]).reshape(-1, 2)
    projected = np.asarray(transform(4326, CRS, *(local / city["scale"] + city["origin"]).T)).T
    groups = defaultdict(list)
    offset = 0
    for i, path in features:
        end = offset + len(path) // 2
        ring = projected[offset:end]
        groups[tuple(np.floor(np.mean(ring, axis=0) / SPAN).astype(int))].append((i, ring))
        offset = end
    return groups


def window(items):
    points = np.concatenate([ring for _, ring in items])
    return (*map(int, np.floor(points.min(axis=0)) - 12), *map(int, np.ceil(points.max(axis=0)) + 12))


def picc_area(items):
    # Clip requests to neighbourhoods along the tracks. The 100 m grid
    # also keeps the request URL short in the denser parts of Charleroi.
    step = 100
    cells = np.floor(np.concatenate([ring for _, ring in items]) / step).astype(int)
    x, y = cells.min(axis=0)
    mask = np.zeros(tuple(cells.max(axis=0) - [x, y] + 1)[::-1], dtype="uint8")
    mask[cells[:, 1] - y, cells[:, 0] - x] = 1
    rings = []
    for polygon, _ in shapes(mask, mask=mask, transform=Affine(step, 0, x * step, 0, step, y * step)):
        for path in polygon["coordinates"]:
            rings.append([[int(a), int(b)] for a, b in path])
    return json.dumps({"rings": rings}, separators=(",", ":"))


def get(path, **params):
    url = SERVICE + path + "?" + urlencode(params)
    return subprocess.check_output(
        [
            "curl",
            "-fsS",
            "--compressed",
            "--max-time",
            "75",
            "--retry",
            "2",
            "--max-filesize",
            "12582912",
            url,
        ]
    )


def collect(directory, items):
    directory.mkdir(exist_ok=True, parents=True)
    west, south, east, north = window(items)
    for name in ("MNS", "MNT"):
        file = directory / (name + ".png")
        if file.exists():
            continue
        data = get(
            f"RELIEF/WALLONIE_{name}_2021_2022/MapServer/export",
            f="image",
            format="png24",
            bbox=f"{west},{south},{east},{north}",
            imageSR=CRS,
            bboxSR=CRS,
            size=f"{east - west},{north - south}",
        )
        if not data.startswith(b"\x89PNG"):
            raise ValueError(f"{name} relief unavailable")
        file.write_bytes(data)
    if (directory / "edges.json.gz").exists():
        return
    offset = 0
    area = picc_area(items)
    edges = []
    while True:
        response = json.loads(
            get(
                "TOPOGRAPHIE/PICC_VDIFF/MapServer/9/query",
                f="json",
                inSR=CRS,
                outSR=CRS,
                geometryType="esriGeometryPolygon",
                geometry=area,
                spatialRel="esriSpatialRelIntersects",
                geometryPrecision=2,
                returnZ="true",
                where="NATUR_DESC LIKE '%Corniche' OR NATUR_DESC LIKE '%Pied'",
                resultOffset=offset,
                resultRecordCount=2000,
                orderByFields="OBJECTID",
                outFields="NATUR_DESC",
                returnGeometry="true",
            )
        )
        if "error" in response:
            raise ValueError(response["error"])
        for f in response["features"]:
            eave = f["attributes"]["NATUR_DESC"].endswith("Corniche")
            for path in f["geometry"]["paths"]:
                edges.append((eave, path))
        if not response.get("exceededTransferLimit"):
            break
        if not response["features"]:
            raise ValueError("Incomplete PICC response")
        offset += len(response["features"])
    if not edges:
        raise ValueError("No surveyed facade edges found")
    (directory / "edges.json.gz").write_bytes(gzip.compress(json.dumps(edges).encode(), mtime=0))


# The two elevation services publish *different* legends with the same
# 256-colour scale. In Charleroi the codes run from 79 to 120. Verify the
# ramp when updating. A rendered band spans about 3.5 m, never treat this
# as a centimetre survey or as an image to display in the app.
RAMP = [
    (19, 188, 92),
    (18, 189, 89),
    (17, 191, 86),
    (17, 192, 83),
    (16, 193, 80),
    (15, 195, 76),
    (15, 196, 73),
    (14, 197, 70),
    (13, 198, 66),
    (12, 200, 63),
    (12, 201, 59),
    (11, 202, 56),
    (10, 204, 52),
    (9, 205, 48),
    (9, 206, 44),
    (8, 208, 40),
    (7, 209, 36),
    (6, 210, 32),
    (5, 211, 27),
    (4, 213, 23),
    (4, 214, 19),
    (3, 215, 14),
    (2, 217, 9),
    (1, 218, 5),
    (0, 219, 0),
    (4, 220, 0),
    (9, 221, 0),
    (13, 221, 0),
    (17, 222, 0),
    (22, 223, 0),
    (26, 224, 0),
    (31, 224, 0),
    (35, 225, 0),
    (40, 226, 0),
    (44, 226, 0),
    (49, 227, 0),
    (54, 228, 0),
    (58, 228, 0),
    (63, 229, 0),
    (68, 230, 0),
    (72, 230, 0),
    (77, 231, 0),
]


def heights(directory, name, w, h):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with raster(directory / (name + ".png")) as data:
            if data.width != w or data.height != h:
                raise ValueError("Unexpected SPW extent")
            red, green, blue = data.read((1, 2, 3))
    # Here each unique green/blue pair identifies one band. Green/red
    # distinguishes the warmer portion of the scale above the ridge.
    lut = np.zeros((256, 256), dtype="uint8")
    for i, (r, g, b) in enumerate(RAMP):
        lut[g, b or r] = 79 + i
    codes = lut[green, np.where(blue, blue, red)]
    if not codes.all():
        raise ValueError("New SPW elevation legend. Check the ramp.")
    return codes.astype("float32") * ((960 if name == "MNS" else 900) / 256) - 200


def survey(directory):
    grid = defaultdict(list)
    for high, path in json.loads(gzip.decompress((directory / "edges.json.gz").read_bytes())):
        for (x, y, z), (u, v, t) in pairwise(path):
            if z is None or t is None or not 65 < z < 320 or abs(z - t) > 2:
                continue
            d = math.hypot(u - x, v - y)
            if d < 1:
                continue
            edge = (high, x, y, u, v, (z + t) / 2, d)
            for a in range(int(min(x, u) - 2) // 8, int(max(x, u) + 2) // 8 + 1):
                for b in range(int(min(y, v) - 2) // 8, int(max(y, v) + 2) // 8 + 1):
                    grid[a, b].append(edge)
    return grid


def match_edges(grid, ring):
    """Match only parallel edges with physical overlap, not the next door roof."""
    sides = []
    matches = []
    for (x, y), (a, b) in zip(ring, ring[1:] + ring[:1]):
        d = math.hypot(a - x, b - y)
        if d < 1:
            continue
        dx, dy = (a - x) / d, (b - y) / d
        sides.append((d, dx, dy))
        for high, u, v, e, f, height, length in grid.get((int(x + a) // 16, int(y + b) // 16), ()):
            if abs(dx * (e - u) + dy * (f - v)) < 0.97 * length:
                continue
            distance = abs(dx * (v + f - 2 * y) - dy * (u + e - 2 * x)) / 2
            if distance > 1.65:
                continue
            start = dx * (u - x) + dy * (v - y)
            end = dx * (e - x) + dy * (f - y)
            overlap = min(d, max(start, end)) - max(0, min(start, end))
            if overlap >= min(1.7, d * 0.54):
                matches.append((high, height, overlap / (0.55 + distance), dx, dy))
    return max(sides), matches


def interior(ring):
    # Exclude the first 60 cm where an OSM vertex rounded to one metre
    # could put a sample on the sidewalk. Subsample exceptionally large sheds.
    left, bottom = np.floor(ring.min(axis=0)).astype(int)
    right, top = np.ceil(ring.max(axis=0)).astype(int)
    step = max(1, math.ceil(math.sqrt((right - left) * (top - bottom) / 4000)))
    x, y = np.meshgrid(np.arange(left, right, step) + 0.5, np.arange(bottom, top, step) + 0.5)
    inside = np.zeros(x.shape, dtype=bool)
    near = np.zeros_like(inside)
    a, b = ring[-1]
    for u, v in ring:
        dx, dy = u - a, v - b
        if dy:
            inside ^= ((b > y) != (v > y)) & (x < a + dx * (y - b) / dy)
        t = np.clip(((x - a) * dx + (y - b) * dy) / max(0.1, dx * dx + dy * dy), 0, 1)
        near |= (x - a - t * dx) ** 2 + (y - b - t * dy) ** 2 < 0.36
        a, b = u, v
    valid = inside & ~near
    return x[valid], y[valid]


def shape(feature, ring, grid, arrays, west, north):
    top, ground = arrays
    x, y = interior(ring)
    if len(x) < 6:
        return
    row, col = (north - y).astype(int), (x - west).astype(int)
    # Average the terrain bands under and immediately around the footprint,
    # checking them against any surveyed facade feet on the outline.
    i, j = int(np.mean(row)), int(np.mean(col))
    elevation = 0.6 * float(np.mean(ground[row, col])) + 0.4 * float(
        np.mean(ground[i - 10 : i + 11, j - 10 : j + 11])
    )
    (_, dx, dy), edges = match_edges(grid, ring.tolist())
    feet = [z for high, z, *_ in edges if not high and abs(z - elevation) < 3]
    if feet:
        elevation = float(np.median(feet))
    samples = top[row, col] - elevation
    valid = (samples > 1.65) & (samples < 88)
    if valid.mean() < 0.52:
        return
    samples, x, y = samples[valid], x[valid], y[valid]
    q20, mid, q83 = np.quantile(samples, [0.2, 0.5, 0.83])
    if q83 - q20 > 13 or q20 < 2:
        return
    candidates = sorted(
        (z - elevation, weight, u, v)
        for high, z, weight, u, v in edges
        if high and max(2, q20 - 6) < z - elevation < min(mid + 2.25, 82)
    )
    eave = None
    if candidates:
        target = sum(m[1] for m in candidates) / 2
        for z, weight, _, _ in candidates:
            target -= weight
            if target <= 0:
                eave = z
                break
    factory = feature[0] == "factory"
    data = np.clip(samples, q20, q83)
    mean = float(data.mean())
    h = eave if eave and abs(eave - mean) < 2.05 else mean
    result = [round(10 * max(2.3, h))]
    if len(ring) > 40 or len(x) < 9 or mid > 36:
        return result
    # Compare both directions of the main outline with a triangular section.
    # A cornice gives a useful constraint even for a roof within one band.
    axes = [(dx, dy), (-dy, dx)]
    if candidates:
        _, _, nx, ny = max(candidates, key=lambda a: a[1])
        if max(abs(nx * dx + ny * dy), abs(ny * dx - nx * dy)) < 0.98:
            axes.append((-ny, nx))
    best = 0.23
    hip = None
    residual = data - mean
    variance = max(float(np.var(data)), 0.001)

    def fit(weight):
        diff = weight - weight.mean()
        rise = float(diff @ residual / max(float(diff @ diff), 0.001))
        quality = 1 - float(np.mean((residual - diff * rise) ** 2)) / variance
        return rise, quality

    # A hip needs a readable fall at both ends of a compact building.
    # Measure outline area locally to avoid cancellation in Lambert coordinates.
    area = 0.0
    if not factory and len(x) >= 25 and q83 - q20 >= 1:
        px, py = (ring - ring[0]).T
        area = abs(float(px @ np.roll(py, 1) - py @ np.roll(px, 1))) / 2
    for u, v in axes:
        axis = ring[:, 0] * u + ring[:, 1] * v
        width = float(np.ptp(axis))
        if not 3 < width < (165 if factory else 29):
            continue
        along = (x * u + y * v - axis.min()) / width
        support = sum(w for _, w, a, b in candidates if abs(a * u + b * v) < 0.23)
        cornice = support > 2.45 and eave is not None
        angle = round(math.degrees(math.atan2(-v, u))) % 180
        if area:
            cross = -ring[:, 0] * v + ring[:, 1] * u
            depth = float(np.ptp(cross))
            if depth >= 0.9 * width and area >= width * depth * 0.82:
                pos = (-x * v + y * u - cross.min()) / depth
                for length in (0.32, 0.50):
                    run = min(50, round(100 * length * width / depth))
                    if run < 10 or min(np.sum(pos < run / 100), np.sum(pos > 1 - run / 100)) < 4:
                        continue
                    weight = np.minimum(1 - np.abs(2 * along - 1), np.minimum(pos, 1 - pos) * 100 / run)
                    rise, quality = fit(weight)
                    if quality < 0.42 or not 1.25 < rise < min(7, width * 0.73):
                        continue
                    wall = mean - rise * float(weight.mean())
                    if cornice and abs(wall - eave) < 1.5:
                        wall = 0.26 * wall + 0.74 * eave
                    if wall >= 2.1 and wall + rise <= q83 + 4 and (hip is None or quality > hip[0]):
                        hip = quality, [round(wall * 10), round(rise * 10), angle, 1, run]
        bays = [1]
        if factory and width > 23:
            bays = range(max(1, round(width / 24)), min(10, math.floor(width / 9)) + 1)
        for n in bays:
            weight = 1 - np.abs((along * n) % 1 * 2 - 1)
            rise, quality = fit(weight)
            if cornice and n == 1 and 1.15 < mean - eave < 4.7 and width < 21 and not factory:
                estimate = min(2 * (mean - eave), width * 0.49, 5.25)
                if quality > 0.3 and rise > 1:
                    rise = rise * 0.65 + estimate * 0.35
                elif q20 == q83 or (quality < 0.2 and rise > -0.5):
                    rise = estimate
                    quality = 0.26
                quality += 0.07
            elif q20 == q83:
                continue
            if not 1.25 < rise < min(8.5, width / n * 0.73):
                continue
            wall = mean - rise * float(weight.mean())
            if cornice and abs(wall - eave) < 2.5:
                wall = 0.26 * wall + 0.74 * eave
            if wall < 2.1 or quality <= best or wall + rise > q83 + 4:
                continue
            result = [round(wall * 10), round(rise * 10), angle]
            if n > 1:
                result.append(n)
            best = quality
    if hip and hip[0] > best + 0.07:
        return hip[1]
    return result


def estimate(city, items, directory):
    x, y, east, north = window(items)
    grid = survey(directory)
    arrays = [heights(directory, name, east - x, north - y) for name in ("MNS", "MNT")]
    for index, ring in items:
        f = city["features"][index]
        f[3] = shape(f, ring, grid, arrays, x, north)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", help="Download missing SPW windows")
    args = parser.parse_args()
    city = json.loads(gzip.decompress(PLAN.read_bytes()))
    groups = buildings(city)
    for items in sorted(groups.values(), key=len, reverse=True):
        folder = CACHE / "-".join(map(str, window(items)))
        print(folder.name, len(items), "footprints", flush=True)
        if args.fetch:
            collect(folder, items)
        estimate(city, items, folder)
    profiles = [f[3] for f in city["features"] if len(f) > 3 and f[3]]
    print(
        len(profiles),
        "profiles,",
        sum(len(p) > 1 for p in profiles),
        "pitched,",
        sum(len(p) > 3 and p[3] > 1 for p in profiles),
        "multiple spans,",
        sum(len(p) == 5 for p in profiles),
        "hipped",
    )
    if len(profiles) < 20000:
        raise ValueError("Check coverage before replacing the local scenery")
    data = json.dumps(city, separators=(",", ":"), allow_nan=False).encode()
    PLAN.write_bytes(gzip.compress(data, mtime=0))


if __name__ == "__main__":
    main()
