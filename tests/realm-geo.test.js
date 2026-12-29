import { describe, expect, it } from "vitest";
import { bearingDegrees, haversineMeters } from "../app/lib/realm/geo.js";

describe("geo", () => {
  const origin = { lat: 34.82, lng: 35.97 };

  it("gives a compass bearing clockwise from north", () => {
    expect(bearingDegrees(origin, { lat: 34.83, lng: 35.97 })).toBeCloseTo(
      0,
      1,
    );
    expect(bearingDegrees(origin, { lat: 34.82, lng: 35.98 })).toBeCloseTo(
      90,
      1,
    );
    expect(bearingDegrees(origin, { lat: 34.81, lng: 35.97 })).toBeCloseTo(
      180,
      1,
    );
    expect(bearingDegrees(origin, { lat: 34.82, lng: 35.96 })).toBeCloseTo(
      270,
      1,
    );
  });

  it("matches haversine distance for a short hop", () => {
    // 0.01° of latitude ≈ 1112 m
    const meters = haversineMeters(origin, { lat: 34.83, lng: 35.97 });
    expect(meters).toBeGreaterThan(1100);
    expect(meters).toBeLessThan(1120);
  });
});
