import {
  cellsAround,
  lngLatToCell,
  cellKey,
  metersPerCell,
  REVEAL_ZOOM,
  CHUNK_CELLS,
} from "./grid.js";
import { evaluateAchievements, rankForXp } from "./progression.js";
import { serializeRealm, parseRealm, mergeRealm } from "./backup.js";
import { DEFAULT_SETTINGS } from "./schema.js";
import { BUILDING_TIERS, canBuild } from "./buildings.js";

const nowSec = () => Math.floor(Date.now() / 1000);
const MISSION_RADIUS_M = 30;
const MISSION_TTL_SEC = 45 * 60;

// Real-world discoveries: only "cool" OSM kinds, mapped to a fantasy skin.
// Normal POIs (shops, restaurants…) are not shown on the map at all.
const POI_DISCOVERIES = {
  park: { kind: "grove", xp: 25, coins: 4 },
  wood: { kind: "grove", xp: 25, coins: 4 },
  forest: { kind: "grove", xp: 25, coins: 4 },
  scrub: { kind: "grove", xp: 20, coins: 3 },
  grass: { kind: "grove", xp: 20, coins: 3 },
  nature_reserve: { kind: "grove", xp: 30, coins: 5 },
  peak: { kind: "peak", xp: 35, coins: 6 },
  cave_entrance: { kind: "cave", xp: 35, coins: 8 },
  spring: { kind: "spring", xp: 25, coins: 4 },
  hot_spring: { kind: "spring", xp: 30, coins: 6 },
  waterfall: { kind: "spring", xp: 35, coins: 6 },
  river: { kind: "river", xp: 20, coins: 3 },
  water: { kind: "river", xp: 20, coins: 3 },
  beach: { kind: "shore", xp: 20, coins: 3 },
  bay: { kind: "shore", xp: 20, coins: 3 },
  viewpoint: { kind: "vista", xp: 20, coins: 3 },
  ruins: { kind: "ruin", xp: 40, coins: 8 },
  castle: { kind: "ruin", xp: 40, coins: 10 },
  archaeological_site: { kind: "ruin", xp: 40, coins: 8 },
  monument: { kind: "relic", xp: 20, coins: 4 },
  attraction: { kind: "relic", xp: 20, coins: 4 },
  artwork: { kind: "relic", xp: 15, coins: 3 },
  camp_site: { kind: "camp", xp: 20, coins: 6 },
  picnic_site: { kind: "camp", xp: 15, coins: 4 },
  alpine_hut: { kind: "camp", xp: 20, coins: 6 },
  place_of_worship: { kind: "shrine", xp: 30, coins: 5 },
  village: { kind: "settlement", xp: 30, coins: 5 },
  hamlet: { kind: "settlement", xp: 25, coins: 4 },
  suburb: { kind: "settlement", xp: 25, coins: 4 },
  neighbourhood: { kind: "settlement", xp: 20, coins: 3 },
};

// Real map names are only kept for settlements (cities/settlements read fine
// as-is). Woods, rivers, parks and other finds get the fantasy kind label, so
// no "سوبر ماركت" style names ever reach the map or the discovery log.
const UNNAMED_DISCOVERY_KINDS = new Set([
  "grove",
  "peak",
  "cave",
  "spring",
  "river",
  "shore",
  "vista",
  "ruin",
  "relic",
  "camp",
  "shrine",
]);

export function discoveryForPoi(feature) {
  const p = feature?.properties ?? {};
  const name = p["name:ar"] || p.name || p["name:en"] || null;
  const mapped = POI_DISCOVERIES[p.kind] ?? POI_DISCOVERIES[p.kind_detail];
  if (!mapped) return null;
  if (mapped.kind === "settlement") {
    if (!name) return null;
    return { kind: mapped.kind, xp: mapped.xp, coins: mapped.coins, name };
  }
  return { kind: mapped.kind, xp: mapped.xp, coins: mapped.coins, name: null };
}

