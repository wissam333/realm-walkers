import { ref } from "vue";
import { createGpsFilter } from "../lib/realm/gps.js";
import { useRealm } from "./useRealm.js";

const active = ref(false);
const paused = ref(false);
const status = ref("idle"); // idle | waiting | tracking | paused
const lastFix = ref(null);
const distanceMeters = ref(0);
const newCells = ref(0);
const newDiscoveries = ref(0);
const error = ref("");
const simulated = ref(false);
const lastReveal = ref(null);
const sessionStart = ref(null);

let filter = createGpsFilter();
let watchId = null;
let simTimer = null;
let drainTimer = null;
let drainPromise = null;
let realmLocation = null;
let expeditionId = null;
let queue = Promise.resolve();

const isNative = () =>
  typeof window !== "undefined" &&
  Boolean(window.Capacitor?.isNativePlatform?.());

const wantsSimulation = () =>
  !isNative() ||
  (typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("simulate"));

export function useExpedition() {
  const realm = useRealm();

  async function ingest(result) {
    if (result.status !== "accepted") {
      if (result.status === "waiting") status.value = "waiting";
      return;
    }
    // A fix arrived: show tracking even if a write below fails, otherwise the
    // HUD sits on "waiting for GPS" while the position is actually live.
    status.value = "tracking";

    // One reveal for the whole segment: the filter interpolates 25 m points,
    // and revealing each one separately re-opened a transaction per point.
    const reveal = await realm.revealPoints(result.points);
    newDiscoveries.value += reveal.discoveries.length;
    lastReveal.value = {
      cells: reveal.cells,
      discoveries: reveal.discoveries,
    };
    distanceMeters.value += result.distanceMeters;
    newCells.value += reveal.newCells;

    await realm.addTrackPoints(
      result.points.map((point) => ({
        expeditionId,
        lng: point.lng,
        lat: point.lat,
        accuracy: point.accuracy,
        timestamp: point.timestamp,
      })),
    );
    await realm.bumpActive({
      distanceM: result.distanceMeters,
      newCells: reveal.newCells,
    });
  }

  function onFix(position) {
    if (!active.value || paused.value) return;
    const fix = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
      speed: position.coords.speed,
      heading: position.coords.heading,
      provider: position.provider ?? null,
      timestamp: position.timestamp || Date.now(),
      isMock: Boolean(position.mocked || position.coords?.mocked),
    };
    lastFix.value = fix;
    queue = queue
      .then(() => ingest(filter.feed(fix)))
      .catch((err) => {
        error.value = err?.message || "errors.generic";
      });
  }

  function onGeoError(err) {
    if (err?.code === 1) error.value = "errors.locationDenied";
    else error.value = "map.noGps";
    status.value = "waiting";
  }

  function startSimulator() {
    simulated.value = true;
    let lat = lastFix.value?.lat ?? 33.5138;
    let lng = lastFix.value?.lng ?? 36.2765;
    let heading = Math.random() * Math.PI * 2;
    const tick = () => {
      if (!active.value) return;
      const step = 12 + Math.random() * 14;
      heading += (Math.random() - 0.5) * 0.6;
      lat += (step * Math.cos(heading)) / 111320;
      lng +=
        (step * Math.sin(heading)) / (111320 * Math.cos((lat * Math.PI) / 180));
      onFix({
        coords: { latitude: lat, longitude: lng, accuracy: 8, speed: 1.4 },
        timestamp: Date.now(),
        mocked: false,
      });
    };
    simTimer = setInterval(tick, 1600);
    tick();
  }

  function startGeolocation() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      error.value = "errors.locationUnavailable";
      stop();
      return;
    }
    watchId = navigator.geolocation.watchPosition(onFix, onGeoError, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 20000,
    });
  }

  // Never await the registerPlugin proxy itself: it is a thenable stub, so
  // `await plugin` calls a native "then" method that does not exist.
  async function ensureRealmLocation() {
    if (!realmLocation) {
      const { registerPlugin } = await import("@capacitor/core");
      realmLocation = registerPlugin("RealmLocation");
    }
  }

  // The native service records raw fixes in the background; drain them and run
  // the same GPS filter as the live path so both produce identical results.
  // One drain at a time, and only after the previous batch is stored, so a
  // throttled background timer cannot pile up an unbounded ingest backlog.
  function drainNative() {
    if (drainPromise) return drainPromise;
    if (!realmLocation || paused.value || !active.value)
      return Promise.resolve();
    drainPromise = (async () => {
      try {
        const { fixes } = await realmLocation.drain();
        for (const fix of fixes ?? []) {
          onFix({
            coords: {
              latitude: fix.lat,
              longitude: fix.lng,
              accuracy: fix.accuracy,
              speed: fix.speed,
            },
            timestamp: fix.timestamp,
            provider: fix.provider,
            mocked: fix.mocked,
          });
        }
        await queue;
      } catch {
        error.value = "errors.locationUnavailable";
      } finally {
        drainPromise = null;
      }
    })();
    return drainPromise;
  }

  async function startNativeTracking() {
    try {
      await ensureRealmLocation();
      await realmLocation.start();
      await drainNative();
      drainTimer = setInterval(drainNative, 5000);
    } catch {
      error.value = "errors.locationDenied";
    }
  }

  function stopNativeTracking() {
    if (drainTimer) {
      clearInterval(drainTimer);
      drainTimer = null;
    }
    realmLocation?.stop().catch(() => {});
  }

  function stopTracking() {
    if (watchId !== null && typeof navigator !== "undefined") {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
    }
    stopNativeTracking();
  }

  function beginTracking() {
    if (simulated.value) startSimulator();
    else if (isNative()) startNativeTracking();
    else startGeolocation();
  }

  async function pause() {
    if (!active.value || paused.value) return;
    await drainNative();
    await queue.catch(() => {});
    paused.value = true;
    status.value = "paused";
    stopTracking();
  }

  function resume() {
    if (!active.value || !paused.value) return;
    paused.value = false;
    status.value = "waiting";
    beginTracking();
  }

  async function start() {
    if (active.value) return;
    paused.value = false;
    status.value = "waiting";
    error.value = "";
    distanceMeters.value = 0;
    newCells.value = 0;
    newDiscoveries.value = 0;
    lastReveal.value = null;
    sessionStart.value = Date.now();
    filter = createGpsFilter();
    simulated.value = wantsSimulation();

    let expedition;
    try {
      expedition = await realm.startExpedition();
    } catch (err) {
      // Do not leave the UI "active" with no tracking loop behind it.
      status.value = "idle";
      throw err;
    }
    expeditionId = expedition?.id ?? null;
    active.value = true;
    beginTracking();
  }

  async function stop() {
    if (!active.value) return null;
    await drainNative();
    active.value = false;
    paused.value = false;
    status.value = "idle";
    stopTracking();
    await queue.catch(() => {});
    const summary = await realm.endExpedition();
    await realm.refresh();
    return {
      ...summary,
      distanceM: distanceMeters.value,
      newCells: newCells.value,
      newDiscoveries: newDiscoveries.value,
    };
  }

  function reset() {
    filter.reset();
    distanceMeters.value = 0;
    newCells.value = 0;
    newDiscoveries.value = 0;
    lastFix.value = null;
    lastReveal.value = null;
    status.value = "idle";
    paused.value = false;
  }

  return {
    active,
    paused,
    status,
    lastFix,
    distanceMeters,
    newCells,
    newDiscoveries,
    lastReveal,
    error,
    simulated,
    sessionStart,
    start,
    stop,
    pause,
    resume,
    reset,
  };
}
