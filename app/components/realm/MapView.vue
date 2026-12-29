<template>
  <div class="realm-map">
    <div ref="container" class="map-canvas" />
    <canvas ref="stamps" class="stamp-canvas" aria-hidden="true" />
    <canvas ref="ambient" class="ambient-canvas" aria-hidden="true" />
    <canvas ref="fog" class="fog-canvas" aria-hidden="true" />
    <div class="tod-grade" :style="todStyle" aria-hidden="true" />
    <div class="paper-grain" aria-hidden="true" />
    <div class="paper-vignette" aria-hidden="true" />
    <div v-if="mission" ref="pulse" class="mission-pulse" aria-hidden="true" />
    <button
      type="button"
      class="recenter"
      :aria-label="$t('map.recenter')"
      @click="recenter"
    >
      <Icon name="mdi:crosshairs-gps" size="22" />
    </button>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  AMBIENT_STYLES,
  AmbientRenderer,
  ambientPhase,
  sunShadow,
} from "../../lib/realm/ambient-layer.js";
import { FogRenderer } from "../../lib/realm/fog.js";
import { findBridgeCrossing } from "../../lib/realm/bridge-geometry.js";
import { cellCenterLatLng, lngLatToCell } from "../../lib/realm/grid.js";
import { haversineMeters } from "../../lib/realm/geo.js";
import {
  collectDiscoveries,
  DISCOVERY_RADIUS_M,
  GENERIC_DEDUPE_M,
  isNearExploredCell,
  sampleFeatureCoords,
} from "../../lib/realm/discovery.js";
import { discoveryForPoi } from "../../lib/realm/repository.js";
import { BUILDING_TIERS, territoryRing } from "../../lib/realm/buildings.js";
import {
  TERRAIN,
  buildingStamp,
  discoveryStamp,
  stampBasePx,
} from "../../lib/realm/map-assets.js";
import { StampRenderer } from "../../lib/realm/stamp-layer.js";
import { NativeFileSource } from "../../composables/useMapPack.js";

const { locale, t } = useI18n();

const props = defineProps({
  cells: { type: Array, default: () => [] },
  player: { type: Object, default: null },
  discoveries: { type: Array, default: () => [] },
  mission: { type: Object, default: null },
  capsules: { type: Array, default: () => [] },
  buildings: { type: Array, default: () => [] },
  heading: { type: Number, default: null },
  follow: { type: Boolean, default: true },
  // Optional overrides; defaults to night / clear weather.
  timeOfDay: { type: String, default: "night" },
  weather: { type: String, default: "clear" },
});
const emit = defineEmits([
  "ready",
  "update:follow",
  "pack",
  "discover",
  "mission-target",
  "capsule-click",
  "building-click",
]);

const container = ref(null);
const stamps = ref(null);
const ambient = ref(null);
const fog = ref(null);
const pulse = ref(null);
const todPhase = ref(
  props.timeOfDay && AMBIENT_STYLES[props.timeOfDay]
    ? props.timeOfDay
    : ambientPhase(new Date().getHours()),
);
const todStyle = computed(() => {
  const style = AMBIENT_STYLES[todPhase.value] ?? AMBIENT_STYLES.day;
  return { background: `linear-gradient(180deg, ${style.sky}, ${style.tint})` };
});
// The bundled pack's zoom-15 tiles are partial (no water or places layers, and
// woods missing in most), so the map stops at 14 and lets MapLibre overzoom
// the tiles: coastlines and labels keep one size at every zoom.
const MAX_PACK_ZOOM = 14;
let map = null;
let renderer = null;
let stampRenderer = null;
let ambientRenderer = null;
let stampRun = 0;
let packArchive = null;
let packHeader = null;
let packSchema = "protomaps";
let autoFollow = props.follow;
let firstFix = true;
let backfillDone = false;
const seenCells = new Set();
const settlementStamps = [];
const settlementKeys = new Set();
const bridgeStamps = [];
const bridgeKeys = new Set();

// Discovery scan: anything real within this radius of the player counts.
// Areas and lines (woods, rivers) anchor at the player's cell; points at
// their own cell. Unnamed generic finds dedupe within a wider radius so
// walking along the same wood does not fill the log.
const DISCOVERY_LAYERS = [
  "pack-landuse",
  "pack-water",
  "pack-water-edge",
  "pack-landcover",
  "pack-village-labels",
  "pack-city-labels",
];
const namedFinds = new Set();
const genericFinds = [];

function rememberDiscovery(item) {
  if (item.name) {
    namedFinds.add(`${item.kind}|${item.name}`);
    return;
  }
  const point =
    item.lng == null ? cellCenterLatLng(item.x, item.y) : { ...item };
  const seen = genericFinds.some(
    (g) => g.kind === item.kind && haversineMeters(g, point) < GENERIC_DEDUPE_M,
  );
  if (!seen) genericFinds.push({ kind: item.kind, ...point });
}

// MapLibre only accepts a protocol once per page load.
let pmtilesProtocol = null;

// Pick the Arabic or English place name for the current locale.
function placeName() {
  return locale.value === "en"
    ? ["coalesce", ["get", "name:en"], ["get", "name"]]
    : ["coalesce", ["get", "name:ar"], ["get", "name"], ["get", "name:en"]];
}

const LABEL_LAYERS = ["pack-city-labels", "pack-village-labels"];

