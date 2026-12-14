"""Build the optional static street graph and rail polylines. No network calls."""

import gzip
import json
import math
import sys
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

import osmium as osm
from scene_projection import xy

ROOT = Path(__file__).resolve().parents[1]
# Include the urban area around the network. Farther away, the regular OSRM service is used.
BOUNDS = (4.17, 50.33, 4.62, 50.55)
# Routes with the current diversions through Piges and Charleroi Ouest, both directions.
ROUTES = {19828679, 19828680, 19828681, 19828682, 19828683, 19828684}
PUBLIC = {"yes", "designated", "permissive", "official"}
ALLOWED = PUBLIC | {"destination", "discouraged"}
EXCLUDED = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "busway",
    "raceway",
    "construction",
    "proposed",
    "abandoned",
    "escape",
    "via_ferrata",
}
PEDESTRIAN = {"footway", "pedestrian", "living_street", "steps", "path", "corridor"}
ROADS = PEDESTRIAN | {
    "residential",
    "unclassified",
    "service",
    "track",
    "tertiary",
    "tertiary_link",
    "secondary",
    "secondary_link",
    "primary",
    "primary_link",
}


def inside(loc):
    return loc.valid() and BOUNDS[0] <= loc.lon <= BOUNDS[2] and BOUNDS[1] <= loc.lat <= BOUNDS[3]


def blocked(tags):
    access = tags.get("foot", tags.get("access"))
    if access and access not in ALLOWED:
        return True
    if tags.get("locked") == "yes" or tags.get("ford") in {"yes", "stepping_stones"}:
        return True
    return (
        tags.get("barrier")
        in {"fence", "wall", "hedge", "retaining_wall", "yes", "block", "ditch", "jersey_barrier"}
        and access not in PUBLIC
    )


def kind(tags):
    street = tags.get("highway")
    if street in EXCLUDED or not street or blocked(tags) or tags.get("motorroad") == "yes":
        return None
    explicit = tags.get("foot") in PUBLIC
    if street not in ROADS and not explicit:
        return None
    if tags.get("service") == "driveway" and not explicit:
        return None
    if street == "steps":
        return "steps"
    if street in PEDESTRIAN:
        if tags.get("footway") == "sidewalk":
            return "sidewalk"
        if tags.get("footway") == "crossing":
            return "crossing"
    if street == "path" or street == "track":
        return "path"
    if street in PEDESTRIAN or street not in ROADS:
        return "foot"
    if tags.get("sidewalk:both", tags.get("sidewalk")) == "separate":
        return None
    if street.startswith(("primary", "secondary")):
        if tags.get("sidewalk") in ("no", "none") or street.endswith("_link"):
            return None
        return "main"
    return "road"


def pavement(tags, backwards):
    """Keep side information relative to our edge direction, in decimetres.

    Zero means unknown. A negative value prohibits any inferred offset.
    Explicitly separate paths keep their own nodes and crossing points.
    """
    street = tags.get("highway")
    if (
        street not in {"residential", "unclassified", "tertiary", "secondary", "primary"}
        or tags.get("junction") in {"roundabout", "circular"}
        or tags.get("bridge", "no") != "no"
        or tags.get("tunnel", "no") != "no"
        or tags.get("layer", "0") != "0"
    ):
        return [-1, -1]
    major = street in {"tertiary", "secondary", "primary"}
    # Match the default carriageway widths used in the street view.
    half = 5 if major else 2.9
    try:
        width = float(tags.get("width:carriageway") or tags.get("width", ""))
        if 3 <= width <= 16:
            half = width / 2
    except ValueError:
        pass

    def side(key):
        specific = tags.get("sidewalk:" + key, tags.get("sidewalk:both"))
        value = specific or tags.get("sidewalk")
        if value in ("both", key) or specific == "yes":
            return round((half + 0.9) * 10)
        if value in {"left", "right", "no", "none", "separate"}:
            return -1
        return 0

    left, right = side("left"), side("right")
    return [right, left] if backwards else [left, right]


def read_rails(source):
    relations = osm.FileProcessor(source, osm.osm.RELATION)
    routes = {}
    for rel in relations.with_filter(osm.filter.TagFilter(("route", "light_rail"))):
        if rel.id in ROUTES:
            ways = [m.ref for m in rel.members if m.type == "w" and m.role in {"", "forward", "backward"}]
            # Each platform is paired with its stop position in this direction.
            # This keeps islands and staggered street stops distinct.
            pairs = []
            stop = None
            for member in rel.members:
                if member.type == "n" and member.role.startswith("stop"):
                    stop = member.ref
                elif member.type == "w" and member.role.startswith("platform") and stop is not None:
                    pairs.append((stop, member.ref))
                    stop = None
            routes[rel.id] = (rel.tags["ref"], ways, pairs)
    if set(routes) != ROUTES:
        raise ValueError("Check rail relations before replacing the local extract")
    return routes


def platform_extent(points):
    # Approximate the centre and half-length in metres, even for an open
    # polyline. Keep only the geometry. The GTFS supplies the name.
    xs, ys = zip(*points)
    centre = (round((min(xs) + max(xs)) / 2, 7), round((min(ys) + max(ys)) / 2, 7))
    x, z = xy(*centre)
    half = max(math.hypot(u - x, v - z) for u, v in (xy(*point) for point in points))
    return [*centre, round(half)]


