"""Local metre grid, shared by the building and relief extractors."""

import math

# East and south of Charleroi's centre. See client/city/space.ts.
ORIGIN = [4.445, 50.412]
SCALE = [round(111195 * math.cos(math.radians(ORIGIN[1]))), -111195]


def xy(lon, lat):
    return round((lon - ORIGIN[0]) * SCALE[0]), round((lat - ORIGIN[1]) * SCALE[1])
