"""Build the optional static street graph and rail polylines. No network calls."""
import gzip
import json
import sys
from collections import Counter
from pathlib import Path

import osmium as osm

ROOT = Path(__file__).resolve().parents[1]
# Include the urban area around the network. Farther away, the regular OSRM service is used.
BOUNDS = (4.17, 50.33, 4.62, 50.55)
# Routes with the current diversions through Piges and Charleroi Ouest, both directions.
ROUTES = {19828679, 19828680, 19828681, 19828682, 19828683, 19828684}
PUBLIC = {"yes", "designated", "permissive", "official"}
ALLOWED = PUBLIC | {"destination", "discouraged"}
EXCLUDED = {"motorway", "motorway_link", "trunk", "trunk_link", "busway", "raceway",
            "construction", "proposed", "abandoned", "escape", "via_ferrata"}
PEDESTRIAN = {"footway", "pedestrian", "living_street", "steps", "path", "corridor"}
ROADS = PEDESTRIAN | {"residential", "unclassified", "service", "track", "tertiary",
                      "tertiary_link", "secondary", "secondary_link", "primary", "primary_link"}


def inside(loc):
    return (loc.valid() and BOUNDS[0] <= loc.lon <= BOUNDS[2]
            and BOUNDS[1] <= loc.lat <= BOUNDS[3])


def blocked(tags):
    access = tags.get("foot", tags.get("access"))
    if access and access not in ALLOWED:
        return True
    if tags.get("locked") == "yes" or tags.get("ford") in {"yes", "stepping_stones"}:
        return True
    return tags.get("barrier") in {"fence", "wall", "hedge", "retaining_wall", "yes",
                                   "block", "ditch", "jersey_barrier"} and access not in PUBLIC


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
    if street == "path" or street == "track":
        return "path"
    if street in PEDESTRIAN or explicit:
        return "foot"
    if tags.get("sidewalk") == "separate":
        return None
    if street.startswith(("primary", "secondary")):
        if tags.get("sidewalk") in ("no", "none") or street.endswith("_link"):
            return None
        return "main"
    return "road"


def read_rails(source):
    relations = osm.FileProcessor(source, osm.osm.RELATION)
    routes = {}
    for rel in relations.with_filter(osm.filter.TagFilter(("route", "light_rail"))):
        if rel.id in ROUTES:
            ways = [m.ref for m in rel.members if m.type == "w" and m.role in {"", "forward", "backward"}]
            routes[rel.id] = (rel.tags["ref"], ways)
    if set(routes) != ROUTES:
        raise ValueError("Check rail relations before replacing the local extract")
    return routes


def join_rails(routes, rails, structures):
    result = []
    for rid, (line, keys) in routes.items():
        path = []
        sections = {"tunnels": [], "bridges": []}
        for i, key in enumerate(keys):
            nodes = rails[key]
            if ((not i and nodes[0] in rails[keys[1]]) or
                    (i and path[-1] != nodes[0])):
                nodes = nodes[::-1]
            if i and path[-1] != nodes[0]:
                raise ValueError(f"Gap on {rid} before {key}")
            start = max(0, len(path) - 1)
            path.extend(nodes[1:] if i else nodes)
            if key in structures:
                spans = sections[structures[key]]
                if spans and spans[-1][1] == start:
                    spans[-1][1] = len(path) - 1
                else:
                    spans.append([start, len(path) - 1])
        result.append(dict(id=rid, line=line, coords=path, **sections))
    return result


def largest_component(ways, size):
    parent = list(range(size))

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for _, _, _, nodes in ways:
        a = root(nodes[0])
        for node in nodes[1:]:
            b = root(node)
            if a != b:
                parent[b] = a
    main = Counter(root(i) for i in range(size)).most_common(1)[0][0]
    return [w for w in ways if root(w[-1][0]) == main]


def collect(source, rails_only=False):
    routes = read_rails(source)
    rail_ids = {k for _, keys in routes.values() for k in keys}
    barriers, rails, ids, coords, ways = set(), {}, {}, [], []
    structures = {}
    objects = osm.FileProcessor(source, osm.osm.NODE | osm.osm.WAY).with_locations()
    wanted = osm.filter.IdFilter(list(rail_ids)) if rails_only else osm.filter.KeyFilter(
        "highway", "railway", "barrier", "foot", "access", "ford", "locked")
    for obj in objects.with_filter(wanted):
        if obj.is_node():
            if inside(obj.location) and blocked(obj.tags):
                barriers.add(obj.id)
            continue
        if not obj.nodes or not inside(obj.nodes[0].location):
            continue
        if obj.id in rail_ids:
            rails[obj.id] = [(n.lon, n.lat) for n in obj.nodes]
            if obj.tags.get("tunnel") in {"yes", "passage", "building_passage"}:
                structures[obj.id] = "tunnels"
            elif obj.tags.get("bridge") == "yes":
                structures[obj.id] = "bridges"
        if rails_only:
            continue
        category = kind(obj.tags)
        if not category:
            continue
        tags = obj.tags
        name = tags.get("name:fr") or tags.get("name") or ""
        backwards = (tags.get("oneway:foot") in {"-1", "reverse"}
                     or tags.get("foot:forward") == "no" or tags.get("conveying") == "backward")
        oneway = (backwards or tags.get("oneway:foot") in {"yes", "1", "true"}
                  or tags.get("foot:backward") == "no" or tags.get("conveying") == "forward")
        segment = []

        def save():
            if len(segment) > 1:
                ways.append((name, category, int(oneway), segment[::-1] if backwards else segment))

        for node in obj.nodes:
            if node.ref in barriers or not inside(node.location):
                save()
                segment = []
                continue
            if node.ref not in ids:
                ids[node.ref] = len(coords)
                coords.append((round(node.lon * 1e6), round(node.lat * 1e6)))
            if not segment or segment[-1] != ids[node.ref]:
                segment.append(ids[node.ref])
        save()
    lines = join_rails(routes, rails, structures)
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
    print(len(lines), "routes")
    (ROOT / "data/rails.json").write_bytes(encode(lines) + b"\n")
