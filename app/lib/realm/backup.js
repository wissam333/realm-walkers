import { TIER_ORDER } from "./buildings.js";

export const REALM_MAGIC = "realmwalkers.realm";
export const REALM_VERSION = 1;

function checksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

const cellId = (cell) => `${cell.x},${cell.y}`;

export function serializeRealm(data) {
  const payload = {
    cells: data.cells ?? [],
    player: data.player ?? null,
    settings: data.settings ?? {},
    expeditions: data.expeditions ?? [],
    discoveries: data.discoveries ?? [],
    achievements: data.achievements ?? [],
    buildings: data.buildings ?? [],
  };
  const body = {
    magic: REALM_MAGIC,
    version: REALM_VERSION,
    exportedAt: new Date().toISOString(),
    checksum: checksum(JSON.stringify(payload)),
    data: payload,
  };
  return JSON.stringify(body);
}

export function parseRealm(text) {
  let body;
  try {
    body = JSON.parse(typeof text === "string" ? text : String(text));
  } catch {
    throw new Error("This is not a RealmWalkers backup file.");
  }
  if (!body || body.magic !== REALM_MAGIC) {
    throw new Error("This is not a RealmWalkers backup file.");
  }
  if (body.version !== REALM_VERSION) {
    throw new Error(`Unsupported backup version: ${body.version}`);
  }
  if (!body.data || checksum(JSON.stringify(body.data)) !== body.checksum) {
    throw new Error("This backup file is damaged (checksum mismatch).");
  }
  return body;
}

export function mergeRealm(a, b) {
  const cells = new Map();
  for (const cell of [...(a.cells ?? []), ...(b.cells ?? [])]) {
    const id = cellId(cell);
    const existing = cells.get(id);
    if (!existing) {
      cells.set(id, { ...cell });
    } else {
      existing.first_seen = Math.min(existing.first_seen, cell.first_seen);
      existing.visit_count = Math.max(
        existing.visit_count ?? 1,
        cell.visit_count ?? 1,
      );
    }
  }

  const discoveries = new Map();
  for (const item of [...(a.discoveries ?? []), ...(b.discoveries ?? [])]) {
    const id = cellId(item);
    const existing = discoveries.get(id);
    if (!existing) {
      discoveries.set(id, { ...item });
    } else if (item.found_at < existing.found_at) {
      discoveries.set(id, { ...existing, ...item, found_at: item.found_at });
    } else if (!existing.name && item.name) {
      discoveries.set(id, { ...existing, name: item.name });
    }
  }

  const achievements = new Map();
  for (const item of [...(a.achievements ?? []), ...(b.achievements ?? [])]) {
    const existing = achievements.get(item.code);
    achievements.set(item.code, {
      code: item.code,
      unlocked_at: Math.min(
        existing?.unlocked_at ?? item.unlocked_at,
        item.unlocked_at,
      ),
    });
  }

  const expeditions = new Map();
  for (const item of [...(a.expeditions ?? []), ...(b.expeditions ?? [])]) {
    expeditions.set(item.started_at, { ...item });
  }

  const buildings = new Map();
  for (const item of [...(a.buildings ?? []), ...(b.buildings ?? [])]) {
    const id = cellId(item);
    const existing = buildings.get(id);
    if (!existing) {
      buildings.set(id, { ...item });
      continue;
    }
    const first =
      (item.created_at ?? Infinity) < (existing.created_at ?? Infinity)
        ? item
        : existing;
    const tier =
      TIER_ORDER.indexOf(item.tier) > TIER_ORDER.indexOf(existing.tier)
        ? item.tier
        : existing.tier;
    buildings.set(id, { ...first, tier });
  }

  const playerA = a.player ?? {};
  const playerB = b.player ?? {};
  const player = {
    ...playerA,
    ...playerB,
    created_at: Math.min(playerA.created_at ?? Infinity, playerB.created_at ?? Infinity),
    xp: Math.max(playerA.xp ?? 0, playerB.xp ?? 0),
    coins: Math.max(playerA.coins ?? 0, playerB.coins ?? 0),
    settings: { ...(playerA.settings ?? {}), ...(playerB.settings ?? {}) },
  };
  if (!Number.isFinite(player.created_at)) delete player.created_at;

  return {
    cells: [...cells.values()].sort((x, y) => x.first_seen - y.first_seen),
    discoveries: [...discoveries.values()],
    achievements: [...achievements.values()],
    expeditions: [...expeditions.values()],
    buildings: [...buildings.values()],
    player,
    settings: { ...(a.settings ?? {}), ...(b.settings ?? {}) },
  };
}
