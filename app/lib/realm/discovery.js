import { lngLatToCell } from "./grid.js";
import { haversineMeters } from "./geo.js";
import { discoveryForPoi } from "./repository.js";

export const DISCOVERY_RADIUS_M = 140;
export const GENERIC_DEDUPE_M = 500;

export function sampleFeatureCoords(geometry, maxPoints = 40) {
  if (!geometry) return [];
  const { type, coordinates } = geometry;
  if (type === "Point") return coordinates?.length === 2 ? [coordinates] : [];
  let coords = [];
  if (type === "LineString") coords = coordinates ?? [];
  else if (type === "Polygon") coords = (coordinates ?? []).flat();
  else if (type === "MultiLineString") coords = (coordinates ?? []).flat();
  else if (type === "MultiPolygon") coords = (coordinates ?? []).flat(2);
  if (coords.length <= maxPoints) return coords;
  const step = Math.ceil(coords.length / maxPoints);
  const out = [];
  for (let i = 0; i < coords.length; i += step) out.push(coords[i]);
  return out;
}

// A feature "was explored" if any sampled point falls on/near a revealed cell.
export function isNearExploredCell(x, y, explored, radiusCells = 3) {
  for (let dx = -radiusCells; dx <= radiusCells; dx += 1) {
    for (let dy = -radiusCells; dy <= radiusCells; dy += 1) {
      if (explored.has(`${x + dx}:${y + dy}`)) return true;
    }
  }
  return false;
}

// Turn rendered map features near the player into new discoveries.
// Named finds dedupe by kind|name; unnamed real woods/rivers dedupe by kind
// within GENERIC_DEDUPE_M so walking along the same area finds it once.
export function collectDiscoveries({
  player,
  features,
  namedFinds,
  genericFinds,
}) {
  const found = [];
  for (const feature of features) {
    const mapped = discoveryForPoi(feature);
    if (!mapped) continue;
    const geometry = feature.geometry;
    const isPoint =
      geometry?.type === "Point" && geometry.coordinates?.length === 2;
    const [lng, lat] = isPoint
      ? geometry.coordinates
      : [player.lng, player.lat];
    if (isPoint && haversineMeters(player, { lng, lat }) > DISCOVERY_RADIUS_M) {
      continue;
    }
    if (mapped.name) {
      const key = `${mapped.kind}|${mapped.name}`;
      if (namedFinds.has(key)) continue;
      namedFinds.add(key);
    } else {
      const seen = genericFinds.some(
        (g) =>
          g.kind === mapped.kind &&
          haversineMeters(g, player) < GENERIC_DEDUPE_M,
      );
      if (seen) continue;
      genericFinds.push({ kind: mapped.kind, lng: player.lng, lat: player.lat });
    }
    const { x, y } = lngLatToCell(lng, lat);
    found.push({ x, y, ...mapped, foundAt: Math.floor(Date.now() / 1000) });
  }
  return found;
}