function parchmentPattern() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ece5d3";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2200; i += 1) {
    ctx.fillStyle =
      Math.random() < 0.5
        ? `rgba(120, 100, 60, ${Math.random() * 0.05})`
        : `rgba(255, 252, 240, ${Math.random() * 0.06})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
  }
  return ctx.getImageData(0, 0, size, size);
}

function center() {
  const point = props.player;
  // Default to Safita, Tartous (the player's home area) until a GPS fix arrives.
  return [point?.lng ?? 35.9706, point?.lat ?? 34.8206];
}

function recenter() {
  autoFollow = true;
  emit("update:follow", true);
  const point = props.player;
  if (point)
    map?.easeTo({ center: [point.lng, point.lat], zoom: 17, duration: 600 });
  else map?.easeTo({ center: center(), zoom: 16, duration: 600 });
}

const ROAD_WIDTH = {
  "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 14, 1.6, 18, 5],
};

// Texture art lives in public/fantasy-map; registering each tile as a MapLibre
// image lets any layer use it as a fill or line pattern (geo-anchored by MapLibre).
const TERRAIN_IMAGES = {
  "terrain-grass": TERRAIN.grass,
  "terrain-water": TERRAIN.water,
  "terrain-sand": TERRAIN.sand,
  "terrain-rock": TERRAIN.rock,
  "terrain-road": TERRAIN.road,
  "terrain-forest": TERRAIN.forest,
  "terrain-villages": TERRAIN.villages,
  "terrain-cities": TERRAIN.cities,
};
// Past this zoom, village/city textures would repeat into toy-small houses.
// Extra registrations at lower pixelRatio keep their apparent size fixed.
const PATTERN_FREEZE_ZOOM = 16;
const SETTLEMENT_PATTERNS = ["villages", "cities"];
const PATTERN_PIXEL_RATIO = { "terrain-villages": 3, "terrain-cities": 2.4 };

async function addTerrainImages(mapInstance) {
  await Promise.all(
    Object.entries(TERRAIN_IMAGES).map(
      ([name, src]) =>
        new Promise((resolve) => {
          if (mapInstance.hasImage(name)) return resolve();
          const image = new Image();
          image.onload = () => {
            try {
              const baseRatio = PATTERN_PIXEL_RATIO[name] ?? 2;
              if (!mapInstance.hasImage(name))
                mapInstance.addImage(name, image, { pixelRatio: baseRatio });
              // Freeze village/city textures past PATTERN_FREEZE_ZOOM so houses
              // keep a readable size instead of repeating into toy-small blocks.
              for (const key of SETTLEMENT_PATTERNS) {
                if (name !== `terrain-${key}`) continue;
                for (let z = PATTERN_FREEZE_ZOOM + 1; z <= 20; z += 1) {
                  const frozen = `terrain-${key}-z${z}`;
                  if (!mapInstance.hasImage(frozen))
                    mapInstance.addImage(frozen, image, {
                      pixelRatio: baseRatio / 2 ** (z - PATTERN_FREEZE_ZOOM),
                    });
                }
              }
            } catch {
              // Map was torn down while the texture was decoding.
            }
            resolve();
          };
          image.onerror = () => resolve();
          image.src = src;
        }),
    ),
  );
}

function addFill(mapInstance, id, sourceLayer, paint, filter) {
  const layer = {
    id,
    type: "fill",
    source: "basemap",
    "source-layer": sourceLayer,
    paint,
  };
  if (filter) layer.filter = filter;
  mapInstance.addLayer(layer);
}

function addLine(mapInstance, id, sourceLayer, paint, filter) {
  const layer = {
    id,
    type: "line",
    source: "basemap",
    "source-layer": sourceLayer,
    paint,
  };
  if (filter) layer.filter = filter;
  mapInstance.addLayer(layer);
}

// The pack keeps lake areas and stream centrelines in one `water` layer. A fill
// layer closes any path it is given, so a stream would paint as a fake pond that
// changes shape with zoom. Areas and lines get separate filters.
const WATER_AREA = ["==", ["geometry-type"], "Polygon"];
const WATER_LINE = ["==", ["geometry-type"], "LineString"];
const WOOD_KINDS = ["in", ["get", "kind"], ["literal", ["wood", "forest", "scrub"]]];
// Woods are a seamless texture with no tree stamps on top, so the pattern
// carries them at every zoom.
const CANOPY_OPACITY = 0.72;
// The pack tags every built-up polygon `residential`, so villages get the
// cottage texture and the dense city fabric covers the city-core land uses.
const SETTLEMENT_HOUSING = ["==", ["get", "kind"], "residential"];
const SETTLEMENT_CORE = [
  "in",
  ["get", "kind"],
  ["literal", ["commercial", "industrial", "retail", "railway", "military"]],
];

// Protomaps basemap schema (the bundled pack). Palette: warm paper land, ink
// water, green woods and yellow farmland, cream roads. Reads like a printed
// RPG map instead of a night-mode app.
function addProtomapsLayers(mapInstance) {
  addFill(mapInstance, "pack-earth", "earth", {
    "fill-pattern": "terrain-grass",
  });
  addFill(mapInstance, "pack-landcover", "landcover", {
    "fill-color": [
      "match",
      ["get", "kind"],
      ["forest", "wood", "scrub"],
      "#b6cf9a",
      ["grass", "meadow"],
      "#c3d8a6",
      ["crop", "farmland"],
      "#ddd398",
      ["sand"],
      "#e6d6a2",
      ["ice"],
      "#dfe8e8",
      "#e2dcc7",
    ],
    "fill-opacity": 0.55,
  });
  // In the bundled pack every biome lives in `landuse.kind` (the `landcover`
  // layer is empty here), so this match does the green/yellow work.
  addFill(mapInstance, "pack-landuse", "landuse", {
    "fill-color": [
      "match",
      ["get", "kind"],
      [
        "wood",
        "forest",
        "scrub",
        "grass",
        "grassland",
        "meadow",
        "nature_reserve",
        "recreation_ground",
        "golf_course",
        "garden",
        "park",
        "playground",
        "pitch",
        "sports",
      ],
      "#b8d09b",
      ["farmland", "crop", "orchard", "vineyard", "greenhouse"],
      "#dcd296",
      ["sand", "beach", "bare_rock", "scree", "shingle"],
      "#e6d6a2",
      ["wetland", "marsh"],
      "#aecbb6",
      ["cemetery"],
      "#d5d8c0",
      [
        "residential",
        "commercial",
        "industrial",
        "retail",
        "civic",
        "school",
        "university",
        "hospital",
        "military",
        "railway",
        "aerodrome",
        "airfield",
        "runway",
        "pier",
        "dam",
        "quarry",
      ],
      "#e1d6be",
      "#e5ddc9",
    ],
    "fill-opacity": 0.55,
  });
  addFill(
    mapInstance,
    "pack-forest-canopy",
    "landuse",
    {
      "fill-pattern": "terrain-forest",
      "fill-opacity": CANOPY_OPACITY,
    },
    WOOD_KINDS,
  );
  // Painterly edge blend: wide blurred perimeter softens hard polygon cuts.
  addLine(mapInstance, "pack-forest-edge-blend", "landuse", {
    "line-color": "#8a9e72",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2, 14, 8, 18, 18],
    "line-blur": 2.2,
    "line-opacity": 0.22,
  }, WOOD_KINDS);
  addFill(mapInstance, "pack-villages", "landuse", {
    "fill-pattern": [
      "step", ["zoom"], "terrain-villages",
      17, "terrain-villages-z17",
      18, "terrain-villages-z18",
      19, "terrain-villages-z19",
      20, "terrain-villages-z20",
    ],
    "fill-opacity": 0.72,
  }, SETTLEMENT_HOUSING);
  addLine(mapInstance, "pack-villages-edge-blend", "landuse", {
    "line-color": "#d8c9a8",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 6, 18, 14],
    "line-blur": 1.8,
    "line-opacity": 0.2,
  }, SETTLEMENT_HOUSING);
  addFill(mapInstance, "pack-cities", "landuse", {
    "fill-pattern": [
      "step", ["zoom"], "terrain-cities",
      17, "terrain-cities-z17",
      18, "terrain-cities-z18",
      19, "terrain-cities-z19",
      20, "terrain-cities-z20",
    ],
    "fill-opacity": 0.72,
  }, SETTLEMENT_CORE);
  addLine(mapInstance, "pack-cities-edge-blend", "landuse", {
    "line-color": "#cfc09d",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 6, 18, 14],
    "line-blur": 1.8,
    "line-opacity": 0.18,
  }, SETTLEMENT_CORE);
  // Sandy rim between land and water before the water fill covers the seam.
  addLine(
    mapInstance,
    "pack-sand-coast",
    "water",
    {
      "line-pattern": "terrain-sand",
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        12, 0.25, 13, 0.5, 14, 1, 15, 2, 16, 4, 17, 8,
      ],
    },
    WATER_AREA,
  );
  // Water depth: muted slate-blue base, then texture for hand-drawn feel.
  addFill(mapInstance, "pack-water-depth", "water", {
    "fill-color": [
      "interpolate", ["linear"], ["zoom"],
      8, "#9fc0c4", 13, "#8fb6bc", 16, "#7eaab2",
    ],
    "fill-opacity": 0.35,
  }, WATER_AREA);
  addFill(
    mapInstance,
    "pack-water",
    "water",
    { "fill-pattern": "terrain-water", "fill-opacity": 0.72 },
    WATER_AREA,
  );
  // Delicate coastal ripples/ink line, fading outward.
  addLine(mapInstance, "pack-coast-ripple", "water", {
    "line-color": "#7ea7b3",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 14, 2, 18, 4],
    "line-blur": 1.2,
    "line-opacity": 0.22,
  }, WATER_AREA);
  addLine(mapInstance, "pack-water-edge", "water", {
    "line-color": "#6f98a5",
    "line-width": 0.8,
    "line-opacity": 0.5,
  }, WATER_AREA);
  // Rivers/streams: damp bank shadow, ink casing, warm slate fill, light center.
  addLine(mapInstance, "pack-waterway-bank", "water", {
    "line-color": "#8a7a5a",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 14, 4, 18, 10],
    "line-blur": 2.4,
    "line-opacity": 0.18,
  }, WATER_LINE);
  addLine(mapInstance, "pack-waterway-casing", "water", {
    "line-color": "#5f7f86",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 14, 2.4, 18, 6],
    "line-opacity": 0.55,
  }, WATER_LINE);
  addLine(
    mapInstance,
    "pack-waterway",
    "water",
    {
      "line-color": "#8fb5bd",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 14, 1.6, 18, 4.2],
      "line-opacity": 0.9,
    },
    WATER_LINE,
  );
  addLine(mapInstance, "pack-waterway-highlight", "water", {
    "line-color": "#c9dfe2",
    "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.2, 16, 0.8, 18, 1.4],
    "line-opacity": 0.45,
  }, WATER_LINE);

  addFill(mapInstance, "pack-buildings", "buildings", {
    "fill-color": "#dbcbaf",
    "fill-opacity": 0.8,
    "fill-outline-color": "#c8b592",
  });
  addLine(mapInstance, "pack-boundaries", "boundaries", {
    "line-color": "#b7a079",
    "line-width": 1,
    "line-opacity": 0.45,
    "line-dasharray": [3, 2],
  });
  // Roads: soft dark-brown blurred casing, sandy dirt center, subtle center wear.
  addLine(mapInstance, "pack-road-casing", "roads", {
    "line-color": "#7a6242",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.4, 14, 3.6, 18, 10],
    "line-blur": 1.1,
    "line-opacity": 0.35,
  });
  addLine(mapInstance, "pack-roads", "roads", {
    "line-color": "#e7d7ae",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.7, 14, 2.1, 18, 6.2],
    "line-opacity": 0.96,
  });
  addLine(mapInstance, "pack-road-wear", "roads", {
    "line-color": "#d8c38f",
    "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.2, 14, 0.7, 18, 2],
    "line-opacity": 0.35,
    "line-dasharray": [2, 3],
  });
  // Footpaths/trails: fine dark-sepia dashed ink.
  addLine(
    mapInstance,
    "pack-paths",
    "roads",
    {
      "line-color": "#7a6547",
      "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.5, 17, 1.4],
      "line-opacity": 0.7,
      "line-dasharray": [2, 2],
    },
    ["in", ["get", "kind"], ["literal", ["path", "track"]]],
  );
  // Small bridge hint where roads are tagged as bridges (harmless if absent).
  addLine(mapInstance, "pack-bridges", "roads", {
    "line-color": "#d8ccb2",
    "line-width": ["interpolate", ["linear"], ["zoom"], 12, 1.2, 16, 3.2, 18, 5],
    "line-opacity": 0.9,
  }, ["==", ["get", "is_bridge"], true]);
  addLabelLayers(mapInstance);
}

// Place names from the bundled pack, using the offline NotoSans glyphs.
function addLabelLayers(mapInstance) {
  const halo = {
    "text-halo-color": "#f5ecd6",
    "text-halo-width": 1.4,
    "text-halo-blur": 0.8,
  };
  mapInstance.addLayer({
    id: "pack-city-labels",
    type: "symbol",
    source: "basemap",
    "source-layer": "places",
    minzoom: 6,
    filter: ["in", ["get", "kind_detail"], ["literal", ["city", "town"]]],
    layout: {
      "text-field": placeName(),
      "text-font": ["NotoSans"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 6, 10, 12, 13, 16, 15],
      "text-letter-spacing": ["interpolate", ["linear"], ["zoom"], 6, 0.08, 12, 0.04, 16, 0.01],
      "text-max-width": 8,
      "text-allow-overlap": false,
      "text-padding": 4,
      "text-offset": [0, 1.4],
      "text-anchor": "top",
    },
    paint: { "text-color": "#3a3226", "text-opacity": ["interpolate", ["linear"], ["zoom"], 6, 0.85, 10, 0.95], ...halo },
  });
  mapInstance.addLayer({
    id: "pack-village-labels",
    type: "symbol",
    source: "basemap",
    "source-layer": "places",
    minzoom: 11,
    filter: [
      "in",
      ["get", "kind_detail"],
      ["literal", ["village", "hamlet", "suburb", "neighbourhood"]],
    ],
    layout: {
      "text-field": placeName(),
      "text-font": ["NotoSans"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 11, 9.5, 16, 12],
      "text-max-width": 7,
      "text-allow-overlap": false,
      "text-padding": 3,
      "text-offset": [0, 1.4],
      "text-anchor": "top",
    },
    paint: { "text-color": "#5a4f40", "text-opacity": 0.92, ...halo },
  });
}

const CAPSULE_HIT_PX = 24;

// Capsules are painted on the fog canvas, so hit-test them in screen space.
// Buildings use MapLibre's own icon hit test and win first: a capsule sitting
// on an outpost used to make the outpost impossible to tap.
function onMapClick(event) {
  if (!map) return;
  const nearestOf = (items) => {
    let nearest = null;
    let best = CAPSULE_HIT_PX;
    for (const item of items) {
      const p = map.project([item.lng, item.lat]);
      const distance = Math.hypot(p.x - event.point.x, p.y - event.point.y);
      if (distance <= best) {
        best = distance;
        nearest = item;
      }
    }
    return nearest;
  };
  // Buildings first: a capsule sitting at the same spot used to swallow the
  // tap, which made an outpost impossible to remove. Capsules still open on
  // any tap that is not on a building stamp.
  const building = stampRenderer?.hitTest(event.point, [
    "outpost",
    "tower",
    "castle",
  ]);
  if (building)
    return emit("building-click", {
      tier: building.kind,
      x: building.x,
      y: building.y,
    });
  const capsule = nearestOf(props.capsules);
  if (capsule) return emit("capsule-click", capsule);
}

// Territory is the land claimed by a building. Drawn below discovery dots so
// the site marker and its label stay readable on top of the green fill.
function syncTerritory(mapInstance) {
  const features = props.buildings
    .filter((b) => BUILDING_TIERS[b.tier])
    .map((b) => ({
      type: "Feature",
      properties: { tier: b.tier },
      geometry: {
        type: "Polygon",
        coordinates: [
          territoryRing(b.lng, b.lat, BUILDING_TIERS[b.tier].radiusM),
        ],
      },
    }));
  const data = { type: "FeatureCollection", features };
  const source = mapInstance.getSource("territory");
  if (source) {
    source.setData(data);
    return;
  }
  mapInstance.addSource("territory", { type: "geojson", data });
  mapInstance.addLayer({
    id: "territory-fill",
    type: "fill",
    source: "territory",
    paint: { "fill-color": "#4e8a5a", "fill-opacity": 0.12 },
  });
  mapInstance.addLayer({
    id: "territory-line",
    type: "line",
    source: "territory",
    paint: {
      "line-color": "#4e8a5a",
      "line-opacity": 0.45,
      "line-width": 1.2,
    },
  });
}

// Discovered landmarks (procedural "game" finds) keep their MapLibre label
// layer; the icons themselves are painted on the stamp canvas.
function syncDiscoveries(mapInstance) {
  const data = {
    type: "FeatureCollection",
    features: props.discoveries.map((item) => {
      const { lng, lat } = cellCenterLatLng(item.x, item.y);
      return {
        type: "Feature",
        properties: {
          kind: item.kind,
          // The basemap already prints a real settlement's name; another label
          // from the discovery dot would duplicate it.
          label:
            item.kind === "settlement"
              ? ""
              : item.name || t(`landmark.${item.kind}`),
        },
        geometry: { type: "Point", coordinates: [lng, lat] },
      };
    }),
  };
  const source = mapInstance.getSource("discoveries");
  if (source) {
    source.setData(data);
    return;
  }
  mapInstance.addSource("discoveries", { type: "geojson", data });
  mapInstance.addLayer({
    id: "discovery-label",
    type: "symbol",
    source: "discoveries",
    minzoom: 13,
    layout: {
      "text-field": ["get", "label"],
      "text-font": ["NotoSans"],
      "text-size": 11,
      "text-max-width": 7,
      "text-allow-overlap": false,
      "text-offset": [0, 1.1],
      "text-anchor": "top",
    },
    paint: {
      "text-color": "#3a3226",
      "text-halo-color": "#f7f3e8",
      "text-halo-width": 1.4,
      "text-halo-blur": 0.4,
    },
  });
}

const SETTLEMENT_KINDS = new Set([
  "village",
  "hamlet",
  "suburb",
  "neighbourhood",
  "town",
  "city",
]);

function settlementSprite(kind) {
  // Only major cities get the large walled stamp; towns/villages stay distinct.
  return kind === "city" ? "city_walled" : "village_stream";
}

// Pack place names are stamped as settlements; the MapLibre label still prints
// the real name. Queried from loaded tiles, so stamps accumulate as the player
// travels instead of only covering the current viewport.
function collectSettlements(mapInstance) {
  const sourceLayer = packSchema === "openmaptiles" ? "place" : "places";
  let features = [];
  try {
    features = mapInstance.querySourceFeatures("basemap", { sourceLayer });
  } catch {
    return;
  }
  for (const feature of features) {
    const kind =
      feature.properties?.kind_detail ??
      feature.properties?.class ??
      feature.properties?.type;
    if (!SETTLEMENT_KINDS.has(kind)) continue;
    const geometry = feature.geometry;
    if (geometry?.type !== "Point") continue;
    const [lng, lat] = geometry.coordinates;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    const key = `${lng.toFixed(5)},${lat.toFixed(5)}`;
    if (settlementKeys.has(key)) continue;
    settlementKeys.add(key);
    const sprite = settlementSprite(kind);
    // Avoid stamp clutter: skip minor places that sit too close to an existing one.
    const minGap = sprite === "city_walled" ? 1200 : 700;
    if (settlementStamps.some((s) => haversineMeters({ lng, lat }, s) < minGap)) continue;
    settlementStamps.push({
      lng,
      lat,
      sprite,
      basePx: stampBasePx(sprite),
      // A name prints from z6 (cities) or z11 (villages); the world-scaled
      // sprite would be a dot by then, so keep it large enough to read. The
      // same zooms gate the stamp: no image floats on an unnamed place.
      minPx: sprite === "city_walled" ? 52 : 40,
      minZoom: sprite === "city_walled" ? 8 : 12,
      kind: "settlement",
    });
    if (settlementStamps.length >= 500) break;
  }
}

function nearSettlement(lng, lat) {
  return settlementStamps.some(
    (stamp) => haversineMeters({ lng, lat }, stamp) < 250,
  );
}

// MapLibre decides which place names actually print (zoom plus collision).
// Only the settlements whose name is on screen get an image, so a place never
// shows a picture without its label.
function printedPlaceKeys() {
  if (!map || !map.isStyleLoaded()) return null;
  const keys = new Set();
  try {
    for (const feature of map.queryRenderedFeatures({ layers: LABEL_LAYERS })) {
      const [lng, lat] = feature.geometry?.coordinates ?? [];
      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        keys.add(`${lng.toFixed(5)},${lat.toFixed(5)}`);
      }
    }
  } catch {
    return null;
  }
  return keys;
}

function collectWaterFeatures(mapInstance) {
  const layers =
    packSchema === "openmaptiles" ? ["water", "waterway"] : ["water"];
  const lines = [];
  const polygons = [];
  for (const sourceLayer of layers) {
    let features = [];
    try {
      features = mapInstance.querySourceFeatures("basemap", { sourceLayer });
    } catch {
      continue;
    }
    for (const feature of features) {
      const g = feature.geometry;
      if (!g) continue;
      if (g.type === "LineString") lines.push(g.coordinates);
      else if (g.type === "MultiLineString") lines.push(...g.coordinates);
      else if (g.type === "Polygon") polygons.push(g.coordinates);
      else if (g.type === "MultiPolygon") polygons.push(...g.coordinates);
    }
  }
  return { lines, polygons };
}

function collectBridges(mapInstance) {
  if (!mapInstance || (mapInstance.getZoom?.() ?? 0) < 13) return;
  const sourceLayer = packSchema === "openmaptiles" ? "transportation" : "roads";
  let features = [];
  try {
    features = mapInstance.querySourceFeatures("basemap", { sourceLayer });
  } catch {
    return;
  }
  let water = null;
  for (const feature of features) {
    const p = feature.properties || {};
    if (p.is_bridge !== true && p.bridge !== true && p.bridge !== "yes") continue;
    const g = feature.geometry;
    if (!g || (g.type !== "LineString" && g.type !== "MultiLineString")) continue;
    const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
    for (const coords of lines) {
      if (!coords || coords.length < 2) continue;
      if (!water) water = collectWaterFeatures(mapInstance);
      // Bridge tags include overpasses; only roads crossing water get a stamp,
      // and the stamp sits at the water crossing rather than the line midpoint.
      const crossing = findBridgeCrossing(coords, water.lines, water.polygons);
      if (!crossing) continue;
      const { lng, lat, rotation } = crossing;
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
      const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
      if (bridgeKeys.has(key)) continue;
      // Dedupe nearby crossings (~40m) because tiles clip long bridges into pieces.
      if (bridgeStamps.some((s) => haversineMeters({ lng, lat }, s) < 40)) continue;
      bridgeKeys.add(key);
      bridgeStamps.push({
        lng,
        lat,
        sprite: "cb62cf5b-5cf4-54e1-9d94-7af55a826971",
        basePx: stampBasePx("cb62cf5b-5cf4-54e1-9d94-7af55a826971"),
        minZoom: 13,
        minPx: 10,
        maxPx: 120,
        rotation,
        anchorX: 0.5,
        anchorY: 0.5,
        noShadow: true,
        kind: "bridge",
      });
      if (bridgeStamps.length >= 400) return;
    }
  }
}

// Deterministic edge+interior stamps break hard forest borders and fill woods.
function edgeStamps() {
  if (!map || !map.isStyleLoaded() || (map.getZoom() ?? 0) < 13) return [];
  let features = [];
  try {
    features = map.queryRenderedFeatures({ layers: ["pack-forest-canopy"] });
  } catch {
    return [];
  }
  const out = [];
  const seen = new Set();
  const push = (lng, lat, sprite, basePx, minPx) => {
    const key = `${lng.toFixed(4)},${lat.toFixed(4)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const r = Math.abs(Math.sin(lng * 127.1 + lat * 311.7));
    out.push({ lng, lat, sprite, basePx, minPx, kind: "edge-tree", flip: r > 0.72, seed: r });
  };
  for (const f of features) {
    const g = f.geometry;
    if (!g || (g.type !== "Polygon" && g.type !== "MultiPolygon")) continue;
    const rings = g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
    for (const ring of rings) {
      if (!ring || ring.length < 6) continue;
      // Ring centroid as a cheap "inward" target (no point-in-polygon needed).
      let cx = 0, cy = 0;
      for (const p of ring) { cx += p[0]; cy += p[1]; }
      cx /= ring.length; cy /= ring.length;
      const step = Math.max(1, Math.floor(ring.length / 22));
      for (let i = 0; i < ring.length; i += step) {
        const p = ring[i];
        if (!p) continue;
        const lng = p[0], lat = p[1];
        const r = Math.abs(Math.sin(lng * 127.1 + lat * 311.7));
        if (r < 0.35) continue; // falloff near perimeter
        const r2 = Math.abs(Math.sin(lng * 269.5 + lat * 183.3));
        const sprite = r2 > 0.66 ? "trees_cluster_2" : r2 > 0.33 ? "trees_cluster_1" : "tree_single";
        // Edge stamp slightly overlapping the perimeter.
        push(lng, lat, sprite, sprite === "tree_single" ? 22 : 30, 10);
        // Interior stamp biased inward for denser woodland fill.
        if (r > 0.58) {
          const t = 0.18 + (r - 0.58) * 0.25;
          push(lng + (cx - lng) * t, lat + (cy - lat) * t, r2 > 0.5 ? "trees_cluster_1" : "tree_single", 26, 10);
        }
        if (out.length >= 500) return out;
      }
    }
  }
  return out;
}

