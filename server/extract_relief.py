"""Resample only the terrain around Charleroi from the Copernicus N50 E004 DSM.

Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus
Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European
Union and ESA; all rights reserved. This approximation is only used for scenery.
"""

import base64
import json
import sys
from pathlib import Path

import numpy as np
import rasterio
from scene_projection import ORIGIN, SCALE

ROOT = Path(__file__).resolve().parents[1]
# Same local projection as the city. Leave more than 3 km around the network.
STEP = 60


def extract(source):
    x = np.arange(-15900, 7860, STEP)
    z = np.arange(-10800, 5040, STEP)
    with rasterio.open(source) as dem:
        if (
            dem.crs.to_epsg() != 4326
            or abs(dem.bounds.left - 4) > dem.res[0]
            or abs(dem.bounds.top - 51) > dem.res[1]
        ):
            raise ValueError("Expected the N50 E004 Copernicus DSM")
        u = np.floor((ORIGIN[0] + x / SCALE[0] - dem.bounds.left) / dem.res[0]).astype(int)
        v = np.floor((dem.bounds.top - ORIGIN[1] - z / SCALE[1]) / dem.res[1]).astype(int)
        heights = dem.read(1)
        # Discard isolated roof and tree spikes. The lower quartile retains the
        # ridges of the terrils without inventing vertical relief at the tracks.
        samples = np.stack([heights[np.ix_(v + i, u + j)] for i in (-1, 0, 1) for j in (-1, 0, 1)])
        grid = np.rint(np.quantile(samples, 0.25, axis=0))
        datum = int(np.min(grid))
        if not (datum > 0 and np.max(grid) - datum < 256):
            raise ValueError("Unrecognised elevations")
        print(grid.shape, "range", datum, int(np.max(grid)))
        return {
            "x": int(x[0]),
            "z": int(z[0]),
            "columns": len(x),
            "rows": len(z),
            "step": STEP,
            "datum": datum,
            "cells": base64.b64encode((grid - datum).astype(np.uint8)).decode(),
        }


if __name__ == "__main__":
    result = extract(sys.argv[1])
    (ROOT / "data/relief.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")
