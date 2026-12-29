import { describe, expect, it } from "vitest";
import {
  ACHIEVEMENTS,
  evaluateAchievements,
  rankForXp,
  RANKS,
  xpForStats,
} from "../app/lib/realm/progression.js";

describe("progression", () => {
  it("awards XP from cells, distance and discoveries", () => {
    expect(xpForStats({ newCells: 10, distanceMeters: 550, discoveries: 2 })).toBe(
      10 + 5 + 50,
    );
    expect(xpForStats()).toBe(0);
  });

  it("resolves rank boundaries", () => {
    expect(rankForXp(0).key).toBe("wanderer");
    expect(rankForXp(RANKS[1].minXp).key).toBe("scout");
    expect(rankForXp(RANKS[1].minXp - 1).key).toBe("wanderer");
    expect(rankForXp(999999).key).toBe("mythwalker");
  });

  it("reports progress toward the next rank", () => {
    const rank = rankForXp(125);
    expect(rank.key).toBe("wanderer");
    expect(rank.nextXp).toBe(250);
    expect(rank.progress).toBeCloseTo(0.5, 2);
  });

  it("unlocks only achievements the stats satisfy", () => {
    const unlocked = evaluateAchievements({
      distanceMeters: 1200,
      cells: 120,
      discoveries: 1,
      expeditions: 1,
    });
    expect(unlocked).toEqual(
      expect.arrayContaining(["first_step", "first_km", "cells_100", "discover_1"]),
    );
    expect(unlocked).not.toContain("first_10km");
    expect(unlocked).not.toContain("cells_1000");
  });

  it("never re-unlocks an achievement", () => {
    const stats = { distanceMeters: 1, cells: 1, discoveries: 1, expeditions: 1 };
    const allCodes = ACHIEVEMENTS.map((a) => a.code);
    expect(evaluateAchievements(stats, allCodes)).toEqual([]);
  });
});
