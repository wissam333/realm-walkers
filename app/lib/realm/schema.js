export const SCHEMA_VERSION = 1;

export const DDL = [
  `CREATE TABLE IF NOT EXISTS realm_meta (
    key TEXT PRIMARY KEY,
    value TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS explored_cells (
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    first_seen INTEGER NOT NULL,
    visit_count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (x, y)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS track_points (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expedition_id INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    accuracy REAL,
    speed REAL,
    ts INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS expeditions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    distance_m REAL NOT NULL DEFAULT 0,
    new_cells INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active'
  )`,
  `CREATE TABLE IF NOT EXISTS player (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    created_at INTEGER NOT NULL,
    xp INTEGER NOT NULL DEFAULT 0,
    coins INTEGER NOT NULL DEFAULT 0,
    settings_json TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS achievements (
    code TEXT PRIMARY KEY,
    unlocked_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS discoveries (
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    kind TEXT NOT NULL,
    name TEXT,
    found_at INTEGER NOT NULL,
    PRIMARY KEY (x, y)
  ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS missions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    radius_m REAL NOT NULL DEFAULT 30,
    expires_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    reward_xp INTEGER NOT NULL DEFAULT 40,
    reward_coins INTEGER NOT NULL DEFAULT 10,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS capsules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    photo_path TEXT NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS buildings (
    x INTEGER NOT NULL,
    y INTEGER NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    kind TEXT NOT NULL,
    tier TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (x, y)
  ) WITHOUT ROWID`,
  `CREATE INDEX IF NOT EXISTS idx_track_points_expedition
    ON track_points (expedition_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expeditions_status
    ON expeditions (status)`,
  `CREATE INDEX IF NOT EXISTS idx_missions_status
    ON missions (status)`,
];

export const DEFAULT_SETTINGS = {
  revealRadius: 35,
  mapPack: null,
  haptics: true,
  lowPower: false,
};
