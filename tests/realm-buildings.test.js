import { describe, expect, it } from "vitest";
import {
  BUILDING_TIERS,
  MIN_BUILD_SPACING_M,
  TIER_ORDER,
  canBuild,
  territoryRing,
} from "../app/lib/realm/buildings.js";
import { haversineMeters } from "../app/lib/realm/geo.js";

const player = { lng: 36.2765, lat: 33.5138 };

describe("buildings", () => {
  it("pins the tier prices and smaller radii", () => {
    expect(TIER_ORDER).toEqual(["outpost", "tower", "castle"]);
    expect(BUILDING_TIERS).toEqual({
      outpost: { cost: 30, radiusM: 40 },
      tower: { cost: 80, radiusM: 70 },
      castle: { cost: 160, radiusM: 110 },
    });
    expect(MIN_BUILD_SPACING_M).toBe(30);
  });

  it("accepts a build on open land", () => {
    const result = canBuild({ coins: 30, tier: "outpost", player, buildings: [] });
    expect(result).toEqual({ ok: true, reason: null });
  });

  it("rejects invalid tiers", () => {
    expect(canBuild({ coins: 999, tier: "keep", player }).reason).toBe(
      "invalid-tier",
    );
  });

  it("rejects building without a player fix", () => {
    expect(canBuild({ coins: 999, tier: "outpost", player: null }).reason).toBe(
      "no-fix",
    );
  });

  it("rejects a building closer than 30 m", () => {
    const near = [{ lng: player.lng, lat: player.lat + 0.00015 }]; // ~17 m
    expect(
      canBuild({ coins: 999, tier: "outpost", player, buildings: near }).reason,
    ).toBe("too-close");
  });

  it("accepts a building 40 m away", () => {
    const far = [{ lng: player.lng, lat: player.lat + 0.00036 }]; // ~40 m
    expect(
      canBuild({ coins: 999, tier: "outpost", player, buildings: far }).ok,
    ).toBe(true);
  });

  it("rejects when coins are short", () => {
    expect(
      canBuild({
        coins: BUILDING_TIERS.castle.cost - 1,
        tier: "castle",
        player,
      }).reason,
    ).toBe("no-coins");
  });

  it("returns a closed territory ring near the requested radius", () => {
    const center = { lng: 36.2765, lat: 33.5138 };
    const ring = territoryRing(center.lng, center.lat, 120, 32);
    expect(ring).toHaveLength(33);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    for (const [lng, lat] of ring) {
      const distance = haversineMeters(center, { lng, lat });
      expect(distance).toBeGreaterThan(118);
      expect(distance).toBeLessThan(122);
    }
  });
});
