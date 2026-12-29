import { describe, expect, it } from "vitest";
import { createGpsFilter, GPS_DEFAULTS } from "../app/lib/realm/gps.js";

const at = (lng, lat, extra = {}) => ({
  lng,
  lat,
  accuracy: 8,
  timestamp: 1_700_000_000_000,
  ...extra,
});

describe("GPS filter", () => {
  it("accepts the first good fix once", () => {
    const filter = createGpsFilter();
    const result = filter.feed(at(36.2765, 33.5138));
    expect(result.status).toBe("accepted");
    expect(result.reason).toBe("first");
    expect(result.points).toHaveLength(1);
    expect(result.distanceMeters).toBe(0);
  });

  it("rejects mock locations", () => {
    const filter = createGpsFilter();
    expect(filter.feed(at(36.2765, 33.5138, { isMock: true })).reason).toBe("mock");
  });

  it("rejects inaccurate fixes", () => {
    const filter = createGpsFilter();
    const result = filter.feed(
      at(36.2765, 33.5138, { accuracy: GPS_DEFAULTS.maxAccuracy + 1 }),
    );
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("accuracy");
  });

  it("rejects jitter under the minimum distance", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138));
    const result = filter.feed(
      at(36.27655, 33.5138, { timestamp: 1_700_000_005_000 }),
    );
    expect(result.reason).toBe("stationary");
    expect(result.points).toHaveLength(0);
  });

  it("rejects physically impossible jumps", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138));
    const result = filter.feed(
      at(37.2765, 33.5138, { timestamp: 1_700_000_001_000 }),
    );
    expect(result.reason).toBe("speed");
    expect(result.points).toHaveLength(0);
  });

  it("accepts a real move and interpolates a long segment", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138));
    // ~300 m north over one minute.
    const result = filter.feed(
      at(36.2765, 33.5165, { timestamp: 1_700_000_060_000 }),
    );
    expect(result.status).toBe("accepted");
    expect(result.reason).toBe("moved");
    expect(result.points.length).toBeGreaterThan(5);
    expect(result.distanceMeters).toBeGreaterThan(250);
  });

  it("rejects jitter under the fix's own accuracy radius", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138, { provider: "gps" }));
    // ~20 m north, but the fix says it could be off by 30 m: likely drift.
    const result = filter.feed(
      at(36.2765, 33.5138 + 0.00018, {
        timestamp: 1_700_000_010_000,
        accuracy: 30,
        provider: "gps",
      }),
    );
    expect(result.reason).toBe("stationary");
  });

  it("accepts movement larger than the fix's accuracy radius", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138, { provider: "gps" }));
    // ~40 m north with a 30 m accuracy fix.
    const result = filter.feed(
      at(36.2765, 33.5138 + 0.00036, {
        timestamp: 1_700_000_010_000,
        accuracy: 30,
        provider: "gps",
      }),
    );
    expect(result.status).toBe("accepted");
    expect(result.reason).toBe("moved");
  });

  it("ignores network fixes while GPS is fresh", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138, { provider: "gps" }));
    const result = filter.feed(
      at(36.2765, 33.5138 + 0.0009, {
        timestamp: 1_700_000_010_000,
        accuracy: 20,
        provider: "network",
      }),
    );
    expect(result.status).toBe("rejected");
    expect(result.reason).toBe("coarse");
  });

  it("falls back to network fixes once GPS goes quiet", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138, { provider: "gps" }));
    const result = filter.feed(
      at(36.2765, 33.5138 + 0.0009, {
        timestamp: 1_700_000_070_000,
        accuracy: 20,
        provider: "network",
      }),
    );
    expect(result.status).toBe("accepted");
    expect(result.reason).toBe("moved");
  });

  it("does not count the jump from a network baseline to GPS as distance", () => {
    const filter = createGpsFilter();
    filter.feed(
      at(36.2765, 33.5138, { accuracy: 20, provider: "network" }),
    );
    const result = filter.feed(
      at(36.2765, 33.5138 + 0.0009, {
        timestamp: 1_700_000_020_000,
        accuracy: 8,
        provider: "gps",
      }),
    );
    expect(result.status).toBe("accepted");
    expect(result.reason).toBe("provider-switch");
    expect(result.distanceMeters).toBe(0);
  });

  it("can wait for several good fixes on a cold start", () => {
    const filter = createGpsFilter({ warmupFixes: 2 });
    expect(filter.feed(at(36.2765, 33.5138)).status).toBe("waiting");
    const second = filter.feed(
      at(36.2765, 33.5145, { timestamp: 1_700_000_030_000 }),
    );
    expect(second.status).toBe("accepted");
    expect(second.points.length).toBeGreaterThan(2);
  });

  it("rejects non-increasing timestamps", () => {
    const filter = createGpsFilter();
    filter.feed(at(36.2765, 33.5138));
    const result = filter.feed(
      at(36.2765, 33.5165, { timestamp: 1_700_000_000_000 }),
    );
    expect(result.reason).toBe("time");
  });
});