def join_rails(routes, rails, structures, platforms):
    result = []
    route_nodes = {}
    for rid, (line, keys, pairs) in routes.items():
        path = []
        sections = {"tunnels": [], "bridges": [], "upper": []}
        for i, key in enumerate(keys):
            nodes = rails[key]
            if (not i and nodes[0] in rails[keys[1]]) or (i and path[-1] != nodes[0]):
                nodes = nodes[::-1]
            if i and path[-1] != nodes[0]:
                raise ValueError(f"Gap on {rid} before {key}")
            start = max(0, len(path) - 1)
            path.extend(nodes[1:] if i else nodes)
            for kind in structures[key]:
                spans = sections[kind]
                if spans and spans[-1][1] == start:
                    spans[-1][1] = len(path) - 1
                else:
                    spans.append([start, len(path) - 1])
        locations = {ref: i for i, (ref, _, _) in enumerate(path)}
        route_nodes[rid] = locations
        quays = [[locations[node], *platforms[way]] for node, way in pairs]
        if not quays or any(a[0] >= b[0] for a, b in pairwise(quays)):
            raise ValueError(f"Check stop order on {rid}")
        coords = [(lon, lat) for _, lon, lat in path]
        result.append(dict(id=rid, line=line, coords=coords, platforms=quays, **sections))
    for route in result:
        # A run of shared OSM nodes is a single track. Isolated nodes
        # identify a crossover or where the two directions part ways.
        (other,) = (r for r in result if r["line"] == route["line"] and r is not route)
        nodes = route_nodes[route["id"]]
        shared = nodes.keys() & route_nodes[other["id"]].keys()
        runs = []
        for i in sorted(nodes[node] for node in shared):
            if runs and runs[-1][1] == i - 1:
                runs[-1][1] = i
            else:
                runs.append([i, i])
        route["junctions"] = runs
    return result


def largest_component(ways, size):
    parent = list(range(size))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for _, _, _, nodes, *_ in ways:
        a = root(nodes[0])
        for node in nodes[1:]:
            b = root(node)
            if a != b:
                parent[b] = a
    main = Counter(root(i) for i in range(size)).most_common(1)[0][0]
    return [w for w in ways if root(w[3][0]) == main]


def foot_segments(nodes, barriers, ids, coords):
    segment = []
    for node in nodes:
        if node.ref in barriers or not inside(node.location):
            if len(segment) > 1:
                yield segment
            segment = []
            continue
        if node.ref not in ids:
            ids[node.ref] = len(coords)
            coords.append((round(node.lon * 1e6), round(node.lat * 1e6)))
        if not segment or segment[-1] != ids[node.ref]:
            segment.append(ids[node.ref])
    if len(segment) > 1:
        yield segment


def collect(source, rails_only=False):
    routes = read_rails(source)
    rail_ids = {k for _, keys, _ in routes.values() for k in keys}
    platform_ids = {k for _, _, pairs in routes.values() for _, k in pairs}
    platforms = {}
    barriers, rails, ids, coords, ways = set(), {}, {}, [], []
    structures = defaultdict(list)
    objects = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    wanted = (
        osm.filter.IdFilter(list(rail_ids | platform_ids))
        if rails_only
        else osm.filter.KeyFilter(
            "highway", "railway", "public_transport", "barrier", "foot", "access", "ford", "locked"
        )
    )
    for obj in objects.with_filter(wanted):
        if obj.is_node():
            if inside(obj.location) and blocked(obj.tags):
                barriers.add(obj.id)
            continue
        if not obj.nodes or not inside(obj.nodes[0].location):
            continue
        if obj.id in platform_ids:
            platforms[obj.id] = platform_extent([(n.lon, n.lat) for n in obj.nodes])
        if obj.id in rail_ids:
            rails[obj.id] = [(n.ref, n.lon, n.lat) for n in obj.nodes]
            if obj.tags.get("tunnel") in {"yes", "passage", "building_passage"}:
                structures[obj.id].append("tunnels")
            elif obj.tags.get("bridge") == "yes":
                structures[obj.id].append("bridges")
                if obj.tags.get("layer") in {"2", "3"}:
                    structures[obj.id].append("upper")
        if rails_only:
            continue
        category = kind(obj.tags)
        if not category:
            continue
        tags = obj.tags
        name = tags.get("name:fr") or tags.get("name") or ""
        backwards = (
            tags.get("oneway:foot") in {"-1", "reverse"}
            or tags.get("foot:forward") == "no"
            or tags.get("conveying") == "backward"
        )
        oneway = (
            backwards
            or tags.get("oneway:foot") in {"yes", "1", "true"}
            or tags.get("foot:backward") == "no"
            or tags.get("conveying") == "forward"
        )
        sides = pavement(tags, backwards) if category in ("road", "main") else None
        for segment in foot_segments(obj.nodes, barriers, ids, coords):
            way = (name, category, int(oneway), segment[::-1] if backwards else segment)
            ways.append((*way, sides) if sides and sides != [0, 0] else way)
    lines = join_rails(routes, rails, structures, platforms)
    if rails_only:
        return None, lines
    # Do not snap a traveller to an isolated fragment, e.g. an unconnected courtyard.
    ways = largest_component(ways, len(coords))
    data = {"bounds": BOUNDS, "nodes": coords, "ways": ways}
    return data, lines


if __name__ == "__main__":
    streets, lines = collect(sys.argv[1], "--rails-only" in sys.argv)
    encode = lambda obj: json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode()
    if streets:
        print(len(streets["ways"]), "ways,", len(streets["nodes"]), "nodes")
        (ROOT / "data/foot.json.gz").write_bytes(gzip.compress(encode(streets), mtime=0))
    if "--foot-only" not in sys.argv:
        print(len(lines), "routes")
        (ROOT / "data/rails.json").write_bytes(encode(lines) + b"\n")
