import { describe, expect, it } from "vitest";
import {
  bridgeRotation,
  findBridgeCrossing,
} from "../app/lib/realm/bridge-geometry.js";

describe("bridgeRotation", () => {
  it("keeps the horizontal bridge art aligned with an east-west road", () => {
    expect(bridgeRotation([35, 34], [35.001, 34])).toBeCloseTo(0, 5);
  });

  it("turns the bridge art onto a north-south road", () => {
    expect(bridgeRotation([35, 34], [35, 34.001])).toBeCloseTo(-Math.PI / 2, 5);
  });
});

describe("findBridgeCrossing", () => {
  it("places the stamp at the river line crossing, not the road midpoint", () => {
    const road = [
      [35.8924359, 34.9433096],
      [35.8926344, 34.9441143],
    ];
    const river = [
      [35.8936107, 34.9434019],
      [35.8922589, 34.9435726],
    ];
    const crossing = findBridgeCrossing(road, [river], []);
    expect(crossing).not.toBeNull();
    expect(crossing.lng).toBeCloseTo(35.8924936, 5);
    expect(crossing.lat).toBeCloseTo(34.9435436, 5);
    expect(crossing.rotation).toBeLessThan(0);
  });

  it("returns null for an overpass with no water crossing", () => {
    const road = [
      [35.89, 34.94],
      [35.8902, 34.9405],
    ];
    expect(findBridgeCrossing(road, [], [])).toBeNull();
  });

  it("centres the stamp over a river polygon", () => {
    const road = [
      [35.0, 34.0],
      [35.0, 34.002],
    ];
    const river = [
      [
        [34.999, 34.0005],
        [35.001, 34.0005],
        [35.001, 34.0015],
        [34.999, 34.0015],
        [34.999, 34.0005],
      ],
    ];
    const crossing = findBridgeCrossing(road, [], [river]);
    expect(crossing).not.toBeNull();
    expect(crossing.lat).toBeCloseTo(34.001, 5);
  });
});
