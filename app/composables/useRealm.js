import { ref } from "vue";
import { createMemoryStore } from "../lib/realm/memory-store.js";
import { createSqliteStore } from "../lib/realm/sqlite-store.js";
import { createRealmRepository } from "../lib/realm/repository.js";

const DB_NAME = "realmwalkers";

const isNative = () =>
  typeof window !== "undefined" &&
  Boolean(window.Capacitor?.isNativePlatform?.());

let repoPromise = null;

async function openRepository() {
  if (!repoPromise) {
    repoPromise = (async () => {
      let store;
      let mode = "memory";
      if (isNative()) {
        try {
          const { CapacitorSQLite, SQLiteConnection } =
            await import("@capacitor-community/sqlite");
          const sqlite = new SQLiteConnection(CapacitorSQLite);
          // Reconcile stale native connections left over from a webview reload;
          // without this isConnection() reports false while the native handle
          // still exists, so createConnection() throws and we drop to memory.
          const consistency = await sqlite.checkConnectionsConsistency();
          const exists = await sqlite.isConnection(DB_NAME, false);
          const connection =
            consistency.result && exists.result
              ? await sqlite.retrieveConnection(DB_NAME, false)
              : await sqlite.createConnection(
                  DB_NAME,
                  false,
                  "no-encryption",
                  1,
                  false,
                );
          await connection.open();
          store = createSqliteStore(connection);
          mode = "sqlite";
        } catch (error) {
          console.error("SQLite unavailable, using memory store", error);
          store = createMemoryStore({ storageKey: "realmwalkers.devstate" });
        }
      } else {
        store = createMemoryStore({ storageKey: "realmwalkers.devstate" });
      }
      const repository = createRealmRepository(store);
      await repository.init();
      storageMode.value = mode;
      return repository;
    })().catch((error) => {
      repoPromise = null;
      throw error;
    });
  }
  return repoPromise;
}

const ready = ref(false);
const loading = ref(false);
const error = ref("");
const storageMode = ref("memory");
const stats = ref(null);
const player = ref(null);
const settings = ref({});
const discoveries = ref([]);
const achievements = ref([]);

function downloadText(text, fileName) {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

export function useRealm() {
  const refresh = async () => {
    loading.value = true;
    try {
      const repo = await openRepository();
      stats.value = await repo.getStats();
      player.value = await repo.getPlayer();
      settings.value = player.value.settings;
      ready.value = true;
      error.value = "";
      return stats.value;
    } catch (err) {
      error.value = err?.message || String(err);
      throw err;
    } finally {
      loading.value = false;
    }
  };

  const init = async () => {
    if (ready.value) {
      await refresh();
      return stats.value;
    }
    return refresh();
  };

  const revealAt = async (lng, lat, timestamp = Date.now(), radius = null) => {
    const repo = await openRepository();
    return repo.revealAt(lng, lat, timestamp, radius);
  };

  const revealPoints = async (points) => {
    const repo = await openRepository();
    return repo.revealPoints(points);
  };

  const startExpedition = async () => {
    const repo = await openRepository();
    return repo.startExpedition();
  };

  const bumpActive = async (progress) => {
    const repo = await openRepository();
    return repo.bumpActiveExpedition(progress);
  };

  const endExpedition = async () => {
    const repo = await openRepository();
    const summary = await repo.endExpedition();
    await refresh();
    return summary;
  };

  const saveSettings = async (patch) => {
    const repo = await openRepository();
    settings.value = await repo.saveSettings(patch);
    return settings.value;
  };

  const loadDiscoveries = async () => {
    const repo = await openRepository();
    discoveries.value = await repo.getDiscoveries();
    return discoveries.value;
  };

  const recordDiscoveries = async (items) => {
    const repo = await openRepository();
    const result = await repo.recordDiscoveries(items);
    if (result.discoveries?.length) {
      discoveries.value = [...discoveries.value, ...result.discoveries];
      stats.value = await repo.getStats();
    }
    return result;
  };

  const loadAchievements = async () => {
    const repo = await openRepository();
    achievements.value = await repo.getAchievements();
    return achievements.value;
  };

  const buildHere = async (payload) => {
    const repo = await openRepository();
    return repo.buildHere(payload);
  };

  const getBuildings = async () => {
    const repo = await openRepository();
    return repo.getBuildings();
  };

  const removeBuilding = async (site) => {
    const repo = await openRepository();
    return repo.removeBuilding(site);
  };

  const exportBackup = async () => {
    const repo = await openRepository();
    return repo.exportRealm();
  };

  const shareBackup = async ({ fileName = "my-realm.realm" } = {}) => {
    const text = await exportBackup();
    if (!isNative()) {
      downloadText(text, fileName);
      return { shared: true, native: false };
    }
    const { registerPlugin } = await import("@capacitor/core");
    const FileSave = registerPlugin("FileSave");
    const saved = await FileSave.saveToCache({
      data: `data:application/json;base64,${toBase64(text)}`,
      fileName,
    });
    const { Share } = await import("@capacitor/share");
    await Share.share({
      title: "RealmWalkers backup",
      text: fileName,
      files: [String(saved.uri)],
      dialogTitle: "RealmWalkers backup",
    });
    return { shared: true, native: true };
  };

  const importBackup = async (text, options) => {
    const repo = await openRepository();
    const result = await repo.importRealm(text, options);
    await refresh();
    return result;
  };

  const deleteAll = async () => {
    const repo = await openRepository();
    await repo.wipe();
    discoveries.value = [];
    achievements.value = [];
    await refresh();
  };

  const getAllCells = async () => {
    const repo = await openRepository();
    return repo.getAllCells();
  };

  const getActiveMission = async () => {
    const repo = await openRepository();
    return repo.getActiveMission();
  };
  const createMission = async (payload) => {
    const repo = await openRepository();
    return repo.createMission(payload);
  };
  const completeMission = async (id) => {
    const repo = await openRepository();
    const result = await repo.completeMission(id);
    await refresh();
    return result;
  };
  const addCapsule = async (payload) => {
    const repo = await openRepository();
    return repo.addCapsule(payload);
  };
  const getCapsules = async () => {
    const repo = await openRepository();
    return repo.getCapsules();
  };

  const getCellsInBox = async (box) => {
    const repo = await openRepository();
    return repo.getCellsInBox(box);
  };

  const addTrackPoints = async (points) => {
    const repo = await openRepository();
    return repo.addTrackPoints(points);
  };

  const getTrackPoints = async (id) => {
    const repo = await openRepository();
    return repo.getTrackPoints(id);
  };

  return {
    ready,
    loading,
    error,
    storageMode,
    stats,
    player,
    settings,
    discoveries,
    achievements,
    init,
    refresh,
    revealAt,
    revealPoints,
    startExpedition,
    bumpActive,
    endExpedition,
    saveSettings,
    loadDiscoveries,
    recordDiscoveries,
    loadAchievements,
    buildHere,
    getBuildings,
    removeBuilding,
    exportBackup,
    shareBackup,
    importBackup,
    deleteAll,
    getAllCells,
    getCellsInBox,
    addTrackPoints,
    getTrackPoints,
    getActiveMission,
    createMission,
    completeMission,
    addCapsule,
    getCapsules,
  };
}