// Every stamp the canvas draws: buildings, finds and pack settlements.
function buildStamps() {
  const stamps = [];
  for (const building of props.buildings) {
    if (!BUILDING_TIERS[building.tier]) continue;
    const sprite = buildingStamp(building.tier);
    stamps.push({
      lng: building.lng,
      lat: building.lat,
      sprite,
      basePx: stampBasePx(sprite),
      kind: building.tier,
      x: building.x,
      y: building.y,
    });
  }
  for (const item of props.discoveries) {
    const { lng, lat } = cellCenterLatLng(item.x, item.y);
    // A pack settlement already gets its own stamp; a discovery dot on top of
    // it would draw the same village twice.
    if (item.kind === "settlement" && nearSettlement(lng, lat)) continue;
    const sprite = discoveryStamp(item.kind);
    // Woods have no stamp art any more: the tinted landuse fill shows them.
    if (!sprite) continue;
    stamps.push({
      lng,
      lat,
      sprite,
      basePx: stampBasePx(sprite),
      minPx: 18,
      kind: "discovery",
    });
  }
  // A settlement image waits for its printed label; the zoom gate stays as the
  // fallback while the style is still loading.
  const printed = printedPlaceKeys();
  const zoom = map?.getZoom() ?? 0;
  const base = stamps.concat(
    settlementStamps.filter(
      (stamp) =>
        stamp.minZoom != null &&
        zoom >= stamp.minZoom &&
        (printed == null ||
          printed.has(`${stamp.lng.toFixed(5)},${stamp.lat.toFixed(5)}`)),
    ),
  );
  const bridges = (map?.getZoom() ?? 0) >= 13 ? bridgeStamps : [];
  return base.concat(edgeStamps(), bridges);
}

