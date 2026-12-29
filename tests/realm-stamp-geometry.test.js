import { describe, expect, it } from "vitest";
import {
  BASE_ZOOM,
  REFERENCE_LAT,
  sizeAtZoom,
  stampAlpha,
  stampVisible,
} from "../app/lib/realm/stamp-geometry.js";

describe("sizeAtZoom", () => {
  it("returns the base size at the base zoom", () => {
    expect(sizeAtZoom(20, BASE_ZOOM)).toBe(20);
  });
  it("doubles per zoom level", () => {
    expect(sizeAtZoom(20, 18)).toBe(40);
    expect(sizeAtZoom(20, 16)).toBe(10);
    expect(sizeAtZoom(20, 19.5)).toBeCloseTo(113.137, 2);
  });
  it("keeps the metre footprint as Mercator stretches with latitude", () => {
    expect(sizeAtZoom(20, 18, BASE_ZOOM, REFERENCE_LAT)).toBe(40);
    expect(sizeAtZoom(20, 18, BASE_ZOOM, 0)).toBeCloseTo(32.826, 2);
  });
});

describe("stampVisible", () => {
  it("hides ungated stamps at far zoom and shows them close in", () => {
    expect(stampVisible("village_stream", 4)).toBe(false);
    expect(stampVisible("village_stream", 11)).toBe(true);
  });
});

describe("stampAlpha", () => {
  it("fades gated stamps in over their minZoom", () => {
    expect(stampAlpha("village_stream", 10, 10)).toBeCloseTo(0.25, 5);
    expect(stampAlpha("village_stream", 10.9, 10)).toBe(1);
    expect(stampAlpha("village_stream", 17, 11)).toBe(1);
  });
  it("fades ungated stamps out at far zoom", () => {
    expect(stampAlpha("quest_obelisk", 4)).toBe(0);
    expect(stampAlpha("quest_obelisk", 17)).toBe(1);
  });
});
