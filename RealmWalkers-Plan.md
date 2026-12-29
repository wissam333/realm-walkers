# RealmWalkers: Offline Fog-of-War RPG Overworld

**Version 1 is a fully offline, Android-only, free, sideloaded game built for Syria.**
Walk, ride, or travel in the real world and your GPS pushes back the fog on a medieval-fantasy map. No accounts, no server, no internet.

---

## 1. Product Decisions (locked)

| Decision | Choice |
|---|---|
| Platform | Android only (no iOS) |
| Distribution | Sideloaded APK (Telegram, WhatsApp, GitHub Releases, direct file share). No Play Store |
| Cost | Everything free: free tools, free map data, no paid plugins, no backend bills |
| Target market | Syria (Arabic UI, RTL, unreliable/expensive internet) |
| v1 connectivity | **Fully offline.** No Supabase, no cloud, no login |
| Extras | Optional and later. Maybe never |

**Guiding principle:** v1 is one thing done well: *reliable offline exploration with a satisfying fog reveal.*

---

## 2. Tech Stack (all free)

* **App shell:** Nuxt 3/4 (SPA mode, `ssr: false`) + Capacitor (Android)
* **UI:** SCSS (avoid deprecated color functions), Nuxt Icon, VueUse
* **i18n:** `@nuxtjs/i18n`, Arabic (RTL) default + English
* **Map engine:** MapLibre GL JS with a custom dark-fantasy style
* **Offline basemap:** PMTiles (single-file vector tile archive) built from OpenStreetMap data, read locally via the `pmtiles` JS protocol
* **Local database:** SQLite via `@capacitor-community/sqlite`
* **Background tracking:** native Android **foreground service** (`location` type). Use a free plugin (`@capacitor-community/background-geolocation` or `@capgo/background-geolocation`) or a small custom native plugin. See the spike in section 10
* **Fog rendering:** Canvas overlay, chunked
* **Backend:** none

---

## 3. Background Tracking ("Pocket Mode")

### 3.1 What the user does
Open the game, tap **Start Expedition**, lock the screen, put the phone in a pocket, and walk.

### 3.2 How it works
* Tapping Start launches a native Android **foreground service** with a persistent notification ("RealmWalkers: Scouting the realm...").
* The service receives GPS fixes, applies the filters (section 5), and **writes valid fixes to SQLite natively**, not through the webview. The webview may be frozen with the screen off, so the native side must own the writes.
* When the app is reopened, the UI loads the stored data and redraws the fog.

### 3.3 Screen-off is normal and supported
Locking the screen is the standard case for foreground services and works well when set up properly. The real risk is **OEM battery killers** (Xiaomi/MIUI, Huawei, Samsung, OnePlus, Oppo, Realme, Vivo), which may kill the service anyway.

### 3.4 Reliability checklist
1. Request fine location, then "Allow all the time" (background) location, with a clear explanation screen first.
2. Request notification permission (Android 13+), required to show the foreground notification.
3. Declare `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_LOCATION` permissions and the `location` service type (Android 14+).
4. **Onboarding step: battery optimization.** Send the user to "Don't optimize / Unrestricted" battery for the app.
5. Brand-specific guide screen: Autostart, "Lock in recents", "Allow background activity". Reference: dontkillmyapp.com for per-brand steps.
6. **Unexpected-stop detector:** if an expedition is marked active but the last fix is old when the app reopens, show "Tracking may have stopped while the app was closed" and offer to restart.
7. Use `FusedLocationProvider` with a sensible interval (e.g., 3-5 s walking) and a partial wake lock held only while the service runs.
8. Restart tracking after reboot only if the user opted in (optional).

### 3.5 Force-close behavior
Swiping the app away may or may not stop the service depending on the phone. Treat this as **"may stop"**, not guaranteed either way. Because every fix is written immediately, nothing already collected is lost.

---

## 4. Fog-of-War Engine

### 4.1 Grid
Use a deterministic slippy-map grid, **z19 or z20**.