// Mission halo is a DOM element: pulsing it inside the fog canvas forced a
// full fog repaint every frame, which made wide zooms stutter.
function placePulse() {
  if (!map || !pulse.value || !props.mission) return;
  const point = map.project([props.mission.lng, props.mission.lat]);
  pulse.value.style.transform = `translate(${point.x}px, ${point.y}px)`;
}

async function rebuildStamps() {
  if (!stampRenderer || !map) return;
  const run = (stampRun += 1);
  const stamps = buildStamps();
  // A newer rebuild started while tiles were loading; its result wins.
  if (run !== stampRun) return;
  stampRenderer.setStamps(stamps);
}

// Time-of-day phase and sun-driven contact shadows update on idle, not per frame.
function updateAmbient() {
  const now = new Date();
  const hour = now.getHours() + now.getMinutes() / 60;
  todPhase.value =
    props.timeOfDay && AMBIENT_STYLES[props.timeOfDay]
      ? props.timeOfDay
      : ambientPhase(hour);
  ambientRenderer?.setPhase(todPhase.value);
  ambientRenderer?.setWeather(props.weather);
  stampRenderer?.setShadow(sunShadow(hour));
}

// OpenMapTiles schema, restyled to the same warm parchment palette as the
// bundled pack instead of the old night colours.
function addOpenMapTilesLayers(mapInstance) {
  addFill(mapInstance, "pack-landcover", "landcover", {
    "fill-color": [
      "match",
      ["get", "class"],
      ["wood", "forest"],
      "#b6cf9a",
      ["grass", "meadow"],
      "#c3d8a6",
      ["crop", "farmland"],
      "#ddd398",
      ["sand"],
      "#e6d6a2",
      ["ice"],
      "#dfe8e8",
      "#e2dcc7",
    ],
    "fill-opacity": 0.6,
  });
  addFill(mapInstance, "pack-landuse", "landuse", {
    "fill-color": [
      "match",
      ["get", "class"],
      ["residential", "commercial", "industrial", "retail"],
      "#e1d6be",
      ["cemetery"],
      "#d5d8c0",
      "#e5ddc9",
    ],
    "fill-opacity": 0.6,
  });
  addFill(
    mapInstance,
    "pack-forest-canopy",
    "landcover",
    {
      "fill-pattern": "terrain-forest",
      "fill-opacity": CANOPY_OPACITY,
    },
    ["in", ["get", "class"], ["literal", ["wood", "forest", "scrub"]]],
  );
  addFill(mapInstance, "pack-villages", "landuse", {
    "fill-pattern": [
      "step", ["zoom"], "terrain-villages",
      17, "terrain-villages-z17",
      18, "terrain-villages-z18",
      19, "terrain-villages-z19",
      20, "terrain-villages-z20",
    ],
    "fill-opacity": 0.72,
  }, ["==", ["get", "class"], "residential"]);
  addFill(mapInstance, "pack-cities", "landuse", {
    "fill-pattern": [
      "step", ["zoom"], "terrain-cities",
      17, "terrain-cities-z17",
      18, "terrain-cities-z18",
      19, "terrain-cities-z19",
      20, "terrain-cities-z20",
    ],
    "fill-opacity": 0.72,
  }, ["in", ["get", "class"], ["literal", ["commercial", "industrial", "retail", "railway"]]]);
  addFill(mapInstance, "pack-park", "park", {
    "fill-color": "#b6cf9a",
    "fill-opacity": 0.6,
  });
  addLine(
    mapInstance,
    "pack-sand-coast",
    "water",
    {
      "line-pattern": "terrain-sand",
      "line-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        12,
        0.25,
        13,
        0.5,
        14,
        1,
        15,
        2,
        16,
        4,
        17,
        8,
      ],
    },
    WATER_AREA,
  );
  addFill(
    mapInstance,
    "pack-water",
    "water",
    {
      "fill-pattern": "terrain-water",
      "fill-opacity": 0.92,
    },
    WATER_AREA,
  );
  addLine(mapInstance, "pack-waterway", "waterway", {
    "line-pattern": "terrain-water",
    "line-width": [
      "interpolate",
      ["linear"],
      ["zoom"],
      12,
      0.375,
      13,
      0.75,
      14,
      1.5,
      15,
      3,
      16,
      6,
    ],
    "line-opacity": 0.9,
  });
  addFill(mapInstance, "pack-building", "building", {
    "fill-color": "#dbcbaf",
    "fill-opacity": 0.85,
    "fill-outline-color": "#c8b592",
  });
  addLine(mapInstance, "pack-road-casing", "transportation", {
    "line-color": "#cdbb95",
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.2, 14, 3, 18, 9],
  });
  addLine(mapInstance, "pack-roads", "transportation", {
    "line-pattern": "terrain-road",
    ...ROAD_WIDTH,
  });
}

