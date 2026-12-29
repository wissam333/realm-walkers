// Optional offline basemaps. A pack is a single .pmtiles archive kept in app
// data (native) or IndexedDB (web). Without one the map falls back to parchment.
const PACK_PATH = "maps/world.pmtiles";
const PACK_FILE = "realmwalkers-local.pmtiles";
const DB_NAME = "realmwalkers-maps";
const STORE = "packs";

const isNative = () =>
  typeof window !== "undefined" && Boolean(window.Capacitor?.isNativePlatform?.());

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet(key) {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error);
  });
}

async function idbPut(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key) {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// PMTiles source that reads byte ranges through native code, because the
// WebView file server used by convertFileSrc does not answer Range requests.
export class NativeFileSource {
  constructor(path) {
    this.path = path;
  }

  getKey() {
    return PACK_FILE;
  }

  async getBytes(offset, length) {
    const { registerPlugin } = await import("@capacitor/core");
    const { data } = await registerPlugin("MapPack").readRange({
      path: this.path,
      offset,
      length,
    });
    const bytes = base64ToBytes(data);
    return { data: bytes.buffer };
  }
}

async function isPmtiles(file) {
  const head = new DataView(await file.slice(0, 8).arrayBuffer());
  return head.getUint16(0, true) === 19792;
}

// A pack imported by the player wins; otherwise web dev uses the same archive
// that ships in the APK.
let bundledPromise = null;

async function bundledFile() {
  if (!bundledPromise) {
    bundledPromise = fetch("/maps/world.pmtiles")
      .then((response) => (response.ok ? response.blob() : null))
      .then((blob) => (blob ? new File([blob], PACK_FILE, { type: "application/octet-stream" }) : null))
      .catch(() => null);
  }
  return bundledPromise;
}

async function getMapPack() {
  if (isNative()) {
    try {
      const { registerPlugin } = await import("@capacitor/core");
      const info = await registerPlugin("MapPack").stat({ path: PACK_PATH });
      return { nativePath: PACK_PATH, size: info.size, native: true };
    } catch {
      return null;
    }
  }
  const blob = await idbGet("pack");
  if (blob) {
    return {
      file: new File([blob], PACK_FILE, { type: "application/octet-stream" }),
      size: blob.size,
      native: false,
    };
  }
  const file = await bundledFile();
  if (!file) return null;
  return { file, size: file.size, native: false };
}

async function importPack(file) {
  if (!file) throw new Error("errors.mapPack");
  if (!(await isPmtiles(file))) throw new Error("errors.mapPack");
  if (isNative()) {
    // shortcut: base64 round-trip needs RAM for the whole pack; fine for the
    // tens-of-MB packs v1 targets, revisit for multi-hundred-MB basemaps.
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const data = await blobToBase64(file);
    await Filesystem.writeFile({
      path: PACK_PATH,
      data,
      directory: Directory.Data,
      recursive: true,
    });
  } else {
    await idbPut("pack", file);
  }
  return { size: file.size };
}

async function removePack() {
  if (isNative()) {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    await Filesystem.deleteFile({
      path: PACK_PATH,
      directory: Directory.Data,
    }).catch(() => {});
    return;
  }
  await idbDelete("pack");
}

export function useMapPack() {
  return { getMapPack, importPack, removePack };
}
