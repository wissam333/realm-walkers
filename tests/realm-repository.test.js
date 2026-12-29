import { describe, expect, it } from "vitest";
import { createMemoryStore } from "../app/lib/realm/memory-store.js";
import {
  createRealmRepository,
  discoveryForPoi,
} from "../app/lib/realm/repository.js";

async function makeRepo() {
  const repo = createRealmRepository(createMemoryStore());
  await repo.init();
  return repo;
}

describe("realm repository", () => {
  it("creates one player on init", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    expect(player.xp).toBe(0);
    expect(player.settings.revealRadius).toBeGreaterThan(0);
    const again = await repo.getPlayer();
    expect(again.createdAt).toBe(player.createdAt);
  });

  it("reveals cells and only counts new ones", async () => {
    const repo = await makeRepo();
    const first = await repo.revealAt(36.2765, 33.5138, Date.now(), 40);
    expect(first.newCells).toBeGreaterThan(1);
    const second = await repo.revealAt(36.2765, 33.5138, Date.now(), 40);
    expect(second.newCells).toBe(0);
    const stats = await repo.getStats();
    expect(stats.cells).toBe(first.newCells);
  });

  it("reveals a batch of points as one deduplicated set", async () => {
    const repo = await makeRepo();
    const t = 1_700_000_000_000;
    const batch = await repo.revealPoints(
      [
        { lng: 36.2765, lat: 33.5138, timestamp: t },
        { lng: 36.2765, lat: 33.5139, timestamp: t + 4000 },
      ],
      40,
    );
    expect(batch.newCells).toBeGreaterThan(1);
    const keys = batch.cells.map((c) => `${c.x}:${c.y}`);
    expect(new Set(keys).size).toBe(keys.length);
    const cells = await repo.getAllCells();
    expect(cells.length).toBe(batch.newCells);
    expect(Math.min(...cells.map((c) => c.first_seen))).toBe(
      Math.floor(t / 1000),
    );

    const again = await repo.revealPoints(
      [{ lng: 36.2765, lat: 33.5138, timestamp: t + 8000 }],
      40,
    );
    expect(again.newCells).toBe(0);
  });

  it("maps only cool real POIs to discoveries and rewards once", async () => {
    const repo = await makeRepo();
    expect(
      discoveryForPoi({
        properties: { kind: "restaurant", name: "Pizza" },
      }),
    ).toBeNull();
    const mapped = discoveryForPoi({
      properties: { kind: "peak", name: "جبل العلي", "name:ar": "جبل العلي" },
    });
    // Real map names are dropped; the find uses the fantasy kind label.
    expect(mapped).toMatchObject({ kind: "peak", name: null });

    const first = await repo.recordDiscoveries([{ x: 10, y: 20, ...mapped }]);
    expect(first.discoveries).toHaveLength(1);
    expect(first.xp).toBeGreaterThan(0);
    const second = await repo.recordDiscoveries([{ x: 10, y: 20, ...mapped }]);
    expect(second.discoveries).toHaveLength(0);
    expect((await repo.getPlayer()).xp).toBe(first.xp);
  });

  it("keeps real names only for settlements", async () => {
    expect(discoveryForPoi({ properties: { kind: "wood" } })).toMatchObject({
      kind: "grove",
      name: null,
    });
    expect(
      discoveryForPoi({ properties: { kind: "park", name: "حديقة الباسل" } }),
    ).toMatchObject({ kind: "grove", name: null });
    expect(
      discoveryForPoi({ properties: { kind: "river", name: "نهر الغمقة" } }),
    ).toMatchObject({ kind: "river", name: null });
    expect(
      discoveryForPoi({ properties: { kind: "peak", name: "جبل العلي" } }),
    ).toMatchObject({ kind: "peak", name: null });
    expect(discoveryForPoi({ properties: { kind: "castle" } })).toMatchObject({
      kind: "ruin",
      name: null,
    });
    expect(
      discoveryForPoi({ properties: { kind: "restaurant", name: "Pizza" } }),
    ).toBeNull();

    const settlement = discoveryForPoi({
      properties: { kind_detail: "village", name: "بيت الشيخ" },
    });
    expect(settlement).toMatchObject({
      kind: "settlement",
      name: "بيت الشيخ",
    });
    expect(discoveryForPoi({ properties: { kind_detail: "village" } })).toBeNull();
    expect(discoveryForPoi({ properties: { kind_detail: "hamlet" } })).toBeNull();

    const repo = await makeRepo();
    const result = await repo.recordDiscoveries([
      { x: 7, y: 8, kind: "grove", name: null },
      { x: 9, y: 10, kind: "grove", name: null },
      { x: 11, y: 12, kind: "peak", name: null },
      { x: 13, y: 14, kind: "chest", name: null },
    ]);
    expect(result.discoveries).toHaveLength(3);
    expect((await repo.getStats()).discoveries).toBe(3);
  });

  it("hides nameless legacy discoveries from map and counters", async () => {
    const repo = await makeRepo();
    await repo.store.addDiscoveries([
      { x: 1, y: 2, kind: "chest", name: null },
      { x: 3, y: 4, kind: "ruin", name: "قلعة الحصن" },
    ]);
    const discoveries = await repo.getDiscoveries();
    expect(discoveries).toHaveLength(1);
    // The stored real name is masked; ruins show the fantasy label.
    expect(discoveries[0]).toMatchObject({ kind: "ruin", name: null });
    expect((await repo.getStats()).discoveries).toBe(1);

    const result = await repo.recordDiscoveries([
      { x: 5, y: 6, kind: "chest", name: "" },
    ]);
    expect(result.discoveries).toHaveLength(0);
  });

  it("keeps one active mission and pays out only once", async () => {
    const repo = await makeRepo();
    const now = Math.floor(Date.now() / 1000);
    const mission = await repo.createMission({ lat: 34.82, lng: 35.97 });
    expect(mission.id).toBeTruthy();
    expect(mission.expiresAt).toBeGreaterThan(now);
    expect(mission.radiusM).toBe(30);

    const again = await repo.createMission({ lat: 1, lng: 2 });
    expect(again.id).toBe(mission.id);

    const reward = await repo.completeMission(mission.id);
    expect(reward.xp).toBeGreaterThan(0);
    expect(await repo.getActiveMission()).toBeNull();

    const replay = await repo.completeMission(mission.id);
    expect(replay.xp).toBe(0);
    expect((await repo.getPlayer()).xp).toBe(reward.xp);
  });

  it("stores time capsules with their photo path", async () => {
    const repo = await makeRepo();
    const row = await repo.addCapsule({
      lat: 34.82,
      lng: 35.97,
      photoPath: "file:///data/capsules/1.jpg",
    });
    expect(row.id).toBeTruthy();
    const capsules = await repo.getCapsules();
    expect(capsules).toHaveLength(1);
    expect(capsules[0].photo_path).toBe("file:///data/capsules/1.jpg");
  });

  it("runs an expedition lifecycle and reports stats", async () => {
    const repo = await makeRepo();
    const active = await repo.startExpedition();
    expect(active.status).toBe("active");
    const duplicate = await repo.startExpedition();
    expect(duplicate.id).toBe(active.id);

    await repo.bumpActiveExpedition({ distanceM: 120, newCells: 5 });
    await repo.bumpActiveExpedition({ distanceM: 80, newCells: 3 });
    const summary = await repo.endExpedition({
      endedAt: active.started_at + 600,
    });
    expect(summary.distance_m).toBe(200);
    expect(summary.new_cells).toBe(8);

    const stats = await repo.getStats();
    expect(stats.distanceMeters).toBe(200);
    expect(stats.expeditions).toBe(1);
    expect(stats.activeExpedition).toBeNull();
    expect(stats.rank.key).toBe("wanderer");
  });

  it("unlocks achievements from accumulated stats", async () => {
    const repo = await makeRepo();
    for (let i = 0; i < 60; i += 1) {
      await repo.revealAt(36.27 + i * 0.0004, 33.51, Date.now(), 40);
    }
    const stats = await repo.getStats();
    expect(stats.cells).toBeGreaterThan(100);
    expect(stats.unlockedNow).toContain("cells_100");
    const unlocked = await repo.getAchievements();
    expect(unlocked.map((a) => a.code)).toContain("cells_100");
  });

  it("exports and merges a backup without losing cells", async () => {
    const a = await makeRepo();
    const b = await makeRepo();
    await a.revealAt(36.2765, 33.5138, Date.now(), 0);
    await b.revealAt(36.3, 33.52, Date.now(), 0);
    const backup = await a.exportRealm();
    const result = await b.importRealm(backup);
    expect(result.mode).toBe("merge");
    const cells = await b.getAllCells();
    expect(cells.length).toBe(2);
  });

  it("can replace the realm from a backup", async () => {
    const a = await makeRepo();
    const b = await makeRepo();
    await a.revealAt(36.2765, 33.5138, Date.now(), 0);
    await b.revealAt(36.3, 33.52, Date.now(), 5);
    const backup = await a.exportRealm();
    await b.importRealm(backup, { mode: "replace" });
    expect((await b.getAllCells()).length).toBe(1);
  });

  it("builds at the fix, deducts once, and surveys the tier radius", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    player.coins = 100;
    await repo.store.savePlayer(player);

    const result = await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5138,
    });

    expect(result.ok).toBe(true);
    expect(result.building).toMatchObject({
      lat: 33.5138,
      lng: 36.2765,
      kind: "site",
      tier: "outpost",
    });
    expect(result.reveal.cells.length).toBeGreaterThan(0);
    expect((await repo.getPlayer()).coins).toBe(70);
    expect(await repo.getBuildings()).toHaveLength(1);
  });

  it("refuses a second building within 30 m and keeps the coins", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    player.coins = 100;
    await repo.store.savePlayer(player);
    await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5138,
    });
    const result = await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5137,
    });
    expect(result).toEqual({ ok: false, reason: "too-close" });
    expect((await repo.getPlayer()).coins).toBe(70);
    expect(await repo.getBuildings()).toHaveLength(1);
  });

  it("refuses a build without a fix and keeps the coins", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    player.coins = 100;
    await repo.store.savePlayer(player);
    const result = await repo.buildHere({
      tier: "outpost",
      playerLng: null,
      playerLat: null,
    });
    expect(result).toEqual({ ok: false, reason: "no-fix" });
    expect((await repo.getPlayer()).coins).toBe(100);
    expect(await repo.getBuildings()).toEqual([]);
  });

  it("allows a second building 100 m away", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    player.coins = 100;
    await repo.store.savePlayer(player);
    await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5138,
    });
    const result = await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5147,
    });
    expect(result.ok).toBe(true);
    expect(await repo.getBuildings()).toHaveLength(2);
  });

  it("removes a building by its cell and frees the spot", async () => {
    const repo = await makeRepo();
    const player = await repo.getPlayer();
    player.coins = 100;
    await repo.store.savePlayer(player);
    const built = await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5138,
    });
    await repo.removeBuilding({ x: built.building.x, y: built.building.y });
    expect(await repo.getBuildings()).toEqual([]);
    const again = await repo.buildHere({
      tier: "outpost",
      playerLng: 36.2765,
      playerLat: 33.5138,
    });
    expect(again.ok).toBe(true);
  });
});