// Terrain relief: one georeferenced hillshade baked offline by
// scripts/build-hillshade.py. A single raster keeps the real landforms under
// the map's water, roads and labels, with no per-frame or per-view work.
async function addReliefLayer(mapInstance, beforeId) {
  if (mapInstance.getLayer("relief")) return;
  let bounds;
  try {
    bounds = await (await fetch("/maps/relief.json")).json();
  } catch (error) {
    console.warn("Relief bounds unavailable", error);
    return;
  }
  mapInstance.addSource("relief", {
    type: "image",
    url: "/maps/relief.webp",
    coordinates: [
      [bounds.west, bounds.north],
      [bounds.east, bounds.north],
      [bounds.east, bounds.south],
      [bounds.west, bounds.south],
    ],
  });
  mapInstance.addLayer(
    {
      id: "relief",
      type: "raster",
      source: "relief",
      paint: { "raster-opacity": 0.85, "raster-fade-duration": 0 },
    },
    beforeId,
  );
}

// Best-effort styling for the two common offline vector schemas. Raster packs
// (e.g. a satellite import) still render as a single layer.
async function addPackLayers(mapInstance, header, url, metadata) {
  if (header.tileType === 1) {
    const sourceLayers = new Set(
      (metadata?.vector_layers ?? []).map((layer) => layer.id),
    );
    // A `url` source takes its maxzoom from the pack's own tileJSON, silently
    // ignoring the min() below and rendering the stripped top zoom level. A
    // tile template keeps our maxzoom, so MapLibre splits those tiles instead.
    mapInstance.addSource("basemap", {
      type: "vector",
      tiles: [`${url}/{z}/{x}/{y}`],
      minzoom: header.minZoom,
      maxzoom: Math.min(header.maxZoom, MAX_PACK_ZOOM),
      attribution: "© OpenStreetMap contributors",
    });
    await addTerrainImages(mapInstance);
    const protomaps = sourceLayers.has("earth") || sourceLayers.has("roads");
    if (protomaps) addProtomapsLayers(mapInstance);
    else addOpenMapTilesLayers(mapInstance);
    // Over the land fills, under the first water layer, so coastlines stay crisp.
    await addReliefLayer(mapInstance, "pack-sand-coast");
    return protomaps ? "protomaps" : "openmaptiles";
  } else {
    mapInstance.addSource("basemap", {
      type: "raster",
      url,
      tileSize: 256,
      minzoom: header.minZoom,
      maxzoom: header.maxZoom,
      attribution: "© OpenStreetMap contributors",
    });
    mapInstance.addLayer({
      id: "pack-raster",
      type: "raster",
      source: "basemap",
      paint: { "raster-opacity": 0.92 },
    });
    await addReliefLayer(mapInstance);
    return "raster";
  }
}