> Note on sizes: at the equator a z19 tile is about 76 m wide and a z20 tile about 38 m; at Syria's latitude (about 33-36 N) multiply by about 0.8, so roughly **z19 is about 62 m and z20 is about 31 m**. Using **z20 for the reveal grid** gives a nice street-level feel.

### 4.2 Radius reveal (important)
Don't reveal only the single cell containing the user. On every valid fix, reveal all cells within a **reveal radius (default 30-40 m, configurable)**. This way walking down a street clears a street-shaped path and brushing a cell edge doesn't reveal a lot of land.

### 4.3 Cell data
Store integers, not lat/lng:

```
z (fixed, can be implicit), x, y
```

Pack `(x, y)` into one integer key per z when possible (e.g., `key = x * 2^21 + y` for z20, which fits safely in a JS/SQLite 64-bit int).

### 4.4 Rendering at scale
* Do **not** redraw every explored cell on one big canvas.
* Chunk the world into coarser tiles (e.g., one bitmap per **z14** tile, which holds 64x64 cells at z20) and keep a bitmap/bitset per chunk.
* Render only the chunks in the viewport, as an overlay: opaque dark fog with revealed cells punched out (`destination-out`).
* Soft edges: blur or feather the revealed boundary for a "mist clearing" look.
* Re-render only dirty chunks when new cells are revealed.
* Keep an in-memory chunk cache with LRU eviction.

### 4.5 Fog cosmetics (cheap and effective)
* Animated slow-drifting mist texture in unexplored areas.
* Slightly desaturated/"unknown" map under the fog, fully colored where revealed.
* Partial reveal of a faint outline in a ring just outside the explored area (hints of terrain).

---

## 5. GPS Quality Filters

Run these natively in the service (and mirror them in JS for the web dev build):

1. **Accuracy gate:** discard fixes with `accuracy > 30-35 m`.
2. **Minimum movement:** process only when moved >= 10-15 m from the last valid point (reduces jitter and battery use).
3. **Speed filter using time deltas:** compute `distance / (t2 - t1)`; discard if above the cap (e.g., 140 km/h) or physically implausible.
4. **Mock-location check:** reject fixes flagged `isMock` / `isFromMockProvider` (anti-cheat).
5. **Stationary jitter:** if recent fixes are all within the accuracy circle, treat the user as standing still.
6. **Cold start grace:** ignore the first fix(es) until accuracy stabilizes ("Waiting for GPS..." state).
7. Optional smoothing: simple Kalman or weighted average over the last 2-3 valid fixes.
8. **Interpolation:** if two consecutive valid fixes are far apart (vehicle), reveal along the line between them so travel by road clears a continuous path.

Offline note: GPS works without internet. Without A-GPS, a cold start can take longer (often under a minute or a few minutes outdoors). Show a clear "Waiting for GPS..." state.

---

## 6. Offline Basemap for Syria

This is the main non-GPS risk. A blank map under the fog makes exploration feel broken.

### 6.1 Approach
* Build or download an **OpenStreetMap extract for Syria** and convert it to a **PMTiles** vector tile file (Protomaps provides tooling; Planetiler can also generate vector tiles from OSM extracts).
* Keep the zoom range limited (e.g., z0-z16 vector, with overzoom for z17-z20) to keep file size down.
* Style it with a **custom dark-fantasy MapLibre style**: parchment/ink palette, simplified roads, water, forests/parks, building footprints at high zoom only.
* Serve the file locally: bundle with the app or let the user import it from device storage.

### 6.2 Delivery options (pick for v1)
| Option | Pros | Cons |
|---|---|---|
| Bundle map in APK | Works instantly | Larger APK; limits for sharing via messengers |
| **Separate map file** (recommended) | Small APK ("lite"), map shared via file transfer | One extra step for the user |
| Regional packs (Damascus, Aleppo, Homs, Latakia, etc.) | Smaller downloads | More packaging work |

Recommended: ship a **lite APK** plus **map pack files** (per governorate or whole country), distributed via the same channels as the APK. The app has a "Import map pack" screen.

### 6.3 Map-less fallback mode
If no map pack is loaded, the game still works: parchment-style background with revealed cells, a simple grid, and the user's trail. Exploration is never blocked.

