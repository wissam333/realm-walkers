import { haversineMeters } from "./geo.js";

export const TIER_ORDER = ["outpost", "tower", "castle"];

export const BUILDING_TIERS = {
  outpost: { cost: 30, radiusM: 40 },
  tower: { cost: 80, radiusM: 70 },
  castle: { cost: 160, radiusM: 110 },
};

// Buildings can go anywhere, so keep circles from stacking on top of each other.
export const MIN_BUILD_SPACING_M = 30;

export function canBuild({ coins = 0, tier, player = null, buildings = [] }) {
  if (!BUILDING_TIERS[tier]) return { ok: false, reason: "invalid-tier" };
  if (!player || !Number.isFinite(player.lng) || !Number.isFinite(player.lat))
    return { ok: false, reason: "no-fix" };
  if (
    buildings.some(
      (b) =>
        Number.isFinite(b.lat) &&
        Number.isFinite(b.lng) &&
        haversineMeters(player, b) < MIN_BUILD_SPACING_M,
    )
  )
    return { ok: false, reason: "too-close" };
  if (coins < BUILDING_TIERS[tier].cost)
    return { ok: false, reason: "no-coins" };
  return { ok: true, reason: null };
}

// Closed ring for a flat local circle; close enough at these radii.
export function territoryRing(lng, lat, radiusM, steps = 64) {
  const RAD = Math.PI / 180;
  const latStep = radiusM / 110574;
  const lngStep = radiusM / (111320 * Math.max(0.01, Math.cos(lat * RAD)));
  const ring = [];
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push([
      lng + Math.sin(angle) * lngStep,
      lat + Math.cos(angle) * latStep,
    ]);
  }
  ring.push(ring[0]);
  return ring;
}
