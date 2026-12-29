import {
  clamp,
  haversineMeters,
  interpolateLine,
  metersPerCell,
  normalizeLng,
  MAX_LAT,
} from "./geo.js";

export const REVEAL_ZOOM = 20;
export const CHUNK_ZOOM = 14;
export const CHUNK_CELLS = 2 ** (REVEAL_ZOOM - CHUNK_ZOOM); // 64
// z20 has < 2^20 cells per axis, so packing into 2^21 keeps the key a safe int.
const KEY_BASE = 2 ** 21;

const RAD = Math.PI / 180;

export function lngLatToWorld(lng, lat) {
  const safeLat = clamp(lat, -MAX_LAT, MAX_LAT);
  const sin = Math.sin(safeLat * RAD);
  return {
    x: (normalizeLng(lng) + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}

export function worldToLngLat(worldX, worldY) {
  const n = Math.PI - 2 * Math.PI * worldY;
  return {
    lng: worldX * 360 - 180,
    lat: (2 * Math.atan(Math.exp(n)) - Math.PI / 2) / RAD,
  };
}

export function lngLatToCell(lng, lat, z = REVEAL_ZOOM) {
  const world = lngLatToWorld(lng, lat);
  const size = 2 ** z;
  return {
    x: clamp(Math.floor(world.x * size), 0, size - 1),
    y: clamp(Math.floor(world.y * size), 0, size - 1),
  };
}

export function cellCenterLatLng(x, y, z = REVEAL_ZOOM) {
  const size = 2 ** z;
  return worldToLngLat((x + 0.5) / size, (y + 0.5) / size);
}

export function cellBounds(x, y, z = REVEAL_ZOOM) {
  const size = 2 ** z;
  const northWest = worldToLngLat(x / size, y / size);
  const southEast = worldToLngLat((x + 1) / size, (y + 1) / size);
  return {
    west: northWest.lng,
    north: northWest.lat,
    east: southEast.lng,
    south: southEast.lat,
  };
}

export function cellKey(x, y) {
  return x * KEY_BASE + y;
}

export function keyToCell(key) {
  const y = key % KEY_BASE;
  return { x: (key - y) / KEY_BASE, y };
}

export function chunkOfCell(x, y) {
  return { cx: Math.floor(x / CHUNK_CELLS), cy: Math.floor(y / CHUNK_CELLS) };
}

export function chunkKey(cx, cy) {
  return `${cx}:${cy}`;
}

export function chunkBounds(cx, cy) {
  const size = 2 ** CHUNK_ZOOM;
  const northWest = worldToLngLat(cx / size, cy / size);
  const southEast = worldToLngLat((cx + 1) / size, (cy + 1) / size);
  return {
    west: northWest.lng,
    north: northWest.lat,
    east: southEast.lng,
    south: southEast.lat,
  };
}

// Cell range covering a geographic bounding box. shortcut: ignores the
// antimeridian; fine for a Syria-focused v1.
export function lngLatBoundsToCells({ west, south, east, north }, z = REVEAL_ZOOM) {
  const topLeft = lngLatToCell(west, north, z);
  const bottomRight = lngLatToCell(east, south, z);
  return {
    minX: Math.min(topLeft.x, bottomRight.x),
    maxX: Math.max(topLeft.x, bottomRight.x),
    minY: Math.min(topLeft.y, bottomRight.y),
    maxY: Math.max(topLeft.y, bottomRight.y),
  };
}

// Reveals every z20 cell whose centre is within `radiusMeters` of the fix.
// Returns [{x, y}] with duplicates removed. Radius is capped to keep a stray
// fix from iterating millions of cells.
export function cellsAround(lng, lat, radiusMeters, z = REVEAL_ZOOM) {
  const radius = clamp(Number(radiusMeters) || 0, 0, 500);
  const center = lngLatToCell(lng, lat, z);
  if (radius === 0) return [center];

  const latDelta = radius / 110574; // metres per degree latitude
  const lngDelta = radius / (111320 * Math.max(0.01, Math.cos(lat * RAD)));
  const north = lngLatToCell(lng, lat + latDelta, z);
  const south = lngLatToCell(lng, lat - latDelta, z);
  const west = lngLatToCell(lng - lngDelta, lat, z);
  const east = lngLatToCell(lng + lngDelta, lat, z);

  const minX = Math.min(west.x, east.x);
  const maxX = Math.max(west.x, east.x);
  const minY = Math.min(north.y, south.y);
  const maxY = Math.max(north.y, south.y);

  const seen = new Set();
  const cells = [];
  for (let x = minX; x <= maxX; x += 1) {
    for (let y = minY; y <= maxY; y += 1) {
      const point = cellCenterLatLng(x, y, z);
      if (haversineMeters({ lng, lat }, point) <= radius + 0.5) {
        const key = cellKey(x, y);
        if (!seen.has(key)) {
          seen.add(key);
          cells.push({ x, y });
        }
      }
    }
  }
  return cells.length ? cells : [center];
}

export { metersPerCell, haversineMeters, interpolateLine };
