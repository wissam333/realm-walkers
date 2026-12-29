#!/usr/bin/env python3
"""Bake a shaded-relief overlay from real elevation data.

The offline vector pack has no terrain height, so this downloads the public
Mapzen terrarium tiles once for the pack's bounding box (SRTM/ASTER/GMTED),
resamples them to a ~250 m grid, and writes one georeferenced RGBA image:
a soft hypsometric tint (valley green -> tan -> rock -> snow) multiplied by a
classic north-west hillshade. `public/maps/relief.webp` is drawn by MapLibre as
a single raster layer, so the app needs no DEM and no per-view work at runtime.

Usage:
    python scripts/build-hillshade.py
"""

import json
import math
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache" / "terrarium11"
OUT_IMG = ROOT / "public" / "maps" / "relief.webp"
OUT_META = ROOT / "public" / "maps" / "relief.json"

WEST, SOUTH, EAST, NORTH = 35.5, 32.0, 42.5, 37.5
ZOOM = 11
TILE = 256
POOL = 4  # z11 is ~63 m/px here; averaging 4x4 gives the ~250 m grid
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
HEADERS = {"User-Agent": "realmwalkers-build/1.0"}

STEP = 0.0025  # ~280 m; four times finer than the old stamp grid
AZIMUTH = 315.0  # light from the north-west
ALTITUDE = 45.0
EXAGGERATION = 2.4  # the grid is pre-smoothed

# Hypsometric ramp: (metres, red, green, blue, alpha). Below the first stop the
# relief is fully transparent, so plains keep the parchment/grass base; high
# ground turns tan, then rock, then snow. The low stops ramp up fast because
# the foothills and coastal ridges are the terrain players see every day.
RAMP = [
    (80, 210, 204, 174, 0),
    (250, 206, 192, 152, 0.45),
    (500, 198, 180, 142, 0.6),
    (800, 194, 176, 142, 0.68),
    (1200, 199, 182, 156, 0.72),
    (1500, 206, 198, 182, 0.78),
    (2200, 233, 230, 222, 0.88),
]


def tile_xy(lng, lat, z):
    n = 2**z
    x = (lng + 180) / 360 * n
    rad = math.radians(lat)
    y = (1 - math.log(math.tan(rad) + 1 / math.cos(rad)) / math.pi) / 2 * n
    return x, y


def fetch(z, x, y):
    path = CACHE / f"{z}_{x}_{y}.png"
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        for attempt in range(5):
            try:
                request = urllib.request.Request(
                    URL.format(z=z, x=x, y=y), headers=HEADERS
                )
                with urllib.request.urlopen(request, timeout=60) as res:
                    path.write_bytes(res.read())
                break
            except Exception:
                if attempt == 4:
                    raise
                time.sleep(1 + attempt)
    with Image.open(path) as im:
        rgb = np.asarray(im.convert("RGB")).astype(np.int32)
    return (rgb[:, :, 0] * 256 + rgb[:, :, 1] + rgb[:, :, 2] // 256 - 32768).astype(
        np.int16
    )


def load_grid():
    fx0, fy0 = tile_xy(WEST, NORTH, ZOOM)
    fx1, fy1 = tile_xy(EAST, SOUTH, ZOOM)
    x0, y0 = math.floor(fx0), math.floor(fy0)
    xs = list(range(x0, math.floor(fx1) + 1))
    ys = list(range(y0, math.floor(fy1) + 1))
    with ThreadPoolExecutor(max_workers=8) as pool:
        tiles = list(pool.map(lambda p: fetch(ZOOM, *p), [(x, y) for y in ys for x in xs]))
    grid = np.zeros((len(ys) * TILE, len(xs) * TILE), dtype=np.int16)
    for row, y in enumerate(ys):
        for col, x in enumerate(xs):
            grid[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE] = tiles[
                row * len(xs) + col
            ]
        print(f"  rows {row + 1}/{len(ys)}", flush=True)
    px0 = int(round((fx0 - x0) * TILE))
    py0 = int(round((fy0 - y0) * TILE))
    px1 = int(round((fx1 - x0) * TILE))
    py1 = int(round((fy1 - y0) * TILE))
    crop = grid[py0:py1, px0:px1]
    return crop, (fx0 - x0, fy0 - y0), x0, y0


