#!/usr/bin/env python3
"""Build the bundled offline map pack (PMTiles) for RealmWalkers.

Reads tiles over HTTP range requests from Protomaps' daily planet build and
writes a compact archive covering:

  * all of Syria at z0-z11 (country overview)
  * Tartous governorate at z12-z15 (street level)

Protomaps daily builds are a snapshot; bump SOURCE when the map should be
refreshed. Usage:

    pip install pmtiles requests
    python scripts/build-map-pack.py
"""

import argparse
import gzip
import json
import math
import threading
import time
from bisect import bisect_left, bisect_right
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import requests
from pmtiles.tile import (
    Compression,
    TileType,
    deserialize_directory,
    deserialize_header,
    zxy_to_tileid,
)
from pmtiles.writer import write

SOURCE = "https://build.protomaps.com/20261205.pmtiles"

# (name, south, west, north, east, minzoom, maxzoom)
REGIONS = [
    ("Syria overview", 32.0, 35.5, 37.5, 42.5, 0, 11),
    ("Tartous detail", 34.40, 35.60, 35.25, 36.60, 12, 15),
]

TILE_URL_HEADERS = {"User-Agent": "RealmWalkers-map-builder/1.0", "Accept": "*/*"}


class Remote:
    def __init__(self, url):
        self.url = url
        self._local = threading.local()
        self._dir_cache = {}
        self._lock = threading.Lock()

    def _session(self):
        session = getattr(self._local, "session", None)
        if session is None:
            session = requests.Session()
            adapter = requests.adapters.HTTPAdapter(pool_connections=8, pool_maxsize=8)
            session.mount("https://", adapter)
            self._local.session = session
        return session

    def bytes(self, offset, length):
        last = None
        for attempt in range(5):
            try:
                response = self._session().get(
                    self.url,
                    headers={**TILE_URL_HEADERS, "Range": f"bytes={offset}-{offset + length - 1}"},
                    timeout=60,
                )
                response.raise_for_status()
                data = response.content
                if len(data) != length:
                    raise IOError(f"wanted {length} bytes, got {len(data)}")
                return data
            except Exception as error:  # transient network / range hiccup
                last = error
                time.sleep(0.4 * (attempt + 1))
        raise IOError(f"range fetch failed at {offset}+{length}: {last}")

    def directory(self, offset, length):
        key = (offset, length)
        with self._lock:
            if key in self._dir_cache:
                return self._dir_cache[key]
        data = self.bytes(offset, length)
        entries = deserialize_directory(data)
        with self._lock:
            self._dir_cache[key] = entries
        return entries


def deg2tile(lat, lon, z):
    count = 2**z
    x = int((lon + 180.0) / 360.0 * count)
    lat = math.radians(max(-85.05112878, min(85.05112878, lat)))
    y = int((1.0 - math.log(math.tan(lat) + 1.0 / math.cos(lat)) / math.pi) / 2.0 * count)
    return x, y


def wanted_ids():
    grouped = {}
    for _, south, west, north, east, minzoom, maxzoom in REGIONS:
        for z in range(minzoom, maxzoom + 1):
            x1, y1 = deg2tile(north, west, z)
            x2, y2 = deg2tile(south, east, z)
            for x in range(x1, x2 + 1):
                for y in range(y1, y2 + 1):
                    grouped.setdefault(z, set()).add(zxy_to_tileid(z, x, y))
    return {z: sorted(ids) for z, ids in grouped.items()}


def walk_entries(remote, header, section_offset, section_length, tile_min, tile_max, depth=0):
    entries = remote.directory(section_offset, section_length)
    for index, entry in enumerate(entries):
        if entry.run_length > 0:
            start = entry.tile_id
            end = start + entry.run_length - 1
        else:
            start = entry.tile_id
            end = entries[index + 1].tile_id - 1 if index + 1 < len(entries) else tile_max
        if end < tile_min or start > tile_max:
            continue
        if entry.run_length > 0:
            yield start, end, entry.offset, entry.length
        elif depth < 3:
            yield from walk_entries(
                remote,
                header,
                header["leaf_directory_offset"] + entry.offset,
                entry.length,
                max(tile_min, start),
                min(tile_max, end),
                depth + 1,
            )


def collect(remote, header):
    grouped = wanted_ids()
    locations = {}
    for z, zoom_ids in sorted(grouped.items()):
        tile_min, tile_max = zoom_ids[0], zoom_ids[-1]
        print(f"  z{z}: {len(zoom_ids)} tiles")
        for start, end, offset, length in walk_entries(
            remote, header, header["root_offset"], header["root_length"], tile_min, tile_max
        ):
            low = bisect_left(zoom_ids, start)
            high = bisect_right(zoom_ids, end)
            if low == high:
                continue
            for tile_id in zoom_ids[low:high]:
                locations[tile_id] = (header["tile_data_offset"] + offset, length)
    return locations


def fetch_tiles(remote, locations):
    tiles = {}
    unique = sorted(set(locations.values()))
    print(f"fetching {len(unique)} unique tile bodies for {len(locations)} tiles")
    done = 0
    with ThreadPoolExecutor(max_workers=24) as pool:
        futures = {pool.submit(remote.bytes, offset, length): (offset, length) for offset, length in unique}
        for future in as_completed(futures):
            key = futures[future]
            tiles[key] = future.result()
            done += 1
            if done % 200 == 0 or done == len(unique):
                print(f"  {done}/{len(unique)}")
    return {tile_id: tiles[offset_length] for tile_id, offset_length in locations.items()}


def source_metadata(remote, header):
    raw = remote.bytes(header["metadata_offset"], header["metadata_length"])
    metadata = json.loads(gzip.decompress(raw))
    keep = ("attribution", "description", "name", "type", "version", "vector_layers")
    result = {key: metadata[key] for key in keep if key in metadata}
    result["name"] = "RealmWalkers offline map"
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default=SOURCE)
    parser.add_argument("--out", default="public/maps/world.pmtiles")
    args = parser.parse_args()

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    remote = Remote(args.source)
    header = deserialize_header(remote.bytes(0, 127))
    print(f"source {args.source} (v{header['version']}, z{header['min_zoom']}-{header['max_zoom']})")

    locations = collect(remote, header)
    tiles = fetch_tiles(remote, locations)

    min_lon = min(region[2] for region in REGIONS)
    min_lat = min(region[1] for region in REGIONS)
    max_lon = max(region[4] for region in REGIONS)
    max_lat = max(region[3] for region in REGIONS)
    out_header = {
        "tile_type": TileType.MVT,
        "tile_compression": Compression.GZIP,
        "min_lon_e7": int(min_lon * 10_000_000),
        "min_lat_e7": int(min_lat * 10_000_000),
        "max_lon_e7": int(max_lon * 10_000_000),
        "max_lat_e7": int(max_lat * 10_000_000),
        "center_zoom": 12,
        "center_lon_e7": int(35.9706 * 10_000_000),
        "center_lat_e7": int(34.8206 * 10_000_000),
    }

    print(f"writing {len(tiles)} tiles to {out}")
    with write(out) as writer:
        for tile_id in sorted(tiles):
            writer.write_tile(tile_id, tiles[tile_id])
        writer.finalize(out_header, source_metadata(remote, header))

    print(f"done: {out} ({out.stat().st_size / 1024 / 1024:.1f} MB)")


if __name__ == "__main__":
    main()
