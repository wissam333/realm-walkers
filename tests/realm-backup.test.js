import { describe, expect, it } from "vitest";
import {
  mergeRealm,
  parseRealm,
  serializeRealm,
} from "../app/lib/realm/backup.js";

const sample = {
  cells: [
    { x: 1, y: 2, first_seen: 100, visit_count: 1 },
    { x: 3, y: 4, first_seen: 200, visit_count: 2 },
  ],
  player: { created_at: 50, xp: 300, coins: 12, settings: { revealRadius: 35 } },
  settings: { revealRadius: 35 },
  discoveries: [{ x: 3, y: 4, kind: "ruin", found_at: 200 }],
  achievements: [{ code: "first_step", unlocked_at: 100 }],
  expeditions: [{ started_at: 90, ended_at: 300, distance_m: 500 }],
};

describe("backup", () => {
  it("round-trips a realm file", () => {
    const parsed = parseRealm(serializeRealm(sample));
    expect(parsed.data.cells).toEqual(sample.cells);
    expect(parsed.data.player).toEqual(sample.player);
  });

  it("rejects a damaged checksum", () => {
    const body = JSON.parse(serializeRealm(sample));
    body.data.player.xp = 999999;
    expect(() => parseRealm(JSON.stringify(body))).toThrow(/checksum/i);
  });

  it("rejects a foreign file", () => {
    expect(() => parseRealm("not json")).toThrow(/backup/i);
    expect(() => parseRealm(JSON.stringify({ magic: "other", version: 1 }))).toThrow(
      /backup/i,
    );
  });

  it("merges the union of two realms without losing cells", () => {
    const other = {
      cells: [
        { x: 1, y: 2, first_seen: 50, visit_count: 4 },
        { x: 9, y: 9, first_seen: 400, visit_count: 1 },
      ],
      player: { created_at: 10, xp: 800, coins: 99 },
      discoveries: [{ x: 9, y: 9, kind: "chest", found_at: 400 }],
      achievements: [
        { code: "first_step", unlocked_at: 60 },
        { code: "first_km", unlocked_at: 400 },
      ],
      expeditions: [{ started_at: 400, ended_at: 900, distance_m: 1200 }],
    };
    const merged = mergeRealm(sample, other);
    expect(merged.cells).toHaveLength(3);
    const shared = merged.cells.find((c) => c.x === 1 && c.y === 2);
    expect(shared.first_seen).toBe(50);
    expect(shared.visit_count).toBe(4);
    expect(merged.player).toMatchObject({ created_at: 10, xp: 800, coins: 99 });
    expect(merged.discoveries).toHaveLength(2);
    expect(merged.achievements).toHaveLength(2);
    expect(
      merged.achievements.find((a) => a.code === "first_step").unlocked_at,
    ).toBe(60);
    expect(merged.expeditions).toHaveLength(2);
  });

  it("round-trips buildings and keeps old backups valid", () => {
    const withBuildings = {
      ...sample,
      buildings: [
        {
          x: 1,
          y: 2,
          lat: 1,
          lng: 2,
          kind: "ruin",
          tier: "outpost",
          created_at: 100,
        },
      ],
    };
    const parsed = parseRealm(serializeRealm(withBuildings));
    expect(parsed.data.buildings).toEqual(withBuildings.buildings);
    expect(parseRealm(serializeRealm(sample)).data.buildings).toEqual([]);
  });

  it("merges buildings by cell, keeping the higher tier and earliest date", () => {
    const a = {
      ...sample,
      buildings: [
        {
          x: 1,
          y: 2,
          lat: 1,
          lng: 2,
          kind: "ruin",
          tier: "outpost",
          created_at: 100,
        },
      ],
    };
    const b = {
      ...sample,
      buildings: [
        {
          x: 1,
          y: 2,
          lat: 1,
          lng: 2,
          kind: "ruin",
          tier: "castle",
          created_at: 50,
        },
        {
          x: 3,
          y: 4,
          lat: 3,
          lng: 4,
          kind: "peak",
          tier: "tower",
          created_at: 60,
        },
      ],
    };
    const merged = mergeRealm(a, b);
    expect(merged.buildings).toHaveLength(2);
    const shared = merged.buildings.find((item) => item.x === 1 && item.y === 2);
    expect(shared.tier).toBe("castle");
    expect(shared.created_at).toBe(50);
  });
});
