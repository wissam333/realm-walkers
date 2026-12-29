#!/usr/bin/env python3
"""Build the fantasy map atlas from the hand-drawn art in ``assets/new assets``.

Terrain textures become 256x256 tiles; stamps become 160x160 transparent PNGs
whose art base rests on y = 0.9 * SIZE, where the canvas renderer anchors every
stamp. Stamps ship as opaque JPEGs on a parchment background, so the background
is keyed out by flood-filling from the border: only parchment connected to the
edge turns transparent, which keeps cream stone and pale walls intact.

Every file named here is replaceable: drop a hand-drawn PNG with the same name
into ``public/fantasy-map`` and the map picks it up, no code change.

Usage:
    python scripts/build-fantasy-assets.py
"""

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "new assets"
FALLBACK = ROOT / "assets" / "map assets"
OUT = ROOT / "public" / "fantasy-map"
SIZE = 160
BASE_Y = round(SIZE * 0.9)
TERRAIN_SIZE = 256
BG_TOLERANCE = 22

TERRAIN = {
    "grass_seamless": "grass_seamless.jpeg",
    "water_deep": "water_deep.jpeg",
    "sand_coast": "sand_coast.jpeg",
    "earth_rocky": "earth_rocky.jpeg",
    "dirt_road": "dirt_road.jpeg",
    "woods_seamless": "woods_seamless.jpeg",
    "villages_seamless": "villages_seamless.jpeg",
    "cities_seamless": "cities_seamless.jpeg",
}

STAMPS = {
    "village_stream": "village_stream.png",
    "city_walled": "city_walled.png",
    "castle_stone": "castle_stone.jpeg",
    "spring_water": "spring_water.jpeg",
    "watchtower": "watchtower.jpeg",
    "ancient_ruins": "ancient_ruins.jpeg",
    "camp_outpost": "camp_outpost.jpeg",
    "bridge_crossing": "bridge_crossing.jpeg",
    "quest_obelisk": "quest_obelisk.jpeg",
}


def background_color(rgb):
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    return np.median(border, axis=0)


def keyed(im):
    """RGBA copy of a parchment-backed JPEG with the background removed."""
    rgb = np.asarray(im.convert("RGB")).astype(np.int16)
    background = background_color(rgb)
    distance = np.sqrt(((rgb - background) ** 2).sum(axis=2))

    # Parchment connected to the border is background; everything else stays
    # fully opaque. Scaling alpha by colour distance washed out pale walls and
    # light washes, which read as low-opacity art on the map.
    labels, _ = ndimage.label(distance < BG_TOLERANCE)
    edge = set(labels[0]) | set(labels[-1]) | set(labels[:, 0]) | set(labels[:, -1])
    edge.discard(0)
    alpha = np.where(np.isin(labels, list(edge)), 0, 255).astype(np.uint8)

    rgba = np.dstack([rgb.astype(np.uint8), alpha])
    image = Image.fromarray(rgba, "RGBA")
    # Soften the cut so the stamp edge does not read as a hard silhouette.
    image.putalpha(image.getchannel("A").filter(ImageFilter.GaussianBlur(1.2)))
    return image


def crop_to_art(image):
    bbox = image.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
    return image.crop(bbox) if bbox else image


def fit(image, height):
    scale = height / image.height
    return image.resize(
        (max(1, round(image.width * scale)), height), Image.LANCZOS
    )


def place(canvas, art, height=BASE_Y, cx=0.5):
    art = crop_to_art(art)
    art = fit(art, max(1, round(height)))
    if art.width > SIZE:
        art = fit(art, max(1, round(art.height * SIZE / art.width)))
    canvas.alpha_composite(
        art, (round(SIZE * cx - art.width / 2), BASE_Y - art.height)
    )


def stamp_from(image):
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    place(canvas, image)
    return canvas


def terrain(filename):
    image = Image.open(SRC / filename).convert("RGB")
    return image.resize((TERRAIN_SIZE, TERRAIN_SIZE), Image.LANCZOS)


def load_stamp(name, filename):
    path = SRC / filename
    if path.exists():
        return keyed(Image.open(path))
    fallback = FALLBACK / filename
    if fallback.exists():
        return Image.open(fallback).convert("RGBA")
    print(f"warn: {filename} missing, drawing a placeholder for {name}")
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(canvas).ellipse(
        (64, BASE_Y - 52, 96, BASE_Y), fill=(90, 74, 52, 255)
    )
    return canvas


def build():
    OUT.mkdir(parents=True, exist_ok=True)

    for name, filename in TERRAIN.items():
        tile = terrain(filename)
        tile.save(OUT / f"{name}.png", optimize=True)
        print(f"{name:16} terrain {tile.width}x{tile.height} <- {filename}")

    for name, filename in STAMPS.items():
        stamp_from(load_stamp(name, filename)).save(OUT / f"{name}.png", optimize=True)
        print(f"{name:16} <- {filename}")


if __name__ == "__main__":
    build()
