import { describe, expect, it } from "vitest";
import { layoutStamps } from "../app/lib/realm/stamp-layer.js";
import { sizeAtZoom } from "../app/lib/realm/stamp-geometry.js";

const project = ({ lng, lat }) => ({ x: lng * 100, y: 200 - lat * 100 });
const stamp = (lat, sprite = "village_stream", basePx = 64) => ({
  lng: 1,
  lat,
  sprite,
  basePx,
  kind: "settlement",
});

describe("layoutStamps", () => {
  it("sorts south-last so southern stamps overlap northern ones", () => {
    const out = layoutStamps([stamp(0.5), stamp(0.9), stamp(0.1)], project, {
      width: 1000,
      height: 1000,
      zoom: 17,
    });
    expect(out.map((s) => s.stamp.lat)).toEqual([0.9, 0.5, 0.1]);
  });

  it("culls stamps outside the viewport margin", () => {
    const off = {
      lng: 100,
      lat: 0,
      sprite: "village_stream",
      basePx: 64,
      kind: "settlement",
    };
    expect(
      layoutStamps([off], project, { width: 400, height: 400, zoom: 17 }),
    ).toHaveLength(0);
  });

  it("uses ground-locked size", () => {
    const [s] = layoutStamps([stamp(0)], project, {
      width: 400,
      height: 400,
      zoom: 18,
    });
    expect(s.size).toBeCloseTo(sizeAtZoom(64, 18, 17, 0), 5);
  });

  it("caps huge stamps and keeps a minimum readable size", () => {
    const [city] = layoutStamps(
      [
        {
          lng: 1,
          lat: 0,
          sprite: "city_walled",
          basePx: 96,
          kind: "settlement",
        },
      ],
      project,
      { width: 400, height: 400, zoom: 21 },
    );
    expect(city.size).toBe(280);
    const [find] = layoutStamps(
      [
        {
          lng: 1,
          lat: 0,
          sprite: "castle_stone",
          basePx: 26,
          minPx: 30,
          kind: "discovery",
        },
      ],
      project,
      { width: 400, height: 400, zoom: 11 },
    );
    expect(find.size).toBe(30);
  });

  it("hides a stamp until the zoom where its name prints", () => {
    const village = {
      lng: 1,
      lat: 0,
      sprite: "village_stream",
      basePx: 64,
      minPx: 20,
      minZoom: 11,
      kind: "settlement",
    };
    const at = (zoom) =>
      layoutStamps([village], project, { width: 400, height: 400, zoom });
    expect(at(10.9)).toHaveLength(0);
    expect(at(11)).toHaveLength(1);
  });
});
