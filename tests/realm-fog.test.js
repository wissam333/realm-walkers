import { describe, expect, it } from "vitest";
import {
  FOG_TILE_SIZE,
  buildChunkMask,
  wrapTextureOffset,
} from "../app/lib/realm/fog.js";
import { CHUNK_CELLS } from "../app/lib/realm/grid.js";

describe("fog texture anchoring", () => {
  it("wraps world offsets into one seamless tile", () => {
    expect(wrapTextureOffset(37)).toBe(37);
    expect(wrapTextureOffset(-37)).toBe(FOG_TILE_SIZE - 37);
    expect(wrapTextureOffset(FOG_TILE_SIZE * 3 + 12)).toBe(12);
  });
});

describe("fog chunk masks", () => {
  it("marks local cells inside the requested chunk", () => {
    const mask = buildChunkMask(
      [
        { x: 0, y: 0 },
        { x: 63, y: 63 },
        { x: 32, y: 10 },
      ],
      0,
      0,
    );
    expect(mask).toHaveLength(CHUNK_CELLS * CHUNK_CELLS);
    expect(mask[0]).toBe(1);
    expect(mask[63 * CHUNK_CELLS + 63]).toBe(1);
    expect(mask[10 * CHUNK_CELLS + 32]).toBe(1);
    expect(mask[1]).toBe(0);
  });

  it("ignores cells that belong to another chunk", () => {
    const mask = buildChunkMask(
      [
        { x: 64, y: 0 },
        { x: 0, y: 64 },
        { x: 5, y: 6 },
      ],
      0,
      0,
    );
    expect(mask[6 * CHUNK_CELLS + 5]).toBe(1);
    expect(mask.reduce((sum, value) => sum + value, 0)).toBe(1);
  });

  it("offsets local coordinates for non-zero chunks", () => {
    const cx = 3;
    const cy = 4;
    const cell = { x: cx * CHUNK_CELLS + 2, y: cy * CHUNK_CELLS + 7 };
    const mask = buildChunkMask([cell], cx, cy);
    expect(mask[7 * CHUNK_CELLS + 2]).toBe(1);
  });
});
