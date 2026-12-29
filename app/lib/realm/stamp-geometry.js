// Stamps are sized like ground objects, not screen icons: one base size at
// BASE_ZOOM, doubling with every zoom level.
export const BASE_ZOOM = 17;

// Base sizes were tuned around the pack's centre, so latitude correction is
// measured from there: Mercator stretches the ground by 1/cos(lat), and a stamp
// that keeps its metre footprint has to grow with it.
export const REFERENCE_LAT = 34.85;
// Nothing is drawn larger than this however far the player zooms in.
export const MAX_STAMP_PX = 280;
// Fade bands (~0.8-1.0 zoom) keep LOD transitions soft instead of popping.
export const LOD_FADE_ZOOM = 0.9;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

// Fine detail fades first; landmarks stay readable slightly further out.
const FADE_OUT_START = {
  tree_single: 15.2,
  trees_cluster_1: 14.4,
  trees_cluster_2: 14.4,
  hill_green_low: 13.6,
  camp_outpost: 13.2,
  watchtower: 13.0,
  ancient_ruins: 12.8,
  spring_water: 13.2,
  bridge_crossing: 13.4,
};
const LANDMARKS = new Set([
  "castle_stone",
  "city_walled",
  "village_stream",
  "quest_obelisk",
]);

export function stampVisible(sprite, zoom, minZoom = null) {
  return stampAlpha(sprite, zoom, minZoom) > 0;
}

// 0..1 drawing opacity for a stamp. Gated stamps fade in above minZoom; fine
// sprites fade out at far zoom while major landmarks stay readable longer.
export function stampAlpha(sprite, zoom, minZoom = null) {
  if (minZoom != null) {
    return clamp01(0.25 + (zoom - minZoom) / LOD_FADE_ZOOM);
  }
  const start = FADE_OUT_START[sprite] ?? (LANDMARKS.has(sprite) ? 10.5 : 12.8);
  return clamp01((zoom - start) / LOD_FADE_ZOOM);
}

export function latitudeScale(lat) {
  const safe = Math.min(80, Math.max(-80, lat));
  return (
    Math.cos((REFERENCE_LAT * Math.PI) / 180) /
    Math.cos((safe * Math.PI) / 180)
  );
}

// Constant ground footprint: the base size doubles per zoom level, corrected
// for the Mercator stretch at this stamp's latitude.
export function sizeAtZoom(basePx, zoom, baseZoom = BASE_ZOOM, lat = REFERENCE_LAT) {
  return basePx * 2 ** (zoom - baseZoom) * latitudeScale(lat);
}
