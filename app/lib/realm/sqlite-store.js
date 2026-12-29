import { DDL, SCHEMA_VERSION, DEFAULT_SETTINGS } from "./schema.js";

const nowSec = () => Math.floor(Date.now() / 1000);

const changesOf = (result) => {
  const value = result?.changes?.changes ?? result?.changes ?? 0;
  return Number(value) || 0;
};
const lastIdOf = (result) => Number(result?.changes?.lastId ?? 0) || 0;

// Native production store over @capacitor-community/sqlite. Mirrors
// createMemoryStore's interface exactly; the repository is shared.
export function createSqliteStore(connection) {
  const query = (sql, values = []) =>
    connection.query(sql, values).then((res) => res.values ?? []);
  const run = (sql, values = []) => connection.run(sql, values, false);
  const exec = (sql) => connection.execute(sql, false);

  // The plugin runs each call on its own native thread, so a stats refresh or
  // the auto-resume write can overlap a GPS-fix transaction and the loser gets
  // SQLITE_BUSY ("database is locked"). Run one store operation at a time.
  let pending = Promise.resolve();
  const serialize =
    (fn) =>
    (...args) => {
      const result = pending.then(() => fn(...args));
      pending = result.catch(() => {});
      return result;
    };

  const isBusy = (error) =>
    /database is locked|SQLITE_BUSY|code 5/i.test(error?.message ?? "");

  // A reload can leave a write transaction open briefly; retrying past the
  // busy window avoids surfacing that as a lost fix. shortcut: 3 tries, ~1.2s.
  async function transaction(fn) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await connection.beginTransaction();
        try {
          const result = await fn();
          await connection.commitTransaction();
          return result;
        } catch (error) {
          await connection.rollbackTransaction().catch(() => {});
          throw error;
        }
      } catch (error) {
        if (attempt >= 2 || !isBusy(error)) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 250 * (attempt + 1)),
        );
      }
    }
  }

  async function getPlayer() {
    const rows = await query(
      "SELECT created_at, xp, coins, settings_json FROM player WHERE id = 1",
    );
    const row = rows[0];
    if (!row) return null;
    let settings;
    try {
      settings = row.settings_json ? JSON.parse(row.settings_json) : {};
    } catch {
      settings = {};
    }
    return {
      createdAt: Number(row.created_at),
      xp: Number(row.xp) || 0,
      coins: Number(row.coins) || 0,
      settings: { ...DEFAULT_SETTINGS, ...settings },
    };
  }

  const store = {
    async init() {
      for (const sql of DDL) await exec(sql);
      try {
        await run("ALTER TABLE discoveries ADD COLUMN name TEXT");
      } catch {
        // column already exists
      }
      // Old procedural rows (camp, chest, tavern...) are nameless. Nameless
      // real woods/rivers are valid now, so delete the old rows once before
      // they can resurface as discoveries.
      const cleared = await query(
        "SELECT value FROM realm_meta WHERE key = 'nameless_discoveries_cleared'",
      );
      if (!cleared.length) {
        await run("DELETE FROM discoveries WHERE name IS NULL");
        await run(
          "INSERT OR REPLACE INTO realm_meta (key, value) VALUES ('nameless_discoveries_cleared', '1')",
        );
      }
      try {
        await exec("PRAGMA journal_mode = WAL");
      } catch {
        // Some plugin versions reject PRAGMA through execute(); not fatal.
      }
      try {
        // Wait out a lock left by a previous webview instead of failing the
        // whole GPS fix with SQLITE_BUSY.
        await exec("PRAGMA busy_timeout = 5000");
      } catch {
        // Best effort; the transaction retry below covers older plugin builds.
      }
      const version = await query(
        "SELECT value FROM realm_meta WHERE key = 'schema_version'",
      );
      if (!version.length) {
        await run(
          "INSERT OR REPLACE INTO realm_meta (key, value) VALUES ('schema_version', ?)",
          [String(SCHEMA_VERSION)],
        );
      }
    },

    getMeta: async (key) => {
      const rows = await query("SELECT value FROM realm_meta WHERE key = ?", [
        key,
      ]);
      return rows[0]?.value ?? null;
    },
    setMeta: (key, value) =>
      run("INSERT OR REPLACE INTO realm_meta (key, value) VALUES (?, ?)", [
        key,
        String(value),
      ]),

    getPlayer,
    savePlayer: (player) =>
      run(
        `INSERT OR REPLACE INTO player (id, created_at, xp, coins, settings_json)
         VALUES (1, ?, ?, ?, ?)`,
        [
          player.createdAt ?? nowSec(),
          player.xp ?? 0,
          player.coins ?? 0,
          JSON.stringify(player.settings ?? DEFAULT_SETTINGS),
        ],
      ),

    // A drained backlog can carry thousands of unique cells. One INSERT per
    // cell meant thousands of native round trips per fix and the map froze
    // behind them. Read the existing keys once, then insert the new ones in
    // multi-row chunks. shortcut: visit_count stops incrementing on re-visits
    // (nothing reads it); add a batch UPDATE if it ever becomes a stat.
    upsertCells: (cells) =>
      transaction(async () => {
        const unique = new Map();
        for (const cell of cells) unique.set(`${cell.x}:${cell.y}`, cell);
        if (!unique.size) return { inserted: 0, insertedCells: [] };

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (const cell of unique.values()) {
          if (cell.x < minX) minX = cell.x;
          if (cell.x > maxX) maxX = cell.x;
          if (cell.y < minY) minY = cell.y;
          if (cell.y > maxY) maxY = cell.y;
        }
        const existing = new Set(
          (
            await query(
              `SELECT x, y FROM explored_cells
               WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?`,
              [minX, maxX, minY, maxY],
            )
          ).map((row) => `${row.x}:${row.y}`),
        );

        const t = nowSec();
        const insertedCells = [];
        for (const [key, cell] of unique) {
          if (existing.has(key)) continue;
          insertedCells.push({
            x: cell.x,
            y: cell.y,
            first_seen: cell.firstSeen ?? cell.first_seen ?? t,
            visit_count: cell.visits ?? cell.visit_count ?? 1,
          });
        }

        // 200 rows × 4 values keeps the statement under SQLite's 999 params.
        for (let i = 0; i < insertedCells.length; i += 200) {
          const chunk = insertedCells.slice(i, i + 200);
          await run(
            `INSERT OR IGNORE INTO explored_cells (x, y, first_seen, visit_count)
             VALUES ${chunk.map(() => "(?, ?, ?, ?)").join(", ")}`,
            chunk.flatMap((cell) => [
              cell.x,
              cell.y,
              cell.first_seen,
              cell.visit_count,
            ]),
          );
        }
        return { inserted: insertedCells.length, insertedCells };
      }),

    getCellCount: async () =>
      Number(
        (await query("SELECT COUNT(*) AS n FROM explored_cells"))[0]?.n ?? 0,
      ),
    getCellsInBox: ({ minX, maxX, minY, maxY }) =>
      query(
        `SELECT x, y, first_seen, visit_count FROM explored_cells
         WHERE x BETWEEN ? AND ? AND y BETWEEN ? AND ?`,
        [minX, maxX, minY, maxY],
      ),
    getAllCells: () =>
      query("SELECT x, y, first_seen, visit_count FROM explored_cells"),

    addDiscoveries: (items) =>
      transaction(async () => {
        const t = nowSec();
        const inserted = [];
        for (const item of items) {
          const result = await run(
            `INSERT OR IGNORE INTO discoveries (x, y, kind, name, found_at)
             VALUES (?, ?, ?, ?, ?)`,
            [
              item.x,
              item.y,
              item.kind,
              item.name ?? null,
              item.foundAt ?? item.found_at ?? t,
            ],
          );
          if (changesOf(result) > 0)
            inserted.push({
              ...item,
              found_at: item.foundAt ?? item.found_at ?? t,
            });
        }
        return { inserted };
      }),
    getDiscoveries: () =>
      query(
        "SELECT x, y, kind, name, found_at FROM discoveries ORDER BY found_at DESC",
      ),

    addBuilding: async (b) => {
      const createdAt = b.createdAt ?? b.created_at ?? nowSec();
      await run(
        `INSERT INTO buildings (x, y, lat, lng, kind, tier, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [b.x, b.y, b.lat, b.lng, b.kind, b.tier, createdAt],
      );
      return { ...b, created_at: createdAt };
    },
    getBuildings: () =>
      query(
        "SELECT x, y, lat, lng, kind, tier, created_at FROM buildings ORDER BY created_at DESC",
      ),
    removeBuilding: ({ x, y }) =>
      run("DELETE FROM buildings WHERE x = ? AND y = ?", [x, y]),

    addExpedition: async (expedition) => {
      const result = await run(
        `INSERT INTO expeditions (started_at, ended_at, distance_m, new_cells, status)
         VALUES (?, ?, ?, ?, ?)`,
        [
          expedition.startedAt ?? expedition.started_at ?? nowSec(),
          expedition.endedAt ?? expedition.ended_at ?? null,
          expedition.distanceM ?? expedition.distance_m ?? 0,
          expedition.newCells ?? expedition.new_cells ?? 0,
          expedition.status ?? "active",
        ],
      );
      return lastIdOf(result);
    },
    updateExpedition: (expedition) =>
      run(
        `UPDATE expeditions
         SET ended_at = ?, distance_m = ?, new_cells = ?, status = ?
         WHERE id = ?`,
        [
          expedition.endedAt ?? expedition.ended_at ?? null,
          expedition.distanceM ?? expedition.distance_m ?? 0,
          expedition.newCells ?? expedition.new_cells ?? 0,
          expedition.status ?? "finished",
          expedition.id,
        ],
      ),
    getExpeditions: () =>
      query(
        "SELECT id, started_at, ended_at, distance_m, new_cells, status FROM expeditions ORDER BY started_at DESC",
      ),
    getActiveExpedition: async () => {
      const rows = await query(
        "SELECT id, started_at, ended_at, distance_m, new_cells, status FROM expeditions WHERE status = 'active' ORDER BY started_at DESC LIMIT 1",
      );
      return rows[0] ?? null;
    },

    addTrackPoints: (points) =>
      transaction(async () => {
        // Same reason as upsertCells: a drained backlog is hundreds of points
        // and one INSERT per point was the other half of the post-drive lag.
        // 160 rows × 6 values stays under SQLite's 999 params.
        for (let i = 0; i < points.length; i += 160) {
          const chunk = points.slice(i, i + 160);
          await run(
            `INSERT INTO track_points (expedition_id, lat, lng, accuracy, speed, ts)
             VALUES ${chunk.map(() => "(?, ?, ?, ?, ?, ?)").join(", ")}`,
            chunk.flatMap((point) => [
              point.expeditionId ?? point.expedition_id ?? 0,
              point.lat,
              point.lng,
              point.accuracy ?? null,
              point.speed ?? null,
              point.timestamp ?? point.ts ?? Date.now(),
            ]),
          );
        }
      }),
    getTrackPoints: (expeditionId) =>
      expeditionId
        ? query(
            "SELECT * FROM track_points WHERE expedition_id = ? ORDER BY ts",
            [expeditionId],
          )
        : query("SELECT * FROM track_points ORDER BY ts"),

    unlockAchievements: async (codes, unlockedAt = nowSec()) => {
      const unlocked = [];
      for (const code of codes) {
        const result = await run(
          "INSERT OR IGNORE INTO achievements (code, unlocked_at) VALUES (?, ?)",
          [code, unlockedAt],
        );
        if (changesOf(result) > 0) unlocked.push(code);
      }
      return unlocked;
    },
    getAchievements: () =>
      query("SELECT code, unlocked_at FROM achievements ORDER BY unlocked_at"),

    getActiveMission: async () => {
      const rows = await query(
        "SELECT * FROM missions WHERE status = 'active' ORDER BY id DESC LIMIT 1",
      );
      return rows[0] ?? null;
    },
    addMission: async (mission) => {
      const result = await run(
        `INSERT INTO missions (lat, lng, radius_m, expires_at, status, reward_xp, reward_coins, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          mission.lat,
          mission.lng,
          mission.radiusM ?? 30,
          mission.expiresAt,
          mission.status ?? "active",
          mission.rewardXp ?? 40,
          mission.rewardCoins ?? 10,
          mission.createdAt ?? nowSec(),
        ],
      );
      return { id: lastIdOf(result), ...mission };
    },
    completeMission: (id) =>
      run("UPDATE missions SET status = 'done' WHERE id = ?", [id]),
    expireMissions: (now = nowSec()) =>
      run(
        "UPDATE missions SET status = 'expired' WHERE status = 'active' AND expires_at <= ?",
        [now],
      ),

    addCapsule: async (capsule) => {
      const result = await run(
        `INSERT INTO capsules (lat, lng, photo_path, note, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          capsule.lat,
          capsule.lng,
          capsule.photoPath,
          capsule.note ?? null,
          capsule.createdAt ?? nowSec(),
        ],
      );
      return { id: lastIdOf(result), ...capsule };
    },
    getCapsules: () =>
      query(
        "SELECT id, lat, lng, photo_path, note, created_at FROM capsules ORDER BY created_at DESC",
      ),

    exportAll: async () => {
      const player = await getPlayer();
      return {
        cells: await query(
          "SELECT x, y, first_seen, visit_count FROM explored_cells",
        ),
        player,
        settings: player?.settings ?? {},
        expeditions: await query(
          "SELECT id, started_at, ended_at, distance_m, new_cells, status FROM expeditions",
        ),
        discoveries: await query(
          "SELECT x, y, kind, name, found_at FROM discoveries",
        ),
        achievements: await query("SELECT code, unlocked_at FROM achievements"),
        missions: await query("SELECT * FROM missions"),
        capsules: await query("SELECT * FROM capsules"),
        buildings: await query(
          "SELECT x, y, lat, lng, kind, tier, created_at FROM buildings",
        ),
      };
    },

    replaceAll: (data) =>
      transaction(async () => {
        for (const table of [
          "track_points",
          "explored_cells",
          "discoveries",
          "achievements",
          "expeditions",
          "missions",
          "capsules",
          "buildings",
          "player",
        ]) {
          await exec(`DELETE FROM ${table}`);
        }
        if (data.player) {
          await run(
            `INSERT OR REPLACE INTO player (id, created_at, xp, coins, settings_json)
             VALUES (1, ?, ?, ?, ?)`,
            [
              data.player.createdAt ?? data.player.created_at ?? nowSec(),
              data.player.xp ?? 0,
              data.player.coins ?? 0,
              JSON.stringify(
                data.player.settings ?? data.settings ?? DEFAULT_SETTINGS,
              ),
            ],
          );
        }
        for (const cell of data.cells ?? []) {
          await run(
            `INSERT OR REPLACE INTO explored_cells (x, y, first_seen, visit_count)
             VALUES (?, ?, ?, ?)`,
            [
              cell.x,
              cell.y,
              cell.first_seen ?? cell.firstSeen ?? nowSec(),
              cell.visit_count ?? cell.visits ?? 1,
            ],
          );
        }
        for (const d of data.discoveries ?? []) {
          await run(
            `INSERT OR REPLACE INTO discoveries (x, y, kind, name, found_at)
             VALUES (?, ?, ?, ?, ?)`,
            [
              d.x,
              d.y,
              d.kind,
              d.name ?? null,
              d.found_at ?? d.foundAt ?? nowSec(),
            ],
          );
        }
        for (const e of data.expeditions ?? []) {
          await run(
            `INSERT OR REPLACE INTO expeditions (id, started_at, ended_at, distance_m, new_cells, status)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              e.id ?? null,
              e.started_at ?? e.startedAt ?? nowSec(),
              e.ended_at ?? e.endedAt ?? null,
              e.distance_m ?? e.distanceM ?? 0,
              e.new_cells ?? e.newCells ?? 0,
              e.status ?? "finished",
            ],
          );
        }
        for (const a of data.achievements ?? []) {
          await run(
            "INSERT OR REPLACE INTO achievements (code, unlocked_at) VALUES (?, ?)",
            [a.code, a.unlocked_at ?? a.unlockedAt ?? nowSec()],
          );
        }
        for (const m of data.missions ?? []) {
          await run(
            `INSERT OR REPLACE INTO missions (id, lat, lng, radius_m, expires_at, status, reward_xp, reward_coins, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              m.id ?? null,
              m.lat,
              m.lng,
              m.radius_m ?? m.radiusM ?? 30,
              m.expires_at ?? m.expiresAt,
              m.status ?? "active",
              m.reward_xp ?? m.rewardXp ?? 40,
              m.reward_coins ?? m.rewardCoins ?? 10,
              m.created_at ?? m.createdAt ?? nowSec(),
            ],
          );
        }
        for (const c of data.capsules ?? []) {
          await run(
            `INSERT OR REPLACE INTO capsules (id, lat, lng, photo_path, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              c.id ?? null,
              c.lat,
              c.lng,
              c.photo_path ?? c.photoPath,
              c.note ?? null,
              c.created_at ?? c.createdAt ?? nowSec(),
            ],
          );
        }
        for (const b of data.buildings ?? []) {
          await run(
            `INSERT OR REPLACE INTO buildings (x, y, lat, lng, kind, tier, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              b.x,
              b.y,
              b.lat,
              b.lng,
              b.kind,
              b.tier,
              b.created_at ?? b.createdAt ?? nowSec(),
            ],
          );
        }
      }),

    wipe: () =>
      transaction(async () => {
        for (const table of [
          "track_points",
          "explored_cells",
          "discoveries",
          "achievements",
          "expeditions",
          "missions",
          "capsules",
          "buildings",
          "player",
          "realm_meta",
        ]) {
          await exec(`DELETE FROM ${table}`);
        }
      }),
  };

  for (const key of Object.keys(store)) {
    if (typeof store[key] === "function") store[key] = serialize(store[key]);
  }
  return store;
}