async function loadMapPack(mapInstance) {
  const { getMapPack } = useMapPack();
  const pack = await getMapPack();
  if (!pack) return false;

  const { PMTiles, Protocol, FileSource } = await import("pmtiles");
  if (!pmtilesProtocol) {
    pmtilesProtocol = new Protocol();
    const maplibregl = (await import("maplibre-gl")).default;
    maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);
  }

  // Wrapping the archive lets MapLibre resolve the same instance by key.
  const source = pack.file
    ? new FileSource(pack.file)
    : pack.nativePath
      ? new NativeFileSource(pack.nativePath)
      : pack.url;
  const archive = new PMTiles(source);
  const header = await archive.getHeader();
  packArchive = archive;
  packHeader = header;
  const metadata = await archive.getMetadata().catch(() => null);
  pmtilesProtocol.add(archive);
  const schema = await addPackLayers(
    mapInstance,
    header,
    `pmtiles://${archive.source.getKey()}`,
    metadata,
  );
  packSchema = schema ?? "protomaps";
  emit("pack", {
    installed: true,
    bytes: pack.size,
    minZoom: header.minZoom,
    maxZoom: header.maxZoom,
  });
  return true;
}

onMounted(async () => {
  const maplibregl = (await import("maplibre-gl")).default;
  // Must be loaded before the map parses any tile: while the plugin is
  // deferred, MapLibre builds symbol buckets with no text at all.
  if (maplibregl.getRTLTextPluginStatus() === "unavailable") {
    try {
      await maplibregl.setRTLTextPlugin("/rtl-text.js", false);
    } catch (error) {
      console.warn("RTL text plugin failed to load", error);
    }
  }
  map = new maplibregl.Map({
    container: container.value,
    style: {
      version: 8,
      glyphs: "/glyphs/{fontstack}/{range}.pbf",
      sources: {},
      layers: [
        {
          id: "bg",
          type: "background",
          paint: { "background-color": "#ece5d3" },
        },
      ],
    },
    center: center(),
    zoom: props.player ? 17 : 16,
    minZoom: 3,
    maxZoom: 20,
    pitch: 0,
    bearing: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: false,
    // Without this, tiles past the pack's max zoom stay overscaled and
    // MapLibre draws no symbols on them (labels vanish at high zoom).
    experimentalZoomLevelsToOverscale: 0,
  });

  // Fog chunks are blitted as screen-space rectangles, which only line up with
  // the map while bearing stays 0. The map is designed north-up (like
  // dragRotate: false), so drop the two-finger twist gesture.
  map.touchZoomRotate.disableRotation();

  map.on("dragstart", () => {
    if (!autoFollow) return;
    autoFollow = false;
    emit("update:follow", false);
  });

  map.on("load", async () => {
    const image = parchmentPattern();
    map.addImage("parchment", image, { pixelRatio: 1 });
    map.setPaintProperty("bg", "background-pattern", "parchment");

    try {
      await loadMapPack(map);
    } catch (error) {
      console.warn("Map pack failed to load; using parchment map", error);
      emit("pack", { installed: false, error: true });
    }

    syncTerritory(map);
    syncDiscoveries(map);
    for (const id of [
      "territory-fill",
      "territory-line",
      "discovery-label",
    ]) {
      if (map.getLayer(id)) map.moveLayer(id);
    }

    renderer = new FogRenderer(fog.value, map);
    stampRenderer = new StampRenderer(stamps.value, map);
    ambientRenderer = new AmbientRenderer(ambient.value, map, {
      getStamps: () => stampRenderer?.stamps ?? [],
      getPlayer: () => props.player,
    });
    updateAmbient();
    rememberCells(props.cells);
    renderer.syncCells(props.cells);
    renderer.setPlayer(props.player);
    renderer.setHeading(props.heading);
    placePulse();
    renderer.setCapsules(props.capsules, t("capsules.mapLabel"));
    scanDiscoveries();
    collectSettlements(map);
    collectBridges(map);
    void rebuildStamps();
    void backfillDiscoveries();
    map.on("moveend", () => {
      scanDiscoveries();
      collectSettlements(map);
      collectBridges(map);
      void rebuildStamps();
    });
    map.on("click", onMapClick);
    map.on("move", placePulse);
    map.on("resize", placePulse);
    // The first scan runs before the pack's tiles finish rendering, so repeat
    // it once the map goes idle (and after every pan that loads new tiles).
    map.on("idle", () => {
      scanDiscoveries();
      collectSettlements(map);
      collectBridges(map);
      updateAmbient();
      void rebuildStamps();
    });
    // Resuming an active expedition: the player prop can arrive before the
    // pack finishes loading, so the initial centering happens here.
    if (props.player && firstFix) {
      firstFix = false;
      map.easeTo({
        center: [props.player.lng, props.player.lat],
        zoom: 17,
        duration: 0,
      });
    }
    emit("ready", true);
  });
});

