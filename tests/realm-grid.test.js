import { describe, expect, it } from "vitest";
import {
  cellCenterLatLng,
  cellKey,
  cellsAround,
  chunkBounds,
  chunkKey,
  chunkOfCell,
  haversineMeters,
  interpolateLine,
  keyToCell,
  lngLatToCell,
  metersPerCell,
  REVEAL_ZOOM,
} from "../app/lib/realm/grid.js";

const DAMASCUS = { lng: 36.2765, lat: 33.5138 };

describe("grid", () => {
  it("maps a coordinate to an integer z20 cell and back near it", () => {
    const cell = lngLatToCell(DAMASCUS.lng, DAMASCUS.lat);
    expect(Number.isInteger(cell.x)).toBe(true);
    expect(Number.isInteger(cell.y)).toBe(true);
    const center = cellCenterLatLng(cell.x, cell.y);
    expect(haversineMeters(DAMASCUS, center)).toBeLessThan(
      metersPerCell(DAMASCUS.lat, REVEAL_ZOOM),
    );
  });

  it("packs and unpacks cell keys without losing precision", () => {
    const max = 2 ** 20 - 1;
    for (const cell of [{ x: 0, y: 0 }, { x: 123456, y: 789012 }, { x: max, y: max }]) {
      const key = cellKey(cell.x, cell.y);
      expect(Number.isSafeInteger(key)).toBe(true);
      expect(keyToCell(key)).toEqual(cell);
    }
  });

  it("returns the current cell for a zero radius", () => {
    const cell = lngLatToCell(DAMASCUS.lng, DAMASCUS.lat);
    expect(cellsAround(DAMASCUS.lng, DAMASCUS.lat, 0)).toEqual([cell]);
  });

  it("reveals a street-width disc of cells around the fix", () => {
    const cells = cellsAround(DAMASCUS.lng, DAMASCUS.lat, 40);
    expect(cells.length).toBeGreaterThanOrEqual(3);
    for (const cell of cells) {
      const center = cellCenterLatLng(cell.x, cell.y);
      expect(haversineMeters(DAMASCUS, center)).toBeLessThanOrEqual(40.5);
    }
  });

  it("groups z20 cells into 64x64 z14 chunks", () => {
    expect(chunkOfCell(0, 0)).toEqual({ cx: 0, cy: 0 });
    expect(chunkOfCell(63, 63)).toEqual({ cx: 0, cy: 0 });
    expect(chunkOfCell(64, 0)).toEqual({ cx: 1, cy: 0 });
    expect(chunkKey(3, 4)).toBe("3:4");

    const { cx, cy } = chunkOfCell(500000, 400000);
    const bounds = chunkBounds(cx, cy);
    const center = cellCenterLatLng(500000, 400000);
    expect(center.lng).toBeGreaterThanOrEqual(bounds.west);
    expect(center.lng).toBeLessThanOrEqual(bounds.east);
    expect(center.lat).toBeGreaterThanOrEqual(bounds.south);
    expect(center.lat).toBeLessThanOrEqual(bounds.north);
  });

  it("reports roughly 32 m cells at Syria's latitude at z20", () => {
    expect(metersPerCell(33.5, REVEAL_ZOOM)).toBeGreaterThan(30);
    expect(metersPerCell(33.5, REVEAL_ZOOM)).toBeLessThan(34);
  });

  it("interpolates long jumps into evenly spaced points", () => {
    const a = { lng: 36.2, lat: 33.5 };
    const b = { lng: 36.3, lat: 33.5 };
    const points = interpolateLine(a, b, 25);
    expect(points[0]).toEqual(a);
    expect(points.at(-1)).toEqual(b);
    expect(points.length).toBeGreaterThan(10);
    for (let i = 1; i < points.length; i += 1) {
      expect(haversineMeters(points[i - 1], points[i])).toBeLessThanOrEqual(25.5);
    }
  });
});
