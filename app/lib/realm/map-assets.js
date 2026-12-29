// Fantasy map asset registry. Everything the stamp canvas draws is resolved
// here: swap a PNG in `public/fantasy-map` and the map changes with no code.
// Kinds with no new art fall back to the older `public/map-assets` sprites.

export const TERRAIN = {
  grass: "/fantasy-map/grass_seamless.png",
  water: "/fantasy-map/water_deep.png",
  sand: "/fantasy-map/sand_coast.png",
  rock: "/fantasy-map/earth_rocky.png",
  road: "/fantasy-map/dirt_road.png",
  forest: "/fantasy-map/woods_seamless.png",
  villages: "/fantasy-map/villages_seamless.png",
  cities: "/fantasy-map/cities_seamless.png",
};

// Drawn size in CSS pixels at BASE_ZOOM (17); doubles per zoom level.
export const STAMP_BASE_PX = {
  village_stream: 64,
  city_walled: 96,
  castle_stone: 72,
  watchtower: 48,
  camp_outpost: 44,
  ancient_ruins: 52,
  spring_water: 40,
  bridge_crossing: 44,
  quest_obelisk: 34,
  "cb62cf5b-5cf4-54e1-9d94-7af55a826971": 20,
};

const DISCOVERY_STAMPS = {
  grove: null, // woods are shown as ground colour only, never as tree art
  camp: "camp_outpost",
  ruin: "ancient_ruins",
  shrine: "quest_obelisk",
  relic: "quest_obelisk",
  spring: "spring_water",
  peak: null, // peaks live in the discovery list; the shaded relief shows them
  settlement: "village_stream",
};

const BUILDING_STAMPS = {
  outpost: "camp_outpost",
  tower: "watchtower",
  castle: "castle_stone",
};

export function discoveryStamp(kind) {
  return kind in DISCOVERY_STAMPS ? DISCOVERY_STAMPS[kind] : kind;
}

export function buildingStamp(tier) {
  return BUILDING_STAMPS[tier] ?? "camp_outpost";
}

export function resolveStamp(sprite) {
  return sprite in STAMP_BASE_PX
    ? `/fantasy-map/${sprite}.png`
    : `/map-assets/${sprite}.png`;
}

export function stampBasePx(sprite) {
  return STAMP_BASE_PX[sprite] ?? 22;
}