function rememberCells(cells) {
  for (const c of cells) seenCells.add(`${c.x}:${c.y}`);
}

const BACKFILL_KEY = "realm.backfill.v1";

// One-time scan of the already-explored area. Walking history was explored
// before landmarks were detected, so backfill reads those tiles directly.
async function backfillDiscoveries() {
  if (backfillDone || !packArchive || !packHeader) return;
  if (!props.cells?.length) return;
  if (localStorage.getItem(BACKFILL_KEY) === "1") return;
  backfillDone = true;
  try {
    const { VectorTile } = await import("@mapbox/vector-tile");
    const { default: Protobuf } = await import("pbf");
    const explored = new Set(props.cells.map((c) => `${c.x}:${c.y}`));
    const z = Math.max(0, Math.min(15, packHeader.maxZoom ?? 15));
    const n = 2 ** z;
    const tileOf = (lng, lat) => {
      const r = (lat * Math.PI) / 180;
      return {
        x: Math.floor(((lng + 180) / 360) * n),
        y: Math.floor(
          ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n,
        ),
      };
    };

    // Sample explored cells (one per tile-sized area) to bound work.
    const wanted = new Map();
    for (const cell of props.cells) {
      const { lat, lng } = cellCenterLatLng(cell.x, cell.y);
      const t = tileOf(lng, lat);
      const key = `${t.x}:${t.y}`;
      if (!wanted.has(key)) wanted.set(key, t);
    }
    const tiles = [...wanted.values()].slice(0, 800);
    const layerNames = ["pois", "landuse", "landcover", "water", "places"];
    const found = [];

    for (const t of tiles) {
      const tile = await packArchive.getZxy(z, t.x, t.y).catch(() => null);
      if (!tile) continue;
      const vt = new VectorTile(new Protobuf(tile.data));
      for (const layerName of layerNames) {
        const layer = vt.layers[layerName];
        if (!layer) continue;
        for (let i = 0; i < layer.length; i += 1) {
          const f = layer.feature(i);
          const mapped = discoveryForPoi(f);
          if (!mapped) continue;
          const geo = f.toGeoJSON(t.x, t.y, z).geometry;
          const coords = sampleFeatureCoords(geo, 24);
          let anchor = null;
          for (const c of coords) {
            const cell = lngLatToCell(c[0], c[1]);
            if (isNearExploredCell(cell.x, cell.y, explored)) {
              anchor = { x: cell.x, y: cell.y };
              break;
            }
          }
          if (!anchor) continue;
          if (mapped.name) {
            const key = `${mapped.kind}|${mapped.name}`;
            if (namedFinds.has(key)) continue;
            namedFinds.add(key);
          } else {
            const point = cellCenterLatLng(anchor.x, anchor.y);
            const seen = genericFinds.some(
              (g) =>
                g.kind === mapped.kind &&
                haversineMeters(g, point) < GENERIC_DEDUPE_M,
            );
            if (seen) continue;
            genericFinds.push({ kind: mapped.kind, ...point });
          }
          found.push({
            x: anchor.x,
            y: anchor.y,
            ...mapped,
            foundAt: Math.floor(Date.now() / 1000),
          });
        }
      }
      if (found.length >= 300) break;
    }
    if (found.length) emit("discover", found);
    localStorage.setItem(BACKFILL_KEY, "1");
  } catch (error) {
    console.warn("Discovery backfill failed", error);
  }
}

function scanDiscoveries() {
  if (!map || !props.player || !map.isStyleLoaded()) return;
  const layers = DISCOVERY_LAYERS.filter((id) => map.getLayer(id));
  if (!layers.length) return;

  const player = props.player;
  const point = map.project([player.lng, player.lat]);
  const canvas = map.getContainer();
  const metersPerPixel =
    (156543.03392 * Math.cos((player.lat * Math.PI) / 180)) / 2 ** map.getZoom();
  const pad = Math.ceil(DISCOVERY_RADIUS_M / metersPerPixel);
  if (
    point.x + pad < 0 ||
    point.y + pad < 0 ||
    point.x - pad > canvas.clientWidth ||
    point.y - pad > canvas.clientHeight
  ) {
    return;
  }
  const box = [
    [Math.max(0, point.x - pad), Math.max(0, point.y - pad)],
    [
      Math.min(canvas.clientWidth, point.x + pad),
      Math.min(canvas.clientHeight, point.y + pad),
    ],
  ];

  const features = [
    // POIs have no visible layer, so read them straight from the loaded tiles.
    ...map.querySourceFeatures("basemap", { sourceLayer: "pois" }),
    ...map.queryRenderedFeatures(box, { layers }),
  ];
  const found = collectDiscoveries({
    player,
    features,
    namedFinds,
    genericFinds,
  });
  if (found.length) emit("discover", found);
}