def resample(crop, frac, x0, y0):
    rows = crop.shape[0] // POOL * POOL
    cols = crop.shape[1] // POOL * POOL
    pooled = crop[:rows, :cols].reshape(
        rows // POOL, POOL, cols // POOL, POOL
    ).mean(axis=(1, 3), dtype=np.float32)
    pooled = ndimage.gaussian_filter(pooled, sigma=1.0)
    out_rows = round((NORTH - SOUTH) / STEP) + 1
    out_cols = round((EAST - WEST) / STEP) + 1
    lats = NORTH - np.arange(out_rows) * STEP
    lngs = WEST + np.arange(out_cols) * STEP
    rad = np.radians(lats)
    ty = (1 - np.log(np.tan(rad) + 1 / np.cos(rad)) / np.pi) / 2
    ys = ((ty * 2**ZOOM) - y0 - frac[1]) * TILE / POOL
    xs = (((lngs + 180) / 360 * 2**ZOOM) - x0 - frac[0]) * TILE / POOL
    yi = np.clip(np.rint(ys).astype(int), 0, pooled.shape[0] - 1)
    xi = np.clip(np.rint(xs).astype(int), 0, pooled.shape[1] - 1)
    return np.maximum(pooled[np.ix_(yi, xi)], 0)


def hillshade(height, row_metres, col_metres):
    dz_row = np.gradient(height, axis=0) / row_metres  # increases southward
    dz_col = np.gradient(height, axis=1) / col_metres
    # Surface normal (x east, y north, z up).
    nx = -dz_col
    ny = dz_row
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    az = math.radians(AZIMUTH)
    alt = math.radians(ALTITUDE)
    lx = math.sin(az) * math.cos(alt)
    ly = math.cos(az) * math.cos(alt)
    lz = math.sin(alt)
    shade = (nx * lx + ny * ly + nz * lz) / length
    return np.clip(shade, 0, 1)


def main():
    caches = len(list(CACHE.glob("*.png"))) if CACHE.exists() else 0
    print(f"cache: {caches} terrarium tiles", flush=True)
    crop, frac, x0, y0 = load_grid()
    height = resample(crop, frac, x0, y0)
    del crop
    lat = (SOUTH + NORTH) / 2
    row_metres = STEP * 110574
    col_metres = STEP * 111320 * math.cos(math.radians(lat))
    shade = hillshade(height * EXAGGERATION, row_metres, col_metres)

    stops = np.array([r[0] for r in RAMP], dtype=np.float32)
    rgb = np.zeros(height.shape + (3,), dtype=np.float32)
    for channel in range(3):
        rgb[..., channel] = np.interp(height, stops, [r[1 + channel] for r in RAMP])
    alpha = np.interp(height, stops, [r[4] for r in RAMP])

    # Shade multiplies the tint: highlights stay creamy, shadows go warm-dark.
    # The wide range is what makes ridge lines read at a glance.
    rgb *= (0.5 + 0.6 * shade)[..., None]
    rgb = np.clip(rgb, 0, 255)

    rgba = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    image = Image.fromarray(rgba, "RGBA")

    OUT_IMG.parent.mkdir(parents=True, exist_ok=True)
    image.save(OUT_IMG, format="WEBP", quality=88, method=6)
    OUT_META.write_text(
        json.dumps(
            {"west": WEST, "south": SOUTH, "east": EAST, "north": NORTH},
            separators=(",", ":"),
        ),
        encoding="utf-8",
    )
    print(
        f"relief {image.width}x{image.height}  highest {int(height.max())} m  "
        f"wrote {OUT_IMG.relative_to(ROOT)} {OUT_IMG.stat().st_size / 1024:.0f} KB"
    )


if __name__ == "__main__":
    main()
