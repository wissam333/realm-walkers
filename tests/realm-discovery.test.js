import { describe, expect, it } from "vitest";
import {
  collectDiscoveries,
  isNearExploredCell,
  sampleFeatureCoords,
} from "../app/lib/realm/discovery.js";
import { lngLatToCell } from "../app/lib/realm/grid.js";

const player = { lng: 36.0912, lat: 34.8473 };
const state = () => ({ namedFinds: new Set(), genericFinds: [] });
const point = (properties, latOffset = 0) => ({
  properties,
  geometry: { type: "Point", coordinates: [player.lng, player.lat + latOffset] },
});

describe("collectDiscoveries", () => {
  it("finds a named park once as a generic grove", () => {
    const s = state();
    const features = [
      point({ kind: "park", name: "حديقة الباسل" }, 0.0005),
    ];
    const found = collectDiscoveries({ player, features, ...s });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "grove", name: null });
    expect(collectDiscoveries({ player, features, ...s })).toHaveLength(0);
  });

  it("ignores points beyond the radius and non-discoverable POIs", () => {
    const s = state();
    const features = [
      point({ kind: "park", name: "بعيد" }, 0.005),
      point({ kind: "restaurant", name: "مطعم" }, 0.0002),
    ];
    expect(collectDiscoveries({ player, features, ...s })).toHaveLength(0);
  });

  it("finds unnamed woods once per kind within 500 m", () => {
    const s = state();
    const wood = {
      properties: { kind: "wood" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [player.lng, player.lat],
            [player.lng + 0.001, player.lat],
            [player.lng, player.lat + 0.001],
            [player.lng, player.lat],
          ],
        ],
      },
    };
    const first = collectDiscoveries({ player, features: [wood], ...s });
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ kind: "grove", name: null });

    expect(collectDiscoveries({ player, features: [wood], ...s })).toHaveLength(
      0,
    );

    const farPlayer = { lng: player.lng, lat: player.lat + 0.0055 };
    const later = collectDiscoveries({
      player: farPlayer,
      features: [wood],
      ...s,
    });
    expect(later).toHaveLength(1);
  });
});

describe("discovery backfill helpers", () => {
  it("samples polygon rings, including holes, within the cap", () => {
    const poly = {
      type: "Polygon",
      coordinates: Array.from({ length: 200 }, () => [0, 0]),
    };
    expect(sampleFeatureCoords(poly, 40)).toHaveLength(40);
    expect(sampleFeatureCoords({ type: "Point", coordinates: [1, 2] })).toEqual(
      [[1, 2]],
    );
    expect(sampleFeatureCoords(null)).toEqual([]);
  });

  it("matches explored cells with a small neighbourhood", () => {
    const cell = lngLatToCell(player.lng, player.lat);
    const explored = new Set([`${cell.x}:${cell.y}`]);
    expect(isNearExploredCell(cell.x, cell.y, explored)).toBe(true);
    expect(isNearExploredCell(cell.x + 3, cell.y - 3, explored)).toBe(true);
    expect(isNearExploredCell(cell.x + 40, cell.y, explored)).toBe(false);
  });
});