// Legacy procedural kinds (chest, tavern, tower…) are not real finds. Woods,
// rivers, ruins etc. are always valid; only settlements need a real name.
const isRealDiscovery = (d) =>
  UNNAMED_DISCOVERY_KINDS.has(d?.kind) ||
  (d?.kind === "settlement" && Boolean(d?.name));
const REFERENCE_AREA_M2 = metersPerCell(33.5, REVEAL_ZOOM) ** 2;

function dayKey(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function streakStats(expeditions) {
  const days = [
    ...new Set(expeditions.map((e) => dayKey(e.started_at))),
  ].sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const day of days) {
    if (previous) {
      const diff = (new Date(day) - new Date(previous)) / 86400000;
      run = diff === 1 ? run + 1 : 1;
    } else {
      run = 1;
    }
    best = Math.max(best, run);
    previous = day;
  }
  return { activeDays: days.length, streakDays: best };
}

// Domain operations on top of a RealmStore. Both the native SQLite store and
// the memory store feed this same logic.
export function createRealmRepository(store) {
  async function ensurePlayer() {
    let player = await store.getPlayer();
    if (!player) {
      player = {
        createdAt: nowSec(),
        xp: 0,
        coins: 0,
        settings: { ...DEFAULT_SETTINGS },
      };
      await store.savePlayer(player);
    } else {
      player.settings = { ...DEFAULT_SETTINGS, ...player.settings };
    }
    return player;
  }

  async function init() {
    await store.init();
    await ensurePlayer();
  }

  async function saveSettings(patch) {
    const player = await ensurePlayer();
    player.settings = { ...player.settings, ...patch };
    await store.savePlayer(player);
    return player.settings;
  }

  // One round trip for a whole batch of fixes. A drained backlog can hold
  // hundreds of interpolated points; revealing them one by one opened a
  // transaction per point and re-inserted the same cells, which is what made
  // the map lag after a long drive.
  async function revealPoints(points, radius = null) {
    const player = await ensurePlayer();
    const revealRadius =
      radius ?? player.settings.revealRadius ?? DEFAULT_SETTINGS.revealRadius;

    const byKey = new Map();
    for (const point of points) {
      const tSec = Math.floor((point.timestamp ?? Date.now()) / 1000);
      for (const cell of cellsAround(point.lng, point.lat, revealRadius)) {
        const key = cellKey(cell.x, cell.y);
        const seen = byKey.get(key);
        if (seen) seen.firstSeen = Math.min(seen.firstSeen, tSec);
        else byKey.set(key, { x: cell.x, y: cell.y, firstSeen: tSec });
      }
    }

    const cells = [...byKey.values()];
    const { inserted } = cells.length
      ? await store.upsertCells(cells)
      : { inserted: 0, insertedCells: [] };

    return { newCells: inserted, cells, discoveries: [], xp: 0, coins: 0 };
  }

  async function revealAt(lng, lat, timestamp = Date.now(), radius = null) {
    return revealPoints([{ lng, lat, timestamp }], radius);
  }

  // Persist real POI discoveries. Duplicates (same cell) are ignored by store.
  // Store rows are snake_case (SQLite); the UI works in camelCase.
  function normalizeMission(row) {
    if (!row) return null;
    return {
      id: row.id,
      lat: row.lat,
      lng: row.lng,
      radiusM: row.radius_m ?? row.radiusM ?? MISSION_RADIUS_M,
      expiresAt: row.expires_at ?? row.expiresAt,
      status: row.status ?? "active",
      rewardXp: row.reward_xp ?? row.rewardXp ?? 40,
      rewardCoins: row.reward_coins ?? row.rewardCoins ?? 10,
    };
  }

  async function getActiveMission() {
    await store.expireMissions?.(nowSec());
    return normalizeMission(await store.getActiveMission?.());
  }

  async function createMission({
    lat,
    lng,
    radiusM = MISSION_RADIUS_M,
    ttlSec = MISSION_TTL_SEC,
  } = {}) {
    await store.expireMissions?.(nowSec());
    const existing = normalizeMission(await store.getActiveMission?.());
    if (existing) return existing;
    const createdAt = nowSec();
    const mission = {
      lat,
      lng,
      radiusM,
      expiresAt: createdAt + ttlSec,
      status: "active",
      rewardXp: 40,
      rewardCoins: 10,
      createdAt,
    };
    return normalizeMission((await store.addMission?.(mission)) ?? mission);
  }

  async function completeMission(id) {
    // Only an active mission pays out, so a retried/duplicated call can't farm XP.
    const active = normalizeMission(await store.getActiveMission?.());
    if (!active || active.id !== id) return { xp: 0, coins: 0, streakMult: 1 };
    const player = await ensurePlayer();
    const stats = await getStats();
    const streakMult = 1 + Math.min(stats?.streakDays ?? 0, 7) * 0.1;
    await store.completeMission?.(id);
    const bonusXp = Math.round(40 * streakMult);
    const bonusCoins = Math.round(10 * streakMult);
    player.xp += bonusXp;
    player.coins += bonusCoins;
    await store.savePlayer(player);
    return { xp: bonusXp, coins: bonusCoins, streakMult };
  }

  async function recordDiscoveries(items) {
    const rows = items
      .filter(
        (d) =>
          d.kind && (d.name || UNNAMED_DISCOVERY_KINDS.has(d.kind)),
      )
      .map((d) => ({
        x: d.x,
        y: d.y,
        kind: d.kind,
        name: d.name ?? null,
        foundAt: d.foundAt ?? nowSec(),
        xp: d.xp ?? 0,
        coins: d.coins ?? 0,
      }));
    if (!rows.length) return { discoveries: [], xp: 0, coins: 0 };
    const player = await ensurePlayer();
    const { inserted } = await store.addDiscoveries(rows);
    const xp = inserted.reduce(
      (sum, d) => sum + (rows.find((r) => r.x === d.x && r.y === d.y)?.xp ?? 0),
      0,
    );
    const coins = inserted.reduce(
      (sum, d) =>
        sum + (rows.find((r) => r.x === d.x && r.y === d.y)?.coins ?? 0),
      0,
    );
    if (xp || coins) {
      player.xp += xp;
      player.coins += coins;
      await store.savePlayer(player);
    }
    return { discoveries: inserted, xp, coins };
  }

  // The build site is the live fix, so remote placement is impossible.
  // Insert the building before deducting coins, so a crash can at worst hand
  // out a free building, never take coins with nothing to show for them.
  async function buildHere({ tier, playerLng, playerLat }) {
    const player = await ensurePlayer();
    const hasFix = Number.isFinite(playerLng) && Number.isFinite(playerLat);
    const check = canBuild({
      coins: player.coins,
      tier,
      player: hasFix ? { lng: playerLng, lat: playerLat } : null,
      buildings: await store.getBuildings(),
    });
    if (!check.ok) return { ok: false, reason: check.reason };

    const spec = BUILDING_TIERS[tier];
    const site = { lng: playerLng, lat: playerLat };
    const row = await store.addBuilding({
      ...lngLatToCell(site.lng, site.lat),
      lat: site.lat,
      lng: site.lng,
      kind: "site",
      tier,
      createdAt: nowSec(),
    });
    player.coins -= spec.cost;
    await store.savePlayer(player);
    const reveal = await revealAt(site.lng, site.lat, Date.now(), spec.radiusM);
    return { ok: true, building: row, coins: player.coins, reveal };
  }

  async function startExpedition() {
    const active = await store.getActiveExpedition();
    if (active) return active;
    await store.addExpedition({ startedAt: nowSec(), status: "active" });
    return store.getActiveExpedition();
  }

  async function bumpActiveExpedition({ distanceM = 0, newCells = 0 } = {}) {
    const active = await store.getActiveExpedition();
    if (!active) return null;
    const updated = {
      id: active.id,
      endedAt: active.ended_at,
      distanceM: (active.distance_m ?? 0) + distanceM,
      newCells: (active.new_cells ?? 0) + newCells,
      status: "active",
    };
    await store.updateExpedition(updated);
    return updated;
  }

  async function endExpedition({ endedAt = nowSec() } = {}) {
    const active = await store.getActiveExpedition();
    if (!active) return null;
    const summary = {
      id: active.id,
      started_at: active.started_at,
      ended_at: endedAt,
      distance_m: active.distance_m ?? 0,
      new_cells: active.new_cells ?? 0,
    };
    await store.updateExpedition({
      id: active.id,
      endedAt,
      distanceM: summary.distance_m,
      newCells: summary.new_cells,
      status: "finished",
    });
    return summary;
  }

  async function unlockForStats(stats, existing) {
    const codes = evaluateAchievements(
      stats,
      existing.map((a) => a.code),
    );
    if (codes.length) await store.unlockAchievements(codes);
    return codes;
  }

  async function getStats() {
    const player = await ensurePlayer();
    const cells = await store.getCellCount();
    const expeditions = await store.getExpeditions();
    const discoveries = (await store.getDiscoveries()).filter(isRealDiscovery);
    let achievements = await store.getAchievements();
    const activeExpedition = await store.getActiveExpedition();

    const distanceMeters = expeditions.reduce(
      (sum, e) => sum + (e.distance_m ?? 0),
      0,
    );
    const completed = expeditions.filter((e) => e.status !== "active");
    const { activeDays, streakDays } = streakStats(expeditions);

    const stats = {
      cells,
      areaKm2: (cells * REFERENCE_AREA_M2) / 1e6,
      distanceMeters,
      distanceKm: distanceMeters / 1000,
      expeditions: completed.length,
      discoveries: discoveries.length,
      achievements: achievements.length,
      xp: player.xp,
      coins: player.coins,
      activeDays,
      streakDays,
      rank: rankForXp(player.xp),
      activeExpedition,
    };

    const unlocked = await unlockForStats(
      {
        cells,
        distanceMeters,
        discoveries: discoveries.length,
        expeditions: completed.length,
        streakDays,
        nightCells: 0,
      },
      achievements,
    );
    if (unlocked.length) {
      achievements = await store.getAchievements();
      stats.achievements = achievements.length;
    }
    stats.unlockedNow = unlocked;

    return stats;
  }

  async function exportRealm() {
    return serializeRealm(await store.exportAll());
  }

  async function importRealm(text, { mode = "merge" } = {}) {
    const body = parseRealm(text);
    const merged =
      mode === "replace"
        ? body.data
        : mergeRealm(await store.exportAll(), body.data);
    await store.replaceAll(merged);
    const player = await ensurePlayer();
    await store.savePlayer(player);
    return { cells: merged.cells?.length ?? 0, mode };
  }

  async function wipe() {
    await store.wipe();
    await ensurePlayer();
  }

  return {
    store,
    init,
    getPlayer: ensurePlayer,
    saveSettings,
    revealAt,
    revealPoints,
    recordDiscoveries,
    getActiveMission,
    createMission,
    completeMission,
    addCapsule: (capsule) => store.addCapsule(capsule),
    getCapsules: () => store.getCapsules(),
    startExpedition,
    bumpActiveExpedition,
    endExpedition,
    getStats,
    getDiscoveries: async () =>
      (await store.getDiscoveries())
        .filter(isRealDiscovery)
        .map((d) => ({
          ...d,
          // Only settlements keep their real map name.
          name: d.kind === "settlement" ? d.name : null,
        })),
    buildHere,
    getBuildings: () => store.getBuildings(),
    removeBuilding: (site) => store.removeBuilding(site),
    getAchievements: () => store.getAchievements(),
    getExpeditions: () => store.getExpeditions(),
    getTrackPoints: (id) => store.getTrackPoints(id),
    addTrackPoints: (points) => store.addTrackPoints(points),
    getAllCells: () => store.getAllCells(),
    getCellsInBox: (box) => store.getCellsInBox(box),
    exportRealm,
    importRealm,
    wipe,
    chunkCells: CHUNK_CELLS,
  };
}
