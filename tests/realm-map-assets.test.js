import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  STAMP_BASE_PX,
  TERRAIN,
  buildingStamp,
  discoveryStamp,
  resolveStamp,
  stampBasePx,
} from "../app/lib/realm/map-assets.js";

const root = join(process.cwd(), "public");

describe("registry", () => {
  it("maps discoveries to new stamps and falls back to old sprites", () => {
    expect(discoveryStamp("grove")).toBeNull();
    expect(discoveryStamp("peak")).toBeNull();
    expect(discoveryStamp("settlement")).toBe("village_stream");
    expect(resolveStamp("village_stream")).toBe(
      "/fantasy-map/village_stream.png",
    );
    expect(resolveStamp("cave")).toBe("/map-assets/cave.png");
  });

  it("maps building tiers", () => {
    expect(buildingStamp("outpost")).toBe("camp_outpost");
    expect(buildingStamp("tower")).toBe("watchtower");
    expect(buildingStamp("castle")).toBe("castle_stone");
  });

  it("resolves new stamps to the fantasy folder", () => {
    expect(resolveStamp("village_stream")).toBe(
      "/fantasy-map/village_stream.png",
    );
    expect(TERRAIN.grass).toBe("/fantasy-map/grass_seamless.png");
  });

  it("has a base size for every new stamp", () => {
    for (const [key, px] of Object.entries(STAMP_BASE_PX)) {
      expect(px).toBeGreaterThan(0);
      expect(existsSync(join(root, "fantasy-map", `${key}.png`))).toBe(true);
    }
    expect(stampBasePx("village_stream")).toBe(64);
    expect(stampBasePx("peak")).toBe(22);
  });

  it("points every terrain key at an existing file", () => {
    for (const url of Object.values(TERRAIN)) {
      expect(existsSync(join(root, url))).toBe(true);
    }
  });
});
