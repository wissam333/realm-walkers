import { cellKey, keyToCell } from "./grid.js";
import { DEFAULT_SETTINGS } from "./schema.js";

const nowSec = () => Math.floor(Date.now() / 1000);

const emptyState = () => ({
  meta: {},
  player: null,
  cells: new Map(),
  discoveries: new Map(),
  expeditions: new Map(),
  achievements: new Map(),
  missions: new Map(),
  capsules: new Map(),
  buildings: new Map(),
  trackPoints: [],
  nextExpeditionId: 1,
  nextMissionId: 1,
  nextCapsuleId: 1,
});

// Web/dev store: same interface as the SQLite store, kept in memory and
// optionally mirrored to localStorage. shortcut: localStorage caps at a few
// MB, so large realms are dev-only; native uses SQLite.
export function createMemoryStore({ storageKey = null } = {}) {
  let state = emptyState();

  const persist = () => {
    if (!storageKey || typeof localStorage === "undefined") return;
    const serial = {
      ...state,
      cells: [...state.cells.values()],
      discoveries: [...state.discoveries.values()],
      expeditions: [...state.expeditions.values()],
      achievements: [...state.achievements.values()],
      missions: [...state.missions.values()],
      capsules: [...state.capsules.values()],
      buildings: [...state.buildings.values()],
    };
    localStorage.setItem(storageKey, JSON.stringify(serial));
  };

  const load = () => {
    if (!storageKey || typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      state = {
        ...emptyState(),
        ...parsed,
        cells: new Map((parsed.cells ?? []).map((c) => [cellKey(c.x, c.y), c])),
        discoveries: new Map(
          (parsed.discoveries ?? []).map((d) => [cellKey(d.x, d.y), d]),
        ),
        expeditions: new Map((parsed.expeditions ?? []).map((e) => [e.id, e])),
        achievements: new Map(
          (parsed.achievements ?? []).map((a) => [a.code, a]),
        ),
        missions: new Map((parsed.missions ?? []).map((m) => [m.id, m])),
        capsules: new Map((parsed.capsules ?? []).map((c) => [c.id, c])),
        buildings: new Map(
          (parsed.buildings ?? []).map((b) => [cellKey(b.x, b.y), b]),
        ),
      };
    } catch {
      state = emptyState();
    }
  };

  return {
    async init() {
      load();
      // One-time cleanup of nameless procedural rows; see sqlite-store init.
      if (!state.meta.nameless_discoveries_cleared) {
        for (const [key, discovery] of state.discoveries) {
          if (!discovery.name) state.discoveries.delete(key);
        }
        state.meta.nameless_discoveries_cleared = "1";
        persist();
      }
    },
    async getMeta(key) {
      return state.meta[key] ?? null;
    },
    async setMeta(key, value) {
      state.meta[key] = value;
      persist();
    },
    async getPlayer() {
      return state.player
        ? { ...state.player, settings: { ...state.player.settings } }
        : null;
    },
    async savePlayer(player) {
      state.player = {
        createdAt: player.createdAt,
        xp: player.xp ?? 0,
        coins: player.coins ?? 0,
        settings: { ...(player.settings ?? {}) },
      };
      persist();
    },
    async upsertCells(cells) {
      const insertedCells = [];
      const t = nowSec();
      for (const cell of cells) {
        const key = cellKey(cell.x, cell.y);
        const existing = state.cells.get(key);
        if (existing) {
          existing.visit_count += 1;
          existing.first_seen = Math.min(
            existing.first_seen,
            cell.firstSeen ?? t,
          );
        } else {
          const row = {
            x: cell.x,
            y: cell.y,
            first_seen: cell.firstSeen ?? t,
            visit_count: cell.visits ?? 1,
          };
          state.cells.set(key, row);
          insertedCells.push(row);
        }
      }
      persist();
      return { inserted: insertedCells.length, insertedCells };
    },
    async getCellCount() {
      return state.cells.size;
    },
    async getCellsInBox({ minX, maxX, minY, maxY }) {
      const out = [];
      for (const cell of state.cells.values()) {
        if (
          cell.x >= minX &&
          cell.x <= maxX &&
          cell.y >= minY &&
          cell.y <= maxY
        ) {
          out.push({ ...cell });
        }
      }
      return out;
    },
    async getAllCells() {
      return [...state.cells.values()].map((c) => ({ ...c }));
    },
    async addDiscoveries(items) {
      const t = nowSec();
      const inserted = [];
      for (const item of items) {
        const key = cellKey(item.x, item.y);
        if (!state.discoveries.has(key)) {
          const row = {
            x: item.x,
            y: item.y,
            kind: item.kind,
            name: item.name ?? null,
            found_at: item.foundAt ?? t,
          };
          state.discoveries.set(key, row);
          inserted.push(row);
        }
      }
      persist();
      return { inserted };
    },
    async getDiscoveries() {
      return [...state.discoveries.values()].map((d) => ({ ...d }));
    },
    async addBuilding(b) {
      const row = {
        x: b.x,
        y: b.y,
        lat: b.lat,
        lng: b.lng,
        kind: b.kind,
        tier: b.tier,
        created_at: b.createdAt ?? b.created_at ?? nowSec(),
      };
      state.buildings.set(cellKey(b.x, b.y), row);
      persist();
      return { ...row };
    },
    async getBuildings() {
      return [...state.buildings.values()].map((b) => ({ ...b }));
    },
    async removeBuilding({ x, y }) {
      state.buildings.delete(cellKey(x, y));
      persist();
    },
    async addExpedition(expedition) {
      const id = state.nextExpeditionId++;
      state.expeditions.set(id, {
        id,
        started_at: expedition.startedAt,
        ended_at: expedition.endedAt ?? null,
        distance_m: expedition.distanceM ?? 0,
        new_cells: expedition.newCells ?? 0,
        status: expedition.status ?? "active",
      });
      persist();
      return id;
    },
    async updateExpedition(expedition) {
      const existing = state.expeditions.get(expedition.id);
      if (!existing) return;
      Object.assign(existing, {
        ended_at: expedition.endedAt ?? existing.ended_at,
        distance_m: expedition.distanceM ?? existing.distance_m,
        new_cells: expedition.newCells ?? existing.new_cells,
        status: expedition.status ?? existing.status,
      });
      persist();
    },
    async getExpeditions() {
      return [...state.expeditions.values()]
        .sort((a, b) => b.started_at - a.started_at)
        .map((e) => ({ ...e }));
    },
    async getActiveExpedition() {
      const active = [...state.expeditions.values()].find(
        (e) => e.status === "active",
      );
      return active ? { ...active } : null;
    },
    async addTrackPoints(points) {
      for (const point of points) {
        state.trackPoints.push({
          expedition_id: point.expeditionId ?? 0,
          lat: point.lat,
          lng: point.lng,
          accuracy: point.accuracy ?? null,
          speed: point.speed ?? null,
          ts: point.timestamp ?? Date.now(),
        });
      }
      persist();
    },
    async getTrackPoints(expeditionId) {
      return state.trackPoints
        .filter((p) => !expeditionId || p.expedition_id === expeditionId)
        .map((p) => ({ ...p }));
    },
    async unlockAchievements(codes, unlockedAt = nowSec()) {
      const unlocked = [];
      for (const code of codes) {
        if (!state.achievements.has(code)) {
          state.achievements.set(code, { code, unlocked_at: unlockedAt });
          unlocked.push(code);
        }
      }
      persist();
      return unlocked;
    },
    async getAchievements() {
      return [...state.achievements.values()].map((a) => ({ ...a }));
    },
    async getActiveMission() {
      const now = nowSec();
      for (const m of state.missions.values()) {
        if (m.status === "active" && m.expires_at <= now) m.status = "expired";
      }
      const active = [...state.missions.values()]
        .filter((m) => m.status === "active")
        .sort((a, b) => b.id - a.id)[0];
      return active ? { ...active } : null;
    },
    async addMission(mission) {
      const id = state.nextMissionId++;
      const row = {
        id,
        lat: mission.lat,
        lng: mission.lng,
        radius_m: mission.radiusM ?? 30,
        expires_at: mission.expiresAt,
        status: mission.status ?? "active",
        reward_xp: mission.rewardXp ?? 40,
        reward_coins: mission.rewardCoins ?? 10,
        created_at: mission.createdAt ?? nowSec(),
      };
      state.missions.set(id, row);
      persist();
      return { ...row };
    },
    async completeMission(id) {
      const m = state.missions.get(id);
      if (m) m.status = "done";
      persist();
    },
    async expireMissions(now = nowSec()) {
      for (const m of state.missions.values()) {
        if (m.status === "active" && m.expires_at <= now) m.status = "expired";
      }
      persist();
    },
    async addCapsule(capsule) {
      const id = state.nextCapsuleId++;
      const row = {
        id,
        lat: capsule.lat,
        lng: capsule.lng,
        photo_path: capsule.photoPath,
        note: capsule.note ?? null,
        created_at: capsule.createdAt ?? nowSec(),
      };
      state.capsules.set(id, row);
      persist();
      return { ...row };
    },
    async getCapsules() {
      return [...state.capsules.values()].map((c) => ({ ...c }));
    },
    async exportAll() {
      const player = state.player
        ? { ...state.player, settings: { ...state.player.settings } }
        : null;
      return {
        cells: [...state.cells.values()].map((c) => ({ ...c })),
        player,
        settings: player?.settings ?? {},
        expeditions: [...state.expeditions.values()].map((e) => ({ ...e })),
        discoveries: [...state.discoveries.values()].map((d) => ({ ...d })),
        achievements: [...state.achievements.values()].map((a) => ({ ...a })),
        missions: [...state.missions.values()].map((m) => ({ ...m })),
        capsules: [...state.capsules.values()].map((c) => ({ ...c })),
        buildings: [...state.buildings.values()].map((b) => ({ ...b })),
      };
    },
    async replaceAll(data) {
      state = emptyState();
      state.player = data.player
        ? {
            createdAt:
              data.player.createdAt ?? data.player.created_at ?? nowSec(),
            xp: data.player.xp ?? 0,
            coins: data.player.coins ?? 0,
            settings: {
              ...DEFAULT_SETTINGS,
              ...(data.settings ?? {}),
              ...(data.player.settings ?? {}),
            },
          }
        : null;
      for (const cell of data.cells ?? []) {
        state.cells.set(cellKey(cell.x, cell.y), {
          x: cell.x,
          y: cell.y,
          first_seen: cell.first_seen ?? cell.firstSeen ?? nowSec(),
          visit_count: cell.visit_count ?? cell.visits ?? 1,
        });
      }
      for (const d of data.discoveries ?? []) {
        state.discoveries.set(cellKey(d.x, d.y), {
          x: d.x,
          y: d.y,
          kind: d.kind,
          name: d.name ?? null,
          found_at: d.found_at ?? d.foundAt ?? nowSec(),
        });
      }
      for (const e of data.expeditions ?? []) {
        const id = e.id ?? state.nextExpeditionId++;
        state.nextExpeditionId = Math.max(state.nextExpeditionId, id + 1);
        state.expeditions.set(id, {
          id,
          started_at: e.started_at ?? e.startedAt,
          ended_at: e.ended_at ?? e.endedAt ?? null,
          distance_m: e.distance_m ?? e.distanceM ?? 0,
          new_cells: e.new_cells ?? e.newCells ?? 0,
          status: e.status ?? "finished",
        });
      }
      for (const a of data.achievements ?? []) {
        state.achievements.set(a.code, {
          code: a.code,
          unlocked_at: a.unlocked_at ?? a.unlockedAt ?? nowSec(),
        });
      }
      for (const m of data.missions ?? []) {
        const id = m.id ?? state.nextMissionId++;
        state.nextMissionId = Math.max(state.nextMissionId, id + 1);
        state.missions.set(id, { ...m, id });
      }
      for (const c of data.capsules ?? []) {
        const id = c.id ?? state.nextCapsuleId++;
        state.nextCapsuleId = Math.max(state.nextCapsuleId, id + 1);
        state.capsules.set(id, { ...c, id });
      }
      for (const b of data.buildings ?? []) {
        state.buildings.set(cellKey(b.x, b.y), {
          x: b.x,
          y: b.y,
          lat: b.lat,
          lng: b.lng,
          kind: b.kind,
          tier: b.tier,
          created_at: b.created_at ?? b.createdAt ?? nowSec(),
        });
      }
      persist();
    },
    async wipe() {
      state = emptyState();
      persist();
    },
    // Test/debug helper.
    _state: () => state,
    _cellFromKey: keyToCell,
  };
}