function addCells(cells) {
  renderer?.syncCells(cells);
  rememberCells(cells);
  scanDiscoveries();
}

watch(
  () => props.cells,
  (cells) => {
    renderer?.syncCells(cells);
    rememberCells(cells);
    scanDiscoveries();
    void backfillDiscoveries();
  },
  { deep: false },
);

watch(
  () => props.mission,
  () => {
    void nextTick(placePulse);
  },
  { deep: false },
);

watch(
  () => props.player,
  (point) => {
    if (!renderer || !point) return;
    renderer.setPlayer(point);
    if (firstFix) {
      firstFix = false;
      map?.easeTo({ center: [point.lng, point.lat], zoom: 17, duration: 800 });
    } else if (autoFollow) {
      map?.easeTo({ center: [point.lng, point.lat], duration: 600 });
    }
  },
);

watch(
  () => props.follow,
  (value) => {
    autoFollow = value;
  },
);

watch(() => [props.timeOfDay, props.weather], updateAmbient);

watch(
  () => props.discoveries,
  (items) => {
    items.forEach(rememberDiscovery);
    if (map?.isStyleLoaded()) {
      syncDiscoveries(map);
      void rebuildStamps();
    }
  },
  { deep: false, immediate: true },
);

watch(
  () => props.buildings,
  () => {
    if (map?.isStyleLoaded()) {
      syncTerritory(map);
      void rebuildStamps();
    }
  },
  { deep: false },
);

watch(
  () => props.capsules,
  () => {
    renderer?.setCapsules(props.capsules, t("capsules.mapLabel"));
  },
  { deep: false },
);

watch(
  () => props.heading,
  (value) => {
    renderer?.setHeading(value);
  },
);

watch(locale, () => {
  for (const id of LABEL_LAYERS) {
    if (map?.getLayer(id)) {
      map.setLayoutProperty(id, "text-field", placeName());
    }
  }
  if (map?.getSource("discoveries")) syncDiscoveries(map);
  if (map?.isStyleLoaded()) syncTerritory(map);
  renderer?.setCapsules(props.capsules, t("capsules.mapLabel"));
});

function pickMissionTarget(player, maxDistance = 1200) {
  if (!map || !player) return null;
  const candidates = [];
  const collect = (features) => {
    for (const f of features ?? []) {
      const g = f.geometry;
      if (!g) continue;
      const coords =
        g.type === "Point"
          ? [g.coordinates]
          : g.type === "LineString"
            ? g.coordinates.filter((_, i) => i % 5 === 0)
            : g.type === "MultiLineString"
              ? g.coordinates.flat().filter((_, i) => i % 8 === 0)
              : [];
      for (const c of coords) {
        const [lng, lat] = c;
        if (lng == null || lat == null) continue;
        const d = haversineMeters(player, { lat, lng });
        if (d < 300 || d > maxDistance) continue;
        const cell = lngLatToCell(lng, lat);
        if (seenCells.has(`${cell.x}:${cell.y}`)) continue;
        candidates.push({ lat, lng, d });
      }
    }
  };
  // shortcut: candidates snap to roads/POIs but don't exclude military or
  // private land; add a landuse=military exclusion if the pack ever covers a
  // dense city.
  try {
    collect(map.querySourceFeatures("basemap", { sourceLayer: "roads" }));
    collect(map.querySourceFeatures("basemap", { sourceLayer: "pois" }));
  } catch {
    // source may not be ready
  }
  // Prefer mid-range candidates for walkability.
  candidates.sort((a, b) => Math.abs(a.d - 700) - Math.abs(b.d - 700));
  const pick = candidates[0];
  if (pick) return { lat: pick.lat, lng: pick.lng };

  // Fallback: random unexplored point.
  for (let i = 0; i < 30; i += 1) {
    const bearing = Math.random() * Math.PI * 2;
    const dist = 350 + Math.random() * 750;
    const lat = player.lat + (dist * Math.cos(bearing)) / 111320;
    const lng =
      player.lng +
      (dist * Math.sin(bearing)) /
        (111320 * Math.cos((player.lat * Math.PI) / 180));
    const cell = lngLatToCell(lng, lat);
    if (!seenCells.has(`${cell.x}:${cell.y}`)) return { lat, lng };
  }
  return null;
}

function projectLngLat(lng, lat) {
  if (!map) return null;
  const p = map.project([lng, lat]);
  return { x: p.x, y: p.y };
}

defineExpose({ addCells, pickMissionTarget, projectLngLat });

onBeforeUnmount(() => {
  renderer?.destroy();
  renderer = null;
  stampRenderer?.destroy();
  stampRenderer = null;
  ambientRenderer?.destroy();
  ambientRenderer = null;
  map?.off("click", onMapClick);
  map?.remove();
  map = null;
});
</script>

<style scoped lang="scss">
.realm-map {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #2b241b;
}

.map-canvas {
  position: absolute;
  inset: 0;
}

.stamp-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 2;
}

.ambient-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 1;
}

.fog-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 3;
}

.tod-grade {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 4;
}

.paper-grain {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  opacity: 0.05;
  background-image:
    repeating-linear-gradient(0deg, rgba(90, 70, 40, 0.08) 0, rgba(90, 70, 40, 0.08) 1px, transparent 1px, transparent 3px),
    repeating-linear-gradient(90deg, rgba(90, 70, 40, 0.05) 0, rgba(90, 70, 40, 0.05) 1px, transparent 1px, transparent 4px);
  mix-blend-mode: multiply;
}

.paper-vignette {
  position: absolute;
  inset: 0;
  z-index: 5;
  pointer-events: none;
  background: radial-gradient(ellipse at center, rgba(0, 0, 0, 0) 55%, rgba(74, 56, 32, 0.18) 100%);
}

/* Mission beacon above the fog. A CSS halo replaces the old per-frame canvas
   pulse, which repainted the entire fog layer 60 times a second. */
.mission-pulse {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 6;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  border-radius: 50%;
  background: #d9772b;
  border: 2px solid #fff7e8;
  pointer-events: none;
}

.mission-pulse::after {
  content: "";
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  background: rgba(201, 122, 42, 0.18);
}

.recenter {
  position: absolute;
  z-index: 6;
  inset-inline-end: calc(14px + var(--app-safe-area-end, 0px));
  bottom: calc(18px + var(--app-safe-area-bottom, 0px));
  width: 48px;
  height: 48px;
  border-radius: 14px;
  border: 1px solid var(--border-color);
  background: color-mix(in srgb, var(--bg-surface) 90%, transparent);
  color: var(--primary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
  backdrop-filter: blur(6px);

  &:active {
    transform: scale(0.94);
  }
}
</style>
