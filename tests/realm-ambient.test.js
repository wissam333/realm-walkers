import { describe, expect, it } from "vitest";
import { ambientPhase, sunShadow } from "../app/lib/realm/ambient-layer.js";

describe("ambient layer", () => {
  it("maps hours to dawn/day/dusk/night", () => {
    expect(ambientPhase(6)).toBe("dawn");
    expect(ambientPhase(12)).toBe("day");
    expect(ambientPhase(18)).toBe("dusk");
    expect(ambientPhase(23)).toBe("night");
    expect(ambientPhase(2)).toBe("night");
  });

  it("casts the shadow opposite the sun", () => {
    expect(sunShadow(6).dx).toBeLessThan(0); // sunrise -> shadow west
    expect(sunShadow(18).dx).toBeGreaterThan(0); // sunset -> shadow east
    expect(sunShadow(12).scale).toBeLessThan(sunShadow(6).scale); // noon is shortest
  });
});