### 6.4 Arabic labels
Include Arabic names in the tiles (OSM `name:ar`) and use an Arabic-capable font in the map style glyphs.

### 6.5 Data licensing
OpenStreetMap data is free under ODbL, which requires attribution. Show "© OpenStreetMap contributors" in an About screen.

---

## 7. Local Data Model (SQLite)

```sql
-- Explored cells (reveal grid, fixed zoom, e.g. z20)
CREATE TABLE IF NOT EXISTS explored_cells (
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,      -- unix seconds
  visit_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (x, y)
) WITHOUT ROWID;

-- Optional raw trail (can be thinned or capped)
CREATE TABLE IF NOT EXISTS track_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expedition_id INTEGER NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy REAL,
  speed REAL,
  ts INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS expeditions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  distance_m REAL DEFAULT 0,
  new_cells INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active'  -- active | finished | interrupted
);

CREATE TABLE IF NOT EXISTS player (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  created_at INTEGER NOT NULL,
  xp INTEGER NOT NULL DEFAULT 0,
  coins INTEGER NOT NULL DEFAULT 0,
  settings_json TEXT
);

CREATE TABLE IF NOT EXISTS achievements (
  code TEXT PRIMARY KEY,
  unlocked_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS discoveries (   -- procedural landmarks the player has found
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  kind TEXT NOT NULL,
  found_at INTEGER NOT NULL,
  PRIMARY KEY (x, y)
);
```

Notes:
* Use WAL mode and batched transactions for write performance.
* Cap or thin `track_points` (e.g., keep one point per 10-20 m) so the DB stays small. Hundreds of thousands of `explored_cells` rows per active player is expected and fine with integer keys.
* Add a `schema_version` pragma and migration code from day one.

---

## 8. Game Layer (offline, no server)

### 8.1 Progress and stats
* Area revealed (km2), cell count, distance walked, expedition count, longest expedition, active days, streak.
* Per-expedition summary screen ("You uncovered 1.2 km2 and 38 new cells").

### 8.2 Ranks and XP
XP from new cells, distance, and discoveries. Rank titles in Arabic/English: Wanderer, Scout, Ranger, Pathfinder, Realm Walker, and so on.

### 8.3 Procedural landmarks (no server needed)
Use a seeded hash of the cell's `(x, y)` plus a global world seed to decide, deterministically, whether a cell holds a landmark: ruin, shrine, tavern, chest, camp, tower. The same place always gives the same result for everyone, with zero data download. Revealing the cell "discovers" it and records it in `discoveries`, awarding XP or coins. Tune rarity so landmarks feel special (e.g., about 1 per few hundred cells), and keep them off roads/water if map data allows.

### 8.4 Achievements (local)
First step, first 1 km, first 10 km, 100 cells, night explorer, 7-day streak, "visited N different neighborhoods," and so on.

### 8.5 Coins
Earned from discoveries and milestones. Spent on cosmetics only: fog style, banner colors, avatar marker, rank frame. No balance-breaking economy needed.

---

## 9. Backup Without Internet

Since there is no cloud, protect the player's progress with a **file-based backup**:

* **Export:** write the SQLite DB (or a compact binary of cells + player + achievements) to a `.realm` file using the Android share sheet (send via Telegram/WhatsApp, save to Files).
* **Import:** pick a `.realm` file, validate version/checksum, then merge (union of cells, max XP, earliest `first_seen`) or replace.
* **Reminder:** soft prompt every N days or after big sessions: "Back up your realm."
* Optional: auto-export weekly into a visible folder (Documents/RealmWalkers) if storage permission allows.

This replaces cloud sync and also enables optional phone-to-phone sharing later.

---

## 10. Phase Plan

### Phase 0: Feasibility Spike (about 1 week), **make-or-break**
Goal: prove background tracking holds up.
* Minimal Capacitor app + foreground service + native SQLite writes.
* Test on 2-3 phone brands (including a Xiaomi/Samsung/Huawei if possible), walking 30-60 min with screen off.
* Measure: missed fixes, gaps, battery drain, service survival after swiping away.
* Decide: free plugin vs custom native plugin.

### Phase 1: Core Exploration (the real v1)
1. Capacitor/Nuxt project setup, i18n AR/EN + RTL, theme.
2. Permissions + onboarding (location, background, notifications, battery guide).
3. Foreground service + GPS filters + native SQLite writes.
4. Fog grid + radius reveal + chunked canvas renderer.
5. MapLibre + PMTiles offline basemap + map-less fallback.
6. Expedition start/stop UI, interrupted-session detection.
7. Stats screen + rank/XP.
8. Export/import backup.
9. About/attribution, safety notice, settings.

### Phase 1.5: Game Feel (still offline)
* Procedural landmarks and discoveries.
* Achievements and coins/cosmetics.
* Fog art polish (mist animation, soft edges, sounds, haptics).
* Expedition recap cards.

### Field testing
Real-world walks and drives in several Syrian cities/towns, with a range of phones. Collect battery data, kill rates per brand, and GPS drift problems in dense areas.

---

## 11. Risks and Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| OEM battery killers stop the service | Tracking gaps | Battery onboarding, brand guide, interrupted-session detection |
| Webview frozen when screen is off | Lost fixes | Native-side SQLite writes only |
| Blank basemap offline | Game feels broken | PMTiles pack + map-less fallback |
| Large map file hard to share | Adoption friction | Lite APK + regional packs |
| GPS drift in dense cities | False reveals | Accuracy gate, min distance, smoothing |
| Fog rendering slow with many cells | Lag | Chunked bitmaps, dirty-chunk redraw, viewport culling |
| Lost phone / uninstall | Lost progress | File export/import |
| Cheating via mock GPS | Meaningless progress | `isMock` rejection, speed filter (offline, so low stakes) |
| Walking in unsafe areas / near sensitive sites | Player safety | Safety notice, no pressure mechanics, optional "pause" mode |
| Battery drain | Bad reviews | Adaptive interval, min-distance, balanced power priority |

---

## 12. Safety and Local Considerations

* Show a first-launch notice: don't play while driving, avoid unsafe or restricted areas, stay aware of surroundings.
* All data stays on the device by default, which is a real privacy advantage.
* Avoid requiring any account, phone number, or personal info.
* Be mindful that GPS-style apps can draw attention near sensitive locations; keep the app low-profile (neutral notification text option).
* Provide a "Pause tracking" button and an easy "Delete all my data" option.

---

## 13. Optional Extras (NOT in v1, maybe never)

Only consider these after v1 is solid and people actually use it.

**Offline-friendly extras**
* Phone-to-phone realm sharing via file/QR to compare explored maps with friends.
* Personal castle/keep: claim your own stronghold in an area you've heavily explored (local only).
* Auto-generated quests ("Reach the old bridge 2 km north") with coin rewards.
* Decay mode ("Shroud of Decay"): tiles unvisited for 30+ days fade back into mist (optional hardcore toggle).
* Seasons/events by date (e.g., Ramadan night lanterns), purely local.
* Region completion bonuses using bundled neighborhood/admin boundaries.

**Online extras (only if hosting becomes free/available)**
* Optional cloud backup and cross-device sync.
* Shared world pins with lore notes, fog-gated discovery.
* Player-created quests and strongholds with guestbooks.
* Leaderboards.
* If ever built: moderation/reporting, abuse protection for anonymous accounts, and a server-side region/territory calculation.

---

## 14. Success Criteria for v1

* Tracking survives a 60-minute screen-off walk on the test phones, with only small gaps.
* Fog reveal feels smooth with 100k+ explored cells.
* The game works fully with no internet, with or without a map pack.
* The APK (lite) is small enough to share easily; map packs are optional downloads.
* A player can export their realm and restore it on a new phone.
* Arabic UI is correct in RTL with no layout bugs.

---

## 15. Immediate Next Steps

1. Run the Phase 0 spike (foreground service + native SQLite logging, screen-off walking test).
2. Build a Syria PMTiles test extract for one city and check size and style.
3. Prototype the z20 radius-reveal grid + chunked canvas fog with fake GPS data.
4. Then start Phase 1 in the order listed above.
